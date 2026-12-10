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
    return '<div class="rows">' + rows.map((r) => '<div class="row" title="' + esc(r.title || '') + '"><div>' + esc(r.label) + (r.sub ? '<div class="small muted">' + esc(r.sub) + '</div>' : '') + '</div><div class="track"><div class="fill ' + (r.cls || '') + '" style="width:' + Math.max(0.5, Math.min(100, (Math.abs(r.value) / mx) * 100)).toFixed(1) + '%"></div>' + (r.tick !== undefined ? '<div class="tick" style="left:calc(' + (r.tick * 100).toFixed(1) + '% - 1px)"></div>' : '') + '<span class="val"' + (r.tick !== undefined ? ' style="right:calc(' + (100 - r.tick * 100).toFixed(1) + '% + 6px)"' : '') + '>' + esc(r.display) + '</span></div></div>').join('') + '</div>';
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
  // data-contract badge for the columns a chart reads (SPEC §12.5); links to the Data view's health table
  function healthBadge(id) {
    const b = id && S.st && A.health ? A.health.badge(S.st, id) : null;
    return b ? '<a class="badge hb ' + b.status + '" href="#data" title="' + esc(b.title) + '" aria-label="' + esc(b.title) + '">' + esc(b.label) + '</a>' : '';
  }
  function card(id, title, sub, body, cls) {
    const hb = healthBadge(id);
    return '<section class="card ' + (cls || '') + '"' + (id ? ' data-chart="' + esc(id) + '"' : '') + '><header><h2>' + esc(title) + '</h2>' + (sub || hb ? '<span class="sub">' + (sub ? (sub.html || esc(sub)) : '') + (hb ? ' ' + hb : '') + '</span>' : '') + '</header>' + body + (id ? explain(id) : '') + '</section>';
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
    h += '<div class="span-4">' + card('overview.mesh', st.messages.length + ' messages between 11 agents + Conductor', { html: '<a href="#mesh">open mesh →</a>' }, '<div class="chart" data-plot="minimesh"></div>') + '</div>';
    h += '<div class="span-7" data-slot="actions">' + actionsCard() + '</div>';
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
    return '<section class="card"><header><h2>Ranked actions — top: ' + esc(st.actions[0].owner) + ', ' + esc(st.actions[0].impactLabel) + '</h2><span class="sub">sorted by score: impact × confidence × urgency × controllability</span></header><div class="tablewrap"><table><thead><tr><th class="num">#</th><th>Action</th><th>Owner</th><th class="num">Impact</th><th class="num">Conf.</th></tr></thead><tbody>' + rows + '</tbody></table></div><p class="small muted">Impacts use editable assumptions (Data view). One-off values are losses already incurred; /yr values recur.</p></section>';
  }

  /* ---------- views registry (remaining views in M8) ---------- */
  const VIEWS = { overview: vOverview };
  const LABELS = { overview: 'Overview', mesh: 'Agent mesh', forecast: 'Forecast', anomalies: 'Anomalies', drivers: 'Drivers', segments: 'Segments', learning: 'Learning', data: 'Data & config', security: 'Security & audit', skills: 'Skills & blueprint' };

  /* ---------- routing, run, controls ---------- */
  const route = () => { const v = (location.hash || '#overview').slice(1); return LABELS[v] ? v : 'overview'; };
  function render() {
    const v = route();
    document.querySelectorAll('#nav a').forEach((a) => a.setAttribute('aria-current', a.getAttribute('href') === '#' + v ? 'page' : 'false'));
    centerNav();
    document.title = 'AXIOM — ' + LABELS[v];
    if (S.replay) { clearTimeout(S.replay); S.replay = null; }
    hideTip();
    if (S.error) { $('view').innerHTML = '<div class="err">' + esc(S.error) + '</div>'; return; }
    if (!S.st) { if (v === 'data' && VIEWS.data) VIEWS.data(); else $('view').innerHTML = '<p class="muted">Running the mesh…</p>'; return; }
    try { (VIEWS[v] || (() => { $('view').innerHTML = viewHead(LABELS[v]) + '<p class="muted">Coming soon.</p>'; }))(); }
    catch (e) { console.error(e); $('view').innerHTML = '<div class="err">Could not render this view: ' + esc(e.message) + '</div>'; }
  }
  // keep the current tab visible in the scrollable nav and fade the edge that hides more tabs
  function navEdges() {
    const n = $('nav'), max = n.scrollWidth - n.clientWidth;
    n.classList.toggle('more-l', n.scrollLeft > 4);
    n.classList.toggle('more-r', n.scrollLeft < max - 4);
  }
  function centerNav() {
    const n = $('nav'), a = n.querySelector('a[aria-current=page]');
    if (a && n.scrollWidth > n.clientWidth) n.scrollLeft = a.offsetLeft - (n.clientWidth - a.offsetWidth) / 2;
    navEdges();
  }
  function intro(show, remember) {
    $('intro').hidden = !show;
    if (remember) { try { localStorage.setItem('axiom-intro', 'seen'); } catch (e) { /* storage unavailable */ } }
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
    $('nav').addEventListener('scroll', navEdges, { passive: true });
    window.addEventListener('resize', navEdges);
    const seen = (() => { try { return localStorage.getItem('axiom-intro'); } catch (e) { return null; } })();
    intro(!seen && (!location.hash || location.hash === '#overview'));
    $('introClose').addEventListener('click', () => { intro(false, true); $('main').focus({ preventScroll: true }); });
    $('introOpen').addEventListener('click', () => { intro(true); $('intro').scrollIntoView({ block: 'start' }); $('introClose').focus({ preventScroll: true }); });
    $('intro').addEventListener('click', (e) => { if (e.target.closest('a')) intro(false, true); });
    render();
    runMesh(datasetFor('retail'));
  }
  // expose helpers for the view module below
  A.ui._ = { esc, S, $, money, pct, pctAbs, num, metricFmt, shortDate, statusBadge, showTip, hideTip, mount, niceTicks, axisFmt, lineChart, barRows, legend, bindTips, meshGraph, edgesOf, explain, card, synth, viewHead, actionsCard, VIEWS, LABELS, render, runMesh, datasetFor, reduced, SERIES, FILL };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();

/* ======================================================================
   M8 views: mesh, forecast, anomalies, drivers, segments, learning, data, security, skills.
   Registers into AXIOM.ui._.VIEWS. Every data-derived string is passed through esc().
   ====================================================================== */
(function () {
  'use strict';
  const A = window.AXIOM, U = A.U, X = A.ui._;
  const { esc, S, $, money, pct, pctAbs, num, shortDate, statusBadge, showTip, hideTip, mount, niceTicks, axisFmt, lineChart, barRows, legend, bindTips, meshGraph, card, viewHead, actionsCard, VIEWS, LABELS, SERIES } = X;
  const q = (sel, root) => (root || document).querySelector(sel);
  const qa = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const fmtP = (p) => (p < 1e-4 ? p.toExponential(1) : p.toFixed(4));
  const agentName = (id) => (A.AGENT_LIST.find((a) => a[0] === id) || [id, id])[1];
  const visCols = (row) => Object.keys(row).filter((k) => k[0] !== '_');
  const grid = (cells) => '<div class="grid" style="margin-top:1rem">' + cells.join('') + '</div>';
  const span = (n, html) => '<div class="span-' + n + '">' + html + '</div>';
  const cur2 = () => (S.st ? S.st.config.currency : 'USD');
  const roiMax = (roi) => Math.max(1.1, ...roi.groups.map((g) => 1 + g.roi)) * 1.05;
  const note = (t) => '<p class="small muted">' + esc(t) + '</p>';

  /* ---------- small SVG chart primitives ---------- */
  // sparkline: actual (ink) vs expected (grey, dashed), incident window shaded pink
  function spark(el, sp, w0, w1) {
    mount(el, (el, W) => {
      const H = 74, m = 4, n = sp.actual.length;
      const vals = sp.actual.concat(sp.expected).filter((v) => v !== null && isFinite(v));
      let lo = Math.min(...vals), hi = Math.max(...vals); if (hi === lo) hi = lo + 1;
      const x = (i) => m + (n <= 1 ? 0 : (i / (n - 1)) * (W - 2 * m)), y = (v) => H - m - ((v - lo) / (hi - lo)) * (H - 2 * m);
      const path = (a) => a.map((v, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(v).toFixed(1)).join('');
      const a = Math.max(0, w0), b = Math.min(n - 1, w1), half = n > 1 ? (W - 2 * m) / (n - 1) / 2 : 4;
      let s = '<svg width="' + W + '" height="' + H + '" role="img" aria-label="Incident sparkline">';
      s += '<rect x="' + (x(a) - half).toFixed(1) + '" y="0" width="' + (x(b) - x(a) + 2 * half).toFixed(1) + '" height="' + H + '" style="fill:var(--accent-soft)"/>';
      s += '<path d="' + path(sp.expected) + '" style="stroke:var(--context);stroke-width:1.5;fill:none;stroke-dasharray:4 3"/>';
      s += '<path d="' + path(sp.actual) + '" style="stroke:var(--ink);stroke-width:2;fill:none;stroke-linejoin:round"/>';
      s += '<rect class="hit" x="0" y="0" width="' + W + '" height="' + H + '" style="fill:transparent"/></svg>';
      el.innerHTML = s;
      const hit = q('.hit', el);
      hit.addEventListener('mousemove', (e) => {
        const r = el.getBoundingClientRect(), i = Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left - m) / (W - 2 * m)) * (n - 1))));
        showTip('<b>' + esc(sp.dates[i]) + '</b><br>actual ' + esc(U.fmtNum(sp.actual[i])) + '<br>expected ' + esc(U.fmtNum(sp.expected[i])), e.clientX, e.clientY);
      });
      hit.addEventListener('mouseleave', hideTip);
    });
  }

  // coefficient dot-and-whisker chart: rows {label, sub, est, lo, hi, sig, tip}
  function dotCI(el, rows) {
    mount(el, (el, W) => {
      const narrow = W < 520, lw = narrow ? Math.min(150, W * 0.42) : 210, rh = 46, top = 8, H = top + rows.length * rh + 26;
      const iw = Math.max(40, W - lw - 16);
      let lo = Math.min(0, ...rows.map((r) => r.lo)), hi = Math.max(0, ...rows.map((r) => r.hi));
      const pad = (hi - lo) * 0.08 || 0.1; lo -= pad; hi += pad;
      const ticks = niceTicks(lo, hi, narrow ? 3 : 5); lo = Math.min(lo, ticks[0]); hi = Math.max(hi, ticks[ticks.length - 1]);
      const x = (v) => lw + ((v - lo) / (hi - lo)) * iw;
      let s = '<svg width="' + W + '" height="' + H + '" role="img" aria-label="Driver coefficients with 95% confidence intervals">';
      s += '<g class="grid">' + ticks.map((t) => '<line x1="' + x(t).toFixed(1) + '" x2="' + x(t).toFixed(1) + '" y1="' + top + '" y2="' + (H - 22) + '"/>').join('') + '</g>';
      s += ticks.map((t) => '<text x="' + x(t).toFixed(1) + '" y="' + (H - 6) + '" text-anchor="middle">' + esc(axisFmt((v) => v.toFixed(2))(t)) + '</text>').join('');
      s += '<line x1="' + x(0).toFixed(1) + '" x2="' + x(0).toFixed(1) + '" y1="' + top + '" y2="' + (H - 22) + '" style="stroke:var(--ink-3);stroke-width:1.5"/>';
      rows.forEach((r, i) => {
        const cy = top + i * rh + rh / 2, col = r.sig ? 'var(--accent)' : 'var(--context)';
        s += '<text x="0" y="' + (cy - 3).toFixed(1) + '" class="lbl-strong">' + esc(r.label) + '</text><text x="0" y="' + (cy + 13).toFixed(1) + '">' + esc(r.sub) + '</text>';
        s += '<g tabindex="0" data-tip="' + esc(r.tip) + '"><rect x="' + lw + '" y="' + (cy - rh / 2) + '" width="' + iw + '" height="' + rh + '" style="fill:transparent"/>';
        s += '<line x1="' + x(r.lo).toFixed(1) + '" x2="' + x(r.hi).toFixed(1) + '" y1="' + cy + '" y2="' + cy + '" style="stroke:' + col + ';stroke-width:2;stroke-linecap:round"/>';
        s += '<circle cx="' + x(r.est).toFixed(1) + '" cy="' + cy + '" r="6" style="fill:' + col + ';stroke:var(--panel);stroke-width:2"/></g>';
      });
      el.innerHTML = s + '</svg>';
      bindTips(el);
    });
  }

  // generic x/y chart for numeric x (response curves). series {name, xs, ys, color, mark: index of "today"}
  function xyChart(el, o) {
    mount(el, (el, W) => {
      const H = o.height || 260, narrow = W < 520, m = { l: narrow ? 50 : 62, r: narrow ? 58 : 80, t: 12, b: 34 };
      const iw = Math.max(20, W - m.l - m.r), ih = H - m.t - m.b;
      const xs = o.series.flatMap((s) => s.xs), ys = o.series.flatMap((s) => s.ys);
      let xl = Math.min(...xs), xh = Math.max(...xs), yl = Math.min(...ys), yh = Math.max(...ys);
      const yt = niceTicks(yl, yh, narrow ? 3 : 4); yl = Math.min(yl, yt[0]); yh = Math.max(yh, yt[yt.length - 1]);
      const xt = niceTicks(xl, xh, narrow ? 3 : 5).filter((t) => t >= xl - 1e-9 && t <= xh + 1e-9);
      const x = (v) => m.l + ((v - xl) / (xh - xl || 1)) * iw, y = (v) => m.t + ih - ((v - yl) / (yh - yl || 1)) * ih;
      let s = '<svg width="' + W + '" height="' + H + '" role="img" aria-label="' + esc(o.aria || 'chart') + '">';
      s += '<g class="grid">' + yt.map((t) => '<line x1="' + m.l + '" x2="' + (m.l + iw) + '" y1="' + y(t).toFixed(1) + '" y2="' + y(t).toFixed(1) + '"/>').join('') + '</g>';
      s += yt.map((t) => '<text x="' + (m.l - 6) + '" y="' + (y(t) + 4).toFixed(1) + '" text-anchor="end">' + esc(axisFmt(o.yFmt)(t)) + '</text>').join('');
      s += xt.map((t) => '<text x="' + x(t).toFixed(1) + '" y="' + (H - 14) + '" text-anchor="middle">' + esc(o.xFmt(t)) + '</text>').join('');
      if (o.xLabel) s += '<text x="' + (m.l + iw) + '" y="' + (H - 1) + '" text-anchor="end">' + esc(o.xLabel) + '</text>';
      const ends = [];
      o.series.forEach((sr) => {
        s += '<path d="' + sr.xs.map((v, i) => (i ? 'L' : 'M') + x(v).toFixed(1) + ',' + y(sr.ys[i]).toFixed(1)).join('') + '" style="stroke:' + sr.color + ';stroke-width:2;fill:none"/>';
        if (sr.mark !== undefined) s += '<circle tabindex="0" cx="' + x(sr.xs[sr.mark]).toFixed(1) + '" cy="' + y(sr.ys[sr.mark]).toFixed(1) + '" r="5" style="fill:' + sr.color + ';stroke:var(--panel);stroke-width:2" data-tip="' + esc(sr.name + ' today\n' + o.tip(sr, sr.mark)) + '"/>';
        const L = sr.xs.length - 1; ends.push({ x: x(sr.xs[L]), y: y(sr.ys[L]), t: sr.name });
      });
      ends.sort((a, b) => a.y - b.y); for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 15) ends[i].y = ends[i - 1].y + 15;
      ends.forEach((e) => { s += '<text x="' + (e.x + 6).toFixed(1) + '" y="' + (e.y + 4).toFixed(1) + '" class="lbl-strong">' + esc(e.t) + '</text>'; });
      el.innerHTML = s + '</svg>';
      bindTips(el);
    });
  }

  // waterfall: start total → signed contributions → end total. pink = negative.
  function waterfall(el, o) {
    mount(el, (el, W) => {
      const items = [{ label: o.startLabel, v: o.start, total: true }].concat(o.steps.map((s) => ({ label: s.label, v: s.delta }))).concat([{ label: o.endLabel, v: o.end, total: true }]);
      const narrow = W < 520, H = o.height || 280, m = { l: narrow ? 52 : 64, r: 8, t: 22, b: narrow ? 52 : 40 };
      const iw = W - m.l - m.r, ih = H - m.t - m.b, n = items.length, bw = iw / n;
      let run = 0; const segs = items.map((it) => { if (it.total) { run = it.v; return { a: 0, b: it.v, it }; } const a = run; run += it.v; return { a, b: run, it }; });
      const vals = segs.flatMap((s) => [s.a, s.b]).filter((v, i) => !(segs[Math.floor(i / 2)].it.total && i % 2 === 0));
      let lo = Math.min(...vals), hi = Math.max(...vals); const pad = (hi - lo) * 0.25 || hi * 0.05; lo = Math.max(0, lo - pad); hi += pad * 0.4;
      const ticks = niceTicks(lo, hi, 3); lo = Math.min(lo, ticks[0]); hi = Math.max(hi, ticks[ticks.length - 1]);
      const y = (v) => m.t + ih - ((Math.max(lo, v) - lo) / (hi - lo)) * ih;
      let s = '<svg width="' + W + '" height="' + H + '" role="img" aria-label="Change attribution waterfall">';
      s += '<g class="grid">' + ticks.map((t) => '<line x1="' + m.l + '" x2="' + (m.l + iw) + '" y1="' + y(t).toFixed(1) + '" y2="' + y(t).toFixed(1) + '"/>').join('') + '</g>';
      s += ticks.map((t) => '<text x="' + (m.l - 6) + '" y="' + (y(t) + 4).toFixed(1) + '" text-anchor="end">' + esc(axisFmt(money)(t)) + '</text>').join('');
      segs.forEach((sg, i) => {
        const x0 = m.l + i * bw + bw * 0.14, w = bw * 0.72, top = y(Math.max(sg.a, sg.b)), bot = y(Math.min(sg.a, sg.b));
        const col = sg.it.total ? 'var(--ink)' : sg.it.v < 0 ? 'var(--accent)' : 'var(--context)';
        s += '<rect tabindex="0" x="' + x0.toFixed(1) + '" y="' + top.toFixed(1) + '" width="' + w.toFixed(1) + '" height="' + Math.max(2, bot - top).toFixed(1) + '" rx="3" style="fill:' + col + '" data-tip="' + esc(sg.it.label + '\n' + (sg.it.total ? money(sg.it.v) : (sg.it.v >= 0 ? '+' : '') + money(sg.it.v))) + '"/>';
        if (!narrow || sg.it.total) s += '<text x="' + (x0 + w / 2).toFixed(1) + '" y="' + (top - 5).toFixed(1) + '" text-anchor="middle" class="lbl-strong">' + esc(sg.it.total ? axisFmt(money)(sg.it.v) : (sg.it.v >= 0 ? '+' : '−') + axisFmt(money)(Math.abs(sg.it.v))) + '</text>';
        const lab = sg.it.label.length > 12 && narrow ? sg.it.label.slice(0, 11) + '…' : sg.it.label;
        s += narrow ? '<text transform="translate(' + (x0 + w / 2).toFixed(1) + ',' + (H - m.b + 12) + ') rotate(35)" text-anchor="start">' + esc(lab) + '</text>' : '<text x="' + (x0 + w / 2).toFixed(1) + '" y="' + (H - m.b + 18) + '" text-anchor="middle">' + esc(lab) + '</text>';
      });
      el.innerHTML = s + '</svg>';
      bindTips(el);
    });
  }

  // scatter coloured by cluster, direct labels at cluster centroids
  function scatter(el, o) {
    mount(el, (el, W) => {
      const H = o.height || Math.min(420, Math.max(260, W * 0.62)), m = { l: 36, r: 12, t: 12, b: 30 };
      const iw = W - m.l - m.r, ih = H - m.t - m.b, P = o.points;
      const xl = Math.min(...P.map((p) => p.x)), xh = Math.max(...P.map((p) => p.x)), yl = Math.min(...P.map((p) => p.y)), yh = Math.max(...P.map((p) => p.y));
      const px = (xh - xl) * 0.06 || 1, py = (yh - yl) * 0.08 || 1;
      const x = (v) => m.l + ((v - xl + px) / (xh - xl + 2 * px)) * iw, y = (v) => m.t + ih - ((v - yl + py) / (yh - yl + 2 * py)) * ih;
      let s = '<svg width="' + W + '" height="' + H + '" role="img" aria-label="' + esc(o.aria) + '">';
      s += '<line x1="' + m.l + '" x2="' + (m.l + iw) + '" y1="' + y(0).toFixed(1) + '" y2="' + y(0).toFixed(1) + '" style="stroke:var(--grid)"/><line y1="' + m.t + '" y2="' + (m.t + ih) + '" x1="' + x(0).toFixed(1) + '" x2="' + x(0).toFixed(1) + '" style="stroke:var(--grid)"/>';
      s += '<text x="' + (m.l + iw) + '" y="' + (H - 8) + '" text-anchor="end">' + esc(o.xLabel) + ' →</text><text x="' + m.l + '" y="' + (H - 8) + '">' + esc(o.yLabel) + ' ↑</text>';
      const r = P.length > 400 ? 3 : 5;
      P.forEach((p) => { s += '<circle' + (P.length <= 200 ? ' tabindex="0"' : '') + ' cx="' + x(p.x).toFixed(1) + '" cy="' + y(p.y).toFixed(1) + '" r="' + r + '" style="fill:' + SERIES[p.c % SERIES.length] + ';fill-opacity:.85;stroke:var(--panel);stroke-width:1.5" data-tip="' + esc(p.tip) + '"/>'; });
      (o.labels || []).forEach((l) => {
        const lx = Math.max(m.l + 4, Math.min(m.l + iw - 4, x(l.x))), ly = Math.max(m.t + 14, y(l.y) - 12);
        const anchor = lx > m.l + iw * 0.7 ? 'end' : lx < m.l + iw * 0.3 ? 'start' : 'middle';
        s += '<text x="' + lx.toFixed(1) + '" y="' + ly.toFixed(1) + '" text-anchor="' + anchor + '" class="lbl-strong" style="paint-order:stroke;stroke:var(--panel);stroke-width:4px">' + esc(l.text) + '</text>';
      });
      el.innerHTML = s + '</svg>';
      bindTips(el);
    });
  }

  // stacked area of shares (sum to 1) over dates
  function stacked(el, o) {
    mount(el, (el, W) => {
      const H = o.height || 240, narrow = W < 520, m = { l: 44, r: narrow ? 86 : 120, t: 10, b: 30 };
      const iw = W - m.l - m.r, ih = H - m.t - m.b, n = o.dates.length;
      const x = (i) => m.l + (i / (n - 1)) * iw, y = (v) => m.t + ih - v * ih;
      let s = '<svg width="' + W + '" height="' + H + '" role="img" aria-label="' + esc(o.aria) + '">';
      [0, 0.5, 1].forEach((t) => { s += '<text x="' + (m.l - 6) + '" y="' + (y(t) + 4).toFixed(1) + '" text-anchor="end">' + (t * 100) + '%</text>'; });
      const cum = new Array(n).fill(0), ends = [];
      o.layers.forEach((L, k) => {
        const lo = cum.slice(); L.values.forEach((v, i) => { cum[i] += v; });
        let d = 'M' + x(0).toFixed(1) + ',' + y(cum[0]).toFixed(1);
        for (let i = 1; i < n; i++) d += 'L' + x(i).toFixed(1) + ',' + y(cum[i]).toFixed(1);
        for (let i = n - 1; i >= 0; i--) d += 'L' + x(i).toFixed(1) + ',' + y(lo[i]).toFixed(1);
        s += '<path d="' + d + 'Z" style="fill:' + SERIES[k] + ';stroke:var(--panel);stroke-width:1.5"/>';
        ends.push({ y: y((cum[n - 1] + lo[n - 1]) / 2), t: L.name + ' ' + pctAbs(L.values[n - 1], 0), w: L.values[n - 1] });
      });
      ends.sort((a, b) => a.y - b.y); for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 15) ends[i].y = ends[i - 1].y + 15;
      ends.forEach((e) => { s += '<text x="' + (m.l + iw + 6) + '" y="' + (e.y + 4).toFixed(1) + '">' + esc(e.t) + '</text>'; });
      const nx = narrow ? 3 : 5; for (let k = 0; k < nx; k++) { const i = Math.round((k / (nx - 1)) * (n - 1)); s += '<text x="' + x(i).toFixed(1) + '" y="' + (H - 8) + '" text-anchor="' + (k === 0 ? 'start' : k === nx - 1 ? 'end' : 'middle') + '">' + esc(shortDate(o.dates[i])) + '</text>'; }
      (o.vlines || []).forEach((i) => { s += '<line x1="' + x(i).toFixed(1) + '" x2="' + x(i).toFixed(1) + '" y1="' + m.t + '" y2="' + (m.t + ih) + '" style="stroke:var(--ink);stroke-dasharray:4 4;stroke-width:1.5"/>'; });
      s += '<line class="xh" y1="' + m.t + '" y2="' + (m.t + ih) + '" style="stroke:var(--ink);stroke-width:1;display:none"/><rect class="hit" x="' + m.l + '" y="' + m.t + '" width="' + iw + '" height="' + ih + '" style="fill:transparent"/>';
      el.innerHTML = s + '</svg>';
      const hit = q('.hit', el), xh = q('.xh', el);
      hit.addEventListener('mousemove', (e) => {
        const r = el.getBoundingClientRect(), i = Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left - m.l) / iw) * (n - 1))));
        xh.setAttribute('x1', x(i)); xh.setAttribute('x2', x(i)); xh.style.display = '';
        showTip('<b>' + esc(o.dates[i]) + '</b>' + o.layers.map((L) => '<br>' + esc(L.name) + ': ' + pctAbs(L.values[i], 0)).join(''), e.clientX, e.clientY);
      });
      hit.addEventListener('mouseleave', () => { xh.style.display = 'none'; hideTip(); });
    });
  }

  /* ---------- 2. Agent mesh ---------- */
  function vMesh() {
    const st = S.st, topics = [...new Set(st.messages.map((m) => m.topic))];
    const nDlg = st.messages.filter((m) => m.dialogue).length;
    let h = viewHead('Agent mesh', st.messages.length + ' messages');
    h += grid([
      span(7, card('mesh.graph', 'The Critic is in ' + st.messages.filter((m) => m.from === 'critic' || m.to === 'critic').length + ' of ' + st.messages.length + ' messages; ' + nDlg + ' belong to the six dialogues', 'edge width = messages',
        '<div class="filters"><button class="btn primary" id="replayBtn" type="button">Replay conversation</button>' +
        '<label class="small muted">Agent <select id="fAgent"><option value="">All agents</option>' + st.agents.map((a) => '<option value="' + esc(a.id) + '">' + esc(a.name) + '</option>').join('') + '</select></label>' +
        '<label class="small muted">Topic <select id="fTopic"><option value="">All topics</option>' + topics.map((t) => '<option>' + esc(t) + '</option>').join('') + '</select></label></div>' +
        (X.reduced() ? '<p class="small muted" id="rmNote">Reduced motion is on: replay shows messages one by one without the moving pulse.</p>' : '') +
        '<div class="chart" data-plot="mesh"></div>' + legend([{ label: 'Messages between agents', color: 'var(--context)' }, { label: 'Involving the Critic', color: 'var(--accent)' }]))),
      span(5, '<section class="card tech"><header><h2>Message log</h2><span class="sub" id="logCount"></span></header><div class="log" id="log" aria-live="polite"></div></section>'),
      span(12, '<section class="card"><header><h2>Agents — trust is a Beta posterior over verified vs rejected findings</h2><span class="sub">bar = 90% credible interval · tick = mean</span></header><div class="agents">' + st.agents.map(agentCard).join('') + '</div></section>'),
    ]);
    $('view').innerHTML = h;
    meshGraph(q('[data-plot=mesh]'), st, {});
    const filt = () => { const a = $('fAgent').value, t = $('fTopic').value; return st.messages.filter((m) => (!a || m.from === a || m.to === a || (a === 'conductor' && m.to === '*')) && (!t || m.topic === t)); };
    const showLog = (msgs) => { $('log').innerHTML = msgs.map(msgHtml).join(''); $('logCount').textContent = msgs.length + ' shown'; };
    const refilter = () => { stopReplay(); showLog(filt()); highlight(); };
    const highlight = () => {
      const a = $('fAgent').value;
      qa('[data-plot=mesh] line[data-edge]').forEach((l) => { l.style.opacity = !a || l.getAttribute('data-edge').split('|').includes(a) ? '' : '0.12'; });
    };
    $('fAgent').addEventListener('change', refilter); $('fTopic').addEventListener('change', refilter);
    showLog(filt());
    $('replayBtn').addEventListener('click', () => { if (S.replay) { stopReplay(); showLog(filt()); } else replay(filt()); });
  }
  function stopReplay() {
    if (S.replay) clearTimeout(S.replay); S.replay = null; S.replayTok = null;
    const b = $('replayBtn'); if (b) b.textContent = 'Replay conversation';
    const p = q('[data-plot=mesh] .pulse'); if (p) p.style.display = 'none';
  }
  function replay(msgs) {
    const log = $('log'), btn = $('replayBtn'), tok = {}; S.replayTok = tok;
    log.innerHTML = ''; btn.textContent = 'Stop replay';
    let k = 0;
    const step = () => {
      if (S.replayTok !== tok || !log.isConnected) return;
      if (k >= msgs.length) { stopReplay(); return; }
      const m = msgs[k++];
      log.insertAdjacentHTML('beforeend', msgHtml(m)); log.scrollTop = log.scrollHeight;
      $('logCount').textContent = k + ' / ' + msgs.length;
      const g = q('[data-plot=mesh]'), pos = g && g.__pos, to = m.to === '*' ? 'conductor' : m.to;
      if (pos && pos[m.from] && pos[to] && !X.reduced()) pulse(g, pos[m.from], pos[m.from === to ? 'conductor' : to], tok);
      S.replay = setTimeout(step, X.reduced() ? 900 : 650);
    };
    step();
  }
  function pulse(g, a, b, tok) {
    const p = q('.pulse', g); if (!p) return;
    p.style.display = ''; const t0 = performance.now(), dur = 480;
    const f = (t) => {
      if (S.replayTok !== tok) return;
      const u = Math.min(1, (t - t0) / dur), e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
      p.setAttribute('cx', a[0] + (b[0] - a[0]) * e); p.setAttribute('cy', a[1] + (b[1] - a[1]) * e);
      if (u < 1) requestAnimationFrame(f);
    };
    requestAnimationFrame(f);
  }
  function msgHtml(m) {
    return '<div class="msg' + (m.dialogue ? ' dlg' : '') + '"><div class="meta">#' + m.step + ' · ' + esc(agentName(m.from)) + ' → ' + esc(m.to === '*' ? 'all' : agentName(m.to)) + ' · ' + esc(m.topic) + (m.dialogue ? ' · dialogue ' + esc(m.dialogue) : '') + '</div>' + esc(m.text) + '</div>';
  }
  function agentCard(a) {
    const t = a.trust;
    return '<div class="agent"><div style="display:flex;justify-content:space-between;gap:.5rem;align-items:baseline"><h3>' + esc(a.name) + '</h3><span class="badge' + (a.status === 'done' ? ' ok' : '') + '">' + esc(a.status) + '</span></div>' +
      '<div class="small muted">' + esc(a.role) + '</div>' +
      '<div class="small" style="margin-top:.4rem">Trust <b class="num">' + pctAbs(t.mean, 0) + '</b> <span class="muted">(90% ' + pctAbs(t.lo, 0) + '–' + pctAbs(t.hi, 0) + ', Beta(' + num(t.a) + ', ' + num(t.b) + '))</span></div>' +
      '<div class="row" style="grid-template-columns:1fr"><div class="track" title="90% credible interval"><div class="fill" style="left:' + (t.lo * 100).toFixed(1) + '%;width:' + ((t.hi - t.lo) * 100).toFixed(1) + '%"></div><div class="tick" style="left:calc(' + (t.mean * 100).toFixed(1) + '% - 1px)"></div></div></div>' +
      '<div class="small muted">sent ' + a.sent + ' · received ' + a.received + '</div></div>';
  }

  /* ---------- 3. Forecast ---------- */
  function vForecast() {
    const st = S.st, fc = st.forecast, bt = fc.backtest, cv = fc.coverage;
    const best = fc.models.slice().sort((a, b) => a.wapeB - b.wapeB)[0];
    let h = viewHead('Forecast', 'honest two-fold backtest');
    h += grid([
      span(12, card('forecast.backtest', 'Held-out ' + fc.h + ' days: ensemble error ' + pctAbs(fc.ensemble.wapeB, 2) + ' vs ' + pctAbs(fc.ensemble.naiveWapeB, 2) + ' for seasonal naive', 'fold B · trained on earlier data only',
        '<div class="chart" data-plot="bt"></div>' + legend([{ label: 'Actual', color: 'var(--ink)' }, { label: 'Ensemble', color: 'var(--accent)' }, { label: 'Individual models', color: 'var(--context)' }]))),
      span(7, card('forecast.errors', 'Best single model: ' + best.name + ' at ' + pctAbs(best.wapeB, 2) + '; the ensemble beats ' + fc.models.filter((m) => m.wapeB > fc.ensemble.wapeB).length + ' of ' + fc.models.length, 'WAPE on fold B · label = ensemble weight',
        barRows(fc.models.map((m) => ({ label: m.name, sub: 'weight ' + pctAbs(m.weight, 0), value: m.wapeB, display: pctAbs(m.wapeB, 2), cls: '' })).concat([{ label: 'Ensemble', sub: fc.ensemble.fallback ? 'fallback: ' + fc.ensemble.fallback : 'weighted', value: fc.ensemble.wapeB, display: pctAbs(fc.ensemble.wapeB, 2), cls: 'acc' }])))),
      span(5, card('forecast.coverage', 'Conformal band covered ' + cv.covered + ' of ' + cv.n + ' held-out days (' + pctAbs(cv.measured, 0) + ')', 'target 90%',
        barRows([{ label: 'Measured coverage', sub: pctAbs(cv.measured, 1) + ' vs 90% target', value: cv.measured, display: '', cls: 'acc', tick: cv.target }], 1) +
        '<p class="small muted">Band half-width ±' + (fc.q * 100).toFixed(1) + '% = the 90% quantile of absolute fold-A residuals (split conformal).</p>')),
      span(7, '<section class="card"><header><h2>Next 14 days — ' + money(U.sum(fc.future.yhat.slice(0, 14))) + ' expected</h2><span class="sub">ensemble · 90% range</span></header><div class="tablewrap"><table><thead><tr><th>Date</th><th>Day</th><th class="num">Forecast</th><th class="num">Low</th><th class="num">High</th></tr></thead><tbody>' +
        fc.future.dates.slice(0, 14).map((d, i) => '<tr><td>' + esc(d) + '</td><td>' + esc(new Date(U.parseDate(d)).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })) + '</td><td class="num">' + money(fc.future.yhat[i]) + '</td><td class="num">' + money(fc.future.lo[i]) + '</td><td class="num">' + money(fc.future.hi[i]) + '</td></tr>').join('') + '</tbody></table></div></section>'),
      span(5, '<section class="card"><header><h2>Assumptions behind the forecast</h2></header><ul class="brief">' +
        (fc.plannedDrivers.length ? '<li>Planned drivers (' + esc(fc.plannedDrivers.join(', ')) + ') are inputs to the regression model. For the next ' + fc.h + ' days they are held at their last-28-day average; change them on the Drivers view to see the what-if effect.</li>' : '<li>No planned drivers in this dataset: the regression model uses calendar effects only.</li>') +
        (fc.steps.length ? '<li>Structural break' + (fc.steps.length > 1 ? 's' : '') + ' at ' + esc(fc.steps.map((s) => s.date + ' (' + s.source + ')').join(', ')) + ' modelled as a level shift: regression fold-B error ' + pctAbs(fc.intervention.before.reg, 2) + ' → ' + pctAbs(fc.intervention.after.reg, 2) + '.</li>' : '') +
        '<li>Weights: w ∝ exp(−4·WAPE / best WAPE), learned on fold A, scored on fold B.</li>' +
        '<li class="tech">Regression on ' + (fc.regression.useLog ? 'log ' : '') + esc(st.config.target) + ': ' + fc.regression.names.length + ' terms, R² ' + fc.regression.r2.toFixed(3) + '.</li>' +
        '<li>Critic verdict: ' + statusBadge(fc.verdict) + ' ' + esc(fc.verdict.reason) + '</li></ul></section>'),
    ]);
    $('view').innerHTML = h;
    const series = fc.models.map((m) => ({ name: m.name, values: bt.models[m.id], style: 'context', width: 1.25, label: false }));
    series.push({ name: 'Ensemble', values: bt.ensemble, style: 'accent', width: 2.5, label: 'Ensemble' }, { name: 'Actual', values: bt.actual, style: 'ink', label: 'Actual' });
    lineChart(q('[data-plot=bt]'), { dates: bt.dates, series, band: { lo: bt.lo, hi: bt.hi }, yFmt: money, height: 300, aria: 'Fold-B backtest' });
  }

  /* ---------- 4. Anomalies ---------- */
  function lensText(st, inc) {
    const m = st.messages.find((x) => x.topic === 'anomaly.explanation' && x.text.indexOf('#' + inc.n + ' ') >= 0);
    if (m) return m.text.replace(/^Lens → Hawk: /, '');
    const e = inc.explanation; if (!e) return 'Not explained (below the materiality bar).';
    return 'Drivers predict ' + pct(e.predicted) + ' vs observed ' + pct(e.observed) + '; type ' + e.kind + ' → ' + e.owner + '.';
  }
  function vAnomalies() {
    const st = S.st, an = st.anomalies, tgt = st.config.target, ev = an.iforest && an.iforest.evaluation, gt = an.evaluation;
    const mat = an.incidents.filter((i) => i.material).sort((a, b) => (a.verdict.status === 'verified' ? 0 : 1) - (b.verdict.status === 'verified' ? 0 : 1) || Math.abs(b.impact) - Math.abs(a.impact));
    const ver = mat.filter((i) => i.verdict.status === 'verified');
    const shown = mat.slice(0, 12);
    let h = viewHead('Anomalies', an.incidents.length + ' incidents raised');
    let cards = '<div class="inc-grid">' + shown.map((i, k) => {
      const e = i.explanation;
      return '<article class="inc"><div style="display:flex;justify-content:space-between;gap:.5rem;align-items:baseline"><h3>#' + i.n + ' ' + esc(i.label) + '</h3>' + statusBadge(i.verdict) + '</div>' +
        '<div class="small muted">' + esc(i.startDate + (i.endDate !== i.startDate ? ' → ' + i.endDate : '')) + ' · ' + esc(i.metric) + (e ? ' · ' + esc(e.kind) + ' → ' + esc(e.owner) : '') + '</div>' +
        '<div class="chart" data-spark="' + k + '" style="min-height:74px;margin:.35rem 0"></div>' +
        '<div class="small"><b class="num">' + pct(i.rel, 1) + '</b> vs expected · z <b class="num">' + i.z.toFixed(1) + '</b> · impact <b class="num">' + esc(i.at[tgt] ? money(i.at[tgt].impact) : U.fmtNum(i.impact)) + '</b>' + (i.at[tgt] ? ' on ' + esc(tgt) : '') + '</div>' +
        '<div class="small" style="margin-top:.35rem"><b>Lens:</b> ' + esc(lensText(st, i)) + '</div>' +
        '<div class="small" style="margin-top:.2rem"><b>Critic:</b> ' + esc(i.verdict.reason) + '</div></article>';
    }).join('') + '</div>';
    if (mat.length > shown.length) cards += note('Showing the top ' + shown.length + ' of ' + mat.length + ' material incidents.');
    const nRest = an.incidents.length - mat.length;
    if (nRest) cards += note(nRest + ' further incident' + (nRest === 1 ? '' : 's') + ' fell below the materiality bar and ' + (nRest === 1 ? 'was' : 'were') + ' rejected by the Critic without dialogue.');
    const passRows = an.passes.map((p) => '<tr><td class="num">' + p.pass + '</td><td class="num">' + p.threshold.toFixed(2) + '</td><td class="num">' + p.incidents + '</td><td class="num">' + p.material + '</td><td class="num">' + p.verified + '</td><td class="num">' + pctAbs(p.rejectionRate, 1) + '</td><td class="num">' + (p.nextThreshold !== undefined ? p.nextThreshold.toFixed(2) : '—') + '</td></tr>').join('');
    const thMsgs = st.messages.filter((m) => /^threshold\./.test(m.topic));
    const cells = [
      span(12, card('anomalies.incidents', ver.length + ' verified incidents of ' + an.incidents.length + ' raised — top: ' + (ver[0] ? ver[0].label + ' ' + pct(ver[0].rel, 0) : 'none'), 'sparkline · z · impact · Lens · Critic', cards)),
      span(6, '<section class="card"><header><h2>Self-correction: threshold ' + an.passes[0].threshold.toFixed(2) + ' → ' + an.threshold.toFixed(2) + ' after the Critic rejected ' + pctAbs(an.passes[0].rejectionRate, 0) + '</h2></header><div class="tablewrap"><table><thead><tr><th class="num">Pass</th><th class="num">z ≥</th><th class="num">Raised</th><th class="num">Material</th><th class="num">Verified</th><th class="num">Rejected</th><th class="num">Next</th></tr></thead><tbody>' + passRows + '</tbody></table></div>' +
        '<div class="log tech" style="margin-top:.6rem;max-height:260px">' + thMsgs.map(msgHtml).join('') + '</div></section>'),
    ];
    if (ev && ev.labelled) {
      const r = (k, lbl) => [{ label: 'Isolation forest · ' + lbl, value: ev.model[k], display: pctAbs(ev.model[k], 1), cls: 'acc' }, { label: 'Rule · ' + lbl, value: ev.rules[k], display: pctAbs(ev.rules[k], 1), cls: 'ink' }];
      cells.push(span(6, card('anomalies.iforest', 'Isolation forest: precision ' + pctAbs(ev.model.precision, 0) + ', recall ' + pctAbs(ev.model.recall, 0) + ' vs rule ' + pctAbs(ev.rules.precision, 0) + ' / ' + pctAbs(ev.rules.recall, 0), an.iforest.nFlagged + ' rows flagged · ' + ev.positives + ' labelled positives',
        barRows(r('precision', 'precision').concat(r('recall', 'recall'), r('f1', 'F1')), 1) + note('Rule baseline: ' + ev.rule + '.'))));
    } else cells.push(span(6, card('anomalies.iforest', 'Isolation forest flagged ' + an.iforest.nFlagged + ' rows', 'no labels to score against', note('Upload data with a label column named _is_fraud or _anomaly to score precision and recall.'))));
    const top = an.iforest.top.slice(0, 10);
    if (top.length) {
      const cols = visCols(top[0].row);
      cells.push(span(12, '<section class="card"><header><h2>Top ' + top.length + ' rows by isolation score</h2><span class="sub">PII masked by Guardian</span></header><div class="tablewrap"><table><thead><tr><th class="num">Score</th>' + (ev && ev.labelled ? '<th>Label</th>' : '') + cols.map((c) => '<th>' + esc(c) + '</th>').join('') + '</tr></thead><tbody>' +
        top.map((t) => '<tr><td class="num">' + t.score.toFixed(3) + '</td><td class="small reasons">' + (t.reasons || []).map((r) => esc(r)).join('<br>') + '</td>' + (ev && ev.labelled ? '<td>' + (t.label ? '<span class="badge ok">✓ true</span>' : '<span class="badge">false</span>') + '</td>' : '') + cols.map((c) => '<td' + (typeof t.row[c] === 'number' ? ' class="num"' : '') + '>' + esc(t.row[c] === null ? '' : t.row[c]) + '</td>').join('') + '</tr>').join('') + '</tbody></table></div></section>'));
    }
    if (gt) {
      cells.push(span(12, card('anomalies.scorecard', 'Ground truth: ' + gt.detected + ' of ' + gt.total + ' injected incidents caught; verified-incident precision ' + pctAbs(gt.precision, 0), 'synthetic data only',
        '<div class="tablewrap"><table><thead><tr><th>ID</th><th>Injected</th><th>Window</th><th>Caught</th><th>By</th></tr></thead><tbody>' +
        gt.items.map((g) => '<tr><td>' + esc(g.id) + '</td><td>' + esc(g.label) + '</td><td>' + esc(g.start + (g.end && g.end !== g.start ? ' → ' + g.end : '')) + '</td><td>' + (g.detected ? '<span class="badge ok">✓ yes</span>' : '<span class="badge bad">✕ missed</span>') + '</td><td class="small">' + esc(g.by || '—') + '</td></tr>').join('') + '</tbody></table></div>')));
    }
    h += grid(cells);
    $('view').innerHTML = h;
    shown.forEach((i, k) => spark(q('[data-spark="' + k + '"]'), i.spark, i.start - i.spark.start, i.end - i.spark.start));
  }

  /* ---------- 5. Drivers ---------- */
  function vDrivers() {
    const st = S.st, dr = st.drivers, md = dr.model, tgt = st.config.target, at = dr.attribution, roi = dr.roi;
    const ds = md ? md.drivers : [];
    let h = viewHead('Drivers', md ? 'fixed-effects regression, n = ' + md.n.toLocaleString('en-US') : '');
    const cells = [];
    if (ds.length) {
      const sig = ds.filter((d) => d.p < 0.05);
      cells.push(span(7, card('drivers.coef', sig.length + ' of ' + ds.length + ' drivers move ' + tgt + ' significantly' + (ds.find((d) => d.name === 'price') ? ' — units elasticity to price ' + ds.find((d) => d.name === 'price').unitsElasticity.toFixed(2) : ''), 'β with 95% CI · R² ' + md.r2.toFixed(3),
        '<div class="chart" data-plot="coef"></div>' + legend([{ label: 'Significant (p < 0.05)', color: 'var(--accent)', dot: true }, { label: 'Not significant', color: 'var(--context)', dot: true }]), 'tech')));
      cells.push(span(5, card('drivers.whatif', 'What if drivers change? Next ' + st.forecast.h + ' days of ' + tgt, 'live · model-implied',
        ds.map((d) => '<div class="slider"><label for="wi-' + esc(d.name) + '">' + esc(d.name) + '</label><input type="range" id="wi-' + esc(d.name) + '" data-drv="' + esc(d.name) + '" min="-30" max="30" step="1" value="0" aria-describedby="wiOut"><output class="num small" id="wo-' + esc(d.name) + '">0%</output></div>').join('') +
        '<div id="wiOut" class="answer" style="margin:.6rem 0 0" aria-live="polite"></div><button class="btn small" id="wiReset" type="button" style="margin-top:.5rem">Reset</button>', 'analyst-only')));
    } else cells.push(span(12, '<section class="card"><header><h2>No numeric drivers in this dataset</h2></header>' + note('Lens fitted ' + tgt + ' on fixed effects only (' + (md ? md.dims.join(', ') : 'none') + '); coefficient chart and what-if need at least one driver column, which can be assigned on the Data view.') + '</section>'));
    let wf = '';
    if (at) {
      const top = at.waterfall.slice(0, 6), rest = at.delta - U.sum(top.map((w) => w.delta));
      const steps = top.map((w) => ({ label: w.value, delta: w.delta }));
      if (at.byDim[at.primaryDim] && at.byDim[at.primaryDim].length > top.length) steps.push({ label: 'Other', delta: rest });
      wf = (span(12, card('drivers.waterfall', tgt + ' ' + pct(at.pct) + ' (' + money(at.delta) + ') in the last 28 days vs the prior 28', 'by ' + at.primaryDim + ' · ' + at.currentStart + ' → ' + at.end,
        '<div class="chart" data-plot="wf"></div>' + (at.mix ? '<p class="small muted">Mix/rate split by ' + esc(at.mix.dim) + ': volume ' + money(at.mix.volume) + ', mix ' + money(at.mix.mix) + ', rate ' + money(at.mix.rate) + '.</p>' : '') +
        '<details><summary class="small">Top movers across all dimensions</summary><div class="tablewrap"><table><thead><tr><th>Segment</th><th class="num">Prior</th><th class="num">Current</th><th class="num">Δ</th></tr></thead><tbody>' + at.movers.map((mv) => '<tr><td>' + esc(mv.dim + '=' + mv.value) + '</td><td class="num">' + money(mv.prior) + '</td><td class="num">' + money(mv.current) + '</td><td class="num">' + esc(pct(mv.pct)) + '</td></tr>').join('') + '</tbody></table></div></details>')));
    }
    if (roi) {
      const bestG = roi.groups.slice().sort((a, b) => b.roi - a.roi)[0];
      cells.push(span(6, card('drivers.roi', (roi.trim ? 'No ' + roi.groupDim + ' earns back an extra dollar of ' + roi.driver + ' — best is ' + bestG.group + ' at ' + money(1 + bestG.roi) + ' per $1' : 'Marginal ROI of ' + roi.driver + ' is highest in ' + roi.groupDim + '=' + bestG.group + ' (' + pct(bestG.roi, 0) + ')'), 'per incremental dollar, +10% spend',
        barRows(roi.groups.map((g) => ({ label: g.group, sub: 'ROI ' + pct(g.roi, 0) + ' · β ' + g.beta.toFixed(3) + (g.ciExcludesZero ? ' (sig.)' : ' (n.s.)'), value: Math.max(0, 1 + g.roi), display: U.fmtMoney(Math.max(0, 1 + g.roi), cur2()) + ' per $1', cls: g === bestG ? 'acc' : '', tick: 1 / roiMax(roi) })), roiMax(roi)) +
        (roi.trim ? '<p class="small">Every ' + esc(roi.groupDim) + ' is below break-even. Trim 10% of ' + esc(roi.trim.group) + "'s budget (" + money(roi.trim.saved) + '/yr): <b>' + money(roi.trim.net) + '/yr</b> net of the gross profit it loses.</p><div class="formula">' + esc(roi.trim.formula) + '</div>' : '') + (!roi.trim && roi.recommendation ? '<p class="small">Move 10% of ' + esc(roi.recommendation.from) + "'s budget (" + money(roi.recommendation.moved) + ') to ' + esc(roi.recommendation.to) + ': <b>' + money(roi.recommendation.gain) + '/yr</b>.</p><div class="formula">' + esc(roi.recommendation.formula) + '</div>' : ''))));
      cells.push(span(6, card('drivers.curve', 'Diminishing returns: each extra dollar of ' + roi.driver + ' returns less', 'annual ' + tgt + ' vs spend multiple', '<div class="chart" data-plot="curve"></div>')));
    }
    if (wf) cells.push(wf);
    h += grid(cells);
    $('view').innerHTML = h;
    if (ds.length) {
      dotCI(q('[data-plot=coef]'), ds.map((d) => ({ label: d.name + (d.log ? ' (log)' : ''), sub: 'β ' + d.beta.toFixed(3) + ' · p ' + fmtP(d.p), est: d.beta, lo: d.ci[0], hi: d.ci[1], sig: d.p < 0.05, tip: d.name + '\nβ ' + d.beta.toFixed(4) + ' (SE ' + d.se.toFixed(4) + ')\n95% CI [' + d.ci[0].toFixed(3) + ', ' + d.ci[1].toFixed(3) + ']\np = ' + fmtP(d.p) + (d.unitsElasticity !== undefined && d.name === 'price' ? '\nunits elasticity ' + d.unitsElasticity.toFixed(3) : '') })));
      const upd = () => {
        const ch = {}; qa('[data-drv]').forEach((r) => { const v = Number(r.value) / 100; if (v) ch[r.getAttribute('data-drv')] = v; $('wo-' + r.getAttribute('data-drv')).textContent = (v > 0 ? '+' : '') + r.value + '%'; });
        const w = A.whatif(st, ch);
        $('wiOut').innerHTML = Object.keys(ch).length ? '<div><b class="num">' + esc(pct(w.change, 2)) + '</b> → ' + money(w.value) + ' <span class="muted small">(95% ' + money(w.valueLo) + '–' + money(w.valueHi) + ')</span></div><div class="small muted">' + w.parts.map((p) => esc(p.name + ' ' + pct(p.pct, 0) + ' → ' + pct(p.change, 2))).join(' · ') + '</div>' : '<div class="small muted">Move a slider. Base: ' + money(w.base) + ' forecast for the next ' + st.forecast.h + ' days.</div>';
      };
      qa('[data-drv]').forEach((r) => r.addEventListener('input', upd));
      $('wiReset').addEventListener('click', () => { qa('[data-drv]').forEach((r) => { r.value = 0; }); upd(); });
      upd();
    }
    if (at) waterfall(q('[data-plot=wf]'), { start: at.prior, end: at.current, startLabel: 'Prior 28 d', endLabel: 'Last 28 d', steps: (() => { const top = at.waterfall.slice(0, 6), s = top.map((w) => ({ label: w.value, delta: w.delta })); if (at.byDim[at.primaryDim] && at.byDim[at.primaryDim].length > top.length) s.push({ label: 'Other', delta: at.delta - U.sum(top.map((w) => w.delta)) }); return s; })() });
    if (roi) xyChart(q('[data-plot=curve]'), {
      series: roi.groups.map((g, k) => ({ name: g.group, xs: g.curve.map((c) => c.mult), ys: g.curve.map((c) => c.revenue), color: SERIES[k % SERIES.length], mark: g.curve.findIndex((c) => Math.abs(c.mult - 1) < 1e-9), g })),
      xFmt: (v) => Math.round(v * 100) + '%', yFmt: money, xLabel: roi.driver + ' vs today', aria: 'Response curves',
      tip: (sr, i) => 'spend ' + money(sr.g.curve[i].spend) + '/yr\n' + money(sr.g.curve[i].revenue) + '/yr ' + tgt,
    });
  }

  /* ---------- 6. Segments ---------- */
  function vSegments() {
    const st = S.st, sg = st.segments, tgt = st.config.target;
    if (!sg) { $('view').innerHTML = viewHead('Segments') + '<section class="card">' + note('No entity column to segment.') + '</section>'; return; }
    const big = sg.clusters.slice().sort((a, b) => b.share - a.share)[0];
    const feats = sg.features;
    let h = viewHead('Segments', sg.nEntities + ' entities');
    h += grid([
      span(7, card('segments.pca', sg.k + ' segments of ' + sg.entity.join(' × ') + ' — "' + big.name + '" holds ' + pctAbs(big.share, 0) + ' of ' + tgt, 'k-means · silhouette ' + sg.silhouette.toFixed(2),
        '<div class="chart" data-plot="pca"></div>' + legend(sg.clusters.map((c) => ({ label: c.name + ' (' + c.size + ')', color: SERIES[c.id % SERIES.length], dot: true }))))),
      span(5, '<section class="card"><header><h2>Choosing k by silhouette</h2><span class="sub">higher = better separated</span></header>' +
        barRows(sg.tries.map((t) => ({ label: 'k = ' + t.k, value: t.silhouette, display: t.silhouette.toFixed(3), cls: t.k === sg.k ? 'acc' : '' })), 1) +
        '<p class="small">Critic: ' + statusBadge(sg.verdict) + ' ' + esc(sg.verdict.reason) + '</p></section>'),
      span(12, '<section class="card"><header><h2>Segment profiles</h2><span class="sub">means per segment · raw units</span></header><div class="tablewrap"><table><thead><tr><th>Segment</th><th class="num">Entities</th><th class="num">Share of ' + esc(tgt) + '</th>' + feats.map((f) => '<th class="num">' + esc(f) + '</th>').join('') + '<th>Examples</th></tr></thead><tbody>' +
        sg.clusters.map((c) => '<tr><td><span class="legend" style="margin:0"><span class="dot" style="--c:' + SERIES[c.id % SERIES.length] + '">' + esc(c.name) + '</span></span></td><td class="num">' + c.size + '</td><td class="num">' + pctAbs(c.share, 1) + '</td>' + feats.map((f) => '<td class="num">' + esc(fmtFeat(f, c.profile[f])) + '</td>').join('') + '<td class="small">' + esc(c.members.slice(0, 4).join(', ')) + (c.members.length > 4 ? '…' : '') + '</td></tr>').join('') + '</tbody></table></div>' +
        note('Features are standardized before clustering; the table shows them back in their original units. PCA explains ' + pctAbs(sg.pca.explained[0] + sg.pca.explained[1], 0) + ' of the variance in two dimensions.') + '</section>'),
    ]);
    $('view').innerHTML = h;
    const pts = sg.points.map((p) => ({ x: p.x, y: p.y, c: p.cluster, tip: p.key + '\n' + sg.clusters[p.cluster].name }));
    const labels = sg.clusters.map((c) => { const ps = sg.points.filter((p) => p.cluster === c.id); return { x: U.mean(ps.map((p) => p.x)), y: Math.max(...ps.map((p) => p.y)), text: c.name }; });
    scatter(q('[data-plot=pca]'), { points: pts, labels, xLabel: 'PC1 ' + pctAbs(sg.pca.explained[0], 0), yLabel: 'PC2 ' + pctAbs(sg.pca.explained[1], 0), aria: 'PCA scatter of segments' });
  }
  function fmtFeat(f, v) {
    if (v === undefined || v === null) return '—';
    if (/growth|volatility|margin|rate/.test(f)) return pct(v, 1).replace('+', /growth/.test(f) ? '+' : '');
    if (/total|value/.test(f)) return money(v);
    return U.fmtNum(v);
  }

  /* ---------- 7. Learning ---------- */
  function vLearning() {
    const st = S.st, ln = st.learning;
    if (!ln) { $('view').innerHTML = viewHead('Learning') + '<section class="card">' + note('Not enough history to replay a stream.') + '</section>'; return; }
    const s = ln.summary, steps = ln.steps, dates = steps.map((x) => x.date);
    const alarmIdx = ln.alarms.map((a) => dates.indexOf(a.date)).filter((i) => i >= 0);
    const events = steps.flatMap((x) => x.events.map((e) => ({ date: x.date, text: e })));
    let h = viewHead('Learning', s.days + ' days replayed');
    h += '<div class="kpis">' +
      kpi('Adaptive error', pctAbs(s.adaptiveWape, 2), 'WAPE over ' + s.days + ' streamed days') +
      kpi('Static error', pctAbs(s.staticWape, 2), 'same models, never updated') +
      kpi('Improvement', pctAbs(s.improvement, 0), s.improvement > 0 ? 'lower error from learning' : 'no gain this run') +
      kpi('Drift alarms', String(s.alarms), s.firstAlarm ? 'first on ' + s.firstAlarm : 'none fired') + '</div>';
    h += grid([
      span(12, card('learning.error', 'Adaptive pipeline error ' + pctAbs(s.adaptiveWape, 2) + ' vs ' + pctAbs(s.staticWape, 2) + ' static — ' + s.alarms + ' drift alarm' + (s.alarms === 1 ? '' : 's') + ' triggered retraining', 'rolling 14-day WAPE',
        '<div class="chart" data-plot="err"></div>' + legend([{ label: 'Adaptive', color: 'var(--accent)' }, { label: 'Static', color: 'var(--ink)' }, { label: 'Drift alarm', color: 'var(--ink)' }]))),
      span(7, card('learning.weights', 'Ensemble weights shift as the stream evolves', 'fixed-share Hedge', '<div class="chart" data-plot="w"></div>')),
      span(5, card('learning.trust', "Oracle's trust ended at " + pctAbs(s.oracleTrust, 0), 'Beta posterior · 90% band', '<div class="chart" data-plot="trust"></div>')),
      span(12, '<section class="card"><header><h2>Events</h2><span class="sub">' + events.length + ' retraining events</span></header>' +
        (events.length ? '<div class="tablewrap"><table><thead><tr><th>Date</th><th>Event</th></tr></thead><tbody>' + events.map((e) => '<tr><td>' + esc(e.date) + '</td><td>' + esc(e.text) + '</td></tr>').join('') + '</tbody></table></div>' : note('No drift detected.')) +
        note('Summary: over ' + s.days + ' days starting ' + s.start + ', online re-weighting plus drift-triggered retraining cut the error from ' + pctAbs(s.staticWape, 2) + ' to ' + pctAbs(s.adaptiveWape, 2) + (s.afterDriftAdaptive !== null ? '; after the first alarm ' + pctAbs(s.afterDriftAdaptive, 2) + ' vs ' + pctAbs(s.afterDriftStatic, 2) : '') + '.') + '</section>'),
    ]);
    $('view').innerHTML = h;
    lineChart(q('[data-plot=err]'), { dates, series: [{ name: 'Static', values: steps.map((x) => x.rollS), style: 'ink', label: 'Static' }, { name: 'Adaptive', values: steps.map((x) => x.rollA), style: 'accent', width: 2.5, label: 'Adaptive' }], vlines: alarmIdx.map((i) => ({ i, label: '' })), yFmt: (v) => pctAbs(v, 1), tipFmt: (v) => pctAbs(v, 2), zero: true, height: 260, aria: 'Rolling error' });
    stacked(q('[data-plot=w]'), { dates, layers: ln.models.map((m, k) => ({ name: m.name, values: steps.map((x) => x.weights[k]) })), vlines: alarmIdx, aria: 'Ensemble weights over time' });
    lineChart(q('[data-plot=trust]'), { dates, series: [{ name: 'Trust', values: steps.map((x) => x.trust.mean), style: 'ink', label: 'Mean' }], band: { lo: steps.map((x) => x.trust.lo), hi: steps.map((x) => x.trust.hi) }, yFmt: (v) => pctAbs(v, 0), yMin: 0, yMax: 1, height: 240, aria: 'Oracle trust over time' });
  }
  const kpi = (lbl, val, n) => '<div class="kpi"><div class="lbl">' + esc(lbl) + '</div><div class="val num">' + esc(val) + '</div><div class="note">' + esc(n) + '</div></div>';

  /* ---------- 8. Data & config ---------- */
  const MAX_BYTES = 60 * 1024 * 1024;
  function vData() {
    const st = S.st;
    let h = st ? viewHead('Data & config') : '<h1>Data &amp; config</h1>';
    const dsCard = (key, title, desc) => '<div class="agent"><h3>' + esc(title) + '</h3><div class="small muted">' + esc(desc) + '</div><button class="btn small" type="button" data-load="' + key + '" style="margin-top:.5rem"' + (S.key === key && st ? ' aria-pressed="true"' : '') + '>' + (S.key === key && st ? 'Loaded ✓' : 'Load') + '</button></div>';
    const cells = [
      span(12, '<section class="card"><header><h2>Datasets</h2><span class="sub">everything stays in this browser tab</span></header><div class="agents">' +
        dsCard('retail', 'Retail demo (synthetic)', '540 days × 8 stores × 5 categories; 5 injected incidents with ground truth.') +
        dsCard('bank', 'Bank demo (synthetic)', 'Card transactions for 1,500 accounts; 3 fraud patterns plus labelled rows.') +
        (S.upload ? dsCard('upload', S.upload.name, S.upload.rows.length.toLocaleString('en-US') + ' rows · ' + Object.keys(S.upload.rows[0] || {}).length + ' columns') : '') +
        '</div><div class="drop" id="drop" style="margin-top:1rem"><p style="margin:.2rem 0">Drop a CSV here, or</p><label class="btn" style="display:inline-flex;align-items:center">Choose file<input id="file" type="file" accept=".csv,text/csv" class="sr-only"></label><p class="small muted" id="upMsg">Parsed locally; no upload. Needs a date column and a numeric target. Max 60 MB.</p></div></section>'),
    ];
    if (st) {
      const sc = st.schema, cfg = st.config, cols = sc.columns.filter((c) => !c.hidden);
      const usable = cols.filter((c) => !c.pii);
      const opt = (list, sel) => list.map((c) => '<option' + (c.name === sel ? ' selected' : '') + '>' + esc(c.name) + '</option>').join('');
      const chk = (grp, list, sel) => '<div class="checks">' + list.map((c) => '<label><input type="checkbox" data-grp="' + grp + '" value="' + esc(c.name) + '"' + (sel.includes(c.name) ? ' checked' : '') + '>' + esc(c.name) + '</label>').join('') + '</div>';
      const numC = usable.filter((c) => c.type === 'numeric'), catC = usable.filter((c) => c.type === 'categorical');
      cells.push(span(7, '<section class="card analyst-only"><header><h2>Column roles</h2><span class="sub">' + (sc.template ? 'template: ' + esc(sc.template) : 'inferred') + '</span></header><form id="roleForm">' +
        '<div class="form-grid"><label>Time column<select id="rTime">' + opt(cols.filter((c) => c.type === 'date'), cfg.time) + '</select></label><label>Target (what to forecast)<select id="rTarget">' + opt(numC, cfg.target) + '</select></label>' +
        '<label>Segment by (ROI group)<select id="rGroup"><option value="">none</option>' + opt(catC, cfg.group) + '</select></label></div>' +
        '<h3 style="margin-top:.8rem">Dimensions</h3>' + chk('dims', catC, cfg.dims) +
        '<h3 style="margin-top:.6rem">Drivers</h3>' + chk('drivers', numC, cfg.drivers) +
        '<h3 style="margin-top:.6rem">Extra metrics</h3>' + chk('metrics', numC, cfg.metrics) +
        '<button class="btn primary" type="submit" style="margin-top:.6rem">Apply and re-run</button> <span class="small muted" id="roleMsg"></span></form></section>'));
      cells.push(span(5, card('data.quality', 'Quality score ' + st.quality.score + '/100 — ' + st.quality.duplicates + ' duplicates removed, ' + U.sum(Object.values(st.quality.imputed).map((x) => x.count)) + ' blanks imputed', 'Sentinel', qualityBody(st))));
      cells.push(span(12, '<section class="card"><header><h2>Schema</h2><span class="sub">' + cols.length + ' columns · ' + st.pii.columns.length + ' PII masked</span></header><div class="tablewrap"><table><thead><tr><th>Column</th><th>Type</th><th>Role</th><th>PII</th><th class="num">Missing</th><th class="num">Distinct</th></tr></thead><tbody>' +
        cols.map((c) => '<tr><td class="mono">' + esc(c.name) + '</td><td>' + esc(c.type) + '</td><td>' + esc(c.role) + '</td><td>' + (c.pii ? '<span class="badge warn">! ' + esc(c.piiReason) + '</span>' : '—') + '</td><td class="num">' + pctAbs(c.missingPct, 1) + '</td><td class="num">' + (c.unique !== undefined ? c.unique.toLocaleString('en-US') : '—') + '</td></tr>').join('') + '</tbody></table></div>' +
        (sc.columns.some((c) => c.hidden) ? note(sc.columns.filter((c) => c.hidden).length + ' ground-truth column(s) starting with "_" are hidden from every agent and used only for scoring.') : '') + '</section>'));
      const as = cfg.assumptions, LBL = { safetyStockDays: 'Safety stock (days)', carryingCost: 'Carrying cost (/yr)', analystHours: 'Analyst hours per investigation', analystCost: 'Analyst cost ($/h)', cyclesPerYear: 'Investigation cycles per year', segmentUplift: 'Segment uplift', fraudLoss: 'Fraud loss rate' };
      cells.push(span(12, '<section class="card"><header><h2>Assumptions — total value identified <span id="asTotal" class="num">' + money(st.impact.total) + '</span></h2><span class="sub">re-runs the Strategist instantly</span></header><form id="asForm" class="form-grid">' +
        Object.keys(as).filter((k) => typeof as[k] === 'number').map((k) => '<label>' + esc(LBL[k] || k) + '<input type="number" step="any" min="0" data-as="' + esc(k) + '" value="' + esc(as[k]) + '"></label>').join('') + '</form><div id="asActions" style="margin-top:.8rem">' + actionsCard(5) + '</div></section>'));
    }
    $('view').innerHTML = h + grid(cells);
    bindData();
  }
  function qualityBody(st) {
    const qy = st.quality, n = qy.rowsIn || 1, miss = U.sum(Object.values(qy.missing));
    const rows = [
      { label: 'Exact duplicates', sub: qy.duplicates ? 'removed' : 'none', value: qy.duplicates / n, display: qy.duplicates.toLocaleString('en-US') },
      { label: 'Blank cells', sub: Object.entries(qy.imputed).map(([k, v]) => k + ' → median ' + U.fmtNum(v.value)).join('; ') || 'none', value: miss / n, display: miss.toLocaleString('en-US') },
      { label: 'Invalid time / target', sub: qy.badTime + qy.badTarget ? 'dropped' : 'none', value: (qy.badTime + qy.badTarget) / n, display: String(qy.badTime + qy.badTarget) },
      { label: 'Outliers (robust z > 10)', sub: 'kept, flagged for Hawk', value: U.sum(Object.values(qy.outliers)) / n, display: String(U.sum(Object.values(qy.outliers))) },
    ];
    return barRows(rows.map((r) => Object.assign(r, { display: r.display + ' · ' + pctAbs(r.value, 2) })), Math.max(0.01, ...rows.map((r) => r.value))) + note(qy.rowsIn.toLocaleString('en-US') + ' rows in → ' + qy.rowsOut.toLocaleString('en-US') + ' rows out.');
  }
  function loadText(text, name) {
    try {
      const ds = A.datasetFromCSV(text, name);
      if (!ds.rows.length) throw new Error('no rows found');
      if (!ds.config.time || !ds.config.target) throw new Error('need a date column (YYYY-MM-DD) and a numeric column');
      S.upload = ds; S.key = 'upload'; S.assumptions = {};
      $('dataset').value = 'upload';
      X.runMesh(ds);
    } catch (e) { const m = $('upMsg'); if (m) { m.textContent = 'Could not read this file: ' + e.message; m.className = 'small status-bad'; } }
  }
  function readFile(f) {
    if (!f) return;
    const m = $('upMsg');
    if (f.size > MAX_BYTES) { m.textContent = 'File is larger than 60 MB.'; m.className = 'small status-bad'; return; }
    m.textContent = 'Reading ' + f.name + '…'; m.className = 'small muted';
    const rd = new FileReader();
    rd.onload = () => loadText(String(rd.result), f.name.replace(/\.csv$/i, ''));
    rd.onerror = () => { m.textContent = 'Could not read the file.'; m.className = 'small status-bad'; };
    rd.readAsText(f);
  }
  function bindData() {
    qa('[data-load]').forEach((b) => b.addEventListener('click', () => {
      const k = b.getAttribute('data-load'); S.key = k; S.assumptions = {}; $('dataset').value = k; X.runMesh(X.datasetFor(k));
    }));
    const drop = $('drop');
    ['dragenter', 'dragover'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
    drop.addEventListener('drop', (e) => readFile(e.dataTransfer && e.dataTransfer.files[0]));
    $('file').addEventListener('change', (e) => readFile(e.target.files[0]));
    const rf = $('roleForm');
    if (rf) rf.addEventListener('submit', (e) => {
      e.preventDefault();
      const cfg = U.clone(S.ds.config || S.st.config), get = (g) => qa('[data-grp="' + g + '"]:checked').map((c) => c.value);
      cfg.time = $('rTime').value; cfg.target = $('rTarget').value; cfg.group = $('rGroup').value || null;
      cfg.dims = get('dims'); cfg.drivers = get('drivers').filter((d) => d !== cfg.target);
      cfg.metrics = [cfg.target].concat(get('metrics').filter((m) => m !== cfg.target && !cfg.drivers.includes(m)));
      if (cfg.metrics.length === 1) cfg.metrics.push('__count');
      cfg.entity = cfg.entity.filter((x) => cfg.dims.includes(x)); if (!cfg.entity.length && cfg.dims.length) cfg.entity = [cfg.dims[cfg.dims.length - 1]];
      if (cfg.pairs && !cfg.pairs.every((p) => cfg.dims.includes(p))) cfg.pairs = null;
      if (cfg.group && !cfg.dims.includes(cfg.group)) cfg.dims.push(cfg.group);
      if (!cfg.dims.length) { $('roleMsg').textContent = 'Pick at least one dimension.'; return; }
      X.runMesh(Object.assign({}, S.ds, { config: cfg }));
    });
    const af = $('asForm');
    if (af) af.addEventListener('input', () => {
      const vals = {}; let ok = true;
      qa('[data-as]').forEach((i) => { const v = Number(i.value); if (i.value === '' || !isFinite(v) || v < 0) ok = false; else vals[i.getAttribute('data-as')] = v; });
      if (!ok) return;
      S.assumptions = Object.assign({}, S.assumptions || {}, vals); S.st = A.reprice(S.st, S.assumptions);
      $('asTotal').textContent = money(S.st.impact.total);
      $('asActions').innerHTML = actionsCard(5);
    });
  }

  /* ---------- 9. Security & audit ---------- */
  function vSecurity() {
    const st = S.st;
    if (S.tamperedFor !== st.audit) S.tampered = null;
    const log = S.tampered || st.audit;
    let h = viewHead('Security & audit', st.audit.length + ' audit entries');
    h += grid([
      span(12, '<section class="card"><header><h2>Hash-chained audit log — each entry stores SHA-256(prev | i | time | actor | action | detail)</h2></header>' +
        '<div class="filters"><button class="btn primary" id="verifyBtn" type="button">Verify chain</button><button class="btn" id="tamperBtn" type="button">' + (S.tampered ? 'Restore original' : 'Tamper demo') + '</button><span id="verifyOut" class="small" role="status" aria-live="polite"></span></div>' +
        '<div class="tablewrap" style="max-height:520px;overflow:auto"><table><thead><tr><th class="num">#</th><th>Time (UTC)</th><th>Actor</th><th>Action</th><th>Detail</th><th>Prev</th><th>Hash</th></tr></thead><tbody id="auditBody">' +
        log.map((e) => '<tr data-i="' + e.i + '"><td class="num">' + e.i + '</td><td class="small">' + esc(e.ts.replace('T', ' ').slice(0, 19)) + '</td><td>' + esc(e.actor) + '</td><td class="mono">' + esc(e.action) + '</td><td class="small">' + esc(e.detail) + '</td><td class="mono">' + esc(e.prev.slice(0, 8)) + '</td><td class="mono">' + esc(e.hash.slice(0, 8)) + '</td></tr>').join('') + '</tbody></table></div></section>'),
      span(6, '<section class="card"><header><h2>Roles</h2></header><ul class="brief"><li><b>Analyst</b> sees everything: coefficients, logs, the what-if and role mapping.</li><li><b>Executive</b> sees the headline, KPIs, brief and ranked actions; technical panels (coefficients, message logs) are hidden.</li><li><b>Auditor</b> sees the audit chain, every Critic verdict and masked data; editing controls are hidden.</li><li>PII is masked for every role: only Guardian sees raw values, and it replaces them before any other agent runs.</li></ul></section>'),
      span(6, '<section class="card"><header><h2>Privacy</h2></header><ul class="brief"><li>All processing happens in this browser tab. The page makes no network requests: its Content-Security-Policy sets <span class="mono">connect-src \'none\'</span>.</li><li>Uploaded CSV values are treated as text and escaped before display.</li>' +
        (st.pii.columns.length ? '<li>Masked this run: ' + st.pii.columns.map((c) => '<span class="mono">' + esc(c.column) + '</span> (' + esc(c.reason) + ', e.g. ' + esc(c.example) + ')').join(', ') + ' across ' + st.pii.maskedRows.toLocaleString('en-US') + ' rows, with FNV-1a tokens.</li>' : '<li>No PII columns detected in this dataset.</li>') +
        '</ul></section>'),
      span(12, '<section class="card"><header><h2>Critic verdicts — ' + st.verdicts.filter((v) => v.status === 'verified').length + ' verified, ' + st.verdicts.filter((v) => v.status === 'rejected').length + ' rejected</h2><span class="sub">material findings</span></header><div class="tablewrap" style="max-height:420px;overflow:auto"><table><thead><tr><th>Finding</th><th>Agent</th><th>Status</th><th>Reason</th></tr></thead><tbody>' +
        st.verdicts.filter((v) => v.type !== 'anomaly' || !/^Immaterial/.test(v.reason)).map((v) => '<tr class="' + (v.status === 'rejected' ? 'rej' : '') + '"><td>' + esc(v.title) + '</td><td>' + esc(agentName(v.agent)) + '</td><td>' + statusBadge(v) + '</td><td class="small">' + esc(v.reason) + '</td></tr>').join('') + '</tbody></table></div></section>'),
    ]);
    $('view').innerHTML = h;
    $('verifyBtn').addEventListener('click', () => {
      const bad = A.verifyAudit(S.tampered || st.audit), out = $('verifyOut');
      qa('#auditBody tr').forEach((r) => { r.style.background = ''; });
      if (bad < 0) { out.textContent = '✓ Chain intact: all ' + st.audit.length + ' hashes and back-links verify.'; out.className = 'small status-ok'; }
      else {
        out.textContent = '✕ Verification failed at entry #' + bad + ': its stored hash no longer matches its content.'; out.className = 'small status-bad';
        const r = q('#auditBody tr[data-i="' + bad + '"]'); if (r) { r.style.background = 'var(--accent-soft)'; r.scrollIntoView({ block: 'nearest' }); }
      }
    });
    $('tamperBtn').addEventListener('click', () => {
      if (S.tampered) S.tampered = null;
      else {
        S.tampered = st.audit.map((e) => Object.assign({}, e)); S.tamperedFor = st.audit;
        const k = Math.floor(S.tampered.length / 2);
        S.tampered[k].detail = S.tampered[k].detail.replace(/\d/, (d) => String((+d + 1) % 10)) + (/\d/.test(S.tampered[k].detail) ? '' : ' (edited)');
      }
      vSecurity();
      if (S.tampered) { const out = $('verifyOut'); out.textContent = 'Entry #' + Math.floor(S.tampered.length / 2) + ' was edited in memory (one digit changed). Press Verify chain.'; out.className = 'small status-warn'; }
    });
  }

  /* ---------- 10. Skills & blueprint ---------- */
  const SKILLS = [
    ['Technical tools', [['SQL (DuckDB) cross-checks of daily totals, movers, duplicates', 'data'], ['Python validator vs statsmodels / scikit-learn', 'forecast'], ['Static web app, SVG and canvas 3D charts, no build step', 'overview'], ['Data contracts, reconciliation, SHA-256 run IDs and lineage', 'data']]],
    ['Programming & statistics', [['OLS / WLS from normal equations with t-tests', 'drivers'], ['Robust z-scores, Welch t-tests, Page-Hinkley', 'anomalies'], ['SHA-256 hash chain written from scratch', 'security'], ['Simplex-constrained least squares (FISTA) and Newey–West errors', 'act']]],
    ['Advanced statistical modeling', [['Holt-Winters, regression and ensemble forecasts with conformal bands', 'forecast'], ['Isolation forest; k-means + PCA segmentation', 'segments'], ['Fixed-share Hedge online learning with drift retraining', 'learning'], ['Monte Carlo scenarios with block-bootstrapped residuals', 'decide'], ['Synthetic control and difference-in-differences', 'act']]],
    ['Analytical thinking', [['Critic agent rejects immaterial or unexplained findings', 'anomalies'], ['Leakage screen; honest two-fold backtest', 'forecast'], ['Structural breaks modelled as interventions', 'overview'], ['LMDI driver tree from KPI to root cause', 'tree']]],
    ['Business acumen', [['Ranked actions with $ impact and editable assumptions', 'data'], ['Marketing ROI and budget reallocation', 'drivers'], ['Mix / rate attribution waterfall', 'drivers'], ['Budget optimiser, goal-seek and profit surface', 'decide'], ['Insight scores, Now-what cards and a decision log', 'act']]],
    ['Communication', [['Generated headline and executive brief', 'overview'], ['Every chart explains what, how to read, so what', 'forecast'], ['Ask AXIOM natural-language answers', 'overview']]],
  ];
  function vSkills() {
    let h = viewHead('Skills & blueprint');
    h += grid([
      span(12, '<section class="card"><header><h2>Competency matrix</h2><span class="sub">each feature links to where it runs</span></header><div class="tablewrap"><table class="matrix"><thead><tr><th>Competency</th><th>Demonstrated by</th></tr></thead><tbody>' +
        SKILLS.map(([c, fs]) => '<tr><td>' + esc(c) + '</td><td><ul style="margin:0;padding-left:1.1rem">' + fs.map(([f, v]) => '<li>' + esc(f) + ' — <a href="#' + v + '">' + esc(LABELS[v]) + '</a></li>').join('') + '</ul></td></tr>').join('') + '</tbody></table></div></section>'),
      span(12, '<section class="card"><header><h2>Production blueprint</h2><span class="sub">how this demo maps to a deployed system</span></header><div class="chart" data-plot="arch"></div>' +
        '<ul class="brief small"><li><b>Streaming ingest:</b> Kafka / Kinesis topics replace the CSV loader; Guardian masks PII at the edge.</li><li><b>Feature store:</b> daily aggregates and driver features (Feast or warehouse tables) feed every agent consistently.</li><li><b>Agent runtime:</b> the same pub/sub contract as the in-browser bus, with agents as workers and the Conductor as an orchestrator (e.g. Temporal).</li><li><b>LLM narrator:</b> <span class="mono">agents.narrator.llm</span> is the extension point; the rule-based Narrator stays as the grounded fallback and the Critic checks every number it writes.</li><li><b>BI / alerts:</b> verified findings push to dashboards, Slack and ticketing; the audit chain is persisted append-only.</li></ul></section>'),
    ]);
    $('view').innerHTML = h;
    arch(q('[data-plot=arch]'));
  }
  function arch(el) {
    const stages = [['Streaming ingest', 'events · CSV · CDC'], ['Feature store', 'daily aggregates'], ['Agent runtime', '11 agents + Conductor'], ['LLM narrator', 'grounded, Critic-checked'], ['BI / alerts', 'dashboards · tickets']];
    mount(el, (el, W) => {
      const vert = W < 720, n = stages.length;
      const bw = vert ? Math.min(300, W - 20) : (W - 16 * (n - 1)) / n, bh = 64, gap = vert ? 26 : 16;
      const H = vert ? n * bh + (n - 1) * gap + 8 : bh + 40;
      let s = '<svg width="' + W + '" height="' + H + '" role="img" aria-label="Production architecture">';
      stages.forEach(([t, sub], i) => {
        const x = vert ? (W - bw) / 2 : i * (bw + gap), y = vert ? i * (bh + gap) + 4 : 20, hub = i === 2;
        s += '<rect x="' + x.toFixed(1) + '" y="' + y + '" width="' + bw.toFixed(1) + '" height="' + bh + '" rx="12" style="fill:' + (hub ? 'var(--ink)' : 'var(--panel-2)') + ';stroke:' + (hub ? 'var(--ink)' : 'var(--line)') + '"/>';
        s += '<text x="' + (x + bw / 2).toFixed(1) + '" y="' + (y + 28) + '" text-anchor="middle" class="lbl-strong"' + (hub ? ' style="fill:var(--ground)"' : '') + '>' + esc(t) + '</text>';
        s += '<text x="' + (x + bw / 2).toFixed(1) + '" y="' + (y + 47) + '" text-anchor="middle"' + (hub ? ' style="fill:var(--ground)"' : '') + '>' + esc(sub) + '</text>';
        if (i < n - 1) s += vert ? '<path d="M' + (W / 2) + ',' + (y + bh + 3) + 'v' + (gap - 8) + 'm-5,-6l5,6l5,-6" style="stroke:var(--accent);stroke-width:2;fill:none"/>' : '<path d="M' + (x + bw + 2).toFixed(1) + ',' + (y + bh / 2) + 'h' + (gap - 4) + 'm-6,-5l6,5l-6,5" style="stroke:var(--accent);stroke-width:2;fill:none"/>';
      });
      el.innerHTML = s + '</svg>';
    });
  }

  Object.assign(VIEWS, { mesh: vMesh, forecast: vForecast, anomalies: vAnomalies, drivers: vDrivers, segments: vSegments, learning: vLearning, data: vData, security: vSecurity, skills: vSkills });
  X.extra = { spark, dotCI, xyChart, waterfall, scatter, stacked };
  if (S.st) X.render();
})();

/* ======================================================================
   v1.1 views (SPEC §12): Decide (scenarios, Monte Carlo fan, tornado, optimiser, goal-seek).
   Every data-derived string is passed through esc(); numbers come from AXIOM.decide.
   ====================================================================== */
(function () {
  'use strict';
  const A = window.AXIOM, U = A.U, X = A.ui._;
  const { esc, S, $, money, pct, num, mount, niceTicks, axisFmt, bindTips, card, viewHead, VIEWS, LABELS, showTip, hideTip, reduced } = X;
  const q = (sel, root) => (root || document).querySelector(sel);
  const qa = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const grid = (cells) => '<div class="grid" style="margin-top:1rem">' + cells.join('') + '</div>';
  const span = (n, html) => '<div class="span-' + n + '">' + html + '</div>';
  const note = (t) => '<p class="small muted">' + esc(t) + '</p>';
  const pct0 = (x) => (x * 100).toFixed(0) + '%';

  /* Fan chart: cumulative total minus the target pace, so the target is the zero line and the bands fan out around it. */
  function fanChart(el, o) {
    mount(el, (el, W) => {
      const H = o.height || 260, narrow = W < 520, m = { l: narrow ? 56 : 68, r: narrow ? 70 : 104, t: 12, b: 30 };
      const n = o.p50.length, iw = Math.max(20, W - m.l - m.r), ih = H - m.t - m.b;
      // target pace follows the forecast's daily shape (weekly pattern), so zero means "on track for the target"
      const cp = []; o.shape.reduce((a, v, i) => (cp[i] = a + v), 0); const tot = cp[n - 1] || 1, pace = (i) => o.target * cp[i] / tot;
      const G = {}; ['p5', 'p25', 'p50', 'p75', 'p95'].forEach((k) => { G[k] = o[k].map((v, i) => v - pace(i)); });
      const lo0 = Math.min(0, ...G.p5), hi0 = Math.max(0, ...G.p95), yt = niceTicks(lo0, hi0, narrow ? 3 : 4);
      const yl = Math.min(lo0, yt[0]), yh = Math.max(hi0, yt[yt.length - 1]);
      const x = (i) => m.l + (n > 1 ? (i / (n - 1)) * iw : 0), y = (v) => m.t + ih - ((v - yl) / (yh - yl || 1)) * ih;
      const line = (a) => a.map((v, i) => x(i).toFixed(1) + ',' + y(v).toFixed(1)).join('L');
      const band = (a, b) => 'M' + line(a) + 'L' + b.map((_, i) => x(n - 1 - i).toFixed(1) + ',' + y(b[n - 1 - i]).toFixed(1)).join('L') + 'Z';
      const sfmt = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + money(Math.abs(v));
      let s = '<svg width="' + W + '" height="' + H + '" role="img" aria-label="' + esc(o.aria) + '">';
      s += '<g class="grid">' + yt.map((t) => '<line x1="' + m.l + '" x2="' + (m.l + iw) + '" y1="' + y(t).toFixed(1) + '" y2="' + y(t).toFixed(1) + '"/>').join('') + '</g>';
      s += yt.map((t) => '<text x="' + (m.l - 6) + '" y="' + (y(t) + 4).toFixed(1) + '" text-anchor="end">' + esc(axisFmt(sfmt)(t)) + '</text>').join('');
      const xt = narrow ? [0, n - 1] : [0, Math.floor((n - 1) / 2), n - 1];
      s += xt.map((i) => '<text x="' + x(i).toFixed(1) + '" y="' + (H - 10) + '" text-anchor="middle">day ' + (i + 1) + '</text>').join('');
      s += '<path d="' + band(G.p5, G.p95) + '" style="fill:var(--accent);opacity:.14;stroke:none"/>';
      s += '<path d="' + band(G.p25, G.p75) + '" style="fill:var(--accent);opacity:.3;stroke:none"/>';
      s += '<path d="M' + x(0).toFixed(1) + ',' + y(0).toFixed(1) + 'L' + x(n - 1).toFixed(1) + ',' + y(0).toFixed(1) + '" style="stroke:var(--ink);stroke-width:1.5;stroke-dasharray:5 4"/>';
      s += '<path d="M' + line(G.p50) + '" style="stroke:var(--accent);stroke-width:2;fill:none"/>';
      const yT = y(0), yM = y(G.p50[n - 1]), sep = Math.abs(yT - yM) < 16 ? (yM > yT ? 16 : -16) : 0;
      s += '<text x="' + (x(n - 1) + 6).toFixed(1) + '" y="' + (yT + 4).toFixed(1) + '" class="lbl-strong">target</text>';
      s += '<text x="' + (x(n - 1) + 6).toFixed(1) + '" y="' + (yT + 4 + (sep || yM - yT)).toFixed(1) + '">median</text>';
      const cw = iw / Math.max(1, n - 1);
      s += o.p50.map((v, i) => '<rect x="' + (x(i) - cw / 2).toFixed(1) + '" y="' + m.t + '" width="' + cw.toFixed(1) + '" height="' + ih + '" style="fill:transparent" data-tip="' + esc('Day ' + (i + 1) + ' (' + o.dates[i] + ')\nCumulative median ' + money(v) + ' (' + sfmt(G.p50[i]) + ' vs pace)\n50%: ' + money(o.p25[i]) + '–' + money(o.p75[i]) + '\n90%: ' + money(o.p5[i]) + '–' + money(o.p95[i])) + '"/>').join('');
      el.innerHTML = s + '</svg>';
      bindTips(el);
    });
  }
  /* Tornado: HTML rows; each bar spans low → high around the base (centre line). */
  function tornadoRows(t, fmt) {
    if (!t.bars.length) return note('No inputs to vary.');
    const lo = Math.min(...t.bars.map((b) => b.low), t.base), hi = Math.max(...t.bars.map((b) => b.high), t.base), span0 = hi - lo || 1;
    const P = (v) => ((v - lo) / span0) * 100, c = P(t.base);
    return '<div class="rows tornado">' + t.bars.map((b) => '<div class="row" title="' + esc(b.input + ': ' + fmt(b.low) + ' to ' + fmt(b.high)) + '"><div>' + esc(b.input) + '<div class="small muted">' + esc(b.lowLabel + ' → ' + b.highLabel) + '</div></div><div class="track">' +
      (b.low < t.base ? '<div class="fill" style="left:' + P(b.low).toFixed(2) + '%;width:' + (c - P(b.low)).toFixed(2) + '%"></div>' : '') +
      (b.high > t.base ? '<div class="fill acc" style="left:' + c.toFixed(2) + '%;width:' + (P(b.high) - c).toFixed(2) + '%"></div>' : '') +
      '<div class="tick" style="left:calc(' + c.toFixed(2) + '% - 1px)"></div><span class="val">±' + esc(fmt(b.swing / 2)) + '</span></div></div>').join('') + '</div>';
  }

  /* ---------- Decide view ---------- */
  function dstate(st) {
    if (S.dec && S.dec.st === st) return S.dec;
    const ctx = A.decide.prepare(st);
    S.dec = { st, ctx, inputs: st.decide.scenarios.map((s) => JSON.parse(JSON.stringify(s.inputs))), res: st.decide.scenarios.map((s) => ({ det: s.det, mc: s.mc })), target: ctx ? ctx.actualLast : 0, sel: 0, timer: null };
    return S.dec;
  }
  function vDecide() {
    const st = S.st, dc = st.decide;
    if (!dc) { $('view').innerHTML = viewHead('Decide') + '<p class="muted">Decision support needs a forecast.</p>'; return; }
    const D = dstate(st), c = D.ctx, tgt = st.config.target, kl = c.kpi === 'contribution' ? 'contribution' : tgt;
    const names = dc.scenarios.map((s) => s.name), b = D.res[0];
    let h = viewHead('Decide', 'scenarios for the next ' + c.h + ' days');
    const cells = [];
    // scenario table: inputs on top, outcomes below
    const inRow = (label, key, unit, hint) => '<tr><th scope="row">' + esc(label) + (hint ? '<div class="small muted">' + esc(hint) + '</div>' : '') + '</th>' + names.map((_, k) => '<td class="num c' + k + '"><input type="number" class="sc-in" data-k="' + k + '" data-key="' + esc(key) + '" step="' + (unit === '%' ? '1' : '0.1') + '" aria-label="' + esc(label + ', ' + names[k]) + '" value="' + esc(inVal(D.inputs[k], key, unit)) + '"> <span class="small muted">' + esc(unit) + '</span></td>').join('') + '</tr>';
    const pick = (nm) => '<div class="filters' + (nm === 'scSelN' ? ' narrow-only' : '') + '" role="radiogroup" aria-label="Scenario shown">' + names.map((n, k) => '<label class="small"><input type="radio" name="' + nm + '" value="' + k + '"' + (k === D.sel ? ' checked' : '') + '> ' + esc(n) + '</label>').join('') + '</div>';
    let tbl = pick('scSelN') + '<div class="tablewrap"><table class="scen show-' + D.sel + '"><thead><tr><th scope="col">Input / outcome</th>' + names.map((n, k) => '<th scope="col" class="num c' + k + '">' + esc(n) + '<div class="small muted" style="font-weight:400">' + esc(dc.scenarios[k].note) + '</div></th>').join('') + '</tr></thead><tbody>';
    c.drivers.forEach((d) => { tbl += inRow(d.name + (d.log ? ' change' : ' change (units)'), 'drv:' + d.name, d.log ? '%' : 'Δ', (d.verified ? 'β ' + d.beta.toFixed(3) : 'not significant: β ' + d.beta.toFixed(3) + ', p ' + d.p.toFixed(2))); });
    tbl += inRow('Market shock', 'shock', '%', 'demand outside the drivers');
    if (c.margin !== null) tbl += inRow('Unit cost inflation', 'cost', '%', 'margin today ' + (c.margin * 100).toFixed(1) + '%');
    tbl += '</tbody><tbody id="scOut"></tbody></table></div>';
    tbl += '<div class="filters" style="margin-top:.6rem"><label class="small" for="scTarget">Target ' + esc(tgt) + ' (next ' + c.h + ' days)</label><input type="number" id="scTarget" step="1000" value="' + Math.round(D.target) + '" style="width:10rem"><span class="small muted">default: last ' + c.h + " days' actual</span><button class=\"btn\" id=\"scReset\" type=\"button\">Reset scenarios</button></div>";
    cells.push(span(12, card('decide.scenarios', 'Base case: ' + money(b.det.kpi) + ' ' + kl + '; ' + pct0(b.mc.pHit) + ' chance of beating the last ' + c.h + " days' " + tgt, { html: '<span id="scSub">10,000 simulations per scenario</span>' }, tbl)));
    cells.push(span(7, card('decide.fan', 'Ahead of or behind target? Cumulative ' + tgt + ' vs target pace, next ' + c.h + ' days', 'Monte Carlo · 10,000 futures', pick('scSel') + '<div class="chart" data-plot="fan"></div><div class="legend"><span style="--c:var(--accent)">Median</span><span style="--c:color-mix(in srgb, var(--accent) 45%, transparent)">50% and 90% of futures</span><span style="--c:var(--ink)">Target pace (0 = on target)</span></div>')));
    cells.push(span(5, card('decide.tornado', 'What moves ' + kl + ' most', { html: '<span id="tnSub"></span>' }, '<div id="tnBody"></div>')));
    const op = dc.optimiser;
    cells.push(span(7, card('decide.optimiser', op ? 'Best split of the ' + op.driver + ' budget across ' + op.groupDim : 'Budget optimiser', op ? 'annual · response curves from Lens' : '',
      op ? '<div class="filters"><label class="small" for="opBudget">Budget /yr</label><input type="number" id="opBudget" step="10000" value="' + Math.round(op.budget) + '" style="width:10rem"><button class="btn" id="opReset" type="button">Current budget</button></div><div id="opBody"></div>' : note('Needs a spend-like driver (summed per day) and a group dimension, e.g. marketing_spend by region. Assign them on the Data view.'))));
    const kpis = [['revenue', tgt]].concat(c.margin !== null ? [['gp', 'gross profit']] : []).concat(c.kpi === 'contribution' ? [['contribution', 'contribution']] : []);
    const levers = c.drivers.map((d) => [d.name, d.name]).concat([['shock', 'market shock']]);
    cells.push(span(5, card('decide.goalseek', 'Goal-seek: what change reaches a target?', 'from the selected scenario',
      '<div class="form-grid"><label>Outcome<select id="gsKpi">' + kpis.map(([k, l]) => '<option value="' + k + '"' + (k === c.kpi ? ' selected' : '') + '>' + esc(l) + '</option>').join('') + '</select></label>' +
      '<label>Target (next ' + c.h + ' days)<input type="number" id="gsTarget" step="1000"></label><label>Lever<select id="gsLever">' + levers.map(([k, l]) => '<option value="' + esc(k) + '">' + esc(l) + '</option>').join('') + '</select></label></div>' +
      '<div id="gsOut" class="answer" style="margin:.6rem 0 0" aria-live="polite"></div>')));
    const SF = A.decide.surface(st);
    if (SF) cells.push(span(12, card('decide.surface', 'Profit surface: contribution for every ' + SF.price + ' × ' + SF.spend + ' mix', sub3d('surface', 'next ' + SF.h + ' days · M11 model'), body3d('surface'))));
    h += grid(cells);
    $('view').innerHTML = h;
    if (SF) { surfaceScene(q('[data-s3=surface]'), SF); bind2d('surface', (el) => surface2d(el, SF)); }
    renderOutputs(); renderSelected(); bindDecide();
    if (op) renderOpt(op);
    q('#gsTarget').value = Math.round((D.res[D.sel].det[c.kpi === 'contribution' ? 'contribution' : 'revenue'] || 0) * 1.05);
    goalSeek();
  }
  function inVal(inp, key, unit) {
    const v = key === 'shock' ? inp.shock : key === 'cost' ? inp.cost : (inp.changes[key.slice(4)] || 0);
    return unit === '%' ? +(v * 100).toFixed(2) : +v.toFixed(3);
  }
  function renderOutputs() {
    const D = S.dec, c = D.ctx, tgt = S.st.config.target, R = D.res;
    const row = (label, f, cls) => '<tr class="' + (cls || '') + '"><th scope="row">' + esc(label) + '</th>' + R.map((r, k) => '<td class="num c' + k + '">' + f(r, k) + '</td>').join('') + '</tr>';
    let o = row(tgt, (r) => esc(money(r.det.revenue)), 'out-first');
    if (c.margin !== null) o += row('Gross profit', (r) => esc(money(r.det.gp)));
    if (c.spend0 !== null) o += row(c.spend, (r) => esc(money(r.det.spend)));
    if (c.kpi === 'contribution') o += row('Contribution', (r) => '<b>' + esc(money(r.det.contribution)) + '</b>');
    o += row('Simulated 90% range of ' + (c.kpi === 'contribution' ? 'contribution' : tgt), (r) => esc(money(r.mc.kpi.p5) + '–' + money(r.mc.kpi.p95)));
    o += row('Downside risk (P5 − median)', (r) => esc(money(r.mc.downside)));
    o += row('Chance ' + tgt + ' ≥ target', (r) => '<b>' + esc(pct0(r.mc.pHit)) + '</b>');
    $('scOut').innerHTML = o;
  }
  function renderSelected() {
    const D = S.dec, c = D.ctx, r = D.res[D.sel], name = S.st.decide.scenarios[D.sel].name;
    fanChart(q('[data-plot=fan]'), Object.assign({}, r.mc.fan, { target: D.target, shape: c.path, aria: name + ': cumulative ' + S.st.config.target + ' percentiles over ' + c.h + ' days; median ' + money(r.mc.fan.p50[c.h - 1]) + ', 90% range ' + money(r.mc.fan.p5[c.h - 1]) + ' to ' + money(r.mc.fan.p95[c.h - 1]) }));
    const t = A.decide.tornado(c, D.inputs[D.sel], r.mc);
    $('tnSub').textContent = name + ' · base ' + money(t.base);
    $('tnBody').innerHTML = tornadoRows(t, money);
  }
  function recompute(k) {
    const D = S.dec, inp = D.inputs[k];
    D.res[k] = { det: A.decide.evaluate(D.ctx, inp), mc: A.decide.simulate(D.ctx, inp, { seed: S.st.decide.seed, target: D.target }) };
  }
  function bindDecide() {
    const D = S.dec;
    const schedule = (ks) => { clearTimeout(D.timer); D.timer = setTimeout(() => { ks.forEach(recompute); renderOutputs(); renderSelected(); goalSeek(); }, 120); };
    qa('.sc-in').forEach((el) => el.addEventListener('input', () => {
      const k = +el.getAttribute('data-k'), key = el.getAttribute('data-key'), raw = Number(el.value);
      if (!isFinite(raw)) return;
      const inp = D.inputs[k], isPct = key === 'shock' || key === 'cost' || (key.startsWith('drv:') && D.ctx.drivers.find((d) => d.name === key.slice(4)).log);
      const v = isPct ? U.clamp(raw / 100, -0.9, 3) : raw;
      if (key === 'shock') inp.shock = v; else if (key === 'cost') inp.cost = v; else { if (v) inp.changes[key.slice(4)] = v; else delete inp.changes[key.slice(4)]; }
      schedule([k]);
    }));
    $('scTarget').addEventListener('input', () => { const v = Number($('scTarget').value); if (isFinite(v) && v > 0) { D.target = v; schedule([0, 1, 2]); } });
    $('scReset').addEventListener('click', () => { S.dec = null; vDecide(); });
    qa('input[name=scSel], input[name=scSelN]').forEach((el) => el.addEventListener('change', () => {
      D.sel = +el.value;
      qa('input[name=scSel], input[name=scSelN]').forEach((r) => { r.checked = +r.value === D.sel; });
      q('table.scen').className = 'scen show-' + D.sel;
      renderSelected(); goalSeek();
    }));
    ['gsKpi', 'gsTarget', 'gsLever'].forEach((id) => $(id).addEventListener('input', goalSeek));
    if ($('opBudget')) {
      $('opBudget').addEventListener('input', () => { const v = Number($('opBudget').value); if (isFinite(v) && v > 0) renderOpt(A.decide.optimise(S.st, { budget: v })); });
      $('opReset').addEventListener('click', () => { const op = S.st.decide.optimiser; $('opBudget').value = Math.round(op.budget); renderOpt(op); });
    }
  }
  function renderOpt(op) {
    const r = op.rows.map((g) => '<tr><td>' + esc(g.group) + '</td><td class="num">' + esc(money(g.current)) + '</td><td class="num"><b>' + esc(money(g.optimal)) + '</b>' + (g.atBound ? ' <span class="badge">' + (g.atBound === 'min' ? '−50% floor' : '+50% cap') + '</span>' : '') + '</td><td class="num">' + esc(pct(g.change, 0)) + '</td><td class="num">' + esc(money(g.marginalNow)) + ' → ' + esc(money(g.marginalOpt)) + '</td></tr>').join('');
    $('opBody').innerHTML = (op.feasible ? '' : '<p class="small"><span class="badge warn">! budget outside 50–150% of today; clamped</span></p>') +
      '<div class="tablewrap"><table><thead><tr><th>' + esc(op.groupDim) + '</th><th class="num">Today /yr</th><th class="num">Optimal /yr</th><th class="num">Change</th><th class="num">Gross profit per extra $1</th></tr></thead><tbody>' + r + '</tbody></table></div>' +
      '<p class="small">Gross profit after spend vs today: <b>' + esc(money(op.value)) + '/yr</b> at a budget of ' + esc(money(op.budget)) + (Math.abs(op.budget - op.rows.reduce((t, g) => t + g.current, 0)) < 1 ? ' (10% heuristic: ' + esc(money(op.heuristic)) + '/yr)' : '') + '. Floating budget: spend ' + esc(money(op.free.budget)) + ' for ' + esc(money(op.free.value)) + '/yr.</p>' +
      '<details><summary class="small">How this is computed</summary><div class="formula">' + esc(op.formula) + '</div></details>';
  }
  function goalSeek() {
    const D = S.dec; if (!D || !$('gsOut')) return;
    const kpi = $('gsKpi').value, target = Number($('gsTarget').value), lever = $('gsLever').value;
    if (!isFinite(target)) { $('gsOut').textContent = 'Enter a target.'; return; }
    const g = A.decide.goalSeek(D.ctx, D.inputs[D.sel], lever, target, kpi);
    const d = D.ctx.drivers.find((x) => x.name === lever), fmtV = (v) => (d && !d.log ? (v > 0 ? '+' : '') + v.toFixed(2) + ' units' : pct(v, 1));
    $('gsOut').innerHTML = g.reachable ? 'Change <b>' + esc(lever === 'shock' ? 'market shock' : lever) + '</b> by <b class="num">' + esc(fmtV(g.value)) + '</b> (on top of the ' + esc(S.st.decide.scenarios[D.sel].name.toLowerCase()) + ' case) to reach ' + esc(money(g.achieved)) + '.' : esc(g.note);
  }

  /* ---------- Driver tree view (SPEC §12.2) ---------- */
  const valFmt = (k, v) => (v === null || v === undefined || !isFinite(v) ? '—' : k === 'T' || k === 'TR' ? money(v) : k === 'P' ? U.fmtMoney(v, S.st.config.currency).replace(/(\.\d)$/, '$10') : k === 'UR' || k === 'RE' ? v.toFixed(2) : num(v));
  const fx = (x) => (Math.abs(x) < 0.5 ? '$0' : (x >= 0 ? '+' : '−') + money(Math.abs(x)));
  // diverging bar: centre = 0, pink adds, grey subtracts
  const divBar = (e, max, lbl) => {
    const w = Math.min(50, (Math.abs(e) / (max || 1)) * 50);
    return '<div class="track div"><div class="fill' + (e >= 0 ? ' acc' : '') + '" style="left:' + (e >= 0 ? 50 : 50 - w).toFixed(2) + '%;width:' + w.toFixed(2) + '%"></div><div class="tick" style="left:calc(50% - 1px)"></div><span class="val"' + (e >= 0 ? ' style="left:4px;right:auto"' : '') + '>' + esc(lbl) + '</span></div>';
  };
  function treeRows(a) {
    const out = [], walk = (n, depth) => { out.push({ n, depth }); n.kids.forEach((k) => walk(k, depth + 1)); };
    walk(a.root, 0);
    const max = Math.max(...out.map((o) => Math.abs(o.n.effect)));
    return '<div class="rows tree">' + out.map(({ n, depth }) => '<div class="row" style="--d:' + depth + '"><div class="tlabel"><b>' + esc(n.label) + '</b><div class="small muted">' + esc(valFmt(n.key, n.v0) + ' → ' + valFmt(n.key, n.v1) + (n.pct !== null ? ' (' + pct(n.pct) + ')' : '')) + '</div></div>' + divBar(n.effect, max, fx(n.effect)) + '</div>').join('') + '</div>';
  }
  // volume sub-parts, only when more than one of them actually moved
  const subTxt = (c) => { const m = (c.sub || []).filter((x) => Math.abs(x.effect) >= 0.5); return m.length > 1 ? ' · ' + m.map((x) => x.label + ' ' + fx(x.effect)).join(', ') : ''; };
  function cellRows(cells, dT, offsetting) {
    if (!cells.length) return '<p class="small muted">No segments.</p>';
    const max = Math.max(...cells.map((c) => Math.abs(c.effect)));
    return '<div class="rows">' + cells.map((c) => '<div class="row"><div>' + esc(c.dim + '=' + c.value) + '<div class="small muted">' + esc(c.label + (dT && !offsetting ? ' · ' + pct(c.effect / dT, 0).replace('+', '') + ' of net' : '') + subTxt(c)) + '</div></div>' + divBar(c.effect, max, fx(c.effect)) + '</div>').join('') + '</div>';
  }
  function vTree() {
    const st = S.st, F = st.facts;
    if (!st.tree || !F) { $('view').innerHTML = viewHead('Driver tree') + '<p class="muted">Not available for this dataset.</p>'; return; }
    S.treeSel = S.treeSel && S.treeSel.st === st ? S.treeSel : { st, preset: 'prior', a: st.tree.analyses.prior, dim: null };
    const T = S.treeSel, ids = st.tree.presets, names = { prior: 'Prior 28 days', yoy: 'Same period last year', break: 'Before the break', custom: 'Custom' };
    let h = viewHead('Driver tree', 'root cause of the change in ' + st.config.target);
    h += '<section class="card"><header><h2>Compare</h2><span class="sub">every figure below is recomputed for the chosen windows</span></header><div class="filters" role="radiogroup" aria-label="Comparison window">' +
      ids.concat('custom').map((p) => '<label class="small"><input type="radio" name="trWin" value="' + p + '"' + (p === T.preset ? ' checked' : '') + '> ' + esc(names[p]) + '</label>').join('') + '</div>' +
      '<div class="form-grid" id="trCustom"' + (T.preset === 'custom' ? '' : ' hidden') + '>' + [['trC0', 'Compare from'], ['trC1', 'Compare to'], ['trN0', 'Current from'], ['trN1', 'Current to']].map(([id, l]) => '<label>' + l + '<input type="date" id="' + id + '" min="' + F.dates[0] + '" max="' + F.dates[F.nDays - 1] + '"></label>').join('') + '</div></section>';
    h += '<div id="trBody"></div>';
    $('view').innerHTML = h;
    const setDates = (a) => { [['trC0', a.dates.cmp[0]], ['trC1', a.dates.cmp[1]], ['trN0', a.dates.cur[0]], ['trN1', a.dates.cur[1]]].forEach(([id, v]) => { $(id).value = v; }); };
    setDates(T.a); renderTree();
    qa('input[name=trWin]').forEach((el) => el.addEventListener('change', () => {
      T.preset = el.value; $('trCustom').hidden = T.preset !== 'custom';
      if (T.preset !== 'custom') { T.a = st.tree.analyses[T.preset]; setDates(T.a); renderTree(); } else custom();
    }));
    const custom = () => {
      const ix = (id) => F.dates.indexOf($(id).value), c0 = ix('trC0'), c1 = ix('trC1'), n0 = ix('trN0'), n1 = ix('trN1');
      if ([c0, c1, n0, n1].some((v) => v < 0) || c1 < c0 || n1 < n0) { $('trBody').innerHTML = '<p class="err">Pick valid dates inside ' + esc(F.dates[0] + ' … ' + F.dates[F.nDays - 1]) + ', each range start ≤ end.</p>'; return; }
      T.a = A.tree.analyse(F, A.tree.windows(F, 'custom', { cmp: [c0, c1], cur: [n0, n1] }), { currency: st.config.currency }); renderTree();
    };
    ['trC0', 'trC1', 'trN0', 'trN1'].forEach((id) => $(id).addEventListener('change', () => { if (T.preset === 'custom') custom(); }));
  }
  function renderTree() {
    const T = S.treeSel, a = T.a, tgt = S.st.config.target, dims = Object.keys(a.byDim).sort((x, y) => Math.abs(a.byDim[y][0].effect) - Math.abs(a.byDim[x][0].effect));
    const dim = T.dim && a.byDim[T.dim] ? T.dim : dims[0];
    const cells = [];
    cells.push(span(12, '<section class="card"><header><h2>' + esc(tgt + ' ' + pct(a.pct) + ' (' + fx(a.delta) + ') ' + a.window.label) + '</h2><span class="sub">' + esc(a.dates.cmp.join(' … ') + ' → ' + a.dates.cur.join(' … ')) + '</span></header><ul class="brief">' + a.sentences.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul></section>'));
    cells.push(span(6, card('tree.tree', 'KPI tree: what ' + tgt + "'s change is made of", 'LMDI · parts add up exactly', treeRows(a))));
    cells.push(span(6, card('tree.causes', dim ? 'Root causes by ' + dim : 'Root causes', { html: dims.length > 1 ? '<label class="small">Split by <select id="trDim">' + dims.map((d) => '<option' + (d === dim ? ' selected' : '') + '>' + esc(d) + '</option>').join('') + '</select></label>' : '' },
      dim ? cellRows(a.byDim[dim].slice(0, 8), a.delta, a.offsetting) + (a.offsetting ? '<p class="small muted">' + esc('Moves largely offset: gross movement ' + money(a.gross) + ' vs net ' + fx(a.delta) + ', so shares of the net change are not shown.') + '</p>' : '') : '<p class="small muted">No dimensions.</p>')));
    if (a.drill) cells.push(span(12, card('tree.drill', 'Drill-down: ' + a.drill.within + ' ' + a.drill.label + ' (' + fx(a.drill.parent) + ') by ' + a.drill.dim, 'top cause, one level further', cellRows(a.drill.cells, 0, true))));
    $('trBody').innerHTML = grid(cells);
    // explanation lines follow the window on screen, not only the default one
    const live = A.tree.explain(a, tgt);
    qa('#trBody .explain').forEach((el) => { const e = live[el.getAttribute('data-explain')]; if (!e) return; const d = el.children; d[0].lastChild.textContent = ' ' + e.what; d[1].lastChild.textContent = ' ' + e.read; d[2].lastChild.textContent = ' ' + e.sowhat; });
    if ($('trDim')) $('trDim').addEventListener('change', () => { T.dim = $('trDim').value; renderTree(); });
  }

  /* ---------- 3D on canvas (SPEC §12.3): no library; projection maths from AXIOM.geo3d ---------- */
  const G3 = A.geo3d;
  const cssRGB = (name) => {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    if (v[0] === '#') { const h = v.length === 4 ? v.slice(1).split('').map((c) => c + c).join('') : v.slice(1, 7); return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); }
    const m = v.match(/[\d.]+/g); return m ? m.slice(0, 3).map(Number) : [128, 128, 128];
  };
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const rgb = (c, k = 1) => 'rgb(' + c.map((v) => Math.round(Math.min(255, v * k))).join(',') + ')';
  const dark = () => document.documentElement.getAttribute('data-theme') === 'dark' || (!document.documentElement.getAttribute('data-theme') && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  // sequential ramp (one hue, light → dark in light mode; dark → light in dark mode) and a diverging pink–grey–blue scale
  const seqRamp = (t) => (dark() ? mix([18, 56, 74], [124, 192, 255], t) : mix([214, 232, 251], [11, 74, 153], t));
  const divRamp = (g, lim) => { const t = U.clamp(g / (lim || 1), -1, 1), mid = cssRGB('--context'); return t < 0 ? mix(mid, cssRGB('--accent'), -t) : mix(mid, cssRGB('--s1'), t); };
  /* scene3d: o = { build(): {polys:[{pts, rgb, tip, key}], labels:[{p, text, strong}]}, stops:[{yaw, pitch, note, hl:(poly)=>bool}], aria, height } */
  function scene3d(el, o) {
    const st = { yaw: o.stops[0].yaw, pitch: o.stops[0].pitch, stop: 0, free: false, drag: null, hl: o.stops[0].hl || null, anim: null };
    el.innerHTML = '<div class="filters scene-ctl"><button class="btn" type="button" data-act="tour">Tour: 1 / ' + o.stops.length + '</button><button class="btn" type="button" data-act="free" aria-pressed="false">Free rotate: off</button></div>' +
      '<p class="small tour-note" aria-live="polite"></p><canvas role="img" tabindex="0" style="width:100%;display:block;touch-action:pan-y"></canvas>';
    const cv = el.querySelector('canvas'), noteEl = el.querySelector('.tour-note'), tourB = el.querySelector('[data-act=tour]'), freeB = el.querySelector('[data-act=free]');
    cv.setAttribute('aria-label', o.aria);
    let scene = null, drawn = [], W = 0, H = o.height || 340;
    const draw = () => {
      if (!W) return;
      const dpr = window.devicePixelRatio || 1; cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); cv.style.height = H + 'px';
      const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
      scene = scene || o.build();
      const cam = G3.camera(st.yaw, st.pitch, o.dist || 3.6, o.f || 2.9);
      drawn = G3.render(scene.polys, cam, W, H);
      const panel = rgb(cssRGB('--panel')), acc = rgb(cssRGB('--accent'));
      for (const p of drawn) {
        g.beginPath(); p.scr.forEach((q, i) => (i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y))); g.closePath();
        if (p.fill !== false) { g.fillStyle = rgb(p.rgb, p.light); g.fill(); }
        if (p.edge !== false) { g.strokeStyle = p.edge || panel; g.lineWidth = p.edgeW || 1; g.stroke(); }
        if (st.hl && st.hl(p)) { g.strokeStyle = acc; g.lineWidth = 2.5; g.stroke(); }
      }
      const font = getComputedStyle(document.body).fontFamily;
      for (const l of scene.labels) {
        const q = G3.project(l.p, cam, W, H);
        if (l.dot) { g.beginPath(); g.arc(q.x, q.y, 6, 0, 2 * Math.PI); g.fillStyle = l.accent ? acc : rgb(cssRGB('--ink')); g.fill(); g.lineWidth = 2; g.strokeStyle = panel; g.stroke(); }
        const ty = l.dot ? q.y - 16 : q.y;
        g.font = (l.strong ? '600 ' : '400 ') + '13px ' + font; g.textAlign = l.align || 'center'; g.textBaseline = 'middle';
        g.lineWidth = 4; g.strokeStyle = panel; g.strokeText(l.text, q.x, ty); g.fillStyle = rgb(cssRGB(l.accent ? '--accent-ink' : l.strong ? '--ink' : '--ink-2')); g.fillText(l.text, q.x, ty);
      }
    };
    const go = (k) => {
      st.stop = k; const s0 = o.stops[k]; st.hl = s0.hl || null; noteEl.textContent = s0.note; tourB.textContent = 'Tour: ' + (k + 1) + ' / ' + o.stops.length;
      const y0 = st.yaw, p0 = st.pitch, t0 = performance.now(), D = reduced() ? 0 : 600;
      cancelAnimationFrame(st.anim);
      const tick = (t) => { const u = D ? Math.min(1, (t - t0) / D) : 1, e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2; st.yaw = y0 + (s0.yaw - y0) * e; st.pitch = p0 + (s0.pitch - p0) * e; draw(); if (u < 1) st.anim = requestAnimationFrame(tick); };
      if (D) st.anim = requestAnimationFrame(tick); else tick(t0);
    };
    tourB.addEventListener('click', () => go((st.stop + 1) % o.stops.length));
    freeB.addEventListener('click', () => { st.free = !st.free; freeB.setAttribute('aria-pressed', String(st.free)); freeB.textContent = 'Free rotate: ' + (st.free ? 'on' : 'off'); cv.style.cursor = st.free ? 'grab' : ''; cv.style.touchAction = st.free ? 'none' : 'pan-y'; });
    cv.addEventListener('pointerdown', (e) => { if (!st.free) return; st.drag = { x: e.clientX, y: e.clientY, yaw: st.yaw, pitch: st.pitch }; cv.setPointerCapture(e.pointerId); });
    cv.addEventListener('pointerup', () => { st.drag = null; });
    cv.addEventListener('keydown', (e) => { if (!st.free) return; const k = { ArrowLeft: [-0.12, 0], ArrowRight: [0.12, 0], ArrowUp: [0, 0.08], ArrowDown: [0, -0.08] }[e.key]; if (k) { e.preventDefault(); st.yaw += k[0]; st.pitch = U.clamp(st.pitch + k[1], 0.12, 1.45); draw(); } });
    cv.addEventListener('pointermove', (e) => {
      const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      if (st.drag) { st.yaw = st.drag.yaw + (e.clientX - st.drag.x) * 0.01; st.pitch = U.clamp(st.drag.pitch + (e.clientY - st.drag.y) * 0.006, 0.12, 1.45); draw(); return; }
      for (let i = drawn.length - 1; i >= 0; i--) if (drawn[i].tip && G3.inside(x, y, drawn[i].scr)) { showTip(esc(drawn[i].tip).replace(/\n/g, '<br>'), e.clientX, e.clientY); return; }
      hideTip();
    });
    cv.addEventListener('pointerleave', hideTip);
    noteEl.textContent = o.stops[0].note;
    mount(cv.parentNode, (_, w) => { W = w; draw(); });
    el.__redraw = () => { scene = null; draw(); };
  }
  // theme switches change the palette: redraw every live scene
  new MutationObserver(() => qa('.scene3d').forEach((el) => el.__redraw && el.__redraw())).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  // a card that shows a 3D scene with a one-click 2D version
  const sub3d = (key, sub) => ({ html: esc(sub) + ' <button class="btn small" type="button" data-toggle2d="' + key + '" aria-pressed="false">2D view</button>' });
  const body3d = (key) => '<div class="scene3d" data-s3="' + key + '"></div><div class="flat2d" data-s2="' + key + '" hidden></div>';
  function bind2d(key, draw2d) {
    const b = q('[data-toggle2d="' + key + '"]'), s3 = q('[data-s3="' + key + '"]'), s2 = q('[data-s2="' + key + '"]');
    let drawn = false;
    b.addEventListener('click', () => {
      const flat = b.getAttribute('aria-pressed') !== 'true';
      b.setAttribute('aria-pressed', String(flat)); b.textContent = flat ? '3D view' : '2D view'; s3.hidden = flat; s2.hidden = !flat; hideTip();
      if (flat && !drawn) { draw2d(s2); drawn = true; }
      if (!flat && s3.__redraw) s3.__redraw();
    });
  }

  /* Profit surface (Decide view) */
  function surfaceScene(el, S0) {
    const K = S0.xs.length, span0 = S0.max - S0.min || 1, zOf = (v) => ((v - S0.min) / span0) * 0.9, X = (i) => -1 + (2 * i) / (K - 1);
    const xOf = (a) => -1 + (2 * (a - S0.xs[0])) / (S0.xs[K - 1] - S0.xs[0]), yOf = (b) => -1 + (2 * (b - S0.ys[0])) / (S0.ys[K - 1] - S0.ys[0]);
    const inObs = (a, b) => a >= S0.observed.price[0] && a <= S0.observed.price[1] && b >= S0.observed.spend[0] && b <= S0.observed.spend[1];
    const obsVals = []; S0.z.forEach((row, j) => row.forEach((v, i) => { if (inObs(S0.xs[i], S0.ys[j])) obsVals.push(v); }));
    const pl = (a) => pct(a, 0) + ' ' + S0.price, sl = (b) => pct(b, 0) + ' ' + S0.spend;
    const stops = [
      { yaw: -0.65, pitch: 0.62, note: 'You are here: ' + S0.price + ' and ' + S0.spend + ' as today give ' + money(S0.base) + ' contribution over the next ' + S0.h + ' days. Height = contribution for each mix on the grid.' },
      { yaw: 0.55, pitch: 0.5, note: 'The highest point on this grid is ' + pl(S0.best.x) + ', ' + sl(S0.best.y) + ': ' + money(S0.best.v) + (S0.best.onEdge ? '. It sits on the edge of the grid, far outside the range the data has seen, so it is the constant-elasticity model extrapolating, not a plan.' : '.'), hl: (p) => p.best },
      { yaw: -0.15, pitch: 1.05, note: 'Inside the observed range (pink outline: ' + S0.price + ' ' + pct(S0.observed.price[0], 0) + '…' + pct(S0.observed.price[1], 0) + ', ' + S0.spend + ' ' + pct(S0.observed.spend[0], 0) + '…' + pct(S0.observed.spend[1], 0) + ') contribution only runs from ' + money(Math.min(...obsVals)) + ' to ' + money(Math.max(...obsVals)) + '. That is the part of the surface the data supports.', hl: (p) => p.obs },
    ];
    scene3d(el, { height: 360, stops, aria: 'Profit surface: contribution over ' + S0.h + ' days for ' + S0.price + ' −20% to +20% and ' + S0.spend + ' −50% to +50%. Today ' + money(S0.base) + '; highest grid point ' + money(S0.best.v) + ' at ' + pl(S0.best.x) + ', ' + sl(S0.best.y) + '.',
      build: () => {
        const polys = [];
        for (let j = 0; j < K - 1; j++) for (let i = 0; i < K - 1; i++) {
          const v = [S0.z[j][i], S0.z[j][i + 1], S0.z[j + 1][i + 1], S0.z[j + 1][i]], m = U.mean(v);
          const a = (S0.xs[i] + S0.xs[i + 1]) / 2, b = (S0.ys[j] + S0.ys[j + 1]) / 2;
          polys.push({ pts: [[X(i), X(j), zOf(v[0])], [X(i + 1), X(j), zOf(v[1])], [X(i + 1), X(j + 1), zOf(v[2])], [X(i), X(j + 1), zOf(v[3])]], rgb: seqRamp((m - S0.min) / span0), edge: false, obs: inObs(a, b),
            best: Math.abs(S0.xs[i] - S0.best.x) < 1e-9 && Math.abs(S0.ys[j] - S0.best.y) < 1e-9 || Math.abs(S0.xs[i + 1] - S0.best.x) < 1e-9 && Math.abs(S0.ys[j + 1] - S0.best.y) < 1e-9,
            tip: S0.price + ' ' + pct(a, 0) + ', ' + S0.spend + ' ' + pct(b, 0) + '\ncontribution ' + money(m) + (inObs(a, b) ? '' : '\noutside the observed range') });
        }
        // floor and observed-range outline (flat, drawn under the surface)
        polys.push({ pts: [[-1, -1, 0], [1, -1, 0], [1, 1, 0], [-1, 1, 0]], rgb: cssRGB('--panel-2'), flat: true, layer: -2, edge: rgb(cssRGB('--line')) });
        const ox = S0.observed.price.map(xOf), oy = S0.observed.spend.map(yOf);
        polys.push({ pts: [[ox[0], oy[0], 0], [ox[1], oy[0], 0], [ox[1], oy[1], 0], [ox[0], oy[1], 0]], rgb: cssRGB('--accent'), flat: true, layer: -1, fill: false, edge: rgb(cssRGB('--accent')), edgeW: 2 });
        const zc = zOf(S0.base), zb = zOf(S0.best.v);
        const labels = [
          { p: [-1.12, 0, 0], text: S0.spend, align: 'right' }, { p: [0, -1.18, 0], text: S0.price },
          { p: [-0.82, -1.16, 0], text: pct(S0.xs[0], 0) }, { p: [1, -1.12, 0], text: pct(S0.xs[K - 1], 0) },
          { p: [-1.12, -0.8, 0], text: pct(S0.ys[0], 0), align: 'right' }, { p: [-1.1, 1, 0], text: pct(S0.ys[K - 1], 0), align: 'right' },
          { p: [xOf(0), yOf(0), zc + 0.14], text: 'today ' + money(S0.base), strong: true, dot: true, dotOff: 0 },
          { p: [xOf(S0.best.x), yOf(S0.best.y), zb + 0.14], text: 'best on grid ' + money(S0.best.v), strong: true, accent: true, dot: true },
        ];
        return { polys, labels };
      } });
  }
  function surface2d(el, S0) {
    mount(el, (el, W) => {
      const K = S0.xs.length, narrow = W < 520, m = { l: narrow ? 46 : 60, r: 14, t: 10, b: 44 }, side = Math.min(W - m.l - m.r, 420), cw = side / K;
      const x = (a) => m.l + ((a - S0.xs[0]) / (S0.xs[K - 1] - S0.xs[0])) * (side - cw) + cw / 2, y = (b) => m.t + side - (((b - S0.ys[0]) / (S0.ys[K - 1] - S0.ys[0])) * (side - cw) + cw / 2);
      const H = side + m.t + m.b, span0 = S0.max - S0.min || 1;
      let s = '<svg width="' + W + '" height="' + H + '" role="img" aria-label="' + esc('Profit heatmap: contribution by ' + S0.price + ' (x) and ' + S0.spend + ' (y)') + '">';
      S0.z.forEach((row, j) => row.forEach((v, i) => { s += '<rect x="' + (x(S0.xs[i]) - cw / 2).toFixed(1) + '" y="' + (y(S0.ys[j]) - cw / 2).toFixed(1) + '" width="' + (cw + 0.5).toFixed(1) + '" height="' + (cw + 0.5).toFixed(1) + '" style="fill:' + rgb(seqRamp((v - S0.min) / span0)) + '" data-tip="' + esc(S0.price + ' ' + pct(S0.xs[i], 0) + ', ' + S0.spend + ' ' + pct(S0.ys[j], 0) + '\ncontribution ' + money(v)) + '"/>'; }));
      const o = S0.observed;
      s += '<rect x="' + x(o.price[0]).toFixed(1) + '" y="' + y(o.spend[1]).toFixed(1) + '" width="' + (x(o.price[1]) - x(o.price[0])).toFixed(1) + '" height="' + (y(o.spend[0]) - y(o.spend[1])).toFixed(1) + '" style="fill:none;stroke:var(--accent);stroke-width:2"/>';
      s += '<circle cx="' + x(0).toFixed(1) + '" cy="' + y(0).toFixed(1) + '" r="6" style="fill:var(--ink);stroke:var(--panel);stroke-width:2" data-tip="' + esc('today: ' + money(S0.base)) + '"/>';
      s += '<circle cx="' + x(S0.best.x).toFixed(1) + '" cy="' + y(S0.best.y).toFixed(1) + '" r="7" style="fill:var(--accent);stroke:var(--panel);stroke-width:2" data-tip="' + esc('best on grid: ' + money(S0.best.v) + (S0.best.onEdge ? ' (grid edge: extrapolation)' : '')) + '"/>';
      [S0.xs[0], 0, S0.xs[K - 1]].forEach((a) => { s += '<text x="' + x(a).toFixed(1) + '" y="' + (m.t + side + 16) + '" text-anchor="middle">' + esc(pct(a, 0)) + '</text>'; });
      [S0.ys[0], 0, S0.ys[K - 1]].forEach((b) => { s += '<text x="' + (m.l - 6) + '" y="' + (y(b) + 4).toFixed(1) + '" text-anchor="end">' + esc(pct(b, 0)) + '</text>'; });
      s += '<text x="' + (m.l + side / 2) + '" y="' + (H - 6) + '" text-anchor="middle" class="lbl-strong">' + esc(S0.price + ' change') + '</text>';
      s += '<text x="' + (m.l + side + 10) + '" y="' + (m.t + 12) + '" class="lbl-strong">' + esc(S0.spend + ' ↑') + '</text>';
      el.innerHTML = s + '</svg><div class="legend"><span class="dot" style="--c:var(--ink)">Today</span><span class="dot" style="--c:var(--accent)">Best on grid</span><span style="--c:var(--accent)">Observed range</span><span>Darker = more contribution</span></div>';
      bindTips(el);
    });
  }

  /* Column map (Overview) */
  const colTip = (C, c) => (C.nested || !C.childDim ? c.label + (C.nested ? ' (' + C.groupDim + ' ' + c.group + ')' : '') : C.groupDim + ' ' + c.group + ' · ' + C.childDim + ' ' + c.child) + '\n' + C.target + ' ' + money(c.value) + '\n' + (c.growth === null ? 'new' : pct(c.growth) + ' ' + C.windows.label);
  function columnsScene(el, C) {
    const gxs = C.cols.map((c) => c.gx), gys = C.cols.map((c) => c.gy), nx = Math.max(...gxs) + 1, ny = Math.max(...gys) + 1, cell = 2 / Math.max(nx, ny);
    const ox = -(nx * cell) / 2, oy = -(ny * cell) / 2, lim = C.colorLim;
    const pos = (c) => [ox + (c.gx + 0.5) * cell, oy + (c.gy + 0.5) * cell];
    const tipOf = (c) => colTip(C, c);
    const w = C.worst, bgst = C.biggest;
    const stops = [
      { yaw: -0.5, pitch: 0.75, note: 'Each column is one ' + (C.childDim || C.groupDim) + (C.nested ? ', placed in its ' + C.groupDim + (C.layout === 'compass' ? ' by compass point' : '') : '') + '. Height = ' + C.target + ' over the last 28 days; colour = growth ' + C.windows.label + ' (pink = shrinking, blue = growing). Schematic layout, not geography.' },
      { yaw: 0.35, pitch: 0.55, note: 'Biggest: ' + bgst.label + ' with ' + money(bgst.value) + (bgst.growth !== null ? ' (' + pct(bgst.growth) + ')' : '') + '.', hl: (p) => p.c === bgst },
      w ? { yaw: 1.1, pitch: 0.6, note: 'Weakest growth: ' + w.label + (C.nested ? ' in ' + w.group : '') + ' at ' + pct(w.growth) + C.cols.filter((c) => c !== w && c.group === w.group && c.growth !== null && c.growth < 0).map((c) => '; ' + c.label + ' ' + pct(c.growth)).join('') + ', while the median column grew ' + pct(U.median(C.cols.filter((c) => c.growth !== null).map((c) => c.growth))) + '.', hl: (p) => p.c.group === w.group && (C.nested || p.c === w) } : null,
    ].filter(Boolean);
    scene3d(el, { height: 360, stops, dist: 4.1, aria: 'Column map of ' + C.target + ' by ' + (C.childDim || C.groupDim) + ': ' + C.cols.map((c) => c.label + ' ' + money(c.value) + (c.growth !== null ? ' ' + pct(c.growth) : '')).join('; '),
      build: () => {
        const polys = [], gap = cell * 0.18;
        polys.push({ pts: [[ox - 0.05, oy - 0.05, -0.002], [ox + nx * cell + 0.05, oy - 0.05, -0.002], [ox + nx * cell + 0.05, oy + ny * cell + 0.05, -0.002], [ox - 0.05, oy + ny * cell + 0.05, -0.002]], rgb: cssRGB('--panel-2'), flat: true, layer: -1, edge: rgb(cssRGB('--line')), c: {} });
        for (const c of C.cols) {
          const [cx, cy] = pos(c), h = Math.max(0.01, (c.value / (C.max || 1)) * 0.9), col = c.growth === null ? cssRGB('--context') : divRamp(c.growth, lim);
          G3.box(cx - cell / 2 + gap / 2, cy - cell / 2 + gap / 2, cx + cell / 2 - gap / 2, cy + cell / 2 - gap / 2, h).forEach((pts) => polys.push({ pts, rgb: col, c, tip: tipOf(c) }));
        }
        const labels = C.cols.length <= 24 ? C.cols.map((c) => { const [cx, cy] = pos(c); return { p: [cx, cy, Math.max(0.01, (c.value / (C.max || 1)) * 0.9) + 0.08], text: String(c.label).length > 14 ? String(c.child || c.label).slice(0, 14) : String(c.label), strong: true }; }) : [];
        if (C.nested) { const seen = {}; C.cols.forEach((c) => { (seen[c.group] = seen[c.group] || []).push(pos(c)); }); Object.entries(seen).forEach(([g, ps]) => { const mx = U.mean(ps.map((p) => p[0])), my = Math.max(...ps.map((p) => p[1])) + cell * 0.75; labels.push({ p: [mx, my, 0], text: g, accent: !!(w && w.group === g) }); }); }
        return { polys, labels };
      } });
  }
  function columns2d(el, C) {
    const nx = Math.max(...C.cols.map((c) => c.gx)) + 1, lim = C.colorLim;
    el.innerHTML = '<div class="tiles" style="grid-template-columns:repeat(' + nx + ',minmax(0,1fr))">' + C.cols.map((c) => {
      const col = c.growth === null ? cssRGB('--context') : divRamp(c.growth, lim), lum = (0.299 * col[0] + 0.587 * col[1] + 0.114 * col[2]) / 255;
      return '<div class="tile" style="grid-column:' + (c.gx + 1) + ';grid-row:' + (c.gy + 1) + ';background:' + rgb(col) + ';color:' + (lum > 0.6 ? '#06222e' : '#fff') + '" title="' + esc(colTip(C, c).replace(/\n/g, ' · ')) + '"><b>' + esc(c.label) + '</b><span>' + esc(money(c.value)) + '</span><span>' + esc(c.growth === null ? 'new' : pct(c.growth)) + '</span>' + (C.nested ? '<span class="small">' + esc(c.group) + '</span>' : '') + '</div>';
    }).join('') + '</div><div class="legend"><span style="--c:var(--accent)">Shrinking</span><span style="--c:var(--context)">Flat</span><span style="--c:var(--s1)">Growing</span><span>Colour saturates at ±' + esc(pct(lim, 0).replace(/^\+/, '')) + '</span><span>Tiles placed as in the 3D view (schematic)</span></div>';
  }
  // Overview gets the column map; Decide gets the profit surface
  const vOverview0 = VIEWS.overview;
  VIEWS.overview = function () {
    vOverview0();
    const C = A.geo3d.columns(S.st);
    if (!C) return;
    const wrap = document.createElement('div'); wrap.className = 'grid'; wrap.style.marginTop = '1rem';
    wrap.innerHTML = span(12, card('overview.map', C.worst && C.worst.growth < 0 ? C.worst.label + (C.nested ? ' (' + C.groupDim + ' ' + C.worst.group + ')' : '') + ' is shrinking ' + pct(C.worst.growth) + ' ' + C.windows.label : C.target + ' by ' + (C.childDim || C.groupDim) + ': size and growth', sub3d('map', 'height = last 28 days · colour = growth'), body3d('map')));
    $('view').appendChild(wrap);
    columnsScene(q('[data-s3=map]'), C); bind2d('map', (el) => columns2d(el, C));
  };

  LABELS.decide = 'Decide'; LABELS.tree = 'Driver tree';
  Object.assign(VIEWS, { decide: vDecide, tree: vTree });
  if (S.st) X.render();
})();

/* v1.1 closed loop: Now-what cards, insight scores, measurement and the decision log (SPEC §12.4). */
(function () {
  'use strict';
  const A = window.AXIOM, U = A.U, X = A.ui._;
  const { esc, S, $, money, pct, pctAbs, card, viewHead, VIEWS, LABELS, lineChart, legend } = X;
  const q = (sel, root) => (root || document).querySelector(sel);
  const qa = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const grid = (cells) => '<div class="grid" style="margin-top:1rem">' + cells.join('') + '</div>';
  const span = (n, html) => '<div class="span-' + n + '">' + html + '</div>';
  const note = (t) => '<p class="small muted">' + esc(t) + '</p>';
  const fmtP = (p) => (p < 0.001 ? '< 0.001' : p.toFixed(3));
  const log = () => (S.log = S.log || A.decisions.create());
  // headline verdict: an effect counts only when both methods agree and both are significant
  const sig = (L) => L.significant;
  const mTitle = (L) => !L || !L.ok ? 'Measure an effect' : 'Did ' + L.label + ' change after ' + L.date + '? ' + (sig(L) ? 'Yes: ' + pct(L.sc.effect) + ' (synthetic control)' : !L.agree ? 'Unclear: the methods disagree' : 'Not clearly: ' + pct(L.sc.effect) + ', within placebo noise or not significant');
  const AG = (id) => { const a = (S.st.agents || []).find((x) => x.id === id); return a ? a.name : id; };

  // one Now-what card: seven fields, the score and both formulas
  function nowCard(a) {
    const c = a.card, f = (k, v) => '<div><dt>' + esc(k) + '</dt><dd>' + esc(v) + '</dd></div>';
    return '<section class="card nw' + (a.priority > 5 ? ' beyond5' : '') + '"><header><h2><span class="rank">' + a.priority + '</span> ' + esc(c.action) + '</h2><span class="sub">score ' + esc(money(a.score)) + '</span></header>' +
      '<dl class="nwf">' + f('Finding', c.finding) + f('Why it matters', c.why) + f('Owner', c.owner) + f('Deadline', c.deadline + ' (' + c.deadlineDays + ' days after the data ends)') + f('Expected value', c.expectedLabel + ' (impact × confidence)') + f('Cost of delay', c.delayLabel) + f('Recommended by', AG(a.agent)) + '</dl>' +
      '<details><summary class="small">How the score is computed</summary><div class="formula">' + esc(a.scoreFormula) + '</div></details>' +
      '<details><summary class="small">How this $ is computed</summary><div class="formula">' + esc(a.formula) + '</div></details>' +
      '<div class="filters"><button class="btn small" type="button" data-log="' + esc(a.id) + '">Log decision</button>' + (a.measure ? '<span class="small muted">measurable: ' + esc(Object.entries(a.measure.keys).map(([k, v]) => k + '=' + v).join(' · ')) + '</span>' : '') + '</div></section>';
  }
  function scoresTable(st) {
    const kinds = [...new Set(st.actions.map((a) => a.controlKey))];
    const rows = st.actions.map((a) => '<tr><td class="num">' + a.priority + '</td><td>' + esc(a.title) + '</td><td class="num">' + esc(a.impactLabel) + '</td><td class="num">' + a.confidence.toFixed(2) + '</td><td class="num">' + a.urgency.toFixed(2) + '</td><td class="num">' + a.control.toFixed(2) + '</td><td class="num"><b>' + esc(money(a.score)) + '</b></td></tr>').join('');
    const ed = kinds.map((k) => '<label class="small ctl-in">' + esc(A.insight.CONTROL_LABEL[k] || k) + ' <input type="number" min="0" max="1" step="0.05" data-ctl="' + esc(k) + '" value="' + st.actions.find((a) => a.controlKey === k).control + '" aria-label="' + esc('Controllability: ' + (A.insight.CONTROL_LABEL[k] || k)) + '"></label>').join('');
    return '<div class="tablewrap"><table><thead><tr><th class="num">#</th><th>Action</th><th class="num">Impact</th><th class="num">Conf.</th><th class="num">Urgency</th><th class="num">Control</th><th class="num">Score</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
      '<h3 class="small" style="margin:.8rem 0 .3rem">Controllability by action kind (0–1, editable)</h3><div class="filters ctl">' + ed + '</div>';
  }
  function measureForm(st, L) {
    const F = st.facts, opts = [];
    if (F) for (const d of Object.keys(F.dims)) for (const v of F.levels[d].slice().sort()) if (F.levels[d].length <= 60) opts.push(d + '=' + v);
    const cur = L && L.ok ? Object.entries(L.keys).map(([k, v]) => k + '=' + v).join('') : opts[0];
    const date = L && L.ok ? L.date : st.daily.dates[Math.max(0, st.daily.n - 60)];
    return '<form id="mForm" class="filters" style="align-items:end">' +
      '<label class="small">Segment<br><select id="mSeg">' + opts.map((o) => '<option' + (o === cur ? ' selected' : '') + '>' + esc(o) + '</option>').join('') + '</select></label>' +
      '<label class="small">From<br><input type="date" id="mDate" value="' + esc(date) + '" min="' + esc(st.daily.dates[0]) + '" max="' + esc(st.daily.dates[st.daily.n - 1]) + '"></label>' +
      '<label class="small">Expected direction<br><select id="mDir"><option value="-1"' + (L && L.intended === -1 ? ' selected' : '') + '>down</option><option value="1"' + (L && L.intended === 1 ? ' selected' : '') + '>up</option><option value="0"' + (L && L.intended === null ? ' selected' : '') + '>either</option></select></label>' +
      '<button class="btn primary" type="submit">Measure</button></form>';
  }
  function measureBody(L) {
    if (!L || !L.ok) return note(L ? L.reason : 'Pick a segment and a date.');
    const k = (lbl, v, n) => '<div class="kpi"><div class="lbl">' + esc(lbl) + '</div><div class="val num">' + esc(v) + '</div><div class="note">' + esc(n) + '</div></div>';
    return '<div class="kpis kpis-4">' + k('Synthetic control', pct(L.sc.effect), 'placebo p ' + fmtP(L.sc.p) + ' · ' + L.sc.placebos + ' placebos') + k('Diff-in-diff', pct(L.did.effect), '95% CI ' + pct(L.did.ci[0]) + ' to ' + pct(L.did.ci[1])) + k('Newey–West p', fmtP(L.did.p), 'lag ' + L.did.lag + ' · ' + L.did.n + ' days') + k('Verdict', L.success === true ? 'confirmed' : L.success === false ? 'not confirmed' : sig(L) ? 'significant' : L.agree ? 'not significant' : 'methods disagree', L.intended === null ? 'no direction set' : 'expected ' + (L.intended < 0 ? 'down' : 'up')) + '</div>' +
      '<h3 class="small" style="margin:.8rem 0 .2rem">' + esc(L.label) + ' vs its synthetic twin (weekly, indexed to the pre-period mean)</h3><div class="chart" data-plot="mtwin"></div>' + legend([{ label: L.label, color: 'var(--ink)' }, { label: 'Synthetic control', color: 'var(--accent)' }]) +
      '<h3 class="small" style="margin:.8rem 0 .2rem">Gap to the synthetic twin: ' + esc(L.label) + ' vs ' + L.placebos.length + ' placebo cells</h3><div class="chart" data-plot="mgap"></div>' + legend([{ label: L.label, color: 'var(--ink)' }, { label: 'Placebo cells', color: 'var(--context)' }]) +
      note('Donor weights: ' + L.sc.weights.slice(0, 6).map((w) => w.unit + ' ' + pctAbs(w.w, 0)).join(', ') + (L.sc.weights.length > 6 ? ' and ' + (L.sc.weights.length - 6) + ' more' : '') + '. Pre-period fit RMSPE ' + (L.sc.preRMSPE * 100).toFixed(1) + '% of the mean; post/pre RMSPE ratio ' + L.sc.ratio.toFixed(1) + '. Window ' + L.preStart + ' → ' + L.postEnd + '.');
  }
  function drawMeasure(L) {
    if (!L || !L.ok) return;
    const vl = [{ i: L.nPre, label: L.date }];
    lineChart(q('[data-plot=mtwin]'), { dates: L.weeks, series: [{ name: 'Synthetic control', values: L.sc.synthetic, style: 'accent', width: 2.5, label: 'Synthetic' }, { name: L.label, values: L.sc.treated, style: 'ink', label: L.label }], vlines: vl, yFmt: (v) => v.toFixed(2), height: 240, aria: L.label + ' and its synthetic control, weekly index' });
    const gap = L.sc.treated.map((v, t) => v - L.sc.synthetic[t]);
    lineChart(q('[data-plot=mgap]'), { dates: L.weeks, series: L.placebos.map((p) => ({ name: p.unit, values: p.gap, style: 'context', width: 1, label: false })).concat([{ name: L.label, values: gap, style: 'ink', width: 2.5, label: L.label }]), vlines: vl, zero: true, yFmt: (v) => v.toFixed(2), height: 220, aria: 'Gap to synthetic control for ' + L.label + ' and each placebo cell' });
  }
  function logTable() {
    const L = log();
    const rows = L.entries.map((e) => {
      const o = e.outcome, out = !o ? (e.measure && e.measure.date ? '<button class="btn small" type="button" data-measure="' + esc(e.id) + '">Measure</button>' : '<span class="small muted">' + (e.measure ? 'set a date in Measure' : 'not measurable from segment data') + '</span>')
        : !o.ok ? '<span class="small muted">' + esc(o.reason) + '</span>'
        : '<span class="badge ' + (o.success ? 'ok">✓ confirmed' : o.success === false ? 'bad">✕ not confirmed' : '">measured') + '</span> <span class="small">' + esc('SC ' + pct(o.sc) + ', DiD ' + pct(o.did) + ' (p ' + fmtP(o.didP) + ')') + (o.trustAfter !== undefined ? '<br>' + esc(AG(e.agent) + ' trust ' + pctAbs(o.trustBefore, 0) + ' → ' + pctAbs(o.trustAfter, 0)) : '') + '</span>';
      return '<tr><td>' + esc(e.id) + '</td><td>' + esc(e.title) + '<div class="small muted">' + esc(e.evidence.join(', ') || 'no finding') + '</div></td><td>' + esc(e.decidedBy) + '<div class="small muted">' + esc(e.decidedOn) + '</div></td><td>' + esc(e.measure && e.measure.date ? Object.entries(e.measure.keys).map(([k, v]) => k + '=' + v).join(' · ') + ' from ' + e.measure.date : '—') + '</td><td>' + out + '</td></tr>';
    }).join('');
    return '<div class="filters" style="align-items:end"><label class="small">Decided by<br><input type="text" id="decBy" maxlength="80" value="' + esc(S.decBy || 'Analyst') + '"></label>' +
      '<button class="btn small" type="button" id="logExport"' + (L.entries.length ? '' : ' disabled') + '>Export JSON</button><label class="btn small" style="cursor:pointer">Import JSON<input type="file" id="logImport" accept="application/json,.json" hidden></label><span class="small muted" id="logMsg" role="status" aria-live="polite"></span></div>' +
      (L.entries.length ? '<div class="tablewrap"><table><thead><tr><th>ID</th><th>Decision and evidence</th><th>By</th><th>Measured on</th><th>Outcome</th></tr></thead><tbody>' + rows + '</tbody></table></div>' : note('No decisions yet. Use "Log decision" on a card above; measured outcomes update the recommending agent\'s trust.')) +
      note('Kept in this browser tab only; export to keep it. Imported files are treated as text.');
  }

  function vAct() {
    const st = S.st, acts = st.actions;
    S.mres = S.mres && S.mres.__st === st ? S.mres : Object.assign({}, st.loop || {}, { __st: st });
    const L = S.mres;
    let h = viewHead('Act', 'what to do, by when, and did it work');
    const a0 = acts[0];
    h += '<p class="headline">' + esc('Do first: ' + a0.title.replace(/ \(.*$/, '') + ' — ' + a0.owner + ' by ' + a0.card.deadline + (a0.card.delay ? '; every week of waiting costs ' + money(a0.card.delay) : '') + '.') + '</p>';
    const cells = acts.map((a) => span(6, nowCard(a)));
    cells.push(span(12, card('act.scores', 'Why this order: score = impact × confidence × urgency × controllability', 'edit controllability to re-rank', scoresTable(st), 'tech')));
    cells.push(span(12, card('act.measure', mTitle(L), 'synthetic control + difference-in-differences', measureForm(st, L) + '<div id="mOut">' + measureBody(L) + '</div>', 'tech')));
    cells.push(span(12, '<section class="card"><header><h2>Decision log — ' + log().entries.length + ' decision' + (log().entries.length === 1 ? '' : 's') + '</h2><span class="sub">what was decided, on what evidence, by whom, and what happened</span></header><div id="logBox">' + logTable() + '</div></section>'));
    $('view').innerHTML = h + grid(cells);
    drawMeasure(L);
    bindAct();
  }
  function bindAct() {
    const st = S.st;
    qa('[data-ctl]').forEach((inp) => inp.addEventListener('change', () => {
      const v = U.clamp(parseFloat(inp.value), 0, 1); if (!isFinite(v)) return;
      S.assumptions = Object.assign({}, S.assumptions || {}, { controllability: Object.assign({}, (S.assumptions || {}).controllability || {}, { [inp.getAttribute('data-ctl')]: v }) });
      S.st = A.reprice(S.st, S.assumptions); vAct();
    }));
    const f = q('#mForm');
    if (f) f.addEventListener('submit', (e) => {
      e.preventDefault();
      const [d, ...rest] = q('#mSeg').value.split('='), dir = +q('#mDir').value;
      S.mres = Object.assign(A.measure.run(st, { keys: { [d]: rest.join('=') }, date: q('#mDate').value, intended: dir || null }), { __st: st });
      const sec = q('[data-chart="act.measure"]');
      q('h2', sec).textContent = mTitle(S.mres);
      q('#mOut').innerHTML = measureBody(S.mres); drawMeasure(S.mres);
      const ex = q('[data-explain="act.measure"]', sec); if (ex) ex.lastElementChild.innerHTML = '<b>So what:</b> ' + esc(S.mres.ok ? S.mres.sentence : S.mres.reason);
    });
    bindLog();
    qa('[data-log]').forEach((b) => b.addEventListener('click', () => {
      const a = st.actions.find((x) => x.id === b.getAttribute('data-log'));
      const m = a.measure && S.mres && S.mres.ok && JSON.stringify(S.mres.keys) === JSON.stringify(a.measure.keys) ? { keys: S.mres.keys, date: S.mres.date, intended: S.mres.intended } : null;
      const e = A.decisions.add(log(), st, a, { decidedBy: S.decBy || 'Analyst', measure: m || undefined });
      redrawLog('Logged ' + e.id + ': ' + a.title.slice(0, 60) + (a.title.length > 60 ? '…' : ''));
    }));
  }
  function redrawLog(msg) {
    const box = q('#logBox'); if (!box) return;
    box.innerHTML = logTable(); bindLog();
    const h2 = box.parentNode.querySelector('h2'), n = log().entries.length; h2.textContent = 'Decision log — ' + n + ' decision' + (n === 1 ? '' : 's');
    if (msg) q('#logMsg').textContent = msg;
  }
  function bindLog() {
    const by = q('#decBy'); if (by) by.addEventListener('input', () => { S.decBy = by.value; });
    qa('[data-measure]').forEach((b) => b.addEventListener('click', () => {
      const id = b.getAttribute('data-measure'), o = A.decisions.measure(log(), S.st, id);
      redrawLog(o.ok ? id + ': ' + (o.success ? 'confirmed' : o.success === false ? 'not confirmed' : 'measured') + (o.trustAfter !== undefined ? '; trust updated' : '') : o.reason);
    }));
    const ex = q('#logExport');
    if (ex) ex.addEventListener('click', () => {
      const url = URL.createObjectURL(new Blob([A.decisions.toJSON(log())], { type: 'application/json' })), a = document.createElement('a');
      a.href = url; a.download = 'axiom-decisions.json'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 0);
    });
    const im = q('#logImport');
    if (im) im.addEventListener('change', () => {
      const file = im.files && im.files[0]; if (!file) return;
      if (file.size > 2e6) { q('#logMsg').textContent = 'File too large (max 2 MB).'; return; }
      const r = new FileReader();
      r.onload = () => { const res = A.decisions.fromJSON(String(r.result)); if (!res.ok) { q('#logMsg').textContent = res.reason; return; } S.log = res.log; redrawLog('Imported ' + res.log.entries.length + ' decisions.'); };
      r.readAsText(file);
    });
  }

  // Overview: the top 5 Now-what actions (what the Executive role reads first)
  const vOverview1 = VIEWS.overview;
  VIEWS.overview = function () {
    vOverview1();
    const st = S.st, top = st.actions.slice(0, 5);
    const slot = q('[data-slot=actions]');
    if (slot) slot.innerHTML = '<section class="card"><header><h2>Now what: top 5 by score</h2><span class="sub"><a href="#act">all cards and the decision log →</a></span></header><div class="tablewrap"><table><thead><tr><th class="num">#</th><th>Action and finding</th><th>Owner · deadline</th><th class="num">Expected · cost of delay</th></tr></thead><tbody>' +
      top.map((a) => '<tr><td class="num">' + a.priority + '</td><td>' + esc(a.title) + '<div class="small muted">' + esc(a.card.finding) + '</div><details><summary class="small">How this $ is computed</summary><div class="formula">' + esc(a.formula) + '</div></details></td><td>' + esc(a.owner) + '<div class="small muted">by ' + esc(a.card.deadline) + '</div></td><td class="num">' + esc(a.card.expectedLabel) + '<div class="small muted">' + esc(a.card.delay === null ? 'delay: none quantified' : money(a.card.delay) + '/week') + '</div></td></tr>').join('') +
      '</tbody></table></div><p class="small muted">Score = impact × confidence × urgency × controllability (editable in Act). One-off values are losses already incurred; /yr values recur.</p></section>';
  };

  LABELS.act = 'Act';
  VIEWS.act = vAct;
  if (S.st) X.render();
})();

/* v1.1 trust layer: lineage drawer, reconciliation banner, data contracts, assumptions register, run ID (SPEC §12.5). */
(function () {
  'use strict';
  const A = window.AXIOM, U = A.U, X = A.ui._;
  const { esc, S, $, money, VIEWS } = X;
  const q = (sel, root) => (root || document).querySelector(sel);
  const qa = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const span = (n, html) => '<div class="span-' + n + '">' + html + '</div>';
  const note = (t) => '<p class="small muted">' + esc(t) + '</p>';
  const ST = { ok: '<span class="badge ok">✓ ok</span>', warn: '<span class="badge warn">! check</span>', bad: '<span class="badge bad">✕ failing</span>' };
  const NAMES = { 'kpi.last28': 'last 28 days', 'kpi.forecast': 'forecast total', 'kpi.error': 'forecast error', 'kpi.incidents': 'verified incidents', 'kpi.value': 'value identified', 'scenario.base': 'base scenario', 'scenario.downside': 'downside scenario', 'scenario.upside': 'upside scenario', 'tree.root': 'driver-tree change' };
  const figName = (id) => NAMES[id] || (id.startsWith('action.') ? (() => { const a = S.st.actions.find((x) => 'action.' + x.id === id); return a ? '#' + a.priority + ' ' + a.title : id; })() : id);
  const trace = (id, label) => '<button class="btn small trace" type="button" data-lineage="' + esc(id) + '">' + esc(label || 'Trace') + '</button>';

  // lineage drawer: one dialog for every figure
  const dr = document.createElement('aside');
  dr.id = 'lineage'; dr.className = 'drawer'; dr.hidden = true;
  dr.setAttribute('role', 'dialog'); dr.setAttribute('aria-modal', 'true'); dr.setAttribute('aria-labelledby', 'lnTitle');
  document.body.appendChild(dr);
  let opener = null;
  function openLineage(id, from) {
    const L = S.st && S.st.lineage && S.st.lineage[id];
    if (!L) return;
    opener = from || document.activeElement;
    const fmtV = (v) => (typeof v !== 'number' ? '' : Math.abs(v) < 1 && v !== 0 && id === 'kpi.error' ? (v * 100).toFixed(2) + '%' : Number.isInteger(v) && Math.abs(v) < 1000 ? String(v) : money(v));
    dr.innerHTML = '<div class="drawer-in"><header><h2 id="lnTitle">Where this number comes from</h2><button class="btn small" type="button" data-close>Close</button></header>' +
      '<p><b>' + esc(figName(id)) + '</b>' + (typeof L[L.length - 1].value === 'number' ? ' = <span class="num">' + esc(fmtV(L[L.length - 1].value)) + '</span>' : '') + '</p>' +
      '<ol class="chain">' + L.map((s) => '<li><span class="stage">' + esc(s.stage) + '</span> <b>' + esc(s.agent) + '</b><div>' + esc(s.text) + '</div></li>').join('') + '</ol>' +
      note('Run ID ' + S.st.runId + ' (SHA-256 of engine ' + S.st.version + ', input, config and assumptions). The same inputs always give the same ID.') + '</div>';
    dr.hidden = false; document.body.classList.add('drawer-open');
    q('[data-close]', dr).addEventListener('click', closeLineage);
    q('[data-close]', dr).focus();
  }
  function closeLineage() { if (dr.hidden) return; dr.hidden = true; document.body.classList.remove('drawer-open'); if (opener && opener.focus) opener.focus(); }
  document.addEventListener('click', (e) => {
    const t = e.target.closest && e.target.closest('[data-lineage]');
    if (t) { e.preventDefault(); openLineage(t.getAttribute('data-lineage'), t); return; }
    if (!dr.hidden && !dr.contains(e.target)) closeLineage();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeLineage();
    const t = e.target.closest && e.target.closest('.kpi[data-lineage]');
    if (t && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openLineage(t.getAttribute('data-lineage'), t); }
  });
  window.addEventListener('hashchange', closeLineage);

  // Overview: reconciliation banner, run ID, clickable KPI tiles and action values
  const vOverview2 = VIEWS.overview;
  VIEWS.overview = function () {
    vOverview2();
    const st = S.st, R = st.reconciliation, H = st.health;
    const ids = ['kpi.last28', 'kpi.forecast', 'kpi.error', 'kpi.incidents', 'kpi.value'];
    qa('#view .kpis .kpi').forEach((k, i) => { if (!ids[i] || !st.lineage[ids[i]]) return; k.setAttribute('data-lineage', ids[i]); k.setAttribute('tabindex', '0'); k.setAttribute('role', 'button'); k.setAttribute('aria-label', q('.lbl', k).textContent + ': ' + q('.val', k).textContent + '. Show where this number comes from'); k.classList.add('traceable'); });
    qa('#view [data-slot=actions] tbody tr').forEach((tr, i) => { const a = st.actions[i]; const td = tr.lastElementChild; if (a && td) td.insertAdjacentHTML('beforeend', '<div>' + trace('action.' + a.id) + '</div>'); });
    const hl = q('#view .headline');
    const line = '<p class="small muted runline">Run <span class="mono" title="' + esc(st.runId) + '">' + esc(st.runId.slice(0, 12)) + '…</span> · ' + (R.ok ? '<span class="badge ok">✓ reconciled</span>' : '<span class="badge bad">✕ not reconciled</span>') + ' · data contract ' + ST[H.status] + ' · click any tile for its lineage</p>';
    if (hl) hl.insertAdjacentHTML('afterend', line);
    if (!R.ok && hl) hl.insertAdjacentHTML('beforebegin', '<div class="banner bad" role="alert"><b>Not reconciled.</b> ' + esc(R.text.replace(/^Not reconciled: /, '')) + ' Figures below may not match the source; fix the data or the control total on the Data view.</div>');
  };
  // Act cards, Decide scenarios and the tree root get a trace button
  const vAct0 = VIEWS.act;
  VIEWS.act = function () {
    vAct0();
    qa('#view .nw [data-log]').forEach((b) => b.insertAdjacentHTML('afterend', trace('action.' + b.getAttribute('data-log'), 'Where this $ comes from')));
  };
  const vDecide0 = VIEWS.decide;
  VIEWS.decide = function () {
    vDecide0();
    const sec = q('[data-chart="decide.scenarios"]');
    if (sec && S.st.decide) q('.tablewrap', sec).insertAdjacentHTML('afterend', '<div class="filters"><span class="small muted">Where these come from:</span>' + trace('scenario.base', 'Base') + trace('scenario.downside', 'Downside') + trace('scenario.upside', 'Upside') + '</div>');
  };
  const vTree0 = VIEWS.tree;
  VIEWS.tree = function () {
    vTree0();
    const sub = q('[data-chart="tree.tree"] header .sub');
    if (sub && S.st.lineage['tree.root']) sub.insertAdjacentHTML('beforeend', ' ' + trace('tree.root', 'Trace prior-28 change'));
  };

  // Data view: contract checks, reconciliation with a control total, definitions, assumptions register, run ID
  const vData0 = VIEWS.data;
  VIEWS.data = function () {
    vData0();
    const st = S.st; if (!st || !st.health) return;
    const H = st.health, R = st.reconciliation, cfg = st.config;
    const rng = (k) => (k.min === null && k.max === null ? '—' : (k.min !== null ? k.min : '−∞') + ' … ' + (k.max !== null ? k.max : '∞'));
    const crow = Object.entries(H.columns).map(([c, r]) => '<tr><td class="mono">' + esc(c) + '</td><td>' + esc(r.contract.type) + '</td><td>' + (r.contract.required ? 'yes' : '—') + '</td><td class="num">' + esc(rng(r.contract)) + '</td><td class="num">' + (r.contract.maxNull * 100).toFixed(1) + '%</td><td>' + ST[r.status] + '</td><td class="small">' + esc(r.checks.map((x) => x.text).join('; ')) + '</td></tr>').join('');
    const trow = H.table.map((t) => '<tr><td colspan="5">' + esc(t.name) + '</td><td>' + ST[t.status] + '</td><td class="small">' + esc(t.text) + '</td></tr>').join('');
    const rrow = R.checks.map((c) => '<tr><td>' + esc(c.name) + '</td><td class="small">' + esc(c.text) + '</td><td class="num">' + esc(Math.abs(c.diff) < 1e-6 ? '0' : U.round(c.diff, 4).toLocaleString('en-US')) + '</td><td>' + (c.ok ? '<span class="badge ok">✓</span>' : '<span class="badge bad">✕</span>') + '</td></tr>').join('');
    const reg = st.register.map((r) => '<tr><td>' + esc(r.label) + '</td><td class="num">' + esc(String(r.value)) + '</td><td class="num">' + esc(r.default === null ? '—' : String(r.default)) + '</td><td class="small">' + esc(r.unit) + '</td><td>' + (r.edited ? '<span class="badge warn">edited</span>' : '—') + '</td><td>' + (r.usedBy.length ? r.usedBy.map((u) => trace(u, u.replace('action.', '#').replace(/^#A/, '#'))).join(' ') : '<span class="small muted">—</span>') + '</td></tr>').join('');
    const defs = Object.values(st.definitions).map((d) => '<li>' + esc(d.text) + '</li>').join('');
    const wrap = document.createElement('div'); wrap.className = 'grid'; wrap.style.marginTop = '1rem'; wrap.id = 'health';
    wrap.innerHTML =
      span(12, '<section class="card"><header><h2>Data contract — ' + (H.status === 'ok' ? 'all checks pass' : H.status === 'warn' ? 'some checks need a look' : 'checks failing') + '</h2><span class="sub">' + (H.inferred ? 'inferred from this upload' : 'template contract: ' + esc(st.dataset.template || 'imported')) + ' · ' + ST[H.status] + '</span></header>' +
        '<div class="tablewrap"><table><thead><tr><th>Column</th><th>Type</th><th>Required</th><th class="num">Valid range</th><th class="num">Max blank</th><th>Status</th><th>Checks</th></tr></thead><tbody>' + crow + trow + '</tbody></table></div>' +
        '<div class="filters"><button class="btn small" type="button" id="ctExport">Export contract JSON</button><label class="btn small" style="cursor:pointer">Import contract JSON<input type="file" id="ctImport" accept="application/json,.json" hidden></label><span class="small muted" id="ctMsg" role="status" aria-live="polite"></span></div>' +
        note('Every chart shows a badge for the columns it reads: ✓ all pass, ! a check is close to its limit or a few values are out of range, ✕ a limit is broken. Checks run on the input after PII masking, before cleaning.') + '</section>') +
      span(7, '<section class="card"><header><h2>Reconciliation — ' + (R.ok ? 'every total ties out' : 'not reconciled') + '</h2><span class="sub">' + (R.ok ? '<span class="badge ok">✓ reconciled</span>' : '<span class="badge bad">✕ not reconciled</span>') + '</span></header>' +
        '<div class="tablewrap"><table><thead><tr><th>Check</th><th>Identity</th><th class="num">Difference</th><th>OK</th></tr></thead><tbody>' + rrow + '</tbody></table></div>' +
        '<form id="ctlForm" class="filters" style="align-items:end"><label class="small">Control total for Σ ' + esc(cfg.target) + ' (from finance; optional)<br><input type="number" step="any" min="0" id="ctlTotal" value="' + esc(cfg.controlTotal || '') + '" style="width:12rem"></label><button class="btn small" type="submit">Check and re-run</button>' + (cfg.controlTotal ? '<button class="btn small" type="button" id="ctlClear">Clear</button>' : '') + '</form>' +
        note('Clean Σ ' + cfg.target + ' = ' + money(st.quality.sumOut) + '. A control total must match within 0.5%; otherwise the overview shows a red "not reconciled" banner and every chart badge turns red.') + '</section>') +
      span(5, '<section class="card"><header><h2>Run ID</h2><span class="sub">changes whenever an input changes</span></header><p class="mono small" style="word-break:break-all">' + esc(st.runId) + '</p>' +
        note('SHA-256 of the engine version (' + st.version + '), the input data (SHA-256 ' + st.inputHash.slice(0, 16) + '…), the column roles and settings, and every assumption. Identical inputs give the identical ID; any edit gives a new one.') +
        '<h3 class="small" style="margin:.8rem 0 .3rem">Metric definitions</h3><ul class="small defs">' + defs + '</ul></section>') +
      span(12, '<section class="card"><header><h2>Assumptions register — ' + st.register.filter((r) => r.edited).length + ' of ' + st.register.length + ' edited</h2><span class="sub">every assumption, its default and the figures that use it</span></header>' +
        '<div class="tablewrap"><table><thead><tr><th>Assumption</th><th class="num">Value</th><th class="num">Default</th><th>Unit</th><th>Edited</th><th>Used by (click to trace)</th></tr></thead><tbody>' + reg + '</tbody></table></div></section>');
    $('view').appendChild(wrap);
    const rerun = (cfg2) => X.runMesh(Object.assign({}, S.ds, { config: cfg2 }));
    q('#ctlForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const v = parseFloat(q('#ctlTotal').value), c2 = U.clone(S.ds.config || cfg);
      if (q('#ctlTotal').value === '') delete c2.controlTotal; else if (isFinite(v) && v > 0) c2.controlTotal = v; else return;
      rerun(c2);
    });
    const clr = q('#ctlClear'); if (clr) clr.addEventListener('click', () => { const c2 = U.clone(S.ds.config || cfg); delete c2.controlTotal; rerun(c2); });
    q('#ctExport').addEventListener('click', () => {
      const url = URL.createObjectURL(new Blob([JSON.stringify({ app: 'AXIOM', kind: 'contract', contract: H.contract }, null, 2)], { type: 'application/json' })), a = document.createElement('a');
      a.href = url; a.download = 'axiom-contract.json'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 0);
    });
    q('#ctImport').addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0]; if (!f) return;
      if (f.size > 1e6) { q('#ctMsg').textContent = 'File too large (max 1 MB).'; return; }
      const r = new FileReader();
      r.onload = () => { const res = A.health.parseContract(String(r.result)); if (!res.ok) { q('#ctMsg').textContent = res.reason; return; } const c2 = U.clone(S.ds.config || cfg); c2.contract = res.contract; rerun(c2); };
      r.readAsText(f);
    });
  };
  if (S.st) X.render();
})();
