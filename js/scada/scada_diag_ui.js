/* PLC-CORE-MDE — Interfaz del diagnóstico experto (E9.4). Solo DOM API (sin innerHTML). Consume sup.diag (ScadaSup).
 * Solo SUPERVISA y RECOMIENDA: aquí no hay ningún control que escriba salidas, cambie consignas, reconozca alarmas o reinicie el PLC.
 * Tema claro/oscuro: usa las variables CSS de la página (--bg, --panel, --text, --green, --accent, --red…).
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory(require('./scada_diag.js'), require('./scada_diag_kb.js'));
  else root.ScadaDiagUi = factory(root.ScadaDiag, root.ScadaDiagKb);
}(typeof self !== 'undefined' ? self : this, function (DG, KB) {
  'use strict';
  var SEV_L = { critical: 'CRÍTICO', warning: 'AVISO', info: 'INFORMATIVO' }, SEV_C = { critical: 'p-bad', warning: 'p-warn', info: 'p-off' };
  var CAT_L = { comms: 'Comunicaciones', system: 'Sistema', logic: 'Lógica de control', process: 'Proceso', data: 'Datos y configuración' };
  var KIND_L = { cond: 'Condición sostenida', noResponse: 'Orden sin confirmación', noChange: 'Valor que no evoluciona', recurrence: 'Repetición en una ventana', sequence: 'Secuencia incompleta' };
  var KIND_H = { cond: 'Se dispara cuando la condición «Cuando» se cumple durante el tiempo indicado.', noResponse: 'Cuando la orden («Cuando») está activa y la confirmación no llega dentro de la ventana.',
    noChange: 'Mientras «Cuando» sea verdadera, el valor observado debe cambiar al menos «Cambio mínimo» dentro de la ventana.', recurrence: 'La condición pasa de falsa a verdadera «Veces» o más dentro de la ventana.',
    sequence: 'Cada paso (uno por línea) debe cumplirse en orden y dentro de la ventana; el primero arranca la secuencia.' };
  var ST_L = { ACTIVE: 'ACTIVO', CLEARED: 'RESUELTO', CLOSED: 'CERRADO' }, RS_L = { ok: 'evaluada · normal', active: 'evaluada · ACTIVA', na: 'no aplica (habilitación falsa)', insufficient: 'INFORMACIÓN INSUFICIENTE', disabled: 'deshabilitada' };
  function h(tag, a, kids) {
    var e = document.createElement(tag); a = a || {};
    Object.keys(a).forEach(function (k) { var v = a[k]; if (v === undefined || v === null || v === false) return; if (k === 'text') e.textContent = v; else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v); else if (k === 'value') e.value = v; else e.setAttribute(k, v === true ? '' : v); });
    (kids || []).forEach(function (c) { if (c) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); }); return e;
  }
  function hm(t) { if (!t) return '—'; var d = new Date(t), p = function (n) { return (n < 10 ? '0' : '') + n; }; return p(d.getDate()) + '/' + p(d.getMonth() + 1) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds()); }
  function download(name, text) { var b = new Blob([text], { type: 'application/json;charset=utf-8' }), a = h('a', { href: URL.createObjectURL(b), download: name }); document.body.appendChild(a); a.click(); setTimeout(function () { document.body.removeChild(a); URL.revokeObjectURL(a.href); }, 500); }
  function lines(s, max) { return String(s || '').split('\n').map(function (x) { return x.trim(); }).filter(Boolean).slice(0, max); }

  function mount(o) {
    var host = o.root, sup = o.sup, reg = o.registry, log = o.log || function () { }, D = sup.diag;
    host.textContent = '';
    var state = { view: 'active', cat: '', sev: '', sel: null, editing: null, lastFocus: null };
    var msg = h('div', { 'class': 'note', id: 'dg-msg', role: 'status', 'aria-live': 'polite' });
    function say(t) { msg.textContent = t; log('diagnóstico: ' + t); }
    var ro = function () { return sup.role && sup.role() === 'reader'; };
    function hasName(n) { return !!(reg && reg.byName && reg.byName(n)) || !!(reg && reg.get && reg.get(n)); }

    /* ── cabecera: aviso, resumen y disponibilidad de datos ── */
    var head = h('section', { 'class': 'card', id: 'dg-head' });
    head.appendChild(h('h2', { text: 'Diagnóstico inteligente (sistema experto offline)' }));
    head.appendChild(h('div', { 'class': 'note', id: 'dg-note', text: 'Motor de reglas determinista y explicable, sin red ni modelos externos. Solo SUPERVISA y RECOMIENDA: no escribe salidas, no cambia consignas, no reconoce alarmas, no ejecuta comandos ni reinicia el PLC. Las verificaciones sugeridas son orientativas y no constituyen una acción de seguridad. No reemplaza a un sistema de seguridad.' }));
    var sumRow = h('div', { 'class': 'row', id: 'dg-sum', style: 'margin-top:8px' }), avail = h('div', { 'class': 'note', id: 'dg-avail' }), roleBox = h('div', { 'class': 'note', id: 'dg-role' });
    head.appendChild(sumRow); head.appendChild(avail); head.appendChild(roleBox);

    /* ── lista de diagnósticos ── */
    var cardL = h('section', { 'class': 'card', id: 'dg-list' }); cardL.appendChild(h('h2', { text: 'Diagnósticos' }));
    var selView = h('select', { id: 'dg-view', 'aria-label': 'Ver', onchange: function () { state.view = this.value; paint(); } }, [h('option', { value: 'active', text: 'Activos' }), h('option', { value: 'hist', text: 'Historial' })]);
    var selCat = h('select', { id: 'dg-filter-cat', 'aria-label': 'Categoría', onchange: function () { state.cat = this.value; paint(); } }, [h('option', { value: '', text: 'todas las categorías' })].concat(DG.CATS.map(function (c) { return h('option', { value: c, text: CAT_L[c] }); })));
    var selSev = h('select', { id: 'dg-filter-sev', 'aria-label': 'Severidad', onchange: function () { state.sev = this.value; paint(); } }, [h('option', { value: '', text: 'todas las severidades' })].concat(DG.SEVS.map(function (c) { return h('option', { value: c, text: SEV_L[c] }); })));
    cardL.appendChild(h('div', { 'class': 'row' }, [h('label', {}, ['Ver ', selView]), selCat, selSev, h('button', { type: 'button', id: 'dg-clear-hist', text: 'Vaciar historial de diagnósticos', onclick: function () { try { D.clearHistory(); say('historial de diagnósticos vaciado'); } catch (e) { say(e.message); } paint(); } })]));
    var tb = h('tbody', { id: 'dg-rows' });
    cardL.appendChild(h('table', { id: 'dg-table' }, [h('thead', {}, [h('tr', {}, ['Severidad', 'Categoría', 'Diagnóstico', 'Estado', 'Desde', 'TAGs'].map(function (t) { return h('th', { text: t }); }))]), tb]));
    var empty = h('div', { 'class': 'note', id: 'dg-empty' }); cardL.appendChild(empty);

    /* ── detalle / evidencia ── */
    var det = h('section', { 'class': 'card', id: 'dg-detail', 'aria-live': 'polite' });

    /* ── reglas ── */
    var cardR = h('section', { 'class': 'card', id: 'dg-rules' }); cardR.appendChild(h('h2', { text: 'Reglas de diagnóstico' }));
    var rtb = h('tbody', { id: 'dg-rule-rows' });
    var fileImp = h('input', { type: 'file', id: 'dg-import', accept: '.json,application/json', 'aria-label': 'Importar reglas', onchange: function () { importFile(this); } });
    var impMode = h('select', { id: 'dg-import-mode', 'aria-label': 'Modo de importación' }, [h('option', { value: 'replace', text: 'reemplazar mis reglas' }), h('option', { value: 'merge', text: 'agregar a las existentes' })]);
    var filePrg = h('input', { type: 'file', id: 'dg-prog', accept: '.plc,.json,application/json', 'aria-label': 'Cargar programa para análisis estático', onchange: function () { progFile(this); } });
    cardR.appendChild(h('div', { 'class': 'row' }, [h('button', { type: 'button', id: 'dg-new', text: 'Nueva regla', onclick: function () { openForm(null); } }),
      h('button', { type: 'button', id: 'dg-export', text: 'Exportar reglas', onclick: function () { download('reglas_diagnostico.json', D.exportText()); say('reglas exportadas'); } }),
      h('label', {}, ['Importar ', fileImp]), impMode]));
    cardR.appendChild(h('div', { 'class': 'row', style: 'margin-top:6px' }, [h('label', {}, ['Análisis estático del programa (.plc) ', filePrg]), h('button', { type: 'button', id: 'dg-prog-clear', text: 'Quitar programa', onclick: function () { D.setProgram(null); say('análisis del programa quitado'); paint(); } })]));
    cardR.appendChild(h('div', { 'class': 'note', text: 'El análisis estático lee el programa de un archivo .plc (no se pide al PLC ni se modifica). Es opcional: sin programa, solo se evalúan las reglas de proceso, comunicaciones y sistema.' }));
    cardR.appendChild(h('table', { id: 'dg-rule-table' }, [h('thead', {}, [h('tr', {}, ['ID', 'Regla', 'Tipo', 'Sev.', 'Estado de la regla', 'Acciones'].map(function (t) { return h('th', { text: t }); }))]), rtb]));
    var formBox = h('div', { id: 'dg-formbox' }); cardR.appendChild(formBox);

    host.appendChild(head); host.appendChild(cardL); host.appendChild(det); host.appendChild(cardR); host.appendChild(msg);

    var sigs = {};
    function same(k, v) { if (sigs[k] === v) return true; sigs[k] = v; return false; }
    function pill(cls, t, id) { return h('span', { 'class': 'pill ' + cls, text: t, id: id }); }
    function paintHead() {
      var s = D.summary(), a = D.availability(); if (same('head', JSON.stringify([s, a, ro(), state.view]))) return;
      sumRow.textContent = '';
      sumRow.appendChild(pill(s.critical ? 'p-bad' : 'p-off', 'CRÍTICOS: ' + s.critical, 'dg-s-crit')); sumRow.appendChild(pill(s.warning ? 'p-warn' : 'p-off', 'AVISOS: ' + s.warning, 'dg-s-warn'));
      sumRow.appendChild(pill('p-off', 'INFORMATIVOS: ' + s.info, 'dg-s-info')); sumRow.appendChild(pill(s.dataLost ? 'p-warn' : 'p-off', 'SIN DATO ACTUAL: ' + s.dataLost, 'dg-s-nodata'));
      sumRow.appendChild(pill(!s.total ? 'p-ok' : 'p-off', s.total ? 'TOTAL: ' + s.total : 'SIN DIAGNÓSTICOS ACTIVOS', 'dg-s-total'));
      var ev = a.ok + a.active;
      avail.textContent = 'Disponibilidad de datos: ' + a.rules + ' reglas · ' + ev + ' evaluables ahora · ' + a.insufficient + ' con INFORMACIÓN INSUFICIENTE · ' + a.na + ' no aplican · ' + a.disabled + ' deshabilitadas' + (a.notEvaluated ? ' · ' + a.notEvaluated + ' sin evaluar aún' : '') +
        '. Una regla con información insuficiente no concluye nada (ni «normal» ni «falla»). Evaluación cada ' + D.stats().evalEveryMs + ' ms con reloj monotónico; marcas de tiempo del reloj del navegador.';
      var rd = ro(); roleBox.textContent = rd ? 'PESTAÑA LECTORA: las reglas se editan en la pestaña escritora; aquí solo se consulta.' : ''; roleBox.style.display = rd ? '' : 'none';
      [].forEach.call(host.querySelectorAll('[data-wr]'), function (b) { b.disabled = rd; }); [].forEach.call([fileImp, impMode, $('dg-new'), $('dg-clear-hist')], function (b) { if (b) b.disabled = rd; });
    }
    function $(id) { return host.querySelector('#' + id); }
    function paintList() {
      var f = { category: state.cat || undefined, severity: state.sev || undefined }, list = state.view === 'hist' ? D.history(f) : D.list(f);
      if (same('list', JSON.stringify([state.view, state.sel, list.map(function (d) { return [d.key, d.state, d.dataLost, d.severity, d.since, d.clearedAt]; })]))) return;
      tb.textContent = '';
      list.forEach(function (d) {
        var tr = h('tr', { 'data-key': d.key, tabindex: '0', 'class': state.sel === d.key ? 'dg-sel' : '', style: 'cursor:pointer' + (state.sel === d.key ? ';background:var(--panel2)' : ''), onclick: function () { state.sel = d.key; paint(); }, onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); state.sel = d.key; paint(); } } });
        tr.appendChild(h('td', {}, [pill(SEV_C[d.severity], SEV_L[d.severity])])); tr.appendChild(h('td', { text: CAT_L[d.category] || d.category }));
        tr.appendChild(h('td', { text: d.title + (d.dataLost ? ' · sin dato actual' : '') })); tr.appendChild(h('td', { text: (ST_L[d.state] || d.state) + (d.state === 'CLOSED' ? ' (' + (d.closeReason || '').slice(0, 30) + ')' : '') }));
        tr.appendChild(h('td', { text: d.source === 'program' ? 'programa' : hm(d.since || d.detectedAt) + (d.sinceObserved ? '' : ' (inicio no observado)') })); tr.appendChild(h('td', { text: (d.tags || []).join(', ') || '—' }));
        tb.appendChild(tr);
      });
      empty.textContent = list.length ? '' : (state.view === 'hist' ? 'El historial de diagnósticos está vacío.' : 'No hay diagnósticos activos. Esto significa que las reglas evaluables no detectan anomalías; revise «información insuficiente» para ver qué no se está pudiendo evaluar.');
    }
    function sec(title, kids, cls) { return h('div', { 'class': cls || '', style: 'margin-top:10px' }, [h('div', { style: 'font-weight:700;font-size:12px;color:var(--text-mid);text-transform:uppercase;letter-spacing:.05em', text: title })].concat(kids)); }
    function ul(items) { var u = h('ul', { style: 'margin:4px 0 0 18px;padding:0' }); items.forEach(function (t) { u.appendChild(h('li', { text: t })); }); return u; }
    function paintDetail() {
      var d = state.sel ? D.get(state.sel) : null; if (same('det', JSON.stringify([state.sel, d]))) return;
      det.textContent = ''; det.appendChild(h('h2', { text: 'Evidencia y explicación' }));
      if (!d) { det.appendChild(h('div', { 'class': 'note', id: 'dg-detail-empty', text: 'Seleccione un diagnóstico para ver la evidencia observada, la inferencia de la regla, las causas posibles (hipótesis) y las verificaciones recomendadas.' })); return; }
      det.appendChild(h('div', { 'class': 'row' }, [pill(SEV_C[d.severity], SEV_L[d.severity]), h('b', { text: d.title }), h('span', { 'class': 'note', text: d.key + ' · ' + (CAT_L[d.category] || d.category) + ' · ' + (ST_L[d.state] || d.state) })]));
      det.appendChild(sec('Regla aplicada', [h('div', { 'class': 'note', text: d.rule })]));
      det.appendChild(sec('Cronología (reloj del navegador)', [h('div', { 'class': 'note', text: 'Desde: ' + (d.since ? hm(d.since) : '—') + ' · detectado: ' + hm(d.detectedAt) + (d.clearedAt ? ' · cerrado: ' + hm(d.clearedAt) : '') + ' · última evaluación: ' + hm(d.lastEvalAt) }), h('div', { 'class': 'note', text: d.note || '' })]));
      if (d.dataLost) det.appendChild(sec('Información insuficiente ahora', [h('div', { 'class': 'note', text: 'Faltan datos confiables para reevaluar este diagnóstico; se conserva su último estado: ' + (d.insufficient || []).join(', ') })]));
      if (d.closeReason) det.appendChild(sec('Motivo de cierre', [h('div', { 'class': 'note', text: d.closeReason })]));
      var et = h('table', { id: 'dg-evidence' }, [h('thead', {}, [h('tr', {}, ['Dato', 'Valor', 'Calidad'].map(function (t) { return h('th', { text: t }); }))]), h('tbody', {}, (d.evidence || []).map(function (e) { return h('tr', {}, [h('td', { text: e.label }), h('td', { text: e.text }), h('td', {}, [h('span', { 'class': 'q q-' + e.q, text: e.q })])]); }))]);
      det.appendChild(sec('OBSERVADO — evidencia medida al detectar', [et]));
      if (d.expected || d.detected) det.appendChild(sec('Condición esperada y detectada', [h('div', { 'class': 'note', text: 'Esperada: ' + (d.expected || '—') }), h('div', { 'class': 'note', text: 'Detectada: ' + (d.detected || '—') })]));
      det.appendChild(sec('INFERENCIA de la regla', [h('div', { 'class': 'note', text: (d.inference || d.title) + ' (conclusión de la regla a partir de lo observado; no es una medición ni afirma que un componente esté fallado).' })]));
      if (d.causes && d.causes.length) det.appendChild(sec('HIPÓTESIS — causas posibles (no confirmadas)', [ul(d.causes)]));
      if (d.checks && d.checks.length) det.appendChild(sec('Verificaciones recomendadas (orientativas)', [ul(d.checks)]));
      if (d.kbText && d.kbText.length) d.kbText.forEach(function (k, i) {
        var m = d.manual[i], refs = h('ul', { style: 'margin:4px 0 0 18px;padding:0' });
        (m.refs || []).forEach(function (r) { var li = h('li'); if (r.t === 'manual') li.appendChild(h('a', { href: 'manual.html#' + r.a, target: '_blank', rel: 'noopener', text: 'Manual › ' + r.h })); else li.appendChild(document.createTextNode('Documento ' + r.f + ' › ' + r.h)); refs.appendChild(li); });
        det.appendChild(sec('Base de conocimiento: ' + k.title, [h('div', { 'class': 'note', text: k.text }), refs]));
      });
      if (d.nodes && d.nodes.length) det.appendChild(sec('Bloques implicados (posición en el programa)', [h('div', { 'class': 'note', text: d.nodes.join(', ') })]));
      det.appendChild(h('div', { 'class': 'note', style: 'margin-top:10px', text: 'Este panel no contiene acciones sobre el PLC. Para actuar, use los procedimientos habituales de la instalación.' }));
    }

    /* ── reglas: tabla ── */
    function paintRules() {
      var st = D.statuses(), all = D.builtinRules().concat(D.rules()); if (same('rules', JSON.stringify([st, all.map(function (r) { return [r.id, r.name, r.enabled, r.severity]; }), ro()]))) return;
      rtb.textContent = '';
      all.forEach(function (r) {
        var rs = r.enabled === false ? { status: 'disabled', missing: [] } : (st[r.id] || { status: 'ok', missing: [] }), tr = h('tr', { 'data-rule': r.id });
        tr.appendChild(h('td', { text: r.id })); tr.appendChild(h('td', { text: r.name + (r.builtin ? ' · sistema' : '') })); tr.appendChild(h('td', { text: KIND_L[r.kind] || r.kind })); tr.appendChild(h('td', {}, [pill(SEV_C[r.severity], SEV_L[r.severity])]));
        tr.appendChild(h('td', { text: (RS_L[rs.status] || rs.status) + (rs.missing && rs.missing.length ? ' — falta: ' + rs.missing.slice(0, 3).join(', ') : ''), 'class': rs.status === 'insufficient' ? 'dg-insuf' : '' }));
        var acts = h('td', { 'class': 'sup-acts' });
        acts.appendChild(h('button', { type: 'button', 'data-wr': '1', disabled: ro(), 'data-act': 'toggle', text: r.enabled === false ? 'Habilitar' : 'Deshabilitar', onclick: function () { try { D.setEnabled(r.id, r.enabled === false); say('regla ' + r.id + (r.enabled === false ? ' habilitada' : ' deshabilitada')); } catch (e) { say(e.message); } paint(); } }));
        if (!r.builtin) {
          acts.appendChild(h('button', { type: 'button', 'data-wr': '1', disabled: ro(), 'data-act': 'edit', text: 'Editar', onclick: function () { openForm(r); } }));
          acts.appendChild(h('button', { type: 'button', 'data-wr': '1', disabled: ro(), 'data-act': 'del', text: 'Eliminar', onclick: function () { try { D.remove(r.id); say('regla ' + r.id + ' eliminada'); } catch (e) { say(e.message); } paint(); } }));
        }
        tr.appendChild(acts); rtb.appendChild(tr);
      });
    }

    /* ── editor visual de reglas (sin JavaScript: solo expresiones HmiExpr validadas) ── */
    function openForm(rule) {
      state.editing = rule ? rule.id : null; formBox.textContent = '';
      var r = rule || { id: D.nextId(), name: '', category: 'process', severity: 'warning', kind: 'cond', when: '', expect: '', steps: [], forMs: 0, clearForMs: 0, withinMs: 5000, minDelta: 1, count: 3, enable: '', vars: [], evidence: [], causes: [], checks: [], kb: [], expected: '', detected: '' };
      var F = {}, fl = function (label, el, hint, id) { return h('label', { style: 'display:flex;flex-direction:column;gap:3px;font-size:12px;min-width:150px' }, [label, el, hint ? h('span', { 'class': 'note', style: 'margin:0', text: hint }) : null]); };
      var inp = function (id, v, type, w) { var e = h(type === 'area' ? 'textarea' : 'input', { id: id, value: v === undefined ? '' : v, type: type === 'area' ? undefined : (type || 'text'), rows: type === 'area' ? 3 : undefined, style: 'width:' + (w || '16em') + ';background:var(--bg2);color:var(--text);border:1px solid var(--border2);border-radius:6px;padding:4px 6px;font:inherit', oninput: validate, onfocus: function () { state.lastFocus = e; } }); F[id] = e; return e; };
      var sel = function (id, opts, v) { var e = h('select', { id: id, onchange: function () { kindShow(); validate(); } }, opts.map(function (p) { return h('option', { value: p[0], text: p[1], selected: p[0] === v }); })); F[id] = e; return e; };
      var sFor = inp('dg-f-for', (r.forMs || 0) / 1000, 'number', '6em'), sClr = inp('dg-f-clear', (r.clearForMs || 0) / 1000, 'number', '6em'), sWin = inp('dg-f-within', (r.withinMs || 5000) / 1000, 'number', '6em');
      var kindSel = sel('dg-f-kind', DG.KINDS.map(function (k) { return [k, KIND_L[k]]; }), r.kind);
      var kh = h('div', { 'class': 'note', id: 'dg-f-kindhelp' });
      var gWhen = fl('Cuando (expresión)', inp('dg-f-when', r.when, 'text', '26em'), 'Ej.: BOMBA_ON && !NIVEL_ALTO — TAGs por nombre, y SYS_LINK, SYS_RUN…'), gExp = fl('Confirmación / valor observado', inp('dg-f-expect', r.expect, 'text', '20em'));
      var gSteps = fl('Pasos (uno por línea)', inp('dg-f-steps', (r.steps || []).join('\n'), 'area', '26em')), gDelta = fl('Cambio mínimo', inp('dg-f-delta', r.minDelta === undefined ? 1 : r.minDelta, 'number', '6em')), gCnt = fl('Veces', inp('dg-f-count', r.count || 3, 'number', '5em'));
      var tagSel = h('select', { id: 'dg-f-tags', 'aria-label': 'TAGs disponibles' }, [h('option', { value: '', text: '— insertar TAG —' })].concat(reg.list().map(function (t) { return h('option', { value: t.name, text: t.name + (t.unit ? ' (' + t.unit + ')' : '') }); })).concat(['SYS_LINK', 'SYS_LINK_OK', 'SYS_RUN', 'SYS_SCAN', 'SYS_SCAN_FROZEN', 'SYS_AGE_MS', 'SYS_TAGS_BAD', 'SYS_TAGS_UNAVAIL'].map(function (n) { return h('option', { value: n, text: n + ' (sistema)' }); })));
      function ins(txt) { var e = state.lastFocus && formBox.contains(state.lastFocus) && /^(INPUT|TEXTAREA)$/.test(state.lastFocus.tagName) && state.lastFocus.type !== 'number' ? state.lastFocus : F['dg-f-when']; var s = e.selectionStart === undefined || e.selectionStart === null ? e.value.length : e.selectionStart, t = e.selectionEnd === undefined || e.selectionEnd === null ? s : e.selectionEnd; e.value = e.value.slice(0, s) + txt + e.value.slice(t); e.focus(); try { e.setSelectionRange(s + txt.length, s + txt.length); } catch (x) { /* */ } validate(); }
      tagSel.onchange = function () { if (this.value) ins(this.value); this.value = ''; };
      var ops = h('div', { 'class': 'row', id: 'dg-f-ops' }, [tagSel].concat(['&&', '||', '!', '==', '!=', '>', '<', '>=', '<=', '(', ')', '.q', '.ok'].map(function (op) { return h('button', { type: 'button', text: op, 'aria-label': 'insertar ' + op, style: 'padding:2px 8px', onclick: function () { ins(op === '&&' || op === '||' || /^[=!<>]/.test(op) && op !== '!' ? ' ' + op + ' ' : op); } }); })));
      var kbBox = h('select', { id: 'dg-f-kb', multiple: true, size: 4, 'aria-label': 'Conocimiento relacionado', style: 'background:var(--bg2);color:var(--text);border:1px solid var(--border2);border-radius:6px' }, KB.entries().map(function (e) { return h('option', { value: e.key, text: e.title, selected: (r.kb || []).indexOf(e.key) >= 0 }); })); F['dg-f-kb'] = kbBox;
      var varsTxt = (r.vars || []).map(function (v) { return v.name + ' = ' + v.expr; }).join('\n'), evTxt = (r.evidence || []).map(function (e) { return e.label + ' = ' + e.expr; }).join('\n');
      var out = h('div', { 'class': 'sup-form', id: 'dg-form', style: 'flex-direction:column;align-items:stretch' }, [
        h('div', { 'class': 'note', text: (rule ? 'Editando ' : 'Nueva regla ') + r.id + '. Las condiciones son expresiones seguras (sin programación ni JavaScript). Un dato no confiable da «desconocido» y la regla queda en información insuficiente.' }),
        h('div', { 'class': 'row' }, [fl('Nombre', inp('dg-f-name', r.name, 'text', '22em')), fl('Categoría', sel('dg-f-cat', DG.CATS.map(function (c) { return [c, CAT_L[c]]; }), r.category)), fl('Severidad', sel('dg-f-sev', DG.SEVS.map(function (c) { return [c, SEV_L[c]]; }), r.severity)), fl('Tipo', kindSel)]), kh,
        ops, h('div', { 'class': 'row' }, [gWhen, gExp, gSteps, gDelta, gCnt]),
        h('div', { 'class': 'row' }, [fl('Sostener (s)', sFor, 'tiempo que debe mantenerse'), fl('Normal durante (s)', sClr, 'para dar por resuelto'), fl('Ventana (s)', sWin), fl('Habilitar solo si', inp('dg-f-enable', r.enable, 'text', '20em'), 'vacío = siempre')]),
        h('div', { 'class': 'row' }, [fl('Variables derivadas (nombre = expr)', inp('dg-f-vars', varsTxt, 'area', '24em'), 'máx. ' + DG.LIM.VARS), fl('Evidencia (etiqueta = expr)', inp('dg-f-evid', evTxt, 'area', '24em'), 'máx. ' + DG.LIM.EVID)]),
        h('div', { 'class': 'row' }, [fl('Esperado', inp('dg-f-expected', r.expected, 'text', '22em')), fl('Detectado', inp('dg-f-detected', r.detected, 'text', '22em'))]),
        h('div', { 'class': 'row' }, [fl('Causas posibles (una por línea)', inp('dg-f-causes', (r.causes || []).join('\n'), 'area', '24em')), fl('Verificaciones (una por línea)', inp('dg-f-checks', (r.checks || []).join('\n'), 'area', '24em')), fl('Conocimiento', kbBox)]),
        h('div', { 'class': 'note', id: 'dg-f-msg', role: 'status', 'aria-live': 'polite' }),
        h('div', { 'class': 'row' }, [h('button', { type: 'button', id: 'dg-f-test', text: 'Probar con valores actuales', onclick: test }), h('button', { type: 'button', id: 'dg-f-ok', text: 'Guardar regla', onclick: save }), h('button', { type: 'button', id: 'dg-f-cancel', text: 'Cancelar', onclick: function () { formBox.textContent = ''; state.editing = null; } })])]);
      formBox.appendChild(out);
      function kindShow() { var k = F['dg-f-kind'].value; kh.textContent = KIND_H[k]; var vis = function (el, on) { el.style.display = on ? '' : 'none'; };
        vis(gWhen, k !== 'sequence'); vis(gExp, k === 'noResponse' || k === 'noChange'); vis(gSteps, k === 'sequence'); vis(gDelta, k === 'noChange'); vis(gCnt, k === 'recurrence'); vis(sWin.parentNode, k !== 'cond'); }
      function collect() {
        var k = F['dg-f-kind'].value, g = function (id) { return F[id].value; }, pairs = function (txt, max, a, b) { return lines(txt, max).map(function (l) { var i = l.indexOf('='), x = i > 0 ? l.slice(0, i).trim() : ''; return i > 0 ? (function () { var q = {}; q[a] = x; q[b] = l.slice(i + 1).trim(); return q; }()) : (function () { var q = {}; q[a] = l.trim(); q[b] = l.trim(); return q; }()); }); };
        var raw = { id: r.id, name: g('dg-f-name'), category: g('dg-f-cat'), severity: g('dg-f-sev'), kind: k, enabled: rule ? rule.enabled !== false : true, when: g('dg-f-when').trim(), expect: g('dg-f-expect').trim(), enable: g('dg-f-enable').trim(),
          forMs: Math.round(Number(g('dg-f-for')) * 1000) || 0, clearForMs: Math.round(Number(g('dg-f-clear')) * 1000) || 0, vars: pairs(g('dg-f-vars'), DG.LIM.VARS + 1, 'name', 'expr'), evidence: pairs(g('dg-f-evid'), DG.LIM.EVID + 1, 'label', 'expr'),
          expected: g('dg-f-expected'), detected: g('dg-f-detected'), causes: lines(g('dg-f-causes'), DG.LIM.LIST + 1), checks: lines(g('dg-f-checks'), DG.LIM.LIST + 1), kb: [].filter.call(kbBox.options, function (x) { return x.selected; }).map(function (x) { return x.value; }) };
        if (k === 'sequence') raw.steps = lines(g('dg-f-steps'), DG.LIM.STEPS + 1);
        if (k !== 'cond') raw.withinMs = Math.round(Number(g('dg-f-within')) * 1000) || 0;
        if (k === 'noChange') raw.minDelta = Number(g('dg-f-delta')); if (k === 'recurrence') raw.count = Math.round(Number(g('dg-f-count')));
        return raw;
      }
      function validate() { var v = D.validateRule(collect(), hasName), m = F['dg-f-kind'] && formBox.querySelector('#dg-f-msg'); if (!m) return null;
        m.textContent = v.errors.length ? 'Corregir: ' + v.errors.slice(0, 4).join(' · ') : (v.missing && v.missing.length ? 'Aviso: no existen estos TAGs en el registro actual: ' + v.missing.join(', ') + ' (la regla quedará en información insuficiente).' : 'Regla válida (' + v.nodes + ' nodos de expresión).');
        m.style.color = v.errors.length ? 'var(--red)' : ''; var ok = $('dg-f-ok'); if (ok) ok.disabled = !!v.errors.length || ro(); return v; }
      function test() { var raw = collect(), m = formBox.querySelector('#dg-f-msg'), ev = sup.lastEval(), info = sup.lastInfo ? sup.lastInfo() : null, targets = raw.kind === 'sequence' ? raw.steps : [raw.when, raw.expect].filter(Boolean), outp = [];
        targets.forEach(function (src) { var r2 = D.evalExpr(src, ev, info); outp.push('«' + src + '» → ' + (r2.err ? 'error: ' + r2.err : r2.v === null ? 'DESCONOCIDO (sin información suficiente' + (r2.unknown.length ? '; no existen: ' + r2.unknown.join(', ') : '') + ')' : String(r2.v))); });
        m.textContent = 'Prueba con valores actuales (solo lectura): ' + outp.join(' · '); }
      function save() { var v = validate(); if (!v || !v.rule) return; try { if (rule) D.update(collect(), hasName); else D.add(collect(), hasName); say('regla ' + r.id + ' guardada'); formBox.textContent = ''; state.editing = null; paint(); } catch (e) { formBox.querySelector('#dg-f-msg').textContent = 'No se pudo guardar: ' + e.message; } }
      kindShow(); validate();
    }

    /* ── importación y programa ── */
    function readText(inputEl, maxBytes, cb) {
      var f = inputEl.files && inputEl.files[0]; inputEl.value = ''; if (!f) return;
      if (f.size > maxBytes) { say('archivo demasiado grande (' + f.size + ' B; máx. ' + maxBytes + ' B)'); return; }
      var fr = new FileReader(); fr.onload = function () { cb(String(fr.result)); }; fr.onerror = function () { say('no se pudo leer el archivo'); }; fr.readAsText(f);
    }
    function importFile(el) { readText(el, DG.LIM.IMPORT, function (t) { try { var n = D.importText(t, { mode: impMode.value }); say(n + ' regla(s) importada(s)'); } catch (e) { say(e.message); } paint(); }); }
    function progFile(el) { readText(el, 1048576, function (t) { try { var j = JSON.parse(t), ir = j && j.ir ? j.ir : j; if (!ir || !ir.program || !Array.isArray(ir.program.nodes)) throw new Error('el archivo no contiene un programa (ir.program.nodes)'); var n = D.setProgram(ir); say('programa analizado: ' + n + ' hallazgo(s)'); } catch (e) { say('programa no válido: ' + e.message); } paint(); }); }

    function paint() { paintHead(); paintList(); paintDetail(); paintRules(); }
    sup.onChange(function () { try { paint(); } catch (e) { /* */ } });
    var timer = setInterval(function () { try { paint(); } catch (e) { /* */ } }, 1000);
    paint();
    return { summary: function () { return D.summary(); }, paint: paint, select: function (k) { state.sel = k; paint(); }, openForm: openForm, destroy: function () { clearInterval(timer); host.textContent = ''; } };
  }
  return { mount: mount };
}));
