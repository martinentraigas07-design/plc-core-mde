/* PLC-CORE-MDE — HMI: modelo de documento (E9.2)
 *
 * Proyecto HMI = pantallas (capas + objetos) + biblioteca de componentes personalizados. Todo es JSON puro, sin código.
 * Un objeto es genérico: geometría (x,y,w,h,rot) + estilo + enlaces declarativos (bind) + acciones (act). No hay animaciones
 * "de máquina": el movimiento/color/visibilidad salen de enlaces propiedad⇄expresión sobre TAGs (ver hmi_bind.js).
 * sanitizeProject() es la ÚNICA puerta de entrada de archivos/almacenamiento: lista blanca de claves, rangos, tipos y límites.
 * Sin dependencias. UMD: navegador (window.HmiModel) y Node.
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.HmiModel = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var FORMAT = 'plc-core-mde.hmi', VERSION = 1;
  var LIM = { SCREENS: 24, OBJECTS: 600, COMPONENTS: 60, LAYERS: 12, NAME: 40, TEXT: 200, EXPR: 240, PTS: 200, BIND: 12, ACT: 6, PARAMS: 16,
              BANDS: 6, IMG: 90000, JSON: 700000, DEPTH: 6, MIN_SIZE: 1, MAX_COORD: 100000, SCREEN_MIN: 200, SCREEN_MAX: 8192 };
  var has = Object.prototype.hasOwnProperty;
  var BAD_KEY = { '__proto__': 1, 'constructor': 1, 'prototype': 1 };

  /* ── Tipos y propiedades ───────────────────────────────────────
     Descriptores: n=número[min,max,def]  c=color  s=texto[max]  b=booleano  e=enumeración[...]   */
  var PD = {
    x: ['n', -LIM.MAX_COORD, LIM.MAX_COORD, 0], y: ['n', -LIM.MAX_COORD, LIM.MAX_COORD, 0],
    w: ['n', LIM.MIN_SIZE, LIM.MAX_COORD, 100], h: ['n', LIM.MIN_SIZE, LIM.MAX_COORD, 60], rot: ['n', -3600, 3600, 0],
    opacity: ['n', 0, 1, 1], visible: ['b', true], locked: ['b', false],
    fill: ['c', '@panel'], stroke: ['c', '@border'], sw: ['n', 0, 64, 2], dash: ['e', ['', 'dash', 'dot', 'dashdot'], ''], rx: ['n', 0, 2000, 0],
    lvl: ['n', 0, 1, -1], lvlColor: ['c', '@ok'], lvlDir: ['e', ['up', 'down', 'left', 'right'], 'up'],
    text: ['s', LIM.TEXT, 'Texto'], fs: ['n', 6, 400, 20], fw: ['e', ['normal', 'bold'], 'normal'], ta: ['e', ['start', 'middle', 'end'], 'middle'], font: ['e', ['ui', 'mono'], 'ui'],
    fc: ['c', '@text'], src: ['s', LIM.IMG, ''], fit: ['e', ['contain', 'cover', 'stretch'], 'contain'],
    tag: ['s', 40, ''], ex: ['s', LIM.EXPR, ''], min: ['n', -1e9, 1e9, 0], max: ['n', -1e9, 1e9, 100], dec: ['n', 0, 6, 1], unit: ['s', 12, ''],
    orient: ['e', ['v', 'h'], 'v'], label: ['s', 60, ''], onColor: ['c', '@ok'], offColor: ['c', '@muted'], shape: ['e', ['circle', 'square'], 'circle'],
    ticks: ['n', 0, 20, 5], spin: ['n', -3600, 3600, 0], flow: ['n', -200, 200, 0], blink: ['n', 0, 20, 0],
    comp: ['s', 20, ''], bw: ['n', 1, LIM.MAX_COORD, 100], bh: ['n', 1, LIM.MAX_COORD, 100],
    value: ['n', -1e12, 1e12, 0],
    rows: ['n', 3, 30, 8], win: ['n', 10, 86400, 300], ymode: ['e', ['abs', 'norm'], 'norm'], show: ['e', ['all', 'active', 'unack'], 'active'], tlist: ['s', 200, '']
  };
  var COMMON = ['x', 'y', 'w', 'h', 'rot', 'opacity', 'visible', 'locked', 'spin', 'blink'];
  var SHAPE = ['fill', 'stroke', 'sw', 'dash', 'lvl', 'lvlColor', 'lvlDir'];
  var TYPES = {
    rect:     { label: 'Rectángulo', props: SHAPE.concat(['rx']), w: 160, h: 90 },
    ellipse:  { label: 'Elipse', props: SHAPE, w: 120, h: 120 },
    line:     { label: 'Línea', props: ['stroke', 'sw', 'dash', 'flow', 'pts'], w: 160, h: 0, line: true },
    polyline: { label: 'Polilínea / tubería', props: ['stroke', 'sw', 'dash', 'flow', 'pts'], w: 160, h: 80, line: true },
    polygon:  { label: 'Polígono', props: SHAPE.concat(['pts']), w: 120, h: 100 },
    text:     { label: 'Texto', props: ['text', 'fs', 'fw', 'ta', 'font', 'fill'], w: 160, h: 32 },
    image:    { label: 'Imagen', props: ['src', 'fit'], w: 160, h: 120 },
    display:  { label: 'Valor numérico', props: ['tag', 'ex', 'dec', 'unit', 'label', 'fill', 'stroke', 'fc', 'fs'], w: 150, h: 64, widget: true },
    bar:      { label: 'Barra / nivel', props: ['tag', 'ex', 'min', 'max', 'orient', 'ticks', 'fill', 'stroke', 'lvlColor', 'fc', 'unit', 'dec'], w: 96, h: 220, widget: true },
    gauge:    { label: 'Indicador de aguja', props: ['tag', 'ex', 'min', 'max', 'dec', 'unit', 'label', 'fill', 'stroke', 'lvlColor', 'fc', 'bands'], w: 200, h: 170, widget: true },
    lamp:     { label: 'Lámpara', props: ['tag', 'ex', 'shape', 'onColor', 'offColor', 'stroke', 'label', 'fc'], w: 56, h: 56, widget: true },
    button:   { label: 'Botón', props: ['label', 'fill', 'stroke', 'fc', 'fs', 'rx', 'tag'], w: 140, h: 52, widget: true },
    switch:   { label: 'Interruptor', props: ['tag', 'ex', 'onColor', 'offColor', 'label', 'fc'], w: 90, h: 44, widget: true },
    slider:   { label: 'Deslizador (consigna)', props: ['tag', 'min', 'max', 'orient', 'dec', 'unit', 'fill', 'stroke', 'lvlColor', 'fc', 'label'], w: 240, h: 56, widget: true },
    input:    { label: 'Entrada numérica', props: ['tag', 'min', 'max', 'dec', 'unit', 'label', 'fill', 'stroke', 'fc', 'fs'], w: 170, h: 56, widget: true },
    alarmbar:  { label: 'Indicador de alarmas', props: ['fill', 'stroke', 'fc', 'fs'], w: 420, h: 64, sup: true },
    alarmlist: { label: 'Lista de alarmas', props: ['rows', 'show', 'fill', 'stroke', 'fc', 'fs'], w: 600, h: 260, sup: true },
    diaglist:  { label: 'Diagnósticos', props: ['rows', 'fill', 'stroke', 'fc', 'fs'], w: 560, h: 240, sup: true },
    trend:     { label: 'Tendencia', props: ['tlist', 'win', 'ymode', 'fill', 'stroke', 'fc'], w: 560, h: 280, sup: true },
    group:    { label: 'Grupo', props: ['bw', 'bh'], w: 100, h: 100, group: true },
    comp:     { label: 'Componente', props: ['comp'], w: 100, h: 100, instance: true }
  };
  // Propiedades que un enlace puede animar (y su tipo de valor)
  var ANIM = { x: 'n', y: 'n', w: 'n', h: 'n', rot: 'n', opacity: 'n', visible: 'b', fill: 'c', stroke: 'c', sw: 'n', text: 's', lvl: 'n', lvlColor: 'c', spin: 'n', flow: 'n', blink: 'n', fs: 'n', fc: 'c', onColor: 'c', offColor: 'c' };
  var COLOR_RE = /^(?:#[0-9a-fA-F]{3,8}|none|transparent|@[a-z][a-z0-9]{1,9}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(?:,\s*(?:0|1|0?\.\d+)\s*)?\)|hsla?\(\s*\d{1,3}\s*,\s*\d{1,3}%\s*,\s*\d{1,3}%\s*(?:,\s*(?:0|1|0?\.\d+)\s*)?\))$/;
  var TOKENS = ['bg', 'panel', 'panel2', 'border', 'text', 'muted', 'accent', 'ok', 'warn', 'bad', 'info'];
  var IMG_RE = /^data:image\/(?:png|jpeg|gif|webp|svg\+xml);base64,[A-Za-z0-9+\/=]*$/;
  var CTRL_RE = /[\u0000-\u001f\u007f]/;

  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function clampN(v, lo, hi, d) { return isNum(v) ? Math.min(hi, Math.max(lo, v)) : d; }
  function str(v, max, d) { if (typeof v !== 'string') return d; v = v.replace(CTRL_RE, ' '); return v.length > max ? v.slice(0, max) : v; }
  function colorOk(c) { return typeof c === 'string' && c.length <= 40 && COLOR_RE.test(c) && (c.charAt(0) !== '@' || TOKENS.indexOf(c.slice(1)) >= 0); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  function coerce(key, v, errs, where) {
    var d = PD[key]; if (!d) return undefined;
    switch (d[0]) {
      case 'n': if (!isNum(v)) { errs.push(where + ': ' + key + ' no es numérico'); return undefined; } return clampN(v, d[1], d[2], d[3]);
      case 'b': return !!v;
      case 'c': if (!colorOk(v)) { errs.push(where + ': color inválido en ' + key); return undefined; } return v;
      case 'e': if (d[1].indexOf(v) < 0) { errs.push(where + ': valor inválido en ' + key); return undefined; } return v;
      case 's':
        if (typeof v !== 'string') return undefined;
        if (key === 'src') { if (v === '') return ''; if (v.length > LIM.IMG || !IMG_RE.test(v)) { errs.push(where + ': imagen no permitida (solo data:image/png|jpeg|gif|webp|svg+xml;base64, ≤ ' + LIM.IMG + ' B)'); return undefined; } return v; }
        return str(v, d[1], d[2]);
    }
  }

  function sanitizeBind(b, errs, w) {
    if (!b || typeof b !== 'object' || Array.isArray(b)) return null;
    if (!has.call(ANIM, b.prop)) { errs.push(w + ': propiedad no animable ' + String(b.prop).slice(0, 20)); return null; }
    var o = { prop: b.prop, src: str(b.src, LIM.EXPR, ''), mode: ['direct', 'linear', 'bool', 'steps', 'enum'].indexOf(b.mode) >= 0 ? b.mode : 'direct' };
    if (!o.src) { errs.push(w + ': enlace sin expresión'); return null; }
    if (b.on === false) o.on = false;
    if (o.mode === 'linear') {
      o.i0 = clampN(b.i0, -1e12, 1e12, 0); o.i1 = clampN(b.i1, -1e12, 1e12, 100); o.o0 = clampN(b.o0, -1e12, 1e12, 0); o.o1 = clampN(b.o1, -1e12, 1e12, 1);
      if (o.i0 === o.i1) o.i1 = o.i0 + 1;
    } else if (o.mode === 'bool') { o.t = sv(b.t, b.prop); o.f = sv(b.f, b.prop); }
    else if (o.mode === 'steps' || o.mode === 'enum') {
      var rows = Array.isArray(b.rows) ? b.rows.slice(0, 16) : [], out = [];
      rows.forEach(function (r) { if (r && isNum(r.k)) out.push({ k: clampN(r.k, -1e12, 1e12, 0), v: sv(r.v, b.prop) }); });
      o.rows = out; o.d = sv(b.d, b.prop);
    }
    return o;
    function sv(v, prop) {                                  // valor de salida acorde al tipo de la propiedad
      var t = ANIM[prop];
      if (t === 'n') return isNum(v) ? clampN(v, -1e12, 1e12, 0) : 0;
      if (t === 'b') return !!v;
      if (t === 'c') return colorOk(v) ? v : '@text';
      return str(v, LIM.TEXT, '');
    }
  }
  function sanitizeAct(a, errs, w) {
    if (!a || typeof a !== 'object') return null;
    var ev = ['click', 'press', 'release'].indexOf(a.ev) >= 0 ? a.ev : 'click';
    if (a.do === 'vcmd') { var ops = ['on', 'off', 'toggle', 'hold']; if (ops.indexOf(a.op) < 0) return null; return { ev: ev, do: 'vcmd', tag: str(a.tag, 40, ''), op: a.op }; }
    if (a.do === 'vset') return { ev: ev, do: 'vset', tag: str(a.tag, 40, ''), val: isNum(a.val) ? clampN(a.val, -1e9, 1e9, 0) : 'ask' };
    if (a.do === 'goto') return { ev: ev, do: 'goto', screen: str(a.screen, 12, '') };
    /* RC3-S2: ventana INFORMATIVA (solo consulta). tags: hasta 8 nombres de TAG (admite $parámetros de componente). No escribe nada. */
    if (a.do === 'info') { var tg = Array.isArray(a.tags) ? a.tags.slice(0, 8).map(function (t) { return str(t, 40, ''); }).filter(function (t) { return t; }) : []; return { ev: 'click', do: 'info', title: str(a.title, 40, ''), tags: tg }; }
    errs.push(w + ': acción desconocida'); return null;
  }
  function sanitizePts(p) {
    if (!Array.isArray(p)) return null; var out = [];
    for (var i = 0; i < p.length && i < LIM.PTS; i++) { var q = p[i]; if (Array.isArray(q) && isNum(q[0]) && isNum(q[1])) out.push([clampN(q[0], -10, 10, 0), clampN(q[1], -10, 10, 0)]); }
    return out.length >= 2 ? out : null;
  }
  var ID_RE = /^[A-Za-z][A-Za-z0-9_]{0,15}$/;

  // ctx = {errs, ids:{}, count, depth}
  function sanitizeObj(o, cx, where, depth) {
    if (!o || typeof o !== 'object' || Array.isArray(o)) { cx.errs.push(where + ': objeto inválido'); return null; }
    if (!has.call(TYPES, o.type)) { cx.errs.push(where + ': tipo desconocido ' + String(o.type).slice(0, 20)); return null; }
    if (++cx.count > LIM.OBJECTS) { if (cx.count === LIM.OBJECTS + 1) cx.errs.push(where + ': demasiados objetos (máx. ' + LIM.OBJECTS + ')'); return null; }
    var T = TYPES[o.type], out = { type: o.type };
    var id = typeof o.id === 'string' && ID_RE.test(o.id) && !cx.ids[o.id] ? o.id : null;
    if (!id) { id = 'o' + (++cx.seq); while (cx.ids[id]) id = 'o' + (++cx.seq); }
    cx.ids[id] = 1; out.id = id;
    out.name = str(o.name, LIM.NAME, '');
    out.layer = typeof o.layer === 'string' && ID_RE.test(o.layer) ? o.layer : 'L1';
    var allowed = COMMON.concat(T.props);
    allowed.forEach(function (k) {
      if (k === 'pts' || k === 'bands') return;
      if (!has.call(o, k)) return;
      var v = coerce(k, o[k], cx.errs, where); if (v !== undefined) out[k] = v;
    });
    if (T.props.indexOf('pts') >= 0) {
      var pts = sanitizePts(o.pts); out.pts = pts || (o.type === 'polygon' ? [[0, 1], [0.5, 0], [1, 1]] : [[0, 0.5], [1, 0.5]]);
    }
    if (T.props.indexOf('bands') >= 0 && Array.isArray(o.bands)) {
      out.bands = []; o.bands.slice(0, LIM.BANDS).forEach(function (b) { if (b && isNum(b.a) && isNum(b.b) && colorOk(b.c)) out.bands.push({ a: clampN(b.a, -1e9, 1e9, 0), b: clampN(b.b, -1e9, 1e9, 0), c: b.c }); });
    }
    if (out.w === undefined) out.w = T.w; if (out.h === undefined) out.h = T.line ? Math.max(T.h, 0) : T.h;
    if (!T.line && out.h < 1) out.h = 1;
    if (T.group) {
      if (depth >= LIM.DEPTH) { cx.errs.push(where + ': grupos demasiado anidados'); return null; }
      out.children = [];
      (Array.isArray(o.children) ? o.children : []).forEach(function (c, i) { var s = sanitizeObj(c, cx, where + '>' + (i + 1), depth + 1); if (s) out.children.push(s); });
      if (out.bw === undefined) out.bw = out.w; if (out.bh === undefined) out.bh = out.h;
    }
    if (T.instance) {
      out.params = {};
      if (o.params && typeof o.params === 'object') Object.keys(o.params).slice(0, LIM.PARAMS).forEach(function (k) {
        if (BAD_KEY[k] || !ID_RE.test(k)) return; var v = o.params[k];
        out.params[k] = typeof v === 'string' ? str(v, 80, '') : (isNum(v) ? v : (typeof v === 'boolean' ? v : ''));
      });
      if (!out.comp) cx.errs.push(where + ': componente sin referencia');
    }
    if (Array.isArray(o.bind)) { out.bind = []; o.bind.slice(0, LIM.BIND).forEach(function (b, i) { var s = sanitizeBind(b, cx.errs, where + ' enlace ' + (i + 1)); if (s) out.bind.push(s); }); if (!out.bind.length) delete out.bind; }
    if (Array.isArray(o.act)) { out.act = []; o.act.slice(0, LIM.ACT).forEach(function (a, i) { var s = sanitizeAct(a, cx.errs, where + ' acción ' + (i + 1)); if (s) out.act.push(s); }); if (!out.act.length) delete out.act; }
    if (o.pl && typeof o.pl === 'object') { out.pl = {}; Object.keys(o.pl).slice(0, 24).forEach(function (k) { if (!BAD_KEY[k] && has.call(PD, k) && typeof o.pl[k] === 'string' && ID_RE.test(o.pl[k])) out.pl[k] = o.pl[k]; }); if (!Object.keys(out.pl).length) delete out.pl; }
    return out;
  }
  function sanitizeLayers(L) {
    var out = [], seen = {};
    (Array.isArray(L) ? L : []).slice(0, LIM.LAYERS).forEach(function (l) { if (l && typeof l.id === 'string' && ID_RE.test(l.id) && !seen[l.id]) { seen[l.id] = 1; out.push({ id: l.id, name: str(l.name, LIM.NAME, l.id), visible: l.visible !== false, locked: !!l.locked }); } });
    if (!out.length) out.push({ id: 'L1', name: 'Capa 1', visible: true, locked: false });
    return out;
  }
  function sanitizeSurface(s, cx, where, isScreen) {
    var out = { id: typeof s.id === 'string' && ID_RE.test(s.id) ? s.id : null, name: str(s.name, LIM.NAME, 'Sin nombre') };
    out.w = clampN(s.w, isScreen ? LIM.SCREEN_MIN : 8, LIM.SCREEN_MAX, isScreen ? 1280 : 100); out.h = clampN(s.h, isScreen ? LIM.SCREEN_MIN : 8, LIM.SCREEN_MAX, isScreen ? 720 : 100);
    out.layers = sanitizeLayers(s.layers);
    var lid = {}; out.layers.forEach(function (l) { lid[l.id] = 1; });
    cx.count = 0; cx.ids = {};
    out.objects = [];
    (Array.isArray(s.objects) ? s.objects : []).forEach(function (o, i) { var r = sanitizeObj(o, cx, where + ' obj ' + (i + 1), 0); if (r) { fixLayer(r); out.objects.push(r); } });
    function fixLayer(o) { if (!lid[o.layer]) o.layer = out.layers[0].id; if (o.children) o.children.forEach(fixLayer); }
    if (isScreen) {
      out.bg = colorOk(s.bg) ? s.bg : '@bg'; out.theme = ['follow', 'dark', 'light'].indexOf(s.theme) >= 0 ? s.theme : 'follow';
      var g = s.grid && typeof s.grid === 'object' ? s.grid : {};
      out.grid = { size: clampN(g.size, 2, 200, 20), show: g.show !== false, snap: g.snap !== false };
    } else {
      out.params = [];
      (Array.isArray(s.params) ? s.params : []).slice(0, LIM.PARAMS).forEach(function (p) {
        if (p && typeof p.n === 'string' && ID_RE.test(p.n) && ['tag', 'number', 'text', 'color', 'bool'].indexOf(p.t) >= 0 && !out.params.some(function (q) { return q.n === p.n; }))
          out.params.push({ n: p.n, label: str(p.label, LIM.NAME, p.n), t: p.t, def: p.t === 'number' ? clampN(p.def, -1e9, 1e9, 0) : (p.t === 'bool' ? !!p.def : (p.t === 'color' ? (colorOk(p.def) ? p.def : '@text') : str(p.def, 80, ''))) });
      });
    }
    return out;
  }
  function uniqueIds(list, prefix, key) {
    var used = {}, n = 0; list.forEach(function (x) { if (x[key]) { if (used[x[key]]) x[key] = null; else used[x[key]] = 1; } });
    list.forEach(function (x) { if (!x[key]) { do { n++; } while (used[prefix + n]); x[key] = prefix + n; used[x[key]] = 1; } });
  }
  /* Entrada única: devuelve {ok, project, errors[]}. Nunca lanza. Errores de objeto = se descarta ese objeto y se informa. */
  function sanitizeProject(p) {
    var errs = [];
    if (!p || typeof p !== 'object' || Array.isArray(p)) return { ok: false, errors: ['el proyecto debe ser un objeto'], project: null };
    if (p.format !== FORMAT) return { ok: false, errors: ['formato desconocido (se esperaba ' + FORMAT + ')'], project: null };
    if (p.version !== VERSION) return { ok: false, errors: ['versión no soportada: ' + String(p.version).slice(0, 10)], project: null };
    var cx = { errs: errs, ids: {}, count: 0, seq: 0 };
    var out = { format: FORMAT, version: VERSION, name: str(p.name, LIM.NAME, 'Proyecto HMI'), screens: [], components: [], settings: {} };
    (Array.isArray(p.screens) ? p.screens : []).slice(0, LIM.SCREENS).forEach(function (s, i) { if (s && typeof s === 'object') out.screens.push(sanitizeSurface(s, cx, 'pantalla ' + (i + 1), true)); });
    (Array.isArray(p.components) ? p.components : []).slice(0, LIM.COMPONENTS).forEach(function (c, i) { if (c && typeof c === 'object') out.components.push(sanitizeSurface(c, cx, 'componente ' + (i + 1), false)); });
    if (!out.screens.length) out.screens.push(newScreen('Pantalla 1'));
    uniqueIds(out.screens, 'S', 'id'); uniqueIds(out.components, 'C', 'id');
    // referencias a componentes: deben existir y no formar ciclos
    var cid = {}; out.components.forEach(function (c) { cid[c.id] = c; });
    function fixRefs(list) { for (var i = list.length - 1; i >= 0; i--) { var o = list[i]; if (o.children) fixRefs(o.children); if (o.type === 'comp' && !cid[o.comp]) { errs.push('componente inexistente: ' + o.comp); list.splice(i, 1); } } }
    out.screens.forEach(function (s) { fixRefs(s.objects); }); out.components.forEach(function (c) { fixRefs(c.objects); });
    out.components.forEach(function (c) { if (cyclic(c.id, {}, 0)) { errs.push('componente con referencia circular: ' + c.id); c.objects = []; } });
    function cyclic(id, seen, d) { if (seen[id] || d > 8) return true; seen[id] = 1; var c = cid[id], bad = false; walk(c ? c.objects : [], function (o) { if (o.type === 'comp' && !bad && cyclic(o.comp, clone(seen), d + 1)) bad = true; }); return bad; }
    var sid = out.screens.map(function (s) { return s.id; });
    out.start = sid.indexOf(p.start) >= 0 ? p.start : sid[0];
    var st = p.settings && typeof p.settings === 'object' ? p.settings : {};
    // TAGs definidos por el usuario (se registran luego con ScadaCore, que los valida de nuevo; aquí solo se filtra la forma)
    out.tags = []; var seenTag = {}, seenTid = {}, maxTid = 1000;
    // E9.6-C: identificador PERSISTENTE de cada TAG de usuario (T1001, T1002, …; nunca se reutiliza ni depende del orden). Los de sistema (T0001–T0999) no se tocan.
    (Array.isArray(p.tags) ? p.tags : []).forEach(function (d) { if (d && typeof d.id === 'string' && /^T[1-9]\d{3,}$/.test(d.id)) maxTid = Math.max(maxTid, parseInt(d.id.slice(1), 10)); });
    if (isNum(p.tagSeq)) maxTid = Math.max(maxTid, Math.floor(clampN(p.tagSeq, 0, 1e9, 0)));
    var tagsMigrated = 0;
    (Array.isArray(p.tags) ? p.tags : []).slice(0, 128).forEach(function (d) {
      if (!d || typeof d !== 'object' || Array.isArray(d) || typeof d.name !== 'string' || typeof d.ref !== 'string' || typeof d.type !== 'string') return;
      if (!/^[A-Za-z_][A-Za-z0-9_]{0,31}$/.test(d.name) || BAD_KEY[d.name] || has.call(seenTag, d.name) || !/^[A-Z]{2}:\d{1,3}$/.test(d.ref) || ['BOOL', 'INT', 'REAL'].indexOf(d.type) < 0) { cx.errs.push('TAG de usuario descartado: ' + str(d.name, 20, '?')); return; }
      seenTag[d.name] = 1;
      var t = { name: str(d.name, 40, ''), ref: str(d.ref, 24, ''), type: str(d.type, 8, '') };
      if (typeof d.desc === 'string') t.desc = str(d.desc, 80, ''); if (typeof d.unit === 'string') t.unit = str(d.unit, 12, '');
      if (d.perm === 'R' || d.perm === 'RW') t.perm = d.perm; if (Number.isInteger(d.dec)) t.dec = clampN(d.dec, 0, 6, 1);
      ['raw', 'eng'].forEach(function (k) { if (d[k] && isNum(d[k].min) && isNum(d[k].max)) t[k] = { min: d[k].min, max: d[k].max }; });
      if (d.limits && typeof d.limits === 'object') { t.limits = {}; if (isNum(d.limits.lo)) t.limits.lo = d.limits.lo; if (isNum(d.limits.hi)) t.limits.hi = d.limits.hi; }
      if (d.cmd && typeof d.cmd === 'object' && (d.cmd.mode === 'latched' || d.cmd.mode === 'momentary' || d.cmd.mode === 'held')) { t.cmd = { mode: d.cmd.mode }; if (Number.isInteger(d.cmd.ttl)) t.cmd.ttl = d.cmd.ttl; }
      if (typeof d.id === 'string' && /^T[1-9]\d{3,}$/.test(d.id) && !has.call(seenTid, d.id)) t.id = d.id; else { t.id = 'T' + (++maxTid); tagsMigrated++; }   // proyectos anteriores a E9.6: se asignan ids estables (migración)
      seenTid[t.id] = 1; t = (function (x) { var o2 = { id: x.id }; Object.keys(x).forEach(function (k) { if (k !== 'id') o2[k] = x[k]; }); return o2; }(t));
      out.tags.push(t);
    });
    out.tagSeq = maxTid;
    out.settings = { demoTags: Array.isArray(st.demoTags) ? st.demoTags.slice(0, 64).filter(function (d) { return d && typeof d.n === 'string' && isNum(d.v); }).map(function (d) { return { n: str(d.n, 40, ''), v: d.v }; }) : [] };
    out.seq = Math.max(cx.seq, isNum(p.seq) ? Math.floor(clampN(p.seq, 0, 1e9, 0)) : 0);
    return { ok: true, project: out, errors: errs, tagsMigrated: tagsMigrated };
  }

  /* ── Construcción ─────────────────────────────────────────── */
  function newScreen(name) {
    return { id: null, name: name || 'Pantalla', w: 1280, h: 720, bg: '@bg', theme: 'follow', grid: { size: 20, show: true, snap: true },
             layers: [{ id: 'L1', name: 'Capa 1', visible: true, locked: false }], objects: [] };
  }
  function newProject(name) {
    var s = newScreen('Pantalla 1'); s.id = 'S1';
    return { format: FORMAT, version: VERSION, name: name || 'Proyecto HMI', screens: [s], components: [], settings: { demoTags: [] }, tags: [], start: 'S1', seq: 0 };
  }
  function nextId(project) { project.seq = (project.seq || 0) + 1; return 'o' + project.seq; }
  function newObject(project, type, props) {
    var T = TYPES[type]; if (!T) throw new Error('tipo desconocido: ' + type);
    var o = { id: nextId(project), type: type, name: '', layer: 'L1', x: 0, y: 0, w: T.w, h: T.h, rot: 0 };
    if (T.props.indexOf('pts') >= 0) o.pts = type === 'polygon' ? [[0, 1], [0.5, 0], [1, 1]] : (type === 'line' ? [[0, 0.5], [1, 0.5]] : [[0, 1], [0.5, 0], [1, 1]]);
    if (T.group) { o.children = []; o.bw = o.w; o.bh = o.h; }
    if (T.instance) o.params = {};
    if (type === 'text') o.text = 'Texto';
    if (type === 'button') o.label = 'Botón';
    if (type === 'gauge') o.bands = [{ a: 0, b: 60, c: '@ok' }, { a: 60, b: 85, c: '@warn' }, { a: 85, b: 100, c: '@bad' }];
    if (props) Object.keys(props).forEach(function (k) { if (!BAD_KEY[k]) o[k] = props[k]; });
    return o;
  }

  /* ── Recorridos y búsqueda ────────────────────────────────── */
  function walk(list, fn, parent) { for (var i = 0; i < list.length; i++) { fn(list[i], list, parent || null); if (list[i].children) walk(list[i].children, fn, list[i]); } }
  function find(list, id) { var r = null; walk(list, function (o, l, p) { if (!r && o.id === id) r = { obj: o, list: l, parent: p, index: l.indexOf(o) }; }); return r; }
  function countObjects(list) { var n = 0; walk(list, function () { n++; }); return n; }
  function tagsUsed(list) {                                   // nombres de TAG usados por enlaces, acciones y widgets
    var HmiExpr = (typeof require === 'function' ? tryRequire() : null) || (typeof self !== 'undefined' ? self.HmiExpr : null), out = {};
    walk(list, function (o) {
      if (o.tag) out[o.tag] = 1;
      (o.bind || []).forEach(function (b) { var c = HmiExpr ? HmiExpr.compile(b.src) : { refs: [] }; (c.refs || []).forEach(function (r) { out[r] = 1; }); });
      if (o.ex && HmiExpr) (HmiExpr.compile(o.ex).refs || []).forEach(function (r) { out[r] = 1; });
      (o.act || []).forEach(function (a) { if (a.tag) out[a.tag] = 1; });
    });
    return Object.keys(out).filter(function (k) { return k.charAt(0) !== '$'; });
  }
  function tryRequire() { try { return require('./hmi_expr.js'); } catch (e) { return null; } }

  /* ── Geometría ────────────────────────────────────────────── */
  function rad(d) { return d * Math.PI / 180; }
  function bbox(o) {                                           // caja alineada a ejes de un objeto (con rotación) en coordenadas del padre
    var cx = o.x + o.w / 2, cy = o.y + o.h / 2, a = rad(o.rot || 0), c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
    var w = o.w * c + o.h * s, h = o.w * s + o.h * c;
    return { x: cx - w / 2, y: cy - h / 2, w: w, h: h };
  }
  function union(boxes) {
    if (!boxes.length) return null; var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    boxes.forEach(function (b) { x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); });
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  function rotPt(px, py, cx, cy, deg) { var a = rad(deg), c = Math.cos(a), s = Math.sin(a), dx = px - cx, dy = py - cy; return [cx + dx * c - dy * s, cy + dx * s + dy * c]; }

  /* ── Operaciones de edición (mutan el contenedor dado; el editor toma instantáneas para deshacer) ── */
  function cloneDeep(project, o) {                             // copia con ids nuevos
    var c = clone(o); (function re(x) { x.id = nextId(project); if (x.children) x.children.forEach(re); })(c); return c;
  }
  function group(project, surf, ids, min) {
    var items = [], idx = Infinity, layer = null;
    ids.forEach(function (id) { var f = find(surf.objects, id); if (f && f.list === surf.objects) { items.push(f.obj); idx = Math.min(idx, f.index); layer = layer || f.obj.layer; } });
    if (items.length < (min || 2)) return null;
    var bb = union(items.map(bbox)), g = newObject(project, 'group', { x: bb.x, y: bb.y, w: bb.w, h: bb.h, bw: bb.w, bh: bb.h, layer: layer });
    items.sort(function (a, b) { return surf.objects.indexOf(a) - surf.objects.indexOf(b); });
    items.forEach(function (o) { surf.objects.splice(surf.objects.indexOf(o), 1); o.x -= bb.x; o.y -= bb.y; g.children.push(o); });
    surf.objects.splice(Math.min(idx, surf.objects.length), 0, g); return g;
  }
  function ungroup(project, surf, id) {
    var f = find(surf.objects, id); if (!f || f.obj.type !== 'group') return [];
    var g = f.obj, sx = g.w / g.bw, sy = g.h / g.bh, cx = g.x + g.w / 2, cy = g.y + g.h / 2, out = [];
    g.children.forEach(function (c) {
      var ox = c.x * sx, oy = c.y * sy, ow = c.w * sx, oh = c.h * sy;      // hijo escalado dentro del grupo (antes de rotar)
      var ccx = g.x + ox + ow / 2, ccy = g.y + oy + oh / 2;
      var p = g.rot ? rotPt(ccx, ccy, cx, cy, g.rot) : [ccx, ccy];
      c.w = ow; c.h = oh; c.x = p[0] - ow / 2; c.y = p[1] - oh / 2; c.rot = (c.rot || 0) + (g.rot || 0);
      if (c.type === 'group') { /* sus hijos conservan su base */ }
      out.push(c);
    });
    f.list.splice.apply(f.list, [f.index, 1].concat(out)); return out;
  }
  function align(surf, ids, mode) {
    var objs = ids.map(function (id) { var f = find(surf.objects, id); return f && f.list === surf.objects ? f.obj : null; }).filter(Boolean);
    if (objs.length < 2) return 0;
    var U = union(objs.map(bbox));
    objs.forEach(function (o) {
      var b = bbox(o), dx = 0, dy = 0;
      if (mode === 'left') dx = U.x - b.x; else if (mode === 'right') dx = U.x + U.w - (b.x + b.w); else if (mode === 'hcenter') dx = U.x + U.w / 2 - (b.x + b.w / 2);
      else if (mode === 'top') dy = U.y - b.y; else if (mode === 'bottom') dy = U.y + U.h - (b.y + b.h); else if (mode === 'vcenter') dy = U.y + U.h / 2 - (b.y + b.h / 2);
      o.x += dx; o.y += dy;
    });
    return objs.length;
  }
  function distribute(surf, ids, axis) {
    var objs = ids.map(function (id) { var f = find(surf.objects, id); return f && f.list === surf.objects ? f.obj : null; }).filter(Boolean);
    if (objs.length < 3) return 0;
    var h = axis === 'h';
    objs.sort(function (a, b) { var A = bbox(a), B = bbox(b); return h ? A.x - B.x : A.y - B.y; });
    var first = bbox(objs[0]), last = bbox(objs[objs.length - 1]), total = 0;
    objs.forEach(function (o) { var b = bbox(o); total += h ? b.w : b.h; });
    var span = h ? (last.x + last.w - first.x) : (last.y + last.h - first.y), gap = (span - total) / (objs.length - 1), pos = h ? first.x : first.y;
    objs.forEach(function (o) { var b = bbox(o); if (h) o.x += pos - b.x; else o.y += pos - b.y; pos += (h ? b.w : b.h) + gap; });
    return objs.length;
  }
  function sameSize(surf, ids, dim) {
    var objs = ids.map(function (id) { var f = find(surf.objects, id); return f && f.list === surf.objects ? f.obj : null; }).filter(Boolean);
    if (objs.length < 2) return 0; var ref = objs[0];
    objs.slice(1).forEach(function (o) { if (dim !== 'h') o.w = ref.w; if (dim !== 'w') o.h = ref.h; }); return objs.length;
  }
  function reorder(surf, ids, how) {                           // front | back | forward | backward
    var L = surf.objects, sel = L.filter(function (o) { return ids.indexOf(o.id) >= 0; });
    if (!sel.length) return;
    if (how === 'front') { L = L.filter(function (o) { return sel.indexOf(o) < 0; }).concat(sel); }
    else if (how === 'back') { L = sel.concat(L.filter(function (o) { return sel.indexOf(o) < 0; })); }
    else if (how === 'forward') { for (var i = L.length - 2; i >= 0; i--) if (sel.indexOf(L[i]) >= 0 && sel.indexOf(L[i + 1]) < 0) { var t = L[i]; L[i] = L[i + 1]; L[i + 1] = t; } }
    else if (how === 'backward') { for (var j = 1; j < L.length; j++) if (sel.indexOf(L[j]) >= 0 && sel.indexOf(L[j - 1]) < 0) { var u = L[j]; L[j] = L[j - 1]; L[j - 1] = u; } }
    surf.objects.length = 0; L.forEach(function (o) { surf.objects.push(o); });
  }
  function removeIds(surf, ids) { var n = 0; ids.forEach(function (id) { var f = find(surf.objects, id); if (f) { f.list.splice(f.index, 1); n++; } }); return n; }

  /* ── Componentes personalizados ─────────────────────────────── */
  // Crea un componente desde objetos de la superficie. Los TAGs usados por los enlaces se convierten en parámetros ($tagN).
  function createComponent(project, surf, ids, name, opts) {
    opts = opts || {};
    var HmiExpr = tryRequire() || (typeof self !== 'undefined' ? self.HmiExpr : null);
    var items = []; ids.forEach(function (id) { var f = find(surf.objects, id); if (f && f.list === surf.objects) items.push(f.obj); });
    if (!items.length) return null;
    var bb = union(items.map(bbox)), objs = items.map(function (o) { var c = clone(o); c.x -= bb.x; c.y -= bb.y; return c; });
    var comp = { id: null, name: str(name, LIM.NAME, 'Componente'), w: Math.max(8, bb.w), h: Math.max(8, bb.h), layers: [{ id: 'L1', name: 'Capa 1', visible: true, locked: false }], objects: objs, params: [] };
    objs.forEach(function (o) { walk([o], function (x) { x.layer = 'L1'; }); });
    var inst = { x: bb.x, y: bb.y, w: comp.w, h: comp.h, params: {} };
    if (opts.parametrize !== false) {
      var map = {}, n = 0;
      function pname(tag) { if (!map[tag]) { n++; map[tag] = 'tag' + n; comp.params.push({ n: map[tag], label: 'TAG ' + n, t: 'tag', def: tag }); inst.params[map[tag]] = tag; } return map[tag]; }
      walk(objs, function (o) {
        if (o.tag && o.tag.charAt(0) !== '$') o.tag = '$' + pname(o.tag);
        (o.bind || []).forEach(function (b) { var c = HmiExpr ? HmiExpr.compile(b.src) : { refs: [] }; (c.refs || []).forEach(function (r) { if (r.charAt(0) !== '$' && !/^(true|false|null)$/.test(r)) b.src = HmiExpr.renameRef(b.src, r, '$' + pname(r)); }); });
        if (o.ex) { var c2 = HmiExpr.compile(o.ex); (c2.refs || []).forEach(function (r) { if (r.charAt(0) !== '$') o.ex = HmiExpr.renameRef(o.ex, r, '$' + pname(r)); }); }
        (o.act || []).forEach(function (a) { if (a.tag && a.tag.charAt(0) !== '$') a.tag = '$' + pname(a.tag); });
      });
      comp.params = comp.params.slice(0, LIM.PARAMS);
    }
    project.components.push(comp); uniqueIds(project.components, 'C', 'id');
    return { comp: comp, inst: inst, bbox: bb };
  }
  function instantiate(project, compId, props) {
    var c = null; project.components.forEach(function (x) { if (x.id === compId) c = x; }); if (!c) return null;
    var o = newObject(project, 'comp', { comp: compId, w: c.w, h: c.h, params: {} });
    c.params.forEach(function (p) { o.params[p.n] = p.def; });
    if (props) Object.keys(props).forEach(function (k) { if (!BAD_KEY[k]) o[k] = props[k]; });
    return o;
  }

  function stringify(project) { var s = JSON.stringify(project); return s; }
  function checkSize(project) { var n = stringify(project).length; return { bytes: n, ok: n <= LIM.JSON }; }

  return { FORMAT: FORMAT, VERSION: VERSION, LIM: LIM, TYPES: TYPES, ANIM: ANIM, PD: PD, TOKENS: TOKENS, COLOR_RE: COLOR_RE,
           colorOk: colorOk, sanitizeProject: sanitizeProject, newProject: newProject, newScreen: newScreen, newObject: newObject, nextId: nextId,
           walk: walk, find: find, countObjects: countObjects, tagsUsed: tagsUsed, bbox: bbox, union: union, rotPt: rotPt, clone: clone, cloneDeep: cloneDeep,
           group: group, ungroup: ungroup, align: align, distribute: distribute, sameSize: sameSize, reorder: reorder, removeIds: removeIds,
           createComponent: createComponent, instantiate: instantiate, stringify: stringify, checkSize: checkSize };
}));
