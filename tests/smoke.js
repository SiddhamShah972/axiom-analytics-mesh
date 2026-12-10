#!/usr/bin/env node
// Full mesh run on both demo datasets: prints a summary and timings.
const A = require('../app/engine.js');
const pct = (x) => (x * 100).toFixed(2) + '%';
let ok = true;
for (const [name, make] of [['retail', () => A.data.retail(7)], ['bank', () => A.data.bank(11)]]) {
  const ds = make();
  const t0 = Date.now();
  const s = A.run(ds, { now: Date.UTC(2026, 11, 1) });
  const ms = Date.now() - t0;
  const ver = s.anomalies.incidents.filter((i) => i.verdict.status === 'verified');
  console.log('\n=== ' + s.dataset.name + ' (' + s.dataset.nRows.toLocaleString('en-US') + ' rows) — ' + ms + ' ms ===');
  console.log('Headline: ' + s.narrative.headline);
  console.log('Quality: score ' + s.quality.score + ', duplicates removed ' + s.quality.duplicates + ', imputed ' + JSON.stringify(Object.fromEntries(Object.entries(s.quality.imputed).map(([k, v]) => [k, v.count]))));
  const f = s.forecast;
  console.log('Forecast: fold-B WAPE ensemble ' + pct(f.ensemble.wapeB) + ' vs naive ' + pct(f.ensemble.naiveWapeB) + ' (' + (f.ensemble.improvement * 100).toFixed(1) + '% better); coverage ' + pct(f.coverage.measured) + '; next ' + f.h + 'd ' + A.U.fmtMoney(f.future.total));
  console.log('Hawk passes: ' + s.anomalies.passes.map((p) => 'z≥' + p.threshold.toFixed(2) + ': ' + p.incidents + ' incidents, ' + p.verified + ' verified, rejection ' + Math.round(p.rejectionRate * 100) + '%').join(' | '));
  console.log('Verified incidents: ' + ver.map((i) => '#' + i.n + ' ' + i.label + ' ' + i.startDate + ' [' + (i.explanation ? i.explanation.kind : '') + ']').join('; '));
  const br = s.breaks.items.filter((b) => b.verdict.status === 'verified');
  console.log('Breaks: ' + (br.map((b) => b.dim + '=' + b.value + ' ' + b.date + ' ' + A.U.fmtPct(b.rel)).join(', ') || 'none'));
  if (s.drivers.model) console.log('Drivers: ' + s.drivers.model.drivers.map((d) => d.name + ' ' + d.beta.toFixed(3) + ' (p ' + d.p.toExponential(1) + ', ' + d.verdict.status + ')').join('; '));
  const ev = s.anomalies.iforest.evaluation;
  if (ev) console.log('Isolation forest: P ' + pct(ev.model.precision) + ' R ' + pct(ev.model.recall) + ' F1 ' + pct(ev.model.f1) + ' | rules P ' + pct(ev.rules.precision) + ' R ' + pct(ev.rules.recall) + ' F1 ' + pct(ev.rules.f1));
  if (s.anomalies.evaluation) console.log('Ground truth: ' + s.anomalies.evaluation.items.map((x) => x.id + (x.detected ? '✓' : '✗')).join(' ') + ' — recall ' + s.anomalies.evaluation.detected + '/' + s.anomalies.evaluation.total + ', incident precision ' + pct(s.anomalies.evaluation.precision));
  if (s.segments) console.log('Segments: k=' + s.segments.k + ' silhouette ' + s.segments.silhouette.toFixed(3) + ' — ' + s.segments.clusters.map((c) => c.name + ' (' + c.size + ')').join(', '));
  if (s.tree) console.log('Tree: ' + s.tree.analyses.prior.sentences.slice(0, 2).join(' '));
  if (s.decide) {
    const dc = s.decide, [b, dn, up] = dc.scenarios, m = (x) => A.U.fmtMoney(x), o = dc.optimiser;
    console.log('Decide: ' + dc.context.kpi + ' base ' + m(b.det.kpi) + ' (MC 90% ' + m(b.mc.kpi.p5) + '–' + m(b.mc.kpi.p95) + ', P(hit) ' + pct(b.mc.pHit) + '), downside ' + m(dn.det.kpi) + ', upside ' + m(up.det.kpi) +
      '; top swing ' + dc.tornado.bars[0].input + ' ±' + m(dc.tornado.bars[0].swing / 2) + (o ? '; optimiser +' + m(o.value) + '/yr (heuristic ' + m(o.heuristic) + ')' : ''));
  }
  if (s.learning) console.log('Learning: adaptive WAPE ' + pct(s.learning.summary.adaptiveWape) + ' vs static ' + pct(s.learning.summary.staticWape) + '; alarms ' + s.learning.summary.alarms + ' (first ' + s.learning.summary.firstAlarm + ')');
  if (s.loop) console.log('Loop: ' + (s.loop.ok ? s.loop.sentence : s.loop.reason));
  console.log('Actions (by score):'); s.actions.slice(0, 6).forEach((a) => console.log('  ' + a.priority + '. ' + a.title + ' — ' + a.impactLabel + ' [' + a.owner + ', ' + Math.round(a.confidence * 100) + '%, score ' + A.U.fmtMoney(a.score) + ']'));
  console.log('Value identified: ' + A.U.fmtMoney(s.impact.total) + ' (' + A.U.fmtMoney(s.impact.annual) + '/yr + ' + A.U.fmtMoney(s.impact.oneOff) + ' one-off)');
  console.log('Messages: ' + s.messages.length + ', dialogues: ' + [1, 2, 3, 4, 5, 6].map((d) => d + ':' + s.messages.filter((m) => m.dialogue === d).length).join(' ') + '; audit ' + s.audit.length + ' entries, chain ' + (A.verifyAudit(s.audit) === -1 ? 'verified' : 'BROKEN'));
  console.log('Timings (ms): ' + Object.entries(s.timings).map(([k, v]) => k + ' ' + v.toFixed(0)).join(', '));
  if (ms > 3000) { ok = false; console.log('!! slower than 3 s'); }
}
process.exit(ok ? 0 : 1);
