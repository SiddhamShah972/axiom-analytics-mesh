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
    return s + sym + (a >= 100 ? Math.round(a).toLocaleString('en-US') : a.toFixed(2));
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
    const countries = ['US', 'GB', 'CA', 'MX', 'DE'];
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
      ['Restaurants', 0.18, 32, 0.6, [['POS', 0.85], ['Online', 0.15]]], ['Travel', 0.05, 180, 0.7, [['Online', 0.7], ['POS', 0.3]]],
      ['Electronics', 0.05, 120, 0.8, [['POS', 0.6], ['Online', 0.4]]], ['Online Retail', 0.16, 55, 0.8, [['Online', 1]]],
      ['Utilities', 0.08, 110, 0.5, [['Online', 0.3], ['Wire', 0.7]]], ['Cash', 0.14, 80, 0.6, [['ATM', 1]]],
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
        day.push(tx(d, a, 'Electronics', 'Online', 'MX', 800 + 1700 * r(), r.int(24), 'F3')); // compromised foreign online merchant; scripted replay at any hour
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
        { id: 'F3', type: 'fraud', label: 'Merchant compromise · Electronics Online (MX)', start: day(95), end: day(96), keys: { merchant_category: 'Electronics', channel: 'Online', country: 'MX' } },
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
    let dups = 0, sumIn = 0, sumDup = 0, sumDrop = 0;
    const dupDates = {}, tv = (r) => (typeof r[cfg.target] === 'number' && isFinite(r[cfg.target]) ? r[cfg.target] : 0);
    for (const r of rows0) {
      sumIn += tv(r);
      const key = cols.map((c) => (r[c] === null || r[c] === undefined ? '\u0000' : r[c])).join('\u0001');
      if (seen.has(key)) { dups++; sumDup += tv(r); const d = r[cfg.time]; dupDates[d] = (dupDates[d] || 0) + 1; continue; }
      seen.add(key); rows.push(r);
    }
    // invalid time / target
    let badTime = 0, badTarget = 0, negTarget = 0;
    const kept = [];
    for (const r of rows) {
      if (!r[cfg.time] || !isFinite(U.parseDate(r[cfg.time]))) { badTime++; sumDrop += tv(r); continue; }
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
    let sumOut = 0; for (const r of out) sumOut += r[cfg.target];
    const q = { rowsIn: n0, rowsOut: out.length, sumIn, sumDuplicates: sumDup, sumDropped: sumDrop, sumOut, duplicates: dups, duplicateDates: dupDates, badTime, badTarget, negativeTarget: negTarget, missing, imputed, outliers, penalties: pen, score };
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
    const mk = () => Object.fromEntries(ms.concat('__rows').map((m) => [m, z()]));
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
      for (const m of ms.concat('__rows')) {
        const v = m === '__count' || m === '__rows' ? 1 : (typeof r[m] === 'number' ? r[m] : 0);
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
  // nest[c][d][v] = parent value of c=v in d, for every dim c nested in dim d.
  function nestMaps(rows, dims) {
    const out = {};
    for (const c of dims) for (const d of dims) {
      if (c === d) continue;
      const m = {}; let ok = true;
      for (const r of rows) { const a = String(r[c]), b = String(r[d]); if (!(a in m)) m[a] = b; else if (m[a] !== b) { ok = false; break; } }
      if (ok && Object.keys(m).length > new Set(Object.values(m)).size) (out[c] = out[c] || {})[d] = m;
    }
    return out;
  }
  function profilerRun(ctx, bus) {
    const schema = inferSchema(ctx.rows);
    const cfg = ctx.config;
    for (const c of schema.columns) { if (ctx.piiCols.includes(c.name)) c.pii = true; c.role = roleOf(c.name, cfg, c); }
    const daily = aggregateDaily(ctx.rows, cfg);
    ctx.rowDay = daily.rowDay;
    ctx.nest = nestMaps(ctx.rows, cfg.dims);
    const nPairs = Object.keys(daily.pairs).length;
    ctx.audit.add('Profiler', 'profile', schema.columns.length + ' columns; ' + daily.n + ' days; ' + cfg.dims.length + ' dims; ' + nPairs + ' pair series');
    bus.post({ from: 'profiler', topic: 'data.profiled', text: 'Profiler: ' + schema.columns.filter((c) => !c.hidden).length + ' columns typed; time=' + cfg.time + ', target=' + cfg.target + ', ' + cfg.dims.length + ' dims, ' + cfg.drivers.length + ' drivers; ' + daily.n + ' daily points from ' + daily.dates[0] + ' to ' + daily.dates[daily.n - 1] + ' (' + (U.sum(Object.values(daily.dims).map((o) => Object.keys(o).length)) + nPairs + 1) + ' series per metric).', data: { days: daily.n } });
    return { schema, daily };
  }

  /* ======================================================================
     stats — models
     ====================================================================== */
  const stats = {};

  // Gauss–Jordan inverse with partial pivoting; returns null if singular.
  stats.invert = function (A) {
    const n = A.length, M = A.map((r, i) => { const row = new Float64Array(2 * n); row.set(r); row[n + i] = 1; return row; });
    for (let c = 0; c < n; c++) {
      let p = c, best = Math.abs(M[c][c]);
      for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > best) { best = Math.abs(M[r][c]); p = r; }
      if (best < 1e-300) return null;
      if (p !== c) { const t = M[p]; M[p] = M[c]; M[c] = t; }
      const piv = M[c][c];
      for (let j = 0; j < 2 * n; j++) M[c][j] /= piv;
      for (let r = 0; r < n; r++) if (r !== c) {
        const f = M[r][c]; if (f === 0) continue;
        const Mr = M[r], Mc = M[c];
        for (let j = 0; j < 2 * n; j++) Mr[j] -= f * Mc[j];
      }
    }
    return M.map((r) => Array.from(r.slice(n)));
  };

  // OLS via normal equations, equilibrated (X'X scaled to unit diagonal) before Gauss–Jordan inversion.
  // No ridge unless the system is singular (then 1e-10 on the scaled diagonal), so estimates match
  // textbook OLS even when a driver is nearly collinear with fixed effects.
  // X: array of rows (arrays); y: array; opts.weights for WLS; opts.ridge forces a ridge; opts.names.
  stats.ols = function (X, y, opts = {}) {
    const n = X.length, k = X[0].length, w = opts.weights;
    const XtX = U.range(k).map(() => new Float64Array(k)), Xty = new Float64Array(k);
    let sw = 0, swy = 0;
    for (let i = 0; i < n; i++) {
      const xi = X[i], wi = w ? w[i] : 1, yi = y[i];
      sw += wi; swy += wi * yi;
      for (let a = 0; a < k; a++) {
        const v = xi[a] * wi; if (v === 0) continue;
        Xty[a] += v * yi;
        const row = XtX[a];
        for (let b = a; b < k; b++) row[b] += v * xi[b];
      }
    }
    for (let a = 0; a < k; a++) for (let b = 0; b < a; b++) XtX[a][b] = XtX[b][a];
    const D = XtX.map((r, a) => (r[a] > 0 ? 1 / Math.sqrt(r[a]) : 1));
    const scaled = (lam) => XtX.map((r, a) => Array.from(r, (v, b) => v * D[a] * D[b] + (a === b ? lam : 0)));
    let invS = stats.invert(scaled(opts.ridge || 0));
    if (invS && opts.ridge === undefined && !invS.every((r, a) => isFinite(r[a]) && r[a] > 0)) invS = null;
    if (!invS && opts.ridge === undefined) invS = stats.invert(scaled(1e-10));
    if (!invS) return null;
    const inv = invS.map((r, a) => r.map((v, b) => v * D[a] * D[b]));
    const beta = inv.map((r) => { let s = 0; for (let b = 0; b < k; b++) s += r[b] * Xty[b]; return s; });
    let ssr = 0, sst = 0; const ybar = swy / sw;
    const fitted = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      let f = 0; const xi = X[i]; for (let a = 0; a < k; a++) f += xi[a] * beta[a];
      fitted[i] = f; const wi = w ? w[i] : 1;
      ssr += wi * (y[i] - f) * (y[i] - f); sst += wi * (y[i] - ybar) * (y[i] - ybar);
    }
    const df = Math.max(1, n - k), s2 = ssr / df, tc = U.tcrit(df);
    const se = inv.map((r, a) => Math.sqrt(Math.max(0, s2 * r[a])));
    const t = beta.map((b, a) => (se[a] > 0 ? b / se[a] : 0));
    const p = t.map((x) => U.pval(x, df));
    const r2 = sst > 0 ? 1 - ssr / sst : 0;
    return {
      names: opts.names || U.range(k).map((i) => 'x' + i), beta, se, t, p,
      ci: beta.map((b, a) => [b - tc * se[a], b + tc * se[a]]), r2, adjR2: 1 - (1 - r2) * (n - 1) / df,
      n, k, df, sigma: Math.sqrt(s2), fitted,
      predict: (x) => { let f = 0; for (let a = 0; a < k; a++) f += x[a] * beta[a]; return f; },
    };
  };

  // Holt–Winters additive with damped trend (Gardner & McKenzie 1985), season m, in the ETS error-correction
  // form used by statsmodels (seasonal update uses l_{t−1} + φ·b_{t−1}). With p.k set, each one-step error is
  // Huber-clipped at k robust scales before the update (robust Holt–Winters, Gelper, Fried & Croux 2010), so a
  // single spike (an outage, a fraud burst) does not drag the level; the scale is a robust EWMA (λ = 0.1).
  stats.hwInit = function (y, m) {
    const s1 = U.mean(y.slice(0, m)), s2 = y.length >= 2 * m ? U.mean(y.slice(m, 2 * m)) : s1;
    return { l: s1, b: (s2 - s1) / m, s: U.range(m).map((i) => y[i] - s1) };
  };
  const hwScale0 = (y, st, m) => {
    const r = y.slice(0, 2 * m).map((v, i) => v - (st.l + st.s[i % m]));
    return 1.4826 * U.mad(r) || U.std(y.slice(0, 2 * m)) || 1;
  };
  stats.hwFit = function (y, p) {
    const m = p.m || 7, phi = p.phi === undefined ? 0.98 : p.phi;
    const st = stats.hwInit(y, m);
    const f = { alpha: p.alpha, beta: p.beta, gamma: p.gamma, phi, m, k: p.k || 0, l: st.l, b: st.b, s: st.s.slice(), sig: p.k ? hwScale0(y, st, m) : 1, n: 0, sse: 0 };
    const fitted = new Array(y.length);
    for (let t = 0; t < y.length; t++) {
      fitted[t] = f.l + phi * f.b + f.s[t % m];
      const e = hwStepCore(f, y[t]);
      if (t >= m) f.sse += e * e;
    }
    f.fitted = fitted;
    return f;
  };
  // ETS additive-damped recursion (Hyndman et al. 2008, Table 2.1): with error e = y − (l + φb + s),
  // l' = l + φb + αe; b' = φb + β(l' − l − φb); s' = s + γe  ≡ γ(y − l − φb) + (1−γ)s.
  function hwStepCore(f, yt) {
    const si = f.n % f.m, phi = f.phi;
    let e = yt - (f.l + phi * f.b + f.s[si]);
    if (f.k) { const c = Math.max(-f.k, Math.min(f.k, e / f.sig)); e = c * f.sig; f.sig = Math.sqrt(0.1 * e * e + 0.9 * f.sig * f.sig); }
    const l1 = f.l + phi * f.b + f.alpha * e;
    f.b = phi * f.b + f.beta * (l1 - f.l - phi * f.b);
    f.s[si] += f.gamma * e;
    f.l = l1; f.n++;
    return e;
  }
  stats.hwForecast = function (fit, h) {
    const out = []; let damp = 0;
    for (let k = 1; k <= h; k++) { damp += Math.pow(fit.phi, k); out.push(fit.l + damp * fit.b + fit.s[(fit.n + k - 1) % fit.m]); }
    return out;
  };
  // One recursive update of a fitted HW state with a new observation (streaming).
  stats.hwStep = function (fit, yt) { hwStepCore(fit, yt); return fit; };
  // Grid search on (robust) one-step SSE. k = 2 is the Huber constant of Gelper, Fried & Croux (2010); k = 0 = classic.
  stats.HW_K = 2;
  stats.hwGrid = function (y, m = 7, phi = 0.98, k = stats.HW_K) {
    let best = null;
    for (const alpha of [0.1, 0.3, 0.5]) for (const beta of [0.01, 0.05, 0.15]) for (const gamma of [0.05, 0.15, 0.3]) {
      const f = stats.hwFit(y, { alpha, beta, gamma, phi, m, k });
      if (!best || f.sse < best.sse) best = f;
    }
    return best;
  };

  // Isolation forest (Liu, Ting & Zhou 2008). cols: array of feature columns (Float64Array).
  const harmonic = (i) => Math.log(i) + 0.5772156649;
  const cFactor = (n) => (n > 2 ? 2 * harmonic(n - 1) - 2 * (n - 1) / n : n === 2 ? 1 : 0);
  stats.cFactor = cFactor;
  stats.iforest = function (cols, opts = {}) {
    const T = opts.trees || 100, psi = Math.min(opts.sample || 256, cols[0].length), r = U.rng(opts.seed || 42);
    const N = cols[0].length, F = cols.length, hmax = Math.ceil(Math.log2(psi));
    const trees = [];
    for (let t = 0; t < T; t++) {
      // sample psi indices without replacement (partial Fisher–Yates over an index pool)
      const idx = new Int32Array(psi), pool = new Map();
      for (let i = 0; i < psi; i++) {
        const j = i + r.int(N - i), vj = pool.has(j) ? pool.get(j) : j, vi = pool.has(i) ? pool.get(i) : i;
        idx[i] = vj; pool.set(j, vi);
      }
      const feat = [], split = [], left = [], right = [], size = [];
      const build = (ids, h) => {
        const node = feat.length; feat.push(-1); split.push(0); left.push(-1); right.push(-1); size.push(ids.length);
        if (h >= hmax || ids.length <= 1) return node;
        // pick a random feature with spread
        for (let tries = 0; tries < F; tries++) {
          const f = r.int(F), c = cols[f];
          let lo = Infinity, hi = -Infinity;
          for (const i of ids) { const v = c[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
          if (hi > lo) {
            const sp = lo + r() * (hi - lo), L = [], R = [];
            for (const i of ids) (c[i] < sp ? L : R).push(i);
            feat[node] = f; split[node] = sp;
            left[node] = build(L, h + 1); right[node] = build(R, h + 1);
            return node;
          }
        }
        return node;
      };
      build(Array.from(idx), 0);
      trees.push({ feat: Int32Array.from(feat), split: Float64Array.from(split), left: Int32Array.from(left), right: Int32Array.from(right), size: Int32Array.from(size) });
    }
    const cn = cFactor(psi);
    const pathLen = (tree, get) => {
      let node = 0, h = 0;
      while (tree.feat[node] >= 0) { node = get(tree.feat[node]) < tree.split[node] ? tree.left[node] : tree.right[node]; h++; }
      return h + cFactor(tree.size[node]);
    };
    const scoreRow = (get) => { let s = 0; for (const tr of trees) s += pathLen(tr, get); return Math.pow(2, -(s / T) / cn); };
    const scores = new Float64Array(N);
    for (let i = 0; i < N; i++) scores[i] = scoreRow((f) => cols[f][i]);
    return { scores, score: (x) => scoreRow((f) => x[f]), trees: T, sample: psi, height: hmax };
  };

  // Standardize columns of a row-major matrix; zero-variance columns become 0.
  stats.standardize = function (X) {
    const k = X[0].length, mu = new Array(k).fill(0), sd = new Array(k).fill(0);
    for (const r of X) for (let j = 0; j < k; j++) mu[j] += r[j] / X.length;
    for (const r of X) for (let j = 0; j < k; j++) sd[j] += (r[j] - mu[j]) * (r[j] - mu[j]);
    for (let j = 0; j < k; j++) sd[j] = Math.sqrt(sd[j] / Math.max(1, X.length - 1));
    return { Z: X.map((r) => r.map((v, j) => (sd[j] > 0 ? (v - mu[j]) / sd[j] : 0))), mu, sd };
  };
  const d2 = (a, b) => { let s = 0; for (let j = 0; j < a.length; j++) { const d = a[j] - b[j]; s += d * d; } return s; };
  // k-means with k-means++ seeding (Arthur & Vassilvitskii 2007), best of nInit restarts.
  stats.kmeans = function (X, k, opts = {}) {
    const r = U.rng(opts.seed || 1), n = X.length, nInit = opts.nInit || 5, maxIter = opts.maxIter || 100;
    let best = null;
    for (let run = 0; run < nInit; run++) {
      const C = [X[r.int(n)].slice()];
      const D = X.map((x) => d2(x, C[0]));
      while (C.length < k) {
        const tot = U.sum(D); let u = r() * tot, i = 0;
        for (; i < n - 1; i++) { u -= D[i]; if (u <= 0) break; }
        C.push(X[i].slice());
        for (let j = 0; j < n; j++) D[j] = Math.min(D[j], d2(X[j], C[C.length - 1]));
      }
      const lab = new Int32Array(n);
      let inertia = 0;
      for (let it = 0; it < maxIter; it++) {
        let moved = 0; inertia = 0;
        for (let i = 0; i < n; i++) {
          let bj = 0, bd = Infinity;
          for (let c = 0; c < k; c++) { const dd = d2(X[i], C[c]); if (dd < bd) { bd = dd; bj = c; } }
          if (lab[i] !== bj || it === 0) { if (lab[i] !== bj) moved++; lab[i] = bj; }
          inertia += bd;
        }
        const S = U.range(k).map(() => new Array(X[0].length).fill(0)), cnt = new Array(k).fill(0);
        for (let i = 0; i < n; i++) { cnt[lab[i]]++; const s = S[lab[i]]; for (let j = 0; j < s.length; j++) s[j] += X[i][j]; }
        for (let c = 0; c < k; c++) if (cnt[c]) C[c] = S[c].map((v) => v / cnt[c]);
        if (it > 0 && moved === 0) break;
      }
      if (!best || inertia < best.inertia) best = { labels: Array.from(lab), centroids: C.map((c) => c.slice()), inertia, k };
    }
    return best;
  };
  // Mean silhouette (Rousseeuw 1987) over the points in idx (all points if omitted).
  stats.silhouette = function (X, labels, idx) {
    idx = idx || U.range(X.length);
    const k = Math.max(...labels) + 1; let tot = 0, cntAll = 0;
    for (const i of idx) {
      const sums = new Array(k).fill(0), cnt = new Array(k).fill(0);
      for (const j of idx) { if (j === i) continue; sums[labels[j]] += Math.sqrt(d2(X[i], X[j])); cnt[labels[j]]++; }
      const own = labels[i];
      if (!cnt[own]) { cntAll++; continue; } // singleton → s = 0
      const a = sums[own] / cnt[own];
      let b = Infinity; for (let c = 0; c < k; c++) if (c !== own && cnt[c]) b = Math.min(b, sums[c] / cnt[c]);
      tot += isFinite(b) ? (b - a) / Math.max(a, b) : 0; cntAll++;
    }
    return cntAll ? tot / cntAll : 0;
  };
  // Top principal components by power iteration with deflation.
  stats.pca = function (Z, nc = 2) {
    const p = Z[0].length, n = Z.length;
    const C = U.range(p).map(() => new Array(p).fill(0));
    for (const r of Z) for (let a = 0; a < p; a++) for (let b = 0; b < p; b++) C[a][b] += r[a] * r[b] / Math.max(1, n - 1);
    const total = U.sum(U.range(p).map((a) => C[a][a])) || 1;
    const comps = [], vals = [];
    for (let c = 0; c < nc && c < p; c++) {
      let v = U.range(p).map((i) => 1 + 0.1 * i), lam = 0;
      for (let it = 0; it < 500; it++) {
        const w = C.map((row) => row.reduce((s, x, j) => s + x * v[j], 0));
        const norm = Math.sqrt(w.reduce((s, x) => s + x * x, 0)) || 1;
        const nv = w.map((x) => x / norm);
        const diff = nv.reduce((s, x, j) => s + Math.abs(x - v[j]), 0);
        v = nv; lam = norm;
        if (diff < 1e-12) break;
      }
      // deterministic sign: largest-magnitude loading positive
      const mi = v.reduce((bi, x, i) => (Math.abs(x) > Math.abs(v[bi]) ? i : bi), 0);
      if (v[mi] < 0) v = v.map((x) => -x);
      comps.push(v); vals.push(lam);
      for (let a = 0; a < p; a++) for (let b = 0; b < p; b++) C[a][b] -= lam * v[a] * v[b];
    }
    return { components: comps, explained: vals.map((l) => l / total), scores: Z.map((r) => comps.map((v) => r.reduce((s, x, j) => s + x * v[j], 0))) };
  };

  // Best single mean-shift split by Welch t, using prefix sums. Split τ: before = x[0,τ), after = x[τ,n).
  stats.meanShift = function (x, minBefore = 30, minAfter = 14) {
    const n = x.length, S = new Float64Array(n + 1), Q = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) { S[i + 1] = S[i] + x[i]; Q[i + 1] = Q[i] + x[i] * x[i]; }
    let best = null;
    for (let tau = minBefore; tau <= n - minAfter; tau++) {
      const n1 = tau, n2 = n - tau;
      const m1 = S[tau] / n1, m2 = (S[n] - S[tau]) / n2;
      const v1 = Math.max(0, (Q[tau] - n1 * m1 * m1) / (n1 - 1)), v2 = Math.max(0, (Q[n] - Q[tau] - n2 * m2 * m2) / (n2 - 1));
      const se = Math.sqrt(v1 / n1 + v2 / n2);
      const t = se > 0 ? (m2 - m1) / se : 0;
      if (!best || Math.abs(t) > Math.abs(best.t)) best = { tau, t, before: m1, after: m2, delta: m2 - m1 };
    }
    return best;
  };
  // Two-sided Page–Hinkley drift detector (Page 1954; Hinkley 1971).
  stats.pageHinkley = function (delta = 0.005, lambda = 0.2) {
    const s = { n: 0, mean: 0, up: 0, minUp: 0, dn: 0, maxDn: 0 };
    return {
      update(x) {
        s.n++; s.mean += (x - s.mean) / s.n;
        s.up += x - s.mean - delta; s.minUp = Math.min(s.minUp, s.up);
        s.dn += x - s.mean + delta; s.maxDn = Math.max(s.maxDn, s.dn);
        const up = s.up - s.minUp > lambda, dn = s.maxDn - s.dn > lambda;
        if (up || dn) { const dir = up ? 'up' : 'down'; Object.assign(s, { n: 0, mean: 0, up: 0, minUp: 0, dn: 0, maxDn: 0 }); return dir; }
        return null;
      },
      state: s,
    };
  };
  // Fixed-share Hedge (Herbster & Warmuth 1998): exponential weights plus share-back to uniform.
  stats.fixedShare = function (k, eta = 10, alpha = 0.03, w0) {
    let w = w0 ? w0.slice() : new Array(k).fill(1 / k);
    return {
      get w() { return w.slice(); },
      update(loss) {
        const v = w.map((x, i) => x * Math.exp(-eta * loss[i]));
        const s = U.sum(v) || 1;
        w = v.map((x) => (1 - alpha) * x / s + alpha / k);
        return w.slice();
      },
    };
  };
  stats.wape = (y, f) => { let e = 0, s = 0; for (let i = 0; i < y.length; i++) { e += Math.abs(y[i] - f[i]); s += Math.abs(y[i]); } return s > 0 ? e / s : 0; };

  /* ======================================================================
     Shared helpers for analytical agents
     ====================================================================== */
  const DOWS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const keyStr = (keys) => Object.keys(keys).length ? Object.entries(keys).map(([d, v]) => d + '=' + v).join(' · ') : 'overall';
  const conflict = (a, b) => Object.keys(a).some((d) => d in b && b[d] !== a[d]);
  // Daily series for a metric at a scope (overall, one dim value, or a pair).
  function seriesAt(daily, m, keys) {
    const ks = Object.keys(keys || {});
    if (!ks.length) return daily.overall[m];
    if (ks.length === 1) { const o = daily.dims[ks[0]] && daily.dims[ks[0]][keys[ks[0]]]; return o ? o[m] : null; }
    for (const p of Object.values(daily.pairs)) {
      const pk = Object.keys(p.keys);
      if (pk.length === ks.length && pk.every((d) => keys[d] === p.keys[d])) return p[m];
    }
    return null;
  }
  const isLogable = (xs) => xs.length > 0 && xs.every((x) => x > 0);
  const SPEND = /spend|marketing|advert|media|budget/i;

  /* ======================================================================
     Oracle — forecasting ensemble (SPEC §4.1)
     ====================================================================== */
  const MODELS = [['snaive', 'Seasonal naive'], ['dowma', 'DOW average'], ['hw', 'Holt-Winters'], ['reg', 'Regression']];
  // Regression design for t ∈ [0, nTot): intercept, t/n, DOW dummies, Fourier (n ≥ 400), standardized drivers, step dummies.
  function regDesign(daily, cfg, steps, nTot, futureDrivers) {
    const n = daily.n, names = ['intercept', 'trend'];
    DOWS.slice(1).forEach((d) => names.push('dow=' + d));
    const fourier = n >= 400;
    if (fourier) for (let k = 1; k <= 4; k++) names.push('sin' + k, 'cos' + k);
    const drv = [];
    for (const d of cfg.drivers) {
      const raw = daily.drivers[d]; if (!raw) continue;
      const fut = futureDrivers && futureDrivers[d] !== undefined ? futureDrivers[d] : U.mean(raw.slice(-28));
      const full = U.range(nTot).map((t) => (t < n ? raw[t] : fut));
      const lg = isLogable(full);
      const tr = full.map((v) => (lg ? Math.log(v) : v));
      const mu = U.mean(tr.slice(0, n)), sd = U.std(tr.slice(0, n)) || 1;
      drv.push({ name: d, log: lg, z: tr.map((v) => (v - mu) / sd) });
      names.push((lg ? 'log ' : '') + d);
    }
    for (const s of steps) names.push('step ' + s.date);
    const t0 = U.parseDate(daily.dates[0]);
    const X = U.range(nTot).map((t) => {
      const ms = t0 + t * DAY, dw = U.dow(ms), doy = U.doy(ms);
      const x = [1, t / n];
      for (let j = 1; j < 7; j++) x.push(dw === j ? 1 : 0);
      if (fourier) for (let k = 1; k <= 4; k++) { const a = 2 * Math.PI * k * doy / 365.25; x.push(Math.sin(a), Math.cos(a)); }
      for (const d of drv) x.push(d.z[t]);
      for (const s of steps) x.push(t >= s.tau ? 1 : 0);
      return x;
    });
    return { X, names };
  }
  // Drop columns that are constant on the training rows (except the intercept).
  function activeCols(X, end) {
    const k = X[0].length, keep = [0];
    for (let j = 1; j < k; j++) { const v = X[0][j]; for (let i = 1; i < end; i++) if (X[i][j] !== v) { keep.push(j); break; } }
    return keep;
  }
  function fitReg(y, D, end, weights) {
    const cols = activeCols(D.X, end);
    const useLog = y.slice(0, end).every((v) => v > 0);
    const Xt = D.X.slice(0, end).map((r) => cols.map((j) => r[j]));
    const yt = y.slice(0, end).map((v) => (useLog ? Math.log(v) : v));
    const f = stats.ols(Xt, yt, { names: cols.map((j) => D.names[j]), weights });
    return {
      fit: f, cols, useLog,
      predict: (t) => { if (!f) return y[end - 1]; const v = f.predict(cols.map((j) => D.X[t][j])); return useLog ? Math.exp(v) : v; },
    };
  }
  function modelForecasts(y, D, end, h) {
    const out = {};
    out.snaive = U.range(h).map((k) => y[end - 7 + (k % 7)]);
    out.dowma = U.range(h).map((k) => U.mean([1, 2, 3, 4].map((w) => y[end - 7 * w + (k % 7)])));
    out.hw = stats.hwForecast(stats.hwGrid(y.slice(0, end)), h);
    const reg = fitReg(y, D, end);
    out.reg = U.range(h).map((k) => reg.predict(end + k));
    return { f: out, reg };
  }
  const ensembleOf = (f, w, h) => U.range(h).map((k) => MODELS.reduce((s, [id], i) => s + w[i] * f[id][k], 0));
  const weightsFrom = (wapes) => {
    const mn = Math.max(1e-9, Math.min(...wapes));
    const v = wapes.map((x) => Math.exp(-4 * x / mn)); const s = U.sum(v);
    return v.map((x) => x / s);
  };
  function oracleRun(ctx, bus, steps) {
    const daily = ctx.daily, cfg = ctx.config, y = daily.overall[cfg.target], n = daily.n;
    const h = Math.min(28, Math.floor(n / 5));
    const futDrivers = ctx.futureDrivers || null;
    const D = regDesign(daily, cfg, steps || [], n + h, futDrivers);
    // Fold A: weights and conformal residuals
    const eA = n - 2 * h, A = modelForecasts(y, D, eA, h), yA = y.slice(eA, eA + h);
    const wapeA = MODELS.map(([id]) => stats.wape(yA, A.f[id]));
    const wA = weightsFrom(wapeA);
    const ensA = ensembleOf(A.f, wA, h);
    const ratios = U.sorted(yA.map((v, k) => Math.abs(v - ensA[k]) / Math.max(1e-9, Math.abs(ensA[k]))));
    const qi = Math.min(ratios.length - 1, Math.ceil((ratios.length + 1) * 0.9) - 1); // split-conformal rank
    const q = ratios[qi];
    // Fold B: honest report
    const eB = n - h, B = modelForecasts(y, D, eB, h), yB = y.slice(eB);
    const wapeB = MODELS.map(([id]) => stats.wape(yB, B.f[id]));
    const ensB = ensembleOf(B.f, wA, h);
    const ensWapeB = stats.wape(yB, ensB), naiveWapeB = wapeB[0];
    const covered = yB.filter((v, k) => v >= ensB[k] * (1 - q) && v <= ensB[k] * (1 + q)).length;
    // Final: refit on all data with fold-B weights
    const F = modelForecasts(y, D, n, h);
    let wF = weightsFrom(wapeB);
    const beats = ensWapeB < naiveWapeB;
    let fallback = null;
    if (!beats) {
      const bi = wapeB.indexOf(Math.min(...wapeB));
      wF = MODELS.map((_, i) => (i === bi ? 1 : 0)); fallback = MODELS[bi][1];
    }
    const yhat = ensembleOf(F.f, wF, h);
    const fdates = U.range(h).map((k) => U.addDays(daily.dates[n - 1], k + 1));
    const lo = yhat.map((v) => v * (1 - q)), hi = yhat.map((v) => v * (1 + q));
    const regB = B.reg.fit;
    return {
      h, q, steps: steps || [],
      models: MODELS.map(([id, name], i) => ({ id, name, wapeA: wapeA[i], wapeB: wapeB[i], weightA: wA[i], weight: wF[i] })),
      ensemble: { wapeA: stats.wape(yA, ensA), wapeB: ensWapeB, naiveWapeB, beatsNaive: beats, fallback, improvement: naiveWapeB > 0 ? 1 - ensWapeB / naiveWapeB : 0 },
      coverage: { target: 0.9, measured: covered / h, covered, n: h },
      backtest: { dates: daily.dates.slice(eB), actual: yB, models: B.f, ensemble: ensB, lo: ensB.map((v) => v * (1 - q)), hi: ensB.map((v) => v * (1 + q)) },
      future: { dates: fdates, yhat, lo, hi, total: U.sum(yhat), totalLo: U.sum(lo), totalHi: U.sum(hi), models: F.f },
      regression: regB ? { names: regB.names, beta: regB.beta, p: regB.p, r2: regB.r2, useLog: B.reg.useLog } : null,
      plannedDrivers: cfg.drivers.slice(),
      // signed relative errors of the honestly weighted ensemble (fold-A weights) on folds A and B: Monte Carlo input
      residuals: { A: yA.map((v, k) => (v - ensA[k]) / Math.max(1e-9, Math.abs(ensA[k]))), B: yB.map((v, k) => (v - ensB[k]) / Math.max(1e-9, Math.abs(ensB[k]))) },
    };
  }

  /* ======================================================================
     Tectonic — structural breaks in segment shares (SPEC §4.5)
     ====================================================================== */
  function smooth7(x) {
    const n = x.length, out = new Array(n);
    for (let i = 0; i < n; i++) { let s = 0, c = 0; for (let j = Math.max(0, i - 3); j <= Math.min(n - 1, i + 3); j++) { s += x[j]; c++; } out[i] = s / c; }
    return out;
  }
  function tectonicRun(ctx) {
    const daily = ctx.daily, cfg = ctx.config, m = cfg.target, tot = daily.overall[m], n = daily.n;
    const annual = U.mean(tot.slice(-28)) * 365;
    const out = [];
    if (n < 60) return { candidates: [], annualTotal: annual };
    for (const d of cfg.dims) for (const [v, o] of Object.entries(daily.dims[d])) {
      const rawShare = o[m].map((x, i) => (tot[i] ? x / tot[i] : 0));
      const share = smooth7(rawShare);
      if (U.mean(share) < 0.005) continue;
      const b = stats.meanShift(share, 30, 14);
      if (!b) continue;
      // Welch t on the unsmoothed daily shares at the chosen split: smoothing makes days dependent and inflates t.
      const n1 = b.tau, n2 = n - b.tau, r1 = rawShare.slice(0, n1), r2 = rawShare.slice(n1);
      b.tSmoothed = b.t;
      b.t = (U.mean(r2) - U.mean(r1)) / (Math.sqrt(U.variance(r1) / n1 + U.variance(r2) / n2) || 1);
      const post = n - b.tau, rel = b.before ? b.delta / b.before : 0;
      const last = U.mean(share.slice(-28)) - b.before;
      const persistent = Math.sign(last) === Math.sign(b.delta) && Math.abs(last) > 0.5 * Math.abs(b.delta);
      const flagged = Math.abs(b.t) > 8 && Math.abs(rel) > 0.05 && post >= 14 && persistent;
      out.push({ dim: d, value: v, keys: { [d]: v }, tau: b.tau, date: daily.dates[b.tau], t: b.t, tSmoothed: b.tSmoothed, before: b.before, after: b.after, delta: b.delta, rel, post, persistent, lastDev: last, flagged, atRisk: Math.abs(b.delta) * annual, share, reason: null });
    }
    out.sort((a, b) => Math.abs(b.t) - Math.abs(a.t));
    // Mirror filter: when a segment loses share, every unrelated segment gains ≈ Δ/(1 − share) in relative terms.
    // A smaller opposite-sign break within ±30 days that is no larger than 1.5× that redistribution is a mirror, not news.
    for (const b of out) {
      if (!b.flagged) continue;
      const src = out.find((a) => a !== b && a.flagged && !a.mirrorOf && Math.abs(a.t) > Math.abs(b.t) && Math.sign(a.delta) !== Math.sign(b.delta) && Math.abs(a.tau - b.tau) <= 30 && !related(ctx, a.keys, b.keys));
      if (!src) continue;
      const expected = Math.abs(src.delta) / Math.max(1e-9, 1 - src.before);
      if (Math.abs(b.rel) <= 1.5 * expected) { b.flagged = false; b.mirrorOf = src.dim + '=' + src.value; b.reason = 'mirror of ' + b.mirrorOf + ' (expected redistribution ' + U.fmtPct(expected) + ', observed ' + U.fmtPct(b.rel) + ')'; }
    }
    return { candidates: out, annualTotal: annual };
  }
  /* ======================================================================
     Hawk — time-series incidents (SPEC §4.2)
     ====================================================================== */
  const med4 = (a, b, c, d) => { const s = [a, b, c, d].sort((x, y) => x - y); return (s[1] + s[2]) / 2; };
  // Expected value, relative deviation and robust z for every series (independent of the threshold).
  function hawkPrepare(ctx) {
    const daily = ctx.daily, cfg = ctx.config, n = daily.n, list = [];
    const pairs = Object.values(daily.pairs);
    for (const m of cfg.metrics) {
      list.push({ metric: m, keys: {}, y: daily.overall[m], rows: daily.overall.__rows });
      for (const d of cfg.dims) for (const [v, o] of Object.entries(daily.dims[d])) list.push({ metric: m, keys: { [d]: v }, y: o[m], rows: o.__rows });
      if (pairs.length <= 60) for (const p of pairs) list.push({ metric: m, keys: p.keys, y: p[m], rows: p.__rows });
    }
    const cache = {};
    for (const s of list) {
      const y = s.y, e = new Array(n).fill(NaN), rel = new Array(n).fill(NaN), z = new Array(n).fill(0);
      const zeros = y.filter((v) => v === 0).length;
      s.skip = zeros > 0.2 * n || n < 42 || (U.median(s.rows) < 5 && U.std(s.rows) > 0); // sparse transactional series
      for (let t = 28; t < n; t++) {
        e[t] = med4(y[t - 7], y[t - 14], y[t - 21], y[t - 28]);
        if (e[t] > 0) rel[t] = (y[t] - e[t]) / e[t];
      }
      const rs = rel.filter((v) => isFinite(v));
      const md = U.median(rs), sc = 1.4826 * U.mad(rs);
      if (!(sc > 0)) s.skip = true;
      else for (let t = 0; t < n; t++) if (isFinite(rel[t])) z[t] = (rel[t] - md) / sc;
      Object.assign(s, { e, rel, z, total: U.sum(y) });
      cache[s.metric + '|' + keyStr(s.keys)] = s;
    }
    return { list, cache };
  }
  function hawkFlags(prep, thr) {
    const flags = [];
    for (const s of prep.list) {
      if (s.skip) continue;
      const { y, e, z } = s; const n = y.length;
      let cur = null;
      const close = () => { if (cur) { flags.push(cur); cur = null; } };
      for (let t = 28; t < n; t++) {
        if (Math.abs(z[t]) >= thr && isFinite(e[t])) {
          const dir = Math.sign(z[t]);
          if (cur && cur.dir === dir && t - cur.end <= 2) { cur.end = t; }
          else { close(); cur = { metric: s.metric, keys: s.keys, start: t, end: t, dir }; }
          if (Math.abs(z[t]) > Math.abs(cur.peakZ || 0)) cur.peakZ = z[t];
        }
      }
      close();
    }
    for (const f of flags) {
      const s = prep.cache[f.metric + '|' + keyStr(f.keys)];
      let a = 0, ex = 0;
      for (let t = f.start; t <= f.end; t++) if (isFinite(s.e[t])) { a += s.y[t]; ex += s.e[t]; }
      f.actual = a; f.expected = ex; f.impact = a - ex; f.rel = ex ? (a - ex) / Math.abs(ex) : 0; f.total = s.total;
    }
    return flags;
  }
  // Two scopes are related when they share a key or one sits inside the other in a dim hierarchy.
  function related(ctx, a, b) {
    for (const d in a) if (b[d] === a[d]) return true;
    const nest = ctx.nest || {};
    const inside = (x, y) => Object.keys(x).some((c) => Object.keys(y).some((d) => nest[c] && nest[c][d] && nest[c][d][x[c]] === y[d]));
    return inside(a, b) || inside(b, a);
  }
  // Same metric, same excess value (within 15%): the same rows seen through different dims.
  const sameMoney = (a, b) => a.metric === b.metric && Math.sign(a.impact) === Math.sign(b.impact) && Math.abs(a.impact - b.impact) <= 0.15 * Math.max(Math.abs(a.impact), Math.abs(b.impact));
  function cardOf(ctx, d) { const o = ctx.daily.dims[d]; return o ? Object.keys(o).length : 0; }
  function hawkIncidents(ctx, prep, flags) {
    const cfg = ctx.config, daily = ctx.daily;
    const keyed = flags.filter((f) => Object.keys(f.keys).length), free = flags.filter((f) => !Object.keys(f.keys).length);
    const par = U.range(keyed.length); const find = (i) => (par[i] === i ? i : (par[i] = find(par[i])));
    const ov = (a, b) => a.start <= b.end && b.start <= a.end;
    for (let i = 0; i < keyed.length; i++) for (let j = i + 1; j < keyed.length; j++)
      if (ov(keyed[i], keyed[j]) && !conflict(keyed[i].keys, keyed[j].keys) && (related(ctx, keyed[i].keys, keyed[j].keys) || sameMoney(keyed[i], keyed[j]))) par[find(i)] = find(j);
    const groups = {};
    keyed.forEach((f, i) => { (groups[find(i)] = groups[find(i)] || []).push(f); });
    const comps = Object.values(groups);
    for (const f of free) { // keyless (overall) flags attach to the largest overlapping component
      let best = null, bi = 0;
      comps.forEach((c) => { if (c.some((g) => ov(g, f))) { const imp = Math.max(...c.map((g) => Math.abs(g.impact / (g.total || 1)))); if (imp > bi) { bi = imp; best = c; } } });
      if (best) best.push(f); else comps.push([f]);
    }
    const incidents = comps.map((fl) => {
      const metrics = [...new Set(fl.map((f) => f.metric))];
      const main = metrics.includes(cfg.target) ? cfg.target : fl.slice().sort((a, b) => Math.abs(b.rel) - Math.abs(a.rel))[0].metric;
      const mf = fl.filter((f) => f.metric === main);
      const mx = Math.max(...mf.map((f) => Math.abs(f.impact)));
      const cand = mf.filter((f) => Math.abs(f.impact) >= 0.5 * mx);
      const spec = (f) => Object.keys(f.keys).length;
      const card = (f) => U.sum(Object.keys(f.keys).map((d) => cardOf(ctx, d)));
      cand.sort((a, b) => spec(b) - spec(a) || card(b) - card(a) || Math.abs(b.impact) - Math.abs(a.impact));
      const prim = cand[0];
      const start = Math.min(...fl.map((f) => f.start)), end = Math.max(...fl.map((f) => f.end));
      const at = {};
      for (const m of cfg.metrics) {
        const s = prep.cache[m + '|' + keyStr(prim.keys)];
        if (!s) continue;
        let a = 0, ex = 0;
        for (let t = start; t <= end; t++) if (isFinite(s.e[t])) { a += s.y[t]; ex += s.e[t]; }
        at[m] = { actual: a, expected: ex, impact: a - ex, rel: ex ? (a - ex) / Math.abs(ex) : 0, total: s.total, metricTotal: U.sum(daily.overall[m]) };
      }
      const peak = fl.reduce((b, f) => (Math.abs(f.peakZ) > Math.abs(b) ? f.peakZ : b), 0);
      return {
        keys: prim.keys, label: keyStr(prim.keys), metric: main, start, end, startDate: daily.dates[start], endDate: daily.dates[end],
        z: peak, dir: Math.sign(at[main] ? at[main].impact : prim.impact) || prim.dir, impact: at[main] ? at[main].impact : prim.impact,
        rel: at[main] ? at[main].rel : prim.rel, at, flags: fl.map((f) => ({ metric: f.metric, label: keyStr(f.keys), start: f.start, end: f.end, z: f.peakZ, impact: f.impact, rel: f.rel })),
      };
    });
    incidents.sort((a, b) => a.start - b.start || Math.abs(b.impact) - Math.abs(a.impact));
    incidents.forEach((x, i) => { x.id = 'I' + (i + 1); x.n = i + 1; });
    return incidents;
  }

  /* ======================================================================
     Hawk — row-level isolation forest (SPEC §4.2)
     ====================================================================== */
  function iforestFeatures(rows, cfg, piiCols) {
    const cols = Object.keys(rows[0] || {}).filter((c) => c[0] !== '_' && c !== cfg.time && !piiCols.includes(c));
    const num = cols.filter((c) => rows.every((r) => r[c] === null || typeof r[c] === 'number'));
    const feats = [], names = [];
    for (const c of num) {
      const x = Float64Array.from(rows, (r) => (typeof r[c] === 'number' ? r[c] : 0));
      if (x.every((v) => v === x[0])) continue;
      const lg = x.every((v) => v >= 0) && U.skew(x) > 1;
      feats.push(lg ? x.map((v) => Math.log1p(v)) : x); names.push(lg ? 'log1p ' + c : c);
    }
    for (const d of cfg.dims) {
      const cnt = {}; for (const r of rows) cnt[r[d]] = (cnt[r[d]] || 0) + 1;
      feats.push(Float64Array.from(rows, (r) => -Math.log(cnt[r[d]] / rows.length))); names.push('freq ' + d);
    }
    return { feats, names };
  }
  function hawkIForest(ctx) {
    const rows = ctx.rows, cfg = ctx.config, N = rows.length;
    const { feats, names } = iforestFeatures(rows, cfg, ctx.piiCols);
    const f = stats.iforest(feats, { trees: 100, sample: 256, seed: 1234 });
    const k = Math.max(1, Math.round(cfg.contamination * N));
    const order = U.range(N).sort((a, b) => f.scores[b] - f.scores[a]);
    const flagged = new Uint8Array(N); order.slice(0, k).forEach((i) => { flagged[i] = 1; });
    const thr = f.scores[order[k - 1]];
    return { features: names, nFlagged: k, threshold: thr, scores: f.scores, flagged, order, trees: f.trees, sample: f.sample, height: f.height };
  }
  // Plain-word reasons an isolation-forest row is unusual: extreme percentiles of numeric columns, rare categories.
  function iforestReasons(ctx) {
    const rows = ctx.rows, cfg = ctx.config, N = rows.length, cache = {};
    const cols = Object.keys(rows[0] || {}).filter((c) => c[0] !== '_' && c !== cfg.time && !ctx.piiCols.includes(c));
    const num = cols.filter((c) => !cfg.dims.includes(c) && rows.every((r) => r[c] === null || typeof r[c] === 'number'));
    for (const c of num) cache[c] = Float64Array.from(rows, (r) => (typeof r[c] === 'number' ? r[c] : 0)).sort();
    const cnt = {}; for (const d of cfg.dims) { cnt[d] = {}; for (const r of rows) cnt[d][r[d]] = (cnt[d][r[d]] || 0) + 1; }
    const rank = (a, v) => { let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] < v) lo = m + 1; else hi = m; } let e = lo; while (e < a.length && a[e] === v) e++; return { below: lo, above: a.length - e, ties: e - lo, p: (lo + (e - lo) / 2) / a.length }; };
    const side = (k, up, t) => (k === 0 ? 'the ' + (up ? 'highest' : 'lowest') + ' value in the data' + (t > 1 ? ' (' + t.toLocaleString('en-US') + ' rows share it)' : '') : (up ? 'higher' : 'lower') + ' than all but ' + k.toLocaleString('en-US') + ' of ' + N.toLocaleString('en-US') + ' rows');
    const fmt = (v) => (Math.abs(v) >= 100 ? Math.round(v).toLocaleString('en-US') : String(U.round(v, 2)));
    return (row) => {
      const out = [];
      for (const c of num) {
        if (typeof row[c] !== 'number' || cache[c][0] === cache[c][N - 1]) continue;
        const r = rank(cache[c], row[c]), up = r.p >= 0.5, k = up ? r.above : r.below, sh = k / N;
        out.push({ x: Math.min(r.p, 1 - r.p), text: c + ' ' + fmt(row[c]) + ' is ' + (sh < 0.001 ? side(k, up, r.ties) : (up ? 'higher' : 'lower') + ' than ' + ((1 - sh) * 100).toFixed(1) + '% of rows') });
      }
      for (const d of cfg.dims) { const sh = (cnt[d][row[d]] || 0) / N; out.push({ x: sh, text: d + ' = ' + row[d] + ' appears in only ' + (sh * 100).toFixed(sh < 0.01 ? 2 : 1) + '% of rows' }); }
      out.sort((a, b) => a.x - b.x);
      const strong = out.filter((r) => r.x <= 0.03).slice(0, 3);
      return strong.length ? strong.map((r) => r.text) : ['no single value is extreme; the combination is rare: ' + out.slice(0, 2).map((r) => r.text).join('; ')];
    };
  }
  // Rule baseline: target > p99, or foreign (≠ modal country) at night 0–5 h when those columns exist.
  function ruleBaseline(rows, cfg) {
    const y = rows.map((r) => r[cfg.target]);
    const p99 = U.quantile(y, 0.99);
    const hasC = rows[0] && 'country' in rows[0], hasH = rows[0] && 'hour' in rows[0];
    let mode = null;
    if (hasC) { const c = {}; for (const r of rows) c[r.country] = (c[r.country] || 0) + 1; mode = Object.entries(c).sort((a, b) => b[1] - a[1])[0][0]; }
    const flag = rows.map((r) => (r[cfg.target] > p99 || (hasC && hasH && r.country !== mode && r.hour >= 0 && r.hour <= 5) ? 1 : 0));
    return { flag, p99, modeCountry: mode, rule: 'amount > p99 (' + U.round(p99, 2) + ')' + (hasC && hasH ? ' or country ≠ ' + mode + ' at 00–05 h' : '') };
  }
  function prf(pred, lab, val) {
    let tp = 0, fp = 0, fn = 0, tpv = 0, totv = 0;
    for (let i = 0; i < lab.length; i++) {
      if (lab[i]) totv += val[i];
      if (pred[i] && lab[i]) { tp++; tpv += val[i]; } else if (pred[i]) fp++; else if (lab[i]) fn++;
    }
    const precision = tp + fp ? tp / (tp + fp) : 0, recall = tp + fn ? tp / (tp + fn) : 0;
    return { tp, fp, fn, flagged: tp + fp, precision, recall, f1: precision + recall ? 2 * precision * recall / (precision + recall) : 0, valueCaught: tpv, valueTotal: totv };
  }

  /* ======================================================================
     Lens — drivers, attribution, what-if, ROI (SPEC §4.3)
     ====================================================================== */
  // c is nested in d when every value of c maps to a single value of d.
  function nestedIn(rows, c, d) {
    const m = new Map();
    for (const r of rows) { const a = r[c], b = r[d]; if (!m.has(a)) m.set(a, b); else if (m.get(a) !== b) return false; }
    return true;
  }
  function feDesign(rows, ctx, drivers) {
    const cfg = ctx.config, nDays = ctx.daily.n, t0 = U.parseDate(ctx.daily.dates[0]);
    const use = rows.filter((r) => typeof r[cfg.target] === 'number' && r[cfg.target] > 0);
    const dims = [];
    for (const d of cfg.dims) {
      const vals = [...new Set(use.map((r) => String(r[d])))].sort();
      if (vals.length < 2 || vals.length > 50) continue;
      if (dims.some((x) => nestedIn(use, x.d, d))) continue; // redundant given an included dim
      dims.push({ d, vals });
    }
    const names = ['intercept'];
    for (const { d, vals } of dims) vals.slice(1).forEach((v) => names.push(d + '=' + v));
    DOWS.slice(1).forEach((d) => names.push('dow=' + d));
    const fourier = nDays >= 400;
    if (fourier) for (let k = 1; k <= 4; k++) names.push('sin' + k, 'cos' + k);
    names.push('trend');
    const drv = drivers.filter((d) => use.some((r) => typeof r[d] === 'number')).map((d) => {
      const xs = use.map((r) => r[d]);
      return { name: d, log: isLogable(xs), mean: U.mean(xs) };
    });
    drv.forEach((d) => names.push(d.log ? 'log ' + d.name : d.name));
    const X = use.map((r) => {
      const ms = U.parseDate(r[cfg.time]), day = Math.round((ms - t0) / DAY), dw = U.dow(ms), doy = U.doy(ms);
      const x = [1];
      for (const { d, vals } of dims) for (let j = 1; j < vals.length; j++) x.push(String(r[d]) === vals[j] ? 1 : 0);
      for (let j = 1; j < 7; j++) x.push(dw === j ? 1 : 0);
      if (fourier) for (let k = 1; k <= 4; k++) { const a = 2 * Math.PI * k * doy / 365.25; x.push(Math.sin(a), Math.cos(a)); }
      x.push(day / nDays);
      for (const d of drv) x.push(d.log ? Math.log(r[d.name]) : r[d.name]);
      return x;
    });
    const y = use.map((r) => Math.log(r[cfg.target]));
    return { X, y, names, dims: dims.map((x) => x.d), drv, n: use.length };
  }
  function lensFit(ctx, drivers, rows) {
    const D = feDesign(rows || ctx.rows, ctx, drivers);
    if (D.n < D.names.length + 5) return null;
    const keep = activeCols(D.X, D.X.length);
    const X = keep.length < D.names.length ? D.X.map((r) => keep.map((j) => r[j])) : D.X;
    const names = keep.map((j) => D.names[j]);
    const f = stats.ols(X, D.y, { names });
    if (!f) return null;
    const revLike = /revenue|sales|gmv/i.test(ctx.config.target);
    const drv = D.drv.map((d) => {
      const j = names.indexOf(d.log ? 'log ' + d.name : d.name);
      if (j < 0) return null;
      const o = { name: d.name, log: d.log, mean: d.mean, beta: f.beta[j], se: f.se[j], t: f.t[j], p: f.p[j], ci: f.ci[j] };
      o.effect = d.log ? o.beta : Math.exp(o.beta) - 1; // elasticity, or % per unit
      if (d.log && revLike && /price/i.test(d.name)) { o.unitsElasticity = o.beta - 1; o.unitsCi = [o.ci[0] - 1, o.ci[1] - 1]; }
      return o;
    }).filter(Boolean);
    const coefs = names.map((nm, j) => ({ name: nm, beta: f.beta[j], se: f.se[j], t: f.t[j], p: f.p[j], ci: f.ci[j] }));
    return { names, coefs, drivers: drv, r2: f.r2, adjR2: f.adjR2, n: f.n, k: f.k, df: f.df, sigma: f.sigma, dims: D.dims, logTarget: true };
  }
  function lensAttribution(ctx) {
    const cfg = ctx.config, daily = ctx.daily, n = daily.n, m = cfg.target;
    if (n < 56) return null;
    const a0 = n - 56, a1 = n - 28;
    const sumR = (arr, s, e) => U.sum(arr.slice(s, e));
    const T0 = sumR(daily.overall[m], a0, a1), T1 = sumR(daily.overall[m], a1, n);
    const byDim = {};
    for (const d of cfg.dims) {
      byDim[d] = Object.entries(daily.dims[d]).map(([v, o]) => {
        const p = sumR(o[m], a0, a1), c = sumR(o[m], a1, n);
        return { dim: d, value: v, prior: p, current: c, delta: c - p, pct: p ? (c - p) / p : 0 };
      }).sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta));
    }
    const movers = [].concat(...Object.values(byDim)).sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta)).slice(0, 8);
    const pd = cfg.group && byDim[cfg.group] ? cfg.group : cfg.dims[0];
    let mix = null;
    if (pd) {
      const vol = cfg.metrics.find((x) => x !== m && /units|qty|quantity|orders|volume/i.test(x)) || '__countRows';
      const V = (o, s, e) => (vol === '__countRows' ? null : sumR(o[vol], s, e));
      // volume = row count per day when no unit-like metric exists
      const rowCount = (keys, s, e) => { let c = 0; for (let i = 0; i < ctx.rows.length; i++) { const t = ctx.rowDay[i]; if (t >= s && t < e && Object.keys(keys).every((k) => String(ctx.rows[i][k]) === keys[k])) c++; } return c; };
      const vals = Object.keys(daily.dims[pd]);
      const parts = vals.map((v) => {
        const o = daily.dims[pd][v];
        const v0 = vol === '__countRows' ? rowCount({ [pd]: v }, a0, a1) : V(o, a0, a1), v1 = vol === '__countRows' ? rowCount({ [pd]: v }, a1, n) : V(o, a1, n);
        const t0 = sumR(o[m], a0, a1), t1 = sumR(o[m], a1, n);
        return { value: v, v0, v1, r0: v0 ? t0 / v0 : 0, r1: v1 ? t1 / v1 : 0 };
      });
      const V0 = U.sum(parts.map((p) => p.v0)), V1 = U.sum(parts.map((p) => p.v1)), R0 = V0 ? T0 / V0 : 0;
      const volume = (V1 - V0) * R0;
      const mixE = V1 * U.sum(parts.map((p) => ((V1 ? p.v1 / V1 : 0) - (V0 ? p.v0 / V0 : 0)) * p.r0));
      const rate = V1 * U.sum(parts.map((p) => (V1 ? p.v1 / V1 : 0) * (p.r1 - p.r0)));
      mix = { dim: pd, volumeMetric: vol === '__countRows' ? 'rows' : vol, volume, mix: mixE, rate };
    }
    const wf = pd ? byDim[pd].slice().sort((a, b) => b.delta - a.delta) : [];
    return { window: 28, priorStart: daily.dates[a0], currentStart: daily.dates[a1], end: daily.dates[n - 1], prior: T0, current: T1, delta: T1 - T0, pct: T0 ? (T1 - T0) / T0 : 0, byDim, movers, mix, primaryDim: pd, waterfall: wf };
  }
  // Predicted relative change of the target for driver changes {name: pct} (SPEC §4.3 what-if).
  function whatifCalc(model, changes, base) {
    let s = 0, lo = 0, hi = 0;
    const parts = [];
    for (const d of (model ? model.drivers : [])) {
      const p = changes[d.name]; if (!p) continue;
      const dx = d.log ? Math.log(1 + p) : p * d.mean;
      const b = d.beta, b1 = d.beta - 1.959964 * d.se, b2 = d.beta + 1.959964 * d.se;
      s += b * dx; lo += Math.min(b1 * dx, b2 * dx); hi += Math.max(b1 * dx, b2 * dx);
      parts.push({ name: d.name, pct: p, change: Math.exp(b * dx) - 1 });
    }
    const change = Math.exp(s) - 1;
    return { change, lo: Math.exp(lo) - 1, hi: Math.exp(hi) - 1, base, value: base * (1 + change), valueLo: base * Math.exp(lo), valueHi: base * Math.exp(hi), parts };
  }
  function lensROI(ctx, model) {
    const cfg = ctx.config, spend = (model ? model.drivers : []).find((d) => SPEND.test(d.name) && d.log);
    if (!spend || !cfg.group) return null;
    const n = ctx.daily.n, groups = Object.keys(ctx.daily.dims[cfg.group] || {}).sort();
    const res = [];
    for (const g of groups) {
      const rows = ctx.rows.filter((r) => String(r[cfg.group]) === g);
      const f = lensFit(ctx, model.drivers.map((d) => d.name), rows);
      const d = f && f.drivers.find((x) => x.name === spend.name);
      if (!d) continue;
      let R = 0, S = 0, GP = 0;
      const hasGP = ctx.rows[0] && typeof ctx.rows[0].gross_profit === 'number' && cfg.target !== 'gross_profit';
      for (let i = 0; i < ctx.rows.length; i++) if (ctx.rowDay[i] >= n - 28 && String(ctx.rows[i][cfg.group]) === g) { R += ctx.rows[i][cfg.target] || 0; S += ctx.rows[i][spend.name] || 0; if (hasGP) GP += ctx.rows[i].gross_profit || 0; }
      R *= 365 / 28; S *= 365 / 28; GP *= 365 / 28;
      const margin = hasGP && R > 0 ? U.clamp(GP / R, 0, 1) : 1; // lost revenue valued at gross margin (1 = no cost data: conservative)
      const incRev = d.beta * Math.log(1.1) * R, incSpend = 0.1 * S;
      const roi = incSpend ? incRev / incSpend - 1 : 0;
      const curve = U.range(21).map((i) => { const mlt = 0.5 + i * 0.05; return { mult: mlt, spend: S * mlt, revenue: R * Math.pow(mlt, d.beta) }; });
      res.push({ group: g, beta: d.beta, se: d.se, p: d.p, ci: d.ci, revenue: R, spend: S, margin, incRevenue: incRev, incSpend, roi, mroi: S ? d.beta * R / S : 0, ciExcludesZero: d.ci[0] > 0 || d.ci[1] < 0, curve });
    }
    if (res.length < 2) return res.length ? { driver: spend.name, groupDim: cfg.group, groups: res, recommendation: null } : null;
    const sorted = res.slice().sort((a, b) => a.roi - b.roi), lo = sorted[0], hi = sorted[sorted.length - 1];
    const moved = 0.1 * lo.spend;
    const gainHi = hi.revenue * (Math.pow(1 + moved / hi.spend, hi.beta) - 1), lossLo = lo.revenue * (1 - Math.pow(0.9, lo.beta));
    // When even the best group is below break-even, every extra dollar loses money: trimming the
    // least productive group's budget beats reallocating it. Net = spend saved − gross profit lost.
    let trim = null;
    if (hi.roi < 0) {
      const saved = 0.1 * lo.spend, lost = lo.revenue * (1 - Math.pow(0.9, lo.beta)), lostHi = lo.revenue * (1 - Math.pow(0.9, Math.max(lo.beta, lo.ci[1])));
      trim = { group: lo.group, saved, revenueLost: lost, margin: lo.margin, net: saved - lost * lo.margin, netLo: saved - lostHi * lo.margin,
        formula: '0.1 × S_' + lo.group + ' − R_' + lo.group + '·(1 − 0.9^β)·margin = ' + U.round(saved, 0) + ' − ' + U.round(lost, 0) + ' × ' + lo.margin.toFixed(3) + ' (β = ' + lo.beta.toFixed(3) + ')' };
    }
    return {
      driver: spend.name, groupDim: cfg.group, groups: res,
      recommendation: { from: lo.group, to: hi.group, moved, gain: gainHi - lossLo, gainHi, lossLo,
        formula: 'R_' + hi.group + '·((1+ΔS/S_' + hi.group + ')^β − 1) − R_' + lo.group + '·(1 − 0.9^β), ΔS = 10% of ' + lo.group + ' spend' },
      trim,
    };
  }

  /* ======================================================================
     Cartographer — segmentation (SPEC §4.4)
     ====================================================================== */
  const SEG_NAMES = { total: ['Core value drivers', 'Long tail'], growth: ['Rising', 'Declining'], volatility: ['Volatile', 'Steady'], margin: ['High margin', 'Low margin'], value: ['High value', 'Low value'], count: ['Core value drivers', 'Long tail'] };
  function cartographerRun(ctx) {
    const cfg = ctx.config, rows = ctx.rows, n = ctx.daily.n;
    if (!cfg.entity.length) return null;
    const hasGP = rows[0] && typeof rows[0].gross_profit === 'number' && cfg.target !== 'gross_profit';
    const ent = new Map(), nW = Math.ceil(n / 7), third = Math.floor(n / 3);
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i], k = cfg.entity.map((d) => r[d]).join(' × ');
      let e = ent.get(k);
      if (!e) { e = { key: k, total: 0, first: 0, last: 0, weeks: new Float64Array(nW), gp: 0, count: 0 }; ent.set(k, e); }
      const y = r[cfg.target] || 0, t = ctx.rowDay[i];
      e.total += y; e.count++; e.weeks[Math.floor(t / 7)] += y;
      if (t < third) e.first += y; if (t >= n - third) e.last += y;
      if (hasGP) e.gp += r.gross_profit || 0;
    }
    const E = [...ent.values()];
    if (E.length < 6) return null;
    const fnames = ['total', 'growth', 'volatility', hasGP ? 'margin' : 'value', 'count'];
    const raw = E.map((e) => {
      const wm = U.mean(e.weeks), cv = wm ? U.std(e.weeks) / wm : 0;
      const growth = e.first > 0 ? (e.last - e.first) / e.first : (e.last > 0 ? 1 : 0);
      return [Math.log1p(Math.max(0, e.total)), U.clamp(growth, -1, 3), cv, hasGP ? (e.total ? e.gp / e.total : 0) : e.total / e.count, Math.log1p(e.count)];
    });
    const { Z, mu, sd } = stats.standardize(raw);
    const r = U.rng(99);
    let idx = U.range(Z.length);
    if (idx.length > 1000) { for (let i = idx.length - 1; i > 0; i--) { const j = r.int(i + 1); [idx[i], idx[j]] = [idx[j], idx[i]]; } idx = idx.slice(0, 1000).sort((a, b) => a - b); }
    const tries = [];
    for (let k = 2; k <= 5; k++) {
      const km = stats.kmeans(Z, k, { seed: 17 + k, nInit: 5 });
      tries.push({ k, km, silhouette: stats.silhouette(Z, km.labels, idx) });
    }
    const best = tries.reduce((a, b) => (b.silhouette > a.silhouette ? b : a));
    const used = new Set();
    const clusters = best.km.centroids.map((c, ci) => {
      const order = c.map((v, j) => [j, v]).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
      let name = null;
      for (const [j, v] of order) { const nm = SEG_NAMES[fnames[j]][v >= 0 ? 0 : 1]; if (!used.has(nm)) { name = nm; break; } }
      name = name || 'Segment ' + (ci + 1); used.add(name);
      const members = E.map((e, i) => (best.km.labels[i] === ci ? i : -1)).filter((i) => i >= 0);
      const prof = fnames.map((_, j) => U.mean(members.map((i) => raw[i][j])));
      return { id: ci, name, size: members.length, centroid: c, profile: Object.fromEntries(fnames.map((f, j) => [f, j === 0 ? Math.expm1(prof[0]) : j === 4 ? Math.expm1(prof[4]) : prof[j]])), totalTarget: U.sum(members.map((i) => E[i].total)), members: members.slice(0, 12).map((i) => E[i].key) };
    });
    const totAll = U.sum(E.map((e) => e.total)) || 1;
    clusters.forEach((c) => { c.share = c.totalTarget / totAll; });
    const pca = stats.pca(Z, 2);
    return {
      entity: cfg.entity, nEntities: E.length, features: fnames, k: best.k, silhouette: best.silhouette, tries: tries.map((t) => ({ k: t.k, silhouette: t.silhouette, inertia: t.km.inertia })),
      clusters, points: E.map((e, i) => ({ key: e.key, cluster: best.km.labels[i], x: pca.scores[i][0], y: pca.scores[i][1] })), pca: { explained: pca.explained, components: pca.components },
      labels: best.km.labels, Z, mu, sd, sampleIdx: idx.length < Z.length ? idx : null,
    };
  }

  /* ======================================================================
     Lens — incident explanations (dialogue 1)
     ====================================================================== */
  const KIND_OWNER = { stockout: 'Store Ops', outage: 'IT', pricing: 'Pricing', risk: 'Fraud Ops', 'demand drop': 'Regional GM', 'demand surge': 'Commercial' };
  const matches = (r, keys) => { for (const k in keys) if (String(r[k]) !== keys[k]) return false; return true; };
  function lensExplain(ctx, inc, model) {
    const cfg = ctx.config, rows = ctx.rows, rd = ctx.rowDay, s = inc.start, e = inc.end, m = cfg.target;
    const nest = ctx.nest || {};
    const K = inc.keys, kd = Object.keys(K);
    // child dimension: first dim not in K, not a parent of a K dim, with ≥ 2 values in scope
    const parentOfK = (d) => kd.some((c) => nest[c] && nest[c][d]);
    const cands = kd.length ? cfg.dims.filter((d) => !(d in K) && !parentOfK(d)) : [cfg.group || cfg.dims[0]].filter(Boolean);
    const lagHits = (t) => { let c = 0; for (let k = 1; k <= 4; k++) if (t + 7 * k >= s && t + 7 * k <= e) c++; return c; };
    const byChild = {}, grp = {}, drvW = {}, drvP = {}, cntW = {}, cntP = {};
    let stockW = 0, nW = 0;
    const gdim = cfg.group && !(cfg.group in K) && !kd.some((c) => nest[c] && nest[c][cfg.group]) ? cfg.group : null;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i], t = rd[i];
      if (t < s - 28 || t > e) continue;
      if (!matches(r, K)) continue;
      const y = r[m] || 0, inW = t >= s, lh = lagHits(t); // window rows also serve as lags for later window days
      for (const d of cands) {
        const o = byChild[d] = byChild[d] || {}, v = String(r[d]);
        const c = o[v] = o[v] || { y: 0, ref: 0 };
        if (inW) c.y += y; c.ref += lh * y;
      }
      if (gdim) { const v = String(r[gdim]); const c = grp[v] = grp[v] || { y: 0, ref: 0 }; if (inW) c.y += y; c.ref += lh * y; }
      for (const d of cfg.drivers) {
        const x = r[d]; if (typeof x !== 'number') continue;
        if (inW) { drvW[d] = (drvW[d] || 0) + x; cntW[d] = (cntW[d] || 0) + 1; } else { drvP[d] = (drvP[d] || 0) + x; cntP[d] = (cntP[d] || 0) + 1; }
      }
      if (inW) { nW++; if (r.stockout === 1) stockW++; }
    }
    const obs = inc.at[m] ? inc.at[m].rel : inc.rel;
    // child breakdown
    let children = null;
    for (const d of cands) {
      const items = Object.entries(byChild[d] || {}).map(([v, c]) => { const ex = c.ref / 4; return { value: v, actual: c.y, expected: ex, dev: c.y - ex, rel: ex ? c.y / ex - 1 : 0 }; });
      if (items.length < 2) continue;
      const totDev = U.sum(items.map((x) => x.dev));
      items.sort((a, b) => Math.sign(totDev) * (b.dev - a.dev));
      const same = items.filter((x) => Math.sign(x.dev) === Math.sign(totDev) && Math.abs(x.rel) >= 0.5 * Math.abs(obs)).length;
      const topShare = totDev ? items[0].dev / totDev : 0;
      children = { dim: d, items, top: items[0].value, topShare, broad: same / items.length >= 0.75 && topShare < 0.5, sameShare: same / items.length };
      break;
    }
    // market-wide check across the top-level group dim
    let marketWide = null;
    if (gdim) {
      const gs = Object.entries(grp).map(([v, c]) => { const ex = c.ref / 4; return { value: v, rel: ex ? c.y / ex - 1 : 0 }; });
      const all = gs.length >= 2 && gs.every((g) => Math.sign(g.rel) === Math.sign(obs) && Math.abs(g.rel) >= 0.5 * Math.abs(obs));
      marketWide = { dim: gdim, groups: gs, all };
    }
    // driver deviations (> 20% vs prior 28 days in the same scope) and the change they predict
    const drivers = [];
    let logPred = 0;
    for (const d of cfg.drivers) {
      if (!cntW[d] || !cntP[d]) continue;
      const w = drvW[d] / cntW[d], p = drvP[d] / cntP[d];
      const dev = p ? (w - p) / Math.abs(p) : (w ? Infinity : 0);
      if (!(Math.abs(dev) > 0.2)) continue;
      const md = model && model.drivers.find((x) => x.name === d);
      let pred = null;
      if (md) {
        const lp = md.log ? (w > 0 && p > 0 ? md.beta * Math.log(w / p) : 0) : md.beta * (w - p);
        logPred += lp; pred = Math.exp(lp) - 1;
      }
      drivers.push({ name: d, prior: p, window: w, dev, pred });
    }
    const predicted = Math.exp(logPred) - 1;
    const explained = drivers.length > 0 && Math.sign(predicted) === Math.sign(obs) && Math.abs(predicted) >= 0.5 * Math.abs(obs);
    const gp = inc.at.gross_profit && cfg.target !== 'gross_profit' ? inc.at.gross_profit.rel : null;
    const priceDrop = drivers.find((d) => /price/i.test(d.name) && d.dev < -0.2);
    const entityRisk = cfg.entity.some((d) => /account|customer|card|user/i.test(d)) || ctx.dataset && ctx.dataset.template === 'bank';
    let kind;
    if (nW && stockW / nW > 0.5) kind = 'stockout';
    else if (priceDrop && gp !== null && gp < 0) kind = 'pricing';
    else if (obs <= -0.8 && (!children || children.sameShare >= 0.75)) kind = 'outage';
    else if (entityRisk && inc.dir > 0) kind = 'risk';
    else kind = obs < 0 ? 'demand drop' : 'demand surge';
    const harmful = obs < 0 || (gp !== null && gp < -0.15) || kind === 'risk';
    return { children, marketWide, drivers, predicted, observed: obs, explained, kind, owner: KIND_OWNER[kind], harmful, gpRel: gp };
  }

  /* ======================================================================
     Critic — verification rules (SPEC §5)
     ====================================================================== */
  const critic = {
    materiality(inc) {
      let best = null;
      for (const [m, a] of Object.entries(inc.at)) {
        const ok = Math.abs(a.rel) >= 0.15 && Math.abs(a.impact) >= 0.0002 * Math.abs(a.metricTotal);
        if (ok && (!best || Math.abs(a.rel) > Math.abs(best.a.rel))) best = { m, a };
      }
      return best;
    },
    anomaly(inc) {
      const mat = critic.materiality(inc);
      if (!mat) {
        const a = inc.at[inc.metric] || { rel: inc.rel, impact: inc.impact, metricTotal: 1 };
        return { status: 'rejected', reason: 'Immaterial: ' + inc.metric + ' ' + U.fmtPct(a.rel) + ', impact ' + U.fmtNum(a.impact, 0) + ' is below the 15% deviation / 0.02%-of-total bar.' };
      }
      const ex = inc.explanation;
      if (ex && ex.marketWide && ex.marketWide.all && !(ex.kind === 'risk'))
        return { status: 'rejected', reason: 'Market-wide shift: every ' + ex.marketWide.dim + ' moved the same way (' + ex.marketWide.groups.map((g) => g.value + ' ' + U.fmtPct(g.rel, 0)).join(', ') + ') — a calendar/seasonal pattern for Oracle, not a local incident.' };
      if (ex && ex.explained && !ex.harmful)
        return { status: 'rejected', reason: 'Explained & expected: ' + ex.drivers.map((d) => d.name + ' ' + U.fmtPct(d.dev, 0)).join(', ') + ' predicts ' + U.fmtPct(ex.predicted) + ' of the observed ' + U.fmtPct(ex.observed) + '.' };
      return { status: 'verified', reason: 'Verified: ' + mat.m + ' ' + U.fmtPct(mat.a.rel) + ' vs expected (' + U.fmtNum(mat.a.impact, 0) + ')' + (ex && ex.children ? ', ' + spreadText(ex.children) : '') + (ex && ex.drivers.length && !ex.explained ? '; drivers explain only ' + U.fmtPct(ex.predicted) : ex && ex.explained ? '; driver-explained but harmful' : '; no driver explanation') + '.' };
    },
    driver(d, leak) {
      if (leak) return { status: 'rejected', reason: 'Leakage: |r| > 0.95 with the target.' };
      if (d.p < 0.05) return { status: 'verified', reason: 'Significant: p = ' + fmtP(d.p) + ', 95% CI [' + U.round(d.ci[0], 3) + ', ' + U.round(d.ci[1], 3) + '], n = ' + d.n + '.' };
      return { status: 'rejected', reason: 'Not significant: p = ' + fmtP(d.p) + ' ≥ 0.05.' };
    },
    brk(b) {
      if (b.flagged) return { status: 'verified', reason: 'Break verified: |t| = ' + Math.abs(b.t).toFixed(1) + ' > 8, share ' + U.fmtPct(b.rel) + ', ' + b.post + ' days after, still ' + U.fmtPct(b.lastDev / b.before) + ' in the last 28 days.' };
      const why = b.reason || (Math.abs(b.t) <= 8 ? '|t| = ' + Math.abs(b.t).toFixed(1) + ' ≤ 8' : Math.abs(b.rel) <= 0.05 ? 'shift ' + U.fmtPct(b.rel) + ' below 5%' : !b.persistent ? 'not persistent in the last 28 days' : 'too few days after the split');
      return { status: 'rejected', reason: 'Rejected: ' + why + '.' };
    },
    forecast(o) {
      return o.ensemble.beatsNaive
        ? { status: 'verified', reason: 'Ensemble WAPE ' + pct2(o.ensemble.wapeB) + ' beats seasonal naive ' + pct2(o.ensemble.naiveWapeB) + ' on the honest fold B.' }
        : { status: 'rejected', reason: 'Ensemble WAPE ' + pct2(o.ensemble.wapeB) + ' does not beat naive ' + pct2(o.ensemble.naiveWapeB) + '; Oracle falls back to ' + o.ensemble.fallback + '.' };
    },
    roi(g) {
      return g.ciExcludesZero ? { status: 'verified', reason: '95% CI of β [' + U.round(g.ci[0], 3) + ', ' + U.round(g.ci[1], 3) + '] excludes 0.' }
        : { status: 'review', reason: 'Needs review: 95% CI of β [' + U.round(g.ci[0], 3) + ', ' + U.round(g.ci[1], 3) + '] includes 0.' };
    },
    segment(s) {
      return s.silhouette >= 0.25 ? { status: 'verified', reason: 'Silhouette ' + s.silhouette.toFixed(2) + ' ≥ 0.25 at k = ' + s.k + '.' }
        : { status: 'note', reason: 'Weak structure: silhouette ' + s.silhouette.toFixed(2) + ' < 0.25; treat segments as indicative.' };
    },
  };
  const spreadText = (c) => (c.broad ? 'broad-based across ' + c.dim + ' (' + Math.round(c.sameShare * 100) + '% of values move together)'
    : c.topShare >= 0.5 ? 'concentrated in ' + c.dim + '=' + c.top + ' (' + Math.round(c.topShare * 100) + '% of the deviation)'
      : 'spread across ' + c.dim + ' (largest: ' + c.top + ', ' + Math.round(c.topShare * 100) + '%)');
  const fmtP = (p) => (p < 1e-4 ? p.toExponential(1) : p.toFixed(4));
  const pct2 = (x) => (x * 100).toFixed(2) + '%';

  /* ======================================================================
     Strategist — ranked, dollar-valued actions (SPEC §6). Works from the state alone,
     so the assumptions editor can re-run it without re-running the mesh.
     ====================================================================== */
  function strategist(state) {
    const cfg = state.config, as = cfg.assumptions || {}, cur = cfg.currency || 'USD';
    const $ = (x) => U.fmtMoney(x, cur);
    const acts = [];
    const add = (a) => acts.push(Object.assign({ period: 'one-off' }, a));
    const tr = (id) => { const a = (state.agents || []).find((x) => x.id === id); return a ? a.trust.mean : 0.67; };
    // 1. verified incidents
    const inc = (state.anomalies ? state.anomalies.incidents : []).filter((i) => i.verdict && i.verdict.status === 'verified');
    const valued = inc.map((i) => {
      const ex = i.explanation || {}, kind = ex.kind || (i.dir < 0 ? 'demand drop' : 'demand surge');
      let m = cfg.target, v = i.at[cfg.target] ? i.at[cfg.target].impact : i.impact, f;
      if (kind === 'pricing' && i.at.gross_profit) { m = 'gross_profit'; v = i.at.gross_profit.impact; }
      let value = Math.abs(v);
      f = 'Σ(actual − expected) ' + m + ' at ' + i.label + ', ' + i.startDate + (i.endDate !== i.startDate ? '…' + i.endDate : '') + ' = ' + $(v) + ' (expected = median of the same weekday 1–4 weeks earlier)';
      if (kind === 'risk') { value = Math.abs(v) * (as.recoveryRate || 0.7); f += ' × recovery rate ' + Math.round((as.recoveryRate || 0.7) * 100) + '%'; }
      if (m === cfg.target && i.metric === '__count' && kind === 'risk' && Math.abs(v) < 1) value = 0;
      return { i, kind, value, f };
    }).sort((a, b) => b.value - a.value);
    const titles = {
      stockout: (l) => 'Fix replenishment at ' + l + ' (stockout)', outage: (l) => 'Add POS failover / monitoring at ' + l,
      pricing: (l) => 'Correct pricing at ' + l + ' and add a price-floor guardrail', risk: (l) => 'Block and investigate ' + l,
      'demand drop': (l) => 'Investigate the demand drop in ' + l, 'demand surge': (l) => 'Capture the demand surge in ' + l,
    };
    valued.slice(0, 6).forEach(({ i, kind, value, f }) => add({
      title: titles[kind](i.label) + ' — ' + i.startDate + (i.endDate !== i.startDate ? '…' + i.endDate : ''), owner: KIND_OWNER[kind] || 'Operations',
      impact: value, confidence: U.clamp(0.5 + Math.abs(i.z) / 20, 0.5, 0.95), evidence: [i.findingId], formula: f, kind: 'incident',
    }));
    if (valued.length > 6) {
      const rest = valued.slice(6);
      add({ title: 'Review ' + rest.length + ' further verified incidents', owner: KIND_OWNER[rest[0].kind] || 'Operations', impact: U.sum(rest.map((x) => x.value)),
        confidence: 0.6, evidence: rest.map((x) => x.i.findingId), formula: 'Σ of ' + rest.length + ' incident values (each Σ(actual − expected))', kind: 'incident' });
    }
    // 2. structural breaks (top-level only)
    const brks = (state.breaks ? state.breaks.items : []).filter((b) => b.verdict && b.verdict.status === 'verified' && !b.nestedIn);
    brks.forEach((b) => add({
      title: 'Competitive response in ' + b.dim + '=' + b.value + ' (share ' + U.fmtPct(b.rel) + ' since ' + b.date + ')', owner: 'Regional GM', period: '/yr',
      impact: b.atRisk, confidence: U.clamp(0.6 + Math.min(Math.abs(b.t), 40) / 100, 0.6, 0.9), evidence: [b.findingId], kind: 'break',
      formula: '|Δshare| ' + (Math.abs(b.delta) * 100).toFixed(2) + ' pp × annualised ' + cfg.target + ' ' + $(state.breaks.annualTotal) + ' (last-28-day run rate × 365) = ' + $(b.atRisk) + '/yr at risk',
    }));
    // 3. marketing ROI reallocation
    const roi = state.drivers && state.drivers.roi;
    if (roi && roi.trim) {
      const t = roi.trim, g = roi.groups.find((x) => x.group === t.group);
      add({ title: 'Trim 10% of ' + roi.driver + ' in ' + roi.groupDim + '=' + t.group + ' (marginal ROI ' + U.fmtPct(g.roi, 0) + ': every region is below break-even)',
        owner: 'Marketing', period: '/yr', impact: Math.max(0, t.net), confidence: g.verdict && g.verdict.status === 'verified' ? 0.65 : 0.4, evidence: roi.groups.map((x) => x.findingId), kind: 'roi',
        formula: t.formula + ' = ' + $(t.net) + '/yr net (spend saved ' + $(t.saved) + ', revenue lost ' + $(t.revenueLost) + ' at ' + (t.margin * 100).toFixed(1) + '% gross margin; at the upper 95% bound of β: ' + $(t.netLo) + ')' });
    } else if (roi && roi.recommendation) {
      const r = roi.recommendation, gFrom = roi.groups.find((g) => g.group === r.from), gTo = roi.groups.find((g) => g.group === r.to);
      const ok = gFrom.verdict && gTo.verdict && gFrom.verdict.status === 'verified' && gTo.verdict.status === 'verified';
      add({ title: 'Move 10% of ' + roi.driver + ' from ' + roi.groupDim + '=' + r.from + ' (ROI ' + U.fmtPct(gFrom.roi, 0) + ') to ' + r.to + ' (ROI ' + U.fmtPct(gTo.roi, 0) + ')',
        owner: 'Marketing', period: '/yr', impact: Math.max(0, r.gain), confidence: ok ? 0.7 : 0.4, evidence: roi.groups.map((g) => g.findingId), kind: 'roi',
        formula: r.formula + ' = ' + $(r.gainHi) + ' − ' + $(r.lossLo) + ' = ' + $(r.gain) + '/yr (ΔS = ' + $(r.moved) + ')' });
    }
    // 4. pricing from the price elasticity
    const pd = state.drivers && state.drivers.model && state.drivers.model.drivers.find((d) => /price/i.test(d.name) && d.log);
    if (pd && pd.verdict && pd.verdict.status === 'verified') {
      const annual = state.drivers.annualTarget;
      if (pd.beta > 0) {
        const v = (Math.pow(1.03, pd.beta) - 1) * annual;
        add({ title: 'Test a +3% price increase (revenue elasticity to price ' + pd.beta.toFixed(2) + ' > 0: demand is inelastic)', owner: 'Pricing', period: '/yr', impact: v, confidence: 0.6, evidence: [pd.findingId], kind: 'pricing',
          formula: '(1.03^' + pd.beta.toFixed(3) + ' − 1) × annual ' + cfg.target + ' ' + $(annual) + ' = ' + $(v) + '/yr' });
      } else {
        const v = (Math.pow(0.97, pd.beta) - 1) * annual;
        add({ title: 'Shift to targeted promotions (units elasticity ' + (pd.unitsElasticity !== undefined ? pd.unitsElasticity.toFixed(2) : pd.beta.toFixed(2)) + ': demand is price-elastic)', owner: 'Pricing', period: '/yr', impact: Math.max(0, v), confidence: 0.55, evidence: [pd.findingId], kind: 'pricing',
          formula: '(0.97^' + pd.beta.toFixed(3) + ' − 1) × annual ' + cfg.target + ' ' + $(annual) + ' = ' + $(v) + '/yr from a targeted 3% price cut (revenue, before margin)' });
      }
    }
    // 5. forecast → working capital
    const fc = state.forecast;
    if (fc && state.drivers && state.drivers.avgDailyCOGS && fc.ensemble.naiveWapeB > 0) {
      const ratio = Math.max(0, 1 - fc.ensemble.wapeB / fc.ensemble.naiveWapeB);
      const freed = state.drivers.avgDailyCOGS * (as.safetyStockDays || 10) * ratio, save = freed * (as.carryingCost || 0.22);
      if (save > 0) add({ title: 'Cut safety stock using the ' + (ratio * 100).toFixed(0) + '% more accurate forecast (frees ' + $(freed) + ' working capital)', owner: 'Supply Chain / Finance', period: '/yr', impact: save,
        confidence: U.clamp(tr('oracle'), 0.5, 0.9), evidence: [fc.findingId], kind: 'forecast',
        formula: 'avg daily COGS ' + $(state.drivers.avgDailyCOGS) + ' × ' + (as.safetyStockDays || 10) + ' safety-stock days × (1 − ' + pct2(fc.ensemble.wapeB) + ' / ' + pct2(fc.ensemble.naiveWapeB) + ') = ' + $(freed) + ' freed; × ' + Math.round((as.carryingCost || 0.22) * 100) + '% carrying cost = ' + $(save) + '/yr' });
    }
    // 6. segments
    const seg = state.segments;
    if (seg && seg.clusters.length) {
      const byG = (a, b) => (a.profile.growth || 0) - (b.profile.growth || 0);
      const weak = seg.clusters.filter((c) => c.share <= 0.5).sort(byG)[0] || seg.clusters.slice().sort(byG)[0];
      const up = as.segmentUplift === undefined ? 0.02 : as.segmentUplift;
      const v = weak.totalTarget * (365 / state.daily.n) * up;
      add({ title: 'Targeted programme for the "' + weak.name + '" segment (' + weak.size + ' ' + seg.entity.join(' × ') + ', growth ' + U.fmtPct(weak.profile.growth || 0, 0) + ')', owner: 'Commercial', period: '/yr', impact: v,
        confidence: seg.verdict && seg.verdict.status === 'verified' ? 0.5 : 0.35, evidence: [seg.findingId], kind: 'segment',
        formula: 'segment annualised ' + cfg.target + ' ' + $(weak.totalTarget * 365 / state.daily.n) + ' × assumed uplift ' + Math.round(up * 100) + '% = ' + $(v) + '/yr' });
    }
    // 7. fraud model vs rules
    const ev = state.anomalies && state.anomalies.iforest && state.anomalies.iforest.evaluation;
    if (ev && ev.labelled && ev.kind === 'fraud') {
      const ann = 365 / state.daily.n, rec = as.recoveryRate || 0.7, mins = as.reviewMinutes || 8, cost = as.analystCost || 60;
      const caught = ev.model.valueCaught * rec * ann, hours = Math.max(0, ev.rules.fp - ev.model.fp) * mins / 60 * ann, saved = hours * cost;
      add({ title: 'Route isolation-forest alerts to Fraud Ops (recall ' + U.fmtPct(ev.model.recall, 0).replace('+', '') + ', precision ' + U.fmtPct(ev.model.precision, 0).replace('+', '') + ' vs rules ' + U.fmtPct(ev.rules.precision, 0).replace('+', '') + ')',
        owner: 'Fraud Ops', period: '/yr', impact: caught + saved, confidence: 0.75, evidence: ['F-iforest'], kind: 'fraud',
        formula: 'fraud caught by model ' + $(ev.model.valueCaught) + ' (rules ' + $(ev.rules.valueCaught) + ') × ' + Math.round(rec * 100) + '% recovery × ' + ann.toFixed(2) + ' (annualise) = ' + $(caught) + '; + (' + ev.rules.fp + ' − ' + ev.model.fp + ') fewer false alerts × ' + mins + ' min × $' + cost + '/h × ' + ann.toFixed(2) + ' = ' + $(saved) + '/yr' });
    }
    // 8. automation
    const hrs = as.analystHours || 40, ac = as.analystCost || 85, cyc = as.cyclesPerYear || 12;
    add({ title: 'Automate the analysis cycle (' + (state.analysesRun || 5) + ' analyses per run)', owner: 'Analytics', period: '/yr', impact: hrs * ac * cyc, confidence: 0.8, evidence: [], kind: 'automation',
      formula: hrs + ' analyst hours per manual cycle × $' + ac + '/h × ' + cyc + ' cycles/yr = ' + $(hrs * ac * cyc) + '/yr (assumption, editable)' });
    acts.forEach((a) => { a.impactLabel = $(a.impact) + (a.period === '/yr' ? '/yr' : ''); });
    insight.score(state, acts);
    acts.sort((a, b) => b.score - a.score || b.impact * b.confidence - a.impact * a.confidence);
    acts.forEach((a, k) => { a.priority = k + 1; a.id = 'A' + (k + 1); });
    const annual = U.sum(acts.filter((a) => a.period === '/yr').map((a) => a.impact)), oneOff = U.sum(acts.filter((a) => a.period !== '/yr').map((a) => a.impact));
    return { actions: acts, impact: { total: annual + oneOff, annual, oneOff, currency: cur } };
  }

  /* ======================================================================
     Narrator — headline, brief and chart explanations (SPEC §8.3)
     ====================================================================== */
  const CHART_IDS = ['overview.main', 'overview.mesh', 'mesh.graph', 'forecast.backtest', 'forecast.errors', 'forecast.coverage',
    'anomalies.incidents', 'anomalies.iforest', 'anomalies.scorecard', 'drivers.coef', 'drivers.whatif', 'drivers.roi', 'drivers.curve',
    'drivers.waterfall', 'segments.pca', 'learning.error', 'learning.weights', 'learning.trust', 'data.quality',
    'decide.scenarios', 'decide.fan', 'decide.tornado', 'decide.optimiser', 'decide.goalseek', 'tree.tree', 'tree.causes', 'tree.drill', 'overview.map', 'decide.surface', 'act.scores', 'act.measure'];
  function narrator(state) {
    const cfg = state.config, cur = cfg.currency || 'USD', $ = (x) => U.fmtMoney(x, cur), tgt = cfg.target;
    const fc = state.forecast, an = state.anomalies, dr = state.drivers, sg = state.segments, br = state.breaks, ln = state.learning;
    const ver = an ? an.incidents.filter((i) => i.verdict.status === 'verified') : [];
    const vb = br ? br.items.filter((b) => b.verdict.status === 'verified' && !b.nestedIn) : [];
    const top = state.actions[0];
    const last28 = U.sum(state.daily.overall[tgt].slice(-28)), prev28 = U.sum(state.daily.overall[tgt].slice(-56, -28));
    // headline: the strongest verified finding by value
    let headline;
    const bigBreak = vb.slice().sort((a, b) => b.atRisk - a.atRisk)[0];
    const fraud = state.actions.find((a) => a.kind === 'fraud');
    if (bigBreak && bigBreak.atRisk >= (top ? top.impact * 0.5 : 0)) headline = bigBreak.dim[0].toUpperCase() + bigBreak.dim.slice(1) + ' ' + bigBreak.value + ' lost ' + U.fmtPct(Math.abs(bigBreak.rel)).replace('+', '') + ' of ' + tgt + ' share since ' + bigBreak.date + ' — ' + $(bigBreak.atRisk) + '/yr at risk';
    else if (fraud) headline = 'Isolation forest catches ' + U.fmtPct(an.iforest.evaluation.model.recall, 0).replace('+', '') + ' of labelled fraud with ' + an.iforest.evaluation.model.fp + ' false alerts (rules: ' + an.iforest.evaluation.rules.fp + ') — ' + fraud.impactLabel + ' identified';
    else if (top) headline = top.title + ' — ' + top.impactLabel;
    else headline = tgt + ' ' + U.fmtPct(prev28 ? last28 / prev28 - 1 : 0) + ' over the last 28 days';
    headline += '; ' + ver.length + ' incident' + (ver.length === 1 ? '' : 's') + ' verified' + (fc && fc.ensemble.beatsNaive ? ', forecast ' + (fc.ensemble.improvement * 100).toFixed(0) + '% more accurate than naive' : '') + '.';
    const brief = [];
    if (state.reconciliation && !state.reconciliation.ok) brief.push(state.reconciliation.text + '. Check the source before relying on the figures below.');
    brief.push(tgt + ' was ' + $(last28) + ' over the last 28 days (' + U.fmtPct(prev28 ? last28 / prev28 - 1 : 0) + ' vs the prior 28).');
    if (fc) brief.push('Next ' + fc.h + ' days: ' + $(fc.future.total) + ' forecast (90% range ' + $(fc.future.totalLo) + '–' + $(fc.future.totalHi) + '); backtest error ' + pct2(fc.ensemble.wapeB) + ' vs ' + pct2(fc.ensemble.naiveWapeB) + ' for a naive repeat-last-week forecast' + (fc.ensemble.beatsNaive ? '' : ' — ensemble did not win, so Oracle uses ' + fc.ensemble.fallback) + '.');
    if (vb.length) brief.push('Structural break: ' + vb.map((b) => b.dim + '=' + b.value + ' share ' + U.fmtPct(b.rel) + ' from ' + b.date + ' (' + $(b.atRisk) + '/yr at risk)').join('; ') + '.');
    if (ver.length) brief.push(ver.length + ' verified incident' + (ver.length > 1 ? 's' : '') + ' (of ' + an.incidents.length + ' raised; the Critic rejected the rest): ' + ver.slice().sort((a, b) => Math.abs((b.at[tgt] || b).impact) - Math.abs((a.at[tgt] || a).impact)).slice(0, 3).map((i) => i.label + ' ' + i.startDate + ' (' + (i.explanation ? i.explanation.kind : '') + ', ' + U.fmtPct(i.rel, 0) + ')').join('; ') + '.');
    const price = dr && dr.model && dr.model.drivers.find((d) => d.unitsElasticity !== undefined);
    const mk = dr && dr.model && dr.model.drivers.find((d) => SPEND.test(d.name));
    if (price) brief.push('Price elasticity of units ' + price.unitsElasticity.toFixed(2) + ' (p ' + fmtP(price.p) + ')' + (mk ? '; ' + mk.name + ' elasticity ' + mk.beta.toFixed(3) + ' (p ' + fmtP(mk.p) + ')' : '') + '.');
    if (an && an.iforest && an.iforest.evaluation && an.iforest.evaluation.kind === 'fraud') { const e = an.iforest.evaluation; brief.push('Fraud model: recall ' + (e.model.recall * 100).toFixed(1) + '%, precision ' + (e.model.precision * 100).toFixed(1) + '% vs rules ' + (e.rules.recall * 100).toFixed(1) + '% / ' + (e.rules.precision * 100).toFixed(1) + '%.'); }
    if (top) brief.push('Top action: ' + top.title + ' (' + top.owner + ', ' + top.impactLabel + ', confidence ' + Math.round(top.confidence * 100) + '%). Total value identified ' + $(state.impact.total) + ' (' + $(state.impact.annual) + '/yr recurring + ' + $(state.impact.oneOff) + ' one-off), all from editable assumptions.');
    if (ln) brief.push('Learning: adaptive pipeline WAPE ' + pct2(ln.summary.adaptiveWape) + ' vs static ' + pct2(ln.summary.staticWape) + ' over ' + ln.steps.length + ' streamed days; ' + ln.summary.alarms + ' drift alarm(s).');
    const X = {};
    const e = (id, what, read, sowhat) => { X[id] = { what, read, sowhat }; };
    if (fc) {
      e('overview.main', 'Daily ' + tgt + ' (all ' + state.dataset.nRows.toLocaleString('en-US') + ' rows) with the ' + fc.h + '-day ensemble forecast and its conformal 90% band.',
        'Ink line = actuals; pink line = forecast; shaded band = 90% interval from held-out residuals; pink dots = verified incidents; dashed line = structural break.',
        'Next ' + fc.h + ' days ' + $(fc.future.total) + ' (' + $(fc.future.totalLo) + '–' + $(fc.future.totalHi) + ')' + (vb.length ? '; the level shift at ' + vb[0].date + ' is modelled as an intervention' : '') + '.');
      const bm = fc.models.slice().sort((a, b) => a.wapeB - b.wapeB)[0];
      e('forecast.backtest', 'The last ' + fc.h + ' days held out (fold B): actuals vs each model and the weighted ensemble, trained only on earlier data.',
        'Ink = actual; pink = ensemble; grey lines = individual models; band = conformal 90% interval.',
        'Ensemble error ' + pct2(fc.ensemble.wapeB) + ' vs ' + pct2(fc.ensemble.naiveWapeB) + ' naive (' + (fc.ensemble.improvement * 100).toFixed(0) + '% better); best single model ' + bm.name + ' ' + pct2(bm.wapeB) + '.');
      e('forecast.errors', 'Weighted absolute percentage error (WAPE) of each model on fold B, with the ensemble weight learned on fold A.',
        'Bar length = error (shorter is better); label = weight w ∝ exp(−4·WAPE/min WAPE).',
        fc.models.map((m) => m.name + ' ' + (m.weight * 100).toFixed(0) + '%').join(', ') + ' of the final ensemble.');
      e('forecast.coverage', 'Share of fold-B days whose actual fell inside the 90% conformal band.',
        'Pink marker = measured coverage; ink tick = 90% target.',
        (fc.coverage.measured * 100).toFixed(0) + '% coverage (' + fc.coverage.covered + '/' + fc.coverage.n + ' days) with a ±' + (fc.q * 100).toFixed(1) + '% band — ' + (Math.abs(fc.coverage.measured - 0.9) <= 0.15 ? 'well calibrated' : 'treat the band with care') + '.');
    }
    // count the Narrator's own brief.ready message, posted right after this runs
    const nAg = state.messages.length + (state.messages.some((m) => m.topic === 'brief.ready') ? 0 : 1);
    const busiest = state.agents.slice().sort((a, b) => b.sent - a.sent)[0];
    e('overview.mesh', 'The 11 specialist agents plus the Conductor and the ' + nAg + ' messages they exchanged on this run.', 'Nodes = agents; edge width = messages between them; pink = the Critic.', busiest.name + ' was busiest (' + busiest.sent + ' messages); the Critic issued ' + state.verdicts.length + ' verdicts.');
    e('mesh.graph', 'Who talked to whom: every message on the bus, replayable step by step.', 'Conductor in the centre, agents on the ring; edge width = message count; a pulse travels along the edge as each message is replayed.', state.verdicts.filter((v) => v.status === 'verified').length + ' findings verified and ' + state.verdicts.filter((v) => v.status === 'rejected').length + ' rejected; every number in the log is computed from the data.');
    if (an) {
      e('anomalies.incidents', 'Incidents: days where a series deviates from the median of the same weekday 1–4 weeks earlier by ≥ ' + an.threshold.toFixed(2) + ' robust z.',
        'Each sparkline: ink = actual, grey = expected, pink window = the incident; card shows z, impact, the Lens explanation and the Critic verdict.',
        ver.length + ' verified of ' + an.incidents.length + ' raised; verified impact on ' + tgt + ' ' + $(U.sum(ver.map((i) => (i.at[tgt] ? i.at[tgt].impact : 0)))) + '.');
      const ev = an.iforest && an.iforest.evaluation;
      e('anomalies.iforest', 'Row-level isolation forest (100 trees, 256-row subsamples) flagging the top ' + (cfg.contamination * 100).toFixed(1) + '% most isolated rows, compared with a rule baseline.',
        'Bars = precision, recall and F1 against labelled rows; pink = model, ink = rules.',
        ev && ev.labelled ? 'Model precision ' + (ev.model.precision * 100).toFixed(1) + '% / recall ' + (ev.model.recall * 100).toFixed(1) + '% vs rules ' + (ev.rules.precision * 100).toFixed(1) + '% / ' + (ev.rules.recall * 100).toFixed(1) + '%.' : an.iforest.nFlagged + ' rows flagged; no labels available to score them.');
      const gt = an.evaluation;
      e('anomalies.scorecard', 'Ground-truth scorecard: each injected incident in the synthetic data and whether the mesh caught it.',
        'Rows = injected incidents; ✓ yes = caught by a verified finding (or removed by Sentinel for duplicates); ✕ = missed.',
        gt ? 'Recall ' + gt.detected + '/' + gt.total + ' injected incidents; precision of verified incidents ' + (gt.precision * 100).toFixed(0) + '%.' : 'No ground truth for this dataset.');
    }
    if (dr && dr.model) {
      const sig = dr.model.drivers.filter((d) => d.p < 0.05);
      e('drivers.coef', 'Fixed-effects regression of log ' + tgt + ' on drivers (n = ' + dr.model.n.toLocaleString('en-US') + ', R² ' + dr.model.r2.toFixed(3) + '), controlling for ' + dr.model.dims.join(', ') + ', weekday, season and trend.',
        'Dot = coefficient (elasticity for log drivers); whisker = 95% CI; pink = significant at p < 0.05.',
        sig.length ? sig.map((d) => d.name + ' ' + d.beta.toFixed(3)).join(', ') + ' are significant' + (price ? '; units elasticity to price ' + price.unitsElasticity.toFixed(2) : '') + '.' : 'No driver is significant at 5%.');
      e('drivers.whatif', 'What-if: the model-implied change in the next ' + (fc ? fc.h : 28) + '-day ' + tgt + ' when drivers move.',
        'Sliders change each driver by ±30%; result = exp(β·ln(1+p)) − 1, range from β ± 1.96·SE.',
        'Planned inputs (price, promotions, marketing) are known in advance, so the forecast uses their actual values in backtests.');
      e('drivers.waterfall', 'Change in ' + tgt + ': last 28 days vs the prior 28, split by ' + (dr.attribution ? dr.attribution.primaryDim : 'dimension') + '.',
        'Bars step from the prior total to the current total; pink = negative contribution.',
        dr.attribution ? 'Total ' + U.fmtPct(dr.attribution.pct) + ' (' + $(dr.attribution.delta) + '); biggest mover ' + dr.attribution.movers[0].dim + '=' + dr.attribution.movers[0].value + ' ' + $(dr.attribution.movers[0].delta) + (dr.attribution.mix ? '; volume ' + $(dr.attribution.mix.volume) + ', mix ' + $(dr.attribution.mix.mix) + ', rate ' + $(dr.attribution.mix.rate) : '') + '.' : '');
      if (dr.roi) {
        const r = dr.roi;
        e('drivers.roi', 'Marginal ROI of ' + r.driver + ' by ' + r.groupDim + ': incremental ' + tgt + ' from +10% spend (β·ln 1.1·revenue) per incremental dollar, minus 1.',
          'Bar = incremental revenue per extra $1 of spend ($1 = break-even; pink = best); grey label = ROI and elasticity β with its significance.',
          r.trim ? 'Every ' + r.groupDim + ' is below break-even (best ' + U.fmtPct(Math.max(...r.groups.map((g) => g.roi)), 0) + '); trimming 10% of ' + r.trim.group + "'s budget nets " + $(r.trim.net) + '/yr after the gross profit it loses.'
            : r.recommendation ? 'Moving 10% of ' + r.recommendation.from + "'s budget to " + r.recommendation.to + ' adds ' + $(r.recommendation.gain) + '/yr.' : 'Only one group could be fitted.');
        e('drivers.curve', 'Response curve: annual ' + tgt + ' as ' + r.driver + ' scales from 50% to 150% of today, per ' + r.groupDim + '.',
          'Each line = a group; curvature = diminishing returns (revenue ∝ spend^β, β < 1); dot = today.',
          'Every extra dollar returns less; ' + r.groups.slice().sort((a, b) => b.roi - a.roi)[0].group + ' has the steepest curve today.');
      }
    }
    if (sg) e('segments.pca', sg.nEntities + ' ' + sg.entity.join(' × ') + ' entities clustered by k-means (k = ' + sg.k + ') on ' + sg.features.join(', ') + '; shown on the first two principal components.',
      'Dot = entity; colour = cluster; axes = PC1 (' + (sg.pca.explained[0] * 100).toFixed(0) + '%) and PC2 (' + (sg.pca.explained[1] * 100).toFixed(0) + '%) of variance.',
      'Silhouette ' + sg.silhouette.toFixed(2) + (sg.silhouette >= 0.25 ? ' (real structure)' : ' (weak structure)') + '; largest segment "' + sg.clusters.slice().sort((a, b) => b.share - a.share)[0].name + '" holds ' + (sg.clusters.slice().sort((a, b) => b.share - a.share)[0].share * 100).toFixed(0) + '% of ' + tgt + '.');
    if (ln) {
      const s = ln.summary;
      e('learning.error', 'Rolling 14-day error of the adaptive pipeline (online re-weighting + drift-triggered retraining) vs a static one, over the last ' + ln.steps.length + ' days replayed one at a time.',
        'Pink = adaptive; ink = static; dashed lines = Page-Hinkley drift alarms.',
        'Adaptive WAPE ' + pct2(s.adaptiveWape) + ' vs static ' + pct2(s.staticWape) + (s.afterDriftAdaptive !== null ? '; after the first alarm ' + pct2(s.afterDriftAdaptive) + ' vs ' + pct2(s.afterDriftStatic) : '') + '.');
      e('learning.weights', 'Ensemble weights over time under fixed-share Hedge (η = 10, α = 0.03).', 'Stacked areas = each model\'s weight; they sum to 100% every day.', 'Final weights: ' + MODELS.map(([id, nm], i) => nm + ' ' + (ln.steps[ln.steps.length - 1].weights[i] * 100).toFixed(0) + '%').join(', ') + '.');
      e('learning.trust', "Oracle's Bayesian trust: Beta(a, b) updated daily — a + 1 when the 1-step error beats its rolling median, else b + 1.", 'Line = posterior mean a/(a+b); band = 90% credible interval.', 'Trust ended at ' + (s.oracleTrust * 100).toFixed(0) + '% after ' + ln.steps.length + ' days.');
    }
    const ta = state.tree && state.tree.analyses.prior;
    if (ta) Object.assign(X, tree.explain(ta, tgt));
    const C = state.facts ? geo3d.columns(state) : null;
    if (C) {
      const w = C.worst, gs = C.cols.filter((c) => c.growth !== null).map((c) => c.growth);
      e('overview.map', 'One column per ' + (C.childDim || C.groupDim) + (C.nested ? ' grouped by ' + C.groupDim : ' × ' + C.childDim) + ': height = ' + tgt + ' over the last 28 days, colour = growth ' + C.windows.label + '. Schematic layout, not geography; the 2D view shows the same tiles flat.',
        'Taller = bigger; pink = shrinking, grey = flat, blue = growing. Tour steps through the biggest and the weakest columns; hover a column for its numbers.',
        w ? 'Weakest: ' + w.label + (C.nested ? ' (' + C.groupDim + ' ' + w.group + ')' : '') + ' ' + U.fmtPct(w.growth) + ' vs a median of ' + U.fmtPct(U.median(gs)) + '; biggest: ' + C.biggest.label + ' ' + $(C.biggest.value) + '.' : 'Biggest: ' + C.biggest.label + ' ' + $(C.biggest.value) + '.');
    }
    const SF = state.decide ? decide.surface(state) : null;
    if (SF) e('decide.surface', 'Contribution over the next ' + SF.h + ' days for every mix of ' + SF.price + ' (−20% to +20%) and ' + SF.spend + ' (−50% to +50%), from the same elasticities and margin as the scenarios.',
      'Height and colour = contribution; the dot labelled "today" = today; pink dot = highest point on the grid; pink outline = the range of daily ' + SF.price + ' and ' + SF.spend + ' the data has seen (P5–P95).',
      'Today ' + $(SF.base) + '; best on the grid ' + $(SF.best.v) + ' at ' + SF.price + ' ' + U.fmtPct(SF.best.x, 0) + ', ' + SF.spend + ' ' + U.fmtPct(SF.best.y, 0) + (SF.best.onEdge ? ' — on the grid edge and outside the observed range, so treat it as the model extrapolating; test small moves inside the outline first.' : '.'));
    const dc = state.decide;
    if (dc) {
      const c = dc.context, b = dc.scenarios[0], dn = dc.scenarios[1], up = dc.scenarios[2], kl = c.kpi === 'contribution' ? 'contribution' : tgt;
      const kv = (sc) => sc.det.kpi;
      e('decide.scenarios', 'Base, downside and upside cases for the next ' + c.h + ' days, each simulated 10,000 times. ' + (c.kpi === 'contribution' ? 'Contribution = ' + tgt + ' − cost of goods (' + (c.margin !== null ? (100 * c.margin).toFixed(1) + '% margin today' : 'none') + ') − ' + (c.spend || 'spend') + '.' : 'No cost or spend columns, so the outcome is ' + tgt + '.'),
        'Columns = scenarios; edit any input and every figure recomputes. Range = Monte Carlo 5th–95th percentile; chance = share of simulations that beat the target.',
        'Base ' + kl + ' ' + $(kv(b)) + ' (simulated 90% range ' + $(b.mc.kpi.p5) + '–' + $(b.mc.kpi.p95) + '); downside ' + $(kv(dn)) + ', upside ' + $(kv(up)) + '. Chance of beating the last ' + c.h + " days' " + tgt + ' (' + $(c.actualLast) + '): ' + (b.mc.pHit * 100).toFixed(0) + '%.');
      e('decide.fan', 'Cumulative ' + tgt + ' over the next ' + c.h + ' days across 10,000 simulated futures: forecast errors resampled from the ensemble\'s ' + c.nResiduals + ' backtest days in week-long blocks' + (c.drivers.length ? ', elasticities drawn from their standard errors' : '') + '.',
        'Each line shows cumulative ' + tgt + ' minus the target pace (the target spread over the days in proportion to the forecast, so weekly patterns cancel); the dashed zero line is on target. Dark band = middle 50% of futures; light band = 90%; pink line = median.',
        'By day ' + c.h + ': median ' + $(b.mc.fan.p50[c.h - 1]) + ', 1-in-20 low ' + $(b.mc.fan.p5[c.h - 1]) + '. ' + (Math.abs(c.residualMean) > 0.01 ? 'The backtest errors average ' + U.fmtPct(c.residualMean) + ', so the simulations keep that bias rather than hide it.' : 'Backtest errors average ' + U.fmtPct(c.residualMean) + ' (no material bias).'));
      const tb = dc.tornado.bars[0];
      e('decide.tornado', 'How much ' + kl + ' moves when one input changes at a time, holding the rest at the base case.',
        'Bar = range of ' + kl + ' from the low to the high setting; centre line = base; pink = above base, grey = below; longest bar on top.',
        tb ? tb.input + ' matters most: it swings ' + kl + ' by ' + $(tb.swing) + ' (' + tb.lowLabel + ' → ' + tb.highLabel + '). Watch it first.' : 'No inputs to vary.');
      const op = dc.optimiser;
      e('decide.optimiser', op ? 'Best split of the ' + $(op.budget) + '/yr ' + op.driver + ' budget across ' + op.groupDim + ', using each group\'s fitted response curve (revenue ∝ spend^β) and gross margin; spend kept within 50–150% of today.' : 'Budget optimiser.',
        op ? 'Rows = groups; optimal spend equalises the marginal gross-profit return of the last dollar across groups not at a bound.' : 'Needs a spend driver and a group dimension.',
        op ? 'Same budget, best split: ' + $(op.value) + '/yr more gross profit after spend (moving 10% from the lowest- to the highest-ROI group: ' + $(op.heuristic) + '/yr). Letting the budget float, the optimum spends ' + $(op.free.budget) + ' (' + U.fmtPct(op.free.budget / op.budget - 1, 0) + '): ' + $(op.free.value) + '/yr' + (op.free.spend.every((v, i) => Math.abs(v - op.rows[i].current * op.bounds[0]) < 1e-6 * v) ? ', with every group at the −50% floor, outside the range where the curves are reliable.' : '.') : 'Not available for this dataset.');
      e('decide.goalseek', 'Finds the change in one lever that brings an outcome to a target, holding everything else at the base case.',
        'Pick the outcome, the target and the lever; the answer is the smallest change in [−30%, +30%] that reaches it.',
        'Uses the same elasticities as the scenarios, so the answer is only as good as the drivers behind it.');
    }
    const acts = state.actions || [];
    if (acts.length) {
      const a0 = acts[0], old = acts.filter((a) => a.urgency < 0.4);
      e('act.scores', 'Every recommended action scored as impact × confidence × urgency × controllability, so a large but stale or uncontrollable finding does not outrank a smaller one you can act on now.',
        'Rows = actions in rank order; urgency is 1 while the evidence is still active and halves every 30 days after it ends; controllability comes from the editable table by action kind.',
        'Top: ' + a0.title + ' (score ' + $(a0.score) + ' = ' + a0.scoreFormula + ').' + (old.length ? ' ' + old.length + ' action' + (old.length > 1 ? 's' : '') + ' about events that ended months ago drop down the list.' : ''));
    }
    const L = state.loop;
    if (L && L.ok) e('act.measure', 'Did ' + L.label + ' really change after ' + L.date + '? Two methods: synthetic control (a weighted mix of ' + L.sc.placebos + ' untouched ' + L.unitDims.join(' × ') + ' cells that tracked it before) and difference-in-differences on the daily ratio to everything else.',
      'Dark line = ' + L.label + ' indexed to its pre-period mean; pink = its synthetic twin; grey lines = the same gap for each placebo cell. A real effect opens a gap wider than the placebos\'.',
      L.sentence + (L.success === true ? ' The finding holds, so the recommending agent gains trust when the decision is logged and measured.' : L.success === false ? ' The claimed direction is not confirmed.' : ''));
    else e('act.measure', 'Measures whether a segment changed after a date with synthetic control and difference-in-differences.', 'Pick a segment and a date to measure.',
      L ? L.reason : 'No facts table for this dataset.');
    const q = state.quality;
    e('data.quality', 'Data quality checks Sentinel ran before any model saw the data.', 'Bars = share of rows affected per check; label = what was fixed.',
      'Quality score ' + q.score + '/100: ' + q.duplicates + ' duplicate rows removed, ' + U.sum(Object.values(q.imputed).map((x) => x.count)) + ' blanks imputed, ' + (q.badTime + q.badTarget) + ' invalid rows dropped.');
    return { headline, brief, explain: X, synthetic: !!state.dataset.synthetic };
  }

  /* ======================================================================
     Conductor — run(): orchestrates the mesh and returns the state (SPEC §7)
     ====================================================================== */
  const now = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());
  const hooks = { stream: null }; // set once the streaming module is defined
  const MSG_CAP = 12; // per Hawk pass, dialogue messages for at most this many incidents (the rest are summarised)
  function evaluateTruth(ctx, quality, incidents, breaks) {
    const truth = ctx.dataset && ctx.dataset.truth;
    if (!truth || !truth.length) return null;
    const dates = ctx.daily.dates, ver = incidents.filter((i) => i.verdict.status === 'verified');
    const ovl = (i, t) => i.startDate <= t.end && t.start <= i.endDate && !conflict(i.keys, t.keys);
    const items = truth.map((t) => {
      let by = null;
      if (t.type === 'duplicate') { if (quality.duplicateDates[t.start]) by = 'Sentinel removed ' + quality.duplicateDates[t.start] + ' duplicate rows'; }
      else {
        if (t.type === 'break') {
          const b = breaks.find((x) => x.verdict.status === 'verified' && !conflict(x.keys, t.keys) && (Object.keys(t.keys).some((d) => x.keys[d] === t.keys[d]) || related(ctx, x.keys, t.keys)) && Math.abs(U.parseDate(x.date) - U.parseDate(t.start)) <= 7 * DAY);
          if (b) by = 'Tectonic break ' + b.dim + '=' + b.value + ' at ' + b.date;
        }
        const i = ver.find((x) => ovl(x, t));
        if (!by && i) by = 'incident #' + i.n + ' ' + i.label;
      }
      return { id: t.id, type: t.type, label: t.label, start: t.start, end: t.end, detected: !!by, by };
    });
    const tp = ver.filter((i) => truth.some((t) => t.type !== 'duplicate' && ovl(i, t))).length;
    return { items, detected: items.filter((x) => x.detected).length, total: items.length, recall: items.filter((x) => x.detected).length / items.length, precision: ver.length ? tp / ver.length : 0, verified: ver.length, truePositives: tp };
  }
  function run(dataset, opts = {}) {
    const t0 = now(), timings = {};
    const cfg = U.clone(dataset.config);
    cfg.assumptions = Object.assign({}, cfg.assumptions || {}, opts.assumptions || {});
    const bus = new Bus(), audit = makeAudit(opts), AG = bus.agents;
    const ctx = { dataset, rows: dataset.rows, config: cfg, audit, bus, piiCols: [], opts };
    const step = (id, fn) => { const t = now(); AG[id].status = 'running'; const r = fn(); AG[id].status = 'done'; timings[id] = (timings[id] || 0) + now() - t; return r; };
    const say = (from, to, topic, text, data, dialogue) => bus.post({ from, to, topic, text, data, dialogue });
    const progress = opts.onProgress || (() => {});
    const nCols = Object.keys(dataset.rows[0] || {}).filter((c) => c[0] !== '_').length;
    say('conductor', '*', 'data.loaded', 'Conductor: loaded "' + dataset.name + '" — ' + dataset.rows.length.toLocaleString('en-US') + ' rows × ' + nCols + ' columns' + (dataset.synthetic ? ' (synthetic demo data)' : '') + '; target = ' + cfg.target + '. Scheduling 11 specialist agents.');
    audit.add('Conductor', 'data.loaded', dataset.name + ': ' + dataset.rows.length + ' rows, ' + nCols + ' columns');
    // 1. data layer
    progress('Guardian: masking PII');
    const inputHash = step('guardian', () => health.inputHash(dataset.rows));
    const pii = step('guardian', () => guardianRun(ctx, bus));
    const rawMasked = ctx.rows;
    const quality = step('sentinel', () => sentinelRun(ctx, bus));
    // data contract: template contract, an imported one (config.contract), or one inferred from this upload
    const contract = cfg.contract || health.CONTRACTS[dataset.template] || health.inferContract(rawMasked, cfg);
    const hc = step('sentinel', () => health.check(rawMasked, cfg, contract, quality, { asOf: opts.asOf }));
    const prof = step('profiler', () => profilerRun(ctx, bus));
    ctx.daily = prof.daily;
    const recon = step('sentinel', () => health.reconcile(quality, ctx.daily, cfg));
    say('sentinel', 'conductor', 'data.reconciled', 'Sentinel: ' + recon.text + '; contract status ' + hc.status + (hc.inferred ? ' (inferred contract)' : '') + '.');
    audit.add('Sentinel', 'reconcile', recon.text);
    const daily = ctx.daily, n = daily.n;
    if (n < 35) throw new Error('Need at least 35 days of data; found ' + n + '.');
    const findings = [], verdicts = [];
    const judge = (f, v, agent) => {
      f.id = f.id || 'F' + (findings.length + 1); findings.push(f);
      const vd = Object.assign({ findingId: f.id, type: f.type, agent, title: f.title }, v);
      verdicts.push(vd);
      if (agent && (v.status === 'verified' || v.status === 'rejected')) bus.vote(agent, v.status === 'verified');
      return vd;
    };
    // 2. Oracle baseline, Tectonic, Oracle with interventions (dialogue 3)
    progress('Oracle: forecasting');
    const fc0 = step('oracle', () => oracleRun(ctx, bus, []));
    say('oracle', '*', 'forecast.baseline', 'Oracle: baseline ensemble fold-B WAPE ' + pct2(fc0.ensemble.wapeB) + ' vs seasonal naive ' + pct2(fc0.ensemble.naiveWapeB) + '; regression ' + pct2(fc0.models[3].wapeB) + ', Holt-Winters ' + pct2(fc0.models[2].wapeB) + '.');
    const tec = step('tectonic', () => tectonicRun(ctx));
    const bItems = tec.candidates.filter((b) => b.flagged || Math.abs(b.t) > 8);
    bItems.forEach((b) => {
      b.findingId = 'F-brk-' + b.dim + '=' + b.value;
      b.verdict = judge({ id: b.findingId, type: 'break', agent: 'tectonic', title: 'Share break ' + b.dim + '=' + b.value + ' at ' + b.date }, critic.brk(b), 'tectonic');
    });
    const vb = bItems.filter((b) => b.verdict.status === 'verified');
    vb.forEach((b) => { const p = vb.find((a) => a !== b && related(ctx, b.keys, a.keys) && ctx.nest[b.dim] && ctx.nest[b.dim][a.dim]); if (p) b.nestedIn = p.dim + '=' + p.value; });
    say('tectonic', 'critic', 'breaks.found', 'Tectonic: scanned ' + tec.candidates.length + ' segment shares; ' + bItems.length + ' with |t| > 8, ' + vb.length + ' pass size + persistence' + (vb.length ? ' (' + vb.map((b) => b.dim + '=' + b.value + ' ' + U.fmtPct(b.rel)).join(', ') + ')' : '') + '.');
    const steps = [];
    vb.filter((b) => !b.nestedIn).forEach((b) => { if (!steps.some((s) => Math.abs(s.tau - b.tau) <= 7)) steps.push({ tau: b.tau, date: b.date, source: b.dim + '=' + b.value }); });
    let fc = fc0;
    if (steps.length) {
      steps.forEach((s) => { const b = vb.find((x) => x.dim + '=' + x.value === s.source);
        say('tectonic', 'oracle', 'break.intervention', 'Tectonic → Oracle: structural break in ' + s.source + ' at ' + s.date + ' (' + U.fmtPct(b.rel) + ' share, t = ' + b.t.toFixed(1) + '). Add an intervention variable.', { tau: s.tau }, 3); });
      fc = step('oracle', () => oracleRun(ctx, bus, steps));
      say('oracle', 'tectonic', 'break.ack', 'Oracle → Tectonic: added ' + steps.length + ' step dummy(ies) at ' + steps.map((s) => s.date).join(', ') + '. Regression fold-B WAPE ' + pct2(fc0.models[3].wapeB) + ' → ' + pct2(fc.models[3].wapeB) + '; ensemble ' + pct2(fc0.ensemble.wapeB) + ' → ' + pct2(fc.ensemble.wapeB) + '.', null, 3);
      fc.intervention = { before: { reg: fc0.models[3].wapeB, ens: fc0.ensemble.wapeB }, after: { reg: fc.models[3].wapeB, ens: fc.ensemble.wapeB } };
    } else {
      const mx = tec.candidates[0];
      say('tectonic', 'oracle', 'break.none', 'Tectonic → Oracle: no persistent structural break' + (mx ? ' (strongest candidate ' + mx.dim + '=' + mx.value + ', |t| = ' + Math.abs(mx.t).toFixed(1) + ', share ' + U.fmtPct(mx.rel) + ' — ' + (critic.brk(mx).reason.replace(/^Rejected: /, '')) + ')' : '') + '; no intervention variable needed.', null, 3);
      say('oracle', 'tectonic', 'break.ack', 'Oracle → Tectonic: keeping the model without step dummies; regression fold-B WAPE ' + pct2(fc.models[3].wapeB) + '.', null, 3);
    }
    // 3. Critic leakage screen → Lens (dialogue 6), Lens model
    progress('Lens: fitting driver model');
    const yT = ctx.rows.map((r) => r[cfg.target]);
    const numCols = Object.keys(ctx.rows[0]).filter((c) => c[0] !== '_' && c !== cfg.target && !ctx.piiCols.includes(c) && ctx.rows.every((r) => typeof r[c] === 'number'));
    const screen = numCols.map((c) => ({ column: c, r: U.corr(ctx.rows.map((r) => r[c]), yT) })).sort((a, b) => Math.abs(b.r) - Math.abs(a.r));
    const leaks = screen.filter((s) => Math.abs(s.r) > 0.95);
    const leakDrivers = leaks.filter((s) => cfg.drivers.includes(s.column)).map((s) => s.column);
    const clean = cfg.drivers.filter((d) => !leakDrivers.includes(d));
    const drvMax = screen.filter((s) => clean.includes(s.column))[0];
    say('critic', 'lens', 'leakage.check', 'Critic → Lens: leakage screen vs ' + cfg.target + ': ' + (leaks.length ? leaks.map((s) => s.column + ' |r| = ' + Math.abs(s.r).toFixed(3)).join(', ') + ' exceed 0.95 — must not be used as drivers' : 'no column exceeds |r| = 0.95') + (leakDrivers.length ? '. Drop ' + leakDrivers.join(', ') + ' and refit.' : '; the ' + clean.length + ' configured drivers are clear' + (drvMax ? ' (max |r| = ' + Math.abs(drvMax.r).toFixed(3) + ', ' + drvMax.column + ')' : '') + '.'), { leaks }, 6);
    let model = null;
    if (leakDrivers.length) {
      const m0 = step('lens', () => lensFit(ctx, cfg.drivers));
      model = step('lens', () => lensFit(ctx, clean));
      say('lens', 'critic', 'leakage.refit', 'Lens → Critic: dropped ' + leakDrivers.join(', ') + ' and refitted; R² ' + (m0 ? m0.r2.toFixed(3) : 'n/a') + ' → ' + (model ? model.r2.toFixed(3) : 'n/a') + ' (the leaky fit was too good to be true).', null, 6);
    } else {
      model = step('lens', () => lensFit(ctx, clean));
      say('lens', 'critic', 'leakage.ack', 'Lens → Critic: confirmed — ' + (leaks.length ? leaks.map((s) => s.column).join(', ') + ' excluded; ' : '') + 'model fitted on ' + clean.length + ' drivers, n = ' + (model ? model.n.toLocaleString('en-US') : 0) + ', R² ' + (model ? model.r2.toFixed(3) : 'n/a') + '.', null, 6);
    }
    const attribution = step('lens', () => lensAttribution(ctx));
    const roi = step('lens', () => lensROI(ctx, model));
    if (model) model.drivers.forEach((d) => {
      d.n = model.n; d.findingId = 'F-drv-' + d.name;
      d.verdict = judge({ id: d.findingId, type: 'driver', agent: 'lens', title: 'Driver ' + d.name + ' (β ' + d.beta.toFixed(3) + ')' }, critic.driver(d, leakDrivers.includes(d.name)), 'lens');
    });
    if (model) say('lens', 'critic', 'drivers.fitted', 'Lens: FE regression on log ' + cfg.target + ', n = ' + model.n.toLocaleString('en-US') + ', R² ' + model.r2.toFixed(3) + '; ' + model.drivers.map((d) => d.name + ' ' + (d.log ? 'elasticity ' : 'β ') + d.beta.toFixed(3) + ' (p ' + fmtP(d.p) + ')').join(', ') + '.');
    // 4. Hawk passes with Lens explanations and Critic self-correction (dialogues 1, 2, 5)
    progress('Hawk: scanning for incidents');
    const prep = step('hawk', () => hawkPrepare(ctx));
    let thr = 4.0;
    const passes = [];
    let incidents = [];
    for (let pass = 1; pass <= 2; pass++) {
      incidents = step('hawk', () => hawkIncidents(ctx, prep, hawkFlags(prep, thr)));
      const nSeries = prep.list.filter((s) => !s.skip).length;
      say('hawk', '*', 'anomaly.scan', 'Hawk (pass ' + pass + ', z ≥ ' + thr.toFixed(2) + '): scanned ' + nSeries + ' series; ' + incidents.reduce((s, i) => s + i.flags.length, 0) + ' flags merged into ' + incidents.length + ' incidents.');
      const material = incidents.filter((i) => critic.materiality(i));
      say('critic', 'hawk', 'anomaly.screen', 'Critic: ' + (incidents.length - material.length) + ' of ' + incidents.length + ' incidents fall below the materiality bar (15% deviation and 0.02% of the metric total); ' + material.length + ' go to Lens for explanation.');
      let posted = 0;
      for (const inc of material) {
        inc.explanation = step('lens', () => lensExplain(ctx, inc, model));
        const ex = inc.explanation;
        if (posted < MSG_CAP) {
          const mt = inc.at[inc.metric] || inc;
          say('hawk', 'lens', 'anomaly.explain', 'Hawk → Lens: explain incident #' + inc.n + ', ' + inc.label + ', ' + inc.startDate + (inc.endDate !== inc.startDate ? '…' + inc.endDate.slice(5) : '') + ', ' + inc.metric + ' ' + U.fmtPct(mt.rel, 0) + ' vs expected (z = ' + inc.z.toFixed(1) + ').', { incident: inc.id }, 1);
          say('lens', 'hawk', 'anomaly.explanation', 'Lens → Hawk: #' + inc.n + ' is ' + (ex.children ? spreadText(ex.children) : 'at the finest available scope') + '; ' + (ex.drivers.length ? 'driver shifts: ' + ex.drivers.map((d) => d.name + ' ' + U.fmtPct(d.dev, 0)).join(', ') : 'no driver moved > 20% vs the prior 28 days') + (ex.marketWide && ex.marketWide.all ? '; every ' + ex.marketWide.dim + ' moved the same way' : '') + '.', { incident: inc.id }, 1);
          say('lens', 'critic', 'anomaly.label', 'Lens → Critic: #' + inc.n + ' ' + (ex.explained ? 'EXPLAINED — drivers predict ' + U.fmtPct(ex.predicted) + ' of the observed ' + U.fmtPct(ex.observed) : 'UNEXPLAINED — drivers predict ' + U.fmtPct(ex.predicted) + ' vs observed ' + U.fmtPct(ex.observed)) + '; type ' + ex.kind + (ex.harmful ? ', harmful' : '') + '.', { incident: inc.id }, 2);
          posted++;
        }
      }
      if (material.length > posted) say('lens', 'critic', 'anomaly.label', 'Lens → Critic: labelled ' + (material.length - posted) + ' further incidents (' + material.slice(posted).filter((i) => i.explanation.explained).length + ' explained, ' + material.slice(posted).filter((i) => !i.explanation.explained).length + ' unexplained).', null, 2);
      incidents.forEach((i) => { i.verdict = critic.anomaly(i); i.material = !!critic.materiality(i); });
      const rej = incidents.filter((i) => i.verdict.status === 'rejected').length, rate = incidents.length ? rej / incidents.length : 0;
      const verified = incidents.length - rej;
      const rec = { pass, threshold: thr, incidents: incidents.length, material: material.length, verified, rejected: rej, rejectionRate: rate };
      passes.push(rec);
      if (pass === 1) {
        const nt = U.clamp(rate > 0.5 ? thr + 0.25 : rate < 0.2 ? thr - 0.1 : thr, 3, 6);
        rec.nextThreshold = nt;
        say('critic', 'hawk', 'threshold.feedback', 'Critic → Hawk: rejected ' + rej + ' of ' + incidents.length + ' incidents (' + Math.round(rate * 100) + '%) — ' + (rate > 0.5 ? 'above 50%, raise' : rate < 0.2 ? 'below 20%, lower' : 'within 20–50%, keep') + ' the z-threshold ' + thr.toFixed(2) + ' → ' + nt.toFixed(2) + ' and re-scan.', { rate }, 5);
        say('hawk', 'critic', 'threshold.adapt', 'Hawk → Critic: threshold ' + thr.toFixed(2) + ' → ' + nt.toFixed(2) + '; re-scanning once (self-correction pass 2).', null, 5);
        thr = nt;
      } else {
        say('hawk', 'critic', 'threshold.result', 'Hawk: pass 2 at z ≥ ' + thr.toFixed(2) + ' → ' + incidents.length + ' incidents (pass 1: ' + passes[0].incidents + '), ' + verified + ' verified; rejection rate ' + Math.round(passes[0].rejectionRate * 100) + '% → ' + Math.round(rate * 100) + '%.', null, 5);
      }
    }
    // trust: Critic votes on material incidents only (immaterial noise is screened, not judged)
    incidents.forEach((i) => {
      i.findingId = 'F-inc-' + i.id;
      const f = { id: i.findingId, type: 'anomaly', agent: 'hawk', title: 'Incident #' + i.n + ' ' + i.label + ' ' + i.startDate };
      judge(f, i.verdict, i.material ? 'hawk' : null);
      const s = prep.cache[i.metric + '|' + keyStr(i.keys)], a = Math.max(28, i.start - 21), b = Math.min(n - 1, i.end + 7);
      i.spark = { start: a, dates: daily.dates.slice(a, b + 1), actual: s.y.slice(a, b + 1), expected: s.e.slice(a, b + 1), metric: i.metric };
    });
    const verInc = incidents.filter((i) => i.verdict.status === 'verified');
    say('critic', '*', 'anomaly.verdicts', 'Critic: ' + verInc.length + ' incidents verified' + (verInc.length ? ' (' + verInc.slice(0, 5).map((i) => '#' + i.n + ' ' + i.label).join('; ') + (verInc.length > 5 ? '; …' : '') + ')' : '') + ', ' + (incidents.length - verInc.length) + ' rejected.');
    // 5. isolation forest + evaluation
    progress('Hawk: isolation forest');
    const iff = step('hawk', () => hawkIForest(ctx));
    let evaluation = null;
    const hasTruthCol = ctx.rows.length && '_truth' in ctx.rows[0];
    // row labels exclude segment-level truths (breaks, duplicate feeds) that no single row can show
    const segTypes = new Set((dataset.truth || []).filter((t) => t.type === 'break' || t.type === 'duplicate').map((t) => t.id));
    const lab = hasTruthCol ? ctx.rows.map((r) => (r._truth && !segTypes.has(r._truth) ? 1 : 0)) : null;
    if (hasTruthCol) {
      if (U.sum(lab) > 0) {
        const val = ctx.rows.map((r) => Math.abs(r[cfg.target] || 0));
        const rb = ruleBaseline(ctx.rows, cfg);
        const fraud = (dataset.truth || []).some((t) => t.type === 'fraud') || dataset.template === 'bank';
        evaluation = { labelled: true, kind: fraud ? 'fraud' : 'operational', positives: U.sum(lab), model: prf(iff.flagged, lab, val), rules: prf(rb.flag, lab, val), rule: rb.rule };
      }
    }
    const why = iforestReasons(ctx);
    const top = iff.order.slice(0, 25).map((i) => {
      const r = {}; for (const k in ctx.rows[i]) if (k[0] !== '_') r[k] = ctx.rows[i][k];
      return { score: iff.scores[i], row: r, label: lab ? lab[i] === 1 : null, reasons: why(ctx.rows[i]) };
    });
    say('hawk', 'critic', 'iforest.done', 'Hawk: isolation forest (' + iff.trees + ' trees, ψ = ' + iff.sample + ', ' + iff.features.length + ' features) flagged ' + iff.nFlagged + ' rows (score ≥ ' + iff.threshold.toFixed(3) + ')' + (evaluation ? '; vs labels precision ' + (evaluation.model.precision * 100).toFixed(1) + '%, recall ' + (evaluation.model.recall * 100).toFixed(1) + '% (rules ' + (evaluation.rules.precision * 100).toFixed(1) + '% / ' + (evaluation.rules.recall * 100).toFixed(1) + '%)' : '') + '.');
    if (evaluation) judge({ id: 'F-iforest', type: 'anomaly-model', agent: 'hawk', title: 'Isolation forest vs rules' }, evaluation.model.precision > evaluation.rules.precision
      ? { status: 'verified', reason: 'Precision ' + (evaluation.model.precision * 100).toFixed(1) + '% beats the rule baseline ' + (evaluation.rules.precision * 100).toFixed(1) + '% at recall ' + (evaluation.model.recall * 100).toFixed(1) + '%.' }
      : { status: 'rejected', reason: 'Precision ' + (evaluation.model.precision * 100).toFixed(1) + '% does not beat the rule baseline ' + (evaluation.rules.precision * 100).toFixed(1) + '%.' }, 'hawk');
    // 6. Cartographer
    progress('Cartographer: segmenting');
    const seg = step('cartographer', () => cartographerRun(ctx));
    if (seg) {
      seg.findingId = 'F-seg';
      seg.verdict = judge({ id: 'F-seg', type: 'segment', agent: 'cartographer', title: seg.k + ' segments of ' + seg.entity.join(' × ') }, critic.segment(seg), 'cartographer');
      say('cartographer', 'critic', 'segments.found', 'Cartographer: ' + seg.nEntities + ' ' + seg.entity.join(' × ') + ' entities → k = ' + seg.k + ' (silhouette ' + seg.silhouette.toFixed(3) + '): ' + seg.clusters.map((c) => '"' + c.name + '" ' + c.size).join(', ') + '.');
    }
    // 7. Critic challenges Oracle (dialogue 4) and checks ROI
    say('critic', 'oracle', 'forecast.challenge', 'Critic → Oracle: challenge — does the ensemble beat seasonal naive on the honest fold (last ' + fc.h + ' days, never seen in training)?', null, 4);
    say('oracle', 'critic', 'forecast.answer', 'Oracle → Critic: fold B ensemble WAPE ' + pct2(fc.ensemble.wapeB) + ' vs seasonal naive ' + pct2(fc.ensemble.naiveWapeB) + ' (' + (fc.ensemble.beatsNaive ? (fc.ensemble.improvement * 100).toFixed(1) + '% better' : 'worse — falling back to ' + fc.ensemble.fallback) + '); conformal 90% band covered ' + fc.coverage.covered + '/' + fc.coverage.n + ' days.', null, 4);
    fc.findingId = 'F-fc';
    fc.verdict = judge({ id: 'F-fc', type: 'forecast', agent: 'oracle', title: 'Forecast ensemble vs naive' }, critic.forecast(fc), 'oracle');
    if (roi) roi.groups.forEach((g) => { g.findingId = 'F-roi-' + g.group; g.verdict = judge({ id: g.findingId, type: 'roi', agent: 'lens', title: 'ROI ' + roi.groupDim + '=' + g.group }, critic.roi(g), 'lens'); });
    if (roi) say('lens', 'strategist', 'roi.ready', 'Lens: ' + roi.driver + ' ROI by ' + roi.groupDim + ' — ' + roi.groups.map((g) => g.group + ' ' + U.fmtPct(g.roi, 0)).join(', ') + (roi.trim ? '; all below break-even, so trimming 10% of ' + roi.trim.group + ' nets ' + U.fmtMoney(roi.trim.net) + '/yr' : roi.recommendation ? '; moving 10% from ' + roi.recommendation.from + ' to ' + roi.recommendation.to + ' gains ' + U.fmtMoney(roi.recommendation.gain) + '/yr' : '') + '.');
    const gt = evaluateTruth(ctx, quality, incidents, bItems);
    // 8. assemble state; Strategist and Narrator work from it
    const costCol = ctx.rows[0] && typeof ctx.rows[0].cost === 'number' ? 'cost' : null;
    let avgDailyCOGS = null;
    if (costCol) { let s = 0; for (let i = 0; i < ctx.rows.length; i++) if (ctx.rowDay[i] >= n - 28) s += ctx.rows[i].cost; avgDailyCOGS = s / 28; }
    const state = {
      version: VERSION,
      dataset: { name: dataset.name, nRows: dataset.rows.length, nCols, synthetic: !!dataset.synthetic, template: dataset.template || null },
      config: cfg, schema: prof.schema, pii, quality, inputHash, assumptionDefaults: U.clone(dataset.config.assumptions || {}), health: hc, reconciliation: recon,
      daily: { dates: daily.dates, n, overall: daily.overall, drivers: daily.drivers, driverAgg: daily.driverAgg },
      forecast: fc,
      anomalies: { flags: incidents.reduce((s, i) => s + i.flags.length, 0), incidents, threshold: thr, passes, iforest: { features: iff.features, nFlagged: iff.nFlagged, threshold: iff.threshold, trees: iff.trees, sample: iff.sample, height: iff.height, top, evaluation }, evaluation: gt },
      breaks: { items: bItems.map((b) => { const o = Object.assign({}, b); o.shareSmoothed = b.share; delete o.share; return o; }), steps, annualTotal: tec.annualTotal },
      drivers: { model, attribution, roi, leakage: { screen: screen.slice(0, 12), leaks, dropped: leakDrivers }, annualTarget: U.sum(daily.overall[cfg.target].slice(-28)) * 365 / 28, avgDailyCOGS, horizonTotal: fc.future.total },
      segments: seg ? Object.assign({}, seg, { Z: opts.keepZ ? seg.Z : undefined }) : null,
      findings, verdicts, analysesRun: 5,
      breakdown: Object.fromEntries(cfg.metrics.map((m) => [m, Object.fromEntries(cfg.dims.map((d) => [d, Object.entries(daily.dims[d]).map(([v, o]) => {
        const c = U.sum(o[m].slice(-28)), p = U.sum(o[m].slice(-56, -28)); return { value: v, current: c, prior: p, pct: p ? c / p - 1 : 0 };
      }).sort((a, b) => b.current - a.current)]))])),
    };
    if (seg) Object.defineProperty(state.segments, 'Z', { value: seg.Z, enumerable: false });
    // 9. streaming self-improvement (Learning view)
    progress('Conductor: streaming replay');
    state.learning = hooks.stream ? step('conductor', () => hooks.stream(state, bus)) : null;
    // 10. KPI driver tree (SPEC §12.2) on a compact facts table kept off the enumerable state
    const facts = hooks.tree ? step('lens', () => hooks.tree.facts(ctx.rows, cfg)) : null;
    if (facts) { Object.defineProperty(state, 'facts', { value: facts, enumerable: false }); state.tree = step('lens', () => hooks.tree.run(state, facts)); }
    // 11. decision support (SPEC §12.1): scenarios, Monte Carlo, tornado and budget optimiser for the #decide view
    progress('Strategist: scenarios and Monte Carlo');
    state.decide = hooks.decide ? step('strategist', () => hooks.decide(state, { seed: (cfg.seed || 0) + 20261207 })) : null;
    // 12. closed loop: measure the strongest verified finding with DiD and synthetic control
    state.loop = facts && hooks.measure ? step('critic', () => hooks.measure(state)) : null;
    state.agents = bus.snapshot();
    const s = step('strategist', () => strategist(state));
    state.actions = s.actions; state.impact = s.impact;
    say('strategist', 'narrator', 'actions.ranked', 'Strategist: ' + s.actions.length + ' actions ranked by score (impact × confidence × urgency × controllability); top: ' + s.actions[0].title + ' (' + s.actions[0].impactLabel + '). Total ' + U.fmtMoney(s.impact.total) + '.');
    state.messages = bus.log;
    state.agents = bus.snapshot();
    step('conductor', () => health.refresh(state));
    audit.add('Conductor', 'run.id', state.runId);
    state.narrative = step('narrator', () => narrator(state));
    say('narrator', '*', 'brief.ready', 'Narrator: headline — ' + state.narrative.headline);
    audit.add('Critic', 'verdicts', verdicts.filter((v) => v.status === 'verified').length + ' verified, ' + verdicts.filter((v) => v.status === 'rejected').length + ' rejected, ' + verdicts.filter((v) => v.status === 'review' || v.status === 'note').length + ' review/note');
    audit.add('Strategist', 'actions', s.actions.length + ' actions; total ' + U.fmtMoney(s.impact.total));
    audit.add('Narrator', 'brief', state.narrative.headline);
    audit.add('Conductor', 'run.complete', bus.log.length + ' messages; ' + findings.length + ' findings');
    state.messages = bus.log;
    state.agents = bus.snapshot().map((a) => Object.assign(a, { status: a.sent || a.received ? 'done' : 'idle' }));
    state.audit = audit.slice();
    timings.total = now() - t0;
    state.timings = timings;
    return state;
  }
  // Re-run Strategist and Narrator with new assumptions (assumptions editor).
  function reprice(state, assumptions) {
    const st = Object.assign({}, state, { config: Object.assign({}, state.config, { assumptions: Object.assign({}, state.config.assumptions, assumptions) }) });
    if (state.facts) Object.defineProperty(st, 'facts', { value: state.facts, enumerable: false }); // non-enumerable, so Object.assign drops it
    const s = strategist(st);
    st.actions = s.actions; st.impact = s.impact;
    health.refresh(st);
    st.narrative = narrator(st);
    return st;
  }
  function whatif(state, changes) {
    return whatifCalc(state.drivers && state.drivers.model, changes, state.forecast ? state.forecast.future.total : 0);
  }
  // Agent registry: every agent with its role; the LLM narrator is an extension point (SPEC §11).
  const agents = Object.fromEntries(AGENT_LIST.map(([id, name, role]) => [id, { id, name, role }]));
  Object.assign(agents.guardian, { run: guardianRun }); Object.assign(agents.sentinel, { run: sentinelRun }); Object.assign(agents.profiler, { run: profilerRun });
  Object.assign(agents.oracle, { run: oracleRun }); Object.assign(agents.tectonic, { run: tectonicRun }); Object.assign(agents.hawk, { run: hawkIncidents, iforest: hawkIForest });
  Object.assign(agents.lens, { run: lensFit, explain: lensExplain, attribution: lensAttribution, roi: lensROI }); Object.assign(agents.cartographer, { run: cartographerRun });
  Object.assign(agents.critic, { rules: critic }); Object.assign(agents.strategist, { run: strategist }); Object.assign(agents.narrator, { run: narrator, llm: null });
  Object.assign(agents.conductor, { run });

  /* ======================================================================
     Streaming self-improvement (SPEC §4.6)
     Replays the last streamDays days one at a time: a static pipeline (weights and
     coefficients frozen at stream start) vs an adaptive one (fixed-share Hedge,
     Page-Hinkley drift detection, drift-triggered retraining).
     ====================================================================== */
  function stream(state, bus) {
    const cfg = state.config, d = state.daily, y = d.overall[cfg.target], n = d.n;
    const L = Math.min(cfg.streamDays || 140, n - 56);
    if (L < 14) return null;
    const S = n - L;
    const D = regDesign(d, cfg, [], n, null); // no future-known break dates: drift must be discovered
    // initial weights from an honest backtest just before the stream starts
    const h0 = Math.min(28, Math.floor(S / 5));
    const pre = modelForecasts(y, D, S - h0, h0);
    const w0 = weightsFrom(MODELS.map(([id]) => stats.wape(y.slice(S - h0, S), pre.f[id])));
    const hwS = stats.hwGrid(y.slice(0, S)), regS = fitReg(y, D, S);
    let hwA = stats.hwGrid(y.slice(0, S)), regA = fitReg(y, D, S);
    const hedge = stats.fixedShare(4, 10, 0.03, w0), ph = stats.pageHinkley(0.005, 0.2);
    let recency = false;
    const trust = bus ? bus.agents.oracle.trust : { a: 2, b: 1 };
    const apes = [], steps = [], alarms = [];
    const hwPred = (f) => f.l + f.phi * f.b + f.s[f.n % f.m];
    const halfLife = 60;
    const refit = (t) => {
      const wts = recency ? U.range(t).map((i) => Math.pow(0.5, (t - 1 - i) / halfLife)) : undefined;
      regA = fitReg(y, D, t, wts);
    };
    for (let t = S; t < n; t++) {
      const yt = y[t], dw = U.mean([1, 2, 3, 4].map((k) => y[t - 7 * k]));
      const fS = [y[t - 7], dw, hwPred(hwS), regS.predict(t)];
      const fA = [y[t - 7], dw, hwPred(hwA), regA.predict(t)];
      const wA = hedge.w;
      const ensA = U.sum(fA.map((v, i) => v * wA[i])), ensS = U.sum(fS.map((v, i) => v * w0[i]));
      const apeA = Math.abs(yt - ensA) / Math.max(1e-9, Math.abs(yt)), apeS = Math.abs(yt - ensS) / Math.max(1e-9, Math.abs(yt));
      const events = [];
      // Oracle trust: a+1 if today's error beats its rolling median, else b+1
      const med = apes.length ? U.median(apes.slice(-28)) : apeA;
      if (apes.length) { if (apeA < med) trust.a += 1; else trust.b += 1; }
      apes.push(apeA);
      // learn: Hedge on APE, Page-Hinkley on the signed relative error
      hedge.update(fA.map((v) => Math.min(1, Math.abs(yt - v) / Math.max(1e-9, Math.abs(yt)))));
      // Page-Hinkley watches the structural (regression) model: it is the component retrained on alarm,
      // while the ensemble's own error is already self-correcting through Hedge.
      const alarm = ph.update((yt - fA[3]) / Math.max(1e-9, Math.abs(fA[3])));
      stats.hwStep(hwS, yt); stats.hwStep(hwA, yt);
      const k = t - S + 1;
      if (alarm) {
        alarms.push({ t, date: d.dates[t], dir: alarm });
        recency = true; refit(t + 1);
        hwA = stats.hwGrid(y.slice(0, t + 1));
        events.push('drift ' + alarm + ' → retrain (recency-weighted regression, Holt-Winters re-grid)');
        if (bus && alarms.length <= 5) bus.post({ from: 'conductor', to: 'oracle', topic: 'drift.detected', text: 'Conductor → Oracle: Page-Hinkley drift alarm on ' + d.dates[t] + ' (' + (alarm === 'down' ? 'actuals running below' : 'actuals running above') + ' forecast; 14-day error ' + pct2(U.mean(apes.slice(-14))) + '). Retrain: regression with ' + halfLife + '-day half-life weights, Holt-Winters re-grid (α ' + hwA.alpha + ', β ' + hwA.beta + ', γ ' + hwA.gamma + ').', data: { t } });
      } else if (k % 7 === 0) { refit(t + 1); }
      steps.push({ t, date: d.dates[t], actual: yt, models: fA, adaptive: ensA, static: ensS, weights: hedge.w, apeA, apeS, trust: trustOf(trust), events });
    }
    // rolling 14-day APE
    steps.forEach((s, i) => { const a = steps.slice(Math.max(0, i - 13), i + 1); s.rollA = U.mean(a.map((x) => x.apeA)); s.rollS = U.mean(a.map((x) => x.apeS)); });
    const act = steps.map((s) => s.actual);
    const wapeOf = (arr, key) => stats.wape(arr.map((s) => s.actual), arr.map((s) => s[key]));
    const first = alarms.length ? alarms[0].t : null;
    const after = first !== null ? steps.filter((s) => s.t > first) : [];
    const summary = {
      days: L, start: d.dates[S], adaptiveWape: wapeOf(steps, 'adaptive'), staticWape: wapeOf(steps, 'static'),
      afterDriftAdaptive: after.length ? wapeOf(after, 'adaptive') : null, afterDriftStatic: after.length ? wapeOf(after, 'static') : null,
      alarms: alarms.length, firstAlarm: alarms.length ? alarms[0].date : null, alarmDates: alarms.map((a) => a.date), oracleTrust: trust.a / (trust.a + trust.b), initialWeights: w0,
      total: U.sum(act),
    };
    summary.improvement = summary.staticWape > 0 ? 1 - summary.adaptiveWape / summary.staticWape : 0;
    if (bus) bus.post({ from: 'oracle', to: 'conductor', topic: 'stream.summary', text: 'Oracle: replayed ' + L + ' days from ' + summary.start + ' — adaptive WAPE ' + pct2(summary.adaptiveWape) + ' vs static ' + pct2(summary.staticWape) + ' (' + (summary.improvement * 100).toFixed(1) + '% better); ' + alarms.length + ' drift alarm(s)' + (alarms.length ? ', first ' + summary.firstAlarm : '') + '; trust ' + (summary.oracleTrust * 100).toFixed(0) + '%.' });
    return { steps, alarms, summary, models: MODELS.map(([id, name]) => ({ id, name })) };
  }
  hooks.stream = stream;

  /* ======================================================================
     Ask AXIOM — offline rule-based parser (SPEC §8.4). Extension point: swap for an LLM call.
     ====================================================================== */
  function ask(state, q) {
    const s = String(q || '').trim(), t = s.toLowerCase(), cfg = state.config, cur = cfg.currency || 'USD', $ = (x) => U.fmtMoney(x, cur);
    const fc = state.forecast, an = state.anomalies, dr = state.drivers;
    const out = (answer, view, kind) => ({ question: s, answer, view, kind });
    let m = /what\s*if\s+([a-z_ ]+?)\s*([+-−]?\s*\d+(?:\.\d+)?)\s*%/i.exec(s);
    if (m) {
      const name = m[1].trim().replace(/\s+/g, '_').toLowerCase(), pct = parseFloat(m[2].replace(/\s|−/g, (c) => (c === '−' ? '-' : ''))) / 100;
      const d = dr && dr.model && dr.model.drivers.find((x) => x.name.toLowerCase() === name || x.name.toLowerCase().includes(name));
      if (!d) return out('No driver called "' + m[1].trim() + '". Available drivers: ' + ((dr && dr.model && dr.model.drivers.map((x) => x.name).join(', ')) || 'none') + '.', 'drivers', 'whatif');
      const w = whatif(state, { [d.name]: pct });
      return out('If ' + d.name + ' changes ' + U.fmtPct(pct, 0) + ', the model expects ' + cfg.target + ' to move ' + U.fmtPct(w.change) + ' (range ' + U.fmtPct(w.lo) + ' to ' + U.fmtPct(w.hi) + '): ' + $(w.base) + ' → ' + $(w.value) + ' over the next ' + fc.h + ' days.', 'drivers', 'whatif');
    }
    m = /([a-z_]+)\s+by\s+([a-z_]+)/i.exec(s);
    if (m) {
      const met = [cfg.target].concat(cfg.metrics).find((x) => x === m[1].toLowerCase() || (m[1].toLowerCase() === 'count' && x === '__count'));
      const dim = cfg.dims.find((x) => x === m[2].toLowerCase());
      if (met && dim && state.breakdown && state.breakdown[met] && state.breakdown[met][dim]) {
        const rows = state.breakdown[met][dim].slice(0, 5);
        return out(met + ' by ' + dim + ', last 28 days: ' + rows.map((r) => r.value + ' ' + (met === '__count' || met === 'units' ? U.fmtNum(r.current) : $(r.current)) + ' (' + U.fmtPct(r.pct) + ')').join('; ') + '.', 'drivers', 'breakdown');
      }
    }
    if (/forecast|predict|next/.test(t))
      return out('Next ' + fc.h + ' days: ' + $(fc.future.total) + ' ' + cfg.target + ' (90% range ' + $(fc.future.totalLo) + '–' + $(fc.future.totalHi) + '). Backtest error ' + pct2(fc.ensemble.wapeB) + ' vs ' + pct2(fc.ensemble.naiveWapeB) + ' naive.', 'forecast', 'forecast');
    if (/now what|what should|priorit|recommend|top action|to do\b/.test(t) && state.actions && state.actions.length) {
      const top = state.actions.slice(0, 3);
      return out('Top actions by score: ' + top.map((a) => a.priority + '. ' + a.title + ' — ' + a.owner + ', by ' + a.card.deadline + ', expected ' + a.card.expectedLabel).join('; ') + '.', 'act', 'nowwhat');
    }
    if (/did .*(work|really)|really (drop|fall|fell|change|grow)|measure|effect of|closed loop|synthetic control|placebo/.test(t)) {
      const L = state.loop;
      return out(L && L.ok ? L.sentence : 'Nothing measurable yet: ' + (L ? L.reason : 'no facts table.') + ' Pick a segment and a date in the Act view.', 'act', 'measure');
    }
    if (/lineage|where does|come from|reconcil|run id|contract|data health|trust the/.test(t) && state.reconciliation) {
      const R = state.reconciliation, H = state.health;
      return out((R.ok ? 'Reconciled: ' + R.checks.length + ' checks tie out (rows, ' + cfg.target + ' sums, daily and dimension totals).' : R.text + '.') + ' Data contract: ' + ({ ok: 'all checks pass', warn: 'some checks need a look', bad: 'checks failing' })[H.status] + '. Run ID ' + state.runId.slice(0, 12) + '…; click any KPI tile or "Trace" button for its lineage.', 'data', 'trust');
    }
    if (/anomal|incident|unusual|wrong/.test(t)) {
      const v = an.incidents.filter((i) => i.verdict.status === 'verified').sort((a, b) => Math.abs((b.at[cfg.target] || b).impact) - Math.abs((a.at[cfg.target] || a).impact)).slice(0, 3);
      return out(v.length ? v.length + ' of ' + an.incidents.filter((i) => i.verdict.status === 'verified').length + ' verified incidents by impact: ' + v.map((i) => '#' + i.n + ' ' + i.label + ' ' + i.startDate + ' (' + (i.explanation ? i.explanation.kind : '') + ', ' + i.metric + ' ' + U.fmtPct(i.rel, 0) + ')').join('; ') + '.' : 'No incidents passed the Critic.', 'anomalies', 'anomalies');
    }
    const dc = state.decide;
    if (dc && /optimi[sz]|allocat|budget split|best split/.test(t)) {
      const o = dc.optimiser;
      return out(o ? 'Best split of the ' + $(o.budget) + '/yr ' + o.driver + ' budget: ' + o.rows.map((g) => g.group + ' ' + U.fmtPct(g.change, 0)).join(', ') + ' — ' + $(o.value) + '/yr more gross profit after spend. Letting the budget float, the optimum spends ' + $(o.free.budget) + ' for ' + $(o.free.value) + '/yr.' : 'The optimiser needs a spend driver and a group dimension.', 'decide', 'optimiser');
    }
    if (dc && /scenario|downside|upside|chance|probab|monte carlo|hit.*target|target/.test(t)) {
      const b = dc.scenarios[0], dn = dc.scenarios[1], kl = dc.context.kpi === 'contribution' ? 'contribution' : cfg.target;
      return out('Next ' + dc.context.h + ' days, base case: ' + kl + ' ' + $(b.det.kpi) + ' (simulated 90% range ' + $(b.mc.kpi.p5) + '–' + $(b.mc.kpi.p95) + '); ' + (b.mc.pHit * 100).toFixed(0) + '% chance ' + cfg.target + ' beats the last ' + dc.context.h + " days' " + $(dc.context.actualLast) + '. Downside case: ' + $(dn.det.kpi) + '. Biggest swing factor: ' + (dc.tornado.bars[0] ? dc.tornado.bars[0].input : 'none') + '.', 'decide', 'scenario');
    }
    if (/segment|cluster/.test(t) && state.segments)
      return out(state.segments.k + ' segments of ' + state.segments.entity.join(' × ') + ' (silhouette ' + state.segments.silhouette.toFixed(2) + '): ' + state.segments.clusters.map((c) => '"' + c.name + '" ' + c.size + ' (' + Math.round(c.share * 100) + '% of ' + cfg.target + ')').join(', ') + '.', 'segments', 'segments');
    if (/roi|marketing/.test(t))
      return out(dr && dr.roi ? 'Marginal ROI of ' + dr.roi.driver + ': ' + dr.roi.groups.map((g) => g.group + ' ' + U.fmtPct(g.roi, 0)).join(', ') + (dr.roi.trim ? '. Every group is below break-even: trimming 10% of ' + dr.roi.trim.group + "'s budget nets " + $(dr.roi.trim.net) + '/yr after lost gross profit.' : dr.roi.recommendation ? '. Moving 10% of ' + dr.roi.recommendation.from + "'s budget to " + dr.roi.recommendation.to + ' adds ' + $(dr.roi.recommendation.gain) + '/yr.' : '.') : 'No spend-like driver in this dataset, so ROI is not available.', 'drivers', 'roi');
    const tq = state.tree && state.tree.analyses;
    if (tq && /why|caus|fall|fell|drop|rise|rose|grow|grew|declin/.test(t)) {
      const a = /year|yoy|last year/.test(t) && tq.yoy ? tq.yoy : /break|competit/.test(t) && tq.break ? tq.break : tq.prior;
      return out(a.sentences.join(' '), 'tree', 'why');
    }
    if (/why|drive|cause|change/.test(t) && dr && dr.attribution) {
      const a = dr.attribution, mv = a.movers.slice(0, 3);
      return out(cfg.target + ' moved ' + U.fmtPct(a.pct) + ' (' + $(a.delta) + ') in the last 28 days vs the prior 28. Biggest movers: ' + mv.map((x) => x.dim + '=' + x.value + ' ' + $(x.delta)).join(', ') + '.' + (a.mix ? ' Split: volume ' + $(a.mix.volume) + ', mix ' + $(a.mix.mix) + ', rate ' + $(a.mix.rate) + '.' : ''), 'drivers', 'why');
    }
    return out('Try: "what should we do?", "did West really drop?", "forecast next month", "what went wrong?", "chance of hitting target", "optimise the budget", "why did ' + cfg.target + ' change?", "what if ' + ((dr && dr.model && dr.model.drivers[0]) ? dr.model.drivers[0].name : 'price') + ' +5%", "' + cfg.target + ' by ' + (cfg.dims[0] || 'region') + '", "segments", "marketing ROI".', null, 'help');
  }

  /* @@SECTIONS@@ */
  /* ======================================================================
     KPI driver tree (SPEC §12.2): Target = Volume × Average value, decomposed exactly with
     LMDI-I (Ang 2004), then traced to segment × factor root causes with one level of drill-down.
     Works on a compact per-row facts table so any pair of windows can be compared.
     ====================================================================== */
  const tree = {};
  const UNITS = /^(units?|qty|quantity|volume|items|unit_count)$/i;
  // Compact facts table from cleaned rows: day index, target, units, entity code, dimension codes.
  tree.facts = function (rows, cfg) {
    const N = rows.length, ms = new Float64Array(N);
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < N; i++) { const v = U.parseDate(rows[i][cfg.time]); ms[i] = v; if (v < lo) lo = v; if (v > hi) hi = v; }
    const nDays = N ? Math.round((hi - lo) / DAY) + 1 : 0;
    const units = cfg.metrics.find((m) => m !== cfg.target && UNITS.test(m)) || null;
    const entity = cfg.entity && cfg.entity.length === 1 ? cfg.entity[0] : null;
    const day = new Int32Array(N), y = new Float64Array(N), u = units ? new Float64Array(N) : null, e = entity ? new Int32Array(N) : null;
    const codes = (col) => { const idx = new Map(), arr = new Int32Array(N); for (let i = 0; i < N; i++) { const k = String(rows[i][col]); if (!idx.has(k)) idx.set(k, idx.size); arr[i] = idx.get(k); } return { arr, levels: Array.from(idx.keys()) }; };
    for (let i = 0; i < N; i++) { day[i] = Math.round((ms[i] - lo) / DAY); y[i] = +rows[i][cfg.target] || 0; if (u) u[i] = +rows[i][units] || 0; }
    let nEnt = 0;
    if (entity) { const c = codes(entity); e.set(c.arr); nEnt = c.levels.length; }
    const dims = {}, levels = {};
    for (const d of cfg.dims) { const c = codes(d); dims[d] = c.arr; levels[d] = c.levels; }
    return { N, nDays, dates: U.range(nDays).map((i) => U.fmtDate(lo + i * DAY)), day, y, u, e, nEnt, dims, levels, target: cfg.target, units, entity, priceLike: cfg.drivers.some((x) => /price/i.test(x)) };
  };
  // Leaf factors of the chain, the tree above them, and their labels.
  tree.chain = function (F) {
    const lv = (F.entity ? ['E', 'RE'] : ['R']).concat(F.units ? ['UR', 'P'] : ['TR']);
    const lab = {
      T: F.target, U: F.units, P: F.priceLike ? 'average price' : 'average ' + F.target + ' per ' + F.units,
      R: F.entity ? 'transactions' : 'rows', E: 'active ' + F.entity, RE: 'transactions per ' + F.entity,
      UR: F.units + ' per row', TR: 'average ' + F.target + ' per ' + (F.entity ? 'transaction' : 'row'),
    };
    const kids = F.units ? { T: ['U', 'P'], U: ['R', 'UR'] } : { T: ['R', 'TR'] };
    if (F.entity) kids.R = ['E', 'RE'];
    return { leaves: lv, kids, labels: lab, volume: F.units ? 'U' : 'R', average: F.units ? 'P' : 'TR' };
  };
  const factorValues = (a) => ({ T: a.T, U: a.U, R: a.R, E: a.E, P: a.U ? a.T / a.U : 0, UR: a.R ? a.U / a.R : 0, RE: a.E ? a.R / a.E : 0, TR: a.R ? a.T / a.R : 0 });
  // Window totals for rows passing keep(i), optionally grouped by a dimension.
  function windowAgg(F, win, keep, by) {
    const [a, b] = win, nv = by ? F.levels[by].length : 1, codes = by ? F.dims[by] : null;
    const out = U.range(nv).map(() => ({ T: 0, U: 0, R: 0, E: 0 }));
    const seen = F.e ? new Uint8Array(nv * F.nEnt) : null;
    for (let i = 0; i < F.N; i++) {
      const d = F.day[i];
      if (d < a || d > b || (keep && !keep(i))) continue;
      const g = codes ? codes[i] : 0, o = out[g];
      o.T += F.y[i]; o.R++; if (F.u) o.U += F.u[i];
      if (seen) { const k = g * F.nEnt + F.e[i]; if (!seen[k]) { seen[k] = 1; o.E++; } }
    }
    return out;
  }
  const logMean = (a, b) => (Math.abs(a - b) < 1e-12 * Math.max(Math.abs(a), 1) ? a : (a - b) / (Math.log(a) - Math.log(b)));
  // LMDI-I effects of the leaf factors; sum exactly to T1 − T0. Missing or non-positive cells go wholly to the first leaf.
  tree.lmdi = function (ch, a0, a1) {
    const x0 = factorValues(a0), x1 = factorValues(a1), eff = {};
    const ok = ch.leaves.every((k) => x0[k] > 0 && x1[k] > 0) && a0.T > 0 && a1.T > 0;
    if (!ok) { ch.leaves.forEach((k, i) => { eff[k] = i === 0 ? a1.T - a0.T : 0; }); return { eff, x0, x1, exact: false }; }
    const L = logMean(a1.T, a0.T);
    ch.leaves.forEach((k) => { eff[k] = L * Math.log(x1[k] / x0[k]); });
    return { eff, x0, x1, exact: true };
  };
  const nodeEffect = (ch, eff, k) => (ch.kids[k] ? U.sum(ch.kids[k].map((c) => nodeEffect(ch, eff, c))) : eff[k] || 0);
  tree.windows = function (F, preset, opts = {}) {
    const n = F.nDays, h = Math.min(28, Math.floor(n / 2)), cur = [n - h, n - 1];
    if (preset === 'yoy' && n >= 364 + h) return { id: 'yoy', label: 'vs the same ' + h + ' days a year earlier', cur, cmp: [n - h - 364, n - 1 - 364] };
    if (preset === 'break' && opts.tau !== undefined && opts.tau - h >= 0) return { id: 'break', label: 'vs the ' + h + ' days before the break on ' + F.dates[opts.tau], cur, cmp: [opts.tau - h, opts.tau - 1] };
    if (preset === 'custom' && opts.cur && opts.cmp) return { id: 'custom', label: 'vs ' + F.dates[opts.cmp[0]] + ' … ' + F.dates[opts.cmp[1]], cur: opts.cur, cmp: opts.cmp };
    return { id: 'prior', label: 'vs the prior ' + h + ' days', cur, cmp: [n - 2 * h, n - h - 1] };
  };
  // Root causes: segment × factor cells for every dimension, the leading one drilled one level further.
  tree.analyse = function (F, win, opts = {}) {
    const ch = tree.chain(F), cur = opts.currency || 'USD', $ = (x) => U.fmtMoney(x, cur);
    const A0 = windowAgg(F, win.cmp)[0], A1 = windowAgg(F, win.cur)[0], top = tree.lmdi(ch, A0, A1), dT = A1.T - A0.T;
    const node = (k) => ({ key: k, label: ch.labels[k], v0: top.x0[k], v1: top.x1[k], pct: top.x0[k] ? top.x1[k] / top.x0[k] - 1 : null, effect: nodeEffect(ch, top.eff, k), kids: (ch.kids[k] || []).map(node) });
    const root = node('T');
    const seg = (keep, by) => {
      const s0 = windowAgg(F, win.cmp, keep, by), s1 = windowAgg(F, win.cur, keep, by), cells = [];
      F.levels[by].forEach((v, g) => {
        if (!s0[g].R && !s1[g].R) return;
        const r = tree.lmdi(ch, s0[g], s1[g]);
        const vol = nodeEffect(ch, r.eff, ch.volume), avg = nodeEffect(ch, r.eff, ch.average);
        const sub = ch.kids[ch.volume] ? ch.kids[ch.volume].map((k) => ({ key: k, label: ch.labels[k], effect: nodeEffect(ch, r.eff, k) })) : [];
        const base = { dim: by, value: v, t0: s0[g].T, t1: s1[g].T, delta: s1[g].T - s0[g].T, exact: r.exact };
        cells.push(Object.assign({ factor: ch.volume, label: ch.labels[ch.volume], effect: vol, sub }, base), Object.assign({ factor: ch.average, label: ch.labels[ch.average], effect: avg }, base));
      });
      return cells.sort((a, b) => Math.abs(b.effect) - Math.abs(a.effect));
    };
    const byDim = {};
    for (const d of Object.keys(F.dims)) if (F.levels[d].length >= 2 && F.levels[d].length <= 200) byDim[d] = seg(null, d);
    const dims = Object.keys(byDim).sort((a, b) => Math.abs(byDim[b][0].effect) - Math.abs(byDim[a][0].effect));
    const lead = dims[0] ? { dim: dims[0], cells: byDim[dims[0]].slice(0, 6) } : null;
    let drill = null;
    if (lead) {
      const c = lead.cells[0], gi = F.levels[c.dim].indexOf(c.value), codes = F.dims[c.dim], keep = (i) => codes[i] === gi;
      let best = null;
      for (const d2 of Object.keys(F.dims)) {
        if (d2 === c.dim) continue;
        const cells = seg(keep, d2).filter((x) => x.factor === c.factor && (x.t0 || x.t1));
        if (cells.length < 2) continue;
        if (!best || Math.abs(cells[0].effect) > Math.abs(best.cells[0].effect)) best = { dim: d2, within: c.dim + '=' + c.value, factor: c.factor, label: c.label, parent: c.effect, cells: cells.slice(0, 4) };
      }
      drill = best;
    }
    const gross = lead ? U.sum(byDim[lead.dim].map((x) => Math.abs(x.effect))) : 0;
    const offsetting = Math.abs(dT) < 0.25 * gross;
    const share = (x) => (dT ? Math.round((x / dT) * 100) + '% of the net change' : '');
    const fx = (x) => (x >= 0 ? '+' : '−') + $(Math.abs(x));
    const sentences = [
      F.target + ' ' + U.fmtPct(A0.T ? dT / A0.T : 0) + ' (' + fx(dT) + ') ' + win.label + ': ' + root.kids.map((k) => k.label + ' ' + fx(k.effect) + (k.pct !== null ? ' (' + U.fmtPct(k.pct) + ')' : '')).join(', ') + '.',
    ];
    if (lead) {
      const big = lead.cells.filter((x, i) => i === 0 || Math.abs(x.effect) >= 0.15 * Math.abs(lead.cells[0].effect)).slice(0, 3);
      sentences.push('Root cause by ' + lead.dim + ': ' + big.map((x) => x.dim + '=' + x.value + ' ' + x.label + ' ' + fx(x.effect) + (offsetting ? '' : ' (' + share(x.effect) + ')')).join('; ') + '.' + (offsetting ? ' Moves largely offset each other: gross movement ' + $(gross) + ' vs net ' + fx(dT) + '.' : ''));
    }
    if (drill) sentences.push('Within ' + drill.within + ', ' + drill.label + ' ' + fx(drill.parent) + ' comes from ' + drill.cells.slice(0, 2).map((x) => x.dim + '=' + x.value + ' ' + fx(x.effect)).join(', ') + '.');
    return { window: win, labels: ch.labels, chain: ch.leaves, totals: { cmp: A0, cur: A1 }, delta: dT, pct: A0.T ? dT / A0.T : 0, root, byDim, lead, drill, offsetting, gross, sentences, dates: { cur: [F.dates[win.cur[0]], F.dates[win.cur[1]]], cmp: [F.dates[win.cmp[0]], F.dates[win.cmp[1]]] } };
  };
  tree.aggregate = windowAgg;
  // Explanation lines for the three tree charts, for any analysis (the UI regenerates them when the window changes).
  tree.explain = function (ta, tgt) {
    const lab = Object.values(ta.labels).filter(Boolean), kids = ta.root.kids, X = {};
    const e = (id, what, read, sowhat) => { X[id] = { what, read, sowhat }; };
    e('tree.tree', tgt + ' broken into its parts: ' + kids.map((k) => k.label).join(' × ') + (kids.some((k) => k.kids.length) ? ', and ' + kids.filter((k) => k.kids.length).map((k) => k.label + ' = ' + k.kids.map((c) => c.label).join(' × ')).join('; ') : '') + '. ' + ta.dates.cur.join(' … ') + ' ' + ta.window.label + '.',
      'Each row = one factor: its value then → now, % change, and the dollars of ' + tgt + ' change it explains (LMDI, Ang 2004: the parts add up exactly). Pink = adds, grey = subtracts.',
      ta.sentences[0]);
    e('tree.causes', 'The same change split by segment and factor for every dimension; the dimension with the most concentrated cause is shown first.',
      'Bar = dollars of ' + tgt + ' change from that segment\'s ' + lab.slice(1, 3).join(' or ') + '; shares are of the net change and can exceed 100% when other segments offset.',
      ta.sentences[1] || 'No dimension to split by.');
    e('tree.drill', 'The top root cause traced one level further, through the next dimension.', 'Bar = dollars of the same factor\'s change, per sub-segment.', ta.sentences[2] || 'No further split: the top cause has a single sub-segment.');
    return X;
  };
  tree.run = function (state, F) {
    const tau = state.breaks && state.breaks.steps.length ? state.breaks.steps[0].tau : undefined;
    const presets = ['prior', 'yoy', 'break'].map((p) => tree.windows(F, p, { tau })).filter((w, i, a) => a.findIndex((x) => x.id === w.id) === i);
    return { presets: presets.map((w) => w.id), analyses: Object.fromEntries(presets.map((w) => [w.id, tree.analyse(F, w, { currency: state.config.currency })])) };
  };
  hooks.tree = tree;
  /* ======================================================================
     Decision support (SPEC §12.1): scenarios, Monte Carlo, tornado, budget optimiser, goal-seek.
     Pure functions over a finished state; the UI calls them live as inputs change.
     ====================================================================== */
  const decide = {};
  const PRICE = /price/i;
  // Everything the economic model needs, read from the state (nothing assumed beyond the inputs).
  decide.context = function (state) {
    const cfg = state.config, fc = state.forecast, d = state.daily, md = state.drivers && state.drivers.model;
    if (!fc) return null;
    const h = fc.h, tgt = cfg.target, last = (a) => U.sum(a.slice(-h));
    const drivers = md ? md.drivers.map((x) => {
      const ser = d.drivers && d.drivers[x.name] ? Array.from(d.drivers[x.name]) : [];
      return { name: x.name, log: x.log, beta: x.beta, se: x.se, ci: x.ci, p: x.p, verified: !!(x.verdict && x.verdict.status === 'verified'), sd: ser.length > 1 ? U.std(ser) : 1 };
    }) : [];
    const price = drivers.find((x) => x.log && PRICE.test(x.name)) || null;
    const spend = drivers.find((x) => x.log && SPEND.test(x.name) && d.driverAgg && d.driverAgg[x.name] === 'sum') || null;
    const gp = d.overall.gross_profit && tgt !== 'gross_profit' ? d.overall.gross_profit : null;
    const R28 = last(d.overall[tgt]);
    const res = fc.residuals ? fc.residuals.A.concat(fc.residuals.B) : [];
    return {
      h, target: tgt, currency: cfg.currency || 'USD', F: fc.future.total, path: fc.future.yhat.slice(), q: fc.q,
      actualLast: R28, margin: gp ? U.clamp(last(gp) / Math.max(1e-9, R28), 0, 1) : null,
      spend0: spend ? last(d.drivers[spend.name]) : null, drivers, price: price && price.name, spend: spend && spend.name,
      residuals: res, kpi: gp || spend ? 'contribution' : 'revenue', endDate: d.dates[d.n - 1],
    };
  };
  // Market-shock range for presets and the tornado: the base forecast's own Monte Carlo P5 and P95 of the h-day
  // total (the daily conformal band q overstates the uncertainty of a total, since daily errors partly cancel).
  function withShockRange(ctx, seed) {
    const mc = decide.monteCarlo(ctx, { changes: {}, shock: 0, cost: 0 }, { n: 10000, seed, fan: false });
    ctx.shockLo = mc.revenue.p5 / mc.revenue.p50 - 1; ctx.shockHi = mc.revenue.p95 / mc.revenue.p50 - 1;
    ctx.residualMean = ctx.residuals.length ? U.mean(ctx.residuals) : 0;
    return mc;
  }
  // Revenue multiplier of the driver changes; betas may be simulated draws.
  function driverMult(ctx, changes, betas) {
    let M = 1;
    for (const x of ctx.drivers) {
      const c = changes && changes[x.name];
      if (!c) continue;
      const b = betas && betas[x.name] !== undefined ? betas[x.name] : x.beta;
      M *= x.log ? Math.exp(b * Math.log(1 + c)) : Math.exp(b * c);
    }
    return M;
  }
  // Deterministic outcome of one scenario. inp = {changes:{driver: pct (log) or Δ (raw)}, shock, cost}.
  // F may be a simulated forecast total; betas simulated elasticities.
  decide.evaluate = function (ctx, inp, F, betas) {
    const ch = inp.changes || {}, s = inp.shock || 0, k = inp.cost || 0, base = F === undefined ? ctx.F : F;
    const M = driverMult(ctx, ch, betas), revenue = base * M * (1 + s);
    let gp = null, cogs = null;
    if (ctx.margin !== null) {
      const u = M * (1 + s) / (1 + (ctx.price ? ch[ctx.price] || 0 : 0)); // units move with revenue ÷ price
      cogs = base * (1 - ctx.margin) * u * (1 + k); gp = revenue - cogs;
    }
    const spend = ctx.spend0 !== null ? ctx.spend0 * (1 + (ch[ctx.spend] || 0)) : null;
    const contribution = gp !== null || spend !== null ? (gp !== null ? gp : revenue) - (spend || 0) : null;
    const out = { revenue, gp, cogs, spend, contribution };
    out.kpi = ctx.kpi === 'contribution' ? contribution : revenue;
    return out;
  };
  decide.presets = function (ctx) {
    return [
      { id: 'base', name: 'Base', inputs: { changes: {}, shock: 0, cost: 0 }, note: 'Oracle forecast with planned drivers unchanged.' },
      { id: 'down', name: 'Downside', inputs: { changes: {}, shock: ctx.shockLo, cost: ctx.margin !== null ? 0.03 : 0 }, note: 'Demand at the forecast\'s 1-in-20 low (' + U.fmtPct(ctx.shockLo) + ')' + (ctx.margin !== null ? ', unit costs +3%.' : '.') },
      { id: 'up', name: 'Upside', inputs: { changes: {}, shock: ctx.shockHi, cost: 0 }, note: 'Demand at the forecast\'s 1-in-20 high (' + U.fmtPct(ctx.shockHi) + ').' },
    ];
  };
  // Monte Carlo: elasticities ~ N(β, SE) for changed drivers; forecast error path by stationary block bootstrap
  // (Politis & Romano 1994, mean block 7) of the ensemble's honest backtest residuals.
  decide.monteCarlo = function (ctx, inp, opts = {}) {
    const N = opts.n || 10000, rng = U.rng(opts.seed || 20261207), h = ctx.h, res = ctx.residuals, R = res.length;
    const noise = opts.uncertainty !== false && R > 0;
    const changed = ctx.drivers.filter((x) => inp.changes && inp.changes[x.name]);
    const target = opts.target === undefined ? ctx.actualLast : opts.target;
    const rev = new Float64Array(N), gp = new Float64Array(N), con = new Float64Array(N), kpi = new Float64Array(N);
    const cum = opts.fan === false ? null : U.range(h).map(() => new Float64Array(N));
    for (let i = 0; i < N; i++) {
      const betas = {};
      for (const x of changed) betas[x.name] = noise ? x.beta + x.se * rng.randn() : x.beta;
      let F = 0, j = noise ? rng.int(R) : 0, run = 0;
      const M = driverMult(ctx, inp.changes, betas) * (1 + (inp.shock || 0));
      for (let t = 0; t < h; t++) {
        if (noise) { if (t > 0) j = rng() < 1 / 7 ? rng.int(R) : (j + 1) % R; }
        const v = ctx.path[t] * (1 + (noise ? res[j] : 0));
        F += v; run += v * M; if (cum) cum[t][i] = run;
      }
      const o = decide.evaluate(ctx, inp, F, betas);
      rev[i] = o.revenue; gp[i] = o.gp === null ? NaN : o.gp; con[i] = o.contribution === null ? NaN : o.contribution; kpi[i] = o.kpi;
    }
    const summ = (a) => {
      if (isNaN(a[0])) return null;
      const s = a.slice().sort(), Q = (p) => U.quantileSorted(s, p); // typed-array sort is numeric
      return { mean: U.mean(a), p5: Q(0.05), p25: Q(0.25), p50: Q(0.5), p75: Q(0.75), p95: Q(0.95), min: s[0], max: s[s.length - 1] };
    };
    let hit = 0; for (let i = 0; i < N; i++) if (rev[i] >= target) hit++;
    const r = summ(rev), k = summ(kpi);
    return {
      n: N, target, pHit: hit / N, revenue: r, gp: summ(gp), contribution: summ(con), kpi: k, downside: k.p5 - k.p50,
      fan: { dates: U.range(h).map((t) => U.addDays(ctx.endDate, t + 1)), p5: [], p25: [], p50: [], p75: [], p95: [] },
      _cum: cum, uncertainty: noise,
    };
  };
  function fanOf(mc) {
    for (const col of mc._cum) { const s = col.slice().sort(); for (const [kq, p] of [['p5', 0.05], ['p25', 0.25], ['p50', 0.5], ['p75', 0.75], ['p95', 0.95]]) mc.fan[kq].push(U.quantileSorted(s, p)); }
    delete mc._cum; return mc;
  }
  decide.simulate = (ctx, inp, opts) => fanOf(decide.monteCarlo(ctx, inp, opts));
  decide.prepare = (state, seed) => { const ctx = decide.context(state); if (ctx) withShockRange(ctx, seed === undefined ? state.decide && state.decide.seed : seed); return ctx; };
  // One-at-a-time sensitivity of the KPI around a scenario (SPEC §12.1).
  decide.tornado = function (ctx, inp, mc) {
    const kv = (i2, F, betas) => decide.evaluate(ctx, i2, F, betas).kpi;
    const base = kv(inp), bars = [];
    const withCh = (name, v) => Object.assign({}, inp, { changes: Object.assign({}, inp.changes, { [name]: v }) });
    for (const x of ctx.drivers.filter((x) => x.verified)) {
      const c0 = (inp.changes && inp.changes[x.name]) || 0, step = x.log ? 0.1 : x.sd;
      const lab = x.log ? ['−10 pts', '+10 pts'] : ['−1 SD (' + U.fmtNum(x.sd, 2) + ')', '+1 SD'];
      bars.push({ input: x.name, kind: 'lever', lowLabel: lab[0], highLabel: lab[1], low: kv(withCh(x.name, c0 - step)), high: kv(withCh(x.name, c0 + step)) });
      if (c0) bars.push({ input: 'β ' + x.name, kind: 'model', lowLabel: 'β ' + x.ci[0].toFixed(3), highLabel: 'β ' + x.ci[1].toFixed(3), low: kv(inp, undefined, { [x.name]: x.ci[0] }), high: kv(inp, undefined, { [x.name]: x.ci[1] }) });
    }
    const s0 = inp.shock || 0, sLo = s0 + ctx.shockLo, sHi = s0 + ctx.shockHi;
    bars.push({ input: 'market shock', kind: 'assumption', lowLabel: U.fmtPct(sLo), highLabel: U.fmtPct(sHi), low: kv(Object.assign({}, inp, { shock: sLo })), high: kv(Object.assign({}, inp, { shock: sHi })) });
    if (ctx.margin !== null) bars.push({ input: 'unit cost', kind: 'assumption', lowLabel: U.fmtPct((inp.cost || 0) - 0.03), highLabel: U.fmtPct((inp.cost || 0) + 0.03), low: kv(Object.assign({}, inp, { cost: (inp.cost || 0) + 0.03 })), high: kv(Object.assign({}, inp, { cost: (inp.cost || 0) - 0.03 })) });
    // forecast uncertainty: the Monte Carlo P5 and P95 of the KPI, re-centred on the deterministic value
    if (mc && mc.uncertainty) bars.push({ input: 'forecast error', kind: 'model', lowLabel: 'Monte Carlo P5', highLabel: 'P95', low: mc.kpi.p5 - mc.kpi.p50 + base, high: mc.kpi.p95 - mc.kpi.p50 + base });
    bars.forEach((b) => { if (b.low > b.high) { [b.low, b.high] = [b.high, b.low]; [b.lowLabel, b.highLabel] = [b.highLabel, b.lowLabel]; } b.swing = b.high - b.low; });
    bars.sort((a, b) => b.swing - a.swing);
    return { base, kpi: ctx.kpi, bars };
  };
  // Budget optimiser across ROI groups: maximise Σ m R ((S/S0)^β − 1) − (S − S0) s.t. Σ S = B, S ∈ [lo, hi]·S0.
  // Lagrange: m R β S^(β−1) / S0^β = 1 + λ  ⇒  S = S0 (m R β / (S0 (1 + λ)))^(1/(1−β)); bisection on 1 + λ.
  decide.optimise = function (state, opts = {}) {
    const roi = state.drivers && state.drivers.roi;
    if (!roi || roi.groups.length < 2) return null;
    const lo = opts.lo === undefined ? 0.5 : opts.lo, hi = opts.hi === undefined ? 1.5 : opts.hi;
    const G = roi.groups.map((g) => ({ group: g.group, R: g.revenue, S0: g.spend, beta: g.beta, m: g.margin === undefined ? 1 : g.margin }));
    const total0 = U.sum(G.map((g) => g.S0)), B = opts.budget === undefined ? total0 : opts.budget;
    const at = (mu) => G.map((g) => U.clamp(g.S0 * Math.pow(g.m * g.R * g.beta / (g.S0 * mu), 1 / (1 - g.beta)), lo * g.S0, hi * g.S0));
    const value = (S) => U.sum(G.map((g, i) => g.m * g.R * (Math.pow(S[i] / g.S0, g.beta) - 1) - (S[i] - g.S0)));
    const marginal = (S) => G.map((g, i) => g.m * g.R * g.beta * Math.pow(S[i], g.beta - 1) / Math.pow(g.S0, g.beta));
    const solve = (budget) => {
      const minB = U.sum(G.map((g) => lo * g.S0)), maxB = U.sum(G.map((g) => hi * g.S0));
      const b = U.clamp(budget, minB, maxB);
      let a = 1e-9, z = 1e9;
      for (let it = 0; it < 200; it++) { const mid = Math.sqrt(a * z); if (U.sum(at(mid)) > b) a = mid; else z = mid; }
      const S = at(Math.sqrt(a * z));
      return { mu: Math.sqrt(a * z), spend: S, budget: U.sum(S), value: value(S), marginal: marginal(S), feasible: budget >= minB && budget <= maxB };
    };
    const fixed = solve(B);
    // free budget: spend where every interior group's marginal gross-profit return is $1 (λ = 0)
    const freeS = at(1), free = { spend: freeS, budget: U.sum(freeS), value: value(freeS), marginal: marginal(freeS) };
    // the v1.0 heuristic: move 10% of the lowest-ROI group's budget to the highest
    const byRoi = roi.groups.slice().sort((x, y) => x.roi - y.roi), wi = G.findIndex((g) => g.group === byRoi[0].group), bi = G.findIndex((g) => g.group === byRoi[byRoi.length - 1].group);
    const hS = G.map((g) => g.S0); const mv = 0.1 * G[wi].S0; hS[wi] -= mv; hS[bi] += mv;
    const rows = G.map((g, i) => ({ group: g.group, current: g.S0, optimal: fixed.spend[i], change: fixed.spend[i] / g.S0 - 1, free: freeS[i], marginalNow: marginal(G.map((x) => x.S0))[i], marginalOpt: fixed.marginal[i], atBound: Math.abs(fixed.spend[i] - lo * g.S0) < 1e-6 * g.S0 ? 'min' : Math.abs(fixed.spend[i] - hi * g.S0) < 1e-6 * g.S0 ? 'max' : null }));
    return { driver: roi.driver, groupDim: roi.groupDim, budget: B, bounds: [lo, hi], rows, value: fixed.value, heuristic: value(hS), current: 0, free, feasible: fixed.feasible, period: '/yr',
      formula: 'max Σ m·R·((S/S₀)^β − 1) − (S − S₀) s.t. Σ S = ' + U.fmtMoney(B, state.config.currency) + ', S ∈ [' + lo + ', ' + hi + ']·S₀' };
  };
  // Goal-seek: the change in one lever that brings a KPI to a target, by bracketing then bisection on [−30%, +30%].
  decide.goalSeek = function (ctx, inp, lever, target, kpi = ctx.kpi) {
    const x = ctx.drivers.find((d) => d.name === lever);
    const rangeLo = x && !x.log ? -3 * x.sd : -0.3, rangeHi = x && !x.log ? 3 * x.sd : 0.3;
    const f = (v) => { const i2 = lever === 'shock' ? Object.assign({}, inp, { shock: v }) : Object.assign({}, inp, { changes: Object.assign({}, inp.changes, { [lever]: v }) }); return decide.evaluate(ctx, i2)[kpi] - target; };
    const K = 120, grid = U.range(K + 1).map((i) => rangeLo + (rangeHi - rangeLo) * i / K);
    let best = null;
    for (let i = 0; i < K; i++) {
      const a = grid[i], b = grid[i + 1], fa = f(a), fb = f(b);
      if (fa === 0) { best = a; break; }
      if (fa * fb < 0 && (best === null || Math.min(Math.abs(a), Math.abs(b)) < Math.abs(best))) {
        let l = a, r = b, fl = fa;
        for (let it = 0; it < 100; it++) { const m = (l + r) / 2, fm = f(m); if (fl * fm <= 0) r = m; else { l = m; fl = fm; } }
        best = (l + r) / 2;
      }
    }
    if (best === null) return { lever, target, kpi, reachable: false, range: [rangeLo, rangeHi], note: 'Not reachable within ' + (x && !x.log ? '±3 SD' : '±30%') + ' of ' + lever + '.' };
    return { lever, target, kpi, reachable: true, value: best, achieved: f(best) + target, range: [rangeLo, rangeHi] };
  };
  // Everything the #decide view opens with, computed once per run.
  hooks.decide = (state, opts) => decide.run(state, opts);
  decide.run = function (state, opts = {}) {
    const ctx = decide.context(state);
    if (!ctx) return null;
    withShockRange(ctx, opts.seed);
    const scen = decide.presets(ctx).map((p) => {
      const det = decide.evaluate(ctx, p.inputs), mc = decide.simulate(ctx, p.inputs, { n: opts.n || 10000, seed: opts.seed });
      return Object.assign(p, { det, mc });
    });
    return { context: Object.assign({}, ctx, { path: undefined, residuals: undefined, nResiduals: ctx.residuals.length }), seed: opts.seed, scenarios: scen, tornado: decide.tornado(ctx, scen[0].inputs, scen[0].mc), optimiser: decide.optimise(state) };
  };


  /* ======================================================================
     3D views (SPEC §12.3): projection maths (no DOM) + the data for the profit surface and the
     column map. The UI draws them on a canvas; Node tests the maths.
     ====================================================================== */
  const geo3d = {};
  // Camera orbiting the origin: yaw around the vertical axis, pitch above the ground, perspective with focal f.
  geo3d.camera = (yaw, pitch, dist = 3.2, f = 1.6) => ({ yaw, pitch, dist, f, cy: Math.cos(yaw), sy: Math.sin(yaw), cp: Math.cos(pitch), sp: Math.sin(pitch) });
  // World (x right, y depth, z up) → view → screen. Returns screen x, y and depth (larger = farther).
  geo3d.project = function (p, cam, W, H) {
    const x1 = p[0] * cam.cy - p[1] * cam.sy, y1 = p[0] * cam.sy + p[1] * cam.cy;
    // camera at (0, −dist·cos p, dist·sin p) looking at the origin: forward (0, cos p, −sin p), up (0, sin p, cos p)
    const zc = cam.dist + y1 * cam.cp - p[2] * cam.sp, yv = y1 * cam.sp + p[2] * cam.cp;
    const s = (cam.f * Math.min(W, H) * 0.5) / Math.max(1e-6, zc);
    return { x: W / 2 + x1 * s, y: H / 2 - yv * s, depth: zc, scale: s };
  };
  const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  // Lambert shading of a polygon's face for a fixed light from the upper left front.
  geo3d.shade = function (pts, light = [-0.4, -0.55, 0.75]) {
    const n = norm(cross(sub3(pts[1], pts[0]), sub3(pts[2], pts[0]))), L = norm(light);
    return 0.45 + 0.55 * Math.abs(n[0] * L[0] + n[1] * L[1] + n[2] * L[2]);
  };
  // Painter's algorithm: project polygons, sort by layer (floors first), then far → near by mean depth.
  geo3d.render = function (polys, cam, W, H) {
    return polys.map((p) => { const s = p.pts.map((q) => geo3d.project(q, cam, W, H)); return Object.assign({}, p, { scr: s, depth: U.mean(s.map((v) => v.depth)), light: p.flat ? 1 : geo3d.shade(p.pts) }); })
      .sort((a, b) => (a.layer || 0) - (b.layer || 0) || b.depth - a.depth);
  };
  // Axis-aligned box as five visible-candidate faces (no bottom).
  geo3d.box = (x0, y0, x1, y1, h) => [
    [[x0, y0, h], [x1, y0, h], [x1, y1, h], [x0, y1, h]],
    [[x0, y0, 0], [x1, y0, 0], [x1, y0, h], [x0, y0, h]], [[x1, y0, 0], [x1, y1, 0], [x1, y1, h], [x1, y0, h]],
    [[x1, y1, 0], [x0, y1, 0], [x0, y1, h], [x1, y1, h]], [[x0, y1, 0], [x0, y0, 0], [x0, y0, h], [x0, y1, h]],
  ];
  // Point-in-polygon on screen (ray casting) for hover hit-tests.
  geo3d.inside = function (x, y, scr) {
    let c = false;
    for (let i = 0, j = scr.length - 1; i < scr.length; j = i++) {
      const a = scr[i], b = scr[j];
      if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) c = !c;
    }
    return c;
  };

  // Profit surface: contribution over h days on a price × spend grid, from the M11 economic model.
  decide.surface = function (state, opts = {}) {
    const ctx = decide.context(state);
    if (!ctx || !ctx.price || !ctx.spend) return null;
    const K = opts.k || 25, pr = opts.price || [-0.2, 0.2], sp = opts.spend || [-0.5, 0.5];
    const xs = U.range(K).map((i) => pr[0] + ((pr[1] - pr[0]) * i) / (K - 1)), ys = U.range(K).map((j) => sp[0] + ((sp[1] - sp[0]) * j) / (K - 1));
    const val = (a, b) => decide.evaluate(ctx, { changes: { [ctx.price]: a, [ctx.spend]: b }, shock: 0, cost: 0 }).contribution;
    const z = ys.map((b) => xs.map((a) => val(a, b)));
    let best = { i: 0, j: 0, v: -Infinity };
    z.forEach((row, j) => row.forEach((v, i) => { if (v > best.v) best = { i, j, v }; }));
    // observed range: day-to-day variation of the aggregate driver around its mean (P5–P95), so the scenario stays inside what the data saw
    const d = state.daily, rangeOf = (name) => { const a = Array.from(d.drivers[name]).filter((v) => v > 0), m = U.mean(a); return [U.quantile(a, 0.05) / m - 1, U.quantile(a, 0.95) / m - 1]; };
    const base = val(0, 0);
    return {
      price: ctx.price, spend: ctx.spend, h: ctx.h, xs, ys, z, base, current: { x: 0, y: 0, v: base },
      best: { x: xs[best.i], y: ys[best.j], v: best.v, onEdge: best.i === 0 || best.i === K - 1 || best.j === 0 || best.j === K - 1 },
      observed: { price: rangeOf(ctx.price), spend: rangeOf(ctx.spend) }, min: Math.min(...z.flat()), max: Math.max(...z.flat()),
    };
  };
  // Column map: one column per entity of the group hierarchy, height = last 28 days' target, colour = growth vs the prior 28.
  const COMPASS = { north: [1, 0], south: [1, 2], east: [2, 1], west: [0, 1], central: [1, 1], centre: [1, 1], center: [1, 1], northeast: [2, 0], northwest: [0, 0], southeast: [2, 2], southwest: [0, 2] };
  geo3d.columns = function (state) {
    const F = state.facts, cfg = state.config;
    if (!F) return null;
    // growth vs the same days a year earlier when the data covers it (removes seasonality), else vs the prior window
    const n = F.nDays, h = Math.min(28, Math.floor(n / 2)), cur = [n - h, n - 1], yoy = n >= 364 + h;
    const cmp = yoy ? [n - h - 364, n - 1 - 364] : [n - 2 * h, n - h - 1];
    // group → child: the group dimension and a dimension nested in it (store in region); else the first two dimensions as a grid
    let gDim = cfg.group && F.dims[cfg.group] ? cfg.group : null, cDim = null;
    if (gDim) for (const d of Object.keys(F.dims)) {
      if (d === gDim) continue;
      const map = new Map(); let ok = true;
      for (let i = 0; i < F.N && ok; i++) { const c = F.dims[d][i], g = F.dims[gDim][i]; if (map.has(c) && map.get(c) !== g) ok = false; else map.set(c, g); }
      if (ok && F.levels[d].length > F.levels[gDim].length) { cDim = d; break; }
    }
    const dims = Object.keys(F.dims).filter((d) => F.levels[d].length >= 2 && F.levels[d].length <= 20);
    if (!cDim) { gDim = dims[0]; cDim = dims[1] || null; }
    if (!gDim) return null;
    const agg = (win) => {
      const out = new Map();
      for (let i = 0; i < F.N; i++) {
        const dd = F.day[i]; if (dd < win[0] || dd > win[1]) continue;
        const k = F.dims[gDim][i] + '|' + (cDim ? F.dims[cDim][i] : 0); out.set(k, (out.get(k) || 0) + F.y[i]);
      }
      return out;
    };
    const A1 = agg(cur), A0 = agg(cmp);
    const nested = !!(cfg.group && gDim === cfg.group && cDim);
    const groups = F.levels[gDim].map((g, gi) => ({ name: g, gi })).sort((a, b) => String(a.name).localeCompare(String(b.name)));
    const compass = nested && groups.every((g) => COMPASS[String(g.name).toLowerCase()]);
    const cols = [];
    groups.forEach((g, k) => {
      const kids = cDim ? F.levels[cDim].map((c, ci) => ({ c, ci })).filter(({ ci }) => A1.has(g.gi + '|' + ci) || A0.has(g.gi + '|' + ci)) : [{ c: null, ci: 0 }];
      const side = Math.ceil(Math.sqrt(kids.length));
      kids.sort((a, b) => String(a.c).localeCompare(String(b.c))).forEach(({ c, ci }, m) => {
        const v1 = A1.get(g.gi + '|' + ci) || 0, v0 = A0.get(g.gi + '|' + ci) || 0;
        let gx, gy;
        if (compass) { const [cx, cy] = COMPASS[String(g.name).toLowerCase()]; gx = cx * (side + 1) + (m % side); gy = cy * (side + 1) + Math.floor(m / side); }
        else if (nested) { gx = m; gy = k; } else { gx = m; gy = k; }
        cols.push({ group: g.name, child: c, label: cDim ? (nested ? c : g.name + ' · ' + c) : g.name, gx, gy, value: v1, prior: v0, growth: v0 > 0 ? v1 / v0 - 1 : null });
      });
    });
    const byGrowth = cols.filter((c) => c.growth !== null).sort((a, b) => a.growth - b.growth);
    // colour scale saturates at the 90th percentile of |growth| so one outlier cannot wash out the rest
    const colorLim = byGrowth.length ? Math.max(0.05, U.quantile(byGrowth.map((c) => Math.abs(c.growth)), 0.9)) : 0.05;
    return { colorLim, groupDim: gDim, childDim: cDim, nested, layout: compass ? 'compass' : 'grid', cols, max: Math.max(...cols.map((c) => c.value)), biggest: cols.slice().sort((a, b) => b.value - a.value)[0], worst: byGrowth[0] || null, bestGrowth: byGrowth[byGrowth.length - 1] || null,
      windows: { cur: [F.dates[cur[0]], F.dates[cur[1]]], cmp: [F.dates[cmp[0]], F.dates[cmp[1]]], label: yoy ? 'vs the same ' + h + ' days a year earlier' : 'vs the prior ' + h + ' days' }, target: cfg.target };
  };

  /* ======================================================================
     Insight scoring and "Now what" cards (SPEC §12.4): score = impact × confidence × urgency × controllability.
     ====================================================================== */
  const insight = {};
  insight.CONTROL = { stockout: 0.9, outage: 0.8, 'pricing error': 0.9, risk: 0.7, 'demand drop': 0.4, 'demand surge': 0.5, break: 0.4, roi: 0.9, pricing: 0.7, forecast: 0.8, segment: 0.6, fraud: 0.8, automation: 0.9 };
  insight.CONTROL_LABEL = { stockout: 'Stockout fix', outage: 'Outage fix', 'pricing error': 'Pricing-error fix', risk: 'Risk block', 'demand drop': 'Demand drop', 'demand surge': 'Demand surge', break: 'Competitive response', roi: 'Budget change', pricing: 'Price policy', forecast: 'Safety stock', segment: 'Segment programme', fraud: 'Fraud routing', automation: 'Automation' };
  const sgn = (x, d) => (x < 0 ? '−' : '+') + Math.abs(x).toFixed(d);
  const AGENT_OF = { incident: 'hawk', break: 'tectonic', roi: 'lens', pricing: 'lens', forecast: 'oracle', segment: 'cartographer', fraud: 'hawk', automation: 'conductor' };
  // Evidence behind each action: the finding sentence, why it matters, when it ended, and the segment it is about.
  insight.annotate = function (state, a) {
    const cfg = state.config, $ = (x) => U.fmtMoney(x, cfg.currency || 'USD'), n = state.daily.n, last = n - 1;
    const incs = state.anomalies ? state.anomalies.incidents : [], byF = (id) => incs.find((i) => i.findingId === id);
    let finding = '', why = '', end = null, keys = null, date = null, dir = null, ctrl = a.kind, running = false, daily = 0;
    if (a.kind === 'incident') {
      const list = a.evidence.map(byF).filter(Boolean), i = list[0];
      if (list.length === 1) {
        const k = i.explanation && i.explanation.kind || (i.dir < 0 ? 'demand drop' : 'demand surge'), days = i.end - i.start + 1;
        ctrl = k === 'pricing' ? 'pricing error' : k;
        finding = i.label + ': ' + i.metric.replace('__count', 'row count') + ' ' + U.fmtPct(i.rel) + ' vs expected on ' + i.startDate + (i.endDate !== i.startDate ? '…' + i.endDate : '') + ' (' + days + ' day' + (days > 1 ? 's' : '') + ').';
        why = (a.impact > 0 ? $(a.impact) + ' ' + (i.dir < 0 || k === 'risk' ? 'at stake' : 'of extra demand') : 'No value on the target') + '; ' + (k === 'risk' ? 'the same pattern can repeat.' : 'repeat events cost the same again.');
        end = i.end; keys = i.keys; date = i.startDate; dir = i.dir; daily = a.impact / days;
      } else {
        const kinds = list.map((x) => x.explanation && x.explanation.kind).filter(Boolean);
        ctrl = kinds.length ? kinds.sort((p, q) => kinds.filter((v) => v === q).length - kinds.filter((v) => v === p).length)[0] : 'demand drop';
        if (ctrl === 'pricing') ctrl = 'pricing error';
        finding = list.length + ' further verified incidents, ' + list[0].startDate + '…' + list[list.length - 1].endDate + '.';
        why = $(a.impact) + ' combined; each is small but they add up.';
        end = Math.max(...list.map((x) => x.end)); daily = 0;
      }
    } else if (a.kind === 'break') {
      const b = (state.breaks ? state.breaks.items : []).find((x) => x.findingId === a.evidence[0]);
      finding = b.dim + '=' + b.value + ' share of ' + cfg.target + ' moved ' + sgn(b.delta * 100, 2) + ' pp (' + U.fmtPct(b.rel) + ') on ' + b.date + ' and has stayed there (|t| = ' + Math.abs(b.t).toFixed(1) + ').';
      why = $(b.atRisk) + '/yr of ' + cfg.target + ' at risk at the current run rate.'; keys = { [b.dim]: b.value }; date = b.date; dir = Math.sign(b.delta);
    } else if (a.kind === 'roi') {
      const roi = state.drivers.roi, g = roi.trim ? roi.groups.find((x) => x.group === roi.trim.group) : null;
      finding = 'Marginal ROI of ' + roi.driver + ' by ' + roi.groupDim + ': ' + roi.groups.map((x) => x.group + ' ' + U.fmtPct(x.roi, 0)).join(', ') + '.';
      why = g ? 'Every extra dollar in ' + g.group + ' returns ' + $(1 + g.roi) + ' of revenue, below break-even.' : 'Budget sits where it earns least.';
      if (g) { keys = { [roi.groupDim]: g.group }; dir = 1; }
    } else if (a.kind === 'pricing') {
      const pd = state.drivers.model.drivers.find((d) => /price/i.test(d.name) && d.log);
      finding = 'Price elasticity of ' + cfg.target + ' ' + sgn(pd.beta, 2) + ' (95% CI ' + sgn(pd.ci[0], 2) + ' to ' + sgn(pd.ci[1], 2) + ', p ' + (pd.p < 0.001 ? '< 0.001' : pd.p.toFixed(3)) + ').';
      why = 'Price moves change ' + cfg.target + ' predictably; the model values a 3% move at ' + a.impactLabel + '.';
    } else if (a.kind === 'forecast') {
      const e = state.forecast.ensemble;
      finding = 'Ensemble forecast error ' + (e.wapeB * 100).toFixed(2) + '% vs ' + (e.naiveWapeB * 100).toFixed(2) + '% for the seasonal-naive baseline on held-out data.';
      why = 'Safety stock is sized to forecast error; a better forecast frees working capital.';
    } else if (a.kind === 'segment') {
      finding = 'Cartographer found ' + state.segments.clusters.length + ' segments; the targeted one grows slowest.'; why = 'A small uplift on a large, slow segment compounds.';
    } else if (a.kind === 'fraud') {
      const ev = state.anomalies.iforest.evaluation;
      finding = 'Isolation forest precision ' + (ev.model.precision * 100).toFixed(1) + '% at recall ' + (ev.model.recall * 100).toFixed(1) + '% vs rules ' + (ev.rules.precision * 100).toFixed(1) + '% / ' + (ev.rules.recall * 100).toFixed(1) + '%.';
      why = 'More fraud caught with fewer false alerts to review.';
    } else {
      finding = 'The mesh ran ' + (state.analysesRun || 5) + ' analyses end to end in one pass.'; why = 'Manual cycles cost analyst hours every month.';
    }
    running = a.period === '/yr' || (end !== null && end >= last - 6);
    return { finding, why, agent: AGENT_OF[a.kind] || 'strategist', ctrlKey: ctrl, end, keys, date, dir, running, dailyLoss: running && a.period !== '/yr' ? daily : 0 };
  };
  insight.score = function (state, acts) {
    const as = state.config.assumptions || {}, C = Object.assign({}, insight.CONTROL, as.controllability || {}), cur = state.config.currency || 'USD';
    const last = state.daily.n - 1, endDate = state.daily.dates[last];
    for (const a of acts) {
      const ev = insight.annotate(state, a);
      // urgency: 1 while the evidence is still active, then halves every 30 days since it ended
      const since = ev.running ? 0 : Math.max(0, last - (ev.end === null ? last : ev.end));
      const urgency = ev.running ? 1 : Math.pow(0.5, since / 30), control = U.clamp(+C[ev.ctrlKey] || 0, 0, 1);
      const days = urgency >= 0.8 ? 7 : urgency >= 0.4 ? 14 : 30;
      const delay = a.period === '/yr' ? a.impact / 52 : ev.dailyLoss ? Math.abs(ev.dailyLoss) * 7 : null;
      Object.assign(a, { agent: ev.agent, urgency, control, controlKey: ev.ctrlKey, score: a.impact * a.confidence * urgency * control, daysSinceEnd: since,
        scoreFormula: U.fmtMoney(a.impact, cur) + ' × ' + a.confidence.toFixed(2) + ' confidence × ' + urgency.toFixed(2) + ' urgency' + (ev.running ? ' (still active)' : ' (ended ' + since + ' days before the data end; 0.5^(' + since + '/30))') + ' × ' + control.toFixed(2) + ' controllability (' + (insight.CONTROL_LABEL[ev.ctrlKey] || ev.ctrlKey) + ')',
        measure: ev.keys ? { keys: ev.keys, date: ev.date, intended: ev.dir } : null,
        card: { finding: ev.finding, why: ev.why, action: a.title, owner: a.owner, deadline: U.addDays(endDate, days), deadlineDays: days, expected: a.impact * a.confidence, expectedLabel: U.fmtMoney(a.impact * a.confidence, cur) + (a.period === '/yr' ? '/yr' : ''),
          delay, delayLabel: delay === null ? (ev.running ? 'not quantified (mixed incidents)' : 'none quantified (one-off, already over)') : U.fmtMoney(delay, cur) + ' per week' + (a.period === '/yr' ? ' (' + U.fmtMoney(a.impact, cur) + '/yr ÷ 52)' : ' (recent daily loss × 7)') } });
    }
    return acts;
  };

  /* ======================================================================
     Closed loop (SPEC §12.4): did an action or event on a segment change the target?
     (a) Difference-in-differences on the daily log ratio treated / control, Newey–West SE (lag 7).
     (b) Synthetic control (Abadie, Diamond & Hainmueller 2010) with an in-space placebo p-value.
     ====================================================================== */
  const measure = {};
  hooks.measure = (state) => measure.auto(state);
  // Euclidean projection onto the probability simplex (Duchi, Shalev-Shwartz, Singer & Chandra 2008).
  measure.simplex = function (v) {
    const u = Array.from(v).sort((a, b) => b - a);
    let cs = 0, th = 0;
    for (let j = 0; j < u.length; j++) { cs += u[j]; const t = (cs - 1) / (j + 1); if (u[j] - t > 0) th = t; }
    return Float64Array.from(v, (x) => Math.max(0, x - th));
  };
  // min ||x1 − X0 w||² over the simplex, by accelerated projected gradient (FISTA, Beck & Teboulle 2009).
  measure.scWeights = function (x1, X0, iters = 600) {
    const J = X0.length, T = x1.length;
    if (J === 1) return Float64Array.of(1);
    const G = X0.map((a) => X0.map((b) => { let s = 0; for (let t = 0; t < T; t++) s += a[t] * b[t]; return s; }));
    const c = X0.map((a) => { let s = 0; for (let t = 0; t < T; t++) s += a[t] * x1[t]; return s; });
    let L = 0; for (let i = 0; i < J; i++) L = Math.max(L, U.sum(G[i].map(Math.abs))); L = 2 * L || 1; // Gershgorin bound on the Hessian
    let w = new Float64Array(J).fill(1 / J), z = w.slice(), tk = 1;
    for (let k = 0; k < iters; k++) {
      const g = new Float64Array(J);
      for (let i = 0; i < J; i++) { let s = -c[i]; for (let j = 0; j < J; j++) s += G[i][j] * z[j]; g[i] = 2 * s; }
      const wn = measure.simplex(Float64Array.from(z, (v, i) => v - g[i] / L)), tn = (1 + Math.sqrt(1 + 4 * tk * tk)) / 2;
      z = Float64Array.from(wn, (v, i) => v + ((tk - 1) / tn) * (v - w[i])); w = wn; tk = tn;
    }
    return w;
  };
  // Newey–West HAC standard errors with a Bartlett kernel.
  measure.neweyWest = function (X, y, lag = 7) {
    const fit = stats.ols(X, y), n = y.length, k = X[0].length, e = y.map((v, i) => v - U.sum(X[i].map((x, j) => x * fit.beta[j])));
    const S = U.range(k).map(() => new Float64Array(k));
    for (let l = 0; l <= lag; l++) {
      const wl = l === 0 ? 1 : 1 - l / (lag + 1);
      for (let t = l; t < n; t++) for (let a = 0; a < k; a++) for (let b = 0; b < k; b++) {
        const v = e[t] * e[t - l] * X[t][a] * X[t - l][b] * wl; S[a][b] += v; if (l) S[b][a] += v;
      }
    }
    const XtX = U.range(k).map((a) => U.range(k).map((b) => U.sum(X.map((r) => r[a] * r[b])))), B = stats.invert(XtX);
    const V = B.map((r) => U.range(k).map((b) => U.sum(r.map((v, j) => v * U.sum(U.range(k).map((m) => S[j][m] * B[m][b]))))));
    return { beta: fit.beta, se: V.map((r, i) => Math.sqrt(Math.max(0, r[i]))), resid: e };
  };
  measure.run = function (state, opts = {}) {
    const F = state.facts, cfg = state.config;
    if (!F || !opts.keys || !opts.date) return { ok: false, reason: 'Needs segment keys and a start date.' };
    const t0 = F.dates.indexOf(opts.date);
    if (t0 < 0) return { ok: false, reason: 'The date ' + opts.date + ' is outside the data.' };
    const kv = Object.entries(opts.keys).map(([d, v]) => [d, F.dims[d] ? F.levels[d].indexOf(String(v)) : -2]);
    if (kv.some(([, c]) => c < 0)) return { ok: false, reason: 'Unknown segment ' + keyStr(opts.keys) + '.' };
    const nPost = Math.floor((F.nDays - t0) / 7), nPre = Math.min(opts.preWeeks || 52, Math.floor(t0 / 7));
    if (nPre < 8 || nPost < 2) return { ok: false, reason: 'Needs at least 8 weeks before and 2 weeks after ' + opts.date + ' (have ' + nPre + ' and ' + nPost + ').' };
    const unitDims = (opts.unitDims || cfg.pairs || cfg.dims).filter((d) => F.dims[d]);
    const d0 = t0 - 7 * nPre, nW = nPre + nPost, d1 = t0 + 7 * nPost - 1;
    // weekly series: treated total, control total (daily, for DiD) and one series per control unit
    const tre = new Float64Array(nW), daysT = new Float64Array(d1 - d0 + 1), daysC = new Float64Array(d1 - d0 + 1), units = new Map(), touched = new Set();
    for (let i = 0; i < F.N; i++) {
      const dd = F.day[i]; if (dd < d0 || dd > d1) continue;
      const w = Math.floor((dd - d0) / 7), isT = kv.every(([d, c]) => F.dims[d][i] === c), key = unitDims.map((d) => F.dims[d][i]).join('|');
      if (isT) { tre[w] += F.y[i]; daysT[dd - d0] += F.y[i]; touched.add(key); continue; }
      daysC[dd - d0] += F.y[i];
      let s = units.get(key); if (!s) units.set(key, (s = new Float64Array(nW))); s[w] += F.y[i];
    }
    // control units: cells untouched by the treated segment, active in every pre week
    const ctrl = [...units.entries()].filter(([k, s]) => !touched.has(k) && s.slice(0, nPre).every((v) => v > 0))
      .sort((a, b) => U.sum(b[1]) - U.sum(a[1])).slice(0, opts.maxUnits || 60);
    if (ctrl.length < 2 || !(U.sum(tre.slice(0, nPre)) > 0)) return { ok: false, reason: 'Not enough control units untouched by ' + keyStr(opts.keys) + '.' };
    const idx = (s) => { const m = U.mean(s.slice(0, nPre)); return Float64Array.from(s, (v) => v / m); }; // index each series to its pre-period mean
    const x1 = idx(tre), X = ctrl.map(([, s]) => idx(s)), names = ctrl.map(([k]) => k.split('|').map((c, j) => F.levels[unitDims[j]][+c]).join(' · '));
    const fitSC = (y, Xs) => {
      const w = measure.scWeights(y.slice(0, nPre), Xs.map((s) => s.slice(0, nPre)));
      const syn = Float64Array.from(y, (_, t) => U.sum(Xs.map((s, j) => s[t] * w[j])));
      const rm = (a, b) => Math.sqrt(U.mean(U.range(b - a).map((k) => (y[a + k] - syn[a + k]) ** 2)));
      const pre = rm(0, nPre), post = rm(nPre, nW);
      return { w, syn, pre, post, ratio: post / Math.max(pre, 1e-9), effect: U.sum(y.slice(nPre)) / U.sum(syn.slice(nPre)) - 1 };
    };
    const sc = fitSC(x1, X);
    // in-space placebos: each control unit in turn as if treated, synthesised from the others
    const plac = X.map((s, j) => { const r = fitSC(s, X.filter((_, k) => k !== j)); return { unit: names[j], ratio: r.ratio, effect: r.effect, gap: Float64Array.from(s, (v, t) => v - r.syn[t]) }; });
    const pSC = (1 + plac.filter((p) => p.ratio >= sc.ratio).length) / (1 + plac.length);
    // DiD on the daily log ratio (seasonality common to both sides cancels)
    const rows = [], yv = [];
    for (let k = 0; k < daysT.length; k++) if (daysT[k] > 0 && daysC[k] > 0) { rows.push([1, d0 + k >= t0 ? 1 : 0]); yv.push(Math.log(daysT[k] / daysC[k])); }
    const nw = measure.neweyWest(rows, yv, 7), b = nw.beta[1], se = nw.se[1], pDiD = U.pval(b / se);
    const intended = opts.intended === undefined || opts.intended === null ? null : Math.sign(opts.intended);
    const agree = Math.sign(b) === Math.sign(sc.effect);
    // success needs both methods: DiD significant (Newey–West p < 0.05) and the effect outside the placebo noise (p ≤ 0.1)
    const placeboOk = pSC <= 0.1 || plac.length < 9, signif = agree && pDiD < 0.05 && placeboOk;
    const success = intended === null ? null : signif && Math.sign(b) === intended;
    const weights = names.map((u, j) => ({ unit: u, w: sc.w[j] })).filter((x) => x.w > 0.005).sort((a, c) => c.w - a.w);
    const weeks = U.range(nW).map((w) => F.dates[d0 + 7 * w]);
    return {
      ok: true, keys: opts.keys, label: keyStr(opts.keys), date: opts.date, unitDims, nPre, nPost, weeks, preStart: F.dates[d0], postEnd: F.dates[d1],
      did: { effect: Math.exp(b) - 1, ci: [Math.exp(b - 1.96 * se) - 1, Math.exp(b + 1.96 * se) - 1], beta: b, se, p: pDiD, n: yv.length, lag: 7 },
      sc: { effect: sc.effect, weights, preRMSPE: sc.pre, postRMSPE: sc.post, ratio: sc.ratio, p: pSC, placebos: plac.length, treated: Array.from(x1), synthetic: Array.from(sc.syn) },
      placebos: plac.map((p) => ({ unit: p.unit, ratio: p.ratio, effect: p.effect, gap: Array.from(p.gap) })),
      intended, agree, significant: signif, success,
      sentence: keyStr(opts.keys) + ' after ' + opts.date + ': synthetic control ' + U.fmtPct(sc.effect) + ' (placebo p = ' + pSC.toFixed(3) + ', ' + plac.length + ' placebos); difference-in-differences ' + U.fmtPct(Math.exp(b) - 1) + ' (95% CI ' + U.fmtPct(Math.exp(b - 1.96 * se) - 1) + ' to ' + U.fmtPct(Math.exp(b + 1.96 * se) - 1) + ', Newey–West p ' + (pDiD < 0.001 ? '< 0.001' : '= ' + pDiD.toFixed(3)) + ').' + (!agree ? ' The two methods disagree on the sign, so treat the effect as unproven.' : pDiD < 0.05 && !placeboOk ? ' Difference-in-differences is significant, but ' + plac.filter((x) => x.ratio >= sc.ratio).length + ' of ' + plac.length + ' placebo cells moved as much relative to their fit, so the effect is within normal variation.' : ''),
    };
  };
  // Default measurement for the run: the strongest verified top-level break, else the largest verified incident that can be measured.
  measure.auto = function (state) {
    const b = (state.breaks ? state.breaks.items : []).filter((x) => x.verdict && x.verdict.status === 'verified' && !x.nestedIn).sort((p, q) => Math.abs(q.atRisk) - Math.abs(p.atRisk))[0];
    if (b) return measure.run(state, { keys: { [b.dim]: b.value }, date: b.date, intended: Math.sign(b.delta) });
    const inc = (state.anomalies ? state.anomalies.incidents : []).filter((i) => i.verdict && i.verdict.status === 'verified' && Object.keys(i.keys).length).sort((p, q) => Math.abs(q.impact) - Math.abs(p.impact));
    for (const i of inc.slice(0, 5)) { const r = measure.run(state, { keys: i.keys, date: i.startDate, intended: i.dir }); if (r.ok) return r; }
    return { ok: false, reason: 'No verified break or incident has 8 weeks of history and 2 weeks of follow-up to measure.' };
  };

  /* Decision log: what was decided, on what evidence, by whom, and the measured outcome. Plain JSON, kept in memory. */
  const decisions = {};
  decisions.create = () => ({ app: 'AXIOM', version: 1, entries: [] });
  decisions.add = function (log, state, action, opts = {}) {
    const m = opts.measure || action.measure || null;
    const e = { id: 'D' + (log.entries.length + 1), actionId: action.id, title: String(action.title), kind: action.kind, agent: action.agent || AGENT_OF[action.kind] || 'strategist',
      owner: String(action.owner), evidence: (action.evidence || []).slice(), formula: String(action.formula || ''), value: action.impact, period: action.period,
      decidedBy: String(opts.decidedBy || 'analyst').slice(0, 80), decidedOn: opts.decidedOn || state.daily.dates[state.daily.n - 1], note: String(opts.note || '').slice(0, 500),
      measure: m ? { keys: Object.assign({}, m.keys), date: m.date || null, intended: m.intended === undefined ? null : m.intended } : null, outcome: null, dataset: state.dataset ? state.dataset.name : '' };
    log.entries.push(e);
    return e;
  };
  // Measure a logged decision and update the recommending agent's trust: success when the effect has the intended sign with p < 0.05.
  decisions.measure = function (log, state, id, opts = {}) {
    const e = log.entries.find((x) => x.id === id);
    if (!e) return { ok: false, reason: 'No decision ' + id + '.' };
    const m = Object.assign({}, e.measure || {}, opts);
    const r = measure.run(state, { keys: m.keys, date: m.date, intended: m.intended });
    if (!r.ok) { e.outcome = { ok: false, reason: r.reason }; return e.outcome; }
    e.measure = { keys: m.keys, date: m.date, intended: m.intended };
    e.outcome = { ok: true, did: r.did.effect, didP: r.did.p, sc: r.sc.effect, scP: r.sc.p, success: r.success, sentence: r.sentence, measuredOn: state.daily.dates[state.daily.n - 1] };
    const ag = (state.agents || []).find((a) => a.id === e.agent);
    if (ag && r.success !== null) {
      const t = { a: ag.trust.a + (r.success ? 1 : 0), b: ag.trust.b + (r.success ? 0 : 1) };
      e.outcome.trustBefore = ag.trust.mean; ag.trust = trustOf(t); e.outcome.trustAfter = ag.trust.mean;
    }
    return e.outcome;
  };
  decisions.toJSON = (log) => JSON.stringify(log, null, 2);
  // Import: parse, keep only known fields with the right types (the file is user input).
  decisions.fromJSON = function (text) {
    let o; try { o = JSON.parse(text); } catch (err) { return { ok: false, reason: 'Not valid JSON.' }; }
    if (!o || o.app !== 'AXIOM' || !Array.isArray(o.entries)) return { ok: false, reason: 'Not an AXIOM decision log.' };
    const str = (v, n) => (v === null || v === undefined ? '' : String(v)).slice(0, n), num = (v) => (typeof v === 'number' && isFinite(v) ? v : null);
    const entries = o.entries.slice(0, 500).map((e, k) => ({
      id: 'D' + (k + 1), actionId: str(e.actionId, 20), title: str(e.title, 300), kind: str(e.kind, 30), agent: str(e.agent, 30), owner: str(e.owner, 80),
      evidence: Array.isArray(e.evidence) ? e.evidence.slice(0, 50).map((x) => str(x, 80)) : [], formula: str(e.formula, 1000), value: num(e.value), period: str(e.period, 10),
      decidedBy: str(e.decidedBy, 80), decidedOn: /^\d{4}-\d{2}-\d{2}$/.test(e.decidedOn) ? e.decidedOn : '', note: str(e.note, 500), dataset: str(e.dataset, 80),
      measure: e.measure && typeof e.measure.keys === 'object' && e.measure.keys ? { keys: Object.fromEntries(Object.entries(e.measure.keys).slice(0, 4).map(([a, b]) => [str(a, 60), str(b, 120)])), date: /^\d{4}-\d{2}-\d{2}$/.test(e.measure.date) ? e.measure.date : null, intended: [1, -1].includes(e.measure.intended) ? e.measure.intended : null } : null,
      outcome: e.outcome && typeof e.outcome === 'object' ? { ok: !!e.outcome.ok, did: num(e.outcome.did), didP: num(e.outcome.didP), sc: num(e.outcome.sc), scP: num(e.outcome.scP), success: typeof e.outcome.success === 'boolean' ? e.outcome.success : null, sentence: str(e.outcome.sentence, 600), reason: str(e.outcome.reason, 300), measuredOn: str(e.outcome.measuredOn, 10) } : null,
    }));
    return { ok: true, log: { app: 'AXIOM', version: 1, entries } };
  };
  /* ======================================================================
     Lineage, data contracts, reconciliation, run IDs (SPEC §12.5)
     ====================================================================== */
  const health = {};
  const C_ = (type, o) => Object.assign({ type, required: false, min: null, max: null, maxNull: 0.05 }, o || {});
  health.CONTRACTS = {
    retail: { maxAgeDays: null, columns: {
      date: C_('date', { required: true, maxNull: 0 }), store: C_('text', { required: true, maxNull: 0 }), region: C_('text', { required: true, maxNull: 0 }), category: C_('text', { required: true, maxNull: 0 }),
      units: C_('number', { required: true, min: 0, maxNull: 0.01 }), price: C_('number', { required: true, min: 0.01, maxNull: 0.01 }), revenue: C_('number', { required: true, min: 0, maxNull: 0 }),
      cost: C_('number', { min: 0, maxNull: 0.01 }), gross_profit: C_('number', { maxNull: 0.01 }), marketing_spend: C_('number', { min: 0, maxNull: 0.01 }), promo: C_('number', { min: 0, max: 1 }),
      temperature: C_('number', { min: -40, max: 50, maxNull: 0.02 }), stockout: C_('number', { min: 0, max: 1 }), manager_email: C_('text'), manager_phone: C_('text') } },
    bank: { maxAgeDays: null, columns: {
      date: C_('date', { required: true, maxNull: 0 }), hour: C_('number', { required: true, min: 0, max: 23, maxNull: 0 }), account_id: C_('text', { required: true, maxNull: 0 }),
      merchant_category: C_('text', { required: true, maxNull: 0 }), channel: C_('text', { required: true, maxNull: 0 }), country: C_('text', { required: true, maxNull: 0.01 }),
      amount: C_('number', { required: true, min: 0, maxNull: 0 }), card_number: C_('text'), customer_email: C_('text') } },
  };
  // Inferred contract for an upload: observed types, the time and target required, non-negative where the data is.
  health.inferContract = function (rows, cfg) {
    const cols = Object.keys(rows[0] || {}).filter((c) => c[0] !== '_'), out = {};
    for (const c of cols) {
      const v = rows.map((r) => r[c]), nn = v.filter((x) => !isBlank(x)), num = nn.length && nn.every((x) => typeof x === 'number');
      const nullSh = 1 - nn.length / Math.max(1, v.length), req = c === cfg.time || c === cfg.target;
      out[c] = C_(c === cfg.time ? 'date' : num ? 'number' : 'text', { required: req, min: num && nn.every((x) => x >= 0) ? 0 : null, maxNull: req ? 0 : Math.max(0.05, Math.ceil(nullSh * 100) / 100) });
    }
    return { maxAgeDays: null, columns: out, inferred: true };
  };
  // Imported contract file: keep known fields with the right types (the file is user input).
  health.parseContract = function (text) {
    let o; try { o = JSON.parse(text); } catch (e) { return { ok: false, reason: 'Not valid JSON.' }; }
    const k = o && o.app === 'AXIOM' && o.contract ? o.contract : null;
    if (!k || typeof k.columns !== 'object' || !k.columns) return { ok: false, reason: 'Not an AXIOM data contract.' };
    const num = (v) => (typeof v === 'number' && isFinite(v) ? v : null), cols = {};
    for (const [c, v] of Object.entries(k.columns).slice(0, 500)) {
      if (!v || typeof v !== 'object') continue;
      cols[String(c).slice(0, 120)] = C_(['number', 'date', 'text'].includes(v.type) ? v.type : 'text', { required: v.required === true, min: num(v.min), max: num(v.max), maxNull: num(v.maxNull) === null ? 0.05 : U.clamp(v.maxNull, 0, 1) });
    }
    return { ok: true, contract: { maxAgeDays: num(k.maxAgeDays), columns: cols } };
  };
  // Contract checks on the input rows (after PII masking, before cleaning). Status: ok / warn / bad.
  health.check = function (rows, cfg, contract, quality, opts = {}) {
    const N = Math.max(1, rows.length), cols = Object.keys(rows[0] || {}).filter((c) => c[0] !== '_'), res = {};
    const worst = (a, b) => (a === 'bad' || b === 'bad' ? 'bad' : a === 'warn' || b === 'warn' ? 'warn' : 'ok');
    for (const [c, k] of Object.entries(contract.columns)) {
      const checks = [];
      if (!cols.includes(c)) { if (k.required) checks.push({ name: 'present', status: 'bad', text: 'required column missing' }); else continue; }
      else {
        let nul = 0, oor = 0, bad = 0;
        for (const r of rows) {
          const x = r[c];
          if (isBlank(x)) { nul++; continue; }
          if (k.type === 'number') { if (typeof x !== 'number' || !isFinite(x)) { bad++; continue; } if ((k.min !== null && x < k.min) || (k.max !== null && x > k.max)) oor++; }
          else if (k.type === 'date' && !isFinite(U.parseDate(x))) bad++;
        }
        const ns = nul / N, os = oor / N, bs = bad / N;
        checks.push({ name: 'nulls', value: ns, limit: k.maxNull, status: ns > k.maxNull ? 'bad' : k.maxNull > 0 && ns > k.maxNull / 2 ? 'warn' : 'ok', text: (ns * 100).toFixed(2) + '% blank (limit ' + (k.maxNull * 100).toFixed(1) + '%)' });
        if (k.type !== 'text') checks.push({ name: 'type', value: bs, status: bs > 0.01 ? 'bad' : bs > 0 ? 'warn' : 'ok', text: bad + ' value' + (bad === 1 ? '' : 's') + ' not a valid ' + k.type });
        if (k.min !== null || k.max !== null) checks.push({ name: 'range', value: os, status: os > 0.01 ? 'bad' : os > 0 ? 'warn' : 'ok', text: oor + ' value' + (oor === 1 ? '' : 's') + ' outside ' + (k.min !== null ? k.min : '−∞') + '…' + (k.max !== null ? k.max : '∞') });
      }
      res[c] = { contract: k, checks, status: checks.reduce((s, x) => worst(s, x.status), 'ok') };
    }
    const unknown = cols.filter((c) => !contract.columns[c]);
    const ds = quality.duplicates / N, table = [{ name: 'duplicates', value: ds, status: ds > 0.01 ? 'bad' : ds > 0.001 ? 'warn' : 'ok', text: quality.duplicates + ' exact duplicate rows (' + (ds * 100).toFixed(3) + '%; amber above 0.1%, red above 1%)' }];
    if (contract.maxAgeDays && opts.asOf) {
      const last = rows.reduce((m, r) => Math.max(m, U.parseDate(r[cfg.time]) || 0), 0), age = Math.round((U.parseDate(opts.asOf) - last) / DAY);
      table.push({ name: 'freshness', value: age, limit: contract.maxAgeDays, status: age > contract.maxAgeDays ? 'bad' : 'ok', text: 'latest row ' + age + ' days before ' + opts.asOf + ' (limit ' + contract.maxAgeDays + ')' });
    }
    if (unknown.length) table.push({ name: 'schema', status: 'warn', text: 'columns not in the contract: ' + unknown.join(', ') });
    const status = Object.values(res).map((r) => r.status).concat(table.map((t) => t.status)).reduce(worst, 'ok');
    return { columns: res, table, status, inferred: !!contract.inferred, contract };
  };
  // Columns each chart reads, for its health badge.
  health.columnsFor = function (state, id) {
    const c = state.config, base = [c.time, c.target], tbl = id.split('.')[0];
    const dims = c.dims || [], drv = c.drivers || [], mets = (c.metrics || []).filter((m) => m !== '__count'), ent = c.entity || [];
    if (/^(overview\.mesh|mesh\.|act\.scores)/.test(id)) return [];
    if (id === 'data.quality') return Object.keys(state.health ? state.health.columns : {});
    if (id === 'anomalies.iforest' || id === 'anomalies.scorecard') return (state.anomalies && state.anomalies.iforest ? state.anomalies.iforest.features.map((f) => f.replace(/^(log1p|freq) /, '')) : []).concat(c.time);
    const by = { overview: id === 'overview.map' ? base.concat(dims) : base, forecast: base.concat(drv), learning: base.concat(drv), anomalies: base.concat(dims, mets), drivers: base.concat(drv, dims, mets),
      segments: base.concat(ent, mets), decide: base.concat(drv, mets), tree: base.concat(mets, ent, dims), act: base.concat(dims) }[tbl] || base;
    return [...new Set(by)].filter(Boolean);
  };
  health.badge = function (state, id) {
    const H = state.health;
    if (!H) return null;
    const cols = health.columnsFor(state, id);
    if (!cols.length) return null;
    const issues = [], order = { ok: 0, warn: 1, bad: 2 };
    let st = H.table.reduce((s, t) => (order[t.status] > order[s] ? t.status : s), 'ok');
    H.table.filter((t) => t.status !== 'ok').forEach((t) => issues.push(t.text));
    for (const c of cols) { const r = H.columns[c]; if (!r) continue; if (order[r.status] > order[st]) st = r.status; r.checks.filter((x) => x.status !== 'ok').forEach((x) => issues.push(c + ': ' + x.text)); }
    if (state.reconciliation && !state.reconciliation.ok) { st = 'bad'; issues.unshift('not reconciled'); }
    return { status: st, cols, issues, label: st === 'ok' ? 'data ✓' : st === 'warn' ? 'data ! check' : 'data ✕ failing', title: (st === 'ok' ? 'All contract checks pass for ' : 'Contract issues in ') + cols.join(', ') + (issues.length ? ': ' + issues.join('; ') : '') };
  };
  // Reconciliation before publishing: rows, target sums, daily and dimension totals, optional control total.
  health.reconcile = function (q, daily, cfg) {
    const tgt = cfg.target, out = [], tol = (x) => 1e-9 * Math.max(1, Math.abs(x)), f = (x) => x.toLocaleString('en-US', { maximumFractionDigits: 2 });
    const add = (name, lhs, rhs, eps, txt) => out.push({ name, lhs, rhs, diff: lhs - rhs, tol: eps, ok: Math.abs(lhs - rhs) <= eps, text: txt });
    add('rows', q.rowsIn, q.rowsOut + q.duplicates + q.badTime + q.badTarget, 0, 'rows in ' + q.rowsIn + ' = rows out ' + q.rowsOut + ' + duplicates ' + q.duplicates + ' + invalid ' + (q.badTime + q.badTarget));
    add('target', q.sumIn - q.sumDuplicates - q.sumDropped, q.sumOut, tol(q.sumOut), 'Σ ' + tgt + ' raw ' + f(q.sumIn) + ' − duplicates ' + f(q.sumDuplicates) + ' − dropped ' + f(q.sumDropped) + ' = clean ' + f(q.sumOut));
    const sd = U.sum(daily.overall[tgt]);
    add('daily', sd, q.sumOut, tol(sd), 'Σ daily ' + tgt + ' = Σ clean rows');
    for (const d of cfg.dims) {
      const lv = daily.dims && daily.dims[d] ? Object.values(daily.dims[d]) : null;
      if (!lv) continue;
      const s = U.sum(lv.map((o) => U.sum(o[tgt] || [])));
      add('dim:' + d, s, sd, tol(sd), 'Σ over ' + lv.length + ' values of ' + d + ' = total');
    }
    const ct = cfg.controlTotal;
    if (typeof ct === 'number' && isFinite(ct) && ct > 0) add('control', q.sumOut, ct, 0.005 * ct, 'clean Σ ' + tgt + ' ' + f(q.sumOut) + ' vs control total ' + f(ct) + ' (±0.5%)');
    const bad = out.filter((x) => !x.ok);
    return { ok: !bad.length, checks: out, failed: bad.map((x) => x.name), text: bad.length ? 'Not reconciled: ' + bad.map((x) => x.text).join('; ') : 'Reconciled: ' + out.length + ' checks pass' };
  };
  // One definition per metric, shared by labels, tooltips and the lineage drawer.
  health.definitions = function (state) {
    const c = state.config, q = state.quality, cur = c.currency || 'USD', D = {};
    const clean = 'over rows after Sentinel deduplication (' + q.duplicates + ' removed) and median imputation of blank numerics';
    for (const m of [c.target].concat(c.metrics || [])) {
      if (m === '__count') { D[m] = { label: 'transactions', text: 'transactions: count of rows ' + clean + ', per day' }; continue; }
      D[m] = { label: m.replace(/_/g, ' '), text: m.replace(/_/g, ' ') + ': Σ ' + m + ' ' + clean + (/units|qty|count/.test(m) ? '' : ', ' + cur) };
    }
    if (state.decide && state.decide.context.kpi === 'contribution') D.contribution = { label: 'contribution', text: 'contribution: ' + c.target + ' − cost of goods (' + c.target + ' × (1 − gross margin of the last 28 days)) − ' + (state.decide.context.spend || 'spend') + ', ' + cur };
    D.wape = { label: 'forecast error (WAPE)', text: 'WAPE: Σ|actual − forecast| / Σ actual over the held-out fold B days' };
    return D;
  };
  // Canonical JSON (sorted keys) so equal configs hash equally.
  const canon = (v) => (Array.isArray(v) ? '[' + v.map(canon).join(',') + ']' : v && typeof v === 'object' ? '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}' : JSON.stringify(v === undefined ? null : v));
  health.inputHash = function (rows) { const cols = Object.keys(rows[0] || {}).filter((c) => c[0] !== '_'); return U.sha256(toCSV(rows, cols)); };
  health.runId = function (state) {
    const c = Object.assign({}, state.config); delete c.assumptions;
    return U.sha256([VERSION, state.inputHash, canon(c), canon(state.config.assumptions || {})].join('|'));
  };
  // Every assumption: value, default, unit, whether edited, and the figures that use it.
  const AS_META = {
    safetyStockDays: ['Safety stock', 'days', ['forecast']], carryingCost: ['Carrying cost', 'share of stock value per year', ['forecast']], analystHours: ['Analyst hours per cycle', 'hours', ['automation']],
    analystCost: ['Analyst cost', 'USD per hour', ['automation', 'fraud']], cyclesPerYear: ['Manual cycles per year', 'per year', ['automation']], segmentUplift: ['Segment uplift', 'share of segment revenue', ['segment']],
    recoveryRate: ['Fraud recovery rate', 'share', ['incident', 'fraud']], reviewMinutes: ['Review time per alert', 'minutes', ['fraud']], fraudLoss: ['Fraud loss rate', 'share', ['fraud']],
  };
  health.register = function (state) {
    const as = state.config.assumptions || {}, def = state.assumptionDefaults || {}, rows = [];
    const uses = (kinds) => (state.actions || []).filter((a) => kinds.includes(a.kind)).map((a) => 'action.' + a.id);
    for (const k of Object.keys(Object.assign({}, def, as))) {
      if (k === 'controllability') continue;
      const m = AS_META[k] || [k, '', []], v = as[k] === undefined ? def[k] : as[k];
      rows.push({ key: k, label: m[0], value: v, default: def[k] === undefined ? null : def[k], unit: m[1], edited: def[k] !== v, usedBy: uses(m[2]) });
    }
    const cd = Object.assign({}, insight.CONTROL), ce = as.controllability || {};
    for (const k of [...new Set((state.actions || []).map((a) => a.controlKey))]) {
      const v = ce[k] === undefined ? cd[k] : ce[k];
      rows.push({ key: 'controllability.' + k, label: 'Controllability: ' + (insight.CONTROL_LABEL[k] || k), value: v, default: cd[k], unit: '0–1', edited: v !== cd[k], usedBy: (state.actions || []).filter((a) => a.controlKey === k).map((a) => 'action.' + a.id) });
    }
    if (state.decide) rows.push({ key: 'monteCarlo.n', label: 'Monte Carlo draws', value: 10000, default: 10000, unit: 'draws', edited: false, usedBy: ['scenario.base', 'scenario.downside', 'scenario.upside'] });
    return rows;
  };
  // Lineage chains: source → cleaning → model → assumptions → formula and value, for every headline figure.
  health.lineage = function (state) {
    const c = state.config, q = state.quality, $ = (x) => U.fmtMoney(x, c.currency || 'USD'), tgt = c.target, d = state.daily, fc = state.forecast;
    const src = { stage: 'source', agent: 'Conductor', text: state.dataset.name + ': ' + state.dataset.nRows.toLocaleString('en-US') + ' rows' + (state.dataset.synthetic ? ' (synthetic)' : '') + '; input SHA-256 ' + state.inputHash.slice(0, 16) + '…' };
    const clean = [
      { stage: 'clean', agent: 'Guardian', text: state.pii && state.pii.columns.length ? 'masked ' + state.pii.columns.map((p) => p.column).join(', ') : 'no PII columns found' },
      { stage: 'clean', agent: 'Sentinel', text: 'removed ' + q.duplicates + ' duplicate rows, dropped ' + (q.badTime + q.badTarget) + ' invalid rows, imputed ' + U.sum(Object.values(q.imputed).map((x) => x.count)) + ' blanks; ' + q.rowsOut.toLocaleString('en-US') + ' rows out' },
      { stage: 'clean', agent: 'Profiler', text: 'aggregated to ' + d.n + ' days (' + d.dates[0] + ' → ' + d.dates[d.n - 1] + ')' },
    ];
    if (state.reconciliation) clean.push({ stage: 'check', agent: 'Sentinel', text: state.reconciliation.text });
    const def = state.definitions || {}, L = {};
    const chain = (model, assumptions, formula, value) => [src].concat(clean, model ? [Object.assign({ stage: 'model' }, model)] : [], assumptions && assumptions.length ? [{ stage: 'assumptions', agent: 'Strategist', text: assumptions.join('; ') }] : [], [{ stage: 'formula', agent: model ? model.agent : 'Profiler', text: formula, value }]);
    const y = d.overall[tgt], l28 = U.sum(y.slice(-28)), p28 = U.sum(y.slice(-56, -28));
    L['kpi.last28'] = chain(null, null, (def[tgt] ? def[tgt].text : tgt) + '; last 28 days ' + d.dates[d.n - 28] + '…' + d.dates[d.n - 1] + ' = ' + $(l28) + ' (' + U.fmtPct(p28 ? l28 / p28 - 1 : 0) + ' vs prior 28)', l28);
    if (fc) {
      L['kpi.forecast'] = chain({ agent: 'Oracle', text: 'ensemble of ' + fc.models.length + ' models (' + fc.models.map((m) => m.name).join(', ') + ') with fixed-share Hedge weights; split-conformal 90% band' }, null, 'Σ next ' + fc.h + ' days of the ensemble forecast = ' + $(fc.future.total) + ' (90% range ' + $(fc.future.totalLo) + '–' + $(fc.future.totalHi) + ')', fc.future.total);
      L['kpi.error'] = chain({ agent: 'Oracle', text: 'backtest: weights fitted on fold A, scored on the held-out fold B' }, null, (def.wape ? def.wape.text : 'WAPE') + ' = ' + (fc.ensemble.wapeB * 100).toFixed(2) + '% (seasonal naive ' + (fc.ensemble.naiveWapeB * 100).toFixed(2) + '%)', fc.ensemble.wapeB);
    }
    const ver = state.anomalies ? state.anomalies.incidents.filter((i) => i.verdict.status === 'verified') : [];
    if (state.anomalies) L['kpi.incidents'] = chain({ agent: 'Hawk', text: 'robust z on weekday-median baselines, threshold z ≥ ' + state.anomalies.threshold.toFixed(2) + '; merged into incidents' }, ['Critic materiality: ≥ 15% deviation and ≥ 0.02% of the metric total'], ver.length + ' of ' + state.anomalies.incidents.length + ' incidents verified by the Critic', ver.length);
    const AGN = (id) => { const a = (state.agents || []).find((x) => x.id === id); return a ? a.name : id; };
    const reg = state.register || [];
    for (const a of state.actions || []) {
      const used = reg.filter((r) => r.usedBy.includes('action.' + a.id)).map((r) => r.label + ' = ' + r.value + (r.unit ? ' ' + r.unit : '') + (r.edited ? ' (edited; default ' + r.default + ')' : ''));
      L['action.' + a.id] = chain({ agent: AGN(a.agent), text: (a.card ? a.card.finding : a.title) + (a.evidence.length ? ' [evidence ' + a.evidence.slice(0, 4).join(', ') + (a.evidence.length > 4 ? ', …' : '') + ']' : '') }, used, a.formula + ' → ' + a.impactLabel + '; score ' + a.scoreFormula + ' = ' + $(a.score), a.impact);
    }
    if (state.impact) L['kpi.value'] = chain({ agent: 'Strategist', text: (state.actions || []).length + ' valued actions' }, reg.filter((r) => r.usedBy.some((u) => u.startsWith('action.')) && !r.key.startsWith('controllability')).map((r) => r.label + ' = ' + r.value + (r.unit ? ' ' + r.unit : '')), 'Σ action values = ' + $(state.impact.total) + ' (' + $(state.impact.annual) + '/yr recurring + ' + $(state.impact.oneOff) + ' one-off)', state.impact.total);
    if (state.decide) {
      const dc = state.decide, cx = dc.context;
      dc.scenarios.forEach((s, k) => {
        const id = 'scenario.' + ['base', 'downside', 'upside'][k];
        L[id] = chain({ agent: 'Strategist', text: 'Oracle forecast × Π(1 + driver change)^β from Lens' + (cx.margin !== null ? '; gross margin ' + (cx.margin * 100).toFixed(1) + '%' : '') + '; Monte Carlo 10,000 draws, seed ' + dc.seed + ', residuals resampled in 7-day blocks' }, [s.note], (def[cx.kpi] ? def[cx.kpi].text : cx.kpi) + ' = ' + $(s.det.kpi) + ' (MC 90% ' + $(s.mc.kpi.p5) + '–' + $(s.mc.kpi.p95) + ')', s.det.kpi);
      });
    }
    if (state.tree && state.tree.analyses.prior) {
      const t = state.tree.analyses.prior;
      L['tree.root'] = chain({ agent: 'Lens', text: 'LMDI-I (Ang 2004) on ' + t.chain.join(' × ') + ' over a facts table of ' + q.rowsOut.toLocaleString('en-US') + ' rows' }, null, tgt + ' ' + t.dates.cmp.join('…') + ' → ' + t.dates.cur.join('…') + ': ' + $(t.totals.cmp.t) + ' → ' + $(t.totals.cur.t) + ' (Δ ' + $(t.delta) + ')', t.delta);
    }
    return L;
  };
  // Recompute everything that depends on assumptions (used by run and reprice).
  health.refresh = function (state) {
    state.register = health.register(state);
    state.definitions = health.definitions(state);
    state.lineage = health.lineage(state);
    state.runId = health.runId(state);
    return state;
  };
  return {
    VERSION, U, data, parseCSV, toCSV, inferSchema, applySchema, datasetFromCSV,
    run, stream, ask, reprice, whatif, decide, tree, geo3d, insight, measure, decisions, health, agents, strategist, narrator, CHART_IDS, critic,
    stats, Bus, AGENT_LIST, trustOf, makeAudit, verifyAudit, detectPII, aggregateDaily,
    _agents: { guardianRun, sentinelRun, profilerRun, oracleRun, tectonicRun, hawkPrepare, hawkFlags, hawkIncidents, hawkIForest, ruleBaseline, prf, lensFit, lensAttribution, lensROI, cartographerRun, whatifCalc, seriesAt, lensExplain },
  };
});
