/* AXIOM UI — routing, views, charts, Ask box, role switch. All analytics come from engine.js (window.AXIOM). */
(function () {
  'use strict';
  const A = window.AXIOM, U = A.U;
  const $ = (id) => document.getElementById(id);
  // Every data-derived string goes through esc() before it touches innerHTML / SVG.
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (s) => String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, (c) => ESC[c]);
  const S = { key: 'retail', ds: null, st: null, upload: null, replay: null, error: null };
  const reduced = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- formatting ---------- */
  const cur = () => (S.st ? S.st.config.currency : 'USD');
  const money = (x) => U.fmtMoney(x, cur());
  const pct = (x, d = 1) => U.fmtPct(x, d);
  const pctAbs = (x, d = 1) => (x * 100).toFixed(d) + '%';
  const num = (x, d = 0) => (Math.abs(x) >= 1000 ? Math.round(x).toLocaleString('en-US') : Number(x).toFixed(d));
  const metricFmt = (m) => (m === '__count' || m === 'units' ? (v) => U.fmtNum(v) : money);
  const shortDate = (s) => { const d = new Date(U.parseDate(s)); return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) + (d.getUTCMonth() === 0 ? ' ’' + String(d.getUTCFullYear()).slice(2) : ''); };
  const statusBadge = (v) => {
    if (!v) return '';
    const c = v.status === 'verified' ? 'ok' : v.status === 'rejected' ? 'bad' : 'warn';
    const icon = v.status === 'verified' ? '✓' : v.status === 'rejected' ? '✕' : '!';
    return '<span class="badge ' + c + '">' + icon + ' ' + esc(v.status) + '</span>';
  };

  /* ---------- tooltip ---------- */
  const tip = () => $('tip');
  function showTip(html, x, y) {
    const t = tip(); t.innerHTML = html; t.style.display = 'block';
    const w = t.offsetWidth, h = t.offsetHeight;
    let left = x + 14, top = y + 14;
    if (left + w > window.innerWidth - 8) left = x - w - 14;
    if (top + h > window.innerHeight - 8) top = y - h - 14;
    t.style.left = Math.max(8, left) + 'px'; t.style.top = Math.max(8, top) + 'px';
  }
  const hideTip = () => { tip().style.display = 'none'; };

  /* ---------- chart framework: SVG at real pixel size, redrawn by ResizeObserver ---------- */
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver((es) => es.forEach((e) => e.target.__render && e.target.__render())) : null;
  function mount(el, draw) {
    if (!el) return;
    el.__render = () => { const w = Math.floor(el.clientWidth); if (w < 40 || w === el.__w) return; el.__w = w; draw(el, w); };
    if (ro) ro.observe(el);
    el.__render();
  }
  function niceTicks(lo, hi, n = 4) {
    if (!(hi > lo)) { hi = lo + 1; }
    const span = hi - lo, step0 = span / n, mag = Math.pow(10, Math.floor(Math.log10(step0)));
    const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => s >= step0) || 10 * mag;
    const t = []; for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) t.push(+v.toFixed(10));
    return t;
  }
  const axisFmt = (fmt) => (v) => { const s = fmt(v); return s.replace(/\.0+(?=[kMB%])/, ''); };
  const STY = { ink: 'stroke:var(--ink)', accent: 'stroke:var(--accent)', context: 'stroke:var(--context)' };
  const FILL = { ink: 'var(--ink)', accent: 'var(--accent)', context: 'var(--context)' };
  const SERIES = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)', 'var(--s5)'];

  /* Line chart: dates on x; series {name, values (aligned to dates, null = gap), style, dash, width, label};
     band {lo, hi} aligned to dates; markers [{i, label, value}]; vlines [{i, label}]. Crosshair + tooltip. */
  function lineChart(el, o) {
    mount(el, (el, W) => {
      const H = o.height || 260, narrow = W < 520;
      const m = { l: narrow ? 46 : 58, r: o.noLabels ? 12 : (narrow ? 64 : 100), t: 14, b: 30 };
      const n = o.dates.length, iw = Math.max(10, W - m.l - m.r), ih = H - m.t - m.b;
      const vals = [];
      o.series.forEach((s) => s.values.forEach((v) => { if (v !== null && isFinite(v)) vals.push(v); }));
      if (o.band) { o.band.lo.forEach((v) => v !== null && isFinite(v) && vals.push(v)); o.band.hi.forEach((v) => v !== null && isFinite(v) && vals.push(v)); }
      let lo = o.yMin !== undefined ? o.yMin : Math.min(...vals), hi = o.yMax !== undefined ? o.yMax : Math.max(...vals);
      if (o.zero) lo = Math.min(0, lo);
      const pad = (hi - lo) * 0.06 || 1; if (o.yMin === undefined && !o.zero) lo -= pad; hi += pad;
      const ticks = niceTicks(lo, hi, narrow ? 3 : 4);
      lo = Math.min(lo, ticks[0]); hi = Math.max(hi, ticks[ticks.length - 1]);
      const x = (i) => m.l + (n <= 1 ? 0 : (i / (n - 1)) * iw), y = (v) => m.t + ih - ((v - lo) / (hi - lo)) * ih;
      const yf = axisFmt(o.yFmt || ((v) => U.fmtNum(v)));
      let svg = '<svg width="' + W + '" height="' + H + '" role="img" aria-label="' + esc(o.aria || 'line chart') + '">';
      svg += '<g class="grid">' + ticks.map((t) => '<line x1="' + m.l + '" x2="' + (m.l + iw) + '" y1="' + y(t).toFixed(1) + '" y2="' + y(t).toFixed(1) + '"/>').join('') + '</g>';
      svg += ticks.map((t) => '<text x="' + (m.l - 6) + '" y="' + (y(t) + 4).toFixed(1) + '" text-anchor="end">' + esc(yf(t)) + '</text>').join('');
      const nx = Math.max(2, Math.min(narrow ? 3 : 6, n));
      for (let k = 0; k < nx; k++) { const i = Math.round((k / (nx - 1)) * (n - 1)); svg += '<text x="' + x(i).toFixed(1) + '" y="' + (H - 8) + '" text-anchor="' + (k === 0 ? 'start' : k === nx - 1 ? 'end' : 'middle') + '">' + esc(shortDate(o.dates[i])) + '</text>'; }
      if (o.band) {
        let top = '', bot = '', on = false; const segs = [];
        for (let i = 0; i < n; i++) {
          const a = o.band.lo[i], b = o.band.hi[i];
          if (a === null || b === null || !isFinite(a) || !isFinite(b)) { if (on) { segs.push([top, bot]); top = ''; bot = ''; on = false; } continue; }
          top += (on ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(b).toFixed(1); bot = 'L' + x(i).toFixed(1) + ',' + y(a).toFixed(1) + bot; on = true;
        }
        if (on) segs.push([top, bot]);
        svg += segs.map(([t, b]) => '<path d="' + t + b + 'Z" style="fill:var(--band);stroke:none"/>').join('');
      }
      (o.vlines || []).forEach((v) => {
        svg += '<line x1="' + x(v.i).toFixed(1) + '" x2="' + x(v.i).toFixed(1) + '" y1="' + m.t + '" y2="' + (m.t + ih) + '" style="stroke:var(--ink);stroke-dasharray:4 4;stroke-width:1.5"/>';
        if (v.label) svg += '<text x="' + (x(v.i) + 4).toFixed(1) + '" y="' + (m.t + 12) + '" class="lbl-strong">' + esc(v.label) + '</text>';
      });
      const ends = [];
      o.series.forEach((s) => {
        let d = '', on = false, last = -1;
        s.values.forEach((v, i) => { if (v === null || !isFinite(v)) { on = false; return; } d += (on ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(v).toFixed(1); on = true; last = i; });
        const st = (s.color ? 'stroke:' + s.color : STY[s.style || 'ink']) + ';stroke-width:' + (s.width || 2) + ';fill:none;stroke-linejoin:round;stroke-linecap:round' + (s.dash ? ';stroke-dasharray:' + s.dash : '');
        svg += '<path d="' + d + '" style="' + st + '"/>';
        if (last >= 0 && s.label !== false && !o.noLabels) ends.push({ y: y(s.values[last]), x: x(last), text: s.label || s.name, strong: s.style === 'accent' || s.style === 'ink' });
      });
      // direct labels with simple collision nudging
      ends.sort((a, b) => a.y - b.y);
      for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 15) ends[i].y = ends[i - 1].y + 15;
      ends.forEach((e) => { svg += '<text x="' + (e.x + 6).toFixed(1) + '" y="' + (e.y + 4).toFixed(1) + '"' + (e.strong ? ' class="lbl-strong"' : '') + '>' + esc(e.text) + '</text>'; });
      (o.markers || []).forEach((mk) => { if (mk.value === null || !isFinite(mk.value)) return; svg += '<circle cx="' + x(mk.i).toFixed(1) + '" cy="' + y(mk.value).toFixed(1) + '" r="5" style="fill:var(--accent);stroke:var(--panel);stroke-width:2"/>'; });
      svg += '<line class="xh" x1="0" x2="0" y1="' + m.t + '" y2="' + (m.t + ih) + '" style="stroke:var(--ink-3);stroke-width:1;display:none"/>';
      svg += '<rect class="hit" x="' + m.l + '" y="' + m.t + '" width="' + iw + '" height="' + ih + '" style="fill:transparent"/></svg>';
      el.innerHTML = svg;
      const hit = el.querySelector('.hit'), xh = el.querySelector('.xh');
      const move = (ev) => {
        const r = el.getBoundingClientRect(), px = (ev.touches ? ev.touches[0].clientX : ev.clientX) - r.left;
        const i = Math.max(0, Math.min(n - 1, Math.round(((px - m.l) / iw) * (n - 1))));
        xh.setAttribute('x1', x(i)); xh.setAttribute('x2', x(i)); xh.style.display = '';
        let h = '<b>' + esc(o.dates[i]) + '</b>';
        o.series.forEach((s) => { const v = s.values[i]; if (v !== null && v !== undefined && isFinite(v)) h += '<br>' + esc(s.name) + ': ' + esc((o.tipFmt || o.yFmt || U.fmtNum)(v)); });
        if (o.band && o.band.lo[i] !== null && isFinite(o.band.lo[i])) h += '<br>90% band: ' + esc((o.tipFmt || o.yFmt || U.fmtNum)(o.band.lo[i])) + '–' + esc((o.tipFmt || o.yFmt || U.fmtNum)(o.band.hi[i]));
        (o.markers || []).filter((mk) => mk.i === i).forEach((mk) => { h += '<br>● ' + esc(mk.label); });
        (o.vlines || []).filter((v) => v.i === i).forEach((v) => { h += '<br>┆ ' + esc(v.label); });
        const pt = ev.touches ? ev.touches[0] : ev;
        showTip(h, pt.clientX, pt.clientY);
      };
      hit.addEventListener('mousemove', move); hit.addEventListener('touchstart', move, { passive: true }); hit.addEventListener('touchmove', move, { passive: true });
      hit.addEventListener('mouseleave', () => { xh.style.display = 'none'; hideTip(); });
    });
  }
  // HTML bar rows with % widths. rows: {label, value, display, cls ('acc'|'ink'|''), tick (0..1), title}
  function barRows(rows, max) {
    const mx = max || Math.max(...rows.map((r) => Math.abs(r.value)), 1e-9);
    return '<div class="rows">' + rows.map((r) => '<div class="row" title="' + esc(r.title || '') + '"><div>' + esc(r.label) + (r.sub ? '<div class="small muted">' + esc(r.sub) + '</div>' : '') + '</div><div class="track"><div class="fill ' + (r.cls || '') + '" style="width:' + Math.max(0.5, Math.min(100, (Math.abs(r.value) / mx) * 100)).toFixed(1) + '%"></div>' + (r.tick !== undefined ? '<div class="tick" style="left:calc(' + (r.tick * 100).toFixed(1) + '% - 1px)"></div>' : '') + '<span class="val">' + esc(r.display) + '</span></div></div>').join('') + '</div>';
  }
  function legend(items) { return '<div class="legend">' + items.map((it) => '<span class="' + (it.dot ? 'dot' : '') + '" style="--c:' + it.color + '">' + esc(it.label) + '</span>').join('') + '</div>'; }
  // generic hover tooltips for SVG marks carrying data-tip
  function bindTips(el) {
    el.querySelectorAll('[data-tip]').forEach((n) => {
      n.addEventListener('mousemove', (e) => showTip(n.getAttribute('data-tip').split('\n').map(esc).join('<br>'), e.clientX, e.clientY));
      n.addEventListener('mouseleave', hideTip);
      n.addEventListener('focus', () => { const r = n.getBoundingClientRect(); showTip(n.getAttribute('data-tip').split('\n').map(esc).join('<br>'), r.right, r.top); });
      n.addEventListener('blur', hideTip);
    });
  }

  /* Network graph of the mesh: Conductor centre, agents on a ring, edge width = messages. */
  function edgesOf(messages) {
    const e = {};
    messages.forEach((m) => { const to = m.to === '*' ? 'conductor' : m.to; if (to === m.from) return; const k = [m.from, to].sort().join('|'); e[k] = (e[k] || 0) + 1; });
    return e;
  }
  function meshGraph(el, st, opt = {}) {
    mount(el, (el, W) => {
      const H = opt.height || Math.min(460, Math.max(260, W * 0.7)), cx = W / 2, cy = H / 2, R = Math.min(W, H) / 2 - (W < 500 ? 34 : 46);
      const ag = st.agents, ring = ag.filter((a) => a.id !== 'conductor');
      const pos = { conductor: [cx, cy] };
      ring.forEach((a, i) => { const t = -Math.PI / 2 + (i / ring.length) * 2 * Math.PI; pos[a.id] = [cx + R * Math.cos(t), cy + R * Math.sin(t)]; });
      const E = edgesOf(st.messages), mx = Math.max(...Object.values(E), 1);
      let svg = '<svg width="' + W + '" height="' + H + '" role="img" aria-label="Agent mesh network graph">';
      Object.entries(E).forEach(([k, c]) => {
        const [a, b] = k.split('|'), p = pos[a], q = pos[b]; if (!p || !q) return;
        const crit = a === 'critic' || b === 'critic';
        svg += '<line data-edge="' + esc(k) + '" x1="' + p[0].toFixed(1) + '" y1="' + p[1].toFixed(1) + '" x2="' + q[0].toFixed(1) + '" y2="' + q[1].toFixed(1) + '" style="stroke:' + (crit ? 'var(--accent)' : 'var(--context)') + ';stroke-opacity:' + (crit ? 0.7 : 0.45) + ';stroke-width:' + (1 + 7 * c / mx).toFixed(1) + '" data-tip="' + esc(A.AGENT_LIST.find((x) => x[0] === a)[1] + ' ↔ ' + A.AGENT_LIST.find((x) => x[0] === b)[1] + '\n' + c + ' messages') + '"/>';
      });
      ag.forEach((a) => {
        const p = pos[a.id], crit = a.id === 'critic', cond = a.id === 'conductor', r = cond ? 26 : (W < 500 ? 15 : 19);
        svg += '<g data-node="' + esc(a.id) + '" tabindex="0" data-tip="' + esc(a.name + ' — ' + a.role + '\nsent ' + a.sent + ', received ' + a.received + '\ntrust ' + pctAbs(a.trust.mean, 0) + ' (90% ' + pctAbs(a.trust.lo, 0) + '–' + pctAbs(a.trust.hi, 0) + ')') + '">';
        svg += '<circle cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="' + r + '" style="fill:' + (crit ? 'var(--accent)' : cond ? 'var(--ink)' : 'var(--panel)') + ';stroke:' + (crit ? 'var(--accent)' : 'var(--ink)') + ';stroke-width:2"/>';
        // labels sit radially outside each node; Conductor's sits below the hub
        const ang = Math.atan2(p[1] - cy, p[0] - cx), c = Math.cos(ang), sn = Math.sin(ang);
        const lx = cond ? cx : p[0] + (r + 6) * c, ly = cond ? cy + r + 16 : p[1] + (r + 8) * sn + 4 + (sn > 0.5 ? 6 : sn < -0.5 ? -2 : 0);
        const anchor = cond || Math.abs(c) < 0.25 ? 'middle' : c > 0 ? 'start' : 'end';
        svg += '<text x="' + lx.toFixed(1) + '" y="' + ly.toFixed(1) + '" text-anchor="' + anchor + '" class="lbl-strong">' + esc(a.name) + '</text></g>';
      });
      svg += '<circle class="pulse" r="7" cx="0" cy="0" style="fill:var(--accent);stroke:var(--panel);stroke-width:2;display:none"/></svg>';
      el.innerHTML = svg; el.__pos = pos;
      bindTips(el);
    });
  }

  /* ---------- explanation strip and cards ---------- */
  function explain(id) {
    const e = S.st && S.st.narrative.explain[id];
    if (!e) return '';
    return '<div class="explain" data-explain="' + esc(id) + '"><div><b>What this shows:</b> ' + esc(e.what) + '</div><div><b>How to read it:</b> ' + esc(e.read) + '</div><div><b>So what:</b> ' + esc(e.sowhat) + '</div></div>';
  }
  function card(id, title, sub, body, cls) {
    return '<section class="card ' + (cls || '') + '"' + (id ? ' data-chart="' + esc(id) + '"' : '') + '><header><h2>' + esc(title) + '</h2>' + (sub ? '<span class="sub">' + sub + '</span>' : '') + '</header>' + body + (id ? explain(id) : '') + '</section>';
  }
  const synth = () => (S.st && S.st.dataset.synthetic ? '<span class="badge synthetic" title="Generated with injected incidents and known ground truth">Synthetic demo data</span> ' : '');
  const viewHead = (title, sub) => '<div style="display:flex;gap:.6rem;align-items:baseline;flex-wrap:wrap;margin-bottom:.75rem"><h1>' + esc(title) + '</h1>' + synth() + '<span class="muted small">' + esc(S.st.dataset.name) + ' · ' + S.st.dataset.nRows.toLocaleString('en-US') + ' rows' + (sub ? ' · ' + esc(sub) : '') + '</span></div>';

  /* ---------- Overview ---------- */
  function vOverview() {
    const st = S.st, cfg = st.config, fc = st.forecast, d = st.daily, tgt = cfg.target;
    const y = d.overall[tgt], l28 = U.sum(y.slice(-28)), p28 = U.sum(y.slice(-56, -28));
    const ver = st.anomalies.incidents.filter((i) => i.verdict.status === 'verified');
    const k = (lbl, val, note, cls) => '<div class="kpi ' + (cls || '') + '"><div class="lbl">' + esc(lbl) + '</div><div class="val num">' + esc(val) + '</div><div class="note">' + note + '</div></div>';
    let h = viewHead('Overview');
    h += '<p class="headline">' + esc(st.narrative.headline) + '</p>';
    h += '<div class="kpis">' +
      k(tgt + ' · last 28 days', money(l28), esc(pct(p28 ? l28 / p28 - 1 : 0) + ' vs prior 28 days')) +
      k('Forecast · next ' + fc.h + ' days', money(fc.future.total), esc('90% range ' + money(fc.future.totalLo) + '–' + money(fc.future.totalHi))) +
      k('Forecast error vs baseline', pctAbs(fc.ensemble.wapeB, 2), esc('naive ' + pctAbs(fc.ensemble.naiveWapeB, 2) + ' · ' + (fc.ensemble.beatsNaive ? (fc.ensemble.improvement * 100).toFixed(0) + '% better' : 'fallback: ' + fc.ensemble.fallback))) +
      k('Verified incidents', String(ver.length), esc('of ' + st.anomalies.incidents.length + ' raised · threshold z ≥ ' + st.anomalies.threshold.toFixed(2))) +
      k('Value identified', money(st.impact.total), esc(money(st.impact.annual) + '/yr + ' + money(st.impact.oneOff) + ' one-off')) + '</div>';
    const back = Math.min(d.n, 180);
    h += '<div class="grid" style="margin-top:1rem">';
    h += '<div class="span-8">' + card('overview.main', tgt + ': last ' + back + ' days and the next ' + fc.h + ' (' + money(fc.future.total) + ' forecast)', 'actual · forecast · 90% band', '<div class="chart" data-plot="main"></div>' + legend([{ label: 'Actual', color: 'var(--ink)' }, { label: 'Forecast', color: 'var(--accent)' }, { label: 'Verified incident', color: 'var(--accent)', dot: true }])) + '</div>';
    h += '<div class="span-4">' + card('overview.mesh', st.messages.length + ' messages between 11 agents + Conductor', '<a href="#mesh">open mesh →</a>', '<div class="chart" data-plot="minimesh"></div>') + '</div>';
    h += '<div class="span-7">' + actionsCard() + '</div>';
    h += '<div class="span-5"><section class="card"><header><h2>Executive brief</h2></header><ul class="brief">' + st.narrative.brief.map((b) => '<li>' + esc(b) + '</li>').join('') + '</ul></section></div>';
    h += '</div>';
    $('view').innerHTML = h;
    const dates = d.dates.slice(-back).concat(fc.future.dates), nb = back, nf = fc.h;
    const act = y.slice(-back).concat(new Array(nf).fill(null));
    const f = new Array(nb - 1).fill(null).concat([y[d.n - 1]], fc.future.yhat);
    const lo = new Array(nb).fill(null).concat(fc.future.lo), hi = new Array(nb).fill(null).concat(fc.future.hi);
    const off = d.n - back;
    const markers = ver.filter((i) => i.end >= off).map((i) => { const pk = Math.max(i.start, off); return { i: pk - off, value: y[pk], label: '#' + i.n + ' ' + i.label + ' (' + i.metric + ' ' + pct(i.rel, 0) + ')' }; });
    const vl = st.breaks.steps.filter((s) => s.tau >= off).map((s) => ({ i: s.tau - off, label: 'break ' + s.source }));
    lineChart(document.querySelector('[data-plot=main]'), { dates, series: [{ name: 'Actual', values: act, style: 'ink', label: false }, { name: 'Forecast', values: f, style: 'accent', width: 2.5, label: 'Forecast' }], band: { lo, hi }, markers, vlines: vl, yFmt: money, height: 300, aria: 'Daily ' + tgt + ' with forecast' });
    meshGraph(document.querySelector('[data-plot=minimesh]'), st, { height: 280 });
  }
  function actionsCard(limit) {
    const st = S.st, acts = st.actions.slice(0, limit || 8);
    const rows = acts.map((a) => '<tr><td class="num">' + a.priority + '</td><td><div>' + esc(a.title) + '</div><details><summary class="small">How this $ is computed</summary><div class="formula">' + esc(a.formula) + '</div></details></td><td>' + esc(a.owner) + '</td><td class="num">' + esc(a.impactLabel) + '</td><td class="num">' + Math.round(a.confidence * 100) + '%</td></tr>').join('');
    return '<section class="card"><header><h2>Ranked actions — top: ' + esc(st.actions[0].owner) + ', ' + esc(st.actions[0].impactLabel) + '</h2><span class="sub">sorted by impact × confidence</span></header><div class="tablewrap"><table><thead><tr><th class="num">#</th><th>Action</th><th>Owner</th><th class="num">Impact</th><th class="num">Conf.</th></tr></thead><tbody>' + rows + '</tbody></table></div><p class="small muted">Impacts use editable assumptions (Data view). One-off values are losses already incurred; /yr values recur.</p></section>';
  }

  /* ---------- views registry (remaining views in M8) ---------- */
  const VIEWS = { overview: vOverview };
  const LABELS = { overview: 'Overview', mesh: 'Agent mesh', forecast: 'Forecast', anomalies: 'Anomalies', drivers: 'Drivers', segments: 'Segments', learning: 'Learning', data: 'Data & config', security: 'Security & audit', skills: 'Skills & blueprint' };

  /* ---------- routing, run, controls ---------- */
  const route = () => { const v = (location.hash || '#overview').slice(1); return LABELS[v] ? v : 'overview'; };
  function render() {
    const v = route();
    document.querySelectorAll('#nav a').forEach((a) => a.setAttribute('aria-current', a.getAttribute('href') === '#' + v ? 'page' : 'false'));
    document.title = 'AXIOM — ' + LABELS[v];
    if (S.replay) { clearTimeout(S.replay); S.replay = null; }
    hideTip();
    if (S.error) { $('view').innerHTML = '<div class="err">' + esc(S.error) + '</div>'; return; }
    if (!S.st) { if (v === 'data' && VIEWS.data) VIEWS.data(); else $('view').innerHTML = '<p class="muted">Running the mesh…</p>'; return; }
    try { (VIEWS[v] || (() => { $('view').innerHTML = viewHead(LABELS[v]) + '<p class="muted">Coming soon.</p>'; }))(); }
    catch (e) { console.error(e); $('view').innerHTML = '<div class="err">Could not render this view: ' + esc(e.message) + '</div>'; }
  }
  function datasetFor(key) {
    if (key === 'retail') return A.data.retail(7);
    if (key === 'bank') return A.data.bank(11);
    return S.upload;
  }
  function runMesh(ds) {
    $('overlay').classList.add('on');
    $('progressText').textContent = 'Running 11 agents on ' + ds.rows.length.toLocaleString('en-US') + ' rows…';
    // heavy work after first paint
    setTimeout(() => {
      try {
        S.ds = ds; S.error = null;
        S.st = A.run(ds, { assumptions: S.assumptions || {} });
      } catch (e) { console.error(e); S.error = 'The mesh could not run on this dataset: ' + e.message; S.st = null; }
      $('overlay').classList.remove('on');
      $('answer').innerHTML = '';
      render();
    }, 40);
  }
  A.ui = { runMesh, render, state: () => S };
  function init() {
    const saved = (() => { try { return localStorage.getItem('axiom-theme'); } catch (e) { return null; } })();
    if (saved) document.documentElement.setAttribute('data-theme', saved);
    $('themeBtn').addEventListener('click', () => {
      const dark = document.documentElement.getAttribute('data-theme') ? document.documentElement.getAttribute('data-theme') === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
      const t = dark ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', t);
      try { localStorage.setItem('axiom-theme', t); } catch (e) { /* storage unavailable */ }
    });
    $('role').addEventListener('change', (e) => { document.body.setAttribute('data-role', e.target.value); });
    $('dataset').addEventListener('change', (e) => {
      const k = e.target.value;
      if (k === 'upload') { location.hash = '#data'; if (!S.upload) { render(); return; } }
      S.key = k; S.assumptions = {}; runMesh(datasetFor(k));
    });
    $('runBtn').addEventListener('click', () => { const ds = datasetFor(S.key); if (ds) runMesh(ds); });
    $('askForm').addEventListener('submit', (e) => {
      e.preventDefault();
      if (!S.st) return;
      const r = A.ask(S.st, $('ask').value);
      $('answer').innerHTML = '<div class="answer" role="status"><div class="small muted">Ask AXIOM · offline rule parser</div><div>' + esc(r.answer) + '</div>' + (r.view ? '<a href="#' + esc(r.view) + '">Open ' + esc(LABELS[r.view]) + ' →</a>' : '') + '</div>';
    });
    window.addEventListener('hashchange', () => { render(); $('main').focus({ preventScroll: true }); });
    render();
    runMesh(datasetFor('retail'));
  }
  // expose helpers for the view module below
  A.ui._ = { esc, S, $, money, pct, pctAbs, num, metricFmt, shortDate, statusBadge, showTip, hideTip, mount, niceTicks, axisFmt, lineChart, barRows, legend, bindTips, meshGraph, edgesOf, explain, card, synth, viewHead, actionsCard, VIEWS, LABELS, render, runMesh, datasetFor, reduced, SERIES, FILL };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
