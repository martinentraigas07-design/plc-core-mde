/* PLC-CORE-MDE — Motor experto de diagnóstico SCADA (E9.4)
 *
 * Qué es: un sistema experto DETERMINISTA, EXPLICABLE y OFFLINE. NO es un modelo generativo, no usa red, nube ni IA externa.
 * Corre en el NAVEGADOR sobre los TAGs que ya entrega el enlace con el PLC. Solo SUPERVISA y RECOMIENDA:
 *   NO escribe salidas, NO modifica el programa ni consignas, NO reconoce alarmas, NO ejecuta comandos, NO reinicia el PLC.
 * No es un sistema de seguridad: sus recomendaciones no son acciones de seguridad automáticas.
 *
 * Reglas: condiciones en HmiExpr (E9.2; sin eval ni JavaScript) con lógica de TRES valores (verdadero/falso/desconocido).
 *   Un dato no GOOD o un TAG inexistente da «desconocido»: la regla queda en INFORMACIÓN INSUFICIENTE y NO dispara ni limpia.
 * Tipos de regla: cond (condición sostenida) · noResponse (orden sin confirmación) · noChange (valor que no evoluciona)
 *                 recurrence (repeticiones en una ventana) · sequence (secuencia incompleta).
 * Tiempo: los retardos y ventanas usan reloj MONOTÓNICO (m); las marcas visibles usan reloj civil (t). Sin m se deriva de saltos positivos de t.
 * Clases de afirmación en cada diagnóstico: OBSERVADO (evidencia medida) · INFERENCIA (lo que la regla concluye) · HIPÓTESIS (causas posibles)
 *   · INFORMACIÓN INSUFICIENTE (qué falta). No hay porcentajes de confianza.
 * UMD: navegador (window.ScadaDiag) y Node.
 */
(function (root, factory) {
  var X = (typeof module !== 'undefined' && module.exports) ? require('../hmi/hmi_expr.js') : root.HmiExpr;
  if (typeof module !== 'undefined' && module.exports) module.exports = factory(X);
  else root.ScadaDiag = factory(X);
}(typeof self !== 'undefined' ? self : this, function (X) {
  'use strict';

  var KINDS = ['cond', 'noResponse', 'noChange', 'recurrence', 'sequence'];
  var CATS = ['comms', 'system', 'logic', 'process', 'data'];
  var SEVS = ['info', 'warning', 'critical'];
  var SEV_RANK = { info: 1, warning: 2, critical: 3 };
  var LIM = { RULES: 48, VARS: 6, EVID: 8, LIST: 6, KB: 4, STEPS: 6, NAME: 60, TXT: 200, ITEM: 140, VNAME: 24, DELAY: 3600000, WINDOW: 6 * 3600000,
              COUNT: 20, HIST: 200, IMPORT: 65536, NODES_RULE: 600, NODES_SET: 9000, EVAL_MS: 500, ACTIVE: 96, FINDINGS: 40, STAMPS: 32 };
  var ID_RE = /^D\d{4,}$/, VN_RE = /^[A-Za-z_][A-Za-z0-9_]*$/, KB_RE = /^[a-z0-9_.-]{2,40}$/;
  var BAD_KEYS = { __proto__: 1, constructor: 1, prototype: 1 };
  var RESERVED = /^SYS_/;

  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function clean(s, max) { return typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : ''; }
  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

  /* ── Reglas incorporadas del sistema (siempre disponibles; pueden deshabilitarse, no borrarse) ───────────────── */
  var BUILTIN = [
    { id: 'S0001', name: 'Enlace con el PLC perdido', category: 'comms', severity: 'critical', kind: 'cond', when: "SYS_LINK == 'lost'", forMs: 3000, clearForMs: 1500,
      expected: 'El PLC responde al sondeo periódico.', detected: 'No llegan respuestas válidas del PLC.',
      evidence: [{ label: 'Estado del enlace', expr: 'SYS_LINK' }, { label: 'Edad del último dato (ms)', expr: 'SYS_AGE_MS' }],
      causes: ['PLC apagado o reiniciándose', 'Red Wi-Fi caída o fuera de alcance', 'Dirección IP o puerto del PLC incorrectos', 'Página abierta desde otra red'],
      checks: ['Verificar la alimentación y el LED del ESP32', 'Probar abrir la dirección del PLC en otra pestaña', 'Confirmar que el equipo está en la misma red'],
      kb: ['comms.link_lost'] },
    { id: 'S0002', name: 'Datos del PLC desactualizados', category: 'comms', severity: 'warning', kind: 'cond', when: "SYS_LINK == 'stale'", forMs: 3000, clearForMs: 1500,
      expected: 'Cada respuesta llega dentro del tiempo esperado.', detected: 'Se conserva el último dato pero ya es viejo.',
      evidence: [{ label: 'Estado del enlace', expr: 'SYS_LINK' }, { label: 'Edad del último dato (ms)', expr: 'SYS_AGE_MS' }],
      causes: ['Red congestionada o señal débil', 'El PLC tarda en responder por carga'], checks: ['Acercarse al punto de acceso', 'Reducir otras conexiones simultáneas al PLC'], kb: ['comms.link_lost'] },
    { id: 'S0003', name: 'Scan del PLC congelado', category: 'system', severity: 'critical', kind: 'cond', when: 'SYS_RUN == 1 && SYS_SCAN_FROZEN', forMs: 3000, clearForMs: 1500,
      expected: 'Con el PLC en RUN el contador de scan avanza.', detected: 'El PLC informa RUN pero el contador de scan no avanza.',
      evidence: [{ label: 'RUN', expr: 'SYS_RUN' }, { label: 'Contador de scan', expr: 'SYS_SCAN' }],
      causes: ['El programa del PLC quedó detenido o bloqueado', 'La respuesta del PLC se repite desde una caché'], checks: ['Reiniciar el PLC con su procedimiento habitual (no desde este diagnóstico)', 'Recargar la página y comprobar si el scan avanza'], kb: ['sys.scan_frozen'] },
    { id: 'S0004', name: 'PLC en STOP', category: 'system', severity: 'info', kind: 'cond', when: "SYS_LINK == 'ok' && SYS_RUN == 0", forMs: 2000, clearForMs: 1000,
      expected: 'Para ejecutar el programa el PLC debe estar en RUN.', detected: 'El PLC responde pero está en STOP: las salidas no se actualizan.',
      evidence: [{ label: 'RUN', expr: 'SYS_RUN' }], causes: ['Se detuvo manualmente', 'Aún no se pasó a RUN luego de cargar el programa'], checks: ['Verificar el estado RUN/STOP en el panel del PLC'], kb: ['sys.plc_stop'] },
    { id: 'S0005', name: 'TAGs con referencia inválida o sin dato', category: 'data', severity: 'warning', kind: 'cond', when: "SYS_LINK == 'ok' && SYS_TAGS_UNAVAIL > 0", forMs: 5000, clearForMs: 2000,
      expected: 'Cada TAG apunta a una variable existente del PLC.', detected: 'Hay TAGs que, con el enlace sano, siguen sin dato.',
      evidence: [{ label: 'TAGs sin dato', expr: 'SYS_TAGS_UNAVAIL' }, { label: 'TAGs en total', expr: 'SYS_TAGS_TOTAL' }],
      causes: ['La referencia del TAG no existe en el PLC (área o índice fuera de rango)', 'El TAG se definió para otro programa'], checks: ['Revisar la referencia de cada TAG en la pestaña «Diagnóstico y TAGs»'], kb: ['data.tag_invalid'] },
    { id: 'S0006', name: 'Configuración con TAGs inexistentes', category: 'data', severity: 'warning', kind: 'cond', when: 'SYS_CFG_ERR > 0', forMs: 0, clearForMs: 0,
      expected: 'Las alarmas y series del historial usan TAGs que existen.', detected: 'Hay alarmas o series de historial que apuntan a TAGs que ya no existen.',
      evidence: [{ label: 'Elementos huérfanos', expr: 'SYS_CFG_ERR' }], causes: ['Se borró un TAG usado por una alarma o serie', 'Se importó una configuración de otro proyecto'],
      checks: ['Quitar o reasignar las alarmas y series huérfanas'], kb: ['data.cfg_orphans'] },
    { id: 'S0007', name: 'Falla en la adquisición del historial', category: 'data', severity: 'warning', kind: 'cond', when: 'SYS_HIST_ERR > 0', forMs: 0, clearForMs: 5000,
      expected: 'El historial se guarda en el navegador sin errores.', detected: 'El historial informa un error de almacenamiento.',
      evidence: [{ label: 'Errores del historial', expr: 'SYS_HIST_ERR' }], causes: ['Almacenamiento del navegador lleno o bloqueado (modo privado)', 'Otra pestaña es la escritora y esta no puede guardar'],
      checks: ['Exportar el historial y vaciarlo', 'Revisar permisos de almacenamiento del navegador'], kb: ['data.hist_error'] },
    { id: 'S0008', name: 'Saltos del reloj del equipo', category: 'system', severity: 'info', kind: 'recurrence', when: 'SYS_CLOCK_JUMP_NEW', count: 2, withinMs: 600000, forMs: 0, clearForMs: 0,
      expected: 'El reloj del equipo avanza de forma continua.', detected: 'El reloj civil del equipo saltó varias veces en pocos minutos.',
      evidence: [{ label: 'Saltos acumulados', expr: 'SYS_CLOCK_JUMPS' }], causes: ['Sincronización horaria (NTP) o cambio manual de hora', 'Equipo en suspensión'],
      checks: ['Las marcas de tiempo civiles pueden tener huecos; los retardos usan reloj monotónico y no se ven afectados'], kb: ['sys.clock'] }
  ];

  /* ── Validación de reglas ─────────────────────────────────────────────────────────────────────────────────── */
  function checkExpr(src, label, errs, acc, required) {
    if (src === undefined || src === null || src === '') { if (required) errs.push(label + ': falta la expresión'); return null; }
    if (typeof src !== 'string') { errs.push(label + ': debe ser texto'); return null; }
    var c = X.compile(src);
    if (!c.ok) { errs.push(label + ': ' + c.err); return null; }
    acc.nodes += c.nodes; c.refs.forEach(function (r) { if (acc.refs.indexOf(r) < 0) acc.refs.push(r); });
    return c;
  }
  function numIn(v, lo, hi, label, errs, dflt) {
    if (v === undefined || v === null) return dflt;
    if (!isNum(v) || v < lo || v > hi) { errs.push(label + ' fuera de rango (' + lo + '…' + hi + ')'); return dflt; }
    return Math.round(v);
  }
  /* Devuelve {rule (saneada), errors[], refs[], nodes} — nunca lanza. hasName(n) opcional: avisa de TAGs inexistentes. */
  function validateRule(raw, hasName, opts) {
    var errs = [], acc = { nodes: 0, refs: [] }, r = {};
    opts = opts || {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { rule: null, errors: ['regla inválida'], refs: [], nodes: 0 };
    var id = raw.id;
    if (typeof id !== 'string' || !(ID_RE.test(id) || (opts.builtin && /^S\d{4}$/.test(id)))) errs.push('id inválido (D0001…)');
    r.id = typeof id === 'string' ? id : '';
    r.name = clean(raw.name, LIM.NAME); if (!r.name) errs.push('nombre vacío');
    r.category = CATS.indexOf(raw.category) >= 0 ? raw.category : (errs.push('categoría inválida'), 'process');
    r.severity = SEVS.indexOf(raw.severity) >= 0 ? raw.severity : (errs.push('severidad inválida'), 'warning');
    r.kind = KINDS.indexOf(raw.kind) >= 0 ? raw.kind : (errs.push('tipo de regla inválido'), 'cond');
    r.enabled = raw.enabled === false ? false : true;
    r.forMs = numIn(raw.forMs, 0, LIM.DELAY, 'forMs', errs, 0);
    r.clearForMs = numIn(raw.clearForMs, 0, LIM.DELAY, 'clearForMs', errs, 0);
    var vars = [], names = {};
    if (raw.vars !== undefined) {
      if (!Array.isArray(raw.vars) || raw.vars.length > LIM.VARS) errs.push('vars: máximo ' + LIM.VARS);
      else raw.vars.forEach(function (v, i) {
        if (!v || typeof v !== 'object') { errs.push('variable ' + (i + 1) + ' inválida'); return; }
        var n = typeof v.name === 'string' ? v.name : '';
        if (!VN_RE.test(n) || n.length > LIM.VNAME || RESERVED.test(n)) errs.push('variable ' + (i + 1) + ': nombre inválido (letras/números/_ ; no SYS_)');
        else if (names[n]) errs.push('variable repetida: ' + n);
        var sub = { nodes: 0, refs: [] };
        checkExpr(v.expr, 'variable ' + n, errs, sub, true); acc.nodes += sub.nodes;
        sub.refs.forEach(function (rf) { if (names[rf] === undefined && acc.refs.indexOf(rf) < 0 && rf !== n) acc.refs.push(rf); });
        names[n] = true; vars.push({ name: n, expr: typeof v.expr === 'string' ? v.expr : '' });
      });
    }
    r.vars = vars;
    r.enable = typeof raw.enable === 'string' ? raw.enable : ''; checkExpr(r.enable, 'condición de habilitación', errs, acc, false);
    r.when = typeof raw.when === 'string' ? raw.when : '';
    r.expect = typeof raw.expect === 'string' ? raw.expect : '';
    r.steps = [];
    if (r.kind === 'sequence') {
      if (!Array.isArray(raw.steps) || raw.steps.length < 2 || raw.steps.length > LIM.STEPS) errs.push('sequence: de 2 a ' + LIM.STEPS + ' pasos');
      else raw.steps.forEach(function (s, i) { checkExpr(s, 'paso ' + (i + 1), errs, acc, true); r.steps.push(typeof s === 'string' ? s : ''); });
      r.withinMs = numIn(raw.withinMs, 100, LIM.DELAY, 'withinMs', errs, 5000);
    } else {
      checkExpr(r.when, r.kind === 'noResponse' ? 'orden (when)' : 'condición (when)', errs, acc, true);
      if (r.kind === 'noResponse') { checkExpr(r.expect, 'confirmación (expect)', errs, acc, true); r.withinMs = numIn(raw.withinMs, 100, LIM.DELAY, 'withinMs', errs, 5000); }
      if (r.kind === 'noChange') { checkExpr(r.expect, 'valor observado (expect)', errs, acc, true); r.withinMs = numIn(raw.withinMs, 1000, LIM.WINDOW, 'withinMs', errs, 60000);
        r.minDelta = raw.minDelta === undefined ? 1 : (isNum(raw.minDelta) && raw.minDelta >= 0 && raw.minDelta <= 1e9 ? raw.minDelta : (errs.push('minDelta inválido'), 1)); }
      if (r.kind === 'recurrence') { r.count = numIn(raw.count, 2, LIM.COUNT, 'count', errs, 3); r.withinMs = numIn(raw.withinMs, 1000, LIM.WINDOW, 'withinMs', errs, 600000); }
    }
    if (r.kind !== 'noResponse' && r.kind !== 'noChange') r.expect = '';
    r.evidence = [];
    if (raw.evidence !== undefined) {
      if (!Array.isArray(raw.evidence) || raw.evidence.length > LIM.EVID) errs.push('evidence: máximo ' + LIM.EVID);
      else raw.evidence.forEach(function (e, i) {
        if (!e || typeof e !== 'object') { errs.push('evidencia ' + (i + 1) + ' inválida'); return; }
        var lab = clean(e.label, 40); if (!lab) errs.push('evidencia ' + (i + 1) + ': falta la etiqueta');
        checkExpr(e.expr, 'evidencia «' + lab + '»', errs, acc, true); r.evidence.push({ label: lab, expr: typeof e.expr === 'string' ? e.expr : '' });
      });
    }
    ['expected', 'detected'].forEach(function (k) { r[k] = clean(raw[k], LIM.TXT); });
    r.msg = clean(raw.msg, LIM.TXT);
    ['causes', 'checks'].forEach(function (k) {
      r[k] = [];
      if (raw[k] === undefined) return;
      if (!Array.isArray(raw[k]) || raw[k].length > LIM.LIST) { errs.push(k + ': máximo ' + LIM.LIST + ' elementos'); return; }
      raw[k].forEach(function (s) { var t = clean(s, LIM.ITEM); if (t) r[k].push(t); });
    });
    r.kb = [];
    if (raw.kb !== undefined) {
      if (!Array.isArray(raw.kb) || raw.kb.length > LIM.KB) errs.push('kb: máximo ' + LIM.KB);
      else raw.kb.forEach(function (k) { if (typeof k === 'string' && KB_RE.test(k)) r.kb.push(k); else errs.push('referencia de conocimiento inválida'); });
    }
    if (acc.nodes > LIM.NODES_RULE) errs.push('regla demasiado compleja (' + acc.nodes + ' nodos; máx. ' + LIM.NODES_RULE + ')');
    var missing = [];
    if (hasName) acc.refs.forEach(function (rf) { if (!RESERVED.test(rf) && !names[rf] && !hasName(rf)) missing.push(rf); });
    return { rule: errs.length ? null : r, errors: errs, refs: acc.refs.filter(function (x) { return !names[x]; }), nodes: acc.nodes, missing: missing, sanitized: r };
  }

  /* ── Análisis estático del programa (IR) — solo lectura ───────────────────────────────────────────────────── */
  var NEED1 = /^(and|or|not|xor|rs|sr|ton|tof|tp|ctu|ctd|rtrig|ftrig|prev|pwm|cmp|scale|output\d*|vset\d*)$/;
  var NEED2 = /^(and|or|xor|rs|sr)$/;
  var MEMORY = /^(rs|sr|prev|ton|tof|tp|ctu|ctd|rtrig|ftrig|blink)$/;
  function analyzeProgram(ir, opts) {
    var out = [];
    function add(k, ruleKey, sev, title, detail, nodes, kb) {
      if (out.length >= 4000) return;
      out.push({ id: ruleKey + ':' + k, ruleKey: ruleKey, category: 'logic', severity: sev, title: title, detail: detail, nodes: nodes.slice(0, 8), kb: kb || [], source: 'program', cls: 'observado' });
    }
    var nodes = ir && ir.program && Array.isArray(ir.program.nodes) ? ir.program.nodes : null;
    if (!nodes) return out;
    var prioritize = function () {                       // los hallazgos graves primero; el resto se resume (lista acotada)
      var rank = { critical: 3, warning: 2, info: 1 }, ord = out.map(function (f, i) { return [f, i]; }).sort(function (a, b) { return (rank[b[0].severity] - rank[a[0].severity]) || (a[1] - b[1]); }).map(function (x) { return x[0]; });
      if (ord.length > LIM.FINDINGS) { var rest = ord.length - (LIM.FINDINGS - 1); ord = ord.slice(0, LIM.FINDINGS - 1); ord.push({ id: 'L0000:more', ruleKey: 'L0000', category: 'logic', severity: 'info', title: 'Hay ' + rest + ' hallazgos menos graves no mostrados', detail: 'La lista se acota a ' + LIM.FINDINGS + ' elementos, los más graves primero.', nodes: [], kb: [], source: 'program', cls: 'observado' }); }
      return ord;
    };
    if (nodes.length > 2000) { add('size', 'L0000', 'info', 'Programa demasiado grande para el análisis', 'Se omite el análisis estático (' + nodes.length + ' bloques).', [], []); return out; }
    var n = nodes.length;
    function lab(i) { var d = nodes[i]; return d ? (d.type + '#' + (d.id !== undefined ? d.id : i)) : '?'; }
    function addrKey(d) { return d.address && d.address.area ? d.address.area + d.address.index : null; }
    // L0001 — varias escrituras a una misma salida
    var writers = {};
    nodes.forEach(function (d, i) {
      if (!d || !/^output\d*$/.test(d.type)) return;
      var k = addrKey(d) || ('Y' + (d.outIdx | 0)); (writers[k] = writers[k] || []).push(i);
    });
    Object.keys(writers).forEach(function (k) {
      if (writers[k].length > 1) add(k, 'L0001', 'warning', 'Salida ' + k + ' escrita por varios bloques', 'Los bloques ' + writers[k].map(lab).join(', ') + ' escriben la misma salida; en cada scan prevalece el último evaluado.', writers[k], ['logic.multi_writer']);
    });
    // L0002/L0003 — referencias inválidas y entradas sin conectar
    nodes.forEach(function (d, i) {
      if (!d) return;
      [['in1', d.in1], ['in2', d.in2]].forEach(function (p) {
        var v = p[1]; if (v === null || v === undefined) return;
        if (!isNum(v) || v < 0 || v >= n || Math.floor(v) !== v) add(i + p[0], 'L0002', 'critical', 'Referencia inválida en ' + lab(i), 'La entrada ' + p[0] + ' apunta a un bloque inexistente (' + String(v).slice(0, 12) + ').', [i], ['logic.bad_ref']);
      });
      var t = String(d.type);
      if (NEED1.test(t) && (d.in1 === null || d.in1 === undefined)) add(i + 'a', 'L0003', 'warning', 'Bloque sin conectar: ' + lab(i), 'La entrada 1 no está conectada; el bloque evalúa con 0.', [i], ['logic.unconnected']);
      else if (NEED2.test(t) && (d.in2 === null || d.in2 === undefined)) add(i + 'b', 'L0003', 'warning', 'Bloque sin conectar: ' + lab(i), 'La entrada 2 no está conectada; el bloque evalúa con 0.', [i], ['logic.unconnected']);
      else if (!/^(output\d*|pwm|vset\d*|vcmd\d*)$/.test(t) && (!Array.isArray(d.outputs) || !d.outputs.length) && !/^input|^analog/.test(t)) add(i + 'c', 'L0003', 'info', 'Bloque sin consumidores: ' + lab(i), 'Su salida no alimenta a ningún otro bloque.', [i], ['logic.unconnected']);
    });
    // L0004 — condiciones contradictorias evidentes (x Y NO x, x O NO x, x XOR x)
    nodes.forEach(function (d, i) {
      if (!d || !isNum(d.in1) || !isNum(d.in2) || !nodes[d.in1] || !nodes[d.in2]) return;
      var a = nodes[d.in1], b = nodes[d.in2];
      var neg = (b.type === 'not' && b.in1 === d.in1) || (a.type === 'not' && a.in1 === d.in2);
      if (d.type === 'and' && neg) add(String(i), 'L0004', 'warning', 'Condición imposible en ' + lab(i), 'Combina una señal con su propia negación mediante AND: la salida nunca será verdadera.', [i], ['logic.contradiction']);
      else if (d.type === 'or' && neg) add(String(i), 'L0004', 'warning', 'Condición siempre verdadera en ' + lab(i), 'Combina una señal con su propia negación mediante OR: la salida siempre será verdadera.', [i], ['logic.contradiction']);
      else if (d.type === 'xor' && d.in1 === d.in2) add(String(i), 'L0004', 'warning', 'XOR de una señal consigo misma en ' + lab(i), 'La salida es siempre falsa.', [i], ['logic.contradiction']);
    });
    // L0005 — lazos de realimentación (componentes fuertemente conexas, Tarjan iterativo)
    var idx = [], low = [], on = [], stack = [], cnt = 0, comps = [];
    function succ(i) { var d = nodes[i], r = []; [d && d.in1, d && d.in2].forEach(function (v) { if (isNum(v) && v >= 0 && v < n && nodes[v]) r.push(v); }); return r; }
    for (var s = 0; s < n; s++) {
      if (idx[s] !== undefined) continue;
      var work = [[s, 0]]; idx[s] = low[s] = cnt++; stack.push(s); on[s] = true;
      while (work.length) {
        var fr = work[work.length - 1], v = fr[0], sc = succ(v);
        if (fr[1] < sc.length) {
          var w = sc[fr[1]++];
          if (idx[w] === undefined) { idx[w] = low[w] = cnt++; stack.push(w); on[w] = true; work.push([w, 0]); }
          else if (on[w]) low[v] = Math.min(low[v], idx[w]);
        } else {
          if (low[v] === idx[v]) { var comp = [], x; do { x = stack.pop(); on[x] = false; comp.push(x); } while (x !== v); if (comp.length > 1 || succ(v).indexOf(v) >= 0) comps.push(comp); }
          work.pop(); if (work.length) { var pv = work[work.length - 1][0]; low[pv] = Math.min(low[pv], low[v]); }
        }
      }
    }
    comps.forEach(function (c, k) {
      var mem = c.some(function (i) { return MEMORY.test(String(nodes[i].type)); });
      if (mem) add(String(k), 'L0005', 'info', 'Realimentación con memoria (' + c.length + ' bloques)', 'Lazo que pasa por un bloque con memoria (' + c.map(lab).slice(0, 4).join(', ') + '). Es un patrón habitual (enclavamientos); se informa solo para revisión.', c, ['logic.feedback']);
      else add(String(k), 'L0005', 'warning', 'Lazo combinacional (' + c.length + ' bloques)', 'Lazo sin bloque con memoria (' + c.map(lab).slice(0, 4).join(', ') + '): el resultado depende del orden de evaluación del scan.', c, ['logic.feedback']);
    });
    // L0006 — temporizadores y contadores sospechosos
    nodes.forEach(function (d, i) {
      if (!d) return;
      if (/^(ton|tof|tp)$/.test(d.type)) {
        if (!(d.preset > 0)) add(String(i), 'L0006', 'warning', 'Temporizador con preset 0: ' + lab(i), 'Con PT = 0 el temporizador vence de inmediato.', [i], ['logic.timer_pt']);
        else if (d.preset > 3600000) add(String(i), 'L0006', 'info', 'Temporizador muy largo: ' + lab(i), 'Preset de ' + d.preset + ' ms (más de 1 h).', [i], ['logic.timer_pt']);
      }
      if (/^(ctu|ctd)$/.test(d.type)) {
        if (!(d.preset > 0)) add(String(i), 'L0006', 'warning', 'Contador con preset 0: ' + lab(i), 'Con PV = 0 el contador alcanza su valor de inmediato.', [i], ['logic.counter']);
        else if (d.type === 'ctu' && (d.in2 === null || d.in2 === undefined)) add(String(i) + 'r', 'L0006', 'info', 'Contador sin reset: ' + lab(i), 'No tiene entrada de reset conectada: solo se reinicia al reiniciar el PLC.', [i], ['logic.counter']);
      }
    });
    return prioritize();
  }

  /* ── Motor ────────────────────────────────────────────────────────────────────────────────────────────────── */
  function createDiag(opts) {
    opts = opts || {};
    var kbLookup = typeof opts.kb === 'function' ? opts.kb : function () { return null; };
    var evalEveryMs = Math.max(LIM.EVAL_MS, opts.evalEveryMs || LIM.EVAL_MS);
    var rules = [], builtinOff = {}, rt = {}, active = {}, hist = [], occ = {}, findings = [], statuses = {};
    var lastEvalM = null, lastM = null, lastT = null, civM = 0, steps = 0, stats = { evals: 0, skipped: 0, activations: 0, lastEvalCostMs: 0, maxEvalCostMs: 0 };
    var perf = opts.perf || (typeof performance !== 'undefined' && performance.now ? function () { return performance.now(); } : null);
    var builtins = BUILTIN.map(function (b) { var v = validateRule(b, null, { builtin: true }); if (!v.rule) throw new Error('regla incorporada inválida ' + b.id + ': ' + v.errors.join('; ')); v.rule.builtin = true; return v.rule; });
    var compiled = {};
    function comp(src) { return src ? X.compile(src) : null; }
    function prepare(r) {
      var c = { vars: r.vars.map(function (v) { return { name: v.name, c: comp(v.expr) }; }), enable: comp(r.enable), when: comp(r.when), expect: comp(r.expect),
                steps: r.steps.map(comp), evidence: r.evidence.map(function (e) { return { label: e.label, c: comp(e.expr), src: e.expr }; }) };
      return c;
    }
    function all() { return builtins.filter(function (b) { return !builtinOff[b.id]; }).concat(rules); }
    function rebuild() { compiled = {}; builtins.concat(rules).forEach(function (r) { compiled[r.id] = prepare(r); }); }
    rebuild();

    function setTime(t, m) {
      if (m === undefined || m === null) { if (lastT !== null && t > lastT) civM += t - lastT; m = civM; }
      lastT = t; if (lastM !== null && m < lastM) m = lastM; lastM = m; return m;
    }
    function nodeSum(list) { var s = 0; list.forEach(function (r) { var v = validateRule(r, null, { builtin: !!r.builtin }); s += v.nodes; }); return s; }

    /* Contexto de evaluación de una regla: variables derivadas → virtuales SYS_* → TAGs (nombre o id) */
    function makeBase(ev, info) {
      var byName = {}; Object.keys(ev || {}).forEach(function (id) { var e = ev[id]; if (e) { byName[e.name] = e; byName[id] = e; } });
      var link = (info && info.link) || null, snap = (info && info.snap) || null, cfg = (info && info.cfg) || {}, h = (info && info.hist) || {};
      var bad = 0, unav = 0, total = 0;
      Object.keys(ev || {}).forEach(function (id) { var e = ev[id]; if (e && /^(PD|MV)\d$/.test(e.name || '') && e.quality !== 'GOOD') return;   /* RC3: PD/MV integrados son OPCIONALES (canal digital / sin modelo): su ausencia no es un fallo de datos */
        total++; if (e.quality === 'UNAVAILABLE') unav++; if (e.quality !== 'GOOD') bad++; });
      var G = function (v) { return { v: v, q: 'GOOD', raw: v, text: String(v) }; };
      var N = function () { return { v: null, q: 'UNAVAILABLE', raw: null, text: '—' }; };
      var virt = {
        SYS_LINK: link ? G(String(link.state)) : N(), SYS_LINK_OK: link ? G(link.state === 'ok') : N(), SYS_AGE_MS: link && isNum(link.ageMs) ? G(Math.round(link.ageMs)) : N(),
        SYS_RUN: snap && isNum(snap.run) ? G(snap.run) : N(), SYS_SCAN: snap && isNum(snap.scan) ? G(snap.scan) : N(),
        SYS_SCAN_FROZEN: link ? G(!!link.scanFrozen) : N(), SYS_TAGS_BAD: link ? G(bad) : N(), SYS_TAGS_UNAVAIL: link ? G(unav) : N(), SYS_TAGS_TOTAL: G(total),
        SYS_CFG_ERR: info && info.cfg ? G(orphans(cfg, byName)) : N(), SYS_HIST_ERR: info && info.hist ? G(h.errors | 0) : N(),
        SYS_CLOCK_JUMPS: info && info.hist ? G(h.clockJumps | 0) : N(), SYS_CLOCK_JUMP_NEW: info && info.hist ? G(!!info.clockJumpNew) : N()
      };
      return function (vars) { return { time: 0, get: function (name) {
        if (vars && own(vars, name)) { var x = vars[name]; return x === null || x === undefined ? { v: null, q: 'UNAVAILABLE', raw: null, text: '—' } : { v: x, q: 'GOOD', raw: x, text: String(x) }; }
        if (RESERVED.test(name)) return own(virt, name) ? virt[name] : undefined;
        if (!own(byName, name)) return undefined;
        var e = byName[name], good = e.quality === 'GOOD';
        return { v: good ? e.value : null, q: e.quality, raw: good ? e.raw : null, text: good ? e.text : null };
      } }; };
    }
    function orphans(cfg, byName) {
      var n = 0; (cfg.alarmTags || []).concat(cfg.histTags || []).forEach(function (t) { if (!own(byName, t)) n++; }); return n;
    }
    function ev1(c, ctx) { if (!c) return { v: null, unknown: [] }; return X.evaluate(c, ctx); }
    function tri(r) { if (r.err) return null; return X.truthy(r.v); }

    function missingOf(rule, cp, ctx, vars) {
      var miss = [];
      var chk = function (c) { if (!c) return; var r = X.evaluate(c, ctx); (r.unknown || []).forEach(function (u) { if (miss.indexOf(u + ' (no existe)') < 0) miss.push(u + ' (no existe)'); }); };
      [cp.enable, cp.when, cp.expect].concat(cp.steps).forEach(chk);
      cp.vars.forEach(function (v) { chk(v.c); });
      {
        var seen = {}; var check = function (c) { if (!c) return; c.refs.forEach(function (rf) {
          if (seen[rf]) return; seen[rf] = 1; if (own(vars, rf)) return; var g = ctx.get(rf); if (g && g.q !== 'GOOD' && !RESERVED.test(rf)) miss.push(rf + ' (' + g.q + ')');
          else if (g && RESERVED.test(rf) && g.q !== 'GOOD') miss.push(rf + ' (sin dato)'); }); };
        [cp.enable, cp.when, cp.expect].concat(cp.steps).forEach(check); cp.vars.forEach(function (v) { check(v.c); });
      }
      return miss.slice(0, 10);
    }

    /* Un ciclo de una regla; devuelve {c: true|false|null, state:'ok'|'na'|'insufficient', miss} */
    function evalRule(r, cp, ctx, m, t, st) {
      var vars = {}, cx = ctx(vars);
      for (var i = 0; i < cp.vars.length; i++) { var vr = ev1(cp.vars[i].c, cx); vars[cp.vars[i].name] = vr.err ? null : (vr.v === undefined ? null : vr.v); }
      var en = cp.enable ? tri(ev1(cp.enable, cx)) : true;
      if (en === false) return { c: false, state: 'na', vars: vars, cx: cx, reset: true };
      if (en === null) return { c: null, state: 'insufficient', vars: vars, cx: cx, miss: missingOf(r, cp, cx, vars) };
      var w = cp.when ? tri(ev1(cp.when, cx)) : null, c = null, k = r.kind;
      var dt = st.lastM === null || st.lastM === undefined ? 0 : Math.max(0, m - st.lastM);
      if (k === 'cond') c = w;
      else if (k === 'noResponse') {
        if (w === false) { st.cmdM = null; st.sat = false; c = false; }
        else if (w === null) { c = null; if (st.cmdM !== null && st.cmdM !== undefined) st.cmdM += dt; }
        else {
          if (st.cmdM === null || st.cmdM === undefined) { st.cmdM = m; st.sat = false; }
          var ex = tri(ev1(cp.expect, cx));
          if (ex === true) { st.sat = true; c = false; }
          else if (st.sat) c = false;
          else if (ex === null) { c = null; st.cmdM += dt; }
          else c = (m - st.cmdM) >= r.withinMs;
        }
      } else if (k === 'noChange') {
        if (w === false) { st.base = null; c = false; }
        else if (w === null) { c = null; if (st.winM !== null && st.winM !== undefined) st.winM += dt; }
        else {
          var xv = ev1(cp.expect, cx), v = xv.err ? null : xv.v;
          if (!isNum(v)) { c = null; if (st.winM !== null && st.winM !== undefined) st.winM += dt; }
          else {
            if (st.base === null || st.base === undefined) { st.base = v; st.winM = m; }
            if (Math.abs(v - st.base) >= r.minDelta) { st.base = v; st.winM = m; }
            c = (m - st.winM) >= r.withinMs;
          }
        }
      } else if (k === 'recurrence') {
        st.stamps = st.stamps || [];
        if (w === null) { c = null; st.prevW = null; }
        else {
          if (w === true && st.prevW === false) { st.stamps.push(m); if (st.stamps.length > LIM.STAMPS) st.stamps.shift(); }
          st.prevW = w;
          while (st.stamps.length && m - st.stamps[0] > r.withinMs) st.stamps.shift();
          c = st.stamps.length >= r.count;
        }
      } else if (k === 'sequence') {
        var vals = cp.steps.map(function (s) { return tri(ev1(s, cx)); });
        var s0 = vals[0], unknown = vals.some(function (x) { return x === null; });
        st.stage = st.stage || 0;
        if (st.stage === 0) { if (s0 === true && !st.held) { st.stage = 1; st.stageM = m; } if (s0 === false) st.held = false; c = unknown && s0 !== false ? null : false; }
        else {
          if (s0 === false) { st.stage = 0; st.held = false; c = false; }
          else if (vals[st.stage] === null) { c = null; st.stageM += dt; }
          else {
            if (vals[st.stage] === true) { st.stage++; st.stageM = m; }
            if (st.stage >= cp.steps.length) { st.stage = 0; st.held = true; c = false; }
            else c = (m - st.stageM) >= r.withinMs;
          }
        }
      }
      if (c === null) return { c: null, state: 'insufficient', vars: vars, cx: cx, miss: missingOf(r, cp, cx, vars) };
      return { c: c, state: 'ok', vars: vars, cx: cx };
    }

    function snapshot(r, cp, cx) {
      var ev = [];
      cp.evidence.forEach(function (e) {
        var bare = e.c && e.c.ast && e.c.ast.t === 'ref' ? e.c.ast.n : null, g = bare ? cx.get(bare) : null;
        if (g) ev.push({ label: e.label, text: g.text === null || g.text === undefined ? '—' : clean(String(g.text), 40), q: g.q, expr: e.src });
        else { var res = ev1(e.c, cx); var v = res.err ? null : res.v; ev.push({ label: e.label, text: v === null || v === undefined ? '—' : clean(typeof v === 'number' ? String(Math.round(v * 1000) / 1000) : String(v), 40), q: v === null ? 'UNAVAILABLE' : 'GOOD', expr: e.src }); }
      });
      return ev;
    }
    function tagsOf(r) {
      var cp = compiled[r.id], seen = {}, out = [];
      var add = function (c) { if (!c) return; c.refs.forEach(function (x) { if (!seen[x] && !RESERVED.test(x)) { seen[x] = 1; out.push(x); } }); };
      [cp.enable, cp.when, cp.expect].concat(cp.steps).forEach(add); cp.vars.forEach(function (v) { add(v.c); }); cp.evidence.forEach(function (e) { add(e.c); });
      var vn = {}; r.vars.forEach(function (v) { vn[v.name] = 1; });
      return out.filter(function (x) { return !vn[x]; }).slice(0, 16);
    }
    function ruleText(r) {
      var p = { cond: 'condición sostenida', noResponse: 'orden sin confirmación', noChange: 'valor sin evolución', recurrence: 'repetición en ventana', sequence: 'secuencia incompleta' }[r.kind];
      var s = p + ' · ' + (r.kind === 'sequence' ? r.steps.join(' → ') : r.when);
      if (r.expect) s += ' → ' + r.expect;
      if (r.withinMs && r.kind !== 'cond') s += ' · ventana ' + r.withinMs + ' ms';
      if (r.forMs) s += ' · sostenida ' + r.forMs + ' ms';
      if (r.enable) s += ' · habilita: ' + r.enable;
      return clean(s, 400);
    }
    function pushHist(d) { hist.unshift(d); if (hist.length > LIM.HIST) hist.length = LIM.HIST; }
    function close(id, t, why, state) {
      var d = active[id]; if (!d) return; d.state = state || 'CLEARED'; d.clearedAt = t; d.closeReason = why; delete active[id]; pushHist(d);
    }

    function step(ev, t, m, info, force) {
      m = setTime(t, m);
      if (!force && lastEvalM !== null && m - lastEvalM < evalEveryMs) { stats.skipped++; return false; }
      var c0 = perf ? perf() : 0;
      var dtE = lastEvalM === null ? 0 : m - lastEvalM; lastEvalM = m; stats.evals++;
      var list = all(), seen = {}, base = makeBase(ev, info);
      list.forEach(function (r) {
        seen[r.id] = 1;
        var cp = compiled[r.id]; var st = rt[r.id] = rt[r.id] || { lastM: null, since: null, clearSince: null, prevC: undefined };
        var res; try { res = evalRule(r, cp, base, m, t, st); } catch (e) { res = { c: null, state: 'insufficient', miss: ['error interno: ' + String(e && e.message).slice(0, 60)], cx: null }; }
        var dt = st.lastM === null ? 0 : Math.max(0, m - st.lastM); st.lastM = m;
        var cur = active[r.id];
        if (res.state === 'na') {
          statuses[r.id] = { id: r.id, status: 'na', missing: [] };
          st.since = null; st.clearSince = null; st.prevC = false; st.cmdM = null; st.base = null; st.stage = 0; st.stamps = [];
          if (cur) close(r.id, t, 'la regla dejó de estar habilitada por su condición (' + r.enable + ')', 'CLOSED');
          return;
        }
        if (res.state === 'insufficient') {
          statuses[r.id] = { id: r.id, status: 'insufficient', missing: res.miss || [] };
          st.prevC = null; if (st.since !== null) st.since += dt; if (st.clearSince !== null) st.clearSince += dt;      // el tiempo sin dato no cuenta
          if (cur) { cur.dataLost = true; cur.insufficient = res.miss || []; cur.lastEvalAt = t; }
          return;
        }
        statuses[r.id] = { id: r.id, status: res.c ? 'active' : 'ok', missing: [] };
        if (res.c) {
          st.clearSince = null;
          if (st.since === null) { st.since = m; st.sinceT = t; st.onsetObserved = (st.prevC === false); }
          if (!cur && (m - st.since) >= r.forMs) {
            if (Object.keys(active).length >= LIM.ACTIVE) return;
            occ[r.id] = (occ[r.id] || 0) + 1; stats.activations++;
            var d = { id: r.id, occ: occ[r.id], key: r.id + '#' + occ[r.id], title: r.name, category: r.category, severity: r.severity, state: 'ACTIVE', builtin: !!r.builtin,
                      rule: ruleText(r), tags: tagsOf(r), evidence: snapshot(r, compiled[r.id], res.cx), expected: r.expected, detected: r.detected, msg: r.msg,
                      inference: r.detected || r.name, causes: r.causes.slice(), checks: r.checks.slice(), kb: r.kb.slice(), since: st.sinceT, sinceObserved: !!st.onsetObserved,
                      detectedAt: t, lastEvalAt: t, clearedAt: null, dataLost: false, insufficient: [],
                      note: st.onsetObserved ? 'La condición pasó de normal a anormal durante la observación.' : 'La condición ya se cumplía al iniciar la observación o tras una pérdida de datos: se desconoce desde cuándo.' };
            active[r.id] = d;
          } else if (cur) { cur.dataLost = false; cur.insufficient = []; cur.lastEvalAt = t; cur.evidence = snapshot(r, compiled[r.id], res.cx); }
        } else {
          st.since = null;
          if (cur) {
            if (st.clearSince === null) st.clearSince = m;
            if (m - st.clearSince >= r.clearForMs) { cur.dataLost = false; close(r.id, t, 'la condición volvió a normal'); st.clearSince = null; }
            else { cur.dataLost = false; cur.lastEvalAt = t; }
          }
        }
        st.prevC = res.c;
      });
      Object.keys(active).forEach(function (id) { if (!seen[id]) close(id, t, 'la regla fue deshabilitada o eliminada', 'CLOSED'); });
      Object.keys(rt).forEach(function (id) { if (!seen[id]) { delete rt[id]; delete statuses[id]; } });
      if (perf) { var cost = perf() - c0; stats.lastEvalCostMs = cost; if (cost > stats.maxEvalCostMs) stats.maxEvalCostMs = cost; }
      return true;
    }

    function sevSort(a, b) { return (SEV_RANK[b.severity] - SEV_RANK[a.severity]) || (b.detectedAt - a.detectedAt); }
    function decorate(d) {
      var o = JSON.parse(JSON.stringify(d)); o.manual = []; o.kbText = [];
      (o.kb || []).forEach(function (k) { var e = kbLookup(k); if (e) { o.manual.push({ key: k, title: e.title, refs: e.refs || [] }); o.kbText.push({ key: k, title: e.title, text: e.text }); } });
      return o;
    }
    function staticAsDiag(f) {
      return decorate({ id: f.id, occ: 1, key: f.id, title: f.title, category: 'logic', severity: f.severity, state: 'ACTIVE', builtin: true, source: 'program', rule: 'Análisis estático del programa (' + f.ruleKey + ')',
        tags: [], evidence: [{ label: 'Bloques', text: f.nodes.length + ' implicado(s)', q: 'GOOD', expr: '' }], expected: '', detected: f.detail, msg: f.detail, inference: f.detail, causes: [], checks: [], kb: f.kb,
        since: null, sinceObserved: false, detectedAt: lastT, lastEvalAt: lastT, clearedAt: null, dataLost: false, insufficient: [], note: 'Hecho observado en el programa cargado; no depende del estado del proceso.', nodes: f.nodes });
    }

    var api = {
      LIM: LIM,
      step: step,
      rules: function () { return rules.map(function (r) { return JSON.parse(JSON.stringify(r)); }); },
      builtinRules: function () { return builtins.map(function (r) { var o = JSON.parse(JSON.stringify(r)); o.enabled = !builtinOff[r.id]; return o; }); },
      statuses: function () { return JSON.parse(JSON.stringify(statuses)); },
      list: function (f) {
        f = f || {};
        var out = Object.keys(active).map(function (k) { return decorate(active[k]); }).concat(findings.map(staticAsDiag));
        return out.filter(function (d) { return (!f.category || d.category === f.category) && (!f.severity || d.severity === f.severity); }).sort(sevSort);
      },
      history: function (f) { f = f || {}; return hist.filter(function (d) { return (!f.category || d.category === f.category) && (!f.severity || d.severity === f.severity); }).map(decorate); },
      get: function (key) { var a = Object.keys(active).map(function (k) { return active[k]; }).concat(hist).filter(function (d) { return d.key === key || d.id === key; })[0]; return a ? decorate(a) : null; },
      summary: function () {
        var s = { total: 0, critical: 0, warning: 0, info: 0, byCategory: {}, dataLost: 0 };
        api.list().forEach(function (d) { s.total++; s[d.severity]++; s.byCategory[d.category] = (s.byCategory[d.category] || 0) + 1; if (d.dataLost) s.dataLost++; });
        return s;
      },
      availability: function () {
        var a = { rules: 0, ok: 0, active: 0, na: 0, insufficient: 0, disabled: 0, notEvaluated: 0 };
        builtins.concat(rules).forEach(function (r) {
          a.rules++;
          if ((r.builtin && builtinOff[r.id]) || (!r.builtin && r.enabled === false)) { a.disabled++; return; }
          var s = statuses[r.id]; if (!s) { a.notEvaluated++; return; }
          a[s.status]++;
        });
        return a;
      },
      stats: function () { return { evals: stats.evals, skipped: stats.skipped, activations: stats.activations, lastEvalCostMs: stats.lastEvalCostMs, maxEvalCostMs: stats.maxEvalCostMs, rules: rules.length, active: Object.keys(active).length, history: hist.length, findings: findings.length, evalEveryMs: evalEveryMs }; },
      validateRule: validateRule,
      /* Prueba una expresión con los valores actuales (solo lectura): {v, unknown, err} con v = true|false|número|texto|null (desconocido). */
      evalExpr: function (src, ev, info) { var c = X.compile(src); if (!c.ok) return { v: null, err: c.err, unknown: [] }; var r = X.evaluate(c, makeBase(ev || {}, info)({})); return { v: r.v === undefined ? null : r.v, unknown: r.unknown || [], err: r.err }; },
      nextId: function () { var n = 1; var used = {}; rules.forEach(function (r) { used[r.id] = 1; }); while (used['D' + String(n).padStart(4, '0')]) n++; return 'D' + String(n).padStart(4, '0'); },
      /* ── edición ── */
      add: function (raw, hasName) {
        if (rules.length >= LIM.RULES) throw new Error('máximo de reglas alcanzado (' + LIM.RULES + ')');
        var v = validateRule(raw, hasName); if (!v.rule) throw new Error(v.errors.join('; '));
        if (rules.some(function (r) { return r.id === v.rule.id; }) || builtins.some(function (b) { return b.id === v.rule.id; })) throw new Error('ya existe una regla con id ' + v.rule.id);
        if (nodeSum(rules) + v.nodes > LIM.NODES_SET) throw new Error('el conjunto de reglas supera la complejidad máxima');
        rules.push(v.rule); compiled[v.rule.id] = prepare(v.rule); return v.rule.id;
      },
      update: function (raw, hasName) {
        var v = validateRule(raw, hasName); if (!v.rule) throw new Error(v.errors.join('; '));
        var i = -1; rules.forEach(function (r, k) { if (r.id === v.rule.id) i = k; }); if (i < 0) throw new Error('no existe la regla ' + v.rule.id);
        var others = rules.filter(function (r, k) { return k !== i; }); if (nodeSum(others) + v.nodes > LIM.NODES_SET) throw new Error('el conjunto de reglas supera la complejidad máxima');
        rules[i] = v.rule; compiled[v.rule.id] = prepare(v.rule); delete rt[v.rule.id]; return true;
      },
      remove: function (id) { var n = rules.length; rules = rules.filter(function (r) { return r.id !== id; }); delete compiled[id]; delete rt[id]; return rules.length < n; },
      setEnabled: function (id, on) {
        if (builtinOff && builtins.some(function (b) { return b.id === id; })) { if (on) delete builtinOff[id]; else builtinOff[id] = true; return true; }
        for (var i = 0; i < rules.length; i++) if (rules[i].id === id) { rules[i].enabled = !!on; return true; }
        return false;
      },
      /* ── programa (IR) ── */
      setProgram: function (ir) { findings = ir ? analyzeProgram(ir) : []; return findings.length; },
      findings: function () { return findings.slice(); },
      /* ── exportación / importación ── */
      toJSON: function () { return { version: 1, kind: 'plc-core-mde.diag.rules', rules: rules.map(function (r) { return JSON.parse(JSON.stringify(r)); }), builtinDisabled: Object.keys(builtinOff) }; },
      exportText: function () { return JSON.stringify(api.toJSON(), null, 1); },
      /* Transaccional: o entra todo o no entra nada. mode: 'replace' | 'merge' (en merge, los id repetidos reciben un id nuevo). */
      importText: function (text, o) {
        o = o || {}; var mode = o.mode === 'merge' ? 'merge' : 'replace';
        if (typeof text !== 'string') throw new Error('la importación debe ser texto');
        if (text.length > LIM.IMPORT) throw new Error('archivo demasiado grande (máx. ' + LIM.IMPORT + ' caracteres)');
        var j; try { j = JSON.parse(text); } catch (e) { throw new Error('JSON inválido'); }
        if (!j || typeof j !== 'object' || Array.isArray(j) || j.kind !== 'plc-core-mde.diag.rules' || j.version !== 1) throw new Error('formato no reconocido (se esperaba plc-core-mde.diag.rules versión 1)');
        if (!Array.isArray(j.rules)) throw new Error('falta la lista de reglas');
        if (j.rules.length > LIM.RULES) throw new Error('demasiadas reglas (' + j.rules.length + '; máx. ' + LIM.RULES + ')');
        var errs = [], clean_ = [], ids = {}, nodes = 0;
        var base = mode === 'merge' ? rules.slice() : [];
        base.forEach(function (r) { ids[r.id] = 1; }); builtins.forEach(function (b) { ids[b.id] = 1; });
        j.rules.forEach(function (raw, i) {
          if (raw && typeof raw === 'object' && Object.keys(raw).some(function (k) { return BAD_KEYS[k]; })) { errs.push('regla ' + (i + 1) + ': claves no permitidas'); return; }
          var v = validateRule(raw, null);
          if (!v.rule) { errs.push('regla ' + (i + 1) + (raw && raw.id ? ' (' + raw.id + ')' : '') + ': ' + v.errors.join('; ')); return; }
          var r = v.rule;
          if (ids[r.id]) { if (mode === 'merge') { var n = 1; while (ids['D' + String(n).padStart(4, '0')]) n++; r.id = 'D' + String(n).padStart(4, '0'); } else { errs.push('regla ' + (i + 1) + ': id repetido ' + r.id); return; } }
          ids[r.id] = 1; nodes += v.nodes; clean_.push(r);
        });
        if (base.length + clean_.length > LIM.RULES) errs.push('el total supera el máximo de ' + LIM.RULES + ' reglas');
        if (nodeSum(base) + nodes > LIM.NODES_SET) errs.push('el conjunto supera la complejidad máxima');
        if (errs.length) { var e = new Error('importación rechazada: ' + errs.slice(0, 6).join(' | ') + (errs.length > 6 ? ' …(+' + (errs.length - 6) + ')' : '')); e.errors = errs; throw e; }
        rules = base.concat(clean_);
        if (mode === 'replace') { builtinOff = {}; (Array.isArray(j.builtinDisabled) ? j.builtinDisabled : []).forEach(function (id) { if (typeof id === 'string' && builtins.some(function (b) { return b.id === id; })) builtinOff[id] = true; }); }
        rebuild(); rt = {}; return clean_.length;
      },
      load: function (j) { if (!j) { rules = []; builtinOff = {}; rebuild(); rt = {}; return 0; } return api.importText(JSON.stringify(j), { mode: 'replace' }); },
      /* ── estado persistente: solo el historial acotado. Los diagnósticos activos NO se restauran: se reevalúan en vivo. ── */
      exportState: function () {
        var h = hist.slice(0, LIM.HIST).map(function (d) { return d; });
        Object.keys(active).forEach(function (k) { var d = JSON.parse(JSON.stringify(active[k])); d.state = 'CLOSED'; d.clearedAt = null; d.closeReason = 'la observación terminó con el diagnóstico activo (instante de normalización desconocido)'; h.unshift(d); });
        return { version: 1, occ: JSON.parse(JSON.stringify(occ)), history: h.slice(0, LIM.HIST) };
      },
      importState: function (s) {
        if (!s || s.version !== 1 || !Array.isArray(s.history)) return false;
        hist = s.history.slice(0, LIM.HIST).filter(function (d) { return d && typeof d === 'object' && typeof d.key === 'string' && typeof d.id === 'string'; });
        occ = {}; if (s.occ && typeof s.occ === 'object') Object.keys(s.occ).forEach(function (k) { if (!BAD_KEYS[k] && isNum(s.occ[k]) && /^[DS]\d{4}$/.test(k)) occ[k] = Math.min(1e9, Math.floor(s.occ[k])); });
        hist.forEach(function (d) { var n = Number(String(d.key).split('#')[1]) || 0; if (n > (occ[d.id] || 0)) occ[d.id] = n; });
        return true;
      },
      clearHistory: function () { hist = []; return true; },
      /* Reglas con TAGs que no existen en el registro (aviso, no error) */
      unknownTags: function (hasName) {
        var out = []; rules.forEach(function (r) { var v = validateRule(r, hasName); if (v.missing && v.missing.length) out.push({ id: r.id, missing: v.missing }); }); return out;
      }
    };
    return api;
  }

  return { createDiag: createDiag, validateRule: validateRule, analyzeProgram: analyzeProgram, BUILTIN: BUILTIN, LIM: LIM, KINDS: KINDS, CATS: CATS, SEVS: SEVS };
}));
