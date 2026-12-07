const test = require('node:test');
const assert = require('node:assert');
const { A, state } = require('./helpers.js');
const D = A.decide;
const rel = (a, b) => Math.abs(a - b) / Math.max(1e-12, Math.abs(b));

for (const name of ['retail', 'bank']) {
  test(`${name}: base scenario equals the Oracle forecast; no-uncertainty Monte Carlo equals the deterministic result`, () => {
    const st = state(name), ctx = D.prepare(st);
    const base = D.evaluate(ctx, { changes: {}, shock: 0, cost: 0 });
    assert.ok(rel(base.revenue, st.forecast.future.total) < 1e-9);
    const mc = D.monteCarlo(ctx, { changes: {}, shock: 0.02, cost: 0 }, { n: 500, uncertainty: false });
    const det = D.evaluate(ctx, { changes: {}, shock: 0.02, cost: 0 });
    assert.ok(rel(mc.kpi.min, det.kpi) < 1e-9 && rel(mc.kpi.max, det.kpi) < 1e-9);
  });

  test(`${name}: Monte Carlo is seeded, unbiased relative to the backtest residuals, and P(hit) falls as the target rises`, () => {
    const st = state(name), ctx = D.prepare(st), inp = { changes: {}, shock: 0, cost: 0 };
    const a = D.monteCarlo(ctx, inp, { seed: 5 }), b = D.monteCarlo(ctx, inp, { seed: 5 });
    assert.strictEqual(a.kpi.p50, b.kpi.p50); assert.strictEqual(a.pHit, b.pHit);
    assert.strictEqual(a.n, 10000);
    const expected = st.forecast.future.total * (1 + ctx.residualMean);
    assert.ok(rel(a.revenue.mean, expected) < 0.005, `${a.revenue.mean} vs ${expected}`);
    const lo = D.monteCarlo(ctx, inp, { seed: 5, target: ctx.F * 0.9 }), hi = D.monteCarlo(ctx, inp, { seed: 5, target: ctx.F * 1.1 });
    assert.ok(lo.pHit >= a.pHit || a.target > ctx.F * 0.9); assert.ok(hi.pHit <= lo.pHit);
    assert.ok(ctx.shockLo < 0 && ctx.shockHi > 0);
  });

  test(`${name}: tornado bars are sorted by swing`, () => {
    const t = state(name).decide.tornado;
    assert.ok(t.bars.length >= 2);
    for (let i = 1; i < t.bars.length; i++) assert.ok(t.bars[i - 1].swing >= t.bars[i].swing);
    t.bars.forEach((b) => assert.ok(b.low <= b.high));
  });
}

test('retail: driver changes follow the elasticities exactly', () => {
  const ctx = D.prepare(state('retail'));
  const p = ctx.drivers.find((d) => d.name === 'price');
  const o = D.evaluate(ctx, { changes: { price: 0.1 }, shock: 0, cost: 0 });
  assert.ok(rel(o.revenue, ctx.F * Math.pow(1.1, p.beta)) < 1e-12);
  // units fall by revenue ÷ price, so COGS follows units
  assert.ok(rel(o.cogs, ctx.F * (1 - ctx.margin) * Math.pow(1.1, p.beta) / 1.1) < 1e-12);
  const s = D.evaluate(ctx, { changes: { marketing_spend: -0.2 }, shock: 0, cost: 0 });
  assert.ok(rel(s.spend, ctx.spend0 * 0.8) < 1e-12);
});

test('retail: optimiser keeps the budget, equalises marginal returns and beats current and heuristic allocations', () => {
  const o = state('retail').decide.optimiser;
  assert.ok(o);
  assert.ok(rel(o.rows.reduce((s, r) => s + r.optimal, 0), o.budget) < 1e-6);
  const interior = o.rows.filter((r) => !r.atBound);
  assert.ok(interior.length >= 2);
  interior.forEach((r) => assert.ok(rel(r.marginalOpt, interior[0].marginalOpt) < 1e-6));
  assert.ok(o.value >= o.current - 1e-6 && o.value >= o.heuristic - 1e-6, `${o.value} vs ${o.heuristic}`);
  assert.ok(o.free.value >= o.value - 1e-6);
});

test('retail: goal-seek reaches a reachable target within 0.1% and reports an unreachable one', () => {
  const ctx = D.prepare(state('retail')), inp = { changes: {}, shock: 0, cost: 0 };
  const base = D.evaluate(ctx, inp).contribution;
  const g = D.goalSeek(ctx, inp, 'marketing_spend', base * 1.02, 'contribution');
  assert.ok(g.reachable);
  assert.ok(rel(g.achieved, base * 1.02) < 0.001);
  const r = D.goalSeek(ctx, inp, 'temperature', base * 3, 'contribution');
  assert.strictEqual(r.reachable, false);
});
