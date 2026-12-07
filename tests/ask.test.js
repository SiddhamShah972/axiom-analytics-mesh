const test = require('node:test');
const assert = require('node:assert');
const { A, state } = require('./helpers.js');

test('Ask AXIOM rule parser routes every intent with real numbers', () => {
  const s = state('retail');
  const f = A.ask(s, 'What is the forecast for next month?');
  assert.strictEqual(f.view, 'forecast'); assert.match(f.answer, /\$/);
  assert.strictEqual(A.ask(s, 'anything unusual?').view, 'anomalies');
  assert.match(A.ask(s, 'what went wrong').answer, /S3|S5|S6/);
  assert.strictEqual(A.ask(s, 'why did revenue change').kind, 'why');
  const w = A.ask(s, 'what if price +5%');
  assert.strictEqual(w.kind, 'whatif'); assert.match(w.answer, /−/);
  assert.strictEqual(A.ask(s, 'what if marketing spend -10%').kind, 'whatif');
  const b = A.ask(s, 'revenue by region');
  assert.strictEqual(b.kind, 'breakdown'); assert.match(b.answer, /North/);
  assert.strictEqual(A.ask(s, 'show segments').kind, 'segments');
  assert.strictEqual(A.ask(s, 'marketing roi').kind, 'roi');
  assert.strictEqual(A.ask(s, 'hello').kind, 'help');
  assert.match(A.ask(state('bank'), 'roi').answer, /not available/);
});
