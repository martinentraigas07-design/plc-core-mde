/* PLC-CORE-MDE — HMI: aplicación (E9.2)
 * Orquesta editor + inspector + runtime. Modos: Diseño (edición) · Vista previa (datos reales, solo lectura) · Operación (comandos
 * por el mismo comandante con concesión/confirmación de E9.1). Persistencia: localStorage + exportar/importar .hmi.json + SVG.
 * No hay endpoint de firmware para proyectos HMI (queda como limitación documentada).
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory(require('./hmi_model.js'), require('./hmi_expr.js'), require('./hmi_bind.js'), require('./hmi_render.js'), require('./hmi_editor.js'), require('./hmi_ui.js'), require('./hmi_insp.js'), require('../scada/scada_tagref.js'));
  else root.HmiApp = factory(root.HmiModel, root.HmiExpr, root.HmiBind, root.HmiRender, root.HmiEditor, root.HmiUI, root.HmiInsp, root.ScadaTagRef);
}(typeof self !== 'undefined' ? self : this, function (M, X, B, R, E, U, I, TR) {
  'use strict';
  var h = U.h, icon = U.icon, KEY = 'plc-core-mde.hmi.project';
  var REASON = { mode: 'Cambia a modo Operación para enviar comandos.', not_armed: 'Falta armar la concesión de comandos (PIN).', link: 'Sin enlace con el PLC: no se envió nada.', busy: 'Ya hay un comando en curso para ese TAG.', value: 'Valor inválido.', out_of_range: 'Valor fuera del rango permitido.', tag: 'Ese TAG no admite escritura (solo VC/VS con permiso RW).', needs_confirm: 'Comando crítico: requiere confirmación.', notag: 'El objeto no tiene un TAG válido.' };

  function mount(opts) {
    var rootEl = opts.root, reg = opts.registry, cmdr = opts.cmdr, A = { opts: opts }, userTagIds = [];
    var storage = opts.kiosk ? null : (function () { try { var t = '__hmi_probe__'; localStorage.setItem(t, '1'); localStorage.removeItem(t); return localStorage; } catch (e) { return null; } }());
    var project = null, saveState = storage ? 'saved' : 'nostore', saveTimer = 0;
    rootEl.textContent = ''; rootEl.className = 'hmi-ws';

    /* ── armazón ── */
    var tb = h('div', { 'class': 'hmi-tb', role: 'toolbar', 'aria-label': 'Herramientas del editor' });
    var left = h('aside', { 'class': 'hmi-left', 'aria-label': 'Objetos' }), right = h('aside', { 'class': 'hmi-right', 'aria-label': 'Inspector' });
    var center = h('div', { 'class': 'hmi-center' }), tabsBar = h('div', { 'class': 'hmi-screens', role: 'tablist', 'aria-label': 'Pantallas' }), stageHost = h('div', { 'class': 'hmi-stagehost' }), status = h('div', { 'class': 'hmi-status', role: 'status' });
    var gbar = h('div', { 'class': 'hmi-gbar', role: 'status', hidden: true }), gbarT = h('span', { 'class': 'hmi-gbar-t' });
    var dbar = h('div', { 'class': 'hmi-gbar hmi-dbar', role: 'status', hidden: true, 'data-dbar': '' }), dbarT = h('span', { 'class': 'hmi-gbar-t' });   /* E10: aviso fijo en Diseño */
    center.appendChild(tabsBar); center.appendChild(gbar); center.appendChild(dbar); center.appendChild(stageHost); center.appendChild(status);
    var body = h('div', { 'class': 'hmi-body' }, [left, center, right]); rootEl.appendChild(tb); rootEl.appendChild(body);
    function tabset(host, defs, key) {
      var bar = h('div', { 'class': 'hmi-tabs', role: 'tablist' }), panes = {}, cur = null;
      defs.forEach(function (d, i) {
        var p = h('div', { 'class': 'hmi-pane', role: 'tabpanel', hidden: true, 'data-pane': d[0] }); panes[d[0]] = p;
        var b = h('button', { type: 'button', role: 'tab', 'class': 'hmi-tab', 'data-tab': d[0], 'aria-selected': 'false', onclick: function () { sel(d[0]); } }, [d[2] ? icon(d[2], 16) : null, h('span', { text: d[1] })]); bar.appendChild(b);
        b.addEventListener('keydown', function (e) { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { var bs = [].slice.call(bar.children), j = (bs.indexOf(b) + (e.key === 'ArrowRight' ? 1 : -1) + bs.length) % bs.length; bs[j].focus(); sel(defs[j][0]); } });
      });
      function sel(id) { cur = id; Object.keys(panes).forEach(function (k) { panes[k].hidden = k !== id; }); [].forEach.call(bar.children, function (b) { var on = b.getAttribute('data-tab') === id; b.setAttribute('aria-selected', on); b.classList.toggle('on', on); b.tabIndex = on ? 0 : -1; }); try { if (storage) storage.setItem('plc-core-mde.hmi.tab.' + key, id); } catch (e) { /* ok */ } }
      host.appendChild(bar); Object.keys(panes).forEach(function (k) { host.appendChild(panes[k]); });
      var saved = null; try { saved = storage && storage.getItem('plc-core-mde.hmi.tab.' + key); } catch (e) { /* ok */ }
      sel(saved && panes[saved] ? saved : defs[0][0]); return { panes: panes, select: sel, bar: bar };
    }
    var LT = tabset(left, [['obj', 'Objetos'], ['comp', 'Componentes'], ['lay', 'Capas']], 'left');
    var RT = tabset(right, [['props', 'Objeto'], ['bind', 'Enlaces'], ['act', 'Acciones'], ['screen', 'Pantalla'], ['data', 'Datos']], 'right');

    /* ── proyecto inicial ── */
    function loadStored() {
      if (!storage) return null; var s = null; try { s = storage.getItem(KEY); } catch (e) { return null; } if (!s || s.length > M.LIM.JSON * 1.2) return null;
      try { var r = M.sanitizeProject(JSON.parse(s)); if (r.ok) { A.loadErrors = r.errors; return r.project; } } catch (e) { /* proyecto dañado: se ignora y se parte de uno nuevo */ } return null;
    }
    project = loadStored() || M.newProject('Proyecto HMI');
    var ed = A.ed = E.create({ host: stageHost, project: project, theme: document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark' });
    ed.S.project.tags = ed.S.project.tags || [];
    A.mode = 'design';

    /* ── TAGs ── */
    function tagList() { return reg.list().map(function (t) { return { name: t.name, ref: t.ref, type: t.type, perm: t.perm, unit: t.unit, eng: t.eng }; }); }
    function applyProjectTags() {
      userTagIds.forEach(function (id) { try { reg.remove(id); } catch (e) { /* ya no está */ } }); userTagIds = []; var bad = [];
      (ed.S.project.tags || []).forEach(function (d) { if (reg.byName(d.name)) return; try { userTagIds.push(reg.add(JSON.parse(JSON.stringify(d)))); } catch (e) { bad.push(d.name + ': ' + e.message); } });
      if (bad.length) U.toast('Algunos TAGs del proyecto no se pudieron registrar: ' + bad.slice(0, 2).join(' · '), 'warn', 7000);
      ed.emit('tags');
    }
    var env = A.env = {
      mode: function () { return A.mode; },
      tags: tagList, tagByName: function (n) { var t = reg.byName(n); return t ? { name: t.name, ref: t.ref, type: t.type, perm: t.perm, eng: t.eng } : null; },
      probe: function (src) { var c = X.compile(src); if (!c.ok) return { v: null, unknown: true, err: c.err }; var r = X.evaluate(c, ctxNow()); return { v: r.v, unknown: r.v === null || r.unknown, err: r.err }; },
      setDemo: function (on) { ed.S.demo.on = !!on; ed.refresh(); },
      makeComponent: function () { makeComponentDialog(); },
      createTag: function (cb) { createTagDialog(cb); },
      tagUsage: function (name) { return tagUsage(name); }, renameTag: function (name, cb) { renameTagDialog(name, cb); }, removeTag: function (name, cb) { removeTagDialog(name, cb); },
      userTag: function (name) { return (ed.S.project.tags || []).some(function (d) { return d.name === name; }); },
      toast: U.toast
    };
    function createTagDialog(cb) {
      var name = h('input', { type: 'text', 'class': 'hmi-in', maxlength: 32, placeholder: 'Nivel_tanque', autocomplete: 'off', 'aria-label': 'Nombre' }), ref = h('input', { type: 'text', 'class': 'hmi-in', value: 'AI:0', maxlength: 12, 'aria-label': 'Referencia' }),
        type = h('select', { 'class': 'hmi-in', 'aria-label': 'Tipo' }, [h('option', { value: 'BOOL', text: 'BOOL (sí/no)' }), h('option', { value: 'INT', text: 'INT (entero)' }), h('option', { value: 'REAL', text: 'REAL (decimal)' })]),
        unit = h('input', { type: 'text', 'class': 'hmi-in', maxlength: 8, placeholder: '°C, %, bar…', 'aria-label': 'Unidad' }), msg = h('div', { 'class': 'hmi-bstat bad', 'aria-live': 'assertive' });
      type.value = 'REAL';
      var info = reg.getInfo && reg.getInfo(); var help = info && info.io ? 'Disponibles: DI:0–' + (info.io.in - 1) + ', DO:0–' + (info.io.out - 1) + ', AI:0–' + (info.io.ai - 1) + ', VC:0–' + (info.io.vc - 1) + ', VS:0–' + ((info.io.vs || 1) - 1) : 'Referencias: DI:n DO:n AI:n VC:n VS:n';
      var body = h('div', { 'class': 'hmi-form' }, [U.field('Nombre (letras, números y _)', name), U.field('Referencia en el PLC', ref, help), U.field('Tipo de dato', type), U.field('Unidad (opcional)', unit), msg]);
      var d = U.dialog('Nuevo TAG', body, [{ label: 'Cancelar' }, { label: 'Crear', primary: true, run: function () {
        var def = { name: name.value.trim(), ref: ref.value.trim().toUpperCase(), type: type.value }; if (unit.value.trim()) def.unit = unit.value.trim();
        if (/^VC:/.test(def.ref)) { def.perm = 'RW'; def.type = 'BOOL'; def.cmd = { mode: 'latched' }; } if (/^VS:/.test(def.ref)) def.perm = 'RW';
        if (/^(DI|DO|VC):/.test(def.ref)) def.type = 'BOOL';
        var seq = Math.max(1000, ed.S.project.tagSeq || 0) + 1; def.id = 'T' + seq;      // E9.6-C: id persistente, nunca reutilizado, independiente del orden
        try { var id = reg.add(JSON.parse(JSON.stringify(def))); userTagIds.push(id); } catch (e) { msg.textContent = e.message; return false; }
        ed.begin(); ed.S.project.tags.push(def); ed.S.project.tagSeq = seq; ed.end(); ed.emit('tags'); U.toast('TAG «' + def.name + '» creado.', 'ok'); if (cb) cb(def.name);
      } }]);
    }

    /* ── E9.6-C: uso, renombrado y eliminación de TAGs de usuario ── */
    function refCtx() { var c = opts.refCtx ? opts.refCtx() : {}; return { hmi: ed.S.project, alarms: c.alarms || [], series: c.series || [], rules: c.rules || [] }; }
    function userDef(name) { var r = null; (ed.S.project.tags || []).forEach(function (d) { if (d.name === name) r = d; }); return r; }
    function tagUsage(name) { var d = userDef(name); return d ? TR.removeCheck(refCtx(), { id: d.id, name: d.name }) : null; }
    function renameTagDialog(name, cb) {
      var d = userDef(name); if (!d) { U.toast('Solo se pueden renombrar los TAGs creados en el proyecto.', 'warn'); return; }
      var inp = h('input', { type: 'text', 'class': 'hmi-in', maxlength: 32, value: name, 'aria-label': 'Nuevo nombre' }), msg = h('div', { 'class': 'hmi-bstat bad', 'aria-live': 'assertive' }), u = TR.usage(refCtx(), { id: d.id, name: d.name });
      var body = h('div', { 'class': 'hmi-form' }, [U.field('Nuevo nombre', inp), h('p', { 'class': 'hmi-hint', text: u.length ? 'Se actualizarán las referencias por nombre en el HMI y en las reglas de diagnóstico. Las alarmas y tendencias usan el identificador ' + d.id + ', que no cambia.' : 'El TAG no se usa en ningún lugar.' }), msg]);
      U.dialog('Renombrar TAG «' + name + '»', body, [{ label: 'Cancelar' }, { label: 'Renombrar', primary: true, run: function () {
        var nn = inp.value.trim(), taken = (reg.list() || []).map(function (t) { return t.name; }).filter(function (x) { return x !== name; }), why = TR.validName(nn, taken);
        if (why) { msg.textContent = why; return false; }
        if (nn === name) return true;
        try { reg.update(d.id, { name: nn }); } catch (e) { msg.textContent = e.message; return false; }
        ed.begin(); var n = TR.renameInHmi(ed.S.project, name, nn); d.name = nn; ed.end(); if (opts.onTagRenamed) { try { opts.onTagRenamed(name, nn, d.id); } catch (e) { /* el supervisor registra */ } }
        ed.emit('tags'); ed.refresh(); U.toast('TAG renombrado a «' + nn + '» (' + n + ' referencia(s) del HMI actualizadas).', 'ok'); if (cb) cb(nn);
      } }]);
    }
    function removeTagDialog(name, cb) {
      var d = userDef(name); if (!d) { U.toast('Solo se pueden eliminar los TAGs creados en el proyecto.', 'warn'); return; }
      var chk = TR.removeCheck(refCtx(), { id: d.id, name: d.name });
      var body = h('div', { 'class': 'hmi-form' }, [h('p', { 'class': chk.used ? 'hmi-bstat bad' : 'hmi-hint', role: chk.used ? 'alert' : null, text: chk.message })]);
      U.dialog('Eliminar TAG «' + name + '»', body, [{ label: 'Cancelar' }, { label: chk.used ? 'Eliminar de todos modos' : 'Eliminar', primary: true, run: function () {
        try { reg.remove(d.id); } catch (e) { /* ya no estaba */ } userTagIds = userTagIds.filter(function (x) { return x !== d.id; });
        ed.begin(); ed.S.project.tags = (ed.S.project.tags || []).filter(function (x) { return x !== d; }); ed.end(); ed.emit('tags'); ed.refresh();
        U.toast('TAG «' + name + '» eliminado' + (chk.used ? '; ' + chk.uses.length + ' referencia(s) quedaron sin dato.' : '.'), chk.used ? 'warn' : 'ok', chk.used ? 8000 : 3000); if (cb) cb();
      } }]);
    }
    function makeComponentDialog() {
      if (ed.isComp() || !ed.S.sel.length) { U.toast('Selecciona objetos de una pantalla para crear un componente.', 'warn'); return; }
      var name = h('input', { type: 'text', 'class': 'hmi-in', maxlength: 40, value: 'Componente ' + (ed.S.project.components.length + 1), 'aria-label': 'Nombre del componente' }), par = h('input', { type: 'checkbox', checked: true, 'aria-label': 'Convertir TAGs en parámetros' });
      U.dialog('Crear componente', h('div', { 'class': 'hmi-form' }, [U.field('Nombre', name), h('label', { 'class': 'hmi-check' }, [par, h('span', { text: 'Convertir los TAGs usados en parámetros (cada copia podrá apuntar a otro TAG)' })]), h('p', { 'class': 'hmi-hint', text: 'La selección se reemplaza por una copia del componente. Puedes insertar más copias desde la pestaña «Componentes».' })]), [{ label: 'Cancelar' }, { label: 'Crear', primary: true, run: function () { var r = ed.createComponent(name.value.trim() || 'Componente', par.checked); if (!r) { U.toast('No se pudo crear el componente (límite alcanzado).', 'warn'); return false; } U.toast('Componente «' + r.comp.name + '» creado con ' + r.comp.params.length + ' parámetro(s).', 'ok'); LT.select('comp'); } }]);
    }

    /* ── paneles ── */
    var pal = U.buildPalette(ed, env, LT.panes.obj), comps = U.buildComponents(ed, env, LT.panes.comp), lay = U.buildLayers(ed, env, LT.panes.lay);
    var insp = I.create(ed, env, { props: RT.panes.props, bind: RT.panes.bind, act: RT.panes.act, screen: RT.panes.screen, data: RT.panes.data });

    /* ── barra de herramientas ── */
    var btns = {};
    function tbtn(cmd, ic, label, fn, o) { var b = U.btn(ic, label, fn, Object.assign({ cmd: cmd }, o || {})); btns[cmd] = b; return b; }
    function grp(kids, label) { return h('div', { 'class': 'hmi-tg', role: 'group', 'aria-label': label }, kids); }
    var modeSeg = h('div', { 'class': 'hmi-seg', role: 'radiogroup', 'aria-label': 'Modo' });
    [['design', 'Diseño', 'edit'], ['preview', 'Vista previa', 'eyeP'], ['operate', 'Operación', 'bolt']].forEach(function (m) { var b = h('button', { type: 'button', role: 'radio', 'class': 'hmi-segb', 'data-mode': m[0], 'aria-checked': 'false', onclick: function () { A.requestMode(m[0]); } }, [icon(m[2], 16), h('span', { text: m[1] })]); modeSeg.appendChild(b); });
    var zl = h('button', { type: 'button', 'class': 'hmi-btn txt hmi-zl', title: 'Zoom al 100 %', onclick: function () { ed.setZoom(1); }, text: '100%', 'data-cmd': 'zoom-label' });
    var moreBtn = tbtn('more', 'more', 'Más opciones', function () { moreMenu(moreBtn); });
    var alignBtn = tbtn('align', 'alL', 'Alinear y distribuir', function () { U.menu(alignBtn, [{ label: 'Alinear a la izquierda', icon: 'alL', run: function () { ed.align('left'); } }, { label: 'Centrar horizontalmente', icon: 'alC', run: function () { ed.align('hcenter'); } }, { label: 'Alinear a la derecha', icon: 'alR', run: function () { ed.align('right'); } }, '-', { label: 'Alinear arriba', icon: 'alT', run: function () { ed.align('top'); } }, { label: 'Centrar verticalmente', icon: 'alM', run: function () { ed.align('vcenter'); } }, { label: 'Alinear abajo', icon: 'alB', run: function () { ed.align('bottom'); } }, '-', { label: 'Distribuir horizontalmente', icon: 'dH', run: function () { ed.distribute('h'); } }, { label: 'Distribuir verticalmente', icon: 'dV', run: function () { ed.distribute('v'); } }, '-', { label: 'Igualar ancho', run: function () { ed.sameSize('w'); } }, { label: 'Igualar alto', run: function () { ed.sameSize('h'); } }]); });
    var orderBtn = tbtn('order', 'front', 'Orden (traer al frente / enviar al fondo)', function () { U.menu(orderBtn, [{ label: 'Traer al frente', icon: 'front', run: function () { ed.order('front'); } }, { label: 'Subir un nivel', run: function () { ed.order('forward'); } }, { label: 'Bajar un nivel', run: function () { ed.order('backward'); } }, { label: 'Enviar al fondo', icon: 'back', run: function () { ed.order('back'); } }]); });
    tb.appendChild(grp([tbtn('project', 'open', 'Proyecto: nuevo, abrir, exportar…', function () { projectMenu(btns.project); }, { text: 'Proyecto' })], 'Proyecto'));
    tb.appendChild(grp([tbtn('select', 'select', 'Seleccionar (V)', function () { ed.setTool('select'); }), tbtn('hand', 'hand', 'Mover vista (H / Espacio)', function () { ed.setTool('hand'); }), tbtn('rect', 'rect', 'Rectángulo (R)', function () { ed.setTool('rect'); }), tbtn('ellipse', 'ellipse', 'Elipse (E)', function () { ed.setTool('ellipse'); }), tbtn('line', 'line', 'Línea (L)', function () { ed.setTool('line'); }), tbtn('polyline', 'polyline', 'Polilínea / tubería (P): clic por punto, doble clic para terminar', function () { ed.setTool('polyline'); }), tbtn('polygon', 'polygon', 'Polígono: clic por vértice, cerrar sobre el primero', function () { ed.setTool('polygon'); }), tbtn('text', 'text', 'Texto (T)', function () { ed.setTool('text'); })], 'Herramientas'));
    tb.appendChild(grp([tbtn('undo', 'undo', 'Deshacer (Ctrl+Z)', function () { ed.undo(); }), tbtn('redo', 'redo', 'Rehacer (Ctrl+Mayús+Z)', function () { ed.redo(); }), tbtn('dup', 'copy', 'Duplicar (Ctrl+D)', function () { ed.duplicate(); }), tbtn('del', 'trash', 'Eliminar (Supr)', function () { ed.deleteSel(); })], 'Edición'));
    tb.appendChild(grp([tbtn('group', 'group', 'Agrupar (Ctrl+G)', function () { ed.group(); }), tbtn('ungroup', 'ungroup', 'Desagrupar (Ctrl+Mayús+G)', function () { ed.ungroup(); }), alignBtn, orderBtn, tbtn('mkcomp', 'comp', 'Crear componente reutilizable', function () { makeComponentDialog(); })], 'Organización'));
    tb.appendChild(grp([tbtn('zout', 'zoomOut', 'Alejar (−)', function () { ed.zoomAt(0.8); }), zl, tbtn('zin', 'zoomIn', 'Acercar (+)', function () { ed.zoomAt(1.25); }), tbtn('fit', 'fit', 'Ajustar a la ventana (0)', function () { ed.fit(); }), tbtn('grid', 'grid', 'Mostrar / ocultar cuadrícula', function () { var s = ed.surf(); ed.setScreenProps({ grid: Object.assign({}, s.grid, { show: !(s.grid && s.grid.show) }) }); }), tbtn('snap', 'snap', 'Imán a la cuadrícula y guías', function () { ed.S.snapOn = !ed.S.snapOn; paintTb(); })], 'Vista'));
    tb.appendChild(h('div', { 'class': 'hmi-tsp' })); tb.appendChild(modeSeg);
    tb.appendChild(grp([tbtn('pl', 'layers', 'Mostrar / ocultar el panel de objetos', function () { togglePanel('left'); }), tbtn('pr', 'edit', 'Mostrar / ocultar el inspector', function () { togglePanel('right'); }), tbtn('full', 'full', 'Pantalla completa (solo Vista previa y Operación)', function () { A.setFullscreen(!A.full); }), tbtn('help', 'help', 'Ayuda y atajos (?)', function () { helpDialog(); }), moreBtn], 'Paneles y ayuda'));
    // E9.2-B: paneles ocultables a CUALQUIER ancho. En pantallas angostas (≤ 860 px) son cajones superpuestos; en anchas se pliegan y el lienzo crece.
    var narrowMQ = window.matchMedia ? window.matchMedia('(max-width: 860px)') : { matches: false };
    function togglePanel(side) {
      var other = side === 'left' ? 'right' : 'left';
      if (narrowMQ.matches) { rootEl.classList.toggle('show-' + side); rootEl.classList.remove('show-' + other); }
      else rootEl.classList.toggle('hide-' + side);
      try { if (storage) storage.setItem('plc-core-mde.hmi.panels', JSON.stringify({ l: rootEl.classList.contains('hide-left'), r: rootEl.classList.contains('hide-right') })); } catch (e) { /* ok */ }
      paintPanels(); setTimeout(function () { ed.drawOverlay(); }, 0);
    }
    function paintPanels() {
      var n = narrowMQ.matches, l = n ? rootEl.classList.contains('show-left') : !rootEl.classList.contains('hide-left'), r = n ? rootEl.classList.contains('show-right') : !rootEl.classList.contains('hide-right');
      btns.pl.setAttribute('aria-pressed', l); btns.pr.setAttribute('aria-pressed', r); btns.pl.classList.toggle('on', l); btns.pr.classList.toggle('on', r);
    }
    A.togglePanel = togglePanel;
    try { var pp = storage && JSON.parse(storage.getItem('plc-core-mde.hmi.panels') || 'null'); if (pp) { rootEl.classList.toggle('hide-left', !!pp.l); rootEl.classList.toggle('hide-right', !!pp.r); } } catch (e) { /* ok */ }
    if (narrowMQ.addEventListener) narrowMQ.addEventListener('change', function () { rootEl.classList.remove('show-left', 'show-right'); paintPanels(); ed.fit(); });
    // E9.2-B: Operación / Vista previa a pantalla completa (API nativa si existe; si no, la capa ocupa toda la ventana). Esc para salir.
    A.full = false;
    var fsExit = h('button', { type: 'button', 'class': 'hmi-fs-exit', 'aria-label': 'Salir de pantalla completa', title: 'Salir (Esc)', onclick: function () { A.setFullscreen(false); } }, [icon('x', 16), h('span', { text: 'Salir de pantalla completa' })]);
    rootEl.appendChild(fsExit);
    A.setFullscreen = function (on) {
      on = !!on && A.mode !== 'design'; if (on === A.full) { paintTb(); return A.full; }
      A.full = on; rootEl.classList.toggle('hmi-full', on); document.documentElement.classList.toggle('hmi-full-doc', on);
      var psh = null; try { psh = window.parent !== window && window.parent.__PLC_SHELL; } catch (e) { psh = null; }
      if (psh && typeof psh.setFullscreen === 'function') { try { psh.setFullscreen(on); } catch (e) { /* ok */ } ed.fit(); paintTb(); paintStatus(); return A.full; }   /* en el simulador la pantalla completa la gestiona el CONTENEDOR (así la consola flotante sigue visible) */
      try { if (on && rootEl.requestFullscreen && !document.fullscreenElement) { var pr = rootEl.requestFullscreen(); if (pr && pr.catch) pr.catch(function () { /* sin API: queda la capa a ventana completa */ }); } else if (!on && document.fullscreenElement && document.exitFullscreen) { var p2 = document.exitFullscreen(); if (p2 && p2.catch) p2.catch(function () { /* ok */ }); } } catch (e) { /* ok */ }
      ed.fit(); paintTb(); paintStatus(); return A.full;
    };
    document.addEventListener('fullscreenchange', function () { if (A.full && !document.fullscreenElement) { A.full = false; rootEl.classList.remove('hmi-full'); document.documentElement.classList.remove('hmi-full-doc'); ed.fit(); paintTb(); } });
    try { var pd = window.parent !== window && window.parent.__PLC_SHELL ? window.parent.document : null; if (pd) pd.addEventListener('fullscreenchange', function () { if (A.full && !pd.fullscreenElement) { A.full = false; rootEl.classList.remove('hmi-full'); document.documentElement.classList.remove('hmi-full-doc'); } ed.fit(); paintTb(); }); } catch (e) { /* ok */ }
    document.addEventListener('keydown', function (e) { if (A.full && e.key === 'Escape') { e.preventDefault(); A.setFullscreen(false); } });

    function paintTb() {
      var m = A.mode, design = m === 'design', sel = ed.S.sel.length, objs = ed.selObjs(), tool = ed.S.tool;
      ['select', 'hand', 'rect', 'ellipse', 'line', 'polyline', 'polygon', 'text'].forEach(function (k) { btns[k].setAttribute('aria-pressed', tool === k ? 'true' : 'false'); btns[k].classList.toggle('on', tool === k); btns[k].disabled = !design; });
      btns.undo.disabled = !design || !ed.canUndo(); btns.redo.disabled = !design || !ed.canRedo(); btns.dup.disabled = !design || !sel; btns.del.disabled = !design || !sel;
      btns.group.disabled = !design || sel < 2; btns.ungroup.disabled = !design || !objs.some(function (o) { return o.type === 'group'; });
      btns.align.disabled = !design || sel < 2; btns.order.disabled = !design || !sel; btns.mkcomp.disabled = !design || !sel || ed.isComp();
      btns.grid.classList.toggle('on', !!(ed.surf().grid && ed.surf().grid.show)); btns.grid.setAttribute('aria-pressed', !!(ed.surf().grid && ed.surf().grid.show)); btns.snap.classList.toggle('on', ed.S.snapOn); btns.snap.setAttribute('aria-pressed', ed.S.snapOn);
      btns.grid.disabled = btns.snap.disabled = !design;
      [].forEach.call(modeSeg.children, function (b) { var on = b.getAttribute('data-mode') === m; b.setAttribute('aria-checked', on); b.classList.toggle('on', on); if (b.getAttribute('data-mode') === 'operate') { var o = opts.modeSelect && opts.modeSelect.querySelector('option[value="operate"]'); b.disabled = !!(o && o.disabled); b.title = b.disabled ? 'Operación remota deshabilitada (por defecto). Se habilita en el simulador o recompilando el firmware.' : 'Operación: comandos con concesión y confirmación'; } });
      rootEl.setAttribute('data-mode', m);
      zl.textContent = Math.round(ed.S.k * 100) + '%';
      btns.full.disabled = design; btns.full.setAttribute('aria-pressed', A.full); btns.full.classList.toggle('on', A.full); btns.full.title = design ? 'Pantalla completa: disponible en Vista previa y Operación' : (A.full ? 'Salir de pantalla completa (Esc)' : 'Pantalla completa');
      if (design && A.full) A.setFullscreen(false);
      paintPanels();
    }
    ['select', 'change', 'tool', 'mode', 'view', 'screen', 'project'].forEach(function (e) { ed.on(e, paintTb); });

    /* ── menús ── */
    function moreMenu(anchor) {
      U.menu(anchor, [{ label: 'Pegar', icon: 'copy', key: 'Ctrl+V', run: function () { ed.paste(); } }, { label: 'Copiar', key: 'Ctrl+C', run: function () { ed.copy(); } }, { label: 'Cortar', key: 'Ctrl+X', run: function () { ed.cut(); } }, { label: 'Seleccionar todo', key: 'Ctrl+A', run: function () { ed.selectAll(); } }, '-', { label: 'Voltear horizontal', icon: 'flipH', run: function () { ed.flip('h'); } }, { label: 'Voltear vertical', run: function () { ed.flip('v'); } }, '-', { label: 'Ayuda y atajos', icon: 'help', key: '?', run: helpDialog }], { right: true });
    }
    function projectMenu(anchor) {
      U.menu(anchor, [{ label: 'Proyecto nuevo', icon: 'plus', run: newProject }, { label: 'Abrir archivo .hmi.json…', icon: 'open', run: openFile }, { label: 'Exportar proyecto (.hmi.json)', icon: 'download', key: 'Ctrl+S', run: exportJSON }, { label: 'Exportar pantalla como SVG', icon: 'image', run: exportSVG }, '-', { label: 'Ejemplos…', icon: 'display', run: examplesDialog }]);
    }
    ed.on('menu', function (pos) {
      var sel = ed.S.sel.length, o = ed.selObjs()[0];
      U.menu({ x: pos.x, y: pos.y }, [{ label: 'Copiar', key: 'Ctrl+C', disabled: !sel, run: function () { ed.copy(); } }, { label: 'Cortar', key: 'Ctrl+X', disabled: !sel, run: function () { ed.cut(); } }, { label: 'Pegar', key: 'Ctrl+V', disabled: !ed.S.clip, run: function () { ed.paste(); } }, { label: 'Duplicar', key: 'Ctrl+D', disabled: !sel, run: function () { ed.duplicate(); } }, { label: 'Eliminar', key: 'Supr', disabled: !sel, run: function () { ed.deleteSel(); } }, '-', { label: 'Agrupar', key: 'Ctrl+G', disabled: sel < 2, run: function () { ed.group(); } }, { label: 'Editar dentro del grupo', disabled: !(o && o.type === 'group' && sel === 1) , run: function () { ed.enterGroup(); } }, { label: 'Desagrupar', disabled: !(o && o.type === 'group'), run: function () { ed.ungroup(); } }, { label: 'Crear componente…', icon: 'comp', disabled: !sel || ed.isComp(), run: makeComponentDialog }, '-', { label: 'Traer al frente', disabled: !sel, run: function () { ed.order('front'); } }, { label: 'Enviar al fondo', disabled: !sel, run: function () { ed.order('back'); } }, '-', { label: 'Seleccionar todo', key: 'Ctrl+A', run: function () { ed.selectAll(); } }]);
    });
    // pulsación larga (táctil) = menú contextual
    (function () {
      var t = null, p0 = null;
      ed.stage.addEventListener('pointerdown', function (e) { if (e.pointerType !== 'touch' || A.mode !== 'design' || ed.S.tool !== 'select') return; p0 = { x: e.clientX, y: e.clientY }; clearTimeout(t); t = setTimeout(function () { ed.cancelDrag(); ed.emit('menu', { x: p0.x, y: p0.y }); }, 650); });
      ed.stage.addEventListener('pointermove', function (e) { if (p0 && Math.hypot(e.clientX - p0.x, e.clientY - p0.y) > 8) { clearTimeout(t); p0 = null; } });
      ['pointerup', 'pointercancel'].forEach(function (n) { ed.stage.addEventListener(n, function () { clearTimeout(t); p0 = null; }); });
    }());

    /* ── pantallas ── */
    function paintScreens() {
      tabsBar.textContent = ''; var P = ed.S.project;
      if (ed.isComp()) {
        var c = ed.surf(); tabsBar.appendChild(h('div', { 'class': 'hmi-compbar' }, [icon('comp', 16), h('span', { text: 'Editando componente: ' }), h('b', { text: c.name }), h('button', { type: 'button', 'class': 'hmi-btn txt primary', 'data-cmd': 'exit-comp', text: 'Volver a la pantalla', onclick: function () { ed.exitComponent(); } })])); return;
      }
      rootEl.classList.toggle('one-screen', P.screens.length < 2 && !ed.isComp());
      P.screens.forEach(function (s) {
        var on = s.id === ed.S.screenId, tab = h('button', { type: 'button', role: 'tab', 'aria-selected': on, 'class': 'hmi-stab' + (on ? ' on' : ''), 'data-screen': s.id, title: s.name + (P.start === s.id ? ' (inicio)' : ''), onclick: function () { ed.switchScreen(s.id); }, ondblclick: function () { if (A.mode === 'design') renameScreen(s); } }, [h('span', { text: s.name }), P.start === s.id ? h('span', { 'class': 'hmi-home', text: '⌂', title: 'Pantalla de inicio' }) : null]);
        tabsBar.appendChild(tab);
      });
      if (A.mode === 'design') {
        var add = U.btn('plus', 'Agregar pantalla', function () { if (!ed.addScreen()) U.toast('Máximo de pantallas alcanzado.', 'warn'); }, { cmd: 'add-screen' }); tabsBar.appendChild(add);
        var mb = U.btn('more', 'Opciones de la pantalla', function () { var s = ed.surf(), i = P.screens.indexOf(s); U.menu(mb, [{ label: 'Renombrar…', run: function () { renameScreen(s); } }, { label: 'Duplicar', run: function () { if (!ed.duplicateScreen(s.id)) U.toast('Máximo de pantallas alcanzado.', 'warn'); } }, { label: 'Marcar como pantalla de inicio', run: function () { ed.begin(); P.start = s.id; ed.end(); paintScreens(); } }, { label: 'Mover a la izquierda', disabled: i < 1, run: function () { ed.moveScreen(s.id, -1); } }, { label: 'Mover a la derecha', disabled: i >= P.screens.length - 1, run: function () { ed.moveScreen(s.id, 1); } }, '-', { label: 'Eliminar pantalla', icon: 'trash', disabled: P.screens.length < 2, run: function () { U.dialog('Eliminar pantalla', h('p', { text: '¿Eliminar «' + s.name + '» y todos sus objetos? Se puede deshacer con Ctrl+Z.' }), [{ label: 'Cancelar' }, { label: 'Eliminar', primary: true, run: function () { ed.deleteScreen(s.id); } }]); } }], { right: true }); }, { cmd: 'screen-menu' });
        tabsBar.appendChild(mb);
      }
    }
    function renameScreen(s) {
      var inp = h('input', { type: 'text', 'class': 'hmi-in', value: s.name, maxlength: 40, 'aria-label': 'Nombre de la pantalla' });
      U.dialog('Renombrar pantalla', h('div', { 'class': 'hmi-form' }, [U.field('Nombre', inp)]), [{ label: 'Cancelar' }, { label: 'Aceptar', primary: true, run: function () { ed.renameScreen(s.id, inp.value.trim() || s.name); } }]);
      inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); ed.renameScreen(s.id, inp.value.trim() || s.name); var b = document.querySelector('.hmi-modal-h button'); if (b) b.click(); } });
    }
    ['screen', 'project', 'mode'].forEach(function (e) { ed.on(e, paintScreens); });

    /* ── barra de estado ── */
    var stMsg = h('span', { 'class': 'hmi-st-l' }), stPos = h('span', { 'class': 'hmi-st-m' }), stSave = h('span', { 'class': 'hmi-st-r', 'data-save': '' });
    status.appendChild(stMsg); status.appendChild(stPos); status.appendChild(stSave);
    function paintStatus() {
      var sel = ed.selObjs(), s = ed.surf();
      stMsg.textContent = A.mode !== 'design' ? (A.mode === 'preview' ? 'Vista previa · datos reales · solo lectura' : (opts.operateStatus || 'Operación · los comandos exigen concesión armada')) : (sel.length ? (sel.length === 1 ? (sel[0].name || U.TYPE_LBL(sel[0].type)) : sel.length + ' objetos') + ' seleccionado' + (sel.length === 1 ? '' : 's') : 'Pantalla «' + s.name + '» · ' + s.w + ' × ' + s.h + ' · ' + M.countObjects(s.objects) + ' objeto(s)');
      var n = M.checkSize(ed.S.project); stSave.textContent = ({ saved: 'Guardado en este navegador', dirty: 'Cambios sin guardar…', nostore: 'Sin almacenamiento local: exporta tu proyecto', fail: 'No se pudo guardar (almacenamiento lleno)' })[saveState] + ' · ' + Math.round(n.bytes / 1024) + ' KB' + (n.ok ? '' : ' (¡supera el límite!)');
      stSave.className = 'hmi-st-r ' + (saveState === 'fail' || !n.ok ? 'bad' : saveState === 'dirty' ? 'warn' : '');
    }
    ed.on('cursor', function (w) { stPos.textContent = Math.round(w.x) + ', ' + Math.round(w.y) + ' px'; });
    ['select', 'change', 'screen', 'project', 'mode', 'props'].forEach(function (e) { ed.on(e, paintStatus); });
    // E9.2-B: aviso permanente mientras se edita DENTRO de un grupo
    gbar.appendChild(icon('group', 16)); gbar.appendChild(gbarT);
    gbar.appendChild(h('button', { type: 'button', 'class': 'hmi-btn txt primary', 'data-cmd': 'gedit-done', onclick: function () { ed.exitGroup(); } }, [h('span', { text: 'Terminar edición del grupo' })]));
    function paintGbar() { var g = ed.inGroup(); gbar.hidden = !g; gbarT.textContent = g ? 'Editando dentro del grupo' + (g.name ? ' «' + g.name + '»' : '') + ': mueve, agrega o borra partes. Esc (sin selección) o el botón para volver.' : ''; }
    ed.on('gedit', function () { paintGbar(); paintTb(); }); ed.on('project', paintGbar); ed.on('mode', paintGbar);
    /* E10: en Diseño los objetos NO leen el PLC (valores de demostración o vista estática). Aviso permanente + acceso directo a la visualización en vivo. */
    dbar.appendChild(icon('eye', 16)); dbar.appendChild(dbarT);
    dbar.appendChild(h('button', { type: 'button', 'class': 'hmi-btn txt', 'data-cmd': 'bind-wizard', title: 'Asistente: vincular un objeto con una entrada, salida o variable del PLC', onclick: function () { A.bindWizard(); } }, [icon('bind', 16), h('span', { text: 'Vincular con el PLC…' })]));
    dbar.appendChild(h('button', { type: 'button', 'class': 'hmi-btn txt primary', 'data-cmd': 'see-live', onclick: function () {
      var op = opts.modeSelect && opts.modeSelect.querySelector('option[value="operate"]'); A.requestMode(op && !op.disabled ? 'operate' : 'preview'); } }, [h('span', { text: 'Ver en vivo' })]));
    function paintDbar() { var d = A.mode === 'design'; dbar.hidden = !d; dbarT.textContent = d ? (ed.S.demo.on ? 'Diseño · los objetos muestran VALORES DE DEMOSTRACIÓN, no los datos del PLC.' : 'Diseño · los objetos no muestran datos del PLC (vista de edición).') + ' Para ver el programa funcionando, use «Ver en vivo».' : ''; }
    ed.on('mode', paintDbar); ed.on('project', paintDbar);
    // E9.2-B: resumen de calidad de datos en Vista previa / Operación (cuántos objetos sin dato o desactualizados)
    var stQ = h('span', { 'class': 'hmi-st-q', 'data-q': '' }); status.insertBefore(stQ, stSave);
    function paintQuality() {
      if (A.mode === 'design') { var li = ed.labelIssues(); stQ.textContent = li.length ? '⚠ ' + li.length + ' etiqueta' + (li.length === 1 ? '' : 's') + ' poco legible' + (li.length === 1 ? '' : 's') : ''; stQ.className = 'hmi-st-q' + (li.length ? ' warn' : ''); stQ.setAttribute('data-q', li.length ? 'lint' : ''); stQ.title = li.map(function (i) { return i.msg; }).slice(0, 6).join('\n'); return; }
      var q = ed.renderer.quality(); stQ.title = '';
      if (q.invalid) { stQ.textContent = '✖ ' + q.invalid + ' objeto' + (q.invalid === 1 ? '' : 's') + ' SIN DATO (TAG inexistente, sin conexión o expresión inválida)'; stQ.className = 'hmi-st-q bad'; stQ.setAttribute('data-q', 'invalid'); }
      else if (q.stale) { stQ.textContent = '⏱ ' + q.stale + ' objeto' + (q.stale === 1 ? '' : 's') + ' con dato DESACTUALIZADO'; stQ.className = 'hmi-st-q warn'; stQ.setAttribute('data-q', 'stale'); }
      else { stQ.textContent = '✔ datos válidos'; stQ.className = 'hmi-st-q ok'; stQ.setAttribute('data-q', 'ok'); }
    }
    A.quality = function () { paintQuality(); return { text: stQ.textContent, kind: stQ.getAttribute('data-q') }; };
    ['select', 'change', 'screen', 'project', 'mode', 'props'].forEach(function (e) { ed.on(e, paintQuality); }); setInterval(function () { if (A.mode !== 'design') paintQuality(); }, 500);

    /* ── persistencia ── */
    function stripDemo() { ed.S.project.settings = ed.S.project.settings || {}; var d = []; Object.keys(ed.S.demo.vals).slice(0, 64).forEach(function (n) { var v = ed.S.demo.vals[n].v; var num = typeof v === 'boolean' ? (v ? 1 : 0) : Number(v); if (isFinite(num)) d.push({ n: n, v: num }); }); ed.S.project.settings.demoTags = d; }
    function save() {
      clearTimeout(saveTimer); saveTimer = 0; ed.flush(); stripDemo();
      if (!storage) { saveState = 'nostore'; paintStatus(); return false; }
      var s = M.stringify(ed.S.project); if (s.length > M.LIM.JSON) { saveState = 'fail'; paintStatus(); return false; }
      try { storage.setItem(KEY, s); saveState = 'saved'; ed.S.dirty = false; } catch (e) { saveState = 'fail'; }
      paintStatus(); return saveState === 'saved';
    }
    A.save = save;
    ed.on('change', function () { if (!storage) { saveState = 'nostore'; return; } saveState = 'dirty'; clearTimeout(saveTimer); saveTimer = setTimeout(save, 700); paintStatus(); });
    ed.on('save', function () { exportJSON(); });
    window.addEventListener('beforeunload', function () { if (saveTimer) save(); });
    function download(name, type, text) { var a = h('a', { download: name, href: URL.createObjectURL(new Blob([text], { type: type })) }); document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); if (a.parentNode) a.parentNode.removeChild(a); }, 500); }
    function safeName() { return (ed.S.project.name || 'proyecto').replace(/[^\w\-áéíóúñÁÉÍÓÚÑ ]+/g, '_').trim().replace(/\s+/g, '_').slice(0, 40) || 'proyecto'; }
    function exportJSON() { save(); download(safeName() + '.hmi.json', 'application/json', JSON.stringify(ed.S.project, null, 1)); U.toast('Proyecto exportado como ' + safeName() + '.hmi.json', 'ok'); }
    A.exportJSON = function () { stripDemo(); return JSON.stringify(ed.S.project); };
    function exportSVG() {
      var s = ed.surf(), svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); svg.setAttribute('width', s.w); svg.setAttribute('height', s.h); svg.setAttribute('viewBox', '0 0 ' + s.w + ' ' + s.h);
      var th = s.theme === 'light' || s.theme === 'dark' ? s.theme : ed.S.theme, r = R.create(svg, { theme: th, project: ed.S.project, mode: 'run' }), bg = document.createElementNS(svg.namespaceURI, 'rect'); r.build(s, th, 'run'); bg.setAttribute('width', s.w); bg.setAttribute('height', s.h); bg.setAttribute('fill', r.color(s.bg || '@bg')); svg.insertBefore(bg, svg.firstChild.nextSibling || null);
      r.update(ctxNow(), { static: A.mode === 'design' && !ed.S.demo.on });
      download((s.name || 'pantalla').replace(/[^\w\-]+/g, '_') + '.svg', 'image/svg+xml', '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(svg)); U.toast('Pantalla exportada como SVG (instantánea del estado actual).', 'ok');
    }
    A.importText = function (text, opts2) {
      opts2 = opts2 || {}; var j; if (text.length > M.LIM.JSON * 1.2) return { ok: false, errors: ['archivo demasiado grande'] };
      try { j = JSON.parse(text); } catch (e) { return { ok: false, errors: ['no es un JSON válido'] }; }
      var r = M.sanitizeProject(j); if (!r.ok) return r; A.loadProject(r.project); return r;
    };
    A.loadProject = function (p) {
      ed.setMode('design'); A.mode = 'design'; ed.S.demo.vals = {}; (p.settings && p.settings.demoTags || []).forEach(function (d) { ed.S.demo.vals[d.n] = { v: d.v, gen: 'fixed', lo: 0, hi: 100, per: 4 }; });
      p.tags = p.tags || []; ed.setProject(p, true); applyProjectTags(); saveState = storage ? 'dirty' : 'nostore'; save(); paintTb(); paintScreens(); paintStatus(); emptyState();
    };
    function openFile() {
      var inp = h('input', { type: 'file', accept: '.json,application/json', style: 'display:none' }); document.body.appendChild(inp);
      inp.addEventListener('change', function () {
        var f = inp.files && inp.files[0]; if (inp.parentNode) inp.parentNode.removeChild(inp); if (!f) return; if (f.size > M.LIM.JSON * 1.2) { U.toast('El archivo es demasiado grande para ser un proyecto HMI.', 'bad', 6000); return; }
        var rd = new FileReader(); rd.onload = function () {
          var text = String(rd.result), j; try { j = JSON.parse(text); } catch (e) { U.toast('El archivo no es un JSON válido.', 'bad', 6000); return; }
          var r = M.sanitizeProject(j); if (!r.ok) { U.toast('No se pudo abrir: ' + r.errors[0], 'bad', 7000); return; }
          confirmReplace('Abrir «' + r.project.name + '»', r.errors, function () { A.loadProject(r.project); U.toast('Proyecto abierto.', 'ok'); });
        }; rd.readAsText(f);
      }); inp.click();
    }
    function confirmReplace(title, errs, go) {
      var kids = [h('p', { text: 'Se reemplazará el proyecto actual. Si no lo exportaste, se perderá (queda el autoguardado solo hasta que se sobrescriba).' })];
      if (errs && errs.length) { kids.push(h('p', { 'class': 'hmi-bstat warn', text: 'El archivo tenía elementos no válidos que se descartaron (' + errs.length + '):' })); var ul = h('ul', { 'class': 'hmi-errs' }); errs.slice(0, 8).forEach(function (e) { ul.appendChild(h('li', { text: e })); }); kids.push(ul); }
      U.dialog(title, h('div', null, kids), [{ label: 'Cancelar' }, { label: 'Continuar', primary: true, run: go }]);
    }
    function newProject() { confirmReplace('Proyecto nuevo', [], function () { A.loadProject(M.newProject('Proyecto HMI')); }); }
    function examplesDialog() {
      var list = (root_().HmiExamples && root_().HmiExamples.list) || [], box = h('div', { 'class': 'hmi-exlist' });
      if (!list.length) box.appendChild(h('p', { 'class': 'hmi-empty-t', text: 'No hay ejemplos instalados.' }));
      list.forEach(function (ex) { box.appendChild(h('button', { type: 'button', 'class': 'hmi-ex', 'data-example': ex.id, onclick: function () { U.closePop(); var r = M.sanitizeProject(JSON.parse(JSON.stringify(ex.project))); if (r.ok) { var d = document.querySelector('.hmi-modal-back'); if (d && d.parentNode) d.parentNode.removeChild(d); A.loadProject(r.project); U.toast('Ejemplo «' + ex.name + '» cargado. Es una copia editable.', 'ok'); } } }, [h('b', { text: ex.name }), h('small', { text: ex.desc })])); });
      U.dialog('Ejemplos', h('div', null, [h('p', { 'class': 'hmi-hint', text: 'Pantallas genéricas construidas con este mismo editor. Al cargar uno se reemplaza el proyecto actual.' }), box]), [{ label: 'Cerrar', primary: true }], { wide: true });
    }
    function root_() { return typeof self !== 'undefined' ? self : window; }
    A.examples = examplesDialog;

    /* ═════ E10: asistente de vinculación simple ═════
       Reutiliza el MISMO mecanismo que el modo avanzado (obj.tag / act[].tag sobre el registro de TAGs): no hay un segundo sistema de TAGs ni de vínculos.
       Solo ofrece TAGs que existen en el registro (entradas, salidas, PWM, analógicas, comandos, consignas): nunca se escribe un recurso que no exista. */
    var RES_GROUP = { DI: 'Entradas digitales', DO: 'Salidas digitales', PW: 'Salidas efectivas (PWM o digital, %)', PD: 'Duty PWM (solo canales PWM)', MV: 'Variables del modelo simulado (solo simulador)', AI: 'Entradas analógicas', VC: 'Comandos virtuales (escritura)', VS: 'Consignas (escritura)', SYS: 'Sistema', ND: 'Nodos del programa', NDI: 'Nodos del programa' };
    function resKind(t) { var m = /^([A-Z]+):/.exec(t.ref || ''); return m ? m[1] : ''; }
    function repsFor(t) {                         // representaciones posibles de un recurso: digital (encendido/apagado) o proporcional (valor)
      var w = t.perm === 'RW' && resKind(t) === 'VC';
      if (t.type === 'BOOL') return (w ? [['switch', 'Digital · interruptor (alterna)'], ['button', 'Digital · botón (mantener pulsado)']] : []).concat([['lamp', 'Digital · lámpara'], ['display', 'Digital · texto ON/OFF']]);
      return [['bar', 'Proporcional · barra'], ['gauge', 'Proporcional · medidor'], ['display', 'Proporcional · valor numérico'], ['lamp', 'Digital · lámpara (encendida si el valor es distinto de 0)']];
    }
    function bindWizard() {
      var tags = reg.list().filter(function (t) { return resKind(t) in RES_GROUP; });
      if (!tags.length) { U.toast('No hay recursos del PLC disponibles todavía (¿hay enlace con el PLC?).', 'warn'); return; }
      var sel = ed.selObjs(), cur = sel.length === 1 && ['lamp', 'display', 'gauge', 'bar', 'switch', 'button'].indexOf(sel[0].type) >= 0 ? sel[0] : null;
      var modeSel = h('select', { 'class': 'hmi-in', id: 'bw-mode', 'aria-label': 'Qué vincular' }, [h('option', { value: 'new', text: 'Agregar un objeto nuevo a la pantalla' })]);
      if (cur) { modeSel.insertBefore(h('option', { value: 'cur', text: 'Vincular el objeto seleccionado: ' + U.TYPE_LBL(cur.type) + (cur.label ? ' «' + cur.label + '»' : '') }), modeSel.firstChild); modeSel.value = 'cur'; }
      var resSel = h('select', { 'class': 'hmi-in', id: 'bw-res', 'aria-label': 'Recurso del PLC' }), repSel = h('select', { 'class': 'hmi-in', id: 'bw-rep', 'aria-label': 'Representación' });
      var lab = h('input', { type: 'text', 'class': 'hmi-in', id: 'bw-label', maxlength: 40, placeholder: 'Etiqueta (opcional)', 'aria-label': 'Etiqueta' });
      var order = ['DI', 'DO', 'PD', 'PW', 'MV', 'AI', 'VC', 'VS', 'SYS', 'ND']; var seen = {};
      order.forEach(function (k) { var list = tags.filter(function (t) { var rk = resKind(t); return (rk === 'NDI' ? 'ND' : rk) === k; }); if (!list.length) return; var g = h('optgroup', { label: RES_GROUP[k] });
        list.forEach(function (t) { if (seen[t.name]) return; seen[t.name] = 1; g.appendChild(h('option', { value: t.name, text: t.name + ' · ' + t.ref + (t.desc ? ' · ' + t.desc : '') })); }); resSel.appendChild(g); });
      function fillReps() {
        var t = reg.byName(resSel.value); repSel.textContent = ''; if (!t) return;
        var list = repsFor(t); if (modeSel.value === 'cur' && cur) list = list.filter(function (r) { return r[0] === cur.type; });
        if (!list.length) repSel.appendChild(h('option', { value: '', text: 'Este objeto no puede mostrar este recurso' }));
        list.forEach(function (r) { repSel.appendChild(h('option', { value: r[0], text: r[1] })); });
        if (modeSel.value === 'cur' && cur && !lab.value) lab.value = cur.label || '';
      }
      resSel.addEventListener('change', fillReps); modeSel.addEventListener('change', fillReps);
      if (cur && cur.tag && reg.byName(cur.tag)) resSel.value = cur.tag; fillReps();
      function apply(live) {
        var t = reg.byName(resSel.value), type = repSel.value; if (!t || !type) { U.toast('Elija un recurso y una representación compatibles.', 'warn'); return false; }
        var label = lab.value.trim().slice(0, 40) || t.name, props = { tag: t.name, label: label };
        if (type === 'button') { props = { label: label, act: [{ ev: 'press', do: 'vcmd', tag: t.name, op: 'hold' }, { ev: 'release', do: 'vcmd', tag: t.name, op: 'hold' }] }; }
        if (type === 'bar' || type === 'gauge') { var lo = t.eng ? t.eng.min : 0, hi = t.eng ? t.eng.max : 100; props.min = lo; props.max = hi; if (t.unit) props.unit = t.unit; }
        if (type === 'display') { if (t.unit) props.unit = t.unit; if (t.dec !== undefined) props.dec = t.dec; }
        if (modeSel.value === 'cur' && cur && type === cur.type) { ed.setProps([cur.id], props, 'wizard'); ed.flush(); } else ed.addObject(type, props);
        U.toast('«' + label + '» vinculado a ' + t.name + ' (' + t.ref + ')', 'info', 3000);
        if (live) { var op = opts.modeSelect && opts.modeSelect.querySelector('option[value="operate"]'); A.requestMode(op && !op.disabled ? 'operate' : 'preview'); }
        return true;
      }
      U.dialog('Vincular con el PLC', h('div', { 'class': 'hmi-form' }, [
        h('p', { 'class': 'hmi-hint', text: 'Cuatro pasos: objeto, etiqueta, recurso del PLC y representación. Después compruebe el resultado en vivo. Las opciones avanzadas siguen en el panel «Datos» y «Enlaces».' }),
        U.field('1 · Objeto', modeSel), U.field('2 · Etiqueta', lab), U.field('3 · Recurso del PLC', resSel), U.field('4 · Representación', repSel)]),
        [{ label: 'Cancelar' }, { label: 'Aplicar', run: function () { return apply(false) !== false; } }, { label: 'Aplicar y ver en vivo', primary: true, run: function () { return apply(true) !== false; } }]);
    }
    A.bindWizard = bindWizard;
    function helpDialog() {
      var sc = [['V / H / R / E / L / P / T', 'Seleccionar · Mano · Rectángulo · Elipse · Línea · Polilínea · Texto'], ['Clic / Mayús+clic / arrastrar vacío', 'Seleccionar · añadir · selección por marco'], ['Flechas (Mayús = ×10)', 'Mover la selección'], ['Alt (al arrastrar)', 'Sin imán ni guías'], ['Mayús (al arrastrar/redimensionar/girar)', 'Restringir eje · mantener proporción · girar de 15° en 15°'], ['Rueda · Ctrl+rueda · Espacio+arrastrar', 'Zoom · zoom · mover la vista'], ['+ / − / 0 / 1', 'Acercar · alejar · ajustar · 100 %'], ['Ctrl+Z / Ctrl+Mayús+Z', 'Deshacer / rehacer'], ['Ctrl+C / X / V / D', 'Copiar · cortar · pegar · duplicar'], ['Ctrl+G / Ctrl+Mayús+G', 'Agrupar / desagrupar'], ['Supr · Enter · Esc', 'Eliminar · editar texto · cancelar'], ['Doble clic', 'Editar el texto del objeto'], ['Táctil', 'Un dedo: seleccionar/mover · dos dedos: zoom y desplazar · mantener pulsado: menú']];
      var tbl = h('table', { 'class': 'hmi-keys' }); sc.forEach(function (r) { tbl.appendChild(h('tr', null, [h('th', { text: r[0] }), h('td', { text: r[1] })])); });
      var body = h('div', { 'class': 'hmi-help-b' }, [h('h3', { text: 'Primeros pasos' }), h('ol', null, ['Arrastra un objeto desde «Objetos» (o dibuja una forma con el ratón/dedo).', 'Selecciónalo y ajusta posición, color y texto en «Propiedades».', 'En «Enlaces» conéctalo a un TAG: color, nivel, giro, texto, visibilidad… con plantillas listas.', 'Pasa a «Vista previa» para ver datos reales, o simula valores en «Datos» sin PLC.', 'Selecciona varios objetos y usa «Crear componente» para reutilizarlos con otros TAGs.'].map(function (t) { return h('li', { text: t }); })), h('h3', { text: 'Atajos' }), tbl, h('h3', { text: 'Seguridad' }), h('p', { text: 'Los comandos solo se envían en modo Operación, con la concesión armada (PIN) y la operación remota habilitada; cada uno se confirma leyendo el bit de vuelta. Eso no prueba que el actuador físico se haya movido. PLC-CORE-MDE no es un PLC de seguridad: use una parada de emergencia física.' })]);
      U.dialog('Ayuda del editor HMI', body, [{ label: 'Entendido', primary: true }], { wide: true });
    }
    A.help = helpDialog;
    document.addEventListener('keydown', function (e) {
      if (!rootEl.offsetParent && !rootEl.getClientRects().length) return; if (ed.isTyping(e.target)) return;
      if (e.key === '?' && !e.ctrlKey && !e.metaKey) { e.preventDefault(); helpDialog(); return; }
      if (e.target === ed.stage || !rootEl.contains(e.target) && e.target !== document.body) return; if (rootEl.contains(e.target) && e.target.tagName === 'BUTTON' && (e.key === 'Enter' || e.key === ' ')) return;
      ed.key(e);
    });
    document.addEventListener('dragover', function (e) { if (rootEl.contains(e.target)) e.preventDefault(); });
    document.addEventListener('drop', function (e) { if (!rootEl.contains(e.target)) return; e.preventDefault(); var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (f && /\.json$/i.test(f.name)) { var rd = new FileReader(); rd.onload = function () { var r = A.importText(String(rd.result)); if (!r.ok) U.toast('No se pudo abrir: ' + r.errors[0], 'bad', 6000); }; rd.readAsText(f); } });

    /* ── estado vacío ── */
    var empty = h('div', { 'class': 'hmi-empty', hidden: true }, [h('div', { 'class': 'hmi-empty-c' }, [icon('display', 40), h('h3', { text: 'Lienzo vacío' }), h('p', { text: 'Arrastra un objeto desde la izquierda, dibuja una forma o carga un ejemplo para ver cómo se construye una pantalla.' }), h('div', { 'class': 'hmi-row center' }, [h('button', { type: 'button', 'class': 'hmi-btn txt primary', 'data-cmd': 'empty-examples', text: 'Ver ejemplos', onclick: examplesDialog }), h('button', { type: 'button', 'class': 'hmi-btn txt', text: 'Ayuda', onclick: helpDialog })])])]);
    stageHost.appendChild(empty);
    function emptyState() { var s = ed.surf(); empty.hidden = !(A.mode === 'design' && !ed.isComp() && !s.objects.length && ed.S.tool === 'select'); }
    ['change', 'screen', 'project', 'mode', 'tool'].forEach(function (e) { ed.on(e, emptyState); });

    /* ═════ RUNTIME ═════ */
    var live = { map: {}, t: 0, over: {} };
    function liveRefresh() {
      var snap = opts.getSnap(), st = opts.getLinkStatus(); if (!snap && !st) return;
      var evd = reg.evaluate(snap, st), m = {}; Object.keys(evd).forEach(function (id) { var e = evd[id]; m[e.name] = { v: e.value, q: e.quality, raw: e.raw, text: e.text }; }); live.map = m; live.t = performance.now();
    }
    function runLookup(name) { var o = live.over[name]; if (o) return o; return live.map[name]; }
    function demoLookup(name) { var d = ed.S.demo.on ? ed.S.demo.vals[name] : null; return d ? { v: d.v, q: 'GOOD', text: String(d.v) } : undefined; }
    function ctxNow() { return B.makeCtx(A.mode === 'design' ? demoLookup : runLookup, performance.now() / 1000); }
    ed.ctxProvider = ctxNow;
    function demoTick(t) {
      var D = ed.S.demo; if (!D.on) return;
      Object.keys(D.vals).forEach(function (n) {
        var d = D.vals[n]; if (!d || d.gen === 'fixed') return; var per = d.per || 4, ph = (t % per) / per;
        if (d.gen === 'sine') d.v = (d.lo + d.hi) / 2 + (d.hi - d.lo) / 2 * Math.sin(2 * Math.PI * ph); else if (d.gen === 'ramp') d.v = d.lo + (d.hi - d.lo) * ph; else if (d.gen === 'pulse') d.v = ph < 0.5;
      });
    }
    var raf = 0, lastT = 0, lastLive = 0;
    function frame(now) {
      raf = requestAnimationFrame(frame); var dt = Math.min(0.1, (now - lastT) / 1000); if (now - lastT < 30) return; lastT = now;
      var run = A.mode !== 'design', demo = A.mode === 'design' && ed.S.demo.on;
      if (!run && !demo) return;
      if (run && now - lastLive > 100) { liveRefresh(); lastLive = now; }
      if (demo) demoTick(now / 1000);
      var ctx = ctxNow(); ed.renderer.update(ctx, { static: false }); ed.renderer.frame(dt, ctx, now / 1000);
      if (demo && ed.S.sel.length) ed.drawOverlay();
    }
    A.frame = function (ms) { if (ms === undefined) ms = performance.now(); liveRefresh(); var ctx = ctxNow(); ed.renderer.update(ctx, { static: A.mode === 'design' && !ed.S.demo.on }); ed.renderer.frame(0.016, ctx, ms / 1000); };
    function startLoop() { if (!raf) { lastT = 0; raf = requestAnimationFrame(frame); } }
    function stopLoop() { if (raf) { cancelAnimationFrame(raf); raf = 0; } }

    /* ── modos ── */
    A.requestMode = function (m) {
      if (opts.modeSelect) { var o = opts.modeSelect.querySelector('option[value="' + m + '"]'); if (o && o.disabled) { U.toast('La operación remota está deshabilitada (por defecto).', 'warn'); return; } opts.modeSelect.value = m; opts.modeSelect.dispatchEvent(new Event('change')); }
      A.applyMode(m);
    };
    A.applyMode = function (m) {
      if (m === A.mode) return; if (ed.isComp()) ed.exitComponent(); ed.cancelDrag(); ed.flush(); U.closePop();
      A.mode = m; live.over = {}; ed.setMode(m === 'design' ? 'design' : 'run');
      ed.S.fitPad = m === 'design' ? 28 : 4; ed.S.autoFit = m !== 'design';   /* RC3-S2: en Operación/Vista previa el lienzo se re-ajusta (proporcional, centrado) a cada cambio de tamaño; las coordenadas del proyecto no se tocan */
      if (m !== 'design') { if (!project_ok()) { /* nada */ } liveRefresh(); startLoop(); ed.setTool('select'); rootEl.classList.remove('show-left', 'show-right'); } else { if (!ed.S.demo.on) stopLoop(); else startLoop(); }
      paintTb(); paintScreens(); paintStatus(); emptyState(); ed.fit();
      if (m === 'operate' && !opts.kiosk && !opts.operateStatus) U.toast(opts.operateHint || 'Operación: los comandos requieren la concesión armada (PIN).', 'info', 4200);
    };
    function project_ok() { return true; }
    A.syncFromCommander = function () { var m = cmdr.getMode(); if (m !== A.mode) A.applyMode(m); else paintTb(); };
    setInterval(function () { A.syncFromCommander(); if (A.mode === 'design' && ed.S.demo.on) startLoop(); }, 400);
    if (opts.modeSelect) opts.modeSelect.addEventListener('change', function () { A.applyMode(opts.modeSelect.value); });
    ed.on('tool', function () { emptyState(); });

    /* ── interacción en Vista previa / Operación ── */
    var rt = { drag: null, hint: 0 };
    function interactive(o) { return (o.act && o.act.length) || ['button', 'switch', 'slider', 'input'].indexOf(o.type) >= 0; }
    function recAtNode(node) {
      var r = ed.renderer.recFrom(node);
      while (r) { if (interactive(r.o)) return r; var up = r.g.parentNode; r = up ? ed.renderer.recFrom(up) : null; if (r && r.g === up && !r.o) break; }
      return null;
    }
    function tagOf(rec, name) { var ctx = rec.lastCtx; var n = ctx ? ctx.resolveTag(name || '') : name; return n ? { name: n, def: reg.byName(n) } : { name: null, def: null }; }
    function flash(rec, cls) { var g = rec.g; ['hmi-pending', 'hmi-okf', 'hmi-failf'].forEach(function (c) { g.classList.remove(c); }); if (cls) { g.classList.add(cls); if (cls !== 'hmi-pending') setTimeout(function () { g.classList.remove(cls); }, 900); } }
    function report(rec, label, p, ropts) {
      flash(rec, 'hmi-pending');
      return p.then(function (r) {
        if (r && r.state === 'BLOCKED' && r.reason === 'needs_confirm' && !(ropts && ropts.confirmed)) { flash(rec, null); return confirmCritical(label).then(function (ok) { if (ok && ropts && ropts.retry) return report(rec, label, ropts.retry({ confirmed: true }), { confirmed: true }); return r; }); }
        var st = r && r.state; if (st === 'CONFIRMED') { flash(rec, 'hmi-okf'); U.mark(rec.g, '✓ ' + label + ' · bit confirmado', 'ok', 2200); }   /* RC3.1: confirmación breve junto al control; no tapa el proceso */
        else if (st === 'UNCONFIRMED' || st === 'TIMEOUT') { flash(rec, 'hmi-failf'); U.toast(label + ': orden enviada pero NO confirmada (' + st + '): el bit no se leyó de vuelta a tiempo.', 'warn', 7000); }
        else { flash(rec, 'hmi-failf'); U.toast(label + ': ' + (st === 'BLOCKED' ? (REASON[r.reason] || ('bloqueado: ' + r.reason)) : (st || 'sin respuesta') + (r && r.reason ? ' (' + r.reason + ')' : '')), 'bad', 5200); }
        if (opts.log) opts.log('HMI ' + label + ' → ' + st + (r && r.reason ? ' (' + r.reason + ')' : '')); return r;
      }, function () { flash(rec, 'hmi-failf'); U.toast(label + ': error de comunicación.', 'bad'); });
    }
    function confirmCritical(label) { return new Promise(function (res) { U.dialog('Confirmar comando crítico', h('p', { text: 'El TAG está marcado como crítico. ¿Enviar «' + label + '»?' }), [{ label: 'Cancelar', run: function () { res(false); } }, { label: 'Enviar', primary: true, run: function () { res(true); } }], { onClose: function (v) { if (v !== 'Enviar') res(false); } }); }); }
    function ask(title, def, o) {
      return new Promise(function (res) {
        var inp = h('input', { type: 'number', 'class': 'hmi-in', value: def === undefined || def === null ? '' : String(def), step: o.step || 'any', 'aria-label': title }); var done = false; function fin(v) { if (!done) { done = true; res(v); } }
        var d = U.dialog(title, h('div', { 'class': 'hmi-form' }, [U.field('Valor' + (o.unit ? ' (' + o.unit + ')' : ''), inp, o.hint || '')]), [{ label: 'Cancelar', run: function () { fin(null); } }, { label: 'Escribir', primary: true, run: function () { var n = Number(inp.value); if (inp.value === '' || !isFinite(n)) { return false; } fin(n); } }], { onClose: function () { fin(null); } });
        inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); var b = d.box.querySelector('.hmi-modal-f .primary'); if (b) b.click(); } });
      });
    }
    function readOnlyHint() { var n = Date.now(); if (n - rt.hint > 4000) { rt.hint = n; U.toast('Vista previa: solo lectura. Pasa a Operación para enviar comandos.', 'info'); } }
    function cur(name) { var s = name ? live.map[name] : null; return s; }
    var KIND = { DI: 'measured', AI: 'measured', DO: 'calc', DL: 'calc', PW: 'calc', PD: 'calc', MV: 'sim', VC: 'cmd', VS: 'cfg' };
    function openInfo(rec, a) {
      if (typeof HmiTouch === 'undefined') return;
      var ctxn = function (n) { return tagOf(rec, n); };
      HmiTouch.infoWindow(a.title || 'Información', function () {
        var rows = []; (a.tags || []).forEach(function (n) {
          var T = ctxn(n); if (!T.name) { if (!/^\$/.test(n)) rows.push([n, 'sin TAG asignado']); return; } var d = T.def, c = live.map[T.name], m = /^([A-Z]+):/.exec(d && d.ref || '');
          var val = !d ? 'TAG inexistente' : (!c || c.v === null || c.v === undefined || c.q === 'UNAVAILABLE' || c.q === 'BAD') ? 'sin dato' : (c.text !== undefined && c.text !== null ? String(c.text) : String(c.v)) + (d.unit && String(c.text || '').indexOf(d.unit) < 0 ? ' ' + d.unit : '');
          rows.push([(d && d.desc && d.desc.length < 34 ? d.desc : T.name), val, m ? KIND[m[1]] : undefined]);
        });
        return rows.length ? rows : [['Sin variables', 'este objeto no tiene TAGs informativos']];
      });
    }
    function runAct(rec, a, evName, extra) {
      if (a.do === 'goto') { if (evName === 'click') ed.switchScreen(a.screen); return; }
      if (a.do === 'info') { if (evName === 'click') openInfo(rec, a); return; }      /* RC3-S2: solo consulta; también en Vista previa */
      if (A.mode !== 'operate') { readOnlyHint(); return; }
      var T = tagOf(rec, a.tag); if (!T.def) { U.toast(REASON.notag, 'warn'); return; }
      var id = T.def.id, lbl = T.name;
      if (a.do === 'vcmd') {
        if (a.op === 'hold') { if (evName === 'press') report(rec, lbl + ' (mantenido)', cmdr.press(id)); else if (evName === 'release') { cmdr.release(id); } return; }
        if (evName !== 'click' && a.ev !== evName) return;
        var val = a.op === 'on' ? 1 : a.op === 'off' ? 0 : null;
        if (val === null) { var c = cur(T.name); if (!c || c.v === null || c.v === undefined || c.q === 'UNAVAILABLE' || c.q === 'BAD') { U.toast('Sin dato del TAG «' + lbl + '»: no se puede invertir.', 'warn'); return; } val = c.v ? 0 : 1; }
        var send = function (ro) { return cmdr.request(id, val, ro); }; report(rec, lbl + (val ? ' ON' : ' OFF'), send(), { retry: send });
      } else if (a.do === 'vset') {
        var go = function (v) { var send = function (ro) { return cmdr.setpoint(id, v, ro); }; report(rec, lbl + ' = ' + v, send(), { retry: send }); };
        if (a.val === 'ask') ask('Escribir consigna: ' + lbl, cur(T.name) && cur(T.name).v, { unit: T.def.unit }).then(function (v) { if (v !== null) go(v); }); else go(a.val);
      }
    }
    function onRunDown(e) {
      if (A.mode === 'design') return; var rec = recAtNode(e.target); if (!rec) return; var o = rec.o;
      try { ed.stage.setPointerCapture(e.pointerId); } catch (x) { /* ok */ }
      rt.drag = { rec: rec, id: e.pointerId, moved: false, x: e.clientX, y: e.clientY };
      (o.act || []).forEach(function (a) { if (a.ev === 'press') runAct(rec, a, 'press'); else if (a.do === 'vcmd' && a.op === 'hold' && a.ev === 'press') { /* ya ejecutado */ } });
      if (o.type === 'slider' && A.mode === 'operate') { sliderMove(rec, e, true); }
      flashPress(rec, true);
    }
    function flashPress(rec, on) { rec.g.classList.toggle('hmi-down', on); }
    function sliderMove(rec, e, first) {
      var o = rec.o, p = rec.p || o, T = tagOf(rec, o.tag); if (!T.def) { if (first) U.toast(REASON.notag, 'warn'); return; }
      var r = rec.g.getBoundingClientRect(), horiz = p.orient === 'h', f = horiz ? (e.clientX - r.left - 12) / Math.max(1, r.width - 24) : 1 - (e.clientY - r.top - 12) / Math.max(1, r.height - 24); f = Math.min(1, Math.max(0, f));
      var v = p.min + f * (p.max - p.min), dec = isFinite(p.dec) ? p.dec : 0; v = Math.round(v * Math.pow(10, Math.min(dec, 3))) / Math.pow(10, Math.min(dec, 3)); rt.drag.value = v; live.over[T.name] = { v: v, q: 'GOOD', text: String(v) };
    }
    function onRunMove(e) { var d = rt.drag; if (!d || d.id !== e.pointerId) return; if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6) d.moved = true; if (d.rec.o.type === 'slider' && A.mode === 'operate') sliderMove(d.rec, e); }
    function onRunUp(e) {
      var d = rt.drag; if (!d || d.id !== e.pointerId) return; rt.drag = null; flashPress(d.rec, false); var rec = d.rec, o = rec.o; try { ed.stage.releasePointerCapture(e.pointerId); } catch (x) { /* ok */ }
      var inside = ed.renderer.recFrom(document.elementFromPoint(e.clientX, e.clientY)); var clicked = e.type === 'pointerup' && !d.moved;
      (o.act || []).forEach(function (a) { if (a.ev === 'release') runAct(rec, a, 'release'); else if (a.ev === 'click' && clicked) runAct(rec, a, 'click'); });
      if (e.type !== 'pointerup') return;
      if (o.type === 'slider') { var T = tagOf(rec, o.tag); if (T.def && A.mode === 'operate' && d.value !== undefined) { var v = d.value; var send = function (ro) { return cmdr.setpoint(T.def.id, v, ro); }; report(rec, T.name + ' = ' + v, send(), { retry: send }).then(function () { delete live.over[T.name]; }); } else { if (T.name) delete live.over[T.name]; if (A.mode !== 'operate') readOnlyHint(); } return; }
      if (!clicked) return;
      if (o.type === 'switch') {
        if (A.mode !== 'operate') { readOnlyHint(); return; } var S = tagOf(rec, o.tag); if (!S.def) { U.toast(REASON.notag, 'warn'); return; } var c = cur(S.name);
        if (!c || c.v === null || c.v === undefined || c.q === 'UNAVAILABLE' || c.q === 'BAD') { U.toast('Sin dato del TAG «' + S.name + '»: no se puede invertir.', 'warn'); return; }
        var nv = c.v ? 0 : 1, sd = function (ro) { return cmdr.request(S.def.id, nv, ro); }; report(rec, S.name + (nv ? ' ON' : ' OFF'), sd(), { retry: sd });
      } else if (o.type === 'input') {
        if (A.mode !== 'operate') { readOnlyHint(); return; } var I2 = tagOf(rec, o.tag); if (!I2.def) { U.toast(REASON.notag, 'warn'); return; }
        var lim = I2.def.limits || {}, hint = (lim.lo !== undefined || lim.hi !== undefined) ? 'Rango: ' + (lim.lo !== undefined ? lim.lo : '−∞') + ' … ' + (lim.hi !== undefined ? lim.hi : '+∞') : '';
        ask('Escribir consigna: ' + I2.name, cur(I2.name) && cur(I2.name).v, { unit: I2.def.unit, hint: hint }).then(function (v) { if (v === null) return; var sd2 = function (ro) { return cmdr.setpoint(I2.def.id, v, ro); }; report(rec, I2.name + ' = ' + v, sd2(), { retry: sd2 }); });
      } else if (o.type === 'button' && !(o.act && o.act.length)) { U.toast('Este botón no tiene acciones asignadas (pestaña Acciones, en modo Diseño).', 'info'); }
    }
    ed.stage.addEventListener('pointerdown', onRunDown); ed.stage.addEventListener('pointermove', onRunMove); ed.stage.addEventListener('pointerup', onRunUp); ed.stage.addEventListener('pointercancel', onRunUp);
    ed.stage.addEventListener('keydown', function (e) { if (A.mode === 'design') return; });
    /* RC3.1: un comando MANTENIDO jamás queda activo si se pierde el gesto: cancelación táctil, pérdida de foco, pestaña oculta, salida de pantalla completa o cambio de página */
    function releaseHeld(why) { var d = rt.drag; if (!d) return; onRunUp({ type: 'pointercancel', pointerId: d.id, clientX: d.x, clientY: d.y }); try { cmdr.releaseAll(); } catch (x) { /* ok */ } if (opts.log) opts.log('HMI comando mantenido liberado (' + why + ')'); }
    A.releaseHeld = releaseHeld;
    window.addEventListener('blur', function () { releaseHeld('foco perdido'); }); window.addEventListener('pagehide', function () { releaseHeld('página oculta'); });
    document.addEventListener('visibilitychange', function () { if (document.hidden) releaseHeld('pestaña oculta'); });
    document.addEventListener('fullscreenchange', function () { releaseHeld('cambio de pantalla completa'); });
    try { if (window.parent !== window && window.parent.document) window.parent.document.addEventListener('fullscreenchange', function () { releaseHeld('cambio de pantalla completa'); }); } catch (x) { /* sin padre */ }
    ed.stage.addEventListener('lostpointercapture', function (e) { if (rt.drag && rt.drag.id === e.pointerId) releaseHeld('captura de puntero perdida'); });

    /* ── tema ── */
    new MutationObserver(function () { var t = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark'; if (t !== ed.S.theme) { ed.setTheme(t); if (A.mode !== 'design') A.frame(); } }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

    /* ── arranque ── */
    (ed.S.project.settings && ed.S.project.settings.demoTags || []).forEach(function (d) { ed.S.demo.vals[d.n] = { v: d.v, gen: 'fixed', lo: 0, hi: 100, per: 4 }; });
    A.applyProjectTags = applyProjectTags; A.helpers = { env: env, makeComponentDialog: makeComponentDialog };
    applyProjectTags(); paintTb(); paintScreens(); paintStatus(); emptyState(); paintDbar();
    if (A.loadErrors && A.loadErrors.length) U.toast('El proyecto guardado tenía ' + A.loadErrors.length + ' elemento(s) no válido(s) que se descartaron.', 'warn', 6000);
    A.project = function () { return ed.S.project; };
    A.fit = function () { ed.fit(); };
    A.metrics = function () { return ed.metrics(); };
    setTimeout(function () { ed.fit(); }, 0);
    return A;
  }
  return { mount: mount };
}));
