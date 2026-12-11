/* PLC-CORE-MDE — Interfaz «Proyecto» (E9.5-A): distingue TRES lugares donde puede estar un proyecto HMI y nunca los confunde:
 *   1) AUTOGUARDADO LOCAL  — en ESTE navegador (localStorage). No está en el PLC. Se pierde si se borran los datos del sitio.
 *   2) PLC (ESP32)         — guardado EXPLÍCITO, con versión, fecha, tamaño e integridad (CRC-32). Solo se escribe al pulsar «Guardar en el PLC».
 *   3) ARCHIVO EXPORTADO   — .hmi.json descargado (copia portable).
 * Guardar el proyecto NO ejecuta órdenes de planta ni cambia salidas/consignas. Todo reemplazo pide confirmación. Solo DOM API (sin innerHTML).
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory(require('./scada_proj.js'), require('../project/plc_integral.js'), require('../project/plc_manager.js'));
  else root.ScadaProjUi = factory(root.ScadaProj, root.PlcIntegral, root.PlcManager);
}(typeof self !== 'undefined' ? self : this, function (PJ, IN, PM) {
  'use strict';
  var SYNC_KEY = 'plc-core-mde.proj.sync.v1';
  function h(tag, a, kids) {
    var e = document.createElement(tag); a = a || {};
    Object.keys(a).forEach(function (k) { var v = a[k]; if (v === undefined || v === null || v === false) return; if (k === 'text') e.textContent = v; else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v); else e.setAttribute(k, v === true ? '' : v); });
    (kids || []).forEach(function (c) { if (c) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); }); return e;
  }
  function fdate(ms) { if (!ms || !isFinite(ms)) return '—'; var d = new Date(ms), p = function (n) { return (n < 10 ? '0' : '') + n; }; return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()); }
  function fkb(n) { return n >= 1024 ? (n / 1024).toFixed(1) + ' KiB' : n + ' B'; }
  function hex(n) { return ('00000000' + (n >>> 0).toString(16)).slice(-8); }

  function mount(o) {
    var host = o.root, hmi = o.hmi, client = o.client || PJ.create({ fetch: o.fetch || function () { return window.fetch.apply(window, arguments); } }), log = o.log || function () { }, ls = o.storage === undefined ? (function () { try { return localStorage; } catch (e) { return null; } }()) : o.storage;
    var S = { info: null, avail: null, busy: false, pending: null, sync: readSync(), editUntil: 0 }, A = {};
    function readSync() { try { var j = ls && JSON.parse(ls.getItem(SYNC_KEY) || 'null'); return j && typeof j.ver === 'number' && typeof j.crc === 'number' ? j : null; } catch (e) { return null; } }
    function writeSync(v) { S.sync = v; try { if (ls) { if (v) ls.setItem(SYNC_KEY, JSON.stringify(v)); else ls.removeItem(SYNC_KEY); } } catch (e) { /* solo informativo */ } }
    function curText() { var a = hmi && hmi(); return a && a.exportJSON ? a.exportJSON() : null; }
    function curCrc() { var t = curText(); return t === null ? null : PJ.crc32(PJ.utf8(t)); }

    host.textContent = '';
    var st = h('div', { 'class': 'note', role: 'status', 'aria-live': 'polite', id: 'pj-msg' }), box = h('div', { id: 'pj-box' }), conf = h('div', { id: 'pj-conf', 'class': 'note', hidden: true });
    host.appendChild(h('h2', { text: 'Proyecto HMI/SCADA' }));
    host.appendChild(h('p', { 'class': 'note', text: 'Dónde está su proyecto: el autoguardado de este navegador NO es el PLC. Solo «Guardar en el PLC» escribe en el ESP32, y nunca ejecuta órdenes de planta ni cambia salidas o consignas.' }));
    host.appendChild(box); host.appendChild(conf); host.appendChild(st);
    var fi = h('input', { type: 'file', id: 'pj-file', accept: '.json,.mdeproj.json,application/json', style: 'display:none', 'aria-label': 'Archivo de proyecto integral' }); host.appendChild(fi);
    fi.addEventListener('change', function () { var f = fi.files && fi.files[0]; fi.value = ''; if (f) readIntegral(f); });
    function say(t, bad) { st.textContent = t; st.className = 'note' + (bad ? ' bad' : ''); log(t); }
    function row(label, val) { return h('tr', null, [h('th', { text: label, scope: 'row' }), h('td', { text: val })]); }
    function btn(label, fn, id, dis) { return h('button', { type: 'button', id: id, onclick: fn, disabled: dis ? true : null, text: label }); }
    function ask(text, danger, go) {
      conf.hidden = false; conf.textContent = ''; conf.appendChild(h('p', { text: text, 'class': danger ? 'bad' : '' }));
      conf.appendChild(btn('Confirmar', function () { conf.hidden = true; go(); }, 'pj-ok')); conf.appendChild(btn('Cancelar', function () { conf.hidden = true; say('Cancelado. No se cambió nada.'); }, 'pj-cancel'));
    }

    function localState() {
      var c = curCrc(); if (c === null) return 'Editor HMI no disponible.';
      if (!S.sync) return 'Sin sincronizar con el PLC: este proyecto todavía no se cargó ni guardó en el PLC desde esta página.';
      return c === S.sync.crc ? 'Coincide con la versión ' + S.sync.ver + ' del PLC (sin cambios locales).' : 'MODIFICADO en este navegador desde la versión ' + S.sync.ver + ' del PLC: los cambios NO están en el PLC.';
    }
    function paint() {
      box.textContent = '';
      var t = h('table', { 'class': 'pj-table', 'aria-label': 'Estado del proyecto' }), i = S.info;
      t.appendChild(row('Autoguardado local', 'En este navegador (localStorage). ' + localState()));
      if (S.avail === false) t.appendChild(row('PLC', 'Este servidor no ofrece guardado de proyectos (simulador o firmware anterior). Use «Exportar» e «Importar».'));
      else if (!i) t.appendChild(row('PLC', S.busy ? 'Consultando…' : 'Sin consultar.'));
      else {
        var a = i.active, p = i.prev;
        t.appendChild(row('PLC — proyecto activo', a && a.corrupt ? 'ARCHIVO DAÑADO (no se usa). Restaure la versión anterior si existe.' : a ? 'versión ' + a.ver + ' «' + a.name + '» · ' + fdate(a.ts) + ' · ' + fkb(a.len) + ' · CRC ' + hex(a.crc) : 'No hay proyecto guardado en el PLC.'));
        t.appendChild(row('PLC — versión anterior', p && p.corrupt ? 'dañada' : p ? 'versión ' + p.ver + ' · ' + fdate(p.ts) + ' · ' + fkb(p.len) : 'no hay'));
        t.appendChild(row('Espacio libre / máximo', fkb(i.free) + ' libres · máximo por proyecto ' + fkb(i.max)));
        t.appendChild(row('Escritura desde la web', i.enabled ? (client.editing() ? 'Edición HABILITADA (vence sin uso)' : 'Permitida por el firmware; requiere «Habilitar edición»') : 'DESHABILITADA en este firmware (solo lectura)'));
      }
      var ws = mgr.workspace(), dirty = mgr.hasBaseline() ? (mgr.isDirty() ? 'SÍ — hay cambios sin guardar (exporte el proyecto para guardarlos)' : 'no') : 'sin referencia (aún no abrió ni exportó un proyecto en esta sesión)';
      t.appendChild(row('Proyecto abierto', (mgr.name() || 'sin nombre') + ' · cambios sin guardar: ' + dirty));
      t.appendChild(row('Programa FBD/Ladder del proyecto', ws ? 'en el ESPACIO DE TRABAJO: «' + (ws.name || '') + '» (' + (ws.section.editor === 'ladder' ? 'Ladder' : 'FBD') + ') — todavía NO está en ningún PLC' : 'ninguno en el espacio de trabajo (se exporta el programa que tenga el ' + (shellP ? 'PLC simulado' : 'PLC') + ')'));
      box.appendChild(t);
      var mb = h('div', { 'class': 'pj-btns', id: 'pj-mgr', role: 'group', 'aria-label': 'Proyecto completo' });
      mb.appendChild(h('strong', { text: 'Proyecto completo: ' }));
      mb.appendChild(btn('Nuevo proyecto', newProject, 'pj-new')); mb.appendChild(btn('Abrir proyecto…', openProject, 'pj-open'));
      mb.appendChild(btn('Exportar proyecto completo', exportIntegral, 'pj-xall'));
      mb.appendChild(btn('Abrir programa en el editor', openInEditor, 'pj-ed', !ws));
      if (mgr.plcDiffers()) mb.appendChild(btn('Tomar el programa actual del ' + (shellP ? 'PLC simulado' : 'PLC') + ' como programa del proyecto', adopt, 'pj-adopt'));
      if (shellP) mb.appendChild(btn('Cargar programa en el simulador (sin ejecutar)', loadToSim, 'pj-tosim', !ws));
      box.appendChild(mb);
      var GX = (typeof window !== 'undefined' && window.SimIntegralExamples) || null;       // galería: SOLO en el simulador (los datos no entran en el firmware)
      if (GX) {
        var gal = h('div', { id: 'pj-gal', role: 'group', 'aria-label': 'Galería de proyectos de ejemplo', 'class': 'pj-gal' }); gal.appendChild(h('strong', { text: 'Galería de ejemplos (no hace falta buscar archivos): ' }));
        Object.keys(GX).forEach(function (k) { var c = h('div', { 'class': 'pj-card', 'data-ex': k }, [h('b', { text: GX[k].name }), h('small', { text: GX[k].description }), btn('Abrir «' + GX[k].name + '»', function () { openExample(k); }, 'pj-ex-' + k)]); gal.appendChild(c); });
        gal.appendChild(h('small', { text: 'Abrir muestra una vista previa y pide confirmación; el programa queda en el espacio de trabajo y NO se ejecuta.' })); box.appendChild(gal);
      }
      box.appendChild(h('p', { 'class': 'note', id: 'pj-actions', text: 'Qué hace cada acción: «Abrir» solo carga el proyecto en este navegador · «Cargar en el simulador» reemplaza el programa del PLC SIMULADO y lo deja detenido · «Ejecutar» es una acción aparte del simulador · «Guardar en el PLC» (abajo) guarda solo HMI/SCADA en el ESP32 · el programa FBD/Ladder se transfiere al PLC físico únicamente desde el editor, con «Guardar en el PLC».' }));
      if (mgr.plcDiffers()) box.appendChild(h('p', { 'class': 'warn', id: 'pj-differs', role: 'status', text: 'El programa que tiene ahora el ' + (shellP ? 'PLC simulado' : 'PLC') + ' es DISTINTO del programa del proyecto abierto. Se exporta el del proyecto. Si editó el programa en el editor y lo guardó, use «Tomar el programa actual…» para incorporarlo al proyecto.' }));
      var b = h('div', { 'class': 'pj-btns' }), en = !!(S.info && S.info.enabled), ed = client.editing(), busy = S.busy;
      b.appendChild(btn('Consultar PLC', refresh, 'pj-refresh', busy));
      if (en && S.info.pin && !ed) b.appendChild(h('input', { type: 'password', id: 'pj-pin', 'aria-label': 'PIN de edición', placeholder: 'PIN', autocomplete: 'off', size: 6 }));
      if (en) b.appendChild(btn(ed ? 'Bloquear edición' : 'Habilitar edición', ed ? lock : enable, 'pj-edit', busy));
      b.appendChild(btn('Guardar en el PLC', save, 'pj-save', busy || !ed));
      b.appendChild(btn('Cargar desde el PLC', load, 'pj-load', busy || !(i_active())));
      b.appendChild(btn('Restaurar versión anterior', restore, 'pj-restore', busy || !ed || !(S.info && S.info.prev && !S.info.prev.corrupt)));
      b.appendChild(btn('Verificar integridad', verify, 'pj-verify', busy || S.avail === false));
      b.appendChild(btn('Exportar (.hmi.json)', function () { var a = hmi && hmi(); if (a && a.exportJSON) { var tx = a.exportJSON(); dl(tx); } }, 'pj-export'));
      b.appendChild(btn('Exportar proyecto integral', exportIntegral, 'pj-xint'));
      b.appendChild(btn('Importar proyecto integral…', function () { $('pj-file').click(); }, 'pj-iint'));
      box.appendChild(b); box.appendChild(h('div', { id: 'pj-int', 'class': 'note', hidden: S.preview ? null : true }));
      if (S.preview) paintPreview();
    }
    function i_active() { return S.info && S.info.active && !S.info.active.corrupt; }
    function dl(text) { try { var a = h('a', { download: 'proyecto.hmi.json', href: URL.createObjectURL(new Blob([text], { type: 'application/json' })) }); document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500); say('Proyecto exportado como archivo (copia portable; no está en el PLC).'); } catch (e) { say('No se pudo exportar.', true); } }
    function done(r, okMsg) { S.busy = false; say(r.ok ? okMsg : r.message + (r.code === 'conflict' ? ' (versión actual en el PLC: ' + r.cur + ')' : ''), !r.ok); return refresh(true); }
    function refresh(quiet) {
      S.busy = true; paint();
      return client.info().then(function (r) { S.busy = false; if (r.ok) { S.info = r.info; S.avail = true; if (quiet !== true) say('PLC consultado.'); } else { S.avail = r.code === 'network' ? null : false; S.info = null; say(r.code === 'network' ? r.message : 'Este servidor no ofrece guardado de proyectos.', r.code === 'network'); } paint(); });
    }
    function enable() { var pin = $('pj-pin'); S.busy = true; paint(); return client.enableEdit(pin ? pin.value : '').then(function (r) { S.busy = false; if (r.ok) say('Edición habilitada. Vence si no se usa.'); else say(r.message, true); return refresh(true); }); }
    function lock() { return client.lock().then(function () { say('Edición bloqueada.'); paint(); }); }
    function $(id) { return document.getElementById(id); }
    function save() {
      var tx = curText(); if (tx === null) { say('Editor HMI no disponible.', true); return; }
      var cur = S.info && S.info.active && !S.info.active.corrupt ? S.info.active.ver : 0, force = false;
      function go() {
        S.busy = true; paint(); say('Guardando en el PLC…');
        var name = (hmi().project && hmi().project().name) || 'proyecto';
        client.save(tx, { name: name, base: S.sync ? S.sync.ver : 0, force: force, onProgress: function (d, n) { say('Guardando en el PLC… ' + d + '/' + n); } }).then(function (r) {
          if (r.ok) { writeSync({ ver: r.ver, crc: PJ.crc32(PJ.utf8(tx)) }); return done(r, 'Guardado en el PLC como versión ' + r.ver + '. La versión anterior quedó disponible para restaurar.'); }
          if (r.code === 'conflict') { S.busy = false; paint(); ask('El proyecto del PLC cambió desde que usted lo cargó (versión actual ' + r.cur + '). ¿Sobrescribirlo con el de este navegador? La versión actual quedará como «anterior».', true, function () { force = true; go(); }); return; }
          return done(r, '');
        });
      }
      var prev = S.info && S.info.active ? 'Se guardará en el PLC (' + fkb(PJ.utf8(tx).length) + '). ' + (S.sync && S.sync.ver === cur ? 'Reemplaza la versión ' + cur + ' (queda como anterior).' : 'El PLC ya tiene la versión ' + cur + ' que usted NO cargó: se le avisará si difiere.') : 'Se guardará el primer proyecto en el PLC (' + fkb(PJ.utf8(tx).length) + ').';
      ask(prev, false, go);
    }
    function load() {
      ask('Cargar el proyecto del PLC REEMPLAZA el del editor de este navegador. Si tiene cambios locales sin exportar, se perderán.', true, function () {
        S.busy = true; paint(); client.load().then(function (r) {
          S.busy = false; if (!r.ok) { say(r.message, true); paint(); return; }
          var a = hmi && hmi(), res = a && a.importText ? a.importText(r.text) : { ok: false, errors: ['editor no disponible'] };
          if (!res.ok) { say('El proyecto del PLC no se pudo abrir: ' + (res.errors && res.errors[0]), true); paint(); return; }
          writeSync({ ver: r.ver, crc: PJ.crc32(PJ.utf8(a.exportJSON())) }); say('Cargado la versión ' + r.ver + ' del PLC (CRC verificado).' + (res.errors && res.errors.length ? ' Se descartaron ' + res.errors.length + ' elementos no válidos.' : '')); return refresh(true);
        });
      });
    }
    function restore() {
      ask('Se restaurará la versión anterior del PLC como una versión NUEVA (la actual queda como «anterior»). No cambia el editor de este navegador.', false, function () {
        S.busy = true; paint(); client.restorePrev(S.info && S.info.active ? S.info.active.ver : 0, false).then(function (r) { if (r.ok) writeSync(null); return done(r, 'Versión anterior restaurada como versión ' + r.ver + '. Use «Cargar desde el PLC» para verla en el editor.'); });
      });
    }
    function verify() {
      var L = { ok: 'íntegra', none: 'no hay', corrupt: 'DAÑADA' }; S.busy = true; paint();
      client.verify().then(function (r) { S.busy = false; if (r.ok) say('Integridad — activa: ' + (L[r.active] || r.active) + ' · anterior: ' + (L[r.prev] || r.prev), r.active === 'corrupt' || r.prev === 'corrupt'); else say(r.message, true); paint(); });
    }

    /* ── Proyecto integral (E9.5-B): exportar / importar con vista previa y aplicación transaccional por secciones ── */
    var sup = o.sup;
    /* Motor de procesos (E9.5-C): solo existe cuando esta página está embebida en el simulador web (mismo origen). En el firmware no hay motor y la sección `sim` se ignora con aviso. */
    var shellX = (function () { try { var p = window.parent; if (p && p !== window && p.__PLC_SHELL && p.__PLC_SHELL.processEngine && p.SimProcess) return { eng: p.__PLC_SHELL.processEngine, SP: p.SimProcess }; } catch (e) { /* otro origen: sin motor */ } return null; }());
    if (shellX && IN.registerValidator) IN.registerValidator('sim', shellX.SP.integralValidator);
    /* E9.6-A: gestor central. Acciones separadas: abrir (espacio de trabajo) · cargar en el simulador (sin ejecutar) · guardar en el ESP32 (solo HMI/SCADA) · transferir al PLC (solo desde el editor). */
    var shellP = (function () { try { var p = window.parent; if (p && p !== window && p.__PLC_SHELL && typeof p.__PLC_SHELL.loadProgram === 'function') return p.__PLC_SHELL; } catch (e) { /* sin simulador */ } return null; }());
    var mgr = PM.create({ storage: ls, origin: shellP ? 'simulator' : 'esp32', parts: function () { return partsBase(); }, targets: function () { return targets(); }, readProgram: o.readProgram || null });
    function emptyOps() {
      var a = hmi && hmi(), ops = {};
      if (a) ops.hmi = function () { a.loadProject(window.HmiModel.newProject('Proyecto nuevo')); };
      if (sup) { ops.alarms = function () { sup.alarms.load({ version: 1, alarms: [] }); }; ops.trends = function () { sup.hist.setConfig({ cfg: (sup.hist.config() || {}).cfg || {}, series: [] }); }; ops.diag = function () { sup.diag.load(null); }; }
      if (shellX) ops.sim = function () { shellX.eng.unload(); };
      return ops;
    }
    function newProject() {
      ask((mgr.isDirty() ? 'HAY CAMBIOS SIN GUARDAR en este proyecto: se perderán. ' : '') + 'Se creará un proyecto vacío: se borran pantallas, TAGs, alarmas, tendencias, diagnóstico, modelo y el programa del espacio de trabajo de ESTE navegador. No se toca el programa del PLC ni del simulador, ni se envía nada.', true, function () {
        var r = mgr.newProject('Proyecto nuevo', emptyOps()); say(r.ok ? 'Proyecto nuevo creado. No se envió nada al PLC.' : r.error, !r.ok); paint();
      });
    }
    function openProject() { if (mgr.isDirty()) ask('HAY CAMBIOS SIN GUARDAR: abrir otro proyecto puede reemplazarlos. Exporte antes si los necesita. ¿Seguir?', true, function () { $('pj-file').click(); }); else $('pj-file').click(); }
    function loadToSim() {
      var ws = mgr.workspace(); if (!ws || !shellP) { say('No hay programa de proyecto abierto o este no es el simulador.', true); return; }
      ask('Se REEMPLAZARÁ el programa del PLC SIMULADO por el del proyecto «' + (ws.name || '') + '» (' + (ws.section.editor === 'ladder' ? 'Ladder' : 'FBD') + '). Quedará DETENIDO: no se ejecuta nada hasta que usted pulse RUN en el simulador. No afecta a ningún PLC físico.', true, function () {
        var env = PM.sectionToEnvelope(ws.section, shellP.irToDrawflow); if (!env) { say('No se pudo preparar el programa para el simulador.', true); return; }
        var ok = shellP.loadProgram(env); say(ok ? 'Programa cargado en el simulador y DETENIDO. Para ejecutarlo pulse RUN (botón «RUN» de la consola de E/S del simulador).' : 'El simulador no aceptó el programa (¿otra ventana controla el simulador?).', !ok); mgr.refreshProgram().then(paint);
        if (ok && typeof o.onSimLoaded === 'function') { try { o.onSimLoaded(); } catch (e) { /* el aviso es opcional */ } }   // E10: el SCADA pasa a Operación simulada (sin ejecutar RUN)
      });
    }
    function adopt() { ask('El programa del proyecto será REEMPLAZADO por el que tiene ahora el ' + (shellP ? 'PLC simulado' : 'PLC') + ' (solo se lee; no se modifica ningún PLC).', false, function () { var ok = mgr.adoptPlc(mgr.name()); say(ok ? 'Programa incorporado al proyecto. Cambios sin guardar: exporte el proyecto para conservarlos.' : 'No hay programa en el PLC para tomar.', !ok); paint(); }); }
    function openInEditor() { var ws = mgr.workspace(); if (!ws) return; try { window.location.href = ws.section.editor === 'ladder' ? 'ladder.html' : 'program.html'; } catch (e) { /* navegación bloqueada */ } }
    window.addEventListener('beforeunload', function (ev) { if (mgr.isDirty()) { ev.preventDefault(); ev.returnValue = ''; } });
    function partsBase() {
      var a = hmi && hmi(), p = { name: a && a.project ? a.project().name : 'Proyecto' };
      if (a && a.exportJSON) p.hmi = JSON.parse(a.exportJSON());
      if (sup) { p.alarms = sup.alarms.toJSON(); p.trends = sup.hist.config(); p.diag = sup.diag.toJSON(); }
      if (shellX) { var m = shellX.eng.exportModel(); if (m) p.sim = m; }   // solo el MODELO declarativo; nunca estados ni fallas activas
      return p;
    }
    function parts() { return mgr.collect(); }
    function exportIntegral() {
      mgr.refreshProgram().then(function () {
        try { var pp = parts(), txt = IN.serialize(IN.build(pp)), src = mgr.plcSource(); var a = h('a', { download: ((pp.name || 'proyecto').replace(/[^\w\-]+/g, '_').slice(0, 40) || 'proyecto') + IN.EXT, href: URL.createObjectURL(new Blob([txt], { type: 'application/json' })) }); document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
          mgr.markClean(pp.name);
          say('Proyecto completo exportado (' + fkb(txt.length) + '): programa ' + (src === 'plc' ? (shellP ? 'del PLC simulado' : 'guardado en el PLC') : src === 'workspace' ? 'del espacio de trabajo (abierto desde un archivo)' : '— NO hay programa (el PLC no tiene uno)') + ', HMI, TAGs, alarmas, tendencias, diagnóstico' + (shellX ? ' y modelo físico' : '') + '. NO incluye contraseñas, PIN, tokens, valores en ejecución ni historiales. No se envió nada al PLC.'); paint();
        } catch (e) { say('No se pudo exportar: ' + e.message, true); }
      });
    }
    function openExample(k) {
      var GX = window.SimIntegralExamples; if (!GX || !GX[k]) { say('No existe el ejemplo «' + k + '».', true); return; }
      function go() { analyze(GX[k].text, false); say('Ejemplo «' + GX[k].name + '» abierto: revise la vista previa y elija qué aplicar. Todavía no se cambió nada.'); }
      if (mgr.isDirty()) ask('HAY CAMBIOS SIN GUARDAR: abrir el ejemplo puede reemplazarlos. Exporte antes si los necesita. ¿Seguir?', true, go); else go();
    }
    function readIntegral(f) {
      if (f.size > IN.MAX_BYTES) { say('El archivo supera el máximo de ' + fkb(IN.MAX_BYTES) + '. No se leyó.', true); return; }
      var rd = new FileReader(); rd.onload = function () { analyze(String(rd.result), false); }; rd.onerror = function () { say('No se pudo leer el archivo.', true); }; rd.readAsText(f);
    }
    function analyze(text, ignoreIntegrity) {
      var r = IN.parse(text, { ignoreIntegrity: ignoreIntegrity });
      if (!r.ok) { S.preview = null; S.rawText = r.integrityFailed ? text : null; say('Importación RECHAZADA (no se cambió nada): ' + r.errors.slice(0, 3).join(' | '), true); paint(); if (r.integrityFailed) { ask('La suma de integridad no coincide (archivo dañado o editado a mano). ¿Importar de todos modos y revisar la vista previa?', true, function () { analyze(S.rawText, true); }); } return; }
      S.preview = r; S.rawText = null; say('Archivo válido. Revise la vista previa y elija qué secciones aplicar. Todavía no se cambió nada.'); paint();
    }
    function targets() {
      var a = hmi(), t = {
        hmi: { snapshot: function () { return a.exportJSON(); }, apply: function (sec) { a.loadProject(sec); }, restore: function (prev) { var r = a.importText(prev); if (!r.ok) throw new Error('no se pudo restaurar el HMI'); } },
        alarms: { snapshot: function () { return sup.alarms.toJSON(); }, apply: function (sec) { sup.alarms.load(sec); }, restore: function (prev) { sup.alarms.load(prev); } },
        trends: { snapshot: function () { return sup.hist.config(); }, apply: function (sec) { sup.hist.setConfig(sec); }, restore: function (prev) { sup.hist.setConfig(prev); } },
        diag: { snapshot: function () { return sup.diag.toJSON(); }, apply: function (sec) { sup.diag.load(sec); }, restore: function (prev) { sup.diag.load(prev); } }
      };
      if (shellX) t.sim = { snapshot: function () { return shellX.eng.exportModel(); },
        apply: function (sec) { var r = shellX.eng.load(sec); if (!r.ok) throw new Error('modelo de simulación: ' + r.errors.join('; ')); },      // carga detenida: no arranca solo
        restore: function (prev) { if (prev) { var r = shellX.eng.load(prev); if (!r.ok) throw new Error('no se pudo restaurar el modelo'); } else shellX.eng.unload(); } };
      return t;
    }
    function paintPreview() {
      var pv = S.preview, d = $('pj-int'); if (!d) return; d.hidden = false; d.textContent = '';
      d.appendChild(h('h3', { text: 'Vista previa: «' + (pv.preview.name || 'sin nombre') + '»' }));
      var ul = h('ul', { id: 'pj-secs' });
      IN.ORDER.forEach(function (k) {
        if (!pv.sections[k]) return; var can = k !== 'sim' || !!shellX;
        var cb = h('input', { type: 'checkbox', 'data-sec': k, id: 'pj-sec-' + k, checked: can ? true : null, disabled: can ? null : true });
        ul.appendChild(h('li', null, [cb, h('label', { 'for': 'pj-sec-' + k, text: ' ' + pv.preview.sections[k].label + ' — ' + pv.preview.sections[k].summary + (can ? (k === 'plc' ? ' → se guarda en el ESPACIO DE TRABAJO de este navegador (NO se envía al PLC ni al simulador; eso lo decide usted después)' : ' → REEMPLAZA lo actual de esta sección') : (k === 'plc' ? ' (el programa PLC NO se aplica desde aquí: se guarda solo con «Guardar en PLC» desde el editor)' : ' (el modelo físico solo lo carga el simulador web; en el firmware no existe motor de procesos)')) })]));
      });
      d.appendChild(ul);
      if (pv.warnings.length) d.appendChild(h('p', { 'class': 'warn', text: 'Avisos: ' + pv.warnings.slice(0, 5).join(' · ') }));
      if (pv.ignored.length) d.appendChild(h('p', { 'class': 'warn', text: 'Ignorado: ' + pv.ignored.slice(0, 5).join(' · ') }));
      d.appendChild(h('p', { text: 'No se importa: ' + pv.preview.excluded.join('; ') + '. ' + pv.preview.plcUntouched }));
      d.appendChild(btn('Aplicar secciones marcadas', applyIntegral, 'pj-apply')); d.appendChild(btn('Descartar', function () { S.preview = null; say('Importación descartada. No se cambió nada.'); paint(); }, 'pj-discard'));
    }
    function applyIntegral() {
      var which = [].slice.call(document.querySelectorAll('#pj-secs input[type=checkbox]:checked')).map(function (c) { return c.getAttribute('data-sec'); });
      if (!which.length) { say('No hay secciones marcadas.', true); return; }
      ask((mgr.isDirty() ? 'HAY CAMBIOS SIN GUARDAR que se perderán. ' : '') + 'Se REEMPLAZARÁN en este navegador: ' + which.map(function (k) { return IN.LABEL[k]; }).join(', ') + '. Si algo falla se revierte todo. No se envía nada al PLC y no se ejecuta nada.', true, function () {
        var r = mgr.open(S.preview, which);
        if (r.ok) { S.preview = null; say('Proyecto abierto para edición: ' + r.applied.map(function (k) { return IN.LABEL[k]; }).join(', ') + '. Nada se envió al PLC ni se ejecutó. ' + (which.indexOf('plc') >= 0 ? 'El programa está en el espacio de trabajo: ábralo en el editor o cárguelo en el simulador (sin ejecutar) desde aquí.' : '')); } else say(r.error + ' (se restauró el estado anterior)', true);
        paint();
      });
    }
    var progTimer = setInterval(function () { if (document.hidden) return; mgr.refreshProgram().then(function () { var sg = [mgr.plcDiffers(), mgr.isDirty(), mgr.plcSource()].join('|'); if (sg !== S.sig) { S.sig = sg; if (document.getElementById('pj-box') && !S.busy && !S.preview && !(document.activeElement && document.activeElement.id === 'pj-pin')) paint(); } }); }, 4000); A.stop = function () { clearInterval(progTimer); };
    A.markClean = function () { mgr.markClean(); paint(); }; A.openExample = openExample; A.manager = function () { return mgr; };
    A.analyze = analyze; A.refresh = refresh; A.state = function () { return S; };
    A.activate = function () { if (!S.activated) { S.activated = true; refresh(true); } };
    paint(); if (!o.deferRefresh) A.activate(); return A;
  }
  return { mount: mount };
}));
