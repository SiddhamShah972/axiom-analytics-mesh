const test = require('node:test');
const assert = require('node:assert');
const { A, prepared, state } = require('./helpers.js');
const G = A._agents;

const overlaps = (inc, t, dates) => inc.startDate <= t.end && t.start <= inc.endDate &&
  !Object.keys(inc.keys).some((d) => d in t.keys && t.keys[d] !== inc.keys[d]);

test('retail: Oracle ensemble beats seasonal naive on fold B with calibrated coverage', () => {
  const { ctx } = prepared('retail');
  // Without interventions the ensemble must beat naive or fall back to the best single model (the safeguard).
  const base = G.oracleRun(ctx, null, []);
  assert.ok(base.ensemble.beatsNaive || base.ensemble.fallback, 'baseline neither beats naive nor falls back');
  if (base.ensemble.fallback) assert.ok(base.models.some((m) => m.weight === 1 && m.wapeB === Math.min(...base.models.map((x) => x.wapeB))));
  // As run() does: with Tectonic's verified break steps the ensemble beats naive on the honest fold (SPEC §10.2).
  const steps = state('retail').breaks.steps;
  assert.ok(steps.length >= 1);
  const o = G.oracleRun(ctx, null, steps);
  assert.strictEqual(o.h, 28);
  assert.ok(o.ensemble.wapeB < o.ensemble.naiveWapeB, `${o.ensemble.wapeB} vs ${o.ensemble.naiveWapeB}`);
  assert.ok(o.coverage.measured >= 0.75 && o.coverage.measured <= 1);
  assert.ok(Math.abs(A.U.sum(o.models.map((m) => m.weight)) - 1) < 1e-9);
  assert.strictEqual(o.future.yhat.length, 28);
  assert.ok(o.future.totalLo < o.future.total && o.future.total < o.future.totalHi);
});

test('retail: Tectonic finds the West break within ±7 days of day 430 (region and both stores)', () => {
  const { ctx } = prepared('retail');
  const t = G.tectonicRun(ctx);
  const fl = t.candidates.filter((b) => b.flagged);
  for (const k of ['region=West', 'store=S7', 'store=S8']) {
    const b = fl.find((x) => x.dim + '=' + x.value === k);
    assert.ok(b, k + ' flagged');
    assert.ok(Math.abs(b.tau - 430) <= 7, k + ' tau ' + b.tau);
    assert.ok(b.delta < 0);
  }
  assert.strictEqual(fl.length, 3, 'no spurious breaks: ' + fl.map((b) => b.dim + '=' + b.value));
  const s1 = t.candidates.find((b) => b.value === 'S1');
  assert.ok(!s1.flagged);
});

test('retail: Lens FE regression — negative significant units price elasticity, positive significant marketing', () => {
  const { ctx } = prepared('retail');
  const m = G.lensFit(ctx, ctx.config.drivers);
  const price = m.drivers.find((d) => d.name === 'price'), mkt = m.drivers.find((d) => d.name === 'marketing_spend');
  assert.ok(price.log && price.unitsElasticity < 0 && price.p < 0.05);
  assert.ok(mkt.log && mkt.beta > 0 && mkt.p < 0.05);
  assert.ok(!m.names.some((n) => n.startsWith('region=')), 'region dropped as nested in store');
  assert.ok(m.r2 > 0.8 && m.n > 21000);
  const w = G.whatifCalc(m, { price: 0.1 }, 1000);
  assert.ok(Math.abs(w.change - (Math.pow(1.1, price.beta) - 1)) < 1e-12);
  assert.ok(w.lo <= w.change && w.change <= w.hi);
  const roi = G.lensROI(ctx, m);
  assert.strictEqual(roi.groups.length, 4);
  assert.ok(roi.recommendation && roi.recommendation.from !== roi.recommendation.to);
  const att = G.lensAttribution(ctx);
  const mx = att.mix;
  assert.ok(Math.abs(mx.volume + mx.mix + mx.rate - att.delta) < 1e-6 * Math.abs(att.prior));
});

test('retail: Hawk raises incidents overlapping A, B and D with the right primary scope', () => {
  const { ds, ctx } = prepared('retail');
  const prep = G.hawkPrepare(ctx);
  const inc = G.hawkIncidents(ctx, prep, G.hawkFlags(prep, 4));
  for (const id of ['A', 'B', 'D']) {
    const t = ds.truth.find((x) => x.id === id);
    const hit = inc.find((i) => overlaps(i, t) && Object.keys(t.keys).every((d) => i.keys[d] === t.keys[d]));
    assert.ok(hit, 'incident for ' + id);
  }
});

test('retail: Cartographer finds structure (silhouette ≥ 0.25) with unique names', () => {
  const { ctx } = prepared('retail');
  const s = G.cartographerRun(ctx);
  assert.strictEqual(s.nEntities, 40);
  assert.ok(s.silhouette >= 0.25);
  assert.strictEqual(new Set(s.clusters.map((c) => c.name)).size, s.k);
});

test('bank: isolation forest recall ≥ 60% with precision above the rule baseline', () => {
  const { ctx } = prepared('bank');
  const f = G.hawkIForest(ctx);
  const lab = ctx.rows.map((r) => (r._truth ? 1 : 0)), val = ctx.rows.map((r) => r.amount);
  const m = G.prf(f.flagged, lab, val), rb = G.prf(G.ruleBaseline(ctx.rows, ctx.config).flag, lab, val);
  assert.ok(m.recall >= 0.6, 'recall ' + m.recall);
  assert.ok(m.precision > rb.precision, `${m.precision} vs rule ${rb.precision}`);
});

test('bank: F1 and F3 appear as incidents (count / amount spikes)', () => {
  const { ds, ctx } = prepared('bank');
  const prep = G.hawkPrepare(ctx);
  const inc = G.hawkIncidents(ctx, prep, G.hawkFlags(prep, 4));
  for (const id of ['F1', 'F3']) {
    const t = ds.truth.find((x) => x.id === id);
    assert.ok(inc.some((i) => overlaps(i, t) && Object.keys(i.keys).length > 0), 'incident for ' + id);
  }
  const f3 = inc.filter((i) => overlaps(i, ds.truth.find((x) => x.id === 'F3')) && i.impact > 1e5);
  assert.strictEqual(f3.length, 1, 'F3 is a single merged incident');
});
