const test = require('node:test');
const assert = require('node:assert');
const { A, state, make, NOW } = require('./helpers.js');

const truthHit = (s, t) => s.anomalies.incidents.find((i) => i.verdict.status === 'verified' && i.startDate <= t.end && t.start <= i.endDate &&
  Object.keys(t.keys).every((d) => !(d in i.keys) || i.keys[d] === t.keys[d]) && Object.keys(i.keys).length > 0);

test('state object has every field of SPEC §7', () => {
  const s = state('retail');
  for (const k of ['dataset', 'config', 'schema', 'pii', 'quality', 'daily', 'forecast', 'anomalies', 'breaks', 'drivers', 'segments', 'findings', 'verdicts', 'actions', 'impact', 'narrative', 'messages', 'agents', 'audit', 'timings'])
    assert.ok(k in s, k);
  for (const k of ['flags', 'incidents', 'threshold', 'passes', 'iforest', 'evaluation']) assert.ok(k in s.anomalies, 'anomalies.' + k);
  for (const k of ['model', 'attribution', 'whatif', 'roi']) assert.ok(k in s.drivers || k === 'whatif', 'drivers.' + k);
  assert.strictEqual(s.agents.length, 12);
  assert.ok(s.agents.every((a) => a.trust.lo <= a.trust.mean && a.trust.mean <= a.trust.hi));
});

test('SPEC §10.2 retail: cleaning, incidents A/B/D verified, break E, forecast, elasticities', () => {
  const s = state('retail'), ds = make('retail');
  assert.strictEqual(s.quality.duplicates, 10);
  assert.ok(s.quality.imputed.temperature.count > 0);
  for (const id of ['A', 'B', 'D']) assert.ok(truthHit(s, ds.truth.find((t) => t.id === id)), id + ' verified');
  for (const k of ['region=West', 'store=S7', 'store=S8']) {
    const b = s.breaks.items.find((x) => x.dim + '=' + x.value === k && x.verdict.status === 'verified');
    assert.ok(b && Math.abs(b.tau - 430) <= 7, k);
  }
  assert.ok(s.forecast.ensemble.wapeB < s.forecast.ensemble.naiveWapeB);
  assert.ok(s.forecast.coverage.measured >= 0.75 && s.forecast.coverage.measured <= 1);
  const price = s.drivers.model.drivers.find((d) => d.name === 'price'), mk = s.drivers.model.drivers.find((d) => d.name === 'marketing_spend');
  assert.ok(price.unitsElasticity < 0 && price.verdict.status === 'verified');
  assert.ok(mk.beta > 0 && mk.verdict.status === 'verified');
  assert.strictEqual(s.anomalies.evaluation.detected, 5);
});

test('SPEC §10.3 bank: isolation forest beats rules; F1 and F3 verified incidents', () => {
  const s = state('bank'), ds = make('bank');
  const ev = s.anomalies.iforest.evaluation;
  assert.ok(ev.model.recall >= 0.6 && ev.model.precision > ev.rules.precision);
  for (const id of ['F1', 'F3']) assert.ok(truthHit(s, ds.truth.find((t) => t.id === id)), id);
});

test('SPEC §10.5: all six dialogue types appear with real numbers', () => {
  const s = state('retail');
  for (let d = 1; d <= 6; d++) {
    const ms = s.messages.filter((m) => m.dialogue === d);
    assert.ok(ms.length > 0, 'dialogue ' + d);
    assert.ok(ms.every((m) => /\d/.test(m.text)), 'dialogue ' + d + ' carries numbers');
  }
  assert.ok(s.messages.some((m) => m.dialogue === 3 && /West/.test(m.text)));
  assert.ok(s.messages.some((m) => m.dialogue === 5 && /4\.00 → 4\.25/.test(m.text)));
  assert.strictEqual(s.anomalies.passes.length, 2);
  const b = state('bank');
  for (let d = 1; d <= 6; d++) assert.ok(b.messages.some((m) => m.dialogue === d), 'bank dialogue ' + d);
});

test('SPEC §10.6: audit chain verifies and the tamper demo fails at the edited index', () => {
  const s = state('retail');
  assert.ok(s.audit.length >= 6);
  assert.strictEqual(A.verifyAudit(s.audit), -1);
  const t = s.audit.map((e) => Object.assign({}, e));
  t[2].detail += ' (edited)';
  assert.strictEqual(A.verifyAudit(t), 2);
  assert.ok(!JSON.stringify(s.messages).includes('@northwind'), 'no raw PII in messages');
});

test('every chart has the three explanation lines', () => {
  const s = state('retail');
  for (const id of A.CHART_IDS) {
    if (id.startsWith('learning.') && !s.learning) continue;
    const e = s.narrative.explain[id];
    assert.ok(e && e.what && e.read && e.sowhat, id);
  }
  assert.ok(s.narrative.headline.length > 20 && s.narrative.brief.length >= 4);
});

test('actions carry traceable formulas and are ranked by impact × confidence', () => {
  const s = state('retail');
  assert.ok(s.actions.length >= 5);
  for (let i = 1; i < s.actions.length; i++) assert.ok(s.actions[i - 1].impact * s.actions[i - 1].confidence >= s.actions[i].impact * s.actions[i].confidence);
  assert.ok(s.actions.every((a) => a.formula && a.owner && isFinite(a.impact)));
  const r2 = A.reprice(s, { analystHours: 80 });
  const a1 = s.actions.find((a) => a.kind === 'automation'), a2 = r2.actions.find((a) => a.kind === 'automation');
  assert.strictEqual(a2.impact, 2 * a1.impact);
  const w = A.whatif(s, { price: 0.05 });
  assert.ok(w.change < 0 && w.value < s.forecast.future.total);
});

test('determinism: same seed → identical results', () => {
  const s1 = state('retail'), s2 = A.run(make('retail'), { now: NOW });
  assert.strictEqual(s1.narrative.headline, s2.narrative.headline);
  assert.deepStrictEqual(s1.actions.map((a) => a.impact), s2.actions.map((a) => a.impact));
  assert.deepStrictEqual(s1.audit.map((e) => e.hash), s2.audit.map((e) => e.hash));
});

test('SPEC §10.7: uploading data/retail.csv (CSV round trip) reproduces the demo headline', () => {
  const s = state('retail');
  const csv = A.toCSV(make('retail').rows);
  const up = A.datasetFromCSV(csv, 'retail.csv');
  assert.strictEqual(up.template, 'retail');
  const s2 = A.run(up, { now: NOW });
  assert.strictEqual(s2.narrative.headline, s.narrative.headline);
  assert.strictEqual(s2.forecast.ensemble.wapeB, s.forecast.ensemble.wapeB);
});
