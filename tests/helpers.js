// Shared fixtures: prepared contexts are cached so the suite stays fast.
const A = require('../app/engine.js');
const cache = {};
function prepared(name) {
  if (cache[name]) return cache[name];
  const ds = name === 'retail' ? A.data.retail(7) : A.data.bank(11);
  const ctx = { dataset: ds, rows: ds.rows, config: A.U.clone(ds.config), audit: A.makeAudit({ now: 0 }), piiCols: [] };
  const bus = new A.Bus();
  const G = A._agents;
  G.guardianRun(ctx, bus); ctx.quality = G.sentinelRun(ctx, bus);
  ctx.daily = G.profilerRun(ctx, bus).daily;
  return (cache[name] = { ds, ctx, bus });
}
module.exports = { A, prepared };
