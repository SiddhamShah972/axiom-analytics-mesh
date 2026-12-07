/* AXIOM engine — agents, models and data.
   Runs in the browser (window.AXIOM) and in Node (module.exports). Never touches the DOM. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AXIOM = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const VERSION = '1.0.0';

  /* ======================================================================
     U — utilities
     ====================================================================== */
  const DAY = 86400000;
  const U = {};

  // Park–Miller minimal standard generator (s = s·16807 mod 2^31−1).
  U.rng = function (seed) {
    let s = Math.floor(Math.abs(seed || 1)) % 2147483647;
    if (s <= 0) s += 2147483646;
    const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    // Box–Muller transform (one value per pair, so the draw count is fixed).
    r.randn = () => Math.sqrt(-2 * Math.log(r())) * Math.cos(2 * Math.PI * r());
    r.int = (n) => Math.floor(r() * n);
    r.pick = (a) => a[Math.floor(r() * a.length)];
    return r;
  };

  U.sum = (a) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]; return s; };
  U.mean = (a) => (a.length ? U.sum(a) / a.length : NaN);
  U.sorted = (a) => Array.from(a).sort((x, y) => x - y);
  // Linear-interpolation quantile (Hyndman–Fan type 7, as numpy/R default).
  U.quantileSorted = (s, p) => {
    if (!s.length) return NaN;
    const h = (s.length - 1) * p, lo = Math.floor(h), hi = Math.ceil(h);
    return s[lo] + (h - lo) * (s[hi] - s[lo]);
  };
  U.quantile = (a, p) => U.quantileSorted(U.sorted(a), p);
  U.median = (a) => U.quantile(a, 0.5);
  U.variance = (a) => {
    const n = a.length; if (n < 2) return 0;
    const m = U.mean(a); let s = 0;
    for (let i = 0; i < n; i++) s += (a[i] - m) * (a[i] - m);
    return s / (n - 1);
  };
  U.std = (a) => Math.sqrt(U.variance(a));
  U.mad = (a) => { const m = U.median(a); return U.median(Array.from(a, (x) => Math.abs(x - m))); };
  U.corr = (x, y) => {
    const n = Math.min(x.length, y.length); if (n < 2) return 0;
    let mx = 0, my = 0;
    for (let i = 0; i < n; i++) { mx += x[i]; my += y[i]; }
    mx /= n; my /= n;
    let sxy = 0, sxx = 0, syy = 0;
    for (let i = 0; i < n; i++) {
      const dx = x[i] - mx, dy = y[i] - my;
      sxy += dx * dy; sxx += dx * dx; syy += dy * dy;
    }
    return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : 0;
  };
  U.skew = (a) => {
    const n = a.length; if (n < 3) return 0;
    const m = U.mean(a); let m2 = 0, m3 = 0;
    for (let i = 0; i < n; i++) { const d = a[i] - m; m2 += d * d; m3 += d * d * d; }
    m2 /= n; m3 /= n;
    return m2 > 0 ? m3 / Math.pow(m2, 1.5) : 0;
  };
  U.round = (x, d = 2) => { const f = Math.pow(10, d); return Math.round(x * f) / f; };
  U.clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  U.range = (n) => Array.from({ length: n }, (_, i) => i);

  // UTC dates; strings are 'YYYY-MM-DD'.
  U.DAY = DAY;
  U.parseDate = (s) => {
    if (typeof s === 'number') return s;
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s));
    return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : NaN;
  };
  U.fmtDate = (ms) => new Date(ms).toISOString().slice(0, 10);
  U.addDays = (s, k) => U.fmtDate(U.parseDate(s) + k * DAY);
  U.dow = (d) => (new Date(U.parseDate(d)).getUTCDay() + 6) % 7; // Monday = 0
  U.doy = (d) => {
    const ms = U.parseDate(d), y = new Date(ms).getUTCFullYear();
    return Math.round((ms - Date.UTC(y, 0, 1)) / DAY) + 1;
  };

  // Standard normal CDF, Abramowitz & Stegun 26.2.17 (|error| < 7.5e-8).
  U.normCdf = (x) => {
    const z = Math.abs(x), t = 1 / (1 + 0.2316419 * z);
    const poly = t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
    const p = 1 - Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI) * poly;
    return x >= 0 ? p : 1 - p;
  };
  // ln Γ(x), Lanczos approximation (g = 7, n = 9).
  const LANCZOS = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
    -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  U.lnGamma = (x) => {
    if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - U.lnGamma(1 - x);
    x -= 1; let a = LANCZOS[0]; const t = x + 7.5;
    for (let i = 1; i < 9; i++) a += LANCZOS[i] / (x + i);
    return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
  };
  // Regularized incomplete beta I_x(a,b) by Lentz continued fraction (Numerical Recipes 6.4).
  U.betaInc = (x, a, b) => {
    if (x <= 0) return 0; if (x >= 1) return 1;
    const lbt = U.lnGamma(a + b) - U.lnGamma(a) - U.lnGamma(b) + a * Math.log(x) + b * Math.log(1 - x);
    const cf = (x, a, b) => {
      const TINY = 1e-300; let c = 1, d = 1 - (a + b) * x / (a + 1);
      if (Math.abs(d) < TINY) d = TINY; d = 1 / d; let h = d;
      for (let m = 1; m <= 300; m++) {
        const m2 = 2 * m;
        let aa = m * (b - m) * x / ((a + m2 - 1) * (a + m2));
        d = 1 + aa * d; if (Math.abs(d) < TINY) d = TINY; c = 1 + aa / c; if (Math.abs(c) < TINY) c = TINY;
        d = 1 / d; h *= d * c;
        aa = -(a + m) * (a + b + m) * x / ((a + m2) * (a + m2 + 1));
        d = 1 + aa * d; if (Math.abs(d) < TINY) d = TINY; c = 1 + aa / c; if (Math.abs(c) < TINY) c = TINY;
        d = 1 / d; const del = d * c; h *= del;
        if (Math.abs(del - 1) < 3e-16) break;
      }
      return h;
    };
    return x < (a + 1) / (a + b + 2) ? Math.exp(lbt) * cf(x, a, b) / a : 1 - Math.exp(lbt) * cf(1 - x, b, a) / b;
  };
  // Two-sided p-value for a t statistic: Student t when df is given, else normal.
  U.pval = (t, df) => {
    if (!isFinite(t)) return 0;
    if (df && isFinite(df) && df > 0) return U.betaInc(df / (df + t * t), df / 2, 0.5);
    return 2 * (1 - U.normCdf(Math.abs(t)));
  };
  // Critical t for a two-sided 95% interval (bisection on pval).
  U.tcrit = (df, alpha = 0.05) => {
    if (!df || df > 1e6) return 1.959963985;
    let lo = 0, hi = 50;
    for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; if (U.pval(m, df) > alpha) lo = m; else hi = m; }
    return (lo + hi) / 2;
  };

  // UTF-8 bytes of a string.
  U.utf8 = (str) => {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str);
    const out = []; const s = unescape(encodeURIComponent(str));
    for (let i = 0; i < s.length; i++) out.push(s.charCodeAt(i));
    return Uint8Array.from(out);
  };
  // Synchronous SHA-256 (FIPS 180-4) of a UTF-8 string → lowercase hex.
  const K256 = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);
  U.sha256 = (str) => {
    const msg = U.utf8(str), len = msg.length;
    const nBlocks = ((len + 9 + 63) >> 6);
    const buf = new Uint8Array(nBlocks * 64);
    buf.set(msg); buf[len] = 0x80;
    const bits = len * 8, dv = new DataView(buf.buffer);
    dv.setUint32(buf.length - 8, Math.floor(bits / 4294967296));
    dv.setUint32(buf.length - 4, bits >>> 0);
    const H = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
    const W = new Uint32Array(64);
    const rot = (x, n) => (x >>> n) | (x << (32 - n));
    for (let b = 0; b < nBlocks; b++) {
      for (let i = 0; i < 16; i++) W[i] = dv.getUint32(b * 64 + i * 4);
      for (let i = 16; i < 64; i++) {
        const w15 = W[i - 15], w2 = W[i - 2];
        const s0 = rot(w15, 7) ^ rot(w15, 18) ^ (w15 >>> 3);
        const s1 = rot(w2, 17) ^ rot(w2, 19) ^ (w2 >>> 10);
        W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
      }
      let a = H[0], bb = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
      for (let i = 0; i < 64; i++) {
        const S1 = rot(e, 6) ^ rot(e, 11) ^ rot(e, 25);
        const ch = (e & f) ^ (~e & g);
        const t1 = (h + S1 + ch + K256[i] + W[i]) >>> 0;
        const S0 = rot(a, 2) ^ rot(a, 13) ^ rot(a, 22);
        const mj = (a & bb) ^ (a & c) ^ (bb & c);
        const t2 = (S0 + mj) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = bb; bb = a; a = (t1 + t2) >>> 0;
      }
      H[0] += a; H[1] += bb; H[2] += c; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += h;
    }
    let out = '';
    for (let i = 0; i < 8; i++) out += H[i].toString(16).padStart(8, '0');
    return out;
  };
  // FNV-1a 32-bit over UTF-8 bytes → 8 hex chars (PII tokens).
  U.fnv1a = (str) => {
    const b = U.utf8(String(str)); let h = 0x811c9dc5;
    for (let i = 0; i < b.length; i++) { h ^= b[i]; h = Math.imul(h, 0x01000193) >>> 0; }
    return h.toString(16).padStart(8, '0');
  };
  U.fmtMoney = (x, cur = 'USD') => {
    const sym = cur === 'USD' ? '$' : cur === 'GBP' ? '£' : cur === 'EUR' ? '€' : '';
    const a = Math.abs(x), s = x < 0 ? '−' : '';
    if (a >= 1e9) return s + sym + (a / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return s + sym + (a / 1e6).toFixed(2) + 'M';
    if (a >= 1e4) return s + sym + (a / 1e3).toFixed(1) + 'k';
    return s + sym + a.toFixed(a >= 100 ? 0 : 2);
  };
  U.fmtPct = (x, d = 1) => (x > 0 ? '+' : x < 0 ? '−' : '') + Math.abs(x * 100).toFixed(d) + '%';
  U.fmtNum = (x, d = 0) => (Math.abs(x) >= 1e6 ? (x / 1e6).toFixed(2) + 'M' : Math.abs(x) >= 1e4 ? (x / 1e3).toFixed(1) + 'k' : x.toFixed(d));
  U.clone = (o) => JSON.parse(JSON.stringify(o));

  /* ======================================================================
     data — synthetic demo generators and industry templates
     ====================================================================== */
  const data = {};
  data.templates = {
    retail: {
      name: 'Retail',
      requires: ['date', 'store', 'category', 'units', 'price', 'revenue'],
      config: () => ({
        time: 'date', target: 'revenue', metrics: ['revenue', 'units', 'gross_profit'],
        dims: ['store', 'region', 'category'], pairs: ['store', 'category'],
        drivers: ['price', 'marketing_spend', 'promo', 'temperature'], entity: ['store', 'category'],
        group: 'region', currency: 'USD', contamination: 0.003, streamDays: 140,
        assumptions: { safetyStockDays: 10, carryingCost: 0.22, analystHours: 40, analystCost: 85, cyclesPerYear: 12 },
      }),
    },
    bank: {
      name: 'Banking / Fraud',
      requires: ['date', 'account_id', 'merchant_category', 'channel', 'amount'],
      config: () => ({
        time: 'date', target: 'amount', metrics: ['amount', '__count'],
        dims: ['merchant_category', 'channel', 'country'], pairs: ['merchant_category', 'channel'],
        drivers: [], entity: ['account_id'], group: null, currency: 'USD', contamination: 0.015, streamDays: 50,
        assumptions: { reviewMinutes: 8, analystCost: 60, recoveryRate: 0.7, analystHours: 40, cyclesPerYear: 12 },
      }),
    },
  };

  // Demo A — "Northwind Retail" (SPEC §2.3).
  data.retail = function (seed = 7) {
    const r = U.rng(seed);
    const start = U.parseDate('2025-01-01'), N = 540;
    const stores = [['S1', 'North', 1.25], ['S2', 'North', 0.90], ['S3', 'South', 1.10], ['S4', 'South', 0.80],
      ['S5', 'East', 1.00], ['S6', 'East', 1.15], ['S7', 'West', 0.95], ['S8', 'West', 1.05]];
    const cats = [['Grocery', 120, 6.5, 0.22, -0.6], ['Electronics', 14, 180, 0.18, -1.6], ['Apparel', 40, 35, 0.45, -1.4],
      ['Home', 25, 55, 0.35, -1.1], ['Beauty', 35, 22, 0.50, -1.2]];
    const weekly = [0.92, 0.88, 0.90, 0.95, 1.05, 1.22, 1.12];
    const rows = [];
    for (let d = 0; d < N; d++) {
      const ms = start + d * DAY, date = U.fmtDate(ms), doy = U.doy(ms), dw = U.dow(ms);
      const dt = new Date(ms), mo = dt.getUTCMonth(), dd = dt.getUTCDate();
      const holiday = (mo === 10 && dd >= 15) || mo === 11;
      const trend = 1 + 0.00035 * d, yearly = 1 + 0.08 * Math.sin(2 * Math.PI * (doy - 80) / 365);
      const dayRows = [];
      for (const [store, region, size] of stores) {
        const temp = 15 + 11 * Math.sin(2 * Math.PI * (doy - 110) / 365) + 2.5 * r.randn();
        let spend = 900 * size * (1 + 0.35 * (r() - 0.5));
        if (r() < 0.10) spend *= 1.8;
        const mEff = 1 + 0.12 * Math.log(1 + spend / 600);
        const sn = store.slice(1);
        for (const [cat, baseUnits, bp, margin, el] of cats) {
          const promo = r() < 0.09 ? 1 : 0;
          let price = bp * (1 - 0.15 * promo) * (1 + 0.03 * r.randn());
          let truth = '', stockout = 0;
          if (store === 'S6' && cat === 'Apparel' && d >= 480 && d <= 482) { price = 0.5 * bp; truth = 'D'; }
          price = U.round(price, 2);
          const hol = holiday ? (cat === 'Electronics' ? 1.45 : 1.18) : 1;
          const tEff = cat === 'Apparel' || cat === 'Beauty' ? 1 + 0.004 * (temp - 15) : 1;
          const pEff = Math.pow(price / bp, el);
          const noise = Math.exp(0.07 * r.randn());
          let u = trend * weekly[dw] * yearly * hol * tEff * mEff * pEff * noise * baseUnits * size;
          if (store === 'S3' && cat === 'Electronics' && d >= 200 && d <= 205) { u *= 0.12; stockout = 1; truth = 'A'; }
          if (store === 'S5' && (d === 310 || d === 311)) { u *= 0.04; truth = 'B'; }
          if (region === 'West' && d >= 430) { u *= 0.82; truth = truth || 'E'; }
          const units = Math.round(u);
          const revenue = U.round(units * price, 2), cost = U.round(units * bp * (1 - margin), 2);
          const blankTemp = r() < 0.006;
          dayRows.push({
            date, store, region, category: cat, units, price, revenue, cost,
            gross_profit: U.round(revenue - cost, 2), marketing_spend: U.round(spend / 5, 2), promo,
            temperature: blankTemp ? null : U.round(temp, 1), stockout,
            manager_email: 'manager.s' + sn + '@northwind-retail.example', manager_phone: '+1-555-010-' + sn.padStart(4, '0'),
            _truth: truth,
          });
        }
      }
      rows.push(...dayRows);
      if (d === 365) { // incident C: S2's five rows replayed twice by a duplicated feed
        const s2 = dayRows.filter((x) => x.store === 'S2');
        s2.forEach((x) => { x._truth = 'C'; });
        for (let k = 0; k < 2; k++) s2.forEach((x) => rows.push(Object.assign({}, x)));
      }
    }
    const day = (k) => U.fmtDate(start + k * DAY);
    return {
      name: 'Northwind Retail', synthetic: true, template: 'retail', rows, config: data.templates.retail.config(),
      truth: [
        { id: 'A', type: 'stockout', label: 'Stockout · S3 × Electronics', start: day(200), end: day(205), keys: { store: 'S3', category: 'Electronics' } },
        { id: 'B', type: 'outage', label: 'POS outage · S5', start: day(310), end: day(311), keys: { store: 'S5' } },
        { id: 'C', type: 'duplicate', label: 'Duplicated feed · S2', start: day(365), end: day(365), keys: { store: 'S2' } },
        { id: 'D', type: 'pricing', label: 'Pricing error · S6 × Apparel', start: day(480), end: day(482), keys: { store: 'S6', category: 'Apparel' } },
        { id: 'E', type: 'break', label: 'Competitor entry · West −18%', start: day(430), end: day(N - 1), keys: { region: 'West' } },
      ],
    };
  };

  // Demo B — "Meridian Bank transactions" (SPEC §2.4).
  data.bank = function (seed = 11) {
    const r = U.rng(seed);
    const start = U.parseDate('2026-03-01'), N = 120, NA = 1500;
    const countries = ['US', 'GB', 'CA', 'MX', 'DE', 'FR', 'ES', 'JP'];
    const accts = [];
    for (let i = 0; i < NA; i++) {
      const home = r() < 0.85 ? 'US' : r.pick(['GB', 'CA', 'MX', 'DE']);
      const card = '4' + U.range(15).map(() => r.int(10)).join('');
      accts.push({
        id: 'AC' + (10000 + i), home, level: Math.exp(0.5 * r.randn()),
        card: card.replace(/(\d{4})(?=\d)/g, '$1-'), email: 'customer' + (10000 + i) + '@mail.example',
      });
    }
    // [name, weight, median amount, log-sd, channels [[name, p]]]
    const cats = [
      ['Grocery', 0.22, 45, 0.6, [['POS', 1]]], ['Fuel', 0.12, 40, 0.4, [['POS', 1]]],
      ['Restaurants', 0.18, 32, 0.6, [['POS', 0.85], ['Online', 0.15]]], ['Travel', 0.05, 320, 0.9, [['Online', 0.7], ['POS', 0.3]]],
      ['Electronics', 0.05, 120, 0.8, [['POS', 0.6], ['Online', 0.4]]], ['Online Retail', 0.16, 55, 0.8, [['Online', 1]]],
      ['Utilities', 0.08, 110, 0.5, [['Online', 0.6], ['Wire', 0.4]]], ['Cash', 0.14, 80, 0.6, [['ATM', 1]]],
    ];
    const pickW = (items, w) => { let u = r(), i = 0; for (; i < items.length - 1; i++) { u -= w(items[i]); if (u < 0) break; } return items[i]; };
    const hourOf = () => ((Math.round((r() < 0.5 ? 12 : 18) + 3 * r.randn()) % 24) + 24) % 24;
    const abroad = (home) => r.pick(countries.filter((c) => c !== home));
    const tx = (d, a, cat, ch, country, amount, hour, truth) => ({
      date: U.fmtDate(start + d * DAY), hour, account_id: a.id, merchant_category: cat, channel: ch, country,
      amount: U.round(amount, 2), card_number: a.card, customer_email: a.email, _truth: truth,
    });
    const f2days = U.range(30).map(() => 40 + r.int(71));
    const rows = [];
    for (let d = 0; d < N; d++) {
      const wk = U.dow(start + d * DAY) >= 5;
      const n = Math.round(210 * (wk ? 1.15 : 1) * (1 + 0.06 * r.randn()));
      const day = [];
      for (let k = 0; k < n; k++) {
        const a = accts[r.int(NA)], c = pickW(cats, (x) => x[1]);
        const ch = pickW(c[4], (x) => x[1])[0];
        let hour = hourOf(), amount = c[2] * a.level * Math.exp(c[3] * r.randn()), truth = '';
        const country = r() < 0.02 ? abroad(a.home) : a.home;
        if (r() < 0.002) { hour = (22 + r.int(5)) % 24; amount *= 3; truth = 'BG'; } // subtle background fraud
        day.push(tx(d, a, c[0], ch, country, amount, hour, truth));
      }
      if (d >= 70 && d <= 72) for (let k = 0; k < 60; k++) // F1 card testing
        day.push(tx(d, accts[r.int(NA)], 'Online Retail', 'Online', 'ZZ', 1 + 4 * r(), 1 + r.int(4), 'F1'));
      for (const fd of f2days) if (fd === d) { // F2 account takeover
        const a = accts[r.int(NA)];
        day.push(tx(d, a, 'Travel', 'Wire', abroad(a.home), 3000 + 6000 * r(), r.int(6), 'F2'));
      }
      if (d === 95 || d === 96) for (let k = 0; k < 80; k++) { // F3 merchant compromise
        const a = accts[r.int(NA)];
        day.push(tx(d, a, 'Electronics', 'Online', a.home, 800 + 1700 * r(), hourOf(), 'F3'));
      }
      day.sort((x, y) => x.hour - y.hour);
      rows.push(...day);
    }
    const day = (k) => U.fmtDate(start + k * DAY);
    return {
      name: 'Meridian Bank transactions', synthetic: true, template: 'bank', rows, config: data.templates.bank.config(),
      truth: [
        { id: 'F1', type: 'fraud', label: 'Card testing · Online Retail', start: day(70), end: day(72), keys: { merchant_category: 'Online Retail', channel: 'Online', country: 'ZZ' } },
        { id: 'F2', type: 'fraud', label: 'Account takeover · Wire', start: day(40), end: day(110), keys: { channel: 'Wire' } },
        { id: 'F3', type: 'fraud', label: 'Merchant compromise · Electronics Online', start: day(95), end: day(96), keys: { merchant_category: 'Electronics', channel: 'Online' } },
      ],
    };
  };

  /* ======================================================================
     CSV parsing and schema inference
     ====================================================================== */
  // RFC-4180-ish: quoted fields, "" escapes, CRLF/LF, optional trailing newline. Values stay text.
  function parseCSV(text) {
    text = String(text).replace(/^﻿/, '');
    const recs = []; let row = [], f = '', i = 0, q = false;
    const n = text.length;
    while (i < n) {
      const c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { f += '"'; i += 2; continue; } q = false; i++; continue; }
        f += c; i++; continue;
      }
      if (c === '"') { q = true; i++; continue; }
      if (c === ',') { row.push(f); f = ''; i++; continue; }
      if (c === '\r' || c === '\n') {
        row.push(f); f = ''; recs.push(row); row = [];
        if (c === '\r' && text[i + 1] === '\n') i++;
        i++; continue;
      }
      f += c; i++;
    }
    if (f !== '' || row.length) { row.push(f); recs.push(row); }
    const nonEmpty = recs.filter((r) => !(r.length === 1 && r[0] === ''));
    if (!nonEmpty.length) return [];
    const head = nonEmpty[0].map((h) => h.trim());
    return nonEmpty.slice(1).map((r) => { const o = {}; head.forEach((h, j) => { o[h] = r[j] !== undefined ? r[j] : ''; }); return o; });
  }
  function toCSV(rows, cols) {
    cols = cols || Object.keys(rows[0] || {});
    const esc = (v) => {
      if (v === null || v === undefined) return '';
      const s = String(v);
      return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    return cols.join(',') + '\n' + rows.map((r) => cols.map((c) => esc(r[c])).join(',')).join('\n') + '\n';
  }

  const PII_NAME = /email|phone|ssn|card|name|address|dob|passport/i;
  const RE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const RE_PHONE = /^\+?[\d\s().-]{7,20}$/;
  const isBlank = (v) => v === null || v === undefined || v === '';
  const isPhone = (s) => { if (/^\d{4}-\d{2}-\d{2}/.test(s)) return false; const dg = s.replace(/\D/g, ''); return RE_PHONE.test(s) && dg.length >= 7 && dg.length <= 15 && /[+\s().-]/.test(s); };
  const isCard = (s) => { const t = s.replace(/[\s-]/g, ''); return /^\d{13,19}$/.test(t); };
  const piiKind = (name, values) => {
    if (PII_NAME.test(name)) return 'name:' + (name.match(PII_NAME)[0].toLowerCase());
    const sample = values.slice(0, 200).map(String);
    if (!sample.length) return null;
    const share = (fn) => sample.filter(fn).length / sample.length;
    if (share((s) => RE_EMAIL.test(s)) >= 0.5) return 'value:email';
    if (share(isCard) >= 0.5) return 'value:card';
    if (share(isPhone) >= 0.5) return 'value:phone';
    return null;
  };
  const isNum = (v) => typeof v === 'number' ? isFinite(v) : (typeof v === 'string' && v.trim() !== '' && isFinite(Number(v)));

  // Column types, PII and proposed roles (SPEC §3.3), with industry template detection.
  function inferSchema(rows) {
    const cols = rows.length ? Object.keys(rows[0]) : [];
    const columns = cols.map((name) => {
      const vals = []; let missing = 0;
      for (const r of rows) { const v = r[name]; if (isBlank(v)) missing++; else vals.push(v); }
      const c = { name, missing, missingPct: rows.length ? missing / rows.length : 0, hidden: name[0] === '_' };
      if (c.hidden) { c.type = 'truth'; return c; }
      const nv = vals.length || 1;
      const nDate = vals.filter((v) => /^\d{4}-\d{2}-\d{2}/.test(String(v))).length;
      const nNum = vals.filter(isNum).length;
      c.type = nDate / nv >= 0.95 && vals.length ? 'date' : nNum / nv >= 0.95 && vals.length ? 'numeric' : 'categorical';
      const pk = c.type === 'date' ? null : piiKind(name, vals);
      c.pii = !!pk; c.piiReason = pk;
      const uniq = new Set(vals.map(String)); c.unique = uniq.size;
      if (c.type === 'numeric') {
        const xs = vals.filter(isNum).map(Number);
        c.variance = U.variance(xs); c.min = Math.min(...xs.slice(0, 1e5)); c.max = Math.max(...xs.slice(0, 1e5));
        c.binary = uniq.size <= 2 && xs.every((x) => x === 0 || x === 1);
      }
      return c;
    });
    const byName = Object.fromEntries(columns.map((c) => [c.name, c]));
    const has = (n) => !!byName[n];
    let template = null;
    for (const [k, t] of Object.entries(data.templates)) if (t.requires.every(has)) { template = k; break; }
    let config;
    if (template) {
      config = data.templates[template].config();
      config.dims = config.dims.filter(has); config.drivers = config.drivers.filter(has);
      config.metrics = config.metrics.filter((m) => m === '__count' || has(m));
      config.entity = config.entity.filter(has);
      if (config.pairs && !config.pairs.every(has)) config.pairs = null;
      if (config.group && !has(config.group)) config.group = null;
    } else config = proposeConfig(rows, columns);
    for (const c of columns) c.role = roleOf(c.name, config, c);
    return { columns, config, template };
  }
  function roleOf(name, cfg, c) {
    if (c && c.hidden) return 'ground truth (hidden)';
    if (c && c.pii) return 'PII';
    if (name === cfg.time) return 'time';
    if (name === cfg.target) return 'target';
    if (cfg.metrics.includes(name)) return 'metric';
    if (cfg.entity.includes(name) && !cfg.dims.includes(name)) return 'entity';
    if (cfg.dims.includes(name)) return cfg.entity.includes(name) ? 'dimension · entity' : 'dimension';
    if (cfg.drivers.includes(name)) return 'driver';
    return '—';
  }
  function proposeConfig(rows, columns) {
    const num = columns.filter((c) => c.type === 'numeric' && !c.pii);
    const cat = columns.filter((c) => c.type === 'categorical' && !c.pii);
    const time = (columns.find((c) => c.type === 'date') || {}).name || null;
    const tc = num.find((c) => /revenue|sales|amount|value|total|gmv/i.test(c.name)) ||
      num.slice().sort((a, b) => b.variance - a.variance)[0];
    const target = tc ? tc.name : null;
    const dims = cat.filter((c) => c.unique >= 2 && c.unique <= 50).map((c) => c.name);
    const ent = cat.filter((c) => c.unique <= 5000).sort((a, b) => b.unique - a.unique)[0];
    const metrics = [target].concat(num.filter((c) => c.name !== target && /units|qty|quantity|profit|orders|volume/i.test(c.name)).slice(0, 2).map((c) => c.name));
    if (metrics.length === 1) metrics.push('__count');
    const y = rows.map((r) => Number(r[target]));
    const leak = (n) => { const x = rows.map((r) => Number(r[n])); const ok = x.map((v, i) => isFinite(v) && isFinite(y[i])); return Math.abs(U.corr(x.filter((_, i) => ok[i]), y.filter((_, i) => ok[i]))) > 0.95; };
    const drivers = num.filter((c) => c.name !== target && !metrics.includes(c.name) && !leak(c.name)).map((c) => c.name);
    const byU = (n) => (cat.find((c) => c.name === n) || {}).unique || 0;
    let pairs = null;
    if (dims.length >= 2) {
      const sorted = dims.slice().sort((a, b) => byU(a) - byU(b));
      for (let i = 0; i < sorted.length && !pairs; i++) for (let j = i + 1; j < sorted.length; j++) if (byU(sorted[i]) * byU(sorted[j]) <= 60) { pairs = [sorted[j], sorted[i]]; break; }
    }
    const group = dims.length ? dims.slice().sort((a, b) => byU(a) - byU(b))[0] : null;
    const days = time ? new Set(rows.map((r) => String(r[time]).slice(0, 10))).size : 0;
    return {
      time, target, metrics, dims, pairs, drivers, entity: ent ? [ent.name] : [], group, currency: 'USD',
      contamination: 0.01, streamDays: Math.max(14, Math.min(140, Math.floor(days / 3))),
      assumptions: { safetyStockDays: 10, carryingCost: 0.22, analystHours: 40, analystCost: 85, cyclesPerYear: 12 },
    };
  }
  // Convert text values to typed values per schema (numeric → Number, blank → null).
  function applySchema(rows, schema) {
    const types = Object.fromEntries(schema.columns.map((c) => [c.name, c.type]));
    return rows.map((r) => {
      const o = {};
      for (const k in r) {
        const v = r[k], t = types[k];
        if (t === 'truth') o[k] = isBlank(v) ? '' : String(v);
        else if (isBlank(v)) o[k] = null;
        else if (t === 'numeric') o[k] = isNum(v) ? Number(v) : null;
        else if (t === 'date') o[k] = String(v).slice(0, 10);
        else o[k] = String(v);
      }
      return o;
    });
  }
  function datasetFromCSV(text, name) {
    const raw = parseCSV(text);
    const schema = inferSchema(raw);
    return { name: name || 'Uploaded CSV', synthetic: false, template: schema.template, rows: applySchema(raw, schema), config: schema.config, truth: null };
  }

  /* ======================================================================
     Bus, agents and trust
     ====================================================================== */
  U.betaInv = (p, a, b) => {
    let lo = 0, hi = 1;
    for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (U.betaInc(m, a, b) < p) lo = m; else hi = m; }
    return (lo + hi) / 2;
  };
  // Trust = posterior mean of Beta(a, b) with a 90% equal-tailed interval.
  const trustOf = (t) => ({ a: t.a, b: t.b, mean: t.a / (t.a + t.b), lo: U.betaInv(0.05, t.a, t.b), hi: U.betaInv(0.95, t.a, t.b) });

  const AGENT_LIST = [
    ['conductor', 'Conductor', 'Orchestrates the mesh: schedules agents, routes dialogues, triggers retraining'],
    ['guardian', 'Guardian', 'PII detection and masking; hash-chained audit log'],
    ['sentinel', 'Sentinel', 'Data quality: duplicates, missing values, invalid targets'],
    ['profiler', 'Profiler', 'Schema, roles and daily aggregates'],
    ['oracle', 'Oracle', 'Forecasting ensemble with conformal intervals'],
    ['hawk', 'Hawk', 'Time-series incidents and isolation-forest row anomalies'],
    ['lens', 'Lens', 'Driver models, change attribution, what-if and ROI'],
    ['cartographer', 'Cartographer', 'Entity segmentation (k-means, PCA)'],
    ['tectonic', 'Tectonic', 'Structural breaks in segment shares'],
    ['critic', 'Critic', 'Verifies every finding; updates agent trust'],
    ['strategist', 'Strategist', 'Ranks dollar-valued actions'],
    ['narrator', 'Narrator', 'Headline, executive brief and chart explanations'],
  ];

  class Bus {
    constructor() {
      this.log = []; this.subs = {};
      this.agents = Object.fromEntries(AGENT_LIST.map(([id, name, role]) =>
        [id, { id, name, role, trust: { a: 2, b: 1 }, sent: 0, received: 0, status: 'idle', history: [] }]));
    }
    post(m) {
      const msg = { step: this.log.length, from: m.from, to: m.to || '*', topic: m.topic, text: m.text, data: m.data === undefined ? null : m.data };
      if (m.dialogue) msg.dialogue = m.dialogue;
      this.log.push(msg);
      if (this.agents[msg.from]) this.agents[msg.from].sent++;
      if (msg.to !== '*' && this.agents[msg.to]) this.agents[msg.to].received++;
      if (msg.to === '*' && this.agents.conductor && msg.from !== 'conductor') this.agents.conductor.received++;
      (this.subs[msg.topic] || []).forEach((fn) => fn(msg));
      return msg;
    }
    on(topic, fn) { (this.subs[topic] = this.subs[topic] || []).push(fn); }
    vote(id, ok) { const t = this.agents[id].trust; if (ok) t.a += 1; else t.b += 1; }
    snapshot() {
      return Object.values(this.agents).map((a) => ({ id: a.id, name: a.name, role: a.role, trust: trustOf(a.trust), sent: a.sent, received: a.received, status: a.status }));
    }
  }

  /* ======================================================================
     Guardian — PII masking and hash-chained audit log
     ====================================================================== */
  const GENESIS = '0'.repeat(64);
  const auditHash = (e) => U.sha256([e.prev, e.i, e.ts, e.actor, e.action, e.detail].join('|'));
  function makeAudit(opts) {
    const log = [];
    const base = opts && opts.now !== undefined ? opts.now : null;
    log.add = (actor, action, detail) => {
      const i = log.length;
      const ts = new Date(base !== null ? base + i * 1000 : Date.now()).toISOString();
      const e = { i, ts, actor, action, detail: String(detail), prev: i ? log[i - 1].hash : GENESIS };
      e.hash = auditHash(e);
      log.push(e);
      return e;
    };
    return log;
  }
  // Returns the first index whose hash or back-link does not verify, or −1 if the chain is intact.
  function verifyAudit(audit) {
    for (let i = 0; i < audit.length; i++) {
      const e = audit[i];
      if (e.prev !== (i ? audit[i - 1].hash : GENESIS)) return i;
      if (auditHash(e) !== e.hash) return i;
    }
    return -1;
  }
  const maskValue = (v) => (isBlank(v) ? v : 'pii_' + U.fnv1a(v));
  function detectPII(rows) {
    const cols = rows.length ? Object.keys(rows[0]) : [];
    const out = [];
    for (const c of cols) {
      if (c[0] === '_') continue;
      const vals = [];
      for (let i = 0; i < rows.length && vals.length < 200; i++) if (!isBlank(rows[i][c])) vals.push(rows[i][c]);
      const strVals = vals.filter((v) => typeof v === 'string' || (typeof v === 'number' && Number.isInteger(v) && String(v).length >= 13));
      const k = piiKind(c, strVals);
      if (k) out.push({ column: c, reason: k, example: vals.length ? maskValue(vals[0]) : null });
    }
    return out;
  }
  function guardianRun(ctx, bus) {
    const pii = detectPII(ctx.rows);
    const cols = pii.map((p) => p.column);
    ctx.rows = cols.length ? ctx.rows.map((r) => { const o = Object.assign({}, r); for (const c of cols) o[c] = maskValue(o[c]); return o; }) : ctx.rows;
    ctx.piiCols = cols;
    ctx.audit.add('Guardian', 'pii.mask', cols.length ? 'masked ' + cols.length + ' PII column(s): ' + pii.map((p) => p.column + ' [' + p.reason + ']').join(', ') + ' on ' + ctx.rows.length + ' rows' : 'no PII columns detected');
    bus.post({ from: 'guardian', topic: 'pii.masked', text: cols.length
      ? 'Guardian: masked ' + cols.length + ' PII column(s) (' + cols.join(', ') + ') with FNV-1a tokens across ' + ctx.rows.length.toLocaleString('en-US') + ' rows; downstream agents see tokens only.'
      : 'Guardian: no PII detected in ' + Object.keys(ctx.rows[0] || {}).length + ' columns.', data: { columns: cols } });
    return { columns: pii, maskedRows: ctx.rows.length };
  }

  /* ======================================================================
     Sentinel — data quality
     ====================================================================== */
  function sentinelRun(ctx, bus) {
    const cfg = ctx.config, rows0 = ctx.rows, n0 = rows0.length;
    const cols = Object.keys(rows0[0] || {}).filter((c) => c[0] !== '_');
    const seen = new Set(), rows = [];
    let dups = 0;
    const dupDates = {};
    for (const r of rows0) {
      const key = cols.map((c) => (r[c] === null || r[c] === undefined ? '\u0000' : r[c])).join('\u0001');
      if (seen.has(key)) { dups++; const d = r[cfg.time]; dupDates[d] = (dupDates[d] || 0) + 1; continue; }
      seen.add(key); rows.push(r);
    }
    // invalid time / target
    let badTime = 0, badTarget = 0, negTarget = 0;
    const kept = [];
    for (const r of rows) {
      if (!r[cfg.time] || !isFinite(U.parseDate(r[cfg.time]))) { badTime++; continue; }
      const y = r[cfg.target];
      if (y === null || y === undefined || !isFinite(y)) { badTarget++; continue; }
      if (y < 0) negTarget++;
      kept.push(r);
    }
    // missing values and median imputation for numeric columns
    const missing = {}, imputed = {};
    const numCols = cols.filter((c) => kept.some((r) => typeof r[c] === 'number'));
    let missCells = 0;
    for (const c of cols) {
      let m = 0; for (const r of kept) if (isBlank(r[c])) m++;
      missing[c] = m; missCells += m;
    }
    let out = kept;
    const toImpute = numCols.filter((c) => missing[c] > 0);
    if (toImpute.length) {
      const med = {};
      for (const c of toImpute) med[c] = U.median(kept.filter((r) => typeof r[c] === 'number').map((r) => r[c]));
      out = kept.map((r) => {
        let o = r;
        for (const c of toImpute) if (isBlank(r[c])) { if (o === r) o = Object.assign({}, r); o[c] = med[c]; }
        return o;
      });
      for (const c of toImpute) imputed[c] = { count: missing[c], value: med[c] };
    }
    // extreme outliers in metrics (report only): robust z > 10
    const outliers = {};
    for (const m of cfg.metrics) {
      if (m === '__count') continue;
      const xs = out.map((r) => r[m]).filter((x) => typeof x === 'number');
      const md = U.median(xs), s = 1.4826 * U.mad(xs) || 1;
      outliers[m] = xs.filter((x) => Math.abs(x - md) / s > 10).length;
    }
    const cells = Math.max(1, n0 * cols.length);
    const outShare = U.sum(Object.values(outliers)) / Math.max(1, out.length);
    const pen = {
      duplicates: Math.min(25, 500 * dups / Math.max(1, n0)),
      missing: Math.min(25, 200 * missCells / cells),
      invalid: Math.min(25, 200 * (badTime + badTarget) / Math.max(1, n0)),
      outliers: Math.min(25, 50 * outShare),
    };
    const score = U.round(100 - U.sum(Object.values(pen)), 1);
    const q = { rowsIn: n0, rowsOut: out.length, duplicates: dups, duplicateDates: dupDates, badTime, badTarget, negativeTarget: negTarget, missing, imputed, outliers, penalties: pen, score };
    ctx.rows = out;
    const fixedTxt = [dups ? 'removed ' + dups + ' exact duplicate rows' + (Object.keys(dupDates).length ? ' (' + Object.entries(dupDates).map(([d, k]) => k + ' on ' + d).join(', ') + ')' : '') : 'no duplicates',
      toImpute.length ? 'median-imputed ' + toImpute.map((c) => imputed[c].count + ' blank ' + c + ' (→ ' + U.round(imputed[c].value, 2) + ')').join(', ') : 'no missing numerics',
      badTime + badTarget ? 'dropped ' + (badTime + badTarget) + ' rows with invalid time/target' : null].filter(Boolean).join('; ');
    ctx.audit.add('Sentinel', 'quality.clean', fixedTxt + '; score ' + score);
    bus.post({ from: 'sentinel', topic: 'quality.report', text: 'Sentinel: ' + fixedTxt + '. Quality score ' + score + '/100 on ' + out.length.toLocaleString('en-US') + ' rows.', data: { score, duplicates: dups, imputed } });
    return q;
  }

  /* ======================================================================
     Profiler — schema, roles and daily aggregates
     ====================================================================== */
  const MEAN_DRIVER = /price|temp|rate|pct|hour|ratio/i;
  function aggregateDaily(rows, cfg) {
    const t = cfg.time;
    let lo = Infinity, hi = -Infinity;
    for (const r of rows) { const ms = U.parseDate(r[t]); if (ms < lo) lo = ms; if (ms > hi) hi = ms; }
    const n = rows.length ? Math.round((hi - lo) / DAY) + 1 : 0;
    const dates = U.range(n).map((i) => U.fmtDate(lo + i * DAY));
    const z = () => new Array(n).fill(0);
    const ms = cfg.metrics;
    const mk = () => Object.fromEntries(ms.map((m) => [m, z()]));
    const overall = mk(), dims = {}, pairs = {}, drivers = {}, dcount = {};
    for (const d of cfg.dims) dims[d] = {};
    const isMean = {};
    for (const d of cfg.drivers) {
      drivers[d] = z(); dcount[d] = z();
      isMean[d] = MEAN_DRIVER.test(d) || rows.every((r) => r[d] === 0 || r[d] === 1 || r[d] === null);
    }
    const rowDay = new Int32Array(rows.length);
    const [pa, pb] = cfg.pairs || [];
    const add = (o, m, i, v) => { o[m][i] += v; };
    for (let k = 0; k < rows.length; k++) {
      const r = rows[k], i = Math.round((U.parseDate(r[t]) - lo) / DAY);
      rowDay[k] = i;
      for (const m of ms) {
        const v = m === '__count' ? 1 : (typeof r[m] === 'number' ? r[m] : 0);
        add(overall, m, i, v);
        for (const d of cfg.dims) {
          const key = String(r[d]);
          const o = dims[d][key] || (dims[d][key] = mk());
          add(o, m, i, v);
        }
        if (pa) {
          const key = pa + '=' + r[pa] + '|' + pb + '=' + r[pb];
          const o = pairs[key] || (pairs[key] = Object.assign({ keys: { [pa]: String(r[pa]), [pb]: String(r[pb]) } }, mk()));
          add(o, m, i, v);
        }
      }
      for (const d of cfg.drivers) if (typeof r[d] === 'number') { drivers[d][i] += r[d]; dcount[d][i]++; }
    }
    for (const d of cfg.drivers) if (isMean[d]) {
      let last = 0;
      for (let i = 0; i < n; i++) { if (dcount[d][i]) { drivers[d][i] /= dcount[d][i]; last = drivers[d][i]; } else drivers[d][i] = last; }
    }
    return { dates, n, overall, dims, pairs, drivers, driverAgg: Object.fromEntries(cfg.drivers.map((d) => [d, isMean[d] ? 'mean' : 'sum'])), rowDay };
  }
  function profilerRun(ctx, bus) {
    const schema = inferSchema(ctx.rows);
    const cfg = ctx.config;
    for (const c of schema.columns) { if (ctx.piiCols.includes(c.name)) c.pii = true; c.role = roleOf(c.name, cfg, c); }
    const daily = aggregateDaily(ctx.rows, cfg);
    ctx.rowDay = daily.rowDay;
    const nPairs = Object.keys(daily.pairs).length;
    ctx.audit.add('Profiler', 'profile', schema.columns.length + ' columns; ' + daily.n + ' days; ' + cfg.dims.length + ' dims; ' + nPairs + ' pair series');
    bus.post({ from: 'profiler', topic: 'data.profiled', text: 'Profiler: ' + schema.columns.filter((c) => !c.hidden).length + ' columns typed; time=' + cfg.time + ', target=' + cfg.target + ', ' + cfg.dims.length + ' dims, ' + cfg.drivers.length + ' drivers; ' + daily.n + ' daily points from ' + daily.dates[0] + ' to ' + daily.dates[daily.n - 1] + ' (' + (U.sum(Object.values(daily.dims).map((o) => Object.keys(o).length)) + nPairs + 1) + ' series per metric).', data: { days: daily.n } });
    return { schema, daily };
  }

  /* @@SECTIONS@@ */

  return {
    VERSION, U, data, parseCSV, toCSV, inferSchema, applySchema, datasetFromCSV,
    Bus, AGENT_LIST, trustOf, makeAudit, verifyAudit, detectPII, aggregateDaily,
    _agents: { guardianRun, sentinelRun, profilerRun },
  };
});
