const test = require('node:test');
const assert = require('node:assert');
const { A, state } = require('./helpers.js');
const T = A.tree;
const close = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));
const sumKids = (n) => (n.kids.length ? n.kids.reduce((s, k) => s + sumKids(k), 0) : n.effect);

for (const name of ['retail', 'bank']) {
  test(`${name}: LMDI effects add up exactly — tree nodes, every dimension's segments`, () => {
    const st = state(name);
    for (const a of Object.values(st.tree.analyses)) {
      assert.ok(close(a.root.effect, a.delta), `${a.root.effect} vs ${a.delta}`);
      assert.ok(close(sumKids(a.root), a.delta));
      const check = (n) => { if (n.kids.length) { assert.ok(close(n.kids.reduce((s, k) => s + k.effect, 0), n.effect)); n.kids.forEach(check); } };
      check(a.root);
      for (const [d, cells] of Object.entries(a.byDim)) assert.ok(close(cells.reduce((s, c) => s + c.effect, 0), a.delta), d);
      assert.ok(a.sentences.length >= 2);
    }
  });
}

test('bank: the chain counts distinct active accounts per window', () => {
  const st = state('bank'), F = st.facts, a = st.tree.analyses.prior;
  assert.deepStrictEqual(a.chain, ['E', 'RE', 'TR']);
  const ids = new Set(); for (let i = 0; i < F.N; i++) if (F.day[i] >= a.window.cur[0] && F.day[i] <= a.window.cur[1]) ids.add(F.e[i]);
  assert.strictEqual(a.totals.cur.E, ids.size);
  assert.ok(!st.tree.presets.includes('yoy'));
  assert.ok(state('retail').tree.presets.includes('yoy'));
});

test('constructed data: a 20% price cut in one store is the top root cause', () => {
  const rng = A.U.rng(3), rows = [], cfg = { time: 'date', target: 'revenue', metrics: ['revenue', 'units'], dims: ['store', 'category'], entity: ['store', 'category'], drivers: ['price'] };
  for (let d = 0; d < 84; d++) for (const s of ['S1', 'S2', 'S3', 'S4', 'S5']) for (const c of ['A', 'B']) {
    const units = Math.round(100 * (1 + 0.03 * rng.randn())), price = (c === 'A' ? 20 : 35) * (s === 'S3' && d >= 56 ? 0.8 : 1);
    rows.push({ date: A.U.addDays('2026-01-01', d), store: s, category: c, units, price, revenue: units * price });
  }
  const F = T.facts(rows, cfg), a = T.analyse(F, T.windows(F, 'prior'));
  assert.strictEqual(a.lead.dim, 'store');
  assert.strictEqual(a.lead.cells[0].value, 'S3');
  assert.strictEqual(a.lead.cells[0].factor, 'P');
  assert.ok(a.lead.cells[0].effect < 0);
  assert.ok(close(a.root.effect, a.delta));
});
