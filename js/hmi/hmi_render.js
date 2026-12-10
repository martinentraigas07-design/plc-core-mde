/* PLC-CORE-MDE — HMI: renderizador SVG (E9.2)
 *
 * Dibuja una superficie (pantalla o definición de componente) como SVG. Se construye una vez (build) y luego solo se actualizan
 * atributos (update) cuando cambian los datos: sin reconstruir el DOM por cada lectura.
 * Seguridad: SOLO DOM API (createElementNS/setAttribute/textContent). Ningún dato del PLC ni del proyecto se interpreta como HTML.
 * Calidad: dato inválido → trama diagonal + "?" (el valor nunca se muestra como 0); dato viejo (STALE) → atenuado + reloj.
 * Colores: fichas @bg @panel @panel2 @border @text @muted @accent @ok @warn @bad @info resueltas según el tema de la pantalla.
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory(require('./hmi_model.js'), require('./hmi_bind.js'));
  else root.HmiRender = factory(root.HmiModel, root.HmiBind);
}(typeof self !== 'undefined' ? self : this, function (M, B) {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg';
  var PAL = {
    dark:  { bg: '#0f141b', panel: '#1b2330', panel2: '#243044', border: '#3a4a63', text: '#e6edf6', muted: '#8b9ab0', accent: '#f5a524', ok: '#2fbf71', warn: '#f5a524', bad: '#ef5350', info: '#4aa3ff' },
    light: { bg: '#f4f6fa', panel: '#ffffff', panel2: '#e9eef5', border: '#8c9bb2', text: '#1a2433', muted: '#5d6b80', accent: '#b36b00', ok: '#1a8f4e', warn: '#b36b00', bad: '#c62828', info: '#1769c2' }
  };
  var FONT = { ui: 'system-ui,"Segoe UI",Roboto,Helvetica,Arial,sans-serif', mono: 'ui-monospace,Consolas,"DejaVu Sans Mono",monospace' };
  var uidSeq = 0;
  // valores por defecto de cada propiedad (una pieza nueva o un archivo sin ese campo se dibuja igual)
  var DEF = {}; Object.keys(M.PD).forEach(function (k) { if (k === 'src' || k === 'tag' || k === 'ex' || k === 'comp') return; var d = M.PD[k]; DEF[k] = d[0] === 'n' ? d[3] : d[0] === 'c' ? d[1] : d[0] === 's' ? d[2] : d[0] === 'b' ? d[1] : d[0] === 'e' ? d[2] : undefined; });
  function el(name, attrs, parent) { var e = document.createElementNS(NS, name); if (attrs) for (var k in attrs) e.setAttribute(k, attrs[k]); if (parent) parent.appendChild(e); return e; }
  function set(e, k, v) { var c = e.__a || (e.__a = {}); v = String(v); if (c[k] !== v) { c[k] = v; e.setAttribute(k, v); } }
  function txt(e, s) { s = String(s); if (e.__t !== s) { e.__t = s; e.textContent = s; } }
  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function clamp01(f) { return f < 0 ? 0 : f > 1 ? 1 : f; }
  function pt(cx, cy, r, deg) { var a = deg * Math.PI / 180; return [cx + r * Math.sin(a), cy - r * Math.cos(a)]; }
  function arc(cx, cy, r, a0, a1) { var p0 = pt(cx, cy, r, a0), p1 = pt(cx, cy, r, a1); return 'M' + p0[0].toFixed(2) + ' ' + p0[1].toFixed(2) + ' A' + r + ' ' + r + ' 0 ' + ((a1 - a0) > 180 ? 1 : 0) + ' 1 ' + p1[0].toFixed(2) + ' ' + p1[1].toFixed(2); }

  function create(svg, opts) {
    opts = opts || {};
    var theme = opts.theme || 'dark', P = PAL[theme], recs = [], byId = {}, defsEl, root_, project = opts.project, mode = opts.mode || 'edit';
    function col(c) { if (typeof c === 'string' && c.charAt(0) === '@') return P[c.slice(1)] || P.text; return c; }
    function ensureDefs() {
      defsEl = el('defs', null, svg);
      var rg = el('radialGradient', { id: 'hmi-gloss', cx: '35%', cy: '30%', r: '70%' }, defsEl);
      el('stop', { offset: '0', 'stop-color': '#fff', 'stop-opacity': '0.55' }, rg); el('stop', { offset: '1', 'stop-color': '#fff', 'stop-opacity': '0' }, rg);
      var pat = el('pattern', { id: 'hmi-hatch', width: '8', height: '8', patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, defsEl);
      el('rect', { width: '8', height: '8', fill: P.bg, 'fill-opacity': '0.55' }, pat); el('rect', { width: '3', height: '8', fill: P.bad, 'fill-opacity': '0.85' }, pat);
      var fl = el('filter', { id: 'hmi-glow', x: '-50%', y: '-50%', width: '200%', height: '200%' }, defsEl);
      el('feGaussianBlur', { stdDeviation: '4' }, fl);
    }

    /* ── construcción de cada tipo ─────────────────────────────── */
    function mk(o, scope, depth) {
      var g = el('g', { 'data-id': o.id, 'class': 'hmi-o hmi-' + o.type });
      var rec = { o: o, g: g, kids: [], parts: {}, scope: scope, depth: depth, time: false };
      g.__rec = rec; byId[o.id] = byId[o.id] || rec;
      var T = o.type;
      if (mode === 'edit') {   // área de selección transparente (líneas finas, textos y grupos se pueden agarrar con facilidad)
        if (T === 'line' || T === 'polyline') rec.parts.hit = el('polyline', { fill: 'none', stroke: 'transparent', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'class': 'hmi-hit' }, g);
        else rec.parts.hit = el('rect', { fill: 'transparent', stroke: 'none', 'class': 'hmi-hit' }, g);
      }
      var body = rec.body = el('g', null, g);
      if (T === 'rect' || T === 'ellipse' || T === 'polygon') {
        rec.parts.shape = el(T === 'rect' ? 'rect' : T === 'ellipse' ? 'ellipse' : 'polygon', null, body);
        var cid = 'hmi-c' + (++uidSeq); rec.parts.clip = el('clipPath', { id: cid }, body); rec.parts.clipR = el('rect', null, rec.parts.clip);
        rec.parts.lvl = el(T === 'rect' ? 'rect' : T === 'ellipse' ? 'ellipse' : 'polygon', { 'clip-path': 'url(#' + cid + ')' }, body);
      } else if (T === 'line' || T === 'polyline') { rec.parts.shape = el('polyline', { fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, body); }
      else if (T === 'text') { rec.parts.text = el('text', null, body); }
      else if (T === 'image') { rec.parts.img = el('image', null, body); rec.parts.ph = el('rect', { fill: 'none', 'stroke-dasharray': '4 4' }, body); }
      else if (T === 'display') { rec.parts.bg = el('rect', null, body); rec.parts.lab = el('text', null, body); rec.parts.val = el('text', null, body); }
      else if (T === 'bar') { rec.parts.track = el('rect', null, body); rec.parts.lv = el('rect', null, body); rec.parts.ticks = el('g', null, body); rec.parts.val = el('text', null, body); }
      else if (T === 'gauge') { rec.parts.bg = el('rect', null, body); rec.parts.arcs = el('g', null, body); rec.parts.track = el('path', { fill: 'none', 'stroke-linecap': 'butt' }, body); rec.parts.ticks = el('g', null, body); rec.parts.needle = el('line', { 'stroke-linecap': 'round' }, body); rec.parts.hub = el('circle', null, body); rec.parts.val = el('text', null, body); rec.parts.lab = el('text', null, body); }
      else if (T === 'lamp') { rec.parts.glow = el('rect', { filter: 'url(#hmi-glow)' }, body); rec.parts.shape = el('rect', null, body); rec.parts.gloss = el('rect', { fill: 'url(#hmi-gloss)', 'pointer-events': 'none' }, body); rec.parts.lab = el('text', null, body); }
      else if (T === 'button') { rec.parts.shape = el('rect', null, body); rec.parts.hi = el('rect', { fill: 'url(#hmi-gloss)', 'pointer-events': 'none' }, body); rec.parts.text = el('text', null, body); }
      else if (T === 'switch') { rec.parts.track = el('rect', null, body); rec.parts.knob = el('circle', null, body); rec.parts.lab = el('text', null, body); }
      else if (T === 'slider') { rec.parts.track = el('rect', null, body); rec.parts.fillr = el('rect', null, body); rec.parts.knob = el('circle', null, body); rec.parts.val = el('text', null, body); rec.parts.lab = el('text', null, body); }
      else if (T === 'input') { rec.parts.bg = el('rect', null, body); rec.parts.lab = el('text', null, body); rec.parts.val = el('text', null, body); }
      else if (M.TYPES[T].sup) { rec.parts.bg = el('rect', null, body); rec.parts.sup = el('g', null, body); }
      else if (T === 'group') {
        rec.parts.inner = el('g', null, body);
        (o.children || []).forEach(function (c) { var k = mk(c, scope, depth + 1); rec.kids.push(k); rec.parts.inner.appendChild(k.g); });
      } else if (T === 'comp') {
        var def = project && project.components.filter(function (c) { return c.id === o.comp; })[0];
        rec.def = def; rec.parts.inner = el('g', null, body);
        if (def && depth < 5) def.objects.forEach(function (c) { var k = mk(c, scope, depth + 1); k.inComp = rec; rec.kids.push(k); rec.parts.inner.appendChild(k.g); });
        else if (!def) { rec.parts.ph = el('rect', { fill: 'none', stroke: '#ef5350', 'stroke-dasharray': '4 4' }, body); }
      }
      // marcas de calidad
      rec.parts.badge = el('g', { 'pointer-events': 'none', visibility: 'hidden' }, g);
      rec.parts.hatch = el('rect', { fill: 'url(#hmi-hatch)', 'pointer-events': 'none' }, rec.parts.badge);
      rec.parts.badgeT = el('text', { 'text-anchor': 'end', 'font-weight': 'bold', 'font-size': '14', fill: P.bad }, rec.parts.badge);
      if ((o.bind || []).some(function (b) { return /\b(blink|t)\s*\(/.test(b.src); }) || /\b(blink|t)\s*\(/.test(o.ex || '')) rec.time = true;
      if (o.spin || o.flow || o.blink || (o.bind || []).some(function (b) { return b.prop === 'spin' || b.prop === 'flow' || b.prop === 'blink'; })) rec.anim = true;
      recs.push(rec);
      return rec;
    }

    /* ── pintura de cada tipo (props ya resueltas) ─────────────── */
    function fontOf(p, e) { set(e, 'font-family', FONT[p.font] || FONT.ui); }
    function paint(rec, p, wv, st) {
      var T = rec.o.type, w = p.w, h = p.h, P_ = rec.parts, stroke = col(p.stroke), fill = col(p.fill), body = rec.body;
      var sw = isNum(p.sw) ? p.sw : 2, dash = p.dash === 'dash' ? '10 6' : p.dash === 'dot' ? '2 5' : p.dash === 'dashdot' ? '10 5 2 5' : null;
      function strokeAttrs(e) { set(e, 'stroke', stroke); set(e, 'stroke-width', sw); if (dash) set(e, 'stroke-dasharray', dash); else if (e.__a && e.__a['stroke-dasharray']) { e.removeAttribute('stroke-dasharray'); e.__a['stroke-dasharray'] = null; } }
      if (T === 'rect') {
        [P_.shape, P_.lvl].forEach(function (e) { set(e, 'width', w); set(e, 'height', h); set(e, 'rx', Math.min(p.rx || 0, w / 2, h / 2)); });
        set(P_.shape, 'fill', fill); strokeAttrs(P_.shape); setLevel(rec, p, w, h);
      } else if (T === 'ellipse') {
        [P_.shape, P_.lvl].forEach(function (e) { set(e, 'cx', w / 2); set(e, 'cy', h / 2); set(e, 'rx', w / 2); set(e, 'ry', h / 2); });
        set(P_.shape, 'fill', fill); strokeAttrs(P_.shape); setLevel(rec, p, w, h);
      } else if (T === 'polygon') {
        var pts = (p.pts || []).map(function (q) { return (q[0] * w).toFixed(1) + ',' + (q[1] * h).toFixed(1); }).join(' ');
        set(P_.shape, 'points', pts); set(P_.lvl, 'points', pts); set(P_.shape, 'fill', fill); strokeAttrs(P_.shape); setLevel(rec, p, w, h);
      } else if (T === 'line' || T === 'polyline') {
        set(P_.shape, 'points', (p.pts || []).map(function (q) { return (q[0] * w).toFixed(1) + ',' + (q[1] * h).toFixed(1); }).join(' '));
        set(P_.shape, 'stroke', stroke); set(P_.shape, 'stroke-width', Math.max(0.5, sw));
        if (p.flow) set(P_.shape, 'stroke-dasharray', (sw * 2.2).toFixed(1) + ' ' + (sw * 1.6).toFixed(1)); else if (dash) set(P_.shape, 'stroke-dasharray', dash); else if (P_.shape.__a && P_.shape.__a['stroke-dasharray']) { P_.shape.removeAttribute('stroke-dasharray'); P_.shape.__a['stroke-dasharray'] = null; }
      } else if (T === 'text') {
        var tx = P_.text; fontOf(p, tx); set(tx, 'font-size', p.fs); set(tx, 'font-weight', p.fw); set(tx, 'fill', col(p.fill)); set(tx, 'text-anchor', p.ta);
        set(tx, 'x', p.ta === 'start' ? 0 : p.ta === 'end' ? w : w / 2); set(tx, 'y', h / 2); set(tx, 'dominant-baseline', 'central'); txt(tx, p.text === undefined ? '' : p.text);
      } else if (T === 'image') {
        set(P_.ph, 'width', w); set(P_.ph, 'height', h); set(P_.ph, 'stroke', col('@muted'));
        if (p.src) { set(P_.img, 'href', p.src); set(P_.img, 'width', w); set(P_.img, 'height', h); set(P_.img, 'preserveAspectRatio', p.fit === 'stretch' ? 'none' : p.fit === 'cover' ? 'xMidYMid slice' : 'xMidYMid meet'); P_.ph.setAttribute('visibility', 'hidden'); } else P_.ph.setAttribute('visibility', 'visible');
      } else if (T === 'display') {
        set(P_.bg, 'width', w); set(P_.bg, 'height', h); set(P_.bg, 'rx', 8); set(P_.bg, 'fill', fill); strokeAttrs(P_.bg);
        var lab = P_.lab; set(lab, 'x', 10); set(lab, 'y', 6); set(lab, 'dominant-baseline', 'hanging'); set(lab, 'font-size', Math.max(9, Math.min(13, h * 0.2))); set(lab, 'fill', col('@muted')); fontOf(p, lab); txt(lab, p.label || '');
        var v = P_.val; fontOf({ font: 'mono' }, v); set(v, 'x', w - 10); set(v, 'y', h - 8); set(v, 'text-anchor', 'end'); set(v, 'dominant-baseline', 'alphabetic');
        var fs = p.fs || Math.min(30, h * 0.42); set(v, 'font-size', fs); set(v, 'fill', col(p.fc)); set(v, 'font-weight', 'bold');
        txt(v, wv && wv.valid ? B.fmtNum(wv.v, p.dec, p.unit) : '—');
      } else if (T === 'bar') {
        var vert = p.orient !== 'h', lw = p.ticks > 0 ? (vert ? 38 : 0) : 0, bh = p.ticks > 0 && !vert ? 22 : 0, tx0 = lw, tw = w - lw, th = h - bh;
        set(P_.track, 'x', tx0); set(P_.track, 'y', 0); set(P_.track, 'width', Math.max(1, tw)); set(P_.track, 'height', Math.max(1, th)); set(P_.track, 'rx', 4); set(P_.track, 'fill', fill); set(P_.track, 'stroke', stroke); set(P_.track, 'stroke-width', 2);
        var f = wv && wv.valid && isNum(wv.v) && p.max !== p.min ? clamp01((wv.v - p.min) / (p.max - p.min)) : 0;
        set(P_.lv, 'rx', 3); set(P_.lv, 'fill', col(p.lvlColor));
        if (vert) { set(P_.lv, 'x', tx0 + 2); set(P_.lv, 'width', Math.max(0, tw - 4)); set(P_.lv, 'height', Math.max(0, (th - 4) * f)); set(P_.lv, 'y', th - 2 - Math.max(0, (th - 4) * f)); }
        else { set(P_.lv, 'x', 2); set(P_.lv, 'y', 2); set(P_.lv, 'height', Math.max(0, th - 4)); set(P_.lv, 'width', Math.max(0, (tw - 4) * f)); }
        P_.lv.setAttribute('visibility', wv && wv.valid ? 'visible' : 'hidden');
        buildTicks(rec, p, vert, tx0, tw, th, w, h);
        var vv = P_.val; fontOf({ font: 'mono' }, vv); set(vv, 'x', tx0 + tw / 2); set(vv, 'y', vert ? th / 2 : th / 2); set(vv, 'text-anchor', 'middle'); set(vv, 'dominant-baseline', 'central'); set(vv, 'font-size', Math.max(10, Math.min(18, tw * 0.22))); set(vv, 'font-weight', 'bold'); set(vv, 'fill', col(p.fc)); set(vv, 'paint-order', 'stroke'); set(vv, 'stroke', col('@bg')); set(vv, 'stroke-width', 3);
        txt(vv, wv && wv.valid ? B.fmtNum(wv.v, p.dec, p.unit) : '—');
      } else if (T === 'gauge') {
        var cx = w / 2, cy = h * 0.58, r = Math.max(10, Math.min(w / 2 - 12, h * 0.58 - 10)), A0 = -120, A1 = 120, rg = (p.max === p.min) ? 1 : (p.max - p.min);
        set(P_.bg, 'width', w); set(P_.bg, 'height', h); set(P_.bg, 'rx', 10); set(P_.bg, 'fill', fill); set(P_.bg, 'stroke', stroke); set(P_.bg, 'stroke-width', 2);
        set(P_.track, 'd', arc(cx, cy, r, A0, A1)); set(P_.track, 'stroke', col('@panel2')); set(P_.track, 'stroke-width', Math.max(6, r * 0.16));
        buildBands(rec, p, cx, cy, r, A0, A1, rg);
        buildGaugeTicks(rec, p, cx, cy, r, A0, A1);
        var fg = wv && wv.valid && isNum(wv.v) ? clamp01((wv.v - p.min) / rg) : 0, ang = A0 + (A1 - A0) * fg, tip = pt(cx, cy, r * 0.82, ang);
        set(P_.needle, 'x1', cx); set(P_.needle, 'y1', cy); set(P_.needle, 'x2', tip[0]); set(P_.needle, 'y2', tip[1]); set(P_.needle, 'stroke', col(p.lvlColor)); set(P_.needle, 'stroke-width', Math.max(3, r * 0.05));
        P_.needle.setAttribute('visibility', wv && wv.valid ? 'visible' : 'hidden');
        set(P_.hub, 'cx', cx); set(P_.hub, 'cy', cy); set(P_.hub, 'r', Math.max(5, r * 0.09)); set(P_.hub, 'fill', col('@text'));
        var gv = P_.val; fontOf({ font: 'mono' }, gv); set(gv, 'x', cx); set(gv, 'y', Math.min(h - 8, cy + r * 0.55)); set(gv, 'text-anchor', 'middle'); set(gv, 'font-size', Math.max(11, Math.min(26, r * 0.32))); set(gv, 'font-weight', 'bold'); set(gv, 'fill', col(p.fc));
        txt(gv, wv && wv.valid ? B.fmtNum(wv.v, p.dec, p.unit) : '—');
        var gl = P_.lab; fontOf(p, gl); set(gl, 'x', cx); set(gl, 'y', h - 6); set(gl, 'text-anchor', 'middle'); set(gl, 'font-size', 12); set(gl, 'fill', col('@muted')); txt(gl, p.label || '');
      } else if (M.TYPES[T].sup) {
        set(P_.bg, 'width', w); set(P_.bg, 'height', h); set(P_.bg, 'rx', 8); set(P_.bg, 'fill', fill); strokeAttrs(P_.bg);
        var SUP = (typeof globalThis !== 'undefined' ? globalThis : {}).HmiSup;
        if (SUP) SUP.draw(T, P_.sup, p, w, h, { col: col, mode: mode === 'edit' ? 'edit' : 'run', themeKey: theme });
        else { var sl = P_.sup.__t || (P_.sup.__t = el('text', null, P_.sup)); set(sl, 'x', w / 2); set(sl, 'y', h / 2); set(sl, 'text-anchor', 'middle'); set(sl, 'fill', col('@muted')); txt(sl, 'Widget de supervisión (requiere scada.html)'); }
      } else if (T === 'lamp') {
        var on = wv && wv.valid ? !!B_truthy(wv.v) : false, c = on ? col(p.onColor) : col(p.offColor), sq = p.shape === 'square';
        [P_.glow, P_.shape, P_.gloss].forEach(function (e) { setShape(e, sq, w, h); });
        set(P_.shape, 'fill', c); set(P_.shape, 'stroke', stroke); set(P_.shape, 'stroke-width', 2);
        set(P_.glow, 'fill', c); set(P_.glow, 'opacity', on ? 0.9 : 0); set(P_.gloss, 'opacity', on ? 1 : 0.5);
        var ll = P_.lab; fontOf(p, ll); set(ll, 'x', w / 2); set(ll, 'y', h + 4); set(ll, 'dominant-baseline', 'hanging'); set(ll, 'text-anchor', 'middle'); set(ll, 'font-size', 12); set(ll, 'fill', col(p.fc)); txt(ll, p.label || '');
      } else if (T === 'button') {
        set(P_.shape, 'width', w); set(P_.shape, 'height', h); set(P_.shape, 'rx', p.rx === undefined ? 8 : p.rx); set(P_.shape, 'fill', fill); set(P_.shape, 'stroke', stroke); set(P_.shape, 'stroke-width', 2);
        set(P_.hi, 'width', w); set(P_.hi, 'height', h); set(P_.hi, 'rx', p.rx === undefined ? 8 : p.rx); set(P_.hi, 'opacity', 0.35);
        var bt = P_.text; fontOf(p, bt); set(bt, 'x', w / 2); set(bt, 'y', h / 2); set(bt, 'text-anchor', 'middle'); set(bt, 'dominant-baseline', 'central'); set(bt, 'font-size', p.fs || Math.min(20, h * 0.4)); set(bt, 'font-weight', 'bold'); set(bt, 'fill', col(p.fc)); txt(bt, p.label || '');
      } else if (T === 'switch') {
        var son = wv && wv.valid ? !!B_truthy(wv.v) : false, kh = h * 0.78, kr = kh / 2;
        set(P_.track, 'width', w); set(P_.track, 'height', h); set(P_.track, 'rx', h / 2); set(P_.track, 'fill', son ? col(p.onColor) : col(p.offColor)); set(P_.track, 'stroke', col('@border')); set(P_.track, 'stroke-width', 2);
        set(P_.knob, 'r', kr); set(P_.knob, 'cy', h / 2); set(P_.knob, 'cx', son ? w - h / 2 : h / 2); set(P_.knob, 'fill', '#fff'); set(P_.knob, 'stroke', '#00000033');
        var sl = P_.lab; fontOf(p, sl); set(sl, 'x', w / 2); set(sl, 'y', h + 4); set(sl, 'dominant-baseline', 'hanging'); set(sl, 'text-anchor', 'middle'); set(sl, 'font-size', 12); set(sl, 'fill', col(p.fc)); txt(sl, p.label || '');
      } else if (T === 'slider') {
        var vh = p.orient === 'v', th2 = 10, f2 = rec.drag !== undefined ? rec.drag : (wv && wv.valid && isNum(wv.v) && p.max !== p.min ? clamp01((wv.v - p.min) / (p.max - p.min)) : 0), kr2 = Math.min(w, h) * (vh ? 0.28 : 0.3);
        rec.geo = { vert: vh, w: w, h: h, pad: kr2 + 4 };
        if (vh) {
          var L = h - 2 * (kr2 + 4); set(P_.track, 'x', w / 2 - th2 / 2); set(P_.track, 'y', kr2 + 4); set(P_.track, 'width', th2); set(P_.track, 'height', L);
          set(P_.fillr, 'x', w / 2 - th2 / 2); set(P_.fillr, 'width', th2); set(P_.fillr, 'height', L * f2); set(P_.fillr, 'y', kr2 + 4 + L * (1 - f2)); set(P_.knob, 'cx', w / 2); set(P_.knob, 'cy', kr2 + 4 + L * (1 - f2));
        } else {
          var L2 = w - 2 * (kr2 + 4); set(P_.track, 'x', kr2 + 4); set(P_.track, 'y', h / 2 - th2 / 2); set(P_.track, 'width', L2); set(P_.track, 'height', th2);
          set(P_.fillr, 'x', kr2 + 4); set(P_.fillr, 'y', h / 2 - th2 / 2); set(P_.fillr, 'height', th2); set(P_.fillr, 'width', L2 * f2); set(P_.knob, 'cx', kr2 + 4 + L2 * f2); set(P_.knob, 'cy', h / 2);
        }
        set(P_.track, 'rx', 5); set(P_.track, 'fill', fill); set(P_.track, 'stroke', stroke); set(P_.track, 'stroke-width', 1.5); set(P_.fillr, 'rx', 5); set(P_.fillr, 'fill', col(p.lvlColor));
        set(P_.knob, 'r', kr2); set(P_.knob, 'fill', '#fff'); set(P_.knob, 'stroke', col(p.lvlColor)); set(P_.knob, 'stroke-width', 3);
        var sv = P_.val; fontOf({ font: 'mono' }, sv); set(sv, 'x', vh ? w / 2 + kr2 + 6 : w / 2); set(sv, 'y', vh ? h / 2 : 2); set(sv, 'text-anchor', vh ? 'start' : 'middle'); set(sv, 'dominant-baseline', vh ? 'central' : 'hanging'); set(sv, 'font-size', 13); set(sv, 'fill', col(p.fc));
        var shown = rec.drag !== undefined ? p.min + rec.drag * (p.max - p.min) : (wv && wv.valid ? wv.v : null);
        txt(sv, shown !== null && shown !== undefined ? B.fmtNum(shown, p.dec, p.unit) : '—');
        var sll = P_.lab; fontOf(p, sll); set(sll, 'x', vh ? w / 2 : 0); set(sll, 'y', h + 2); set(sll, 'dominant-baseline', 'hanging'); set(sll, 'text-anchor', vh ? 'middle' : 'start'); set(sll, 'font-size', 12); set(sll, 'fill', col('@muted')); txt(sll, p.label || '');
      } else if (T === 'input') {
        set(P_.bg, 'width', w); set(P_.bg, 'height', h); set(P_.bg, 'rx', 8); set(P_.bg, 'fill', fill); set(P_.bg, 'stroke', col('@accent')); set(P_.bg, 'stroke-width', 2);
        var il = P_.lab; fontOf(p, il); set(il, 'x', 10); set(il, 'y', 6); set(il, 'dominant-baseline', 'hanging'); set(il, 'font-size', 12); set(il, 'fill', col('@muted')); txt(il, p.label || '');
        var iv = P_.val; fontOf({ font: 'mono' }, iv); set(iv, 'x', w - 10); set(iv, 'y', h - 9); set(iv, 'text-anchor', 'end'); set(iv, 'font-size', p.fs || Math.min(24, h * 0.4)); set(iv, 'font-weight', 'bold'); set(iv, 'fill', col(p.fc));
        txt(iv, wv && wv.valid ? B.fmtNum(wv.v, p.dec, p.unit) : '—');
      } else if (T === 'group') {
        set(P_.inner, 'transform', 'scale(' + (w / p.bw) + ' ' + (h / p.bh) + ')');
      } else if (T === 'comp') {
        var dw = rec.def ? rec.def.w : w, dh = rec.def ? rec.def.h : h; set(P_.inner, 'transform', 'scale(' + (w / dw) + ' ' + (h / dh) + ')');
        if (P_.ph) { set(P_.ph, 'width', w); set(P_.ph, 'height', h); }
      }
      // marcas de calidad
      var bad = st.invalid && mode !== 'edit', old = st.stale && mode !== 'edit', B_ = P_.badge;
      if ((bad || old) && T !== 'group' && T !== 'comp') {
        B_.setAttribute('visibility', 'visible'); set(P_.hatch, 'width', w); set(P_.hatch, 'height', h); P_.hatch.setAttribute('visibility', bad ? 'visible' : 'hidden');
        set(P_.badgeT, 'x', w - 3); set(P_.badgeT, 'y', 14); set(P_.badgeT, 'fill', bad ? P.bad : P.warn);
        // E9.2-B: indicación explícita (no solo color/símbolo): con espacio se escribe SIN DATO / DESACTUALIZADO
        txt(P_.badgeT, bad ? (w >= 64 ? 'SIN DATO' : '?') : (w >= 190 ? 'DESACTUALIZADO' : '⏱')); set(P_.badgeT, 'font-size', bad && w >= 64 || w >= 190 ? 11 : 14);
        set(P_.badgeT, 'stroke', P.panel); set(P_.badgeT, 'stroke-width', 3); set(P_.badgeT, 'paint-order', 'stroke');   // contorno del color del fondo: la insignia se lee sobre cualquier contenido
        B_.setAttribute('data-q', bad ? 'invalid' : 'stale');
      } else { B_.setAttribute('visibility', 'hidden'); P_.hatch.setAttribute('visibility', 'hidden'); }
    }
    function B_truthy(v) { return typeof v === 'number' ? v !== 0 : !!v; }
    function setShape(e, sq, w, h) {
      var m = Math.min(w, h); set(e, 'x', 0); set(e, 'y', 0); set(e, 'width', w); set(e, 'height', h); set(e, 'rx', sq ? Math.max(2, m * 0.14) : m / 2);
    }
    function setLevel(rec, p, w, h) {
      var P_ = rec.parts;
      if (!isNum(p.lvl) || p.lvl < 0) { P_.lvl.setAttribute('visibility', 'hidden'); return; }
      P_.lvl.setAttribute('visibility', 'visible'); set(P_.lvl, 'fill', col(p.lvlColor)); set(P_.lvl, 'stroke', 'none');
      var f = clamp01(p.lvl), d = p.lvlDir || 'up', x = 0, y = 0, cw = w, ch = h;
      if (d === 'up') { ch = h * f; y = h - ch; } else if (d === 'down') { ch = h * f; } else if (d === 'right') { cw = w * f; } else { cw = w * f; x = w - cw; }
      set(P_.clipR, 'x', x); set(P_.clipR, 'y', y); set(P_.clipR, 'width', cw); set(P_.clipR, 'height', ch);
    }
    function buildTicks(rec, p, vert, tx0, tw, th, w, h) {
      var g = rec.parts.ticks, key = [p.ticks, p.min, p.max, vert, tx0, tw, th, P.muted, p.dec].join('|'); if (g.__k === key) return; g.__k = key; while (g.firstChild) g.removeChild(g.firstChild);
      if (!(p.ticks > 0)) return; var n = Math.min(20, Math.max(2, Math.floor(p.ticks)));
      for (var i = 0; i < n; i++) {
        var f = i / (n - 1), val = p.min + f * (p.max - p.min), s = String(Math.round(val * 100) / 100);
        if (vert) { var y = th - 2 - (th - 4) * f; el('line', { x1: tx0 - 6, x2: tx0 - 1, y1: y, y2: y, stroke: P.muted, 'stroke-width': 1.5 }, g); var t = el('text', { x: tx0 - 9, y: y, 'text-anchor': 'end', 'dominant-baseline': 'central', 'font-size': 11, fill: P.muted, 'font-family': FONT.mono }, g); t.textContent = s; }
        else { var x = 2 + (tw - 4) * f; el('line', { x1: x, x2: x, y1: th + 1, y2: th + 6, stroke: P.muted, 'stroke-width': 1.5 }, g); var t2 = el('text', { x: x, y: th + 8, 'text-anchor': 'middle', 'dominant-baseline': 'hanging', 'font-size': 11, fill: P.muted, 'font-family': FONT.mono }, g); t2.textContent = s; }
      }
    }
    function buildBands(rec, p, cx, cy, r, A0, A1, rg) {
      var g = rec.parts.arcs, key = JSON.stringify([p.bands, p.min, p.max, cx, cy, r, theme]); if (g.__k === key) return; g.__k = key; while (g.firstChild) g.removeChild(g.firstChild);
      (p.bands || []).forEach(function (b) {
        var a = clamp01((b.a - p.min) / rg), c = clamp01((b.b - p.min) / rg); if (c <= a) return;
        el('path', { d: arc(cx, cy, r, A0 + (A1 - A0) * a, A0 + (A1 - A0) * c), fill: 'none', stroke: col(b.c), 'stroke-width': Math.max(6, r * 0.16), 'stroke-opacity': 0.9 }, g);
      });
    }
    function buildGaugeTicks(rec, p, cx, cy, r, A0, A1) {
      var g = rec.parts.ticks, key = [p.min, p.max, cx, cy, r, theme].join('|'); if (g.__k === key) return; g.__k = key; while (g.firstChild) g.removeChild(g.firstChild);
      for (var i = 0; i <= 4; i++) {
        var a = A0 + (A1 - A0) * i / 4, p0 = pt(cx, cy, r + r * 0.12, a), p1 = pt(cx, cy, r + r * 0.2, a), pl = pt(cx, cy, r + r * 0.34, a);
        el('line', { x1: p0[0], y1: p0[1], x2: p1[0], y2: p1[1], stroke: P.muted, 'stroke-width': 1.5 }, g);
        var t = el('text', { x: pl[0], y: pl[1], 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': Math.max(9, r * 0.14), fill: P.muted, 'font-family': FONT.mono }, g); t.textContent = String(Math.round((p.min + (p.max - p.min) * i / 4) * 100) / 100);
      }
    }

    /* ── actualización ─────────────────────────────────────────── */
    function geom(rec, p) {
      var T = rec.o.type, w = p.w, h = p.h;
      var tr = 'translate(' + (+p.x).toFixed(2) + ' ' + (+p.y).toFixed(2) + ')';
      var ang = (isNum(p.rot) ? p.rot : 0) + (rec.spinA || 0);
      if (ang) tr += ' rotate(' + ang.toFixed(2) + ' ' + (w / 2).toFixed(2) + ' ' + (h / 2).toFixed(2) + ')';
      set(rec.g, 'transform', tr);
      var hit = rec.parts.hit;
      if (hit) {
        if (hit.nodeName === 'polyline') { set(hit, 'points', (p.pts || []).map(function (q) { return (q[0] * w).toFixed(1) + ',' + (q[1] * h).toFixed(1); }).join(' ')); set(hit, 'stroke-width', Math.max(16, (isNum(p.sw) ? p.sw : 2) + 12)); }
        else { set(hit, 'width', w); set(hit, 'height', h); }
      }
    }
    function updateRec(rec, ctx, forceStatic) {
      var o = rec.o; rec.lastCtx = ctx;
      var base = B.applyParamLinks(o, ctx), ev = forceStatic ? { ov: {}, invalid: false, stale: false } : B.evalObject(base, ctx), p = {};
      Object.keys(DEF).forEach(function (k) { p[k] = DEF[k]; }); Object.keys(base).forEach(function (k) { if (base[k] !== undefined) p[k] = base[k]; }); Object.keys(ev.ov).forEach(function (k) { p[k] = ev.ov[k]; });
      rec.p = p; rec.st = ev;
      var wv = null; if (M.TYPES[o.type].widget && !forceStatic) wv = B.widgetValue(base, ctx); rec.wv = wv;
      if (p.visible === false) { rec.g.setAttribute('display', 'none'); } else { if (rec.g.getAttribute('display') === 'none') rec.g.removeAttribute('display'); }
      // widgets: si el TAG no es válido el estado de calidad del objeto lo refleja
      var st = { invalid: ev.invalid || (wv && !wv.valid && !wv.none && mode !== 'edit'), stale: ev.stale || (wv && wv.valid && (wv.q === 'STALE' || wv.q === 'UNCERTAIN')) };
      rec.spin = isNum(p.spin) ? p.spin : 0; rec.flow = isNum(p.flow) ? p.flow : 0; rec.blinkHz = isNum(p.blink) ? p.blink : 0; rec.baseOpacity = isNum(p.opacity) ? p.opacity : 1;
      rec.q = st; paint(rec, p, wv, st); geom(rec, p);
      var op = rec.baseOpacity * (st.stale && !st.invalid && mode !== 'edit' ? 0.6 : 1); rec.baseOp2 = op;
      if (!rec.blinkHz) set(rec.g, 'opacity', op);
      if (rec.kids.length) {
        var cctx = o.type === 'comp' && rec.def ? ctx.child(rec.def.params, p.params || o.params || {}) : ctx;
        rec.kids.forEach(function (k) { updateRec(k, cctx, forceStatic); });
      }
    }
    function eachRec(list, fn) { list.forEach(function (r) { fn(r); eachRec(r.kids, fn); }); }
    var tops = [], layersVis = {};
    function build(surface, theme2) {
      if (theme2) { theme = theme2; P = PAL[theme] || PAL.dark; }
      while (svg.firstChild) svg.removeChild(svg.firstChild);
      recs = []; byId = {}; tops = []; ensureDefs();
      root_ = el('g', { 'class': 'hmi-surface' }, svg);
      (surface.layers || []).forEach(function (l) { layersVis[l.id] = l; });
      var layerG = {};
      (surface.layers || []).forEach(function (l) { layerG[l.id] = el('g', { 'data-layer': l.id }, root_); if (l.visible === false) layerG[l.id].setAttribute('display', 'none'); });
      surface.objects.forEach(function (o) {
        var rec = mk(o, null, 0); tops.push(rec); (layerG[o.layer] || root_).appendChild(rec.g);
      });
      rec_all = recs;
    }
    var rec_all = [];
    return {
      build: function (surface, theme2, m) { if (m) mode = m; build(surface, theme2); },
      setProject: function (p) { project = p; },
      setMode: function (m) { mode = m; },
      theme: function () { return theme; }, palette: function () { return P; }, color: col,
      update: function (ctx, opts2) { var st = opts2 && opts2.static; tops.forEach(function (r) { updateRec(r, ctx, st); }); },
      // animación continua (giro, flujo, parpadeo) y expresiones dependientes del tiempo
      frame: function (dt, ctx, timeS) {
        eachRec(tops, function (r) {
          if (r.spin) { r.spinA = ((r.spinA || 0) + r.spin * dt) % 360; geom(r, r.p); }
          else if (r.spinA) { r.spinA = 0; geom(r, r.p); }
          if (r.flow && r.parts.shape) { r.flowA = ((r.flowA || 0) - r.flow * dt * 12) % 1000; r.parts.shape.setAttribute('stroke-dashoffset', r.flowA.toFixed(1)); }
          if (r.blinkHz) set(r.g, 'opacity', (Math.floor(timeS * r.blinkHz * 2) % 2 === 0) ? r.baseOp2 : r.baseOp2 * 0.15);
        });
      },
      needsTime: function () { var n = false; eachRec(tops, function (r) { if (r.time) n = true; }); return n; },
      hasAnim: function () { var n = false; eachRec(tops, function (r) { if (r.spin || r.flow || r.blinkHz || r.time) n = true; }); return n; },
      // E9.2-B: resumen de calidad de datos de lo que se ve (solo objetos hoja; el grupo/componente no cuenta por sí mismo)
      quality: function () { var q = { invalid: 0, stale: 0, total: 0, ids: [] }; eachRec(tops, function (r) { if (r.o.type === 'group' || r.o.type === 'comp' || !r.q) return; q.total++; if (r.q.invalid) { q.invalid++; q.ids.push(r.o.id); } else if (r.q.stale) q.stale++; }); return q; },
      recOf: function (id) { return byId[id] || null; }, tops: function () { return tops; },
      recFrom: function (node) { while (node && node !== svg) { if (node.__rec) return node.__rec; node = node.parentNode; } return null; },
      repaint: function (rec) { if (rec && rec.lastCtx) updateRec(rec, rec.lastCtx); },
      PAL: PAL, FONT: FONT
    };
  }
  return { create: create, PAL: PAL, FONT: FONT, NS: NS };
}));
