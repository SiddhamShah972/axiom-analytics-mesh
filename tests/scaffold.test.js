const test = require('node:test');
const assert = require('node:assert');
test('engine loads as a UMD module in Node', () => {
  const A = require('../app/engine.js');
  assert.ok(A && typeof A.VERSION === 'string');
});
