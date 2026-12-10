// Shared fixtures: prepared contexts and full runs are cached so the suite stays fast.
const A = require('../app/engine.js');
const cache = {};
const NOW = Date.UTC(2026, 11, 1);
function make(name) { return name === 'retail' ? A.data.retail(7) : A.data.bank(11); }
function prepared(name) {
  if (cache[name]) return cache[name];
  const ds = make(name);
  const ctx = { dataset: ds, rows: ds.rows, config: A.U.clone(ds.config), audit: A.makeAudit({ now: 0 }), piiCols: [] };
  const bus = new A.Bus();
  const G = A._agents;
  G.guardianRun(ctx, bus); ctx.quality = G.sentinelRun(ctx, bus);
  ctx.daily = G.profilerRun(ctx, bus).daily;
  return (cache[name] = { ds, ctx, bus });
}
function state(name) {
  const k = 'state:' + name;
  if (!cache[k]) cache[k] = A.run(make(name), { now: NOW });
  return cache[k];
}
module.exports = { A, prepared, state, make, NOW };
