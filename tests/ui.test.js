// Static checks on the UI: every chart card has a generated explanation, and every explanation is shown.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const A = require('../app/engine.js');
const { state } = require('./helpers');

const src = fs.readFileSync(path.join(__dirname, '..', 'app', 'ui.js'), 'utf8');
const used = [...new Set([...src.matchAll(/card\('([a-z]+\.[a-z]+)'/g)].map((m) => m[1]))];

test('every chart card in ui.js has a known chart id', () => {
  for (const id of used) assert.ok(A.CHART_IDS.includes(id), id);
});

test('every chart id is rendered by some view', () => {
  for (const id of A.CHART_IDS) assert.ok(used.includes(id), id + ' not used in ui.js');
});

test('explanations exist for every chart the retail run can show', () => {
  const st = state('retail');
  for (const id of A.CHART_IDS) {
    const e = st.narrative.explain[id];
    assert.ok(e && e.what && e.read && e.sowhat, id);
  }
});

test('ui.js makes no network calls and escapes via esc()', () => {
  assert.ok(!/fetch\(|XMLHttpRequest|WebSocket|sendBeacon/.test(src));
  assert.ok(/const esc = /.test(src));
});
