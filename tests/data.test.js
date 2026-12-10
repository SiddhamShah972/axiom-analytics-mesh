const test = require('node:test');
const assert = require('node:assert');
const A = require('../app/engine.js');
const { U } = A;

test('retail demo: shape, determinism and injected ground truth', () => {
  const d = A.data.retail(7), d2 = A.data.retail(7);
  assert.strictEqual(d.rows.length, 540 * 8 * 5 + 10);
  assert.deepStrictEqual(d.rows.slice(0, 50), d2.rows.slice(0, 50));
  assert.deepStrictEqual(d.rows[d.rows.length - 1], d2.rows[d2.rows.length - 1]);
  const cols = ['date', 'store', 'region', 'category', 'units', 'price', 'revenue', 'cost', 'gross_profit', 'marketing_spend', 'promo', 'temperature', 'stockout', 'manager_email', 'manager_phone', '_truth'];
  assert.deepStrictEqual(Object.keys(d.rows[0]), cols);
  assert.strictEqual(d.rows[0].date, '2025-01-01');
  const blanks = d.rows.filter((r) => r.temperature === null).length;
  assert.ok(blanks > 0.003 * d.rows.length && blanks < 0.01 * d.rows.length);
  const A1 = d.rows.filter((r) => r._truth === 'A');
  assert.strictEqual(A1.length, 6); assert.ok(A1.every((r) => r.stockout === 1));
  const D = d.rows.filter((r) => r._truth === 'D');
  assert.strictEqual(D.length, 3); assert.ok(D.every((r) => r.gross_profit < 0));
  assert.strictEqual(d.rows.filter((r) => r._truth === 'C').length, 15);
  assert.strictEqual(d.truth.length, 5);
});

test('bank demo: shape, fraud patterns, determinism', () => {
  const b = A.data.bank(11);
  assert.ok(b.rows.length > 24000 && b.rows.length < 29000, 'rows ' + b.rows.length);
  assert.strictEqual(b.rows.filter((r) => r._truth === 'F1').length, 180);
  assert.strictEqual(b.rows.filter((r) => r._truth === 'F2').length, 30);
  assert.strictEqual(b.rows.filter((r) => r._truth === 'F3').length, 160);
  assert.ok(b.rows.filter((r) => r._truth === 'F1').every((r) => r.amount >= 1 && r.amount <= 5 && r.country === 'ZZ'));
  assert.deepStrictEqual(A.data.bank(11).rows.slice(0, 20), b.rows.slice(0, 20));
  assert.strictEqual(new Set(b.rows.map((r) => r.date)).size, 120);
});

test('parseCSV: quotes, escaped quotes, CRLF, trailing newline', () => {
  const t = 'a,b,c\r\n1,"x, y","say ""hi"""\r\n2,,"line\nbreak"\r\n';
  const r = A.parseCSV(t);
  assert.strictEqual(r.length, 2);
  assert.deepStrictEqual(r[0], { a: '1', b: 'x, y', c: 'say "hi"' });
  assert.deepStrictEqual(r[1], { a: '2', b: '', c: 'line\nbreak' });
  assert.deepStrictEqual(A.parseCSV('x,y\n3,4'), [{ x: '3', y: '4' }]);
  const rows = [{ a: 'q"1', b: 'c,d', c: null }];
  assert.deepStrictEqual(A.parseCSV(A.toCSV(rows)), [{ a: 'q"1', b: 'c,d', c: '' }]);
});

test('inferSchema: types, roles and PII detection on generic data', () => {
  const rows = [];
  const r = U.rng(5);
  for (let i = 0; i < 200; i++) rows.push({
    order_date: U.addDays('2026-01-01', i % 60), segment: ['A', 'B', 'C'][i % 3], sales: String(100 + 50 * r()),
    discount: String(r()), contact: 'user' + i + '@x.example', tel: '+44 20 7946 ' + String(1000 + i), card: '4111-1111-1111-' + String(1000 + i), note: 'n' + i, _truth: '',
  });
  const s = A.inferSchema(rows);
  const c = Object.fromEntries(s.columns.map((x) => [x.name, x]));
  assert.strictEqual(c.order_date.type, 'date');
  assert.strictEqual(c.sales.type, 'numeric');
  assert.strictEqual(c.segment.type, 'categorical');
  assert.ok(c.contact.pii && c.tel.pii && c.card.pii);
  assert.ok(!c.segment.pii && !c.sales.pii);
  assert.strictEqual(c._truth.type, 'truth');
  assert.strictEqual(s.config.time, 'order_date');
  assert.strictEqual(s.config.target, 'sales');
  assert.deepStrictEqual(s.config.dims, ['segment']);
  assert.ok(s.config.drivers.includes('discount'));
  assert.strictEqual(s.template, null);
});

test('inferSchema detects the retail and bank templates', () => {
  const d = A.data.retail(7);
  const csv = A.toCSV(d.rows.slice(0, 400));
  const s = A.inferSchema(A.parseCSV(csv));
  assert.strictEqual(s.template, 'retail');
  assert.deepStrictEqual(s.config, d.config);
  const pii = s.columns.filter((c) => c.pii).map((c) => c.name).sort();
  assert.deepStrictEqual(pii, ['manager_email', 'manager_phone']);
  const b = A.data.bank(11);
  const sb = A.inferSchema(b.rows.slice(0, 300));
  assert.strictEqual(sb.template, 'bank');
  assert.deepStrictEqual(sb.columns.filter((c) => c.pii).map((c) => c.name).sort(), ['card_number', 'customer_email']);
});
