const test = require('node:test');
const assert = require('node:assert');
const { A, state } = require('./helpers.js');

test('insight score = impact × confidence × urgency × controllability; ranking and card fields', () => {
  const s = state('retail'), as = s.config.assumptions || {};
  const C = Object.assign({}, A.insight.CONTROL, as.controllability || {});
  for (const a of s.actions) {
    assert.ok(Math.abs(a.score - a.impact * a.confidence * a.urgency * a.control) < 1e-9 * Math.max(1, a.score), a.id);
    assert.strictEqual(a.control, C[a.controlKey]);
    if (a.period === '/yr') assert.strictEqual(a.urgency, 1);
    else if (a.daysSinceEnd > 0) assert.ok(Math.abs(a.urgency - Math.pow(0.5, a.daysSinceEnd / 30)) < 1e-12);
    const c = a.card;
    for (const k of ['finding', 'why', 'action', 'owner', 'deadline', 'expectedLabel', 'delayLabel']) assert.ok(typeof c[k] === 'string' && c[k].length >= 2, a.id + ' ' + k);
    const days = a.urgency >= 0.8 ? 7 : a.urgency >= 0.4 ? 14 : 30;
    assert.strictEqual(c.deadline, A.U.addDays(s.daily.dates[s.daily.n - 1], days));
    if (a.period === '/yr') assert.ok(Math.abs(c.delay - a.impact / 52) < 1e-9);
  }
  for (let i = 1; i < s.actions.length; i++) assert.ok(s.actions[i - 1].score >= s.actions[i].score);
  // an old one-off incident decays: the S3 stockout (Jan 2025) ranks below every recurring action
  const so = s.actions.find((a) => a.controlKey === 'stockout');
  assert.ok(so.urgency < 0.01 && s.actions.filter((a) => a.period === '/yr').every((a) => a.priority < so.priority));
});

test('controllability is an editable assumption and re-ranks through reprice', () => {
  const s = state('retail'), top = s.actions[0];
  const r = A.reprice(s, { controllability: { [top.controlKey]: 0.01 } });
  const t2 = r.actions.find((a) => a.title === top.title);
  assert.strictEqual(t2.control, 0.01);
  assert.ok(t2.priority > 1);
});

test('isolation-forest flags carry plain-word reasons', () => {
  for (const k of ['retail', 'bank']) {
    const top = state(k).anomalies.iforest.top;
    assert.ok(top.every((t) => Array.isArray(t.reasons) && t.reasons.length >= 1 && t.reasons.every((x) => typeof x === 'string' && x.length > 10)), k);
  }
  const b = state('bank').anomalies.iforest.top[0].reasons.join(' ');
  assert.ok(/amount/.test(b), b);
});

test('synthetic control recovers the West competitor effect (−18%) within 5 pp, placebo p ≤ 0.1; DiD agrees', () => {
  const L = state('retail').loop;
  assert.ok(L.ok, L.reason);
  assert.deepStrictEqual(L.keys, { region: 'West' });
  assert.ok(Math.abs(L.sc.effect - -0.18) < 0.05, 'SC ' + L.sc.effect);
  assert.ok(L.sc.p <= 0.1, 'placebo p ' + L.sc.p);
  assert.ok(Math.abs(L.sc.weights.reduce((a, w) => a + w.w, 0) - 1) < 0.01 && L.sc.weights.every((w) => w.w >= 0));
  assert.ok(Math.abs(L.did.effect - -0.18) < 0.05 && L.did.p < 0.05, 'DiD ' + L.did.effect);
  assert.ok(L.did.ci[0] < L.did.effect && L.did.effect < L.did.ci[1]);
  assert.strictEqual(L.success, true);
  assert.ok(L.sc.weights.every((w) => !/^S7|^S8/.test(w.unit)), 'no West cell in the donor pool');
});

test('simplex projection and Newey–West on known answers', () => {
  const w = A.measure.simplex([0.5, 0.5, 0.5]);
  assert.ok(w.every((v) => Math.abs(v - 1 / 3) < 1e-12));
  assert.deepStrictEqual(Array.from(A.measure.simplex([2, 0, -1])), [1, 0, 0]);
  // x1 is exactly 0.3·a + 0.7·b: weights recovered
  const a = [1, 2, 3, 4, 5, 6, 7, 8], b = [3, 1, 4, 1, 5, 9, 2, 6], c = [9, 8, 7, 6, 5, 4, 3, 2];
  const x1 = a.map((v, i) => 0.3 * v + 0.7 * b[i]);
  const sw = A.measure.scWeights(x1, [a, b, c], 3000);
  assert.ok(Math.abs(sw[0] - 0.3) < 1e-4 && Math.abs(sw[1] - 0.7) < 1e-4 && sw[2] < 1e-4, Array.from(sw).join());
  // lag 0 Newey–West = White (HC0) SE; for a mean-only model that is sqrt(Σe²)/n
  const y = [1, 3, 2, 5, 4], X = y.map(() => [1]), nw = A.measure.neweyWest(X, y, 0), m = 3;
  assert.ok(Math.abs(nw.beta[0] - m) < 1e-12);
  assert.ok(Math.abs(nw.se[0] - Math.sqrt(y.reduce((s, v) => s + (v - m) ** 2, 0)) / 5) < 1e-12);
});

test('decision log: add, measure, trust update, export and import', () => {
  const s = A.run(A.data.retail());
  const act = s.actions.find((a) => a.kind === 'break');
  const log = A.decisions.create();
  const e = A.decisions.add(log, s, act, { decidedBy: 'Regional GM' });
  assert.strictEqual(e.agent, 'tectonic');
  assert.deepStrictEqual(e.measure.keys, { region: 'West' });
  const before = s.agents.find((a) => a.id === 'tectonic').trust;
  const out = A.decisions.measure(log, s, e.id);
  assert.ok(out.ok && out.success === true, JSON.stringify(out));
  const after = s.agents.find((a) => a.id === 'tectonic').trust;
  assert.strictEqual(after.a, before.a + 1); assert.strictEqual(after.b, before.b);
  assert.ok(after.mean > before.mean, 'a measured success raises trust');
  // a wrong-sign claim counts as a failure
  const e2 = A.decisions.add(log, s, act, { measure: { keys: { region: 'West' }, date: e.measure.date, intended: 1 } });
  const o2 = A.decisions.measure(log, s, e2.id);
  assert.strictEqual(o2.success, false);
  assert.strictEqual(s.agents.find((a) => a.id === 'tectonic').trust.b, before.b + 1);
  // round trip, and hostile input is cleaned
  const back = A.decisions.fromJSON(A.decisions.toJSON(log));
  assert.ok(back.ok); assert.strictEqual(back.log.entries.length, 2);
  assert.strictEqual(back.log.entries[0].outcome.success, true);
  const bad = A.decisions.fromJSON(JSON.stringify({ app: 'AXIOM', entries: [{ title: '<img src=x onerror=alert(1)>', value: 'NaN', decidedOn: 'tomorrow', measure: { keys: { region: 'West' }, date: 'x', intended: 5 } }] }));
  assert.ok(bad.ok); const b0 = bad.log.entries[0];
  assert.strictEqual(b0.value, null); assert.strictEqual(b0.decidedOn, ''); assert.strictEqual(b0.measure.date, null); assert.strictEqual(b0.measure.intended, null);
  assert.ok(!A.decisions.fromJSON('{"x":1}').ok && !A.decisions.fromJSON('nope').ok);
});

test('a DiD-significant move inside the placebo noise is not a success', () => {
  const r = A.measure.run(state('retail'), { keys: { region: 'East' }, date: '2026-01-05', intended: 1 });
  assert.ok(r.ok && r.did.p < 0.05 && r.sc.p > 0.1);
  assert.strictEqual(r.significant, false); assert.strictEqual(r.success, false);
  assert.ok(/within normal variation/.test(r.sentence));
});

test('measure refuses what it cannot estimate', () => {
  const s = state('retail');
  assert.ok(!A.measure.run(s, { keys: { region: 'Mars' }, date: '2026-03-09' }).ok);
  assert.ok(!A.measure.run(s, { keys: { region: 'West' }, date: s.daily.dates[s.daily.n - 3] }).ok);
  assert.ok(!A.measure.run(s, { keys: { region: 'West' }, date: '1999-01-01' }).ok);
});
