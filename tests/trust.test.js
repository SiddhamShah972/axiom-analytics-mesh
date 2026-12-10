const test = require('node:test');
const assert = require('node:assert');
const { A, state } = require('./helpers.js');
const H = A.health;

test('reconciliation passes on both demos and every identity holds', () => {
  for (const k of ['retail', 'bank']) {
    const s = state(k), R = s.reconciliation, q = s.quality;
    assert.ok(R.ok, k + ': ' + R.text);
    assert.ok(R.checks.length >= 3 + s.config.dims.length);
    assert.strictEqual(q.rowsIn, q.rowsOut + q.duplicates + q.badTime + q.badTarget);
    assert.ok(Math.abs(q.sumIn - q.sumDuplicates - q.sumDropped - q.sumOut) < 1e-6 * q.sumOut);
  }
  assert.ok(state('retail').quality.sumDuplicates > 0, 'the injected duplicate feed is subtracted');
});

test('a wrong control total fails visibly; a right one passes', () => {
  const s = state('retail'), ds = A.data.retail(7);
  const bad = A.run(Object.assign({}, ds, { config: Object.assign(A.U.clone(ds.config), { controlTotal: s.quality.sumOut * 1.01 }) }));
  assert.strictEqual(bad.reconciliation.ok, false);
  assert.deepStrictEqual(bad.reconciliation.failed, ['control']);
  assert.ok(/Not reconciled/.test(bad.reconciliation.text));
  assert.strictEqual(H.badge(bad, 'overview.main').status, 'bad');
  const good = A.run(Object.assign({}, ds, { config: Object.assign(A.U.clone(ds.config), { controlTotal: s.quality.sumOut * 1.004 }) }));
  assert.strictEqual(good.reconciliation.ok, true);
});

test('every KPI tile, action value, scenario output and the tree root has a lineage chain', () => {
  for (const k of ['retail', 'bank']) {
    const s = state(k), L = s.lineage;
    const ids = ['kpi.last28', 'kpi.forecast', 'kpi.error', 'kpi.incidents', 'kpi.value', 'scenario.base', 'scenario.downside', 'scenario.upside', 'tree.root'].concat(s.actions.map((a) => 'action.' + a.id));
    for (const id of ids) {
      const c = L[id];
      assert.ok(Array.isArray(c) && c.length >= 4, k + ' ' + id);
      assert.strictEqual(c[0].stage, 'source'); assert.ok(c.some((x) => x.stage === 'clean')); assert.strictEqual(c[c.length - 1].stage, 'formula');
      assert.ok(c[0].text.includes(s.inputHash.slice(0, 16)));
    }
    for (const a of s.actions) assert.strictEqual(L['action.' + a.id].slice(-1)[0].value, a.impact);
    assert.strictEqual(L['kpi.value'].slice(-1)[0].value, s.impact.total);
    assert.strictEqual(L['scenario.base'].slice(-1)[0].value, s.decide.scenarios[0].det.kpi);
  }
});

test('run ID: identical inputs give identical IDs; any assumption or data edit changes it', () => {
  const a = A.run(A.data.retail(7));
  assert.match(a.runId, /^[0-9a-f]{64}$/);
  assert.strictEqual(a.runId, state('retail').runId, 'identical inputs; the clock and audit times do not enter the ID');
  const r = A.reprice(a, { carryingCost: 0.25 });
  assert.notStrictEqual(r.runId, a.runId);
  assert.strictEqual(A.reprice(a, { carryingCost: 0.22 }).runId, a.runId, 'setting the default back restores the ID');
  assert.notStrictEqual(A.reprice(a, { controllability: { break: 0.5 } }).runId, a.runId);
  const ds = A.data.retail(7); ds.rows = ds.rows.slice(); ds.rows[5] = Object.assign({}, ds.rows[5], { revenue: ds.rows[5].revenue + 1 });
  assert.notStrictEqual(A.health.inputHash(ds.rows), a.inputHash);
});

test('assumptions register marks edits and names the figures that use them', () => {
  const s = A.reprice(state('retail'), { safetyStockDays: 14 });
  const r = s.register.find((x) => x.key === 'safetyStockDays');
  assert.strictEqual(r.value, 14); assert.strictEqual(r.default, 10); assert.strictEqual(r.edited, true);
  const fa = s.actions.find((a) => a.kind === 'forecast');
  assert.deepStrictEqual(r.usedBy, ['action.' + fa.id]);
  assert.ok(s.register.filter((x) => x.key !== 'safetyStockDays').every((x) => !x.edited));
  assert.ok(s.lineage['action.' + fa.id].some((x) => x.stage === 'assumptions' && /Safety stock = 14 days \(edited; default 10\)/.test(x.text)));
});

test('data contracts: demos pass, broken data fails, uploads get an inferred contract, imports are cleaned', () => {
  for (const k of ['retail', 'bank']) assert.strictEqual(state(k).health.status, 'ok', k);
  const ds = A.data.retail(7), rows = ds.rows.map((r, i) => (i % 50 === 0 ? Object.assign({}, r, { price: -1 }) : i % 151 === 0 ? Object.assign({}, r, { units: null }) : r));
  const s = A.run(Object.assign({}, ds, { rows }));
  assert.strictEqual(s.health.columns.price.status, 'bad');
  assert.ok(/outside/.test(s.health.columns.price.checks.find((c) => c.name === 'range').text));
  assert.strictEqual(s.health.columns.units.status, 'warn', '0.66% blank against a 1% limit is amber');
  assert.strictEqual(H.badge(s, 'drivers.coef').status, 'bad', 'drivers read price');
  // inferred contract for an upload passes on the data it was inferred from
  const csv = A.toCSV(A.data.bank(11).rows.slice(0, 3000).map((r) => { const o = Object.assign({}, r); delete o._truth; return o; }));
  const up = A.datasetFromCSV(csv, 'upload.csv'); up.template = null;
  const k2 = H.inferContract(up.rows, up.config);
  assert.ok(k2.inferred && k2.columns.amount.type === 'number' && k2.columns.amount.min === 0 && k2.columns.date.required);
  assert.strictEqual(H.check(up.rows, up.config, k2, { duplicates: 0 }).status, 'ok');
  // a hostile or malformed contract file
  const p = H.parseContract(JSON.stringify({ app: 'AXIOM', contract: { maxAgeDays: 'x', columns: { amount: { type: 'number', min: 0, maxNull: 7 }, evil: { type: '<script>', required: 'yes' } } } }));
  assert.ok(p.ok); assert.strictEqual(p.contract.columns.amount.maxNull, 1); assert.strictEqual(p.contract.columns.evil.type, 'text');
  assert.strictEqual(p.contract.columns.evil.required, false); assert.strictEqual(p.contract.maxAgeDays, null);
  assert.ok(!H.parseContract('[]').ok && !H.parseContract('nope').ok);
});

test('metric definitions cover the target, every metric and the derived KPIs', () => {
  const s = state('retail');
  for (const m of [s.config.target].concat(s.config.metrics)) assert.ok(s.definitions[m] && s.definitions[m].text.length > 20, m);
  assert.ok(/gross margin/.test(s.definitions.contribution.text) && /WAPE/.test(s.definitions.wape.text));
});
