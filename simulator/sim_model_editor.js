/* PLC-CORE-MDE — Editor visual de modelos físicos (E9.6, §4). SOLO SIMULADOR WEB: no es firmware, no entra en firmware/data.
 *
 * Idea: el modelo sigue siendo el MISMO JSON declarativo de E9.5 (plc-core-mde.sim.model v1, validado por SimProcess.validate); este módulo es el editor por FORMULARIOS
 * (nombre, parámetros con unidades, entradas, estados con condiciones iniciales, elementos dinámicos, sensores, vínculos de E/S, fallas y perturbaciones) más una VISTA PREVIA de señales.
 * El JSON queda como «modo avanzado». No hay eval ni código del usuario: las fórmulas las evalúa HmiExpr (lista cerrada). Dos partes:
 *   · lógica pura (blank, ops, rename con refactor, usos, comprobación por campo, preview) → UMD, probada en Node;
 *   · interfaz (mount): DOM API sin innerHTML.
 */
(function (root, factory) {
  var SP = (typeof module !== 'undefined' && module.exports) ? require('./sim_process.js') : root.SimProcess;
  var X = (typeof module !== 'undefined' && module.exports) ? require('../js/hmi/hmi_expr.js') : root.HmiExpr;
  if (typeof module !== 'undefined' && module.exports) module.exports = factory(SP, X);
  else root.SimModelEditor = factory(SP, X);
}(typeof self !== 'undefined' ? self : this, function (SP, X) {
  'use strict';
  var ID_RE = /^[A-Za-z_][A-Za-z0-9_]{0,23}$/, FN = /^(abs|min|max|clamp|sqrt|pow|sin|cos|tan|exp|log|floor|ceil|round|if|fmt|sign|atan2|atan|asin|acos|log10|trunc|hypot)$/;
  var TYPE_INFO = {
    integrator: { label: 'Integrador', help: 'El estado acumula una tasa: d(estado)/dt = tasa. Ej.: nivel de un tanque, posición.', fields: [['rate', 'Tasa de cambio (por segundo)', 'bomba*qin - qout']] },
    lag:        { label: 'Primer orden (inercia)', help: 'El estado se acerca al objetivo con constante de tiempo τ. Ej.: temperatura, velocidad de un motor.', fields: [['target', 'Objetivo', '25 + 60*calefactor'], ['tau', 'Constante de tiempo τ (s)', '20']] },
    ramp:       { label: 'Rampa', help: 'El estado se acerca al objetivo a velocidad máxima fija. Ej.: portón, válvula con carrera.', fields: [['target', 'Objetivo', 'abrir'], ['rate', 'Velocidad máxima (por segundo)', '10']] },
    delay:      { label: 'Retardo', help: 'El estado repite la fuente tras un tiempo muerto. Ej.: transporte en una cinta.', fields: [['source', 'Fuente', 'motor'], ['time', 'Retardo (s)', '2']] },
    calc:       { label: 'Cálculo', help: 'El estado es una fórmula de otras variables (sin memoria).', fields: [['expr', 'Fórmula', 'nivel*0.5']] },
    hysteresis: { label: 'Histéresis (relé)', help: 'Salida 0/1 con dos umbrales: conecta al llegar a «conecta» y desconecta al llegar a «desconecta».', fields: [['source', 'Variable observada', 'nivel']], num: [['on', 'Umbral que conecta'], ['off', 'Umbral que desconecta']] },
    noise:      { label: 'Ruido', help: 'Valor aleatorio reproducible en ±amplitud (misma semilla = misma secuencia).', fields: [['amp', 'Amplitud', '0.5']] }
  };
  var FAULT_KINDS = { stuck: 'Sensor clavado en un valor', offset: 'Sensor con desvío (suma un valor)', param: 'Perturbación: cambia un parámetro', inputForce: 'Forzar una entrada del modelo (ej.: bomba que no responde)' };
  var DEST = { X1: 'X1 (entrada digital 1)', X2: 'X2 (entrada digital 2)', AI0: 'AI0 (analógica 0–4095)' };
  var SRC = ['Y1', 'Y2', 'Y3', 'Y4', 'PWM1', 'PWM2', 'PWM3', 'PWM4'];

  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function blank(name) { return { kind: SP.KIND, version: SP.VERSION, name: name || 'Mi proceso', description: '', params: {}, units: {}, inputs: {}, states: [], elements: [], sensors: [], faults: [] }; }
  function norm(d) { d = d || blank(); ['params', 'units', 'inputs'].forEach(function (k) { if (!d[k] || typeof d[k] !== 'object' || Array.isArray(d[k])) d[k] = {}; }); ['states', 'elements', 'sensors', 'faults'].forEach(function (k) { if (!Array.isArray(d[k])) d[k] = []; }); d.kind = SP.KIND; d.version = SP.VERSION; return d; }
  function idents(src) { var out = [], re = /[A-Za-z_][A-Za-z0-9_]*/g, m; src = String(src == null ? '' : src); while ((m = re.exec(src))) { var nx = src.slice(re.lastIndex).replace(/^\s+/, '')[0]; if (nx !== '(') out.push(m[0]); } return out; }
  function formulas(d) {                                   // todas las fórmulas del borrador: [{where, key, src}]
    var out = []; d.elements.forEach(function (e, i) { (TYPE_INFO[e.type] ? TYPE_INFO[e.type].fields : []).forEach(function (f) { out.push({ kind: 'el', i: i, key: f[0], src: e[f[0]], where: 'estado «' + e.state + '», ' + f[1] }); }); });
    d.sensors.forEach(function (s, i) { out.push({ kind: 'se', i: i, key: 'expr', src: s.expr, where: 'sensor «' + s.id + '»' }); }); return out;
  }
  function names(d) { var n = {}; Object.keys(d.params).forEach(function (k) { n[k] = 'parámetro'; }); Object.keys(d.inputs).forEach(function (k) { n[k] = 'entrada'; }); d.states.forEach(function (s) { n[s.id] = 'estado'; }); return n; }
  function available(d) { var n = names(d); return Object.keys(n).map(function (k) { return { name: k, kind: n[k] }; }).concat([{ name: 'time', kind: 'tiempo (s)' }, { name: 'PI', kind: 'constante' }]); }
  /* ¿Dónde se usa un nombre? */
  function usage(d, name) {
    var u = []; formulas(d).forEach(function (f) { if (idents(f.src).indexOf(name) >= 0) u.push('fórmula de ' + f.where); });
    d.elements.forEach(function (e) { if (e.state === name) u.push('elemento del estado «' + name + '»'); });
    d.faults.forEach(function (f) { if (f.param === name || f.input === name || f.target === name) u.push('falla «' + f.id + '»'); });
    return u;
  }
  function renameInFormula(src, a, b) { return String(src == null ? '' : src).replace(/[A-Za-z_][A-Za-z0-9_]*/g, function (m, off, all) { if (m !== a) return m; var nx = all.slice(off + m.length).replace(/^\s+/, '')[0]; return nx === '(' ? m : b; }); }
  /* Renombrar con refactor (parámetros, entradas, estados, sensores). Devuelve { ok, error? }. */
  function rename(d, what, a, b) {
    if (!ID_RE.test(b) || /^(SYS_|time$|dt$|t$|PI$)/.test(b) || FN.test(b) || b === '__proto__' || b === 'constructor' || b === 'prototype') return { ok: false, error: 'nombre inválido o reservado («' + b + '»): use letras, números y _, sin empezar con número' };
    if (what === 'sensor') { if (d.sensors.some(function (s) { return s.id === b; })) return { ok: false, error: 'ya existe un sensor «' + b + '»' }; d.sensors.forEach(function (s) { if (s.id === a) s.id = b; }); d.faults.forEach(function (f) { if (f.target === a) f.target = b; }); return { ok: true }; }
    if (names(d)[b]) return { ok: false, error: 'el nombre «' + b + '» ya está en uso' };
    if (what === 'param') { d.params = renameKey(d.params, a, b); if (d.units[a] !== undefined) d.units = renameKey(d.units, a, b); d.faults.forEach(function (f) { if (f.param === a) f.param = b; }); }
    else if (what === 'input') { d.inputs = renameKey(d.inputs, a, b); d.faults.forEach(function (f) { if (f.input === a) f.input = b; }); }
    else if (what === 'state') { d.states.forEach(function (s) { if (s.id === a) s.id = b; }); d.elements.forEach(function (e) { if (e.state === a) e.state = b; }); }
    else return { ok: false, error: 'tipo desconocido' };
    formulas(d).forEach(function (f) { var tgt = f.kind === 'el' ? d.elements[f.i] : d.sensors[f.i]; if (typeof tgt[f.key] === 'string') tgt[f.key] = renameInFormula(tgt[f.key], a, b); }); return { ok: true };
  }
  function renameKey(o, a, b) { var r = {}; Object.keys(o).forEach(function (k) { r[k === a ? b : k] = o[k]; }); return r; }       // conserva el ORDEN de las claves
  function uniqueName(d, base) { var n = names(d), i = 1, s = base; while (n[s]) { i++; s = base + i; } return s; }
  function addParam(d, name, value, unit) { name = name || uniqueName(d, 'p'); d.params[name] = isFinite(+value) ? +value : 0; if (unit) d.units[name] = unit; return name; }
  function addInput(d, alias, src) { alias = alias || uniqueName(d, 'entrada'); d.inputs[alias] = src || 'Y1'; return alias; }
  function addState(d, id, init, unit) { id = id || uniqueName(d, 'estado'); d.states.push({ id: id, init: isFinite(+init) ? +init : 0, min: 0, max: 100, unit: unit || '' }); return id; }
  function setElement(d, state, type) {
    d.elements = d.elements.filter(function (e) { return e.state !== state; }); if (!type || !TYPE_INFO[type]) return null;
    var el = { id: 'e_' + state, type: type, state: state }, T = TYPE_INFO[type]; T.fields.forEach(function (f) { el[f[0]] = f[2]; }); (T.num || []).forEach(function (f, i) { el[f[0]] = i ? 40 : 60; }); if (type === 'noise') el.seed = 1; d.elements.push(el); return el;
  }
  function removeState(d, id) { d.states = d.states.filter(function (s) { return s.id !== id; }); d.elements = d.elements.filter(function (e) { return e.state !== id; }); }
  function addSensor(d, to) { var id = 's' + (d.sensors.length + 1); while (d.sensors.some(function (s) { return s.id === id; })) id += 'x'; var used = {}; d.sensors.forEach(function (s) { used[s.to] = 1; }); to = to || ['AI0', 'X1', 'X2'].filter(function (k) { return !used[k]; })[0] || 'AI0'; d.sensors.push({ id: id, to: to, expr: '0' }); return id; }
  function addFault(d, kind) { var id = 'falla' + (d.faults.length + 1); while (d.faults.some(function (f) { return f.id === id; })) id += 'x'; var f = { id: id, label: 'Nueva falla simulada', kind: kind || 'stuck', value: 0 };
    if (f.kind === 'stuck' || f.kind === 'offset') f.target = (d.sensors[0] || {}).id; else if (f.kind === 'param') f.param = Object.keys(d.params)[0]; else f.input = Object.keys(d.inputs)[0]; d.faults.push(f); return id; }
  /* Comprobación inmediata de UNA fórmula (para el campo): { ok, err } y nombres no declarados. */
  function checkFormula(d, src) {
    src = String(src == null ? '' : src); if (!src.trim()) return { ok: false, err: 'falta la fórmula' }; var c = X.compile(src); if (!c.ok) return { ok: false, err: c.err };
    var n = names(d), bad = (c.refs || []).filter(function (r) { return !n[r] && !/^(time|dt|t|PI)$/.test(r); }); return bad.length ? { ok: false, err: 'no está declarado: ' + bad.join(', ') } : { ok: true };
  }
  function check(d) { return SP.validate(clone(d)); }

  /* ── vista previa de señales: ejecuta el modelo en un motor AISLADO (sin tocar el PLC simulado ni el motor real) ──
     o = { seconds (1–300), inputs:{alias:valor}, schedule:[{t, input, value}], faults:[ids], params:{nombre:valor} } → { ok, t[], series:{nombre:[…]}, units{}, stoppedAt?, errors? } */
  function preview(d, o) {
    o = o || {}; var SS = { inputs: [false, false], analog: [0], outputs: [false, false, false, false], pwmValues: [0, 0, 0, 0], inputOwner: {} };
    var eng = SP.create({ state: SS }), r = eng.load(JSON.stringify(d)); if (!r.ok) return { ok: false, errors: r.errors };
    eng.reset(); eng.start(); eng.pause && eng.pause();   /* RC3: motor AISLADO — los sensores se aplican al iniciar (cargar ya no toma posesión de entradas) */
    var secs = Math.min(300, Math.max(1, +o.seconds || 30)), n = Math.round(secs / SP.DT), every = Math.max(1, Math.floor(n / 400)), sch = (o.schedule || []).slice().sort(function (a, b) { return a.t - b.t; }), si = 0;
    function setIn(alias, v) { var src = (r.model.inputs || {})[alias]; if (!src) return; if (src[0] === 'Y') SS.outputs[+src[1] - 1] = +v >= 0.5; else SS.pwmValues[+src[3] - 1] = Math.round(Math.min(1, Math.max(0, +v)) * 4095); }
    Object.keys(o.inputs || {}).forEach(function (k) { setIn(k, o.inputs[k]); }); (o.faults || []).forEach(function (f) { eng.setFault(f, true); }); Object.keys(o.params || {}).forEach(function (k) { eng.setParam(k, +o.params[k]); });
    var out = { ok: true, t: [], series: {}, units: {} }; d.states.forEach(function (s) { out.series[s.id] = []; out.units[s.id] = s.unit || ''; }); r.model.sensors.forEach(function (s) { out.series['→' + s.to] = []; out.units['→' + s.to] = s.to === 'AI0' ? 'cuentas' : '0/1'; });
    function sample(i) { out.t.push(+(i * SP.DT).toFixed(3)); var tr = eng.truth(); Object.keys(tr).forEach(function (k) { out.series[k].push(tr[k]); }); r.model.sensors.forEach(function (s) { out.series['→' + s.to].push(s.to === 'AI0' ? SS.analog[0] : (SS.inputs[+s.to[1] - 1] ? 1 : 0)); }); }
    sample(0);
    for (var i = 1; i <= n; i++) {
      while (si < sch.length && sch[si].t <= (i - 1) * SP.DT) { setIn(sch[si].input, sch[si].value); si++; }
      if (!eng.stepOnce()) { out.stoppedAt = +(i * SP.DT).toFixed(2); out.errors = [eng.status().lastError || 'el modelo se detuvo por error numérico']; break; }
      if (i % every === 0 || i === n) sample(i);
    }
    return out;
  }

  /* ───────────────────────── interfaz ───────────────────────── */
  function h(tag, a, kids) { var e = document.createElement(tag); a = a || {}; Object.keys(a).forEach(function (k) { var v = a[k]; if (v === undefined || v === null || v === false) return; if (k === 'text') e.textContent = v; else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v); else e.setAttribute(k, v === true ? '' : v); }); (kids || []).forEach(function (c) { if (c) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); }); return e; }
  function svgEl(tag, a) { var e = document.createElementNS('http://www.w3.org/2000/svg', tag); Object.keys(a || {}).forEach(function (k) { e.setAttribute(k, a[k]); }); return e; }
  var COLORS = ['#2f81f7', '#e5534b', '#3fb950', '#d29922', '#a371f7', '#39c5cf', '#db61a2', '#8b949e'];

  function mount(o) {
    var host = o.root, onChange = o.onChange || function () {}, D = norm(o.model ? clone(o.model) : blank()), A = {}, pvSel = null, pvIn = {}, pvSecs = 30, pvFaults = {}, pvTimer = 0, sched = { on: false, t: 5, input: '', value: 1 };
    host.textContent = '';
    var msg = h('p', { id: 'ed-status', 'class': 'note', role: 'status', 'aria-live': 'polite' }), body = h('div', { id: 'ed-body' }), pv = h('div', { id: 'ed-preview' });
    function changed(structural) { A.status(); onChange(clone(D)); if (structural) draw(); schedulePreview(); }
    function sec(title, id, hint, kids) { return h('fieldset', { id: id, 'class': 'ed-sec' }, [h('legend', { text: title }), hint ? h('p', { 'class': 'ed-hint', text: hint }) : null].concat(kids)); }
    function inp(a, onset) { var i = h('input', a); i.addEventListener('input', function () { onset(i.value, i); }); return i; }
    function btn(label, fn, id, cls) { return h('button', { type: 'button', id: id, 'class': cls || '', onclick: fn, text: label }); }
    function lab(text, el, id) { return h('label', { 'class': 'ed-f' }, [h('span', { text: text }), el]); }
    function selectOf(opts, val, onset, id, label) { var s = h('select', { id: id, 'aria-label': label }, opts.map(function (p) { return h('option', { value: p[0], text: p[1], selected: p[0] === val ? true : null }); })); s.addEventListener('change', function () { onset(s.value); }); return s; }
    function remove(what, name, fn) { var u = usage(D, name); if (u.length && !window.confirm('«' + name + '» se usa en: ' + u.join('; ') + '. Si lo elimina, el modelo quedará con errores hasta corregirlo. ¿Eliminar de todos modos?')) return; fn(); changed(true); }
    function renameField(what, name, label) {
      var i = h('input', { type: 'text', value: name, size: 12, 'aria-label': label, 'class': 'ed-id' });
      var done = false;      // el redibujado quita el campo: el navegador puede disparar un segundo «change» por el desenfoque; se ignora
      i.addEventListener('change', function () { if (done || !i.isConnected) return; var nv = i.value.trim(); if (nv === name) return; var r = rename(D, what, name, nv); if (!r.ok) { say(r.error, true); i.value = name; return; } done = true; changed(true); }); return i;
    }
    function say(t, bad) { msg.textContent = t; msg.className = 'note' + (bad ? ' bad' : ''); }
    function formulaField(label, getv, setv, hint, kind, idx, key) {
      var i = h('input', { type: 'text', value: getv() == null ? '' : getv(), size: 34, spellcheck: 'false', 'aria-label': label, 'class': 'ed-fx', 'data-key': key }), fb = h('span', { 'class': 'ed-fb', role: 'status' });
      function chk() { var r = checkFormula(D, i.value); fb.textContent = r.ok ? ' ✓' : ' ✗ ' + r.err; fb.className = 'ed-fb ' + (r.ok ? 'okc' : 'bad'); i.setAttribute('aria-invalid', r.ok ? 'false' : 'true'); }
      i.addEventListener('input', function () { setv(i.value); chk(); changed(false); }); chk();
      return h('div', { 'class': 'ed-row' }, [h('label', { 'class': 'ed-f' }, [h('span', { text: label }), i]), fb, hint ? h('small', { text: ' ej.: ' + hint }) : null]);
    }
    function vars() { return h('div', { id: 'ed-vars', 'class': 'ed-row' }, [h('small', { text: 'Variables disponibles para las fórmulas: ' })].concat(available(D).map(function (v) { return h('code', { title: v.kind, text: v.name + ' ' }); })).concat([h('small', { text: ' · funciones: abs min max clamp sqrt pow if(…)' })])); }

    function draw() {
      body.textContent = '';
      // 1 General
      body.appendChild(sec('1 · General', 'ed-general', 'Nombre y descripción del proceso. Se guardan dentro del proyecto.', [
        lab('Nombre', inp({ type: 'text', id: 'ed-name', value: D.name, size: 30, maxlength: 40 }, function (v) { D.name = v; changed(false); })),
        lab('Descripción', inp({ type: 'text', id: 'ed-desc', value: D.description || '', size: 50, maxlength: 200 }, function (v) { D.description = v; changed(false); }))]));
      // 2 Parámetros
      var pk = Object.keys(D.params), prow = pk.map(function (k) {
        return h('div', { 'class': 'ed-row', 'data-param': k }, [renameField('param', k, 'Nombre del parámetro'), inp({ type: 'number', step: 'any', value: D.params[k], size: 8, 'aria-label': 'Valor de ' + k, 'class': 'ed-pv' }, function (v) { if (isFinite(parseFloat(v))) { D.params[k] = parseFloat(v); changed(false); } }),
          inp({ type: 'text', value: D.units[k] || '', size: 6, maxlength: 8, placeholder: 'unidad', 'aria-label': 'Unidad de ' + k }, function (v) { if (v) D.units[k] = v; else delete D.units[k]; changed(false); }), btn('Eliminar', function () { remove('param', k, function () { delete D.params[k]; delete D.units[k]; }); }, null, 'ed-del')]);
      });
      body.appendChild(sec('2 · Parámetros', 'ed-params', 'Constantes del proceso (caudal, ganancia, tiempo…). Pueden cambiarse mientras corre y usarse en perturbaciones.', prow.concat([btn('+ Agregar parámetro', function () { addParam(D); changed(true); }, 'ed-add-param')])));
      // 3 Entradas
      var ik = Object.keys(D.inputs), irow = ik.map(function (k) {
        return h('div', { 'class': 'ed-row', 'data-input': k }, [renameField('input', k, 'Alias de la entrada'), h('span', { text: ' lee la salida del PLC ' }), selectOf(SRC.map(function (s) { return [s, s.indexOf('PWM') === 0 ? s + ' (0–100 %)' : s + ' (0/1)']; }), D.inputs[k], function (v) { D.inputs[k] = v; changed(false); }, null, 'Salida del PLC para ' + k), btn('Eliminar', function () { remove('input', k, function () { delete D.inputs[k]; }); }, null, 'ed-del')]);
      });
      body.appendChild(sec('3 · Entradas del modelo (salidas del PLC)', 'ed-inputs', 'El modelo solo LEE salidas del PLC (Y1–Y4, PWM1–PWM4); nunca las escribe. Elija un alias fácil (bomba, calefactor…).', irow.concat([btn('+ Agregar entrada', function () { addInput(D); changed(true); }, 'ed-add-input')])));
      // 4 Estados y elementos
      var srows = D.states.map(function (s, si) {
        var el = D.elements.filter(function (e) { return e.state === s.id; })[0], card = h('div', { 'class': 'ed-card', 'data-state': s.id });
        card.appendChild(h('div', { 'class': 'ed-row' }, [h('strong', { text: 'Estado ' }), renameField('state', s.id, 'Nombre del estado'),
          lab('inicial', inp({ type: 'number', step: 'any', value: s.init, size: 7, 'class': 'ed-init' }, function (v) { if (isFinite(parseFloat(v))) { s.init = parseFloat(v); changed(false); } })),
          lab('mín', inp({ type: 'number', step: 'any', value: s.min, size: 7 }, function (v) { if (isFinite(parseFloat(v))) { s.min = parseFloat(v); changed(false); } })), lab('máx', inp({ type: 'number', step: 'any', value: s.max, size: 7 }, function (v) { if (isFinite(parseFloat(v))) { s.max = parseFloat(v); changed(false); } })),
          lab('unidad', inp({ type: 'text', value: s.unit || '', size: 5, maxlength: 8 }, function (v) { s.unit = v; changed(false); })), btn('Eliminar', function () { remove('state', s.id, function () { removeState(D, s.id); }); }, null, 'ed-del')]));
        card.appendChild(h('div', { 'class': 'ed-row' }, [h('label', { 'for': 'ed-t-' + si, text: 'Cómo cambia: ' }), selectOf([['', '(constante: no cambia)']].concat(Object.keys(TYPE_INFO).map(function (t) { return [t, TYPE_INFO[t].label]; })), el ? el.type : '', function (v) { setElement(D, s.id, v); changed(true); }, 'ed-t-' + si, 'Tipo de elemento de ' + s.id)]));
        if (el) {
          var T = TYPE_INFO[el.type]; card.appendChild(h('p', { 'class': 'ed-hint', text: T.help }));
          T.fields.forEach(function (f) { card.appendChild(formulaField(f[1], function () { return el[f[0]]; }, function (v) { el[f[0]] = v; }, f[2], 'el', si, f[0])); });
          (T.num || []).forEach(function (f) { card.appendChild(lab(f[1], inp({ type: 'number', step: 'any', value: el[f[0]], size: 8, 'data-key': f[0] }, function (v) { if (isFinite(parseFloat(v))) { el[f[0]] = parseFloat(v); changed(false); } }))); });
          if (el.type === 'hysteresis') card.appendChild(h('label', null, [h('input', { type: 'checkbox', checked: el.invert ? true : null, onchange: function (e) { el.invert = e.target.checked; changed(false); } }), ' Invertida (conecta por debajo del umbral)']));
          if (el.type === 'noise') card.appendChild(lab('Semilla', inp({ type: 'number', step: 1, value: el.seed || 1, size: 6 }, function (v) { el.seed = Math.floor(+v) || 1; changed(false); })));
        }
        return card;
      });
      body.appendChild(sec('4 · Estados y cómo cambian', 'ed-states', 'Cada estado es una magnitud física (nivel, temperatura, posición…) con valor inicial y límites; elija cómo evoluciona.', srows.concat([btn('+ Agregar estado', function () { addState(D); changed(true); }, 'ed-add-state')])));
      body.appendChild(vars());
      // 5 Sensores y vínculos de E/S
      var serows = D.sensors.map(function (s, i) {
        return h('div', { 'class': 'ed-card', 'data-sensor': s.id }, [h('div', { 'class': 'ed-row' }, [h('strong', { text: 'Sensor ' }), renameField('sensor', s.id, 'Nombre del sensor'), h('span', { text: ' → entrada del PLC ' }),
          selectOf(Object.keys(DEST).map(function (k) { return [k, DEST[k]]; }), s.to, function (v) { s.to = v; changed(true); }, null, 'Entrada del PLC del sensor ' + s.id), btn('Eliminar', function () { remove('sensor', s.id, function () { D.sensors.splice(i, 1); D.faults = D.faults.filter(function (f) { return f.target !== s.id; }); }); }, null, 'ed-del')]),
          formulaField(s.to === 'AI0' ? 'Valor (0–4095 cuentas)' : 'Valor (≥ 0,5 = ON)', function () { return s.expr; }, function (v) { s.expr = v; }, s.to === 'AI0' ? 'nivel*40.95' : 'nivel >= 80', 'se', i, 'expr')]);
      });
      body.appendChild(sec('5 · Sensores (el modelo escribe entradas del PLC)', 'ed-sensors', 'Cada sensor vincula una variable del modelo con una entrada física del PLC simulado: X1, X2 (digitales) o AI0 (analógica de 12 bits).', serows.concat([btn('+ Agregar sensor', function () { addSensor(D); changed(true); }, 'ed-add-sensor')])));
      // 6 Fallas y perturbaciones
      var ferows = D.faults.map(function (f, i) {
        var tgt = null; if (f.kind === 'stuck' || f.kind === 'offset') tgt = selectOf(D.sensors.map(function (s) { return [s.id, s.id]; }), f.target, function (v) { f.target = v; changed(false); }, null, 'Sensor afectado');
        else if (f.kind === 'param') tgt = selectOf(Object.keys(D.params).map(function (k) { return [k, k]; }), f.param, function (v) { f.param = v; changed(false); }, null, 'Parámetro afectado'); else tgt = selectOf(Object.keys(D.inputs).map(function (k) { return [k, k]; }), f.input, function (v) { f.input = v; changed(false); }, null, 'Entrada afectada');
        return h('div', { 'class': 'ed-card', 'data-fault': f.id }, [h('div', { 'class': 'ed-row' }, [h('strong', { text: 'Falla simulada ' }), lab('texto', inp({ type: 'text', value: f.label || '', size: 28, maxlength: 60 }, function (v) { f.label = v; changed(false); })),
          selectOf(Object.keys(FAULT_KINDS).map(function (k) { return [k, FAULT_KINDS[k]]; }), f.kind, function (v) { f.kind = v; delete f.target; delete f.param; delete f.input; if (v === 'stuck' || v === 'offset') f.target = (D.sensors[0] || {}).id; else if (v === 'param') f.param = Object.keys(D.params)[0]; else f.input = Object.keys(D.inputs)[0]; changed(true); }, null, 'Tipo de falla'),
          tgt, lab('valor', inp({ type: 'number', step: 'any', value: f.value, size: 8 }, function (v) { if (isFinite(parseFloat(v))) { f.value = parseFloat(v); changed(false); } })), btn('Eliminar', function () { D.faults.splice(i, 1); changed(true); }, null, 'ed-del')])]);
      });
      body.appendChild(sec('6 · Fallas y perturbaciones SIMULADAS', 'ed-faults', 'Se activan a mano durante la simulación y siempre se rotulan como SIMULADAS. El diagnóstico no las recibe: solo ve las señales que el PLC observa.', ferows.concat([btn('+ Agregar falla o perturbación', function () { addFault(D); changed(true); }, 'ed-add-fault')])));
      drawPreviewControls();
    }
    // 7 Vista previa
    function drawPreviewControls() {
      pv.textContent = ''; var keys = Object.keys(D.inputs), all = []; D.states.forEach(function (s) { all.push(s.id); }); D.sensors.forEach(function (s) { all.push('→' + s.to); }); if (!pvSel) pvSel = {}; all.forEach(function (k, i) { if (pvSel[k] === undefined) pvSel[k] = i < 3; });
      var ctl = h('div', { 'class': 'ed-row' }, [h('strong', { text: 'Con las entradas: ' })]);
      keys.forEach(function (k) { var pwm = D.inputs[k].indexOf('PWM') === 0, c = h('input', { type: pwm ? 'range' : 'checkbox', min: 0, max: 1, step: 0.05, id: 'ed-pi-' + k, 'aria-label': 'Valor de prueba de ' + k, checked: !pwm && pvIn[k] ? true : null, value: pvIn[k] || 0 }); c.addEventListener('input', function () { pvIn[k] = pwm ? +c.value : (c.checked ? 1 : 0); schedulePreview(); }); ctl.appendChild(h('label', null, [k + ' ', c, ' '])); });
      ctl.appendChild(lab('duración (s)', selectOf([[10, '10'], [30, '30'], [60, '60'], [120, '120'], [300, '300']], pvSecs, function (v) { pvSecs = +v; schedulePreview(); }, 'ed-pv-secs', 'Duración de la vista previa')));
      pv.appendChild(sec('7 · Vista previa de señales', 'ed-pv', 'Simula el modelo sin tocar el PLC simulado: elija el valor de las entradas, active fallas y mire cómo responden las señales.', [ctl]));
      var sel = h('div', { 'class': 'ed-row' }, [h('small', { text: 'Señales: ' })]); all.forEach(function (k, i) { var c = h('input', { type: 'checkbox', checked: pvSel[k] ? true : null }); c.addEventListener('change', function () { pvSel[k] = c.checked; schedulePreview(); }); sel.appendChild(h('label', { style: 'color:' + COLORS[i % COLORS.length] }, [c, ' ' + k + ' '])); }); pv.firstChild.appendChild(sel);
      if (D.faults.length) { var fr = h('div', { 'class': 'ed-row' }, [h('small', { text: 'Fallas SIMULADAS en la vista previa: ' })]); D.faults.forEach(function (f) { var c = h('input', { type: 'checkbox', checked: pvFaults[f.id] ? true : null }); c.addEventListener('change', function () { pvFaults[f.id] = c.checked; schedulePreview(); }); fr.appendChild(h('label', null, [c, ' ' + (f.label || f.id) + ' '])); }); pv.firstChild.appendChild(fr); }
      if (keys.length) { var sc = h('div', { 'class': 'ed-row' }, [h('label', null, [h('input', { type: 'checkbox', id: 'ed-sch-on', checked: sched.on ? true : null, onchange: function (e) { sched.on = e.target.checked; schedulePreview(); } }), ' Cambiar una entrada a los ']), inp({ type: 'number', min: 0, step: 1, value: sched.t, size: 4, 'aria-label': 'Segundo del cambio' }, function (v) { sched.t = +v || 0; schedulePreview(); }), h('span', { text: ' s: ' }),
        selectOf(keys.map(function (k) { return [k, k]; }), sched.input || keys[0], function (v) { sched.input = v; schedulePreview(); }, 'ed-sch-in', 'Entrada que cambia'), h('span', { text: ' pasa a ' }), inp({ type: 'number', min: 0, max: 1, step: 0.05, value: sched.value, size: 4, 'aria-label': 'Nuevo valor' }, function (v) { sched.value = +v; schedulePreview(); })]); pv.firstChild.appendChild(sc); }
      pv.firstChild.appendChild(h('div', { id: 'ed-chart', role: 'img', 'aria-label': 'Gráfico de las señales del modelo' })); pv.firstChild.appendChild(h('div', { id: 'ed-pv-msg', 'class': 'note', role: 'status' }));
    }
    function schedulePreview() { clearTimeout(pvTimer); pvTimer = setTimeout(runPreview, 200); }
    function runPreview() {
      var ch = host.querySelector('#ed-chart'), pm = host.querySelector('#ed-pv-msg'); if (!ch) return; ch.textContent = '';
      var c = check(D); if (!c.ok) { pm.textContent = 'Corrija los errores del modelo para ver la vista previa.'; pm.className = 'note bad'; return; }
      var ins = {}; Object.keys(D.inputs).forEach(function (k) { ins[k] = pvIn[k] || 0; });
      var r = preview(D, { seconds: pvSecs, inputs: ins, faults: Object.keys(pvFaults).filter(function (k) { return pvFaults[k]; }), schedule: sched.on && sched.input !== '' || (sched.on && Object.keys(D.inputs)[0]) ? [{ t: sched.t, input: sched.input || Object.keys(D.inputs)[0], value: sched.value }] : [] });
      if (!r.ok) { pm.textContent = (r.errors || ['error']).join('; '); pm.className = 'note bad'; return; }
      pm.textContent = 'Vista previa de ' + pvSecs + ' s de tiempo simulado' + (r.stoppedAt ? ' — SE DETUVO a los ' + r.stoppedAt + ' s: ' + r.errors[0] : '') + '. No modifica el PLC simulado.'; pm.className = 'note' + (r.stoppedAt ? ' bad' : '');
      var W = 640, H = 220, L = 46, B = 24, svg = svgEl('svg', { viewBox: '0 0 ' + W + ' ' + H, width: '100%', role: 'presentation' }), names2 = Object.keys(r.series).filter(function (k) { return pvSel[k]; }), mn = Infinity, mx = -Infinity;
      names2.forEach(function (k) { r.series[k].forEach(function (v) { if (v < mn) mn = v; if (v > mx) mx = v; }); }); if (!names2.length) { pm.textContent += ' Elija al menos una señal.'; return; } if (mn === mx) { mn -= 1; mx += 1; }
      var tmax = r.t[r.t.length - 1] || 1; svg.appendChild(svgEl('rect', { x: L, y: 4, width: W - L - 6, height: H - B - 4, fill: 'none', stroke: 'currentColor', 'stroke-opacity': '.35' }));
      [0, 0.5, 1].forEach(function (f) { var y = 4 + (H - B - 4) * (1 - f), t = svgEl('text', { x: 4, y: y + 4, 'font-size': 10, fill: 'currentColor' }); t.textContent = (mn + (mx - mn) * f).toPrecision(3); svg.appendChild(t); });
      [0, 0.5, 1].forEach(function (f) { var t = svgEl('text', { x: L + (W - L - 6) * f - (f === 1 ? 24 : 0), y: H - 8, 'font-size': 10, fill: 'currentColor' }); t.textContent = (tmax * f).toFixed(0) + ' s'; svg.appendChild(t); });
      names2.forEach(function (k, ci) { var pts = r.series[k].map(function (v, i) { return (L + (W - L - 6) * r.t[i] / tmax).toFixed(1) + ',' + (4 + (H - B - 4) * (1 - (v - mn) / (mx - mn))).toFixed(1); }).join(' '); svg.appendChild(svgEl('polyline', { points: pts, fill: 'none', stroke: COLORS[Object.keys(r.series).indexOf(k) % COLORS.length], 'stroke-width': 1.6, 'data-series': k })); });
      ch.appendChild(svg); A.lastPreview = r;
    }
    A.status = function () { var c = check(D); msg.textContent = c.ok ? 'Modelo válido: ' + c.model.states.length + ' estados, ' + c.model.elements.length + ' elementos, ' + c.model.sensors.length + ' sensores, ' + c.model.faults.length + ' fallas' + (c.warnings.length ? ' · Aviso: ' + c.warnings.join('; ') : '') + '.' : 'Corrija: ' + c.errors.join(' · '); msg.className = 'note' + (c.ok ? '' : ' bad'); return c; };
    A.model = function () { return clone(D); }; A.set = function (m) { D = norm(clone(m)); pvSel = null; pvIn = {}; pvFaults = {}; draw(); A.status(); runPreview(); }; A.check = function () { return check(D); }; A.preview = runPreview; A.draw = draw;
    host.appendChild(h('p', { 'class': 'note', text: 'Editor visual: complete los formularios en orden. No necesita escribir JSON (queda disponible como «modo avanzado» más abajo). Las fórmulas se validan al escribir.' })); host.appendChild(msg); host.appendChild(body); host.appendChild(pv);
    draw(); A.status(); runPreview(); return A;
  }
  return { blank: blank, norm: norm, TYPE_INFO: TYPE_INFO, FAULT_KINDS: FAULT_KINDS, usage: usage, rename: rename, renameInFormula: renameInFormula, available: available, addParam: addParam, addInput: addInput, addState: addState, setElement: setElement, removeState: removeState, addSensor: addSensor, addFault: addFault, checkFormula: checkFormula, check: check, preview: preview, idents: idents, formulas: formulas, mount: mount };
}));
