const test = require('node:test');
const assert = require('node:assert');
const { A, state } = require('./helpers.js');
const G = A.geo3d;

test('projection: origin at screen centre, up is up, near is bigger, painter order far → near', () => {
  const cam = G.camera(0, 0.6), W = 400, H = 300;
  const o = G.project([0, 0, 0], cam, W, H);
  assert.ok(Math.abs(o.x - 200) < 1e-9 && Math.abs(o.y - 150) < 1e-9);
  assert.ok(G.project([0, 0, 1], cam, W, H).y < o.y, 'higher z draws higher on screen');
  assert.ok(G.project([0, 0, 1], cam, W, H).depth < o.depth, 'camera above: raised points are nearer');
  const near = G.project([0, -1, 0], cam, W, H), far = G.project([0, 1, 0], cam, W, H);
  assert.ok(near.depth < far.depth && near.scale > far.scale && far.y < near.y);
  assert.ok(G.project([1, 0, 0], cam, W, H).x > o.x, 'x is to the right at yaw 0');
  const polys = [{ pts: [[0, 1, 0], [1, 1, 0], [1, 1, 1]] }, { pts: [[0, -1, 0], [1, -1, 0], [1, -1, 1]] }, { pts: [[-1, -1, 0], [1, -1, 0], [1, 1, 0]], layer: -1 }];
  const r = G.render(polys, cam, W, H);
  assert.strictEqual(r[0].layer, -1); assert.ok(r[1].depth > r[2].depth);
  assert.ok(G.inside(200, 150, [{ x: 100, y: 100 }, { x: 300, y: 100 }, { x: 300, y: 200 }, { x: 100, y: 200 }]));
  assert.ok(!G.inside(50, 150, [{ x: 100, y: 100 }, { x: 300, y: 100 }, { x: 300, y: 200 }, { x: 100, y: 200 }]));
});

test('retail profit surface: (0,0) equals the M11 base contribution; best point is no worse than any grid point', () => {
  const st = state('retail'), S = A.decide.surface(st);
  assert.ok(Math.abs(S.base - st.decide.scenarios[0].det.contribution) < 1e-6);
  const all = S.z.flat();
  assert.ok(all.every((v) => v <= S.best.v + 1e-9));
  assert.strictEqual(S.z.length, 25); assert.strictEqual(S.z[0].length, 25);
  assert.ok(S.observed.price[0] < 0 && S.observed.price[1] > 0);
  assert.strictEqual(A.decide.surface(state('bank')), null);
});

test('column map: retail stores sit in compass regions and West shrinks year on year', () => {
  const C = G.columns(state('retail'));
  assert.strictEqual(C.layout, 'compass'); assert.strictEqual(C.groupDim, 'region'); assert.strictEqual(C.childDim, 'store');
  assert.strictEqual(C.worst.group, 'West'); assert.ok(C.worst.growth < 0);
  const B = G.columns(state('bank'));
  assert.strictEqual(B.layout, 'grid'); assert.ok(B.cols.length >= 4);
  // colour limit is robust: below the largest |growth| when one segment is an outlier, never below 5%
  const g = B.cols.filter((c) => c.growth !== null).map((c) => Math.abs(c.growth));
  assert.ok(B.colorLim >= 0.05 && B.colorLim < Math.max(...g));
  assert.ok(B.cols.every((c) => !String(c.label).includes('=')));
});
