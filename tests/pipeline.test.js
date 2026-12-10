const test = require('node:test');
const assert = require('node:assert');
const A = require('../app/engine.js');
const { guardianRun, sentinelRun, profilerRun } = A._agents;

function ctxFor(ds) {
  return { rows: ds.rows, config: A.U.clone(ds.config), audit: A.makeAudit({ now: 0 }), piiCols: [] };
}

test('Bus logs messages with step index and counts; trust is Beta(2,1)', () => {
  const bus = new A.Bus();
  bus.post({ from: 'hawk', to: 'lens', topic: 'explain', text: 'x' });
  bus.post({ from: 'lens', topic: 'done', text: 'y' });
  assert.strictEqual(bus.log.length, 2);
  assert.strictEqual(bus.log[1].step, 1);
  assert.strictEqual(bus.agents.hawk.sent, 1);
  assert.strictEqual(bus.agents.lens.received, 1);
  const t = A.trustOf(bus.agents.hawk.trust);
  assert.ok(Math.abs(t.mean - 2 / 3) < 1e-12 && t.lo < t.mean && t.hi > t.mean);
  // Beta(2,1): CDF = x² → 5% and 95% quantiles are sqrt(.05), sqrt(.95)
  assert.ok(Math.abs(t.lo - Math.sqrt(0.05)) < 1e-6 && Math.abs(t.hi - Math.sqrt(0.95)) < 1e-6);
  assert.strictEqual(bus.snapshot().length, 12);
});

test('Guardian masks PII and the audit chain verifies / detects tampering', () => {
  const ds = A.data.bank(11);
  const ctx = ctxFor(ds); const bus = new A.Bus();
  const pii = guardianRun(ctx, bus);
  assert.deepStrictEqual(pii.columns.map((c) => c.column).sort(), ['card_number', 'customer_email']);
  assert.ok(ctx.rows.every((r) => /^pii_[0-9a-f]{8}$/.test(r.card_number) && /^pii_[0-9a-f]{8}$/.test(r.customer_email)));
  assert.ok(!ctx.rows.some((r) => /@/.test(JSON.stringify(r))));
  assert.ok(ds.rows[0].customer_email.includes('@'), 'source rows untouched');
  for (let i = 0; i < 6; i++) ctx.audit.add('Test', 'step', 'entry ' + i);
  assert.strictEqual(A.verifyAudit(ctx.audit), -1);
  const tampered = ctx.audit.map((e) => Object.assign({}, e));
  tampered[3].detail = 'edited';
  assert.strictEqual(A.verifyAudit(tampered), 3);
});

test('Sentinel removes exactly the 10 duplicate rows and imputes blank temperatures', () => {
  const ds = A.data.retail(7);
  const ctx = ctxFor(ds); const bus = new A.Bus();
  guardianRun(ctx, bus);
  const q = sentinelRun(ctx, bus);
  assert.strictEqual(q.duplicates, 10);
  assert.deepStrictEqual(Object.keys(q.duplicateDates), ['2026-01-01']);
  assert.strictEqual(q.rowsOut, 21600);
  const blanks = ds.rows.slice(0).filter((r) => r.temperature === null);
  assert.ok(q.imputed.temperature.count > 0 && q.imputed.temperature.count <= blanks.length);
  assert.ok(ctx.rows.every((r) => typeof r.temperature === 'number'));
  assert.ok(q.score > 95 && q.score <= 100);
  assert.match(bus.log[bus.log.length - 1].text, /removed 10 exact duplicate rows/);
});

test('Profiler builds daily aggregates (overall, dims, pairs, drivers)', () => {
  const ds = A.data.retail(7);
  const ctx = ctxFor(ds); const bus = new A.Bus();
  guardianRun(ctx, bus); sentinelRun(ctx, bus);
  const { daily, schema } = profilerRun(ctx, bus);
  assert.strictEqual(daily.n, 540);
  const tot = ctx.rows.reduce((s, r) => s + r.revenue, 0);
  assert.ok(Math.abs(A.U.sum(daily.overall.revenue) - tot) < 1e-6 * tot);
  assert.strictEqual(Object.keys(daily.dims.store).length, 8);
  assert.strictEqual(Object.keys(daily.pairs).length, 40);
  const s1 = daily.dims.store.S1.revenue[0] + daily.dims.store.S2.revenue[0];
  assert.ok(Math.abs(daily.dims.region.North.revenue[0] - s1) < 1e-6);
  assert.strictEqual(daily.driverAgg.price, 'mean');
  assert.strictEqual(daily.driverAgg.promo, 'mean');
  assert.strictEqual(daily.driverAgg.marketing_spend, 'sum');
  assert.ok(schema.columns.find((c) => c.name === 'manager_email').pii);
  const b = A.data.bank(11); const c2 = ctxFor(b);
  guardianRun(c2, bus); sentinelRun(c2, bus);
  const p2 = profilerRun(c2, bus);
  assert.strictEqual(A.U.sum(p2.daily.overall.__count), c2.rows.length);
});
