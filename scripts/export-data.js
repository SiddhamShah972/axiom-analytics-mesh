#!/usr/bin/env node
// Writes the demo datasets to data/*.csv (and, from M9, data/engine_results.json) for the Python/SQL layer.
const fs = require('fs');
const path = require('path');
const A = require('../app/engine.js');

const out = path.join(__dirname, '..', 'data');
fs.mkdirSync(out, { recursive: true });
const sets = { retail: A.data.retail(7), bank: A.data.bank(11) };
for (const [k, d] of Object.entries(sets)) {
  fs.writeFileSync(path.join(out, k + '.csv'), A.toCSV(d.rows));
  console.log('wrote data/' + k + '.csv', d.rows.length, 'rows');
}
