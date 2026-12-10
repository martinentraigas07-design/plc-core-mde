/* PLC-CORE-MDE — Gráfico de tendencias multivariable (E9.3), SVG por DOM API (sin innerHTML).
 * Dibuja en un <g> dado. Reutilizado por la página «Alarmas y tendencias» y por el widget «Tendencia» del editor HMI.
 * Reglas de honestidad visual:
 *   · una muestra sin dato (BAD/UNAVAILABLE…) CORTA la línea: no se une con la siguiente ni se dibuja en 0;
 *   · un HUECO (GAP: navegador cerrado/suspendido) se sombrea y se rotula «sin adquisición»;
 *   · el eje X es el reloj del navegador (no del PLC).
 * Las series se distinguen por color Y por trazo (accesible sin color). UMD.
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory(require('./scada_hist.js'));
  else root.ScadaTrend = factory(root.ScadaHist);
}(typeof self !== 'undefined' ? self : this, function (HI) {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg';
  var COLORS = ['#0072B2', '#E69F00', '#009E73', '#CC79A7', '#D55E00', '#56B4E9', '#8B7B00', '#7A7A7A'];     // Okabe–Ito (daltónicos)
  var DASH = ['', '6 3', '2 3', '8 3 2 3', '', '6 3', '2 3', '8 3 2 3'];
  var PRIO_COL = { 1: '#d32f2f', 2: '#e65100', 3: '#b8860b', 4: '#546e7a' };
  function el(n, a, p) { var e = document.createElementNS(NS, n); if (a) for (var k in a) e.setAttribute(k, a[k]); if (p) p.appendChild(e); return e; }
  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function pad(n, k) { n = String(n); while (n.length < (k || 2)) n = '0' + n; return n; }
  function tfmt(t, span) { var d = new Date(t); var hm = pad(d.getHours()) + ':' + pad(d.getMinutes()); if (span <= 3600000 * 2) hm += ':' + pad(d.getSeconds()); if (span > 12 * 3600000) hm = pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + ' ' + hm; return hm; }
  function niceNum(v) { v = typeof v === 'boolean' ? (v ? 1 : 0) : Number(v); if (!isFinite(v)) return '—'; var a = Math.abs(v); return a >= 1000 ? v.toFixed(0) : a >= 100 ? v.toFixed(1) : a >= 1 ? v.toFixed(2) : v.toFixed(3); }

  /* o: { w,h, t0,t1, series:[{id,name,unit,samples,min?,max?}], mode:'abs'|'norm', colors:{bg,text,muted,border,grid,bad,accent}, cursorT, marks:[{t,prio}] } */
  function draw(g, o) {
    while (g.firstChild) g.removeChild(g.firstChild);
    var w = o.w, h = o.h, C = o.colors || {}, L = Math.min(54, Math.max(30, w * 0.12)), R = 8, T = 6, B = 20, pw = Math.max(10, w - L - R), ph = Math.max(10, h - T - B), t0 = o.t0, t1 = o.t1, span = Math.max(1, t1 - t0);
    var out = { plot: { x: L, y: T, w: pw, h: ph }, t2x: function (t) { return L + (t - t0) / span * pw; }, x2t: function (x) { return t0 + (x - L) / pw * span; }, ranges: [] };
    el('rect', { x: L, y: T, width: pw, height: ph, fill: C.bg || 'transparent', stroke: C.border || '#888', 'stroke-width': 1 }, g);
    var ser = (o.series || []).slice(0, 8), norm = o.mode === 'norm', gmin = Infinity, gmax = -Infinity;
    ser.forEach(function (s) {
      var mn = Infinity, mx = -Infinity; s.samples.forEach(function (p) { if (p[2] === 0 && isNum(p[1]) && p[0] >= t0 && p[0] <= t1) { if (p[1] < mn) mn = p[1]; if (p[1] > mx) mx = p[1]; } });
      if (isNum(s.min) && isNum(s.max) && s.max > s.min) { mn = s.min; mx = s.max; } else if (mn === Infinity) { mn = 0; mx = 1; } else if (mx - mn < 1e-9) { mn -= 0.5; mx += 0.5; } else { var pd = (mx - mn) * 0.06; mn -= pd; mx += pd; }
      s._mn = mn; s._mx = mx; if (mn < gmin) gmin = mn; if (mx > gmax) gmax = mx;
    });
    if (gmin === Infinity) { gmin = 0; gmax = 1; }
    // rejilla y rótulos
    for (var i = 0; i <= 4; i++) {
      var y = T + ph * i / 4; el('line', { x1: L, x2: L + pw, y1: y, y2: y, stroke: C.grid || C.border || '#888', 'stroke-opacity': 0.35, 'stroke-width': 1 }, g);
      var lab = norm ? (100 - i * 25) + ' %' : niceNum(gmax - (gmax - gmin) * i / 4);
      var tx = el('text', { x: L - 4, y: y + 4, 'text-anchor': 'end', 'font-size': 10, fill: C.muted || C.text || '#888' }, g); tx.textContent = lab;
    }
    for (i = 0; i <= 5; i++) {
      var x = L + pw * i / 5; el('line', { x1: x, x2: x, y1: T, y2: T + ph, stroke: C.grid || C.border || '#888', 'stroke-opacity': 0.25, 'stroke-width': 1 }, g);
      var tl = el('text', { x: x, y: h - 5, 'text-anchor': i === 0 ? 'start' : i === 5 ? 'end' : 'middle', 'font-size': 10, fill: C.muted || C.text || '#888' }, g); tl.textContent = tfmt(t0 + span * i / 5, span);
    }
    var clip = 'tc' + Math.floor(Math.random() * 1e9), cp = el('clipPath', { id: clip }, g); el('rect', { x: L, y: T, width: pw, height: ph }, cp);
    var plot = el('g', { 'clip-path': 'url(#' + clip + ')' }, g);
    // huecos y tramos sin dato (de la primera serie visible y de cada una, tenue)
    ser.forEach(function (s, k) {
      var a = s.samples;
      for (var j = 0; j < a.length; j++) {
        var p = a[j]; if (p[2] === 0) continue; var nx = a[j + 1] ? a[j + 1][0] : t1; if (nx < t0 || p[0] > t1) continue;
        var xa = Math.max(L, out.t2x(Math.max(p[0], t0))), xb = Math.min(L + pw, out.t2x(Math.min(nx, t1)));
        if (xb - xa < 0.5) continue;
        if (p[2] === 5) { if (k === 0) { el('rect', { x: xa, y: T, width: xb - xa, height: ph, fill: C.muted || '#888', 'fill-opacity': 0.18 }, plot); if (xb - xa > 60) { var gt = el('text', { x: (xa + xb) / 2, y: T + 12, 'text-anchor': 'middle', 'font-size': 10, fill: C.muted || '#888' }, plot); gt.textContent = 'sin adquisición'; } } }
        else el('rect', { x: xa, y: T + ph - 5 - k * 0, width: xb - xa, height: 5, fill: C.bad || '#d32f2f', 'fill-opacity': 0.55 }, plot);
      }
    });
    // series
    ser.forEach(function (s, k) {
      var mn = norm ? s._mn : gmin, mx = norm ? s._mx : gmax, rg = (mx - mn) || 1, pts = [], segs = [];
      function flushSeg() { if (pts.length >= 2) segs.push(pts.join(' ')); else if (pts.length === 1) { var q = pts[0].split(','); el('circle', { cx: q[0], cy: q[1], r: 2, fill: COLORS[k] }, plot); } pts = []; }
      s.samples.forEach(function (p) {
        if (p[2] !== 0 || !isNum(p[1])) { flushSeg(); return; }
        var xx = out.t2x(p[0]), yy = T + ph - (p[1] - mn) / rg * ph; pts.push(xx.toFixed(1) + ',' + Math.max(T - 2, Math.min(T + ph + 2, yy)).toFixed(1));
      }); flushSeg();
      segs.forEach(function (d) { var a = { points: d, fill: 'none', stroke: COLORS[k], 'stroke-width': 1.8, 'stroke-linejoin': 'round' }; if (DASH[k]) a['stroke-dasharray'] = DASH[k]; el('polyline', a, plot); });
      out.ranges.push({ id: s.id, min: mn, max: mx, color: COLORS[k], dash: DASH[k] });
    });
    // marcas de alarmas activas
    (o.marks || []).forEach(function (m) { if (m.t < t0 || m.t > t1) return; var x = out.t2x(m.t), c = PRIO_COL[m.prio] || '#546e7a'; el('line', { x1: x, x2: x, y1: T, y2: T + ph, stroke: c, 'stroke-width': 1, 'stroke-dasharray': '2 3', 'stroke-opacity': 0.8 }, plot); el('polygon', { points: (x - 4) + ',' + T + ' ' + (x + 4) + ',' + T + ' ' + x + ',' + (T + 7), fill: c }, plot); });
    // cursor
    if (isNum(o.cursorT) && o.cursorT >= t0 && o.cursorT <= t1) { var cx = out.t2x(o.cursorT); el('line', { x1: cx, x2: cx, y1: T, y2: T + ph, stroke: C.text || '#000', 'stroke-width': 1 }, g); }
    return out;
  }
  function legend(series) { return series.slice(0, 8).map(function (s, k) { return { id: s.id, name: s.name, unit: s.unit, color: COLORS[k], dash: DASH[k] }; }); }
  return { draw: draw, legend: legend, COLORS: COLORS, DASH: DASH, PRIO_COL: PRIO_COL, tfmt: tfmt };
}));
