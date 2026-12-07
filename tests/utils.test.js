const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { U } = require('../app/engine.js');

test('SHA-256 matches Node crypto (incl. empty, unicode and 1 MB)', () => {
  const mb = 'abcdefghij'.repeat(104858);
  for (const s of ['', 'abc', 'The quick brown fox jumps over the lazy dog', 'ünïcödé ✓ 東京 🚀', mb]) {
    assert.strictEqual(U.sha256(s), crypto.createHash('sha256').update(s, 'utf8').digest('hex'));
  }
});

test('RNG is deterministic per seed and uniform-ish', () => {
  const a = U.rng(7), b = U.rng(7), c = U.rng(8);
  const xa = U.range(1000).map(() => a()), xb = U.range(1000).map(() => b()), xc = U.range(5).map(() => c());
  assert.deepStrictEqual(xa, xb);
  assert.notDeepStrictEqual(xa.slice(0, 5), xc);
  assert.ok(xa.every((x) => x > 0 && x < 1));
  assert.ok(Math.abs(U.mean(xa) - 0.5) < 0.03);
  // Park–Miller check value: 10,000th draw from seed 1 is 1043618065.
  const r = U.rng(1); let v; for (let i = 0; i < 10000; i++) v = r();
  assert.strictEqual(Math.round(v * 2147483647), 1043618065);
  const n = U.rng(3); const z = U.range(20000).map(() => n.randn());
  assert.ok(Math.abs(U.mean(z)) < 0.03 && Math.abs(U.std(z) - 1) < 0.03);
});

test('median / quantile / MAD / std / corr known values', () => {
  assert.strictEqual(U.median([3, 1, 2]), 2);
  assert.strictEqual(U.median([4, 1, 3, 2]), 2.5);
  assert.strictEqual(U.quantile([1, 2, 3, 4, 5], 0.25), 2);
  assert.strictEqual(U.quantile([10, 20, 30, 40], 0.9), 37);
  assert.strictEqual(U.mad([1, 1, 2, 2, 4, 6, 9]), 1);
  assert.ok(Math.abs(U.std([2, 4, 4, 4, 5, 5, 7, 9]) - 2.138089935) < 1e-8);
  assert.ok(Math.abs(U.corr([1, 2, 3, 4], [2, 4, 6, 8.5]) - 0.99846) < 1e-4);
  assert.strictEqual(U.sum([1, 2, 3.5]), 6.5);
});

test('normal CDF, p-values and t critical values', () => {
  assert.ok(Math.abs(U.normCdf(0) - 0.5) < 1e-7);
  assert.ok(Math.abs(U.normCdf(1.96) - 0.9750021) < 1e-6);
  assert.ok(Math.abs(U.normCdf(-1) - 0.1586553) < 1e-6);
  assert.ok(Math.abs(U.pval(1.959964) - 0.05) < 1e-6);
  // Student t: t = 2.228, df = 10 → p ≈ 0.05 ; t = 2, df = 5 → 0.101939
  assert.ok(Math.abs(U.pval(2.228139, 10) - 0.05) < 1e-5);
  assert.ok(Math.abs(U.pval(2, 5) - 0.1019395) < 1e-6);
  assert.ok(Math.abs(U.tcrit(10) - 2.228139) < 1e-5);
});

test('UTC date helpers', () => {
  assert.strictEqual(U.dow('2025-01-06'), 0); // Monday
  assert.strictEqual(U.dow('2025-01-05'), 6); // Sunday
  assert.strictEqual(U.doy('2025-01-01'), 1);
  assert.strictEqual(U.doy('2024-12-31'), 366);
  assert.strictEqual(U.addDays('2025-12-31', 1), '2026-01-01');
  assert.strictEqual(U.fmtDate(U.parseDate('2026-03-07')), '2026-03-07');
});

test('FNV-1a 32-bit reference values', () => {
  assert.strictEqual(U.fnv1a(''), '811c9dc5');
  assert.strictEqual(U.fnv1a('a'), 'e40c292c');
  assert.strictEqual(U.fnv1a('foobar'), 'bf9cf968');
});
