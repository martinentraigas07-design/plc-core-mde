/* PLC-CORE-MDE — HMI: núcleo del editor (E9.2)
 * Estado, deshacer/rehacer, escenario (zoom/panorama/cuadrícula), selección, herramientas de dibujo, mover/redimensionar/rotar,
 * guías inteligentes, alineación, grupos, capas, componentes. Los paneles (HmiPanels) y el runtime (HmiApp) usan este núcleo.
 * Entrada: Pointer Events (mouse, lápiz y táctil con el mismo código). Sin dependencias; solo DOM API (nunca innerHTML).
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory(require('./hmi_model.js'), require('./hmi_bind.js'), require('./hmi_render.js'));
  else root.HmiEditor = factory(root.HmiModel, root.HmiBind, root.HmiRender);
}(typeof self !== 'undefined' ? self : this, function (M, B, R) {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg';
  function sv(n, a, p) { var e = document.createElementNS(NS, n); if (a) for (var k in a) e.setAttribute(k, a[k]); if (p) p.appendChild(e); return e; }
  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  var UNDO_MAX = 80, UNDO_BYTES = 24e6;

  function create(opts) {
    var host = opts.host, ed = {}, L = {};
    var S = ed.S = { project: opts.project || M.newProject(), screenId: null, comp: null, sel: [], tool: 'select', mode: 'design', undo: [], redo: [], bytes: 0,
                     clip: null, pasteN: 0, k: 1, tx: 0, ty: 0, theme: opts.theme || 'dark', demo: { on: false, vals: {} }, coal: null, dirty: false, snapOn: true, status: '' };
    S.screenId = S.project.start || S.project.screens[0].id;
    function emit(ev, a) { (L[ev] || []).slice().forEach(function (f) { try { f(a); } catch (e) { if (typeof console !== 'undefined') console.error(e); } }); }
    ed.on = function (ev, f) { (L[ev] = L[ev] || []).push(f); return function () { L[ev] = L[ev].filter(function (x) { return x !== f; }); }; };
    ed.emit = emit;

    /* ── superficie actual ─────────────────────────────────────── */
    function surf() {
      var P = S.project;
      if (S.comp) { var c = P.components.filter(function (x) { return x.id === S.comp; })[0]; if (c) return c; S.comp = null; }
      return P.screens.filter(function (s) { return s.id === S.screenId; })[0] || (S.screenId = P.screens[0].id, P.screens[0]);
    }
    ed.surf = surf;
    ed.isComp = function () { return !!S.comp; };
    function objById(id) { var f = M.find(surf().objects, id); return f ? f.obj : null; }
    ed.objById = objById;
    ed.selObjs = function () { return S.sel.map(objById).filter(Boolean); };

    /* ── DOM del escenario ─────────────────────────────────────── */
    var stage = document.createElement('div'); stage.className = 'hmi-stage'; stage.tabIndex = 0; stage.setAttribute('aria-label', 'Lienzo HMI');
    var svg = sv('svg', { 'class': 'hmi-svg', 'xmlns': NS }); stage.appendChild(svg);
    var vp = sv('g', { 'class': 'hmi-vp' }, svg), paper = sv('rect', { 'class': 'hmi-paper' }, vp), gridG = sv('g', { 'class': 'hmi-grid', 'pointer-events': 'none' }, vp);
    var content = sv('g', { 'class': 'hmi-content' }, vp), over = sv('g', { 'class': 'hmi-over' }, vp);
    host.appendChild(stage);
    ed.stage = stage; ed.svg = svg; ed.content = content;
    var renderer = ed.renderer = R.create(content, { theme: S.theme, project: S.project, mode: 'edit' });

    function rectPx() { return svg.getBoundingClientRect(); }
    function toWorld(cx, cy) { var r = rectPx(); return { x: (cx - r.left - S.tx) / S.k, y: (cy - r.top - S.ty) / S.k }; }
    ed.toWorld = toWorld;
    function applyView() { vp.setAttribute('transform', 'translate(' + S.tx.toFixed(2) + ' ' + S.ty.toFixed(2) + ') scale(' + S.k.toFixed(5) + ')'); drawGrid(); drawOverlay(); emit('view'); }
    ed.zoomAt = function (f, cx, cy) { var r = rectPx(), px = cx === undefined ? r.width / 2 : cx - r.left, py = cy === undefined ? r.height / 2 : cy - r.top; var nk = Math.min(8, Math.max(0.1, S.k * f)); var wx = (px - S.tx) / S.k, wy = (py - S.ty) / S.k; S.k = nk; S.tx = px - wx * nk; S.ty = py - wy * nk; applyView(); };
    ed.setZoom = function (k) { ed.zoomAt(k / S.k); };
    /* RC3.1: métricas reales del lienzo renderizado (no la caja del svg, que siempre llena el contenedor) — para pruebas y diagnóstico */
    ed.metrics = function () { var r = rectPx(), s = surf(), de = document.documentElement, vw = de.clientWidth, vh = de.clientHeight, cw = s.w * S.k, ch = s.h * S.k, maxk = Math.min(r.width / s.w, r.height / s.h);
      return { viewport: { w: vw, h: vh }, host: { w: Math.round(r.width), h: Math.round(r.height) }, project: { w: s.w, h: s.h }, scale: S.k, canvas: { w: Math.round(cw), h: Math.round(ch) }, aspectProject: s.w / s.h, aspectCanvas: cw / ch, maxScale: maxk, useOfMax: S.k / maxk, areaOfViewport: (cw * ch) / (vw * vh), areaOfHost: (cw * ch) / (r.width * r.height) }; };
    ed.fit = function () { var r = rectPx(), s = surf(); if (!r.width || !r.height) return; var pad = S.fitPad != null ? S.fitPad : 28, k = Math.min((r.width - pad * 2) / s.w, (r.height - pad * 2) / s.h); S.k = Math.min(4, Math.max(0.1, k)); S.tx = (r.width - s.w * S.k) / 2; S.ty = (r.height - s.h * S.k) / 2; applyView(); };
    ed.view = function () { return { k: S.k, tx: S.tx, ty: S.ty }; };

    function drawGrid() {
      while (gridG.firstChild) gridG.removeChild(gridG.firstChild);
      var s = surf(), g = s.grid; if (!g || !g.show || S.mode !== 'design') return;
      var step = g.size, px = step * S.k; if (px < 5) { step *= Math.ceil(6 / px); px = step * S.k; }
      var col = S.theme === 'light' ? '#0000001a' : '#ffffff10', col2 = S.theme === 'light' ? '#0000003a' : '#ffffff26', d = '', d2 = '', i = 0;
      for (var x = 0; x <= s.w; x += step, i++) (i % 5 === 0 ? (d2 += 'M' + x + ' 0V' + s.h) : (d += 'M' + x + ' 0V' + s.h));
      i = 0; for (var y = 0; y <= s.h; y += step, i++) (i % 5 === 0 ? (d2 += 'M0 ' + y + 'H' + s.w) : (d += 'M0 ' + y + 'H' + s.w));
      sv('path', { d: d, stroke: col, 'stroke-width': 1 / S.k, fill: 'none' }, gridG); sv('path', { d: d2, stroke: col2, 'stroke-width': 1 / S.k, fill: 'none' }, gridG);
    }

    /* ── reconstrucción y refresco ─────────────────────────────── */
    function staticCtx() { return B.makeCtx(demoLookup, performance.now() / 1000); }
    function demoLookup(name) {
      if (!S.demo.on) return undefined;
      var d = S.demo.vals[name]; if (d === undefined) return undefined;
      return { v: d.v, q: 'GOOD', text: String(d.v) };
    }
    ed.demoCtx = staticCtx;
    function themeOf(s) { return s.theme === 'light' || s.theme === 'dark' ? s.theme : S.theme; }
    ed.rebuild = function () {
      var s = surf(), th = themeOf(s); renderer.setProject(S.project);
      renderer.build(s, th, S.mode === 'design' ? 'edit' : 'run');
      paper.setAttribute('width', s.w); paper.setAttribute('height', s.h); paper.setAttribute('fill', s.bg ? renderer.color(s.bg) : renderer.palette().panel2);
      ed.refresh(); applyView();
    };
    ed.refresh = function () {
      var live = S.mode !== 'design' && !!ed.ctxProvider;
      renderer.update(live ? ed.ctxProvider() : staticCtx(), { static: !live && !S.demo.on }); drawOverlay();
    };
    ed.ctxProvider = null;
    ed.setTheme = function (t) { S.theme = t; ed.rebuild(); };

    /* ── transacciones y deshacer ───────────────────────────────── */
    function snap() { return JSON.stringify(S.project); }
    function pushUndo(pre) { S.undo.push(pre); S.bytes += pre.length; S.redo = []; while (S.undo.length > UNDO_MAX || S.bytes > UNDO_BYTES) { S.bytes -= S.undo.shift().length; } S.dirty = true; }
    ed.flush = function () { if (S.coal) { var c = S.coal; S.coal = null; if (snap() !== c.pre) { pushUndo(c.pre); emit('change'); } } };
    ed.begin = function () { ed.flush(); S.gpre = snap(); };
    ed.end = function () { if (S.gpre === undefined) return false; var pre = S.gpre; S.gpre = undefined; if (snap() !== pre) { pushUndo(pre); emit('change'); return true; } return false; };
    ed.tx = function (label, fn, keepSel) { ed.begin(); var r; try { r = fn(surf()); } finally { ed.end(); } ed.rebuild(); emit('select'); return r; };
    // cambios de propiedades con coalescencia (escribir en un campo = un solo paso de deshacer)
    ed.setProps = function (ids, patch, key) {
      var now = Date.now(), objs = ids.map(objById).filter(Boolean); if (!objs.length) return;
      if (!S.coal || S.coal.key !== key || now - S.coal.t > 1200) { ed.flush(); S.coal = { key: key || ('p' + now), t: now, pre: snap() }; } else S.coal.t = now;
      objs.forEach(function (o) { Object.keys(patch).forEach(function (k) { if (patch[k] === undefined) delete o[k]; else o[k] = patch[k]; }); });
      S.dirty = true; ed.refresh(); emit('props');
    };
    ed.undo = function () { ed.flush(); if (!S.undo.length) return false; S.redo.push(snap()); var pre = S.undo.pop(); S.bytes -= pre.length; restore(pre); return true; };
    ed.redo = function () { ed.flush(); if (!S.redo.length) return false; S.undo.push(snap()); S.bytes += S.undo[S.undo.length - 1].length; restore(S.redo.pop()); return true; };
    function restore(str) {
      var keepTags = S.project.tags, p = JSON.parse(str); S.project = p; if (keepTags) p.tags = keepTags;
      if (!p.screens.some(function (s) { return s.id === S.screenId; })) S.screenId = p.screens[0].id;
      if (S.comp && !p.components.some(function (c) { return c.id === S.comp; })) S.comp = null;
      var ids = {}; M.walk(surf().objects, function (o) { ids[o.id] = 1; }); S.sel = S.sel.filter(function (i) { return ids[i]; });
      if (S.gedit) { var top = {}; surf().objects.forEach(function (o) { top[o.id] = 1; }); if (!S.gedit.kids.some(function (i) { return top[i]; })) { S.gedit = null; emit('gedit'); } }
      S.dirty = true; ed.rebuild(); emit('change'); emit('select'); emit('project');
    }
    ed.canUndo = function () { return S.undo.length > 0 || !!S.coal; }; ed.canRedo = function () { return S.redo.length > 0; };
    ed.setProject = function (p, markClean) { S.gedit = null; S.project = p; S.undo = []; S.redo = []; S.bytes = 0; S.coal = null; S.comp = null; S.sel = []; S.screenId = p.start || p.screens[0].id; S.dirty = !markClean; ed.rebuild(); ed.fit(); emit('project'); emit('select'); emit('change'); };

    /* ── selección ──────────────────────────────────────────────── */
    ed.select = function (ids, add) {
      ids = (ids || []).filter(function (i) { var o = objById(i); return o && layerOk(o, true); });
      S.sel = add ? S.sel.filter(function (i) { return ids.indexOf(i) < 0; }).concat(ids) : ids.slice();
      drawOverlay(); emit('select');
    };
    function layer(o) { var s = surf(), l = null; s.layers.forEach(function (x) { if (x.id === o.layer) l = x; }); return l; }
    function layerOk(o, forSelect) { var l = layer(o); if (!l) return true; if (l.visible === false) return false; if (forSelect && l.locked) return false; return !(forSelect && o.locked); }
    ed.setTool = function (t) { S.tool = t; poly = null; pipeHit = null; stage.setAttribute('data-tool', t); stage.style.cursor = ''; drawOverlay(); emit('tool'); };
    ed.setMode = function (m) { if (m !== 'design' && S.gedit) ed.exitGroup(); S.mode = m; stage.setAttribute('data-mode', m); poly = null; if (m !== 'design') S.sel = []; ed.rebuild(); emit('mode'); emit('select'); };

    /* ── geometría de la selección ─────────────────────────────── */
    function selBox() {
      var os = ed.selObjs(); if (!os.length) return null;
      if (os.length === 1) { var o = os[0]; return { x: o.x, y: o.y, w: o.w, h: o.h, rot: o.rot || 0, single: o }; }
      var u = M.union(os.map(M.bbox)); return { x: u.x, y: u.y, w: u.w, h: u.h, rot: 0, single: null };
    }
    var coarse = false;
    function hs() { return (coarse ? 15 : 9) / S.k; }
    function drawOverlay() {
      while (over.firstChild) over.removeChild(over.firstChild);
      if (S.mode !== 'design') return;
      var s = surf(), acc = '#3b9bff', k = S.k;
      // borde de la superficie
      sv('rect', { x: 0, y: 0, width: s.w, height: s.h, fill: 'none', stroke: S.theme === 'light' ? '#5d6b80' : '#8b9ab0', 'stroke-width': 1 / k, 'stroke-dasharray': (4 / k) + ' ' + (3 / k), 'pointer-events': 'none' }, over);
      S.sel.forEach(function (id) { var o = objById(id); if (!o) return; var g = sv('g', { transform: 'translate(' + o.x + ' ' + o.y + ') rotate(' + (o.rot || 0) + ' ' + o.w / 2 + ' ' + o.h / 2 + ')', 'pointer-events': 'none' }, over); sv('rect', { width: o.w, height: o.h, fill: 'none', stroke: acc, 'stroke-width': 1.5 / k }, g); });
      var b = selBox();
      if (b && S.tool === 'select' && !drag) {
        var g2 = sv('g', { transform: 'translate(' + b.x + ' ' + b.y + ') rotate(' + b.rot + ' ' + b.w / 2 + ' ' + b.h / 2 + ')' }, over), h = hs(), locked = ed.selObjs().every(function (o) { return o.locked; });
        if (!locked) {
          if (b.single || ed.selObjs().length > 1) sv('rect', { width: b.w, height: b.h, fill: 'none', stroke: acc, 'stroke-width': 1 / k, 'stroke-dasharray': (5 / k) + ' ' + (3 / k), 'pointer-events': 'none' }, g2);
          var HP = [[0, 0], [.5, 0], [1, 0], [1, .5], [1, 1], [.5, 1], [0, 1], [0, .5]];
          HP.forEach(function (p) { var hh = sv('rect', { x: p[0] * b.w - h / 2, y: p[1] * b.h - h / 2, width: h, height: h, rx: h * 0.18, fill: '#fff', stroke: acc, 'stroke-width': 1.5 / k, 'data-h': p.join(','), 'class': 'hmi-handle', style: 'cursor:' + cursorFor(p, b.rot) }, g2); });
          sv('line', { x1: b.w / 2, y1: 0, x2: b.w / 2, y2: -26 / k, stroke: acc, 'stroke-width': 1 / k, 'pointer-events': 'none' }, g2);
          sv('circle', { cx: b.w / 2, cy: -26 / k, r: h * 0.62, fill: '#fff', stroke: acc, 'stroke-width': 1.5 / k, 'data-h': 'rot', 'class': 'hmi-handle', style: 'cursor:grab' }, g2);
        }
      }
      guides.forEach(function (g) { if (g.v) sv('line', { x1: g.p, y1: -4000, x2: g.p, y2: 8000, stroke: '#ff3dd0', 'stroke-width': 1 / k, 'pointer-events': 'none' }, over); else sv('line', { y1: g.p, x1: -4000, y2: g.p, x2: 12000, stroke: '#ff3dd0', 'stroke-width': 1 / k, 'pointer-events': 'none' }, over); });
      if (drag && drag.t === 'marquee') sv('rect', { x: Math.min(drag.x0, drag.x1), y: Math.min(drag.y0, drag.y1), width: Math.abs(drag.x1 - drag.x0), height: Math.abs(drag.y1 - drag.y0), fill: acc + '22', stroke: acc, 'stroke-width': 1 / k, 'stroke-dasharray': (4 / k) + ' ' + (3 / k), 'pointer-events': 'none' }, over);
      if (drag && drag.t === 'draw' && drag.prev) sv(drag.prev.tag, drag.prev.attrs, over);
      if (poly) {
        var pts = poly.pts.concat(poly.cur ? [poly.cur] : []).map(function (q) { return q[0] + ',' + q[1]; }).join(' ');
        sv('polyline', { points: pts, fill: 'none', stroke: acc, 'stroke-width': 2 / k, 'pointer-events': 'none' }, over);
        poly.pts.forEach(function (q) { sv('circle', { cx: q[0], cy: q[1], r: 4 / k, fill: '#fff', stroke: acc, 'stroke-width': 1 / k, 'pointer-events': 'none' }, over); });
      }
      if (!drag) ed.labelIssues().forEach(function (it) { var o = objById(it.id); if (!o) return; var gq = sv('g', { transform: 'translate(' + o.x + ' ' + o.y + ') rotate(' + (o.rot || 0) + ' ' + o.w / 2 + ' ' + o.h / 2 + ')', 'pointer-events': 'none', 'class': 'hmi-lint' }, over); sv('rect', { width: o.w, height: o.h, fill: 'none', stroke: '#f5a524', 'stroke-width': 1.5 / k, 'stroke-dasharray': (3 / k) + ' ' + (2 / k) }, gq); var tq = sv('text', { x: o.w, y: 0, 'text-anchor': 'end', 'font-size': 12 / k, fill: '#f5a524', 'font-weight': 'bold' }, gq); tq.textContent = '!'; });
      if (pipeHit && (poly || (drag && drag.t === 'draw'))) { sv('circle', { cx: pipeHit.x, cy: pipeHit.y, r: 8 / k, fill: 'none', stroke: '#2fbf71', 'stroke-width': 2 / k, 'pointer-events': 'none' }, over); sv('circle', { cx: pipeHit.x, cy: pipeHit.y, r: 2.5 / k, fill: '#2fbf71', 'pointer-events': 'none' }, over); }
      if (S.sel.length) { var bb = selBox(); if (bb) { var t = sv('text', { x: bb.x + bb.w / 2, y: bb.y + bb.h + 18 / k, 'text-anchor': 'middle', 'font-size': 11 / k, fill: acc, 'font-family': 'ui-monospace,Consolas,monospace', 'pointer-events': 'none' }, over); t.textContent = Math.round(bb.w) + ' × ' + Math.round(bb.h) + (bb.rot ? '  ' + Math.round(bb.rot) + '°' : ''); } }
    }
    function cursorFor(p, rot) { var a = (Math.atan2(p[1] - .5, p[0] - .5) * 180 / Math.PI + rot + 360) % 180; var cs = ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize']; return cs[Math.round(a / 45) % 4]; }
    ed.drawOverlay = drawOverlay;

    /* ── E9.2-B: legibilidad de etiquetas. Avisa de texto demasiado chico (< 10 px) o con poco contraste contra el fondo (< 3:1). No modifica nada. ── */
    function hexRgb(c) { var m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c || ''); if (!m) return null; var h = m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1]; return [0, 2, 4].map(function (i) { return parseInt(h.substr(i, 2), 16) / 255; }); }
    function lum(rgb) { var c = rgb.map(function (v) { return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; }
    ed.contrast = function (a, b) { var x = hexRgb(a), y = hexRgb(b); if (!x || !y) return null; var l1 = lum(x), l2 = lum(y); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); };
    ed.labelIssues = function () {
      var out = [], s = surf(), pal = renderer.palette(), bg = renderer.color(s.bg || '@panel2');
      M.walk(s.objects, function (o) {
        var T = M.TYPES[o.type]; if (!T || o.visible === false) return;
        var hasTxt = o.type === 'text' ? String(o.text === undefined ? 'Texto' : o.text).trim() !== '' : (o.fs !== undefined && T.props.indexOf('fs') >= 0);
        if (!hasTxt) return;
        var fs = o.fs === undefined ? 20 : o.fs; if (fs < 10) out.push({ id: o.id, kind: 'small', msg: 'Texto de ' + fs + ' px: difícil de leer (mínimo recomendado 10 px; 14 px en pantallas táctiles).' });
        var fg = o.type === 'text' ? renderer.color(o.fill || '@text') : renderer.color(o.fc || '@text'), back = o.type === 'text' ? bg : (o.fill && o.fill !== 'none' && o.fill !== 'transparent' ? renderer.color(o.fill) : bg);
        var cr = ed.contrast(fg, back); if (cr !== null && cr < 3) out.push({ id: o.id, kind: 'contrast', msg: 'Contraste ' + cr.toFixed(1) + ':1 contra el fondo (mínimo recomendado 3:1).' });
      });
      return out;
    };

    /* ── interacción ─────────────────────────────────────────────── */
    var drag = null, guides = [], poly = null, pointers = {}, space = false, lastPos = { x: 0, y: 0 };
    /* ── E9.2-B: imán de tuberías. Puertos = puntos medios de los 4 lados (girados con el objeto) y esquinas de objetos que no son tuberías,
       más los extremos de otras líneas/tuberías. Es un imán GEOMÉTRICO al dibujar (no crea un vínculo persistente: si luego se mueve
       un equipo, la tubería no lo sigue). ── */
    ed.pipePorts = function () {
      var out = [];
      surf().objects.forEach(function (o) {
        if (!layerOk(o, false)) return;
        var cx = o.x + o.w / 2, cy = o.y + o.h / 2, rot = o.rot || 0;
        if (o.type === 'line' || o.type === 'polyline') {
          var pts = o.pts || [[0, .5], [1, .5]], a = pts[0], z = pts[pts.length - 1];
          [a, z].forEach(function (q) { var p = M.rotPt(o.x + q[0] * o.w, o.y + q[1] * o.h, cx, cy, rot); out.push({ x: p[0], y: p[1], id: o.id, kind: 'end' }); });
          return;
        }
        [[.5, 0], [1, .5], [.5, 1], [0, .5], [0, 0], [1, 0], [1, 1], [0, 1]].forEach(function (q, i) { var p = M.rotPt(o.x + q[0] * o.w, o.y + q[1] * o.h, cx, cy, rot); out.push({ x: p[0], y: p[1], id: o.id, kind: i < 4 ? 'side' : 'corner' }); });
      });
      return out;
    };
    ed.pipeSnap = function (x, y, radiusPx) {
      var r = (radiusPx || 14) / S.k, best = null;
      ed.pipePorts().forEach(function (q) { var d = Math.hypot(q.x - x, q.y - y); if (d <= r && (!best || d < best.d - 1e-9 || (d < best.d + 1e-9 && q.kind === 'side' && best.kind === 'corner'))) best = { x: q.x, y: q.y, id: q.id, kind: q.kind, d: d }; });
      return best;
    };
    var pipeHit = null;                                                                           // puerto resaltado durante el dibujo
    function pipePoint(w, e, tool) {
      pipeHit = null; if (tool !== 'polyline' && tool !== 'line') return snapPt(w.x, w.y, e.altKey);
      var h = e.altKey ? null : ed.pipeSnap(w.x, w.y); if (h) { pipeHit = h; return [h.x, h.y]; }
      var sp = snapPt(w.x, w.y, e.altKey), prev = tool === 'polyline' && poly && poly.pts.length ? poly.pts[poly.pts.length - 1] : (tool === 'line' && drag && drag.t === 'draw' ? [drag.x0, drag.y0] : null);
      if (prev && e.shiftKey) { if (Math.abs(sp[0] - prev[0]) >= Math.abs(sp[1] - prev[1])) sp = [sp[0], prev[1]]; else sp = [prev[0], sp[1]]; }   // Mayús: tramo ortogonal
      return sp;
    }
    ed.pipeHit = function () { return pipeHit; };
    function snapPt(x, y, alt) { var g = surf().grid; if (alt || !g || !g.snap || !S.snapOn) return [x, y]; return [Math.round(x / g.size) * g.size, Math.round(y / g.size) * g.size]; }
    function topRec(node) { while (node && node !== svg) { if (node.__rec && node.parentNode && node.parentNode.getAttribute && node.parentNode.getAttribute('data-layer') !== null) return node.__rec; node = node.parentNode; } return null; }
    function handleOf(node) { while (node && node !== svg) { if (node.getAttribute && node.getAttribute('data-h')) return node.getAttribute('data-h'); node = node.parentNode; } return null; }
    stage.addEventListener('contextmenu', function (e) { e.preventDefault(); if (S.mode !== 'design') return; var rec = topRec(document.elementFromPoint(e.clientX, e.clientY) || e.target); if (rec && S.sel.indexOf(rec.o.id) < 0) ed.select([rec.o.id]); emit('menu', { x: e.clientX, y: e.clientY }); });
    stage.addEventListener('wheel', function (e) { e.preventDefault(); if (e.shiftKey) { S.tx -= e.deltaY; applyView(); } else if (e.ctrlKey && Math.abs(e.deltaY) < 50 && false) { } else ed.zoomAt(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0015)), e.clientX, e.clientY); }, { passive: false });
    stage.addEventListener('pointerdown', onDown); stage.addEventListener('pointermove', onMove); stage.addEventListener('pointerup', onUp); stage.addEventListener('pointercancel', onUp);
    stage.addEventListener('dblclick', function (e) { if (S.mode !== 'design') return; if (poly) { finishPoly(); return; } var rec = topRec(document.elementFromPoint(e.clientX, e.clientY) || e.target); if (rec) { if (rec.o.type === 'group' && !rec.o.locked) ed.enterGroup(rec.o.id); else ed.editText(rec.o); } });
    window.addEventListener('keydown', function (e) { if (e.code === 'Space' && !isTyping(e.target)) { space = true; if (document.activeElement === stage) e.preventDefault(); } });
    window.addEventListener('keyup', function (e) { if (e.code === 'Space') space = false; });
    function isTyping(t) { var n = t && t.nodeName; return n === 'INPUT' || n === 'TEXTAREA' || n === 'SELECT' || (t && t.isContentEditable); }
    ed.isTyping = isTyping;

    function onDown(e) {
      if (S.mode !== 'design') return;
      stage.focus({ preventScroll: true }); coarse = e.pointerType === 'touch' || e.pointerType === 'pen';
      pointers[e.pointerId] = { x: e.clientX, y: e.clientY, t: e.pointerType };
      try { stage.setPointerCapture(e.pointerId); } catch (x) { /* sin captura */ }
      var ids = Object.keys(pointers);
      if (ids.length === 2) { cancelDrag(); var a = pointers[ids[0]], b = pointers[ids[1]]; drag = { t: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y), k0: S.k, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, tx0: S.tx, ty0: S.ty }; return; }
      if (ids.length > 2) return;
      if (e.button === 1 || e.button === 2 && false || space || S.tool === 'hand') { drag = { t: 'pan', sx: e.clientX, sy: e.clientY, tx0: S.tx, ty0: S.ty }; stage.classList.add('panning'); return; }
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      var w = toWorld(e.clientX, e.clientY); lastPos = w;
      if (poly) { addPolyPoint(w, e); return; }
      var tool = S.tool;
      if (tool === 'select') {
        var h = handleOf(e.target);
        if (h && S.sel.length) { beginHandle(h, w, e); return; }
        var rec = topRec(e.target);
        if (rec && layerOk(rec.o, true)) {
          if (e.shiftKey || e.ctrlKey || e.metaKey) { var has = S.sel.indexOf(rec.o.id) >= 0; if (has) { S.sel = S.sel.filter(function (i) { return i !== rec.o.id; }); drawOverlay(); emit('select'); return; } ed.select([rec.o.id], true); }
          else if (S.sel.indexOf(rec.o.id) < 0) ed.select([rec.o.id]);
          startMove(w, e, rec);
        } else {
          if (!(e.shiftKey)) { if (S.sel.length) { ed.select([]); } }
          if (e.pointerType === 'touch') drag = { t: 'pan', sx: e.clientX, sy: e.clientY, tx0: S.tx, ty0: S.ty, tap: true };
          else drag = { t: 'marquee', x0: w.x, y0: w.y, x1: w.x, y1: w.y, add: e.shiftKey, base: S.sel.slice() };
        }
        return;
      }
      if (tool === 'polyline' || tool === 'polygon') { poly = { kind: tool, pts: [], cur: null }; addPolyPoint(w, e); return; }
      var sp = pipePoint(w, e, tool); drag = { t: 'draw', tool: tool, x0: sp[0], y0: sp[1], x1: sp[0], y1: sp[1], moved: false, shift: e.shiftKey };
    }
    function onMove(e) {
      if (S.mode !== 'design') return;
      if (pointers[e.pointerId]) { pointers[e.pointerId].x = e.clientX; pointers[e.pointerId].y = e.clientY; }
      var w = toWorld(e.clientX, e.clientY); lastPos = w;
      if (poly) { var sp0 = pipePoint(w, e, poly.kind); poly.cur = [sp0[0], sp0[1]]; drawOverlay(); emit('cursor', w); return; }
      emit('cursor', w);
      if (!drag) return;
      var d = drag;
      if (d.t === 'pinch') { var ids = Object.keys(pointers); if (ids.length < 2) return; var a = pointers[ids[0]], b = pointers[ids[1]], dist = Math.hypot(a.x - b.x, a.y - b.y), cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2, r = rectPx();
        var nk = Math.min(8, Math.max(0.1, d.k0 * dist / (d.d0 || 1))); var wx = (d.cx - r.left - d.tx0) / d.k0, wy = (d.cy - r.top - d.ty0) / d.k0; S.k = nk; S.tx = cx - r.left - wx * nk; S.ty = cy - r.top - wy * nk; applyView(); return; }
      if (d.t === 'pan') { if (Math.abs(e.clientX - d.sx) + Math.abs(e.clientY - d.sy) > 3) d.tap = false; S.tx = d.tx0 + e.clientX - d.sx; S.ty = d.ty0 + e.clientY - d.sy; applyView(); return; }
      if (d.t === 'marquee') { d.x1 = w.x; d.y1 = w.y; var r2 = { x: Math.min(d.x0, d.x1), y: Math.min(d.y0, d.y1), w: Math.abs(d.x1 - d.x0), h: Math.abs(d.y1 - d.y0) }; var hit = surf().objects.filter(function (o) { if (!layerOk(o, true)) return false; var bb = M.bbox(o); return bb.x < r2.x + r2.w && bb.x + bb.w > r2.x && bb.y < r2.y + r2.h && bb.y + bb.h > r2.y; }).map(function (o) { return o.id; }); S.sel = d.add ? d.base.concat(hit.filter(function (i) { return d.base.indexOf(i) < 0; })) : hit; drawOverlay(); emit('select'); return; }
      if (d.t === 'move') return doMove(w, e);
      if (d.t === 'resize') return doResize(w, e);
      if (d.t === 'rotate') return doRotate(w, e);
      if (d.t === 'draw') { var sp = pipePoint(w, e, d.tool); d.x1 = sp[0]; d.y1 = sp[1]; if (Math.abs(d.x1 - d.x0) * S.k > 4 || Math.abs(d.y1 - d.y0) * S.k > 4) d.moved = true; d.prev = previewFor(d); drawOverlay(); }
    }
    function onUp(e) {
      delete pointers[e.pointerId]; try { stage.releasePointerCapture(e.pointerId); } catch (x) { /* ok */ }
      stage.classList.remove('panning');
      if (!drag) return; var d = drag;
      if (d.t === 'pinch') { if (Object.keys(pointers).length < 2) drag = null; return; }
      drag = null; guides = [];
      if (d.t === 'pan') { if (d.tap && S.sel.length) { ed.select([]); } drawOverlay(); return; }
      if (d.t === 'marquee') { drawOverlay(); return; }
      if (d.t === 'move' || d.t === 'resize' || d.t === 'rotate') { var changed = ed.end(); if (d.t === 'move' && !d.moved && d.rec && !changed) { /* clic simple: ya seleccionado */ } ed.refresh(); emit('props'); drawOverlay(); return; }
      if (d.t === 'draw') finishDraw(d, e);
    }
    function cancelDrag() { if (drag && (drag.t === 'move' || drag.t === 'resize' || drag.t === 'rotate')) ed.end(); drag = null; guides = []; }
    ed.cancelDrag = cancelDrag;

    // ── mover
    function startMove(w, e, rec) {
      var os = ed.selObjs().filter(function (o) { return !o.locked; }); if (!os.length) return;
      ed.begin(); var u = M.union(os.map(M.bbox));
      drag = { t: 'move', x0: w.x, y0: w.y, orig: os.map(function (o) { return [o, o.x, o.y]; }), ux: u.x, uy: u.y, uw: u.w, uh: u.h, moved: false, rec: rec, pid: e.pointerId, lp: 0 };
    }
    function otherBoxes() { var sel = S.sel; return surf().objects.filter(function (o) { return sel.indexOf(o.id) < 0 && layerOk(o, false); }).map(M.bbox); }
    function doMove(w, e) {
      var d = drag, dx = w.x - d.x0, dy = w.y - d.y0;
      if (!d.moved && Math.abs(dx) * S.k + Math.abs(dy) * S.k < 3) return; d.moved = true;
      if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      guides = [];
      var nx = d.ux + dx, ny = d.uy + dy;
      if (!e.altKey) {
        var thr = 7 / S.k, s = surf(), bx = otherBoxes(), vx = [0, s.w / 2, s.w], hy = [0, s.h / 2, s.h];
        bx.forEach(function (b) { vx.push(b.x, b.x + b.w / 2, b.x + b.w); hy.push(b.y, b.y + b.h / 2, b.y + b.h); });
        var bestX = null, bestY = null;
        [0, d.uw / 2, d.uw].forEach(function (off) { vx.forEach(function (c) { var dd = c - (nx + off); if (Math.abs(dd) < thr && (bestX === null || Math.abs(dd) < Math.abs(bestX.d))) bestX = { d: dd, p: c }; }); });
        [0, d.uh / 2, d.uh].forEach(function (off) { hy.forEach(function (c) { var dd = c - (ny + off); if (Math.abs(dd) < thr && (bestY === null || Math.abs(dd) < Math.abs(bestY.d))) bestY = { d: dd, p: c }; }); });
        if (bestX) { nx += bestX.d; guides.push({ v: true, p: bestX.p }); } else { var g = s.grid; if (g && g.snap && S.snapOn) nx = Math.round(nx / g.size) * g.size; }
        if (bestY) { ny += bestY.d; guides.push({ v: false, p: bestY.p }); } else { var g2 = s.grid; if (g2 && g2.snap && S.snapOn) ny = Math.round(ny / g2.size) * g2.size; }
      }
      var ddx = nx - d.ux, ddy = ny - d.uy;
      d.orig.forEach(function (q) { q[0].x = q[1] + ddx; q[0].y = q[2] + ddy; });
      S.dirty = true; ed.refresh(); emit('props');
    }
    // ── redimensionar / rotar
    function beginHandle(h, w, e) {
      var os = ed.selObjs().filter(function (o) { return !o.locked; }); if (!os.length) return; ed.begin();
      var b = selBox();
      if (h === 'rot') { var cx = b.x + b.w / 2, cy = b.y + b.h / 2; drag = { t: 'rotate', cx: cx, cy: cy, a0: Math.atan2(w.y - cy, w.x - cx), orig: os.map(function (o) { return [o, o.x, o.y, o.rot || 0]; }), moved: false }; return; }
      var p = h.split(',').map(Number);
      drag = { t: 'resize', p: p, b: b, orig: os.map(function (o) { return { o: o, x: o.x, y: o.y, w: o.w, h: o.h }; }), moved: false, single: b.single };
    }
    function doResize(w, e) {
      var d = drag, b = d.b, p = d.p, sx = p[0] === 0 ? -1 : p[0] === 1 ? 1 : 0, sy = p[1] === 0 ? -1 : p[1] === 1 ? 1 : 0, MIN = 4; d.moved = true;
      var cx = b.x + b.w / 2, cy = b.y + b.h / 2, a = (b.rot || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
      var pw = w; if (!b.rot) { var sp = snapPt(w.x, w.y, e.altKey); pw = { x: sp[0], y: sp[1] }; }
      var lx = (pw.x - cx) * c + (pw.y - cy) * s, ly = -(pw.x - cx) * s + (pw.y - cy) * c;          // puntero en el marco local
      var l = -b.w / 2, r = b.w / 2, t = -b.h / 2, bt = b.h / 2;
      if (sx === 1) r = Math.max(l + MIN, lx); else if (sx === -1) l = Math.min(r - MIN, lx);
      if (sy === 1) bt = Math.max(t + MIN, ly); else if (sy === -1) t = Math.min(bt - MIN, ly);
      var nw = r - l, nh = bt - t;
      if (e.shiftKey && sx && sy) { var f = Math.max(nw / b.w, nh / b.h); nw = b.w * f; nh = b.h * f; if (sx === 1) r = l + nw; else l = r - nw; if (sy === 1) bt = t + nh; else t = bt - nh; }
      var lcx = (l + r) / 2, lcy = (t + bt) / 2, ncx = cx + lcx * c - lcy * s, ncy = cy + lcx * s + lcy * c;
      if (d.single) { var o = d.single; o.w = nw; o.h = nh; o.x = ncx - nw / 2; o.y = ncy - nh / 2; }
      else {
        // E9.2-B: la selección múltiple se escala respecto de la caja envolvente del mundo. Los CENTROS se escalan con (fx, fy); el tamaño de cada
        // objeto se escala en SU marco local: 0°/180° (fx, fy), 90°/270° (fy, fx) y ángulos oblicuos con el factor medio (sin deformar/cizallar).
        var fx = nw / b.w, fy = nh / b.h, ox = ncx - nw / 2, oy = ncy - nh / 2;
        d.orig.forEach(function (q) {
          var rr = (((q.o.rot || 0) % 180) + 180) % 180, ccx = ox + (q.x + q.w / 2 - b.x) * fx, ccy = oy + (q.y + q.h / 2 - b.y) * fy, sw_, sh_;
          if (rr < 0.01 || rr > 179.99) { sw_ = fx; sh_ = fy; } else if (Math.abs(rr - 90) < 0.01) { sw_ = fy; sh_ = fx; } else { sw_ = sh_ = Math.sqrt(fx * fy); }
          var w2 = Math.max(1, q.w * sw_), h2 = Math.max(q.h === 0 ? 0 : 1, q.h * sh_);
          q.o.w = w2; q.o.h = h2; q.o.x = ccx - w2 / 2; q.o.y = ccy - h2 / 2;
        });
      }
      S.dirty = true; ed.refresh(); emit('props');
    }
    function doRotate(w, e) {
      var d = drag, a = Math.atan2(w.y - d.cy, w.x - d.cx), da = (a - d.a0) * 180 / Math.PI; d.moved = true;
      d.orig.forEach(function (q) {
        var o = q[0], nr = q[3] + da; if (e.shiftKey || (!e.altKey && false)) nr = Math.round(nr / 15) * 15; else if (!e.altKey) nr = Math.round(nr * 2) / 2;
        var ddeg = nr - q[3];
        if (d.orig.length > 1) { var cc = M.rotPt(q[1] + o.w / 2, q[2] + o.h / 2, d.cx, d.cy, ddeg); o.x = cc[0] - o.w / 2; o.y = cc[1] - o.h / 2; }
        o.rot = ((nr % 360) + 360) % 360; if (o.rot > 180) o.rot -= 360;
      });
      S.dirty = true; ed.refresh(); emit('props');
    }

    // ── dibujo
    function previewFor(d) {
      var x = Math.min(d.x0, d.x1), y = Math.min(d.y0, d.y1), w = Math.abs(d.x1 - d.x0), h = Math.abs(d.y1 - d.y0), k = S.k, st = { fill: '#3b9bff22', stroke: '#3b9bff', 'stroke-width': 1.5 / k, 'pointer-events': 'none' };
      if (d.tool === 'ellipse') return { tag: 'ellipse', attrs: Object.assign({ cx: x + w / 2, cy: y + h / 2, rx: w / 2, ry: h / 2 }, st) };
      if (d.tool === 'line') return { tag: 'line', attrs: { x1: d.x0, y1: d.y0, x2: d.x1, y2: d.y1, stroke: '#3b9bff', 'stroke-width': 2 / k, 'pointer-events': 'none' } };
      return { tag: 'rect', attrs: Object.assign({ x: x, y: y, width: w, height: h }, st) };
    }
    function finishDraw(d, e) {
      pipeHit = null;
      var tool = d.tool, type = tool.indexOf('place:') === 0 ? tool.slice(6) : tool;
      var x = Math.min(d.x0, d.x1), y = Math.min(d.y0, d.y1), w = Math.abs(d.x1 - d.x0), h = Math.abs(d.y1 - d.y0);
      var T = M.TYPES[type]; if (!T && type !== 'text') { ed.setTool('select'); return; }
      var tiny = !d.moved, extra = null;
      ed.begin();
      var res;
      if (type === 'comp') { res = ed.addComponentInstance(d.compId, tiny ? { x: d.x0, y: d.y0 } : { x: x, y: y, w: w, h: h }, true); }
      else {
        var o = M.newObject(S.project, type, { layer: currentLayer() });
        if (type === 'line') { var fx = d.x1 < d.x0, fy = d.y1 < d.y0; o.pts = [[fx ? 1 : 0, fy ? 1 : 0], [fx ? 0 : 1, fy ? 0 : 1]]; if (tiny) { o.x = d.x0; o.y = d.y0; } else { o.x = x; o.y = y; o.w = Math.max(w, 1); o.h = Math.max(h, 1); } }
        else if (tiny) { o.x = d.x0; o.y = d.y0; }
        else { o.x = x; o.y = y; o.w = Math.max(w, 6); o.h = Math.max(h, 6); }
        applyDefaults(o);
        surf().objects.push(o); res = o;
      }
      ed.end(); ed.rebuild(); if (res) { S.sel = [res.id]; emit('select'); emit('props'); }
      if (!d.shift) ed.setTool('select'); else drawOverlay();
      if (res && type === 'text') ed.editText(res);
    }
    function currentLayer() { var s = surf(), l = s.layers.filter(function (x) { return x.visible !== false && !x.locked; })[0]; return l ? l.id : s.layers[0].id; }
    ed.currentLayer = currentLayer;
    function applyDefaults(o) {
      var T = o.type;
      if (T === 'rect' || T === 'ellipse' || T === 'polygon') { o.fill = '@panel2'; o.stroke = '@muted'; o.sw = 2; if (T === 'rect') o.rx = 6; }
      if (T === 'line' || T === 'polyline') { o.stroke = '@muted'; o.sw = 4; }
      if (T === 'text') { o.fill = '@text'; o.fs = 22; }
      if (T === 'display') { o.fill = '@panel'; o.stroke = '@border'; o.fc = '@text'; o.label = 'Valor'; o.unit = ''; o.dec = 1; }
      if (T === 'bar') { o.fill = '@panel'; o.stroke = '@border'; o.lvlColor = '@info'; o.fc = '@text'; }
      if (T === 'gauge') { o.fill = '@panel'; o.stroke = '@border'; o.lvlColor = '@accent'; o.fc = '@text'; o.label = 'Medidor'; }
      if (T === 'lamp') { o.onColor = '@ok'; o.offColor = '@panel2'; o.stroke = '@border'; o.fc = '@muted'; }
      if (T === 'alarmbar') { o.fill = '@panel'; o.stroke = '@border'; o.fc = '@text'; o.fs = 16; }
      if (T === 'alarmlist') { o.fill = '@panel'; o.stroke = '@border'; o.fc = '@text'; o.fs = 13; o.rows = 8; o.show = 'active'; }
      if (T === 'diaglist') { o.fill = '@panel'; o.stroke = '@border'; o.fc = '@text'; o.fs = 13; o.rows = 6; }
      if (T === 'trend') { o.fill = '@panel'; o.stroke = '@border'; o.fc = '@text'; o.win = 300; o.ymode = 'norm'; o.tlist = ''; }
      if (T === 'button') { o.fill = '@info'; o.stroke = '@border'; o.fc = '#ffffff'; o.label = 'Botón'; }
      if (T === 'switch') { o.onColor = '@ok'; o.offColor = '@muted'; o.fc = '@muted'; }
      if (T === 'slider') { o.fill = '@panel2'; o.stroke = '@border'; o.lvlColor = '@info'; o.fc = '@text'; o.min = 0; o.max = 100; o.orient = 'h'; o.label = 'Consigna'; if (o.h < 60) o.h = 60; }
      if (T === 'input') { o.fill = '@panel'; o.fc = '@text'; o.label = 'Consigna'; }
    }
    ed.applyDefaults = applyDefaults;
    function addPolyPoint(w, e) {
      var sp = pipePoint(w, e, poly.kind);
      if (poly.pts.length >= 3 && Math.hypot(sp[0] - poly.pts[0][0], sp[1] - poly.pts[0][1]) * S.k < 10 && poly.kind === 'polygon') { finishPoly(); return; }
      poly.pts.push([sp[0], sp[1]]); drawOverlay();
    }
    function finishPoly() {
      var p = poly; poly = null; pipeHit = null; if (!p || p.pts.length < 2) { drawOverlay(); ed.setTool('select'); return; }
      var xs = p.pts.map(function (q) { return q[0]; }), ys = p.pts.map(function (q) { return q[1]; }), x0 = Math.min.apply(null, xs), y0 = Math.min.apply(null, ys), x1 = Math.max.apply(null, xs), y1 = Math.max.apply(null, ys), w = Math.max(x1 - x0, 1), h = Math.max(y1 - y0, 1);
      var o = M.newObject(S.project, p.kind, { layer: currentLayer(), x: x0, y: y0, w: w, h: h, pts: p.pts.map(function (q) { return [(q[0] - x0) / w, (q[1] - y0) / h]; }) }); applyDefaults(o);
      ed.begin(); surf().objects.push(o); ed.end(); ed.rebuild(); S.sel = [o.id]; emit('select'); ed.setTool('select');
    }
    ed.finishPoly = function () { if (poly) finishPoly(); };

    /* ── operaciones ─────────────────────────────────────────────── */
    /* RC3.1 (usabilidad hallada en la prueba E2E): los objetos agregados por clic en la paleta o con el asistente se apilaban casi en el mismo punto (14 px de cascada)
       y el usuario no podía distinguirlos. Ahora se busca el primer hueco libre (lectura de izquierda a derecha y de arriba abajo, con margen); sin hueco, cascada. */
    function freeSpot(s, w, h) {
      var sf = surf(), gap = 16, step = 20, rects = [];
      (s.objects || []).forEach(function (q) { if (q && isFinite(q.x) && isFinite(q.y)) rects.push([q.x, q.y, q.x + (q.w || 0), q.y + (q.h || 0)]); });
      for (var y = 40; y + h <= sf.h - 20; y += step) for (var x = 40; x + w <= sf.w - 20; x += step) {
        var hit = false; for (var i = 0; i < rects.length; i++) { var r = rects[i]; if (x < r[2] + gap && x + w > r[0] - gap && y < r[3] + gap && y + h > r[1] - gap) { hit = true; x = Math.max(x, Math.ceil((r[2] + gap) / step) * step - step); break; } }
        if (!hit) return [x, y];
      }
      var n = (s.objects || []).length % 8; return [Math.round((sf.w - w) / 2 + n * 14), Math.round((sf.h - h) / 2 + n * 14)];
    }
    ed.addObject = function (type, props, at) {
      return ed.tx('Agregar', function (s) {
        var o = M.newObject(S.project, type, Object.assign({ layer: currentLayer() }, props || {}));
        applyDefaults(o); if (props) Object.keys(props).forEach(function (k) { o[k] = props[k]; });
        if (at) { o.x = at.x - o.w / 2; o.y = at.y - o.h / 2; }
        else { var fs = freeSpot(s, o.w || 0, o.h || 0); o.x = fs[0]; o.y = fs[1]; }
        s.objects.push(o); S.sel = [o.id]; return o;
      });
    };
    ed.addComponentInstance = function (compId, at, noTx) {
      var f = function (s) { var o = M.instantiate(S.project, compId, { layer: currentLayer() }); if (!o) return null; if (!at) { var fs2 = freeSpot(s, o.w || 0, o.h || 0); o.x = fs2[0]; o.y = fs2[1]; } if (at) { o.x = at.x - (at.w ? 0 : o.w / 2); o.y = at.y - (at.h ? 0 : o.h / 2); if (at.w) { o.w = at.w; o.h = at.h; } } s.objects.push(o); if (!noTx) S.sel = [o.id]; return o; };
      return noTx ? f(surf()) : ed.tx('Insertar componente', f);
    };
    ed.deleteSel = function () { if (!S.sel.length) return; var ids = S.sel.slice(); ed.tx('Eliminar', function (s) { M.removeIds(s, ids); S.sel = []; }); };
    ed.duplicate = function () { if (!S.sel.length) return; var ids = S.sel.slice(); ed.tx('Duplicar', function (s) { var out = []; ids.forEach(function (id) { var o = objById(id); if (o) { var c = M.cloneDeep(S.project, o); c.x += 20; c.y += 20; c.name = ''; s.objects.push(c); out.push(c.id); } }); S.sel = out; }); };
    ed.copy = function () { var os = ed.selObjs(); if (!os.length) return false; S.clip = { items: os.map(function (o) { return M.clone(o); }), comps: usedComps(os) }; S.pasteN = 0; return true; };
    function usedComps(os) { var ids = {}; M.walk(os, function (o) { if (o.type === 'comp') ids[o.comp] = 1; }); return S.project.components.filter(function (c) { return ids[c.id]; }).map(M.clone); }
    ed.cut = function () { if (ed.copy()) ed.deleteSel(); };
    ed.paste = function () {
      if (!S.clip) return; S.pasteN++;
      ed.tx('Pegar', function (s) {
        S.clip.comps.forEach(function (c) { if (!S.project.components.some(function (x) { return x.id === c.id; })) S.project.components.push(M.clone(c)); });
        var out = []; S.clip.items.forEach(function (o) { var c = M.cloneDeep(S.project, o); c.x += 20 * S.pasteN; c.y += 20 * S.pasteN; c.layer = s.layers.some(function (l) { return l.id === c.layer; }) ? c.layer : s.layers[0].id; s.objects.push(c); out.push(c.id); }); S.sel = out;
      });
    };
    ed.selectAll = function () { ed.select(surf().objects.filter(function (o) { return layerOk(o, true); }).map(function (o) { return o.id; })); };
    ed.group = function () { if (S.sel.length < 2) return; var ids = S.sel.slice(); ed.tx('Agrupar', function (s) { var g = M.group(S.project, s, ids); S.sel = g ? [g.id] : ids; }); };
    /* ── E9.2-B: edición dentro de un grupo. «Entrar» deshace el grupo en el lugar (los hijos quedan en coordenadas de pantalla, con su giro y escala)
       y «Terminar» lo vuelve a armar con el MISMO id y todas sus propiedades no geométricas (nombre, enlaces, capa, bloqueo…). Se pueden agregar,
       borrar, mover y escalar partes. El giro propio del grupo se aplica a sus partes al entrar (el dibujo no cambia). ── */
    ed.inGroup = function () { return S.gedit ? { id: S.gedit.id, name: S.gedit.meta.name || '' } : null; };
    ed.enterGroup = function (id) {
      var g = objById(id === undefined ? S.sel[0] : id); if (!g || g.type !== 'group' || g.locked || S.mode !== 'design' || S.comp) return false;
      if (S.gedit) ed.exitGroup();
      g = objById(g.id); if (!g) return false;
      var meta = JSON.parse(JSON.stringify(g)); delete meta.children; var gid = g.id, kids = [];
      ed.tx('Editar grupo', function (s) { kids = M.ungroup(S.project, s, gid).map(function (o) { return o.id; }); S.sel = kids.slice(); });
      S.gedit = { id: gid, meta: meta, kids: kids, pre: surf().objects.map(function (o) { return o.id; }).filter(function (i) { return kids.indexOf(i) < 0; }) };
      emit('gedit'); return true;
    };
    ed.exitGroup = function () {
      var G = S.gedit; if (!G) return false; S.gedit = null; ed.flush();
      var items = surf().objects.filter(function (o) { return G.kids.indexOf(o.id) >= 0 || G.pre.indexOf(o.id) < 0; }).map(function (o) { return o.id; });
      if (items.length) ed.tx('Terminar edición de grupo', function (s) {
        var g = M.group(S.project, s, items, 1); if (!g) return;
        Object.keys(G.meta).forEach(function (k) { if (['id', 'x', 'y', 'w', 'h', 'bw', 'bh', 'rot', 'children'].indexOf(k) < 0) g[k] = G.meta[k]; });
        if (G.meta.id !== undefined && !M.find(s.objects, G.meta.id)) g.id = G.meta.id;
        S.sel = [g.id];
      });
      emit('gedit'); return true;
    };
    ed.ungroup = function () { var ids = S.sel.filter(function (i) { var o = objById(i); return o && o.type === 'group'; }); if (!ids.length) return; ed.tx('Desagrupar', function (s) { var out = []; ids.forEach(function (id) { M.ungroup(S.project, s, id).forEach(function (o) { out.push(o.id); }); }); S.sel = out; }); };
    ed.align = function (mode) { var ids = S.sel.slice(); if (ids.length < 2) return; ed.tx('Alinear', function (s) { M.align(s, ids, mode); }); };
    ed.distribute = function (axis) { var ids = S.sel.slice(); if (ids.length < 3) return; ed.tx('Distribuir', function (s) { M.distribute(s, ids, axis); }); };
    ed.sameSize = function (dim) { var ids = S.sel.slice(); if (ids.length < 2) return; ed.tx('Igualar tamaño', function (s) { M.sameSize(s, ids, dim); }); };
    ed.order = function (how) { var ids = S.sel.slice(); if (!ids.length) return; ed.tx('Orden', function (s) { M.reorder(s, ids, how); }); };
    ed.flip = function (axis) { var os = ed.selObjs().filter(function (o) { return o.pts; }); if (!os.length) return; ed.tx('Voltear', function () { os.forEach(function (o) { o.pts = o.pts.map(function (p) { return axis === 'h' ? [1 - p[0], p[1]] : [p[0], 1 - p[1]]; }); }); }); };
    ed.nudge = function (dx, dy) {
      var os = ed.selObjs().filter(function (o) { return !o.locked; }); if (!os.length) return;
      var key = 'nudge'; var now = Date.now(); if (!S.coal || S.coal.key !== key || now - S.coal.t > 900) { ed.flush(); S.coal = { key: key, t: now, pre: snap() }; } else S.coal.t = now;
      os.forEach(function (o) { o.x += dx; o.y += dy; }); S.dirty = true; ed.refresh(); emit('props');
    };
    ed.moveToLayer = function (lid) { var ids = S.sel.slice(); ed.tx('Mover a capa', function (s) { ids.forEach(function (id) { var o = objById(id); if (o) o.layer = lid; }); }); };
    // capas
    ed.addLayer = function () { var s = surf(); if (s.layers.length >= M.LIM.LAYERS) return null; var n = 1, id; do { n++; id = 'L' + n; } while (s.layers.some(function (l) { return l.id === id; })); var l = { id: id, name: 'Capa ' + n, visible: true, locked: false }; ed.tx('Agregar capa', function (sf) { sf.layers.push(l); }); return l; };
    ed.removeLayer = function (id) { var s = surf(); if (s.layers.length < 2) return false; ed.tx('Eliminar capa', function (sf) { var rest = sf.layers.filter(function (l) { return l.id !== id; }); sf.objects.forEach(function (o) { if (o.layer === id) o.layer = rest[0].id; }); sf.layers = rest; S.sel = []; }); return true; };
    ed.layerProp = function (id, patch) { ed.tx('Capa', function (sf) { sf.layers.forEach(function (l) { if (l.id === id) Object.keys(patch).forEach(function (k) { l[k] = patch[k]; }); }); }); };
    ed.moveLayer = function (id, dir) { ed.tx('Orden de capas', function (sf) { var i = sf.layers.findIndex(function (l) { return l.id === id; }), j = i + dir; if (i < 0 || j < 0 || j >= sf.layers.length) return; var t = sf.layers[i]; sf.layers[i] = sf.layers[j]; sf.layers[j] = t; }); };
    // pantallas
    ed.addScreen = function (name) { if (S.project.screens.length >= M.LIM.SCREENS) return null; var sc = M.newScreen(name || 'Pantalla ' + (S.project.screens.length + 1)); var n = 1; while (S.project.screens.some(function (x) { return x.id === 'S' + n; })) n++; sc.id = 'S' + n; ed.begin(); S.project.screens.push(sc); ed.end(); ed.switchScreen(sc.id); return sc; };
    ed.switchScreen = function (id) { if (!S.project.screens.some(function (s) { return s.id === id; })) return false; if (S.gedit) ed.exitGroup(); ed.flush(); S.comp = null; S.screenId = id; S.sel = []; ed.rebuild(); ed.fit(); emit('screen'); emit('select'); return true; };
    ed.renameScreen = function (id, name) { ed.tx('Renombrar pantalla', function () { S.project.screens.forEach(function (s) { if (s.id === id) s.name = String(name).slice(0, M.LIM.NAME) || s.name; }); }); emit('screen'); };
    ed.duplicateScreen = function (id) { if (S.project.screens.length >= M.LIM.SCREENS) return null; var src = S.project.screens.filter(function (s) { return s.id === id; })[0]; if (!src) return null; var c = M.clone(src); var n = 1; while (S.project.screens.some(function (x) { return x.id === 'S' + n; })) n++; c.id = 'S' + n; c.name = (src.name + ' (copia)').slice(0, M.LIM.NAME); (function re(list) { list.forEach(function (o) { o.id = M.nextId(S.project); if (o.children) re(o.children); }); })(c.objects); ed.begin(); S.project.screens.push(c); ed.end(); ed.switchScreen(c.id); return c; };
    ed.deleteScreen = function (id) { if (S.project.screens.length < 2) return false; ed.begin(); S.project.screens = S.project.screens.filter(function (s) { return s.id !== id; }); if (S.project.start === id) S.project.start = S.project.screens[0].id; ed.end(); if (S.screenId === id) ed.switchScreen(S.project.screens[0].id); else emit('screen'); return true; };
    ed.moveScreen = function (id, dir) { ed.tx('Orden de pantallas', function () { var a = S.project.screens, i = a.findIndex(function (s) { return s.id === id; }), j = i + dir; if (i < 0 || j < 0 || j >= a.length) return; var t = a[i]; a[i] = a[j]; a[j] = t; }); emit('screen'); };
    ed.setScreenProps = function (patch) { var s = surf(); ed.setProps2(s, patch, 'screen'); ed.rebuild(); emit('screen'); };
    ed.setProps2 = function (target, patch, key) { var now = Date.now(); if (!S.coal || S.coal.key !== key || now - S.coal.t > 1200) { ed.flush(); S.coal = { key: key, t: now, pre: snap() }; } else S.coal.t = now; Object.keys(patch).forEach(function (k) { target[k] = patch[k]; }); S.dirty = true; emit('props'); };
    // componentes
    ed.createComponent = function (name, parametrize) {
      var ids = S.sel.slice(); if (!ids.length || S.project.components.length >= M.LIM.COMPONENTS) return null; var res = null;
      ed.tx('Crear componente', function (s) {
        res = M.createComponent(S.project, s, ids, name, { parametrize: parametrize });
        if (!res) return; M.removeIds(s, ids);
        var o = M.instantiate(S.project, res.comp.id, { x: res.bbox.x, y: res.bbox.y, layer: currentLayer() }); Object.keys(res.inst.params).forEach(function (k) { o.params[k] = res.inst.params[k]; }); s.objects.push(o); S.sel = [o.id];
      });
      emit('components'); return res;
    };
    ed.editComponent = function (id) { if (!S.project.components.some(function (c) { return c.id === id; })) return false; if (S.gedit) ed.exitGroup(); ed.flush(); S.back = { screenId: S.screenId }; S.comp = id; S.sel = []; ed.rebuild(); ed.fit(); emit('screen'); emit('select'); return true; };
    ed.exitComponent = function () { if (!S.comp) return; ed.flush(); S.comp = null; S.sel = []; if (S.back) S.screenId = S.back.screenId; ed.rebuild(); ed.fit(); emit('screen'); emit('select'); emit('components'); };
    ed.deleteComponent = function (id) { var used = false; S.project.screens.concat(S.project.components).forEach(function (s) { M.walk(s.objects, function (o) { if (o.type === 'comp' && o.comp === id) used = true; }); }); if (used) return false; ed.begin(); S.project.components = S.project.components.filter(function (c) { return c.id !== id; }); ed.end(); emit('components'); return true; };
    ed.addStarter = function (def) { if (S.project.components.length >= M.LIM.COMPONENTS) return null; var c = M.clone(def); var n = 1; while (S.project.components.some(function (x) { return x.id === 'C' + n; })) n++; c.id = 'C' + n; ed.begin(); S.project.components.push(c); ed.end(); emit('components'); return c; };

    /* ── edición de texto en el lugar ─────────────────────────── */
    ed.editText = function (o) {
      var key = o.type === 'text' ? 'text' : (o.label !== undefined || M.TYPES[o.type].props.indexOf('label') >= 0 ? 'label' : null); if (!key) return;
      var r = rectPx(), sr = stage.getBoundingClientRect(), x = S.tx + o.x * S.k, y = S.ty + o.y * S.k, inp = document.createElement('input');
      inp.type = 'text'; inp.className = 'hmi-inline'; inp.value = o[key] || ''; inp.maxLength = 80; inp.setAttribute('aria-label', 'Editar texto');
      inp.style.cssText = 'left:' + Math.max(0, x) + 'px;top:' + Math.max(0, y + o.h * S.k / 2 - 15) + 'px;width:' + Math.max(120, o.w * S.k) + 'px';
      stage.appendChild(inp); inp.focus(); inp.select();
      var done = false; function fin(ok) { if (done) return; done = true; if (ok) ed.setProps([o.id], (function () { var p = {}; p[key] = inp.value; return p; })(), 'txt' + o.id); if (inp.parentNode) inp.parentNode.removeChild(inp); stage.focus({ preventScroll: true }); }
      inp.addEventListener('keydown', function (e) { e.stopPropagation(); if (e.key === 'Enter') fin(true); else if (e.key === 'Escape') fin(false); });
      inp.addEventListener('blur', function () { fin(true); });
    };

    /* ── teclado ─────────────────────────────────────────────────── */
    stage.addEventListener('keydown', function (e) { ed.key(e); });
    ed.key = function (e) {
      if (S.mode !== 'design' || isTyping(e.target) && e.target !== stage) return false;
      var ctrl = e.ctrlKey || e.metaKey, k = e.key, handled = true, step = e.shiftKey ? 10 : (surf().grid && surf().grid.snap ? 1 : 1);
      if (ctrl && (k === 'z' || k === 'Z')) { if (e.shiftKey) ed.redo(); else ed.undo(); }
      else if (ctrl && (k === 'y' || k === 'Y')) ed.redo();
      else if (ctrl && (k === 'c' || k === 'C')) ed.copy();
      else if (ctrl && (k === 'x' || k === 'X')) ed.cut();
      else if (ctrl && (k === 'v' || k === 'V')) ed.paste();
      else if (ctrl && (k === 'd' || k === 'D')) ed.duplicate();
      else if (ctrl && (k === 'a' || k === 'A')) ed.selectAll();
      else if (ctrl && (k === 'g' || k === 'G')) { if (e.shiftKey) ed.ungroup(); else ed.group(); }
      else if (ctrl && (k === 's' || k === 'S')) emit('save');
      else if (k === 'Delete' || k === 'Backspace') ed.deleteSel();
      else if (k === 'Escape') { if (poly) { poly = null; drawOverlay(); } else if (drag) { cancelDrag(); ed.refresh(); } else if (S.tool !== 'select') ed.setTool('select'); else if (S.sel.length) ed.select([]); else if (S.gedit) ed.exitGroup(); }
      else if (k === 'Enter') { if (poly) finishPoly(); else if (S.sel.length === 1) { var o1 = objById(S.sel[0]) || {}; if (o1.type === 'group') ed.enterGroup(o1.id); else ed.editText(o1); } else handled = false; }
      else if (k === 'ArrowLeft') ed.nudge(-step, 0); else if (k === 'ArrowRight') ed.nudge(step, 0); else if (k === 'ArrowUp') ed.nudge(0, -step); else if (k === 'ArrowDown') ed.nudge(0, step);
      else if (!ctrl && (k === '+' || k === '=')) ed.zoomAt(1.25); else if (!ctrl && (k === '-' || k === '_')) ed.zoomAt(0.8); else if (!ctrl && k === '0') ed.fit(); else if (!ctrl && k === '1') ed.setZoom(1);
      else if (!ctrl && !e.altKey && { v: 'select', h: 'hand', r: 'rect', e: 'ellipse', l: 'line', p: 'polyline', t: 'text' }[k.toLowerCase()]) ed.setTool({ v: 'select', h: 'hand', r: 'rect', e: 'ellipse', l: 'line', p: 'polyline', t: 'text' }[k.toLowerCase()]);
      else handled = false;
      if (handled) e.preventDefault(); return handled;
    };
    // arrastrar desde la paleta
    ed.dropAt = function (cx, cy, spec) {
      var r = rectPx(); if (cx < r.left || cx > r.right || cy < r.top || cy > r.bottom) return false;
      var w = toWorld(cx, cy), sp = snapPt(w.x, w.y, false);
      if (spec.comp) { var o = ed.addComponentInstance(spec.comp, { x: sp[0], y: sp[1] }); return !!o; }
      var T = M.TYPES[spec.type]; if (!T) return false; ed.addObject(spec.type, spec.props, { x: sp[0], y: sp[1] }); return true;
    };
    // arranque
    if (typeof ResizeObserver !== 'undefined') { try { new ResizeObserver(function () { if (S.fitPending) { S.fitPending = false; ed.fit(); } else if (S.autoFit) { ed.fit(); } else { applyView(); } }).observe(stage); } catch (x) { /* sin ResizeObserver */ } }
    S.fitPending = true; ed.rebuild();
    ed.listen = function () { };
    ed.getPolyActive = function () { return !!poly; };
    return ed;
  }
  return { create: create };
}));
