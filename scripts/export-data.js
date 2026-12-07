#!/usr/bin/env node
// Writes the demo datasets to data/*.csv and the engine's results to data/engine_results.json,
// which the Python/SQL validator (python/axiom_validate) checks independently.
const fs = require('fs');
const path = require('path');
const A = require('../app/engine.js');

const NOW = Date.UTC(2026, 11, 1); // fixed audit clock so the export is byte-for-byte reproducible
const out = path.join(__dirname, '..', 'data');
fs.mkdirSync(out, { recursive: true });
const sets = { retail: A.data.retail(7), bank: A.data.bank(11) };
const r6 = (x) => (typeof x === 'number' && isFinite(x) ? +x.toPrecision(15) : x);

// The rows every agent after Sentinel sees: Guardian (masking) then Sentinel (dedup, cleaning, imputation).
function cleaned(ds) {
  const bus = new A.Bus(), audit = A.makeAudit({ now: NOW });
  const ctx = { dataset: ds, rows: ds.rows, config: A.U.clone(ds.config), audit, bus, piiCols: [], opts: {} };
  A._agents.guardianRun(ctx, bus);
  A._agents.sentinelRun(ctx, bus);
  return ctx;
}

const results = { version: A.VERSION, generated: 'scripts/export-data.js', datasets: {} };
for (const [key, ds] of Object.entries(sets)) {
  fs.writeFileSync(path.join(out, key + '.csv'), A.toCSV(ds.rows));
  console.log('wrote data/' + key + '.csv', ds.rows.length, 'rows');
  const st = A.run(ds, { now: NOW, keepZ: true });
  const cfg = st.config, ctx = cleaned(ds);
  const agg = A.aggregateDaily(ctx.rows, cfg);
  const fc = st.forecast, hw = fc.models.find((m) => m.id === 'hw');
  const md = st.drivers.model, sg = st.segments, ev = st.anomalies.iforest.evaluation;
  const R = {
    config: { time: cfg.time, target: cfg.target, dims: cfg.dims, group: cfg.group, metrics: cfg.metrics.filter((m) => m !== '__count'), contamination: cfg.contamination },
    piiColumns: st.pii.columns.map((c) => c.column),
    quality: { rowsIn: st.quality.rowsIn, rowsOut: st.quality.rowsOut, duplicates: st.quality.duplicates, imputed: st.quality.imputed,
      sumIn: r6(st.quality.sumIn), sumDuplicates: r6(st.quality.sumDuplicates), sumDropped: r6(st.quality.sumDropped), sumOut: r6(st.quality.sumOut) },
    reconciliation: { ok: st.reconciliation.ok, checks: st.reconciliation.checks.map((c) => ({ name: c.name, ok: c.ok })) },
    runId: st.runId, inputHash: st.inputHash,
    daily: {
      dates: agg.dates,
      target: agg.overall[cfg.target].map(r6),
      rows: agg.overall.__rows,
      dimTotals: Object.fromEntries(cfg.dims.map((d) => [d, Object.fromEntries(Object.entries(agg.dims[d]).map(([v, o]) => [v, r6(A.U.sum(o[cfg.target]))]))])),
    },
    attribution: st.drivers.attribution ? {
      priorStart: st.drivers.attribution.priorStart, currentStart: st.drivers.attribution.currentStart, end: st.drivers.attribution.end,
      byDim: Object.fromEntries(Object.entries(st.drivers.attribution.byDim).map(([d, a]) => [d, a.map((x) => ({ value: x.value, prior: r6(x.prior), current: r6(x.current) }))])),
    } : null,
    ols: md && md.drivers.length ? {
      // recipe for rebuilding the Lens design matrix from the CSV (see feDesign in engine.js)
      recipe: { dims: md.dims, drivers: md.drivers.map((d) => ({ name: d.name, log: d.log })), t0: agg.dates[0], nDays: agg.n, fourier: agg.n >= 400, logTarget: md.logTarget },
      names: md.coefs.map((c) => c.name), beta: md.coefs.map((c) => r6(c.beta)), se: md.coefs.map((c) => r6(c.se)), p: md.coefs.map((c) => r6(c.p)),
      n: md.n, r2: r6(md.r2),
    } : null,
    holtWinters: hw ? (() => {
      // classic: the plain recursion (k = 0) for an exact fixed-parameter check against statsmodels;
      // robust: what Oracle actually uses (Huber k = stats.HW_K), compared on accuracy.
      const end = agg.n - fc.h, y = agg.overall[cfg.target].slice(0, end), init = A.stats.hwInit(y, 7);
      const fit = (k) => { const g = A.stats.hwGrid(y, 7, 0.98, k); return { k, alpha: g.alpha, beta: g.beta, gamma: g.gamma, forecast: A.stats.hwForecast(g, fc.h).map(r6) }; };
      return { h: fc.h, end, m: 7, phi: 0.98, init: { level: r6(init.l), trend: r6(init.b), seasonal: init.s.map(r6) },
        classic: fit(0), robust: fit(A.stats.HW_K), wapeB: r6(hw.wapeB), naiveWapeB: r6(fc.ensemble.naiveWapeB) };
    })() : null,
    tree: st.tree ? (() => {
      // driver-tree windows, segment totals and LMDI effects for the DuckDB + numpy re-computation
      const a = st.tree.analyses.prior, F = st.facts, agg = (win, by) => A.tree.aggregate(F, win, null, by);
      const tot = (o) => ({ t: r6(o.T), u: r6(o.U), r: o.R, e: o.E });
      return { units: F.units, entity: F.entity, chain: a.chain, cmp: a.dates.cmp, cur: a.dates.cur, delta: r6(a.delta),
        totals: { cmp: tot(a.totals.cmp), cur: tot(a.totals.cur) },
        leafEffects: Object.fromEntries(a.chain.map((k) => [k, r6((function f(n) { return n.key === k ? n.effect : n.kids.reduce((s, c) => s + f(c), 0); })(a.root))])),
        byDim: Object.fromEntries(Object.keys(a.byDim).map((d) => [d, { levels: F.levels[d], cmp: agg(a.window.cmp, d).map(tot), cur: agg(a.window.cur, d).map(tot),
          cells: a.byDim[d].map((c) => ({ value: c.value, factor: c.factor, effect: r6(c.effect) })) }])) };
    })() : null,
    loop: st.loop && st.loop.ok ? (() => {
      // closed-loop measurement for the DuckDB + scipy + statsmodels re-computation
      const L = st.loop;
      return { keys: L.keys, date: L.date, unitDims: L.unitDims, preStart: L.preStart, postEnd: L.postEnd, nPre: L.nPre, nPost: L.nPost, maxUnits: 60,
        did: { beta: r6(L.did.beta), se: r6(L.did.se), effect: r6(L.did.effect), p: r6(L.did.p), n: L.did.n },
        sc: { effect: r6(L.sc.effect), p: r6(L.sc.p), placebos: L.sc.placebos, ratio: r6(L.sc.ratio), weights: L.sc.weights.map((w) => ({ unit: w.unit, w: r6(w.w) })) } };
    })() : null,
    iforest: ev ? {
      features: st.anomalies.iforest.features, trees: 100, sample: 256, nFlagged: st.anomalies.iforest.nFlagged,
      segmentTruthIds: (ds.truth || []).filter((t) => t.type === 'break' || t.type === 'duplicate').map((t) => t.id),
      positives: ev.positives, recall: r6(ev.model.recall), precision: r6(ev.model.precision), kind: ev.kind,
    } : null,
    segments: sg ? {
      k: sg.k, silhouette: r6(sg.silhouette), features: sg.features, labels: sg.labels,
      Z: sg.Z.map((row) => row.map(r6)), sampleIdx: sg.sampleIdx,
    } : null,
    audit: st.audit,
  };
  results.datasets[key] = R;
}
fs.writeFileSync(path.join(out, 'engine_results.json'), JSON.stringify(results));
console.log('wrote data/engine_results.json (' + Math.round(fs.statSync(path.join(out, 'engine_results.json')).size / 1024) + ' KB)');
