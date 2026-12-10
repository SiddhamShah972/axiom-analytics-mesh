const test = require('node:test');
const assert = require('node:assert');
const { A, state } = require('./helpers.js');

test('SPEC §10.4: adaptive beats static over the retail stream; drift alarm within 21 days after day 430', () => {
  const s = state('retail'), L = s.learning;
  assert.strictEqual(L.steps.length, 140);
  assert.ok(L.summary.adaptiveWape < L.summary.staticWape, `${L.summary.adaptiveWape} vs ${L.summary.staticWape}`);
  const d430 = A.U.parseDate(s.daily.dates[430]);
  const hit = L.alarms.filter((a) => { const dd = (A.U.parseDate(a.date) - d430) / A.U.DAY; return dd >= 0 && dd <= 21; });
  assert.ok(hit.length >= 1, 'alarms ' + L.summary.alarmDates.join(','));
  assert.ok(s.messages.some((m) => m.topic === 'drift.detected'));
});

test('stream steps are well formed: weights sum to 1, rolling errors, trust interval', () => {
  const L = state('retail').learning;
  for (const st of L.steps) {
    assert.ok(Math.abs(A.U.sum(st.weights) - 1) < 1e-9);
    assert.ok(st.weights.every((w) => w >= 0.03 / 4 - 1e-12), 'fixed-share floor');
    assert.ok(isFinite(st.rollA) && isFinite(st.rollS));
    assert.ok(st.trust.lo <= st.trust.mean && st.trust.mean <= st.trust.hi);
  }
  const b = state('bank').learning;
  assert.strictEqual(b.steps.length, 50);
});

test('learning charts are explained', () => {
  const s = state('retail');
  for (const id of A.CHART_IDS.filter((x) => x.startsWith('learning.'))) assert.ok(s.narrative.explain[id].sowhat.length > 10, id);
});
