/* PLC-CORE-MDE — Interfaz «Procesos» del simulador (E9.5-C). SOLO SIMULADOR. Solo DOM API (sin innerHTML). Consume SimProcess (motor) vía window.__PLC_SHELL.processEngine. */
(function (root) {
  'use strict';
  function h(tag, a, kids) {
    var e = document.createElement(tag); a = a || {};
    Object.keys(a).forEach(function (k) { var v = a[k]; if (v === undefined || v === null || v === false) return; if (k === 'text') e.textContent = v; else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v); else e.setAttribute(k, v === true ? '' : v); });
    (kids || []).forEach(function (c) { if (c) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); }); return e;
  }
  var RUN_L = { stopped: 'DETENIDO', running: 'EN MARCHA', paused: 'EN PAUSA', error: 'ERROR NUMÉRICO' };
  function mount(o) {
    var host = o.root, CK = o.clock || null, eng = o.engine, SS = o.state, SP = o.lib, EX = o.examples || {}, X = o.expr, A = {};
    host.textContent = '';
    var st = h('div', { id: 'pr-msg', 'class': 'note', role: 'status', 'aria-live': 'polite' });
    function say(t, bad) { st.textContent = t; st.className = 'note' + (bad ? ' bad' : ''); }
    host.appendChild(h('h2', { text: 'Simulación de procesos' }));
    host.appendChild(h('p', { id: 'pr-warn', 'class': 'note', text: 'PROCESO SIMULADO: un modelo matemático mueve las entradas del PLC simulado (X1, X2, AI0) a partir de sus salidas. No es hardware ni la planta real. El modelo nunca escribe salidas del PLC; el diagnóstico solo ve lo que el PLC observa.' }));
    var sel = h('select', { id: 'pr-ex', 'aria-label': 'Ejemplo de proceso' }, Object.keys(EX).map(function (k) { return h('option', { value: k, text: EX[k].name || k }); }));
    var ta = h('textarea', { id: 'pr-json', rows: 14, spellcheck: 'false', 'aria-label': 'Modelo del proceso (JSON)', style: 'width:100%;font-family:monospace;font-size:12px' });
    var errs = h('ul', { id: 'pr-errs' });
    function show(raw) { ta.value = typeof raw === 'string' ? raw : JSON.stringify(raw, null, 1); }
    function validateText() { var r = SP.validate(ta.value); errs.textContent = ''; (r.errors || []).forEach(function (e) { errs.appendChild(h('li', { 'class': 'bad', text: e })); }); (r.warnings || []).forEach(function (e) { errs.appendChild(h('li', { text: 'Aviso: ' + e })); }); say(r.ok ? 'Modelo válido (' + r.model.elements.length + ' elementos, ' + r.model.sensors.length + ' sensores, ' + r.model.faults.length + ' fallas simuladas).' : 'Modelo INVÁLIDO: no se cargó nada.', !r.ok); return r; }
    function load() { var v = validateText(); if (!v.ok) return; var r = eng.load(ta.value); if (!r.ok) { say(r.errors[0], true); return; } say('Modelo «' + r.model.name + '» cargado y detenido. Presione «Iniciar» para que gobierne X1/X2/AI0.'); paint(); }
    var b = function (label, fn, id) { return h('button', { type: 'button', id: id, onclick: fn, text: label }); };
    var edHost = h('div', { id: 'pr-editor' }), ED = null, EDM = o.editor || null;
    function fromJson() { var r = SP.validate(ta.value); if (!r.ok) { say('El JSON no es válido: ' + r.errors[0], true); validateText(); return false; } if (ED) ED.set(JSON.parse(ta.value)); say('JSON aplicado al editor visual.'); return true; }
    host.appendChild(h('div', { 'class': 'pr-row' }, [h('label', { 'for': 'pr-ex', text: 'Ejemplo: ' }), sel, b('Cargar en el editor', function () { var m = EX[sel.value]; if (m) { show(m); validateText(); if (ED) ED.set(m); } }, 'pr-ld'),
      b('Proceso nuevo (vacío)', function () { if (ED) { ED.set(EDM.blank('Mi proceso')); } show(EDM ? EDM.blank('Mi proceso') : ''); }, 'ed-new'), b('Cargar el modelo en el simulador', function () { if (ED) show(ED.model()); load(); }, 'ed-load')]));
    host.appendChild(edHost);
    var adv = h('details', { id: 'pr-adv' }, [h('summary', { text: 'Modo avanzado: modelo como JSON (para usuarios con experiencia; el editor visual hace lo mismo sin escribir JSON)' })]);
    adv.appendChild(ta); adv.appendChild(h('div', { 'class': 'pr-row' }, [b('Validar', validateText, 'pr-val'), b('Cargar modelo', load, 'pr-load'), b('Aplicar el JSON al editor visual', fromJson, 'pr-json-apply')])); adv.appendChild(errs); host.appendChild(adv);
    if (CK) {
      var tc = h('div', { 'class': 'pr-row', id: 'tc-panel', role: 'group', 'aria-label': 'Tiempo simulado' });
      tc.appendChild(h('strong', { text: 'Tiempo simulado (PLC + proceso + alarmas + diagnóstico): ' }));
      [['Pausar todo', function () { CK.pause(); paint(); }, 'tc-pause'], ['Reanudar todo', function () { CK.resume(); paint(); }, 'tc-resume'],
       ['Paso completo (10 ms)', function () { if (!CK.step(1)) say('El paso completo solo actúa con la simulación en pausa.', true); paint(); }, 'tc-step']].forEach(function (x) { tc.appendChild(b(x[0], x[1], x[2])); });
      tc.appendChild(h('span', { id: 'tc-info', 'class': 'note', role: 'status' }));
      host.appendChild(tc);
      host.appendChild(h('p', { id: 'tc-note', 'class': 'note', text: '«Pausar todo» detiene el tiempo virtual: el PLC simulado, el modelo, los temporizadores, las alarmas y el diagnóstico quedan congelados juntos. «Pausar solo el modelo» es otra función: el PLC sigue ciclando con las entradas del proceso congeladas (útil para ver qué hace el programa ante un sensor fijo).' }));
    }
    var ctl = h('div', { 'class': 'pr-row', id: 'pr-ctl' }), spd = h('select', { id: 'pr-spd', 'aria-label': 'Velocidad' }, [0.1, 0.5, 1, 2, 5, 10, 50, 100].map(function (v) { return h('option', { value: v, text: v + '×', selected: v === 1 ? true : null }); }));
    spd.onchange = function () { if (CK) { CK.setSpeed(+spd.value); eng.setSpeed(+spd.value); } else eng.setSpeed(+spd.value); paint(); };
    [['Iniciar', function () { if (!eng.start()) say('No se puede iniciar (¿modelo cargado? ¿error numérico? use Reiniciar).', true); paint(); }, 'pr-start'], ['Pausar solo el modelo', function () { eng.pause(); paint(); }, 'pr-pause'], ['Reanudar el modelo', function () { eng.resume(); paint(); }, 'pr-resume'],
     ['Paso del modelo (10 ms)', function () { if (!eng.stepOnce()) say('El paso a paso solo actúa en pausa o detenido.', true); paint(); }, 'pr-step'], ['Reiniciar', function () { eng.restart(); paint(); }, 'pr-restart'], ['Restablecer', function () { eng.reset(); paint(); }, 'pr-reset'], ['Detener y liberar entradas', function () { eng.stop(); paint(); }, 'pr-stop']]
      .forEach(function (x) { ctl.appendChild(b(x[0], x[1], x[2])); }); ctl.appendChild(h('label', { 'for': 'pr-spd', text: ' Velocidad ' })); ctl.appendChild(spd);
    host.appendChild(ctl);
    var info = h('div', { id: 'pr-info', 'class': 'note' }), banner = h('div', { id: 'pr-fault-banner', 'class': 'bad', role: 'alert', hidden: true }), par = h('div', { id: 'pr-par' }), fl = h('div', { id: 'pr-faults' }), live = h('div', { id: 'pr-live' });
    host.appendChild(info); host.appendChild(banner); host.appendChild(h('h3', { text: 'Parámetros' })); host.appendChild(par); host.appendChild(h('h3', { text: 'Fallas SIMULADAS' })); host.appendChild(fl); host.appendChild(h('h3', { text: 'Señales' })); host.appendChild(live);
    host.appendChild(h('div', { id: 'pr-formula', 'class': 'pr-row' }, [h('label', { 'for': 'pr-fx', text: 'Probar fórmula: ' }), h('input', { id: 'pr-fx', type: 'text', size: 40, placeholder: 'p. ej. nivel*2 + qin' }), b('Evaluar', evalFx, 'pr-fxb'), h('span', { id: 'pr-fxo' })]));
    host.appendChild(st);
    function evalFx() {
      var out = document.getElementById('pr-fxo'), src = document.getElementById('pr-fx').value, m = eng.model(); if (!m) { out.textContent = ' (cargue un modelo)'; return; }
      var c = X.compile(src); if (!c.ok) { out.textContent = ' ✗ ' + c.err; return; }
      var vars = Object.assign({}, m.params, eng.truth()); var r = X.evaluate(c, { time: 0, get: function (n) { return Object.prototype.hasOwnProperty.call(vars, n) ? { v: vars[n], q: 'GOOD', raw: vars[n], text: String(vars[n]) } : undefined; } });
      out.textContent = r.v === null || r.v === undefined ? ' ✗ indefinido' + (r.unknown && r.unknown.length ? ' (desconocido: ' + r.unknown.join(', ') + ')' : '') : ' = ' + r.v;
    }
    var sig = '';
    function paint() {
      var s = eng.status(), m = eng.model();
      info.textContent = s.loaded ? 'Modelo «' + s.name + '» · ' + RUN_L[s.run] + ' · t simulado = ' + s.simTime.toFixed(2) + ' s · velocidad ' + s.speed + '× · errores numéricos: ' + s.numericErrors + (s.lastError ? ' · ' + s.lastError : '') : 'No hay modelo cargado.';
      if (CK) { var ck = CK.stats(), ms = CK.maxSustainable(), ti = document.getElementById('tc-info');
        if (ti) ti.textContent = ' t virtual = ' + (ck.virtualMs / 1000).toFixed(2) + ' s · estado ' + ({ running: 'EN MARCHA', paused: 'EN PAUSA', stopped: 'DETENIDO' }[ck.state] || ck.state) + ' · velocidad pedida ' + ck.speed + '× · EFECTIVA ' + (ck.effectiveSpeed || 0).toFixed(2) + '×' + (ck.dropped ? ' · atraso descartado: ' + ck.dropped + ' ciclos' : '') + (ms ? ' · máx. sostenible estimado ' + ms + '×' : '');
        Array.prototype.forEach.call(spd.options, function (op) { var v = +op.value, bad = ms && v > ms; op.textContent = v + '×' + (bad ? ' (no sostenible en este equipo)' : ''); }); }
      banner.hidden = !s.simulatedFaults.length; banner.textContent = s.simulatedFaults.length ? 'FALLA SIMULADA activa: ' + s.simulatedFaults.join(', ') + ' — no es una falla real del PLC ni de la planta.' : '';
      var key = JSON.stringify([m && m.name, s.run]);
      if (key !== sig) {                                          // reconstruye parámetros y fallas solo cuando cambia el modelo
        sig = key; par.textContent = ''; fl.textContent = '';
        if (m) {
          Object.keys(m.params).forEach(function (k) { var i = h('input', { type: 'number', step: 'any', value: m.params[k], id: 'pr-p-' + k, 'aria-label': 'Parámetro ' + k, size: 8 }); i.onchange = function () { if (!eng.setParam(k, parseFloat(i.value))) { say('Valor no válido para ' + k, true); i.value = m.params[k]; } }; par.appendChild(h('label', null, [k + ' ', i, ' '])); });
          eng.faults().forEach(function (f) { var c = h('input', { type: 'checkbox', id: 'pr-f-' + f.id, checked: f.active ? true : null }); c.onchange = function () { eng.setFault(f.id, c.checked); paint(); }; fl.appendChild(h('div', null, [c, h('label', { 'for': 'pr-f-' + f.id, text: ' ' + f.label + ' ' }), h('span', { 'class': 'pr-sim', text: '[SIMULADA]' })])); });
        }
      }
      live.textContent = '';
      var rows = [['Observado por el PLC', ['X1', 'X2', 'AI0'].map(function (k) { var v = k === 'AI0' ? SS.analog[0] : SS.inputs[+k[1] - 1]; return k + ' = ' + (typeof v === 'boolean' ? (v ? 1 : 0) : v) + ' (origen: ' + (eng.owns(k) ? 'MODELO' : 'manual') + ')'; }).concat(SS.outputs.map(function (v, i) { return 'Y' + (i + 1) + ' = ' + (v ? 1 : 0) + ' (PLC)'; }))]];
      if (m) { var t = eng.truth(); rows.push(['Verdad del modelo (solo simulador; NO es un TAG)', Object.keys(t).map(function (k) { return k + ' = ' + (+t[k]).toFixed(3); })]); }
      rows.forEach(function (r) { live.appendChild(h('p', { text: r[0] + ':' })); var ul = h('ul'); r[1].forEach(function (x) { ul.appendChild(h('li', { text: x })); }); live.appendChild(ul); });
    }
    eng.on(function () { sig = ''; });
    A.paint = paint; A.load = load; A.validate = validateText; A.show = show; var tm = setInterval(paint, 250); A.stop = function () { clearInterval(tm); };
    var cur = eng.exportModel(); if (cur) show(cur); else if (Object.keys(EX).length) show(EX[Object.keys(EX)[0]]);
    if (EDM) { ED = EDM.mount({ root: edHost, model: cur || EX[Object.keys(EX)[0]] || null, onChange: function (m) { show(m); } }); A.editor = ED; }   // al volver a la página se muestra el modelo que está cargado
    paint(); return A;
  }
  root.SimProcessUi = { mount: mount };
}(typeof self !== 'undefined' ? self : this));
