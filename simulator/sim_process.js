/* PLC-CORE-MDE — Motor de simulación de procesos declarativo (E9.5-C). SOLO SIMULADOR WEB: no es firmware, no entra en firmware/data.
 *
 * Qué hace: cierra el lazo entre el PLC SIMULADO (el único runtime existente) y un modelo físico descrito en JSON, en este orden fijo por ciclo:
 *     leer entradas del PLC → scan del PLC (runtime único) → SALIDAS del PLC → paso(s) del modelo → SENSORES (entradas del PLC) → próximo scan.
 * Luego TAGs/HMI/alarmas/tendencias/diagnóstico leen las señales OBSERVABLES (entradas, salidas, analógica) como siempre: no hay atajos.
 *
 * Reglas:
 *   · DETERMINISTA: paso fijo de 10 ms por scan (reloj virtual). El resultado no depende de la frecuencia de refresco de la pantalla ni de la hora real.
 *     La velocidad N× ejecuta N pasos por scan; la velocidad <1 ejecuta un paso cada 1/N scans.
 *   · NUNCA escribe salidas del PLC: solo LEE Y1..Y4/PWM1..PWM4 y ESCRIBE sensores en entradas físicas del simulador (X1, X2, AI0). Esas entradas pasan a ser del MODELO
 *     (propiedad de entradas: el panel manual queda bloqueado mientras el modelo las gobierna).
 *   · Sin eval/new Function: las fórmulas usan el evaluador seguro HmiExpr (lista cerrada de funciones, límites de nodos). Sin acceso a red, DOM ni almacenamiento.
 *   · Las FALLAS SIMULADAS son opciones del modelo, siempre rotuladas como simuladas; nunca se confunden con fallas reales y el diagnóstico NO las recibe: solo ve señales observadas.
 *   · Un valor no finito/ indefinido NO se propaga: se conserva el último, se cuenta y, tras 3 pasos seguidos, el motor se DETIENE con mensaje (error numérico).
 * UMD: navegador (window.SimProcess) y Node (pruebas con un SimState y un HmiExpr inyectados).
 */
(function (root, factory) {
  var X = (typeof module !== 'undefined' && module.exports) ? require('../js/hmi/hmi_expr.js') : root.HmiExpr;
  if (typeof module !== 'undefined' && module.exports) module.exports = factory(X);
  else root.SimProcess = factory(X);
}(typeof self !== 'undefined' ? self : this, function (X) {
  'use strict';

  var KIND = 'plc-core-mde.sim.model', VERSION = 1, DT = 0.01;                        // paso FIJO: 10 ms (= período de scan del runtime)
  var LIM = { PARAMS: 32, STATES: 32, ELEMENTS: 48, SENSORS: 8, PUBLISH: 8, FAULTS: 16, EXPR: 240, NAME: 40, TEXT: 200, DELAY_STEPS: 6000, MAX_SUBSTEPS: 200, BYTES: 65536, NODES: 4000, BAD_STEPS: 3 };
  var ID_RE = /^[A-Za-z_][A-Za-z0-9_]{0,23}$/, BAD = { '__proto__': 1, 'constructor': 1, 'prototype': 1 };
  var RESERVED = /^(SYS_|time$|dt$|t$|PI$)/;
  var INPUT_SRC = /^(Y[1-4]|PWM[1-4])$/, SENSOR_DST = /^(X[1-2]|AI0)$/;
  var TYPES = { integrator: ['state', 'rate'], lag: ['state', 'target', 'tau'], ramp: ['state', 'target', 'rate'], delay: ['state', 'source', 'time'], calc: ['state', 'expr'], hysteresis: ['state', 'source', 'on', 'off'], noise: ['state', 'amp'] };
  var ALGEBRAIC = { calc: 1, hysteresis: 1, noise: 1 };

  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function isN(v) { return typeof v === 'number' && isFinite(v); }
  function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

  /* ── validación (sin efectos) → { ok, errors[], warnings[], model } ── */
  function validate(raw) {
    var E = [], W = [], nodes = 0;
    function er(m) { E.push(m); }
    if (typeof raw === 'string') { if (raw.length > LIM.BYTES) return { ok: false, errors: ['modelo demasiado grande (máx. ' + LIM.BYTES + ' caracteres)'], warnings: [] }; try { raw = JSON.parse(raw); } catch (e) { return { ok: false, errors: ['JSON inválido'], warnings: [] }; } }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, errors: ['el modelo debe ser un objeto'], warnings: [] };
    (function scan(v, d) { if (d > 12) { er('anidamiento excesivo'); return; } if (v && typeof v === 'object') Object.keys(v).forEach(function (k) { if (BAD[k]) er('clave no permitida «' + k + '»'); else scan(v[k], d + 1); }); }(raw, 0));
    if (raw.kind !== KIND || raw.version !== VERSION) er('formato no reconocido (se esperaba ' + KIND + ' versión ' + VERSION + ')');
    if (E.length) return { ok: false, errors: E.slice(0, 6), warnings: [] };
    var M = { kind: KIND, version: VERSION, name: String(raw.name || 'Modelo').slice(0, LIM.NAME), description: String(raw.description || '').slice(0, LIM.TEXT), params: {}, inputs: {}, states: [], elements: [], sensors: [], faults: [] };
    [['params', LIM.PARAMS], ['states', LIM.STATES], ['elements', LIM.ELEMENTS], ['sensors', LIM.SENSORS], ['publish', LIM.PUBLISH], ['faults', LIM.FAULTS]].forEach(function (q) { var c = raw[q[0]]; if (c && typeof c === 'object' && (Array.isArray(c) ? c.length : Object.keys(c).length) > q[1]) er('demasiados elementos en «' + q[0] + '» (máx. ' + q[1] + ')'); });
    if (E.length) return { ok: false, errors: E.slice(0, 6), warnings: [] };
    var names = {};                                                        // nombres de variables visibles para las fórmulas
    function declare(n, what) { if (!ID_RE.test(n) || RESERVED.test(n) || BAD[n]) { er(what + ' «' + String(n).slice(0, 30) + '»: nombre inválido o reservado'); return false; } if (names[n]) { er(what + ' «' + n + '»: nombre repetido'); return false; } names[n] = what; return true; }
    var P = raw.params || {}; if (typeof P !== 'object' || Array.isArray(P)) { er('params debe ser un objeto'); P = {}; }
    Object.keys(P).slice(0, LIM.PARAMS + 1).forEach(function (k, i) { if (i >= LIM.PARAMS) { er('demasiados parámetros (máx. ' + LIM.PARAMS + ')'); return; } if (declare(k, 'parámetro')) { if (!isN(P[k])) er('parámetro «' + k + '» no es un número finito'); else M.params[k] = P[k]; } });
    var I = raw.inputs || {}; if (typeof I !== 'object' || Array.isArray(I)) { er('inputs debe ser un objeto {alias: "Y1"…}'); I = {}; }
    Object.keys(I).forEach(function (k) { if (declare(k, 'entrada')) { if (typeof I[k] !== 'string' || !INPUT_SRC.test(I[k])) er('entrada «' + k + '»: solo puede leer salidas del PLC Y1..Y4 o PWM1..PWM4'); else M.inputs[k] = I[k]; } });
    (Array.isArray(raw.states) ? raw.states : []).slice(0, LIM.STATES + 1).forEach(function (s, i) {
      if (i >= LIM.STATES) { er('demasiados estados (máx. ' + LIM.STATES + ')'); return; }
      if (!s || typeof s !== 'object' || !declare(s.id, 'estado')) return;
      var st = { id: s.id, init: isN(s.init) ? s.init : 0, min: isN(s.min) ? s.min : -1e9, max: isN(s.max) ? s.max : 1e9, unit: String(s.unit || '').slice(0, 8) };
      if (st.min > st.max) er('estado «' + s.id + '»: min > max'); if (st.init < st.min || st.init > st.max) { st.init = Math.min(Math.max(st.init, st.min), st.max); W.push('estado «' + s.id + '»: valor inicial ajustado a [min,max]'); } M.states.push(st);
    });
    var sv = {}; M.states.forEach(function (s) { sv[s.id] = 1; });
    function cx(src, where) {                                               // compila con el evaluador seguro y verifica que solo use nombres declarados
      if (typeof src === 'number' && isFinite(src)) src = String(src);
      if (typeof src !== 'string' || !src.length || src.length > LIM.EXPR) { er(where + ': fórmula ausente o demasiado larga (máx. ' + LIM.EXPR + ')'); return null; }
      var c = X.compile(src); if (!c.ok) { er(where + ': ' + c.err); return null; }
      nodes += c.nodes || 1; (c.refs || []).forEach(function (r) { if (!names[r] && !RESERVED.test(r)) er(where + ': usa «' + r + '», que no está declarado'); }); return c;
    }
    var used = {};
    (Array.isArray(raw.elements) ? raw.elements : []).slice(0, LIM.ELEMENTS + 1).forEach(function (el, i) {
      var w = 'elemento ' + (i + 1); if (i >= LIM.ELEMENTS) { er('demasiados elementos (máx. ' + LIM.ELEMENTS + ')'); return; }
      if (!el || typeof el !== 'object' || !own(TYPES, el.type)) { er(w + ': tipo desconocido (' + Object.keys(TYPES).join(', ') + ')'); return; }
      if (typeof el.state !== 'string' || !sv[el.state]) { er(w + ': «state» debe nombrar un estado declarado'); return; }
      if (used[el.state]) { er(w + ': el estado «' + el.state + '» ya lo calcula otro elemento'); return; } used[el.state] = 1;
      var o = { type: el.type, state: el.state, id: typeof el.id === 'string' ? el.id.slice(0, 24) : 'e' + (i + 1) };
      TYPES[el.type].forEach(function (f) { if (f === 'state') return; if (el.type === 'hysteresis' && (f === 'on' || f === 'off')) { if (!isN(el[f])) er(w + ': «' + f + '» debe ser un número'); else o[f] = el[f]; return; } o[f] = cx(el[f], w + ' (' + el.type + ') «' + f + '»'); o[f + '_src'] = el[f]; });
      if (el.type === 'noise') { o.seed = isN(el.seed) ? Math.floor(el.seed) : 1; }
      if (el.type === 'hysteresis') o.invert = !!el.invert;
      M.elements.push(o);
    });
    (Array.isArray(raw.sensors) ? raw.sensors : []).slice(0, LIM.SENSORS + 1).forEach(function (s, i) {
      var w = 'sensor ' + (i + 1); if (i >= LIM.SENSORS) { er('demasiados sensores (máx. ' + LIM.SENSORS + ')'); return; }
      if (!s || typeof s !== 'object' || typeof s.to !== 'string' || !SENSOR_DST.test(s.to)) { er(w + ': «to» debe ser X1, X2 o AI0 (entradas físicas del PLC simulado)'); return; }
      if (M.sensors.some(function (q) { return q.to === s.to; })) { er(w + ': la entrada ' + s.to + ' ya tiene otro sensor'); return; }
      M.sensors.push({ id: typeof s.id === 'string' && ID_RE.test(s.id) ? s.id : 's' + (i + 1), to: s.to, expr: cx(s.expr, w + ' «expr»'), expr_src: s.expr, kind: s.to === 'AI0' ? 'adc' : 'bool' });
    });
    /* RC3: «publish» expone estados del modelo como VARIABLES DE MODELO (MV:n) de SOLO LECTURA para SCADA/HMI del SIMULADOR. No son entradas del PLC ni mediciones:
       en el PLC físico no existen (el TAG queda «sin dato»). El diagnóstico NO debe basarse en ellas como si fueran señales observadas. */
    M.publish = [];
    (Array.isArray(raw.publish) ? raw.publish : []).slice(0, LIM.PUBLISH + 1).forEach(function (q, i) {
      var w = 'publish ' + (i + 1); if (i >= LIM.PUBLISH) { er('demasiadas variables publicadas (máx. ' + LIM.PUBLISH + ')'); return; }
      if (!q || typeof q !== 'object' || typeof q.state !== 'string' || !sv[q.state]) { er(w + ': «state» debe nombrar un estado declarado'); return; }
      M.publish.push({ state: q.state, label: String(q.label || q.state).slice(0, 40), unit: String(q.unit || '').slice(0, 8) });
    });
    var sid = {}; M.sensors.forEach(function (s) { sid[s.id] = 1; });
    (Array.isArray(raw.faults) ? raw.faults : []).slice(0, LIM.FAULTS + 1).forEach(function (f, i) {
      var w = 'falla ' + (i + 1); if (i >= LIM.FAULTS) { er('demasiadas fallas (máx. ' + LIM.FAULTS + ')'); return; }
      if (!f || typeof f !== 'object' || !ID_RE.test(f.id || '')) { er(w + ': id inválido'); return; }
      var k = f.kind, o = { id: f.id, label: String(f.label || f.id).slice(0, 60), kind: k };
      if (k === 'stuck' || k === 'offset') { if (!sid[f.target]) er(w + ': «target» debe ser un sensor del modelo'); if (!isN(f.value)) er(w + ': «value» debe ser un número'); o.target = f.target; o.value = f.value; }
      else if (k === 'param') { if (!own(M.params, f.param)) er(w + ': «param» debe ser un parámetro declarado'); if (!isN(f.value)) er(w + ': «value» debe ser un número'); o.param = f.param; o.value = f.value; }
      else if (k === 'inputForce') { if (!own(M.inputs, f.input)) er(w + ': «input» debe ser una entrada declarada'); if (!isN(f.value)) er(w + ': «value» debe ser un número'); o.input = f.input; o.value = f.value; }
      else er(w + ': tipo de falla desconocido (stuck, offset, param, inputForce)');
      M.faults.push(o);
    });
    if (nodes > LIM.NODES) er('el modelo supera la complejidad máxima');
    if (!M.states.length) er('el modelo no declara estados'); if (!M.sensors.length && !M.publish.length) W.push('el modelo no tiene sensores: el PLC no recibirá ninguna señal (las entradas siguen siendo manuales)');
    return E.length ? { ok: false, errors: E.slice(0, 8), warnings: W } : { ok: true, errors: [], warnings: W, model: M };
  }

  /* ── motor ──
     o.state: SimState del simulador (inputs[], analog[], outputs[], pwmValues[], inputOwner{}); o.onChange: avisos (opcional). */
  function create(o) {
    o = o || {}; var SS = o.state; if (!SS) throw new Error('SimProcess.create requiere state (SimState)');
    var M = null, RAW = null, S = null, rng = null, run = 'stopped', speed = 1, acc = 0, clockDriven = false, steps = 0, faultOn = {}, badRun = 0, lastErr = '', numErr = 0, owned = {}, histories = {}, manualReport = [];
    var listeners = [];
    function emit() { listeners.slice().forEach(function (f) { try { f(api.status()); } catch (e) { /* el oyente no debe romper el motor */ } }); }
    function initState() {
      S = {}; M.states.forEach(function (s) { S[s.id] = s.init; }); histories = {}; M.elements.forEach(function (e) { if (e.type === 'delay') histories[e.state] = []; });
      rng = {}; M.elements.forEach(function (e) { if (e.type === 'noise') rng[e.state] = mulberry32(e.seed); }); steps = 0; acc = 0; badRun = 0; lastErr = ''; numErr = 0;
      M.elements.forEach(function (e) { if (e.type === 'hysteresis') S[e.state] = e.invert ? 1 : 0; });
    }
    function inputVal(alias) {
      var src = M.inputs[alias], v;
      if (src[0] === 'Y') v = SS.outputs[+src[1] - 1] ? 1 : 0; else v = Math.min(1, Math.max(0, (SS.pwmValues[+src[3] - 1] || 0) / 4095));   /* RC2: el duty aplicado del firmware nunca sale de 0…4095 */
      M.faults.forEach(function (f) { if (faultOn[f.id] && f.kind === 'inputForce' && f.input === alias) v = f.value; });
      return v;
    }
    function ctxBase(ins) {
      var vars = {}; Object.keys(M.params).forEach(function (k) { vars[k] = M.params[k]; });
      M.faults.forEach(function (f) { if (faultOn[f.id] && f.kind === 'param') vars[f.param] = f.value; });
      Object.keys(ins).forEach(function (k) { vars[k] = ins[k]; }); vars.PI = Math.PI; vars.dt = DT; vars.time = steps * DT; vars.t = vars.time; return vars;
    }
    function ev(c, vars) {
      var r = X.evaluate(c, { time: 0, get: function (n) { if (!own(vars, n)) return undefined; var v = vars[n]; return { v: v, q: 'GOOD', raw: v, text: String(v) }; } });
      return r && isN(r.v) ? r.v : (r && typeof r.v === 'boolean' ? (r.v ? 1 : 0) : NaN);
    }
    function clampTo(id, v) { for (var i = 0; i < M.states.length; i++) if (M.states[i].id === id) return Math.min(Math.max(v, M.states[i].min), M.states[i].max); return v; }
    function step() {
      var ins = {}; Object.keys(M.inputs).forEach(function (k) { ins[k] = inputVal(k); });
      var vars = ctxBase(ins), bad = '';
      Object.keys(S).forEach(function (k) { vars[k] = S[k]; });
      M.elements.forEach(function (e) {                                       // FASE A — algebraicos, EN ORDEN (ven el estado previo de los dinámicos y lo ya calculado antes)
        if (!ALGEBRAIC[e.type]) return; var v;
        if (e.type === 'calc') v = ev(e.expr, vars);
        else if (e.type === 'noise') { var a = ev(e.amp, vars); v = isN(a) ? (rng[e.state]() * 2 - 1) * a : NaN; }
        else { var x = ev(e.source, vars); if (!isN(x)) v = NaN; else { var on = S[e.state] >= 0.5; if (!e.invert) { if (x >= e.on) on = true; else if (x <= e.off) on = false; } else { if (x <= e.on) on = true; else if (x >= e.off) on = false; } v = on ? 1 : 0; } }
        if (!isN(v)) { bad = bad || e.id + ' (' + e.type + ')'; return; } S[e.state] = clampTo(e.state, v); vars[e.state] = S[e.state];
      });
      var nxt = {};
      M.elements.forEach(function (e) {                                       // FASE B — dinámicos, SIMULTÁNEOS (todos leen el mismo instante; el resultado no depende del orden)
        if (ALGEBRAIC[e.type]) return; var cur = S[e.state], v;
        if (e.type === 'integrator') { var r = ev(e.rate, vars); v = isN(r) ? cur + r * DT : NaN; }
        else if (e.type === 'lag') { var tg = ev(e.target, vars), ta = ev(e.tau, vars); v = isN(tg) && isN(ta) && ta > 0 ? cur + (tg - cur) * Math.min(1, DT / ta) : NaN; }
        else if (e.type === 'ramp') { var t2 = ev(e.target, vars), rt = ev(e.rate, vars); if (isN(t2) && isN(rt) && rt >= 0) { var d = t2 - cur, mx = rt * DT; v = Math.abs(d) <= mx ? t2 : cur + (d > 0 ? mx : -mx); } else v = NaN; }
        else if (e.type === 'delay') { var src = ev(e.source, vars), tm = ev(e.time, vars); if (isN(src) && isN(tm) && tm >= 0) { var n = Math.min(LIM.DELAY_STEPS, Math.round(tm / DT)), h = histories[e.state]; h.push(src); while (h.length > n + 1) h.shift(); v = h.length > n ? h[0] : cur;} else v = NaN; }
        if (!isN(v)) { bad = bad || e.id + ' (' + e.type + ')'; return; } nxt[e.state] = clampTo(e.state, v);
      });
      Object.keys(nxt).forEach(function (k) { S[k] = nxt[k]; });
      if (bad) { numErr++; badRun++; lastErr = 'valor no finito o indefinido en ' + bad + ' (se conserva el último valor)'; if (badRun >= LIM.BAD_STEPS) { run = 'error'; emit(); } } else badRun = 0;
      steps++;
    }
    function applySensors() {                                                 // los sensores SOLO escriben entradas físicas del simulador (X1, X2, AI0)
      var vars = ctxBase({}), ins = {}; Object.keys(M.inputs).forEach(function (k) { ins[k] = inputVal(k); vars[k] = ins[k]; }); Object.keys(S).forEach(function (k) { vars[k] = S[k]; });
      M.sensors.forEach(function (s) {
        var v = ev(s.expr, vars); if (!isN(v)) { numErr++; lastErr = 'sensor ' + s.id + ': valor no finito (se conserva la última lectura)'; return; }
        M.faults.forEach(function (f) { if (!faultOn[f.id] || f.target !== s.id) return; if (f.kind === 'stuck') v = f.value; else if (f.kind === 'offset') v = v + f.value; });
        if (s.kind === 'adc') SS.analog[0] = Math.min(4095, Math.max(0, Math.round(v))); else SS.inputs[+s.to[1] - 1] = v >= 0.5 || v === true;
      });
    }
    function claim() { owned = {}; M.sensors.forEach(function (s) { owned[s.to] = 1; }); SS.inputOwner = SS.inputOwner || {}; Object.keys(owned).forEach(function (k) { SS.inputOwner[k] = 'model'; }); }
    function release() { if (SS.inputOwner) Object.keys(owned).forEach(function (k) { if (SS.inputOwner[k] === 'model') delete SS.inputOwner[k]; }); owned = {}; }

    var api = {
      validate: validate, DT: DT, LIM: LIM,
      load: function (raw) { var v = validate(raw); if (!v.ok) return v; if (M) { release(); } M = v.model; RAW = JSON.parse(typeof raw === 'string' ? raw : JSON.stringify(raw)); faultOn = {}; initState(); run = 'stopped'; emit(); return v; },   /* RC3: cargar NO toma posesión de ninguna entrada: manual hasta «Iniciar» */
      unload: function () { release(); M = null; RAW = null; S = null; run = 'stopped'; emit(); },
      model: function () { return M; },
      exportModel: function () { return RAW ? JSON.parse(JSON.stringify(RAW)) : null; },        // el JSON original validado (formato plc-core-mde.sim.model)
      start: function () { if (!M) return false; if (run === 'error') return false; run = 'running'; claim(); applySensors(); emit(); return true; },   /* RC3: al iniciar el modelo se vuelve dueño de SUS sensores y los escribe de inmediato */
      pause: function () { if (run === 'running') { run = 'paused'; emit(); } },
      resume: function () { if (run === 'paused') { run = 'running'; emit(); } },
      stop: function () { if (!M) return; run = 'stopped'; release(); emit(); },                  // soltar los sensores devuelve las entradas al panel manual
      reset: function () { if (!M) return; initState(); run = 'stopped'; release(); emit(); },           // vuelve al estado inicial y queda detenido (las entradas vuelven a ser manuales)
      restart: function () { if (!M) return; initState(); claim(); applySensors(); run = 'running'; emit(); },
      stepOnce: function () { if (!M || run === 'running' || run === 'error') return false; claim(); step(); applySensors(); if (run !== 'error') run = 'paused'; emit(); return true; },
      setSpeed: function (v) { if (!(v >= 0.1 && v <= 100)) return false; speed = v; return true; },
      speed: function () { return speed; },
      /* E9.6-B: con un reloj virtual acoplado el motor ignora su propia velocidad (un paso por ciclo). Sin reloj conserva el comportamiento E9.5. */
      attachClock: function (on) { clockDriven = !!on; acc = 0; },
      clockDriven: function () { return clockDriven; },
      /* LLAMAR TRAS CADA plcScan(): ejecuta los pasos del modelo y escribe los sensores (entradas del PLC) para el PRÓXIMO scan. */
      afterScan: function () {
        if (!M || run !== 'running') return;
        if (clockDriven) { step(); applySensors(); if (run === 'error') emit(); return; }     // E9.6-B: el reloj virtual manda; 1 ciclo = 1 paso de 10 ms exacto (la velocidad la aplica el reloj, no el motor)
        acc += speed; var n = 0; while (acc >= 1 && n < LIM.MAX_SUBSTEPS) { step(); acc -= 1; n++; if (run === 'error') break; }
        if (acc > LIM.MAX_SUBSTEPS) acc = 0; applySensors();
        if (run === 'error') emit();
      },
      setParam: function (k, v) { if (!M || !own(M.params, k) || !isN(v)) return false; M.params[k] = v; return true; },
      setFault: function (id, on) { if (!M || !M.faults.some(function (f) { return f.id === id; })) return false; faultOn[id] = !!on; emit(); return true; },
      faults: function () { return M ? M.faults.map(function (f) { return { id: f.id, label: f.label, kind: f.kind, active: !!faultOn[f.id], simulated: true }; }) : []; },
      /* «Verdad del modelo»: SOLO para la interfaz del simulador. No se publica como TAG, de modo que el diagnóstico ve únicamente señales observadas. */
      /* RC3: variables de modelo publicadas (MV:n), SOLO LECTURA y solo simulador. null si no hay modelo cargado. */
      published: function () { if (!M || !S) return []; return M.publish.map(function (q) { return { state: q.state, label: q.label, unit: q.unit, value: S[q.state] }; }); },
      truth: function () { var r = {}; if (S) Object.keys(S).forEach(function (k) { r[k] = S[k]; }); return r; },
      owns: function (dst) { return !!owned[dst]; },
      status: function () { return { loaded: !!M, name: M ? M.name : '', run: run, speed: speed, steps: steps, simTime: steps * DT, numericErrors: numErr, lastError: lastErr, simulatedFaults: M ? M.faults.filter(function (f) { return faultOn[f.id]; }).map(function (f) { return f.id; }) : [], owned: Object.keys(owned) }; },
      on: function (f) { listeners.push(f); }
    };
    return api;
  }
  /* Validador para la sección `sim` del proyecto integral (PlcIntegral.registerValidator('sim', SimProcess.integralValidator)): devuelve el modelo limpio o null. */
  function integralValidator(sec, R) {
    var v = validate(sec);
    if (!v.ok) { v.errors.forEach(function (e) { R.errors.push('sim: ' + e); }); return null; }
    v.warnings.forEach(function (w) { R.warnings.push('sim: ' + w); });
    return JSON.parse(JSON.stringify(sec));
  }
  return { KIND: KIND, VERSION: VERSION, DT: DT, LIM: LIM, validate: validate, create: create, integralValidator: integralValidator };
}));
