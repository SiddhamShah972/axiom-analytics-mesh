const test = require('node:test');
const assert = require('node:assert');
const { U, stats } = require('../app/engine.js');

test('OLS recovers known coefficients to 1e-6 on a constructed dataset', () => {
  const r = U.rng(9), X = [], y = [], b = [2.5, -1.25, 0.75, 3.0];
  for (let i = 0; i < 500; i++) {
    const x = [1, r() * 10, r.randn(), r() < 0.5 ? 1 : 0];
    X.push(x); y.push(x.reduce((s, v, j) => s + v * b[j], 0));
  }
  const f = stats.ols(X, y);
  f.beta.forEach((v, j) => assert.ok(Math.abs(v - b[j]) < 1e-6, `beta ${j}: ${v}`));
  assert.ok(f.r2 > 0.999999);
});

test('OLS matches a hand-computed simple regression', () => {
  const xs = [1, 2, 3, 4, 5], ys = [2, 4, 5, 4, 5];
  const f = stats.ols(xs.map((x) => [1, x]), ys, { ridge: 0 });
  assert.ok(Math.abs(f.beta[0] - 2.2) < 1e-12 && Math.abs(f.beta[1] - 0.6) < 1e-12);
  assert.ok(Math.abs(f.r2 - 0.6) < 1e-12);
  // σ² = SSR/(n−k) = 2.4/3 = 0.8; SE(slope) = sqrt(0.8/10)
  assert.ok(Math.abs(f.se[1] - Math.sqrt(0.08)) < 1e-12);
  assert.ok(Math.abs(f.t[1] - 0.6 / Math.sqrt(0.08)) < 1e-10);
  assert.ok(Math.abs(f.p[1] - 0.124027) < 1e-5); // t = 2.1213, df = 3
  assert.ok(Math.abs(f.adjR2 - (1 - 0.4 * 4 / 3)) < 1e-12);
});

test('weighted OLS equals OLS on duplicated rows', () => {
  const X = [[1, 1], [1, 2], [1, 3], [1, 4]], y = [1, 3, 2, 5];
  const w = stats.ols(X, y, { weights: [1, 2, 1, 3], ridge: 0 });
  const d = stats.ols([[1, 1], [1, 2], [1, 2], [1, 3], [1, 4], [1, 4], [1, 4]], [1, 3, 3, 2, 5, 5, 5], { ridge: 0 });
  assert.ok(Math.abs(w.beta[1] - d.beta[1]) < 1e-12);
});

test('matrix inverse', () => {
  const inv = stats.invert([[4, 7], [2, 6]]);
  assert.ok(Math.abs(inv[0][0] - 0.6) < 1e-12 && Math.abs(inv[0][1] + 0.7) < 1e-12 && Math.abs(inv[1][0] + 0.2) < 1e-12);
  assert.strictEqual(stats.invert([[1, 2], [2, 4]]), null);
});

test('Holt-Winters: perfect seasonal series gives near-zero error', () => {
  const pat = [10, 12, 14, 13, 18, 25, 20];
  const y = U.range(140).map((t) => 100 + pat[t % 7]);
  const f = stats.hwGrid(y.slice(0, 112));
  const fc = stats.hwForecast(f, 28);
  assert.ok(stats.wape(y.slice(112), fc) < 1e-6, 'wape ' + stats.wape(y.slice(112), fc));
  // with linear trend, damped forecast stays close
  const y2 = U.range(140).map((t) => 100 + 0.5 * t + pat[t % 7]);
  const f2 = stats.hwGrid(y2.slice(0, 112));
  assert.ok(stats.wape(y2.slice(112), stats.hwForecast(f2, 28)) < 0.02);
  // streaming step equals refitting
  const g = stats.hwFit(y2.slice(0, 100), { alpha: 0.3, beta: 0.05, gamma: 0.15 });
  stats.hwStep(g, y2[100]);
  const h = stats.hwFit(y2.slice(0, 101), { alpha: 0.3, beta: 0.05, gamma: 0.15 });
  assert.ok(Math.abs(g.l - h.l) < 1e-9 && Math.abs(stats.hwForecast(g, 3)[2] - stats.hwForecast(h, 3)[2]) < 1e-9);
});

test('isolation forest: obvious outliers score > 0.6, inliers < 0.55', () => {
  const r = U.rng(4), a = [], b = [];
  for (let i = 0; i < 2000; i++) { a.push(r.randn()); b.push(r.randn()); }
  a.push(8, -9, 7); b.push(8, 9, -10);
  const f = stats.iforest([Float64Array.from(a), Float64Array.from(b)], { seed: 1 });
  const n = a.length;
  for (let i = n - 3; i < n; i++) assert.ok(f.scores[i] > 0.6, 'outlier ' + f.scores[i]);
  assert.ok(f.score([0, 0]) < 0.55, 'centre ' + f.score([0, 0]));
  const inl = Array.from(f.scores.slice(0, 2000)).filter((s) => s < 0.55).length;
  assert.ok(inl / 2000 > 0.9);
  assert.strictEqual(f.height, 8);
});

test('k-means++ with silhouette picks k = 3 for three separated blobs; PCA recovers the main axis', () => {
  const r = U.rng(2), X = [];
  const C = [[0, 0], [10, 0], [0, 10]];
  for (let i = 0; i < 150; i++) { const c = C[i % 3]; X.push([c[0] + r.randn(), c[1] + r.randn()]); }
  let best = null;
  for (let k = 2; k <= 5; k++) {
    const km = stats.kmeans(X, k, { seed: 3 });
    const s = stats.silhouette(X, km.labels);
    if (!best || s > best.s) best = { k, s };
  }
  assert.strictEqual(best.k, 3);
  assert.ok(best.s > 0.7);
  const L = U.range(200).map(() => { const t = r.randn() * 5; return [t, 2 * t + 0.1 * r.randn()]; });
  const p = stats.pca(stats.standardize(L).Z, 2);
  assert.ok(p.explained[0] > 0.99);
  assert.ok(Math.abs(Math.abs(p.components[0][0]) - Math.SQRT1_2) < 0.01);
});

test('mean-shift break, Page-Hinkley drift and fixed-share Hedge on synthetic step series', () => {
  const r = U.rng(5);
  const x = U.range(200).map((t) => (t < 120 ? 1 : 0.8) + 0.02 * r.randn());
  const b = stats.meanShift(x);
  assert.ok(Math.abs(b.tau - 120) <= 2);
  assert.ok(b.t < -8 && Math.abs(b.delta + 0.2) < 0.01);
  const ph = stats.pageHinkley(0.005, 0.2);
  let alarm = -1;
  for (let t = 0; t < 200; t++) { const e = (t < 120 ? 0 : -0.1) + 0.01 * r.randn(); if (ph.update(e) && alarm < 0) alarm = t; }
  assert.ok(alarm >= 120 && alarm < 130, 'alarm at ' + alarm);
  const h = stats.fixedShare(3, 10, 0.03);
  for (let t = 0; t < 50; t++) h.update([0.2, 0.05, 0.3]);
  const w = h.w;
  assert.ok(w[1] > 0.9 && Math.abs(U.sum(w) - 1) < 1e-12 && Math.min(...w) >= 0.01);
  // after a regime switch, fixed-share recovers quickly
  for (let t = 0; t < 10; t++) h.update([0.02, 0.3, 0.3]);
  assert.ok(h.w[0] > 0.8);
});
