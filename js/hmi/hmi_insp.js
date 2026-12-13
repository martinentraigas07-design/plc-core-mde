/* PLC-CORE-MDE — HMI: inspector del editor (E9.2)
 * Pestañas: Propiedades · Enlaces (propiedad ⇄ expresión sobre TAGs) · Acciones · Pantalla · Datos (TAGs y simulación local).
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory(require('./hmi_model.js'), require('./hmi_expr.js'), require('./hmi_ui.js'));
  else root.HmiInsp = factory(root.HmiModel, root.HmiExpr, root.HmiUI);
}(typeof self !== 'undefined' ? self : this, function (M, X, U) {
  'use strict';
  var h = U.h, icon = U.icon;
  var LBL = { x: 'X', y: 'Y', w: 'Ancho', h: 'Alto', rot: 'Giro (°)', opacity: 'Opacidad', fill: 'Relleno', stroke: 'Borde / línea', sw: 'Grosor', dash: 'Trazo', rx: 'Esquinas', lvl: 'Nivel', lvlColor: 'Color de nivel', lvlDir: 'Dirección', text: 'Texto', fs: 'Tamaño', fw: 'Peso', ta: 'Alineación', font: 'Fuente', fc: 'Color del texto', src: 'Imagen', fit: 'Ajuste', tag: 'TAG', ex: 'Expresión', min: 'Mínimo', max: 'Máximo', dec: 'Decimales', unit: 'Unidad', orient: 'Orientación', label: 'Etiqueta', onColor: 'Color ON', offColor: 'Color OFF', shape: 'Forma', ticks: 'Marcas', spin: 'Giro continuo (°/s)', flow: 'Flujo animado', blink: 'Parpadeo (Hz)', visible: 'Visible' };
  var ENUM_L = { dash: { '': 'Continuo', dash: 'Guiones', dot: 'Puntos', dashdot: 'Guion-punto' }, fw: { normal: 'Normal', bold: 'Negrita' }, ta: { start: 'Izquierda', middle: 'Centro', end: 'Derecha' }, font: { ui: 'Texto', mono: 'Monoespaciada' }, lvlDir: { up: 'Hacia arriba', down: 'Hacia abajo', left: 'Hacia la izquierda', right: 'Hacia la derecha' }, orient: { v: 'Vertical', h: 'Horizontal' }, shape: { circle: 'Círculo', square: 'Cuadrada' }, fit: { contain: 'Contener', cover: 'Cubrir', stretch: 'Estirar' } };
  var PROP_L = { x: 'Posición X', y: 'Posición Y', w: 'Ancho', h: 'Alto', rot: 'Giro (°)', opacity: 'Opacidad (0–1)', visible: 'Visible', fill: 'Relleno', stroke: 'Borde / línea', sw: 'Grosor de línea', text: 'Texto', lvl: 'Nivel de relleno (0–1)', lvlColor: 'Color del nivel', spin: 'Giro continuo (°/s)', flow: 'Flujo animado', blink: 'Parpadeo (Hz)', fs: 'Tamaño de texto', fc: 'Color del texto', onColor: 'Color ON', offColor: 'Color OFF' };
  var MODE_L = { direct: 'Valor directo', linear: 'Escala lineal', bool: 'Sí / No', steps: 'Escalones (umbrales)', enum: 'Valores exactos' };
  var COMMON = ['x', 'y', 'w', 'h', 'rot', 'opacity', 'locked', 'spin', 'blink', 'visible'];

  function defOf(key) { var d = M.PD[key]; if (!d) return ''; return d[0] === 'n' ? d[3] : d[0] === 'c' ? d[1] : d[0] === 's' ? d[2] : d[0] === 'b' ? d[1] : d[0] === 'e' ? d[2] : ''; }
  function allowed(o, key) { var T = M.TYPES[o.type]; return COMMON.indexOf(key) >= 0 || (T && T.props.indexOf(key) >= 0); }
  function val(o, key) { return o[key] !== undefined ? o[key] : defOf(key); }
  function activeKey(host) { var a = document.activeElement; if (a && host.contains(a) && a.getAttribute && a.getAttribute('data-key')) return { k: a.getAttribute('data-key'), s: a.selectionStart, e: a.selectionEnd }; return null; }
  function restoreKey(host, f) { if (!f) return; var el = host.querySelector('[data-key="' + f.k.replace(/"/g, '') + '"]'); if (el) { el.focus(); try { if (f.s !== null && f.s !== undefined) el.setSelectionRange(f.s, f.e); } catch (e) { /* tipo sin selección */ } } }
  function numInput(v, o, cb) {
    var i = h('input', { type: 'number', 'class': 'hmi-in', value: v === undefined || v === null ? '' : String(Math.round(v * 1000) / 1000), step: o.step || 'any', min: o.min, max: o.max, 'data-key': o.key, 'aria-label': o.label });
    i.addEventListener('input', function () { if (i.value === '' || i.value === '-') return; var n = Number(i.value); if (!isFinite(n)) return; if (o.min !== undefined && n < o.min) n = o.min; if (o.max !== undefined && n > o.max) n = o.max; cb(n); });
    i.addEventListener('keydown', function (e) { e.stopPropagation(); if (e.key === 'Escape') i.blur(); });
    return i;
  }
  function textInput(v, o, cb) {
    var i = h('input', { type: 'text', 'class': 'hmi-in' + (o.mono ? ' mono' : ''), value: v === undefined ? '' : v, maxlength: o.max || 60, 'data-key': o.key, 'aria-label': o.label, placeholder: o.ph || '', autocomplete: 'off', spellcheck: 'false' });
    i.addEventListener('input', function () { cb(i.value); }); i.addEventListener('keydown', function (e) { e.stopPropagation(); if (e.key === 'Escape') i.blur(); }); return i;
  }
  function selectInput(v, opts, o, cb) {
    var s = h('select', { 'class': 'hmi-in', 'data-key': o.key, 'aria-label': o.label }); opts.forEach(function (p) { var op = h('option', { value: p[0], text: p[1] }); if (String(p[0]) === String(v)) op.selected = true; s.appendChild(op); });
    s.addEventListener('change', function () { cb(s.value); }); s.addEventListener('keydown', function (e) { e.stopPropagation(); }); return s;
  }
  function row(label, ctrl, cls) { return h('div', { 'class': 'hmi-pr' + (cls ? ' ' + cls : '') }, [h('label', { 'class': 'hmi-pl', text: label }), ctrl]); }
  function sect(title, kids, open) { var d = h('details', { 'class': 'hmi-sec', open: open === false ? false : true }, [h('summary', { text: title })].concat(kids)); return d; }

  function create(ed, env, panes) {
    var P = function () { return ed.renderer.palette(); };

    /* selector de TAG (con parámetros del componente en edición) */
    function tagPicker(anchor, onPick, o) {
      o = o || {};
      var box = h('div', { 'class': 'hmi-tagpick' }), q = h('input', { type: 'search', 'class': 'hmi-in', placeholder: 'Buscar TAG…', 'aria-label': 'Buscar TAG', autocomplete: 'off' }), list = h('div', { 'class': 'hmi-tplist', role: 'listbox' });
      box.appendChild(q); box.appendChild(list);
      function paint() {
        list.textContent = ''; var f = q.value.trim().toLowerCase(), n = 0;
        function add(name, sub, kind) { if (f && (name + ' ' + sub).toLowerCase().indexOf(f) < 0) return; n++; list.appendChild(h('button', { type: 'button', role: 'option', 'class': 'hmi-tp ' + kind, onclick: function () { U.closePop(); onPick(name); } }, [h('b', { text: name }), h('small', { text: sub })])); }
        if (ed.isComp()) (ed.surf().params || []).forEach(function (p) { if (p.t === 'tag') add('$' + p.n, 'parámetro del componente · ' + p.label, 'par'); });
        env.tags().forEach(function (t) { if (o.writable && t.perm !== 'RW') return; add(t.name, t.ref + ' · ' + t.type + (t.perm === 'RW' ? ' · escritura' : '') + (t.unit ? ' · ' + t.unit : ''), 'tag'); });
        if (!n) list.appendChild(h('p', { 'class': 'hmi-empty-t', text: o.writable ? 'No hay TAGs de escritura (VC/VS). Crea uno abajo.' : 'Sin coincidencias.' }));
      }
      q.addEventListener('input', paint); q.addEventListener('keydown', function (e) { e.stopPropagation(); });
      box.appendChild(h('button', { type: 'button', 'class': 'hmi-btn txt', onclick: function () { U.closePop(); env.createTag(function (nm) { onPick(nm); }); } }, [icon('plus', 16), h('span', { text: 'Crear TAG nuevo…' })]));
      paint(); U.popover(anchor, box); q.focus();
    }
    ed.tagPicker = tagPicker;
    function tagField(value, o, cb) {
      var inp = textInput(value, { key: o.key, label: o.label, max: 40, mono: true, ph: 'nombre del TAG' }, function (v) { cb(v); mark(); });
      var pick = h('button', { type: 'button', 'class': 'hmi-btn', title: 'Elegir TAG', 'aria-label': 'Elegir TAG', onclick: function () { tagPicker(pick, function (nm) { inp.value = nm; cb(nm); mark(); }, { writable: o.writable }); } }, [icon('bind', 16)]);
      var w = h('div', { 'class': 'hmi-tagf' }, [inp, pick]);
      function mark() { var v = inp.value, ok = !v || v.charAt(0) === '$' || !!env.tagByName(v); inp.classList.toggle('warn', !ok); inp.title = ok ? '' : 'Este TAG no existe en el proyecto. Créalo o elige otro.'; }
      mark(); return w;
    }

    /* ═════ Propiedades ═════ */
    function paintProps() {
      var host = panes.props, fk = activeKey(host); host.textContent = ''; var objs = ed.selObjs();
      if (!objs.length) {
        host.appendChild(h('div', { 'class': 'hmi-tip' }, [h('b', { text: 'Nada seleccionado' }), h('p', { text: 'Haz clic en un objeto para editar sus propiedades. Arrastra sobre el vacío para seleccionar varios.' }), h('p', { 'class': 'hmi-hint', text: 'Atajos: V seleccionar · R rectángulo · E elipse · L línea · P polilínea · T texto · H mano · Ctrl+Z deshacer · Ctrl+G agrupar · ? ayuda.' })]));
        return;
      }
      var ids = objs.map(function (o) { return o.id; }), o0 = objs[0], single = objs.length === 1;
      function set(k, v) { var tg = objs.filter(function (o) { return allowed(o, k); }).map(function (o) { return o.id; }); if (tg.length) ed.setProps(tg, (function () { var p = {}; p[k] = v; return p; })(), 'f:' + k); }
      function mixed(k) { return objs.some(function (o) { return val(o, k) !== val(o0, k); }); }
      host.appendChild(h('div', { 'class': 'hmi-sel-h' }, [icon(single ? (o0.type === 'comp' ? 'comp' : o0.type === 'group' ? 'group' : o0.type) : 'group', 18), h('b', { text: single ? (o0.name || U.TYPE_LBL(o0.type)) : objs.length + ' objetos' }), single ? h('small', { text: U.TYPE_LBL(o0.type) }) : null]));
      if (single) host.appendChild(row('Nombre', textInput(o0.name || '', { key: 'name', label: 'Nombre del objeto', max: 40, ph: U.TYPE_LBL(o0.type) }, function (v) { ed.setProps(ids, { name: v }, 'f:name'); })));
      var g = [];
      [['x', 'X'], ['y', 'Y'], ['w', 'Ancho'], ['h', 'Alto'], ['rot', 'Giro °']].forEach(function (p) {
        var k = p[0]; if (!objs.every(function (o) { return allowed(o, k); })) return;
        var inp = numInput(mixed(k) ? '' : val(o0, k), { key: k, label: p[1], min: (k === 'w' || k === 'h') ? 1 : undefined, step: k === 'rot' ? 1 : 1 }, function (v) { set(k, v); }); if (mixed(k)) inp.placeholder = '—';
        g.push(h('label', { 'class': 'hmi-g2' }, [h('span', { text: p[1] }), inp]));
      });
      host.appendChild(sect('Posición y tamaño', [h('div', { 'class': 'hmi-grid2' }, g)]));
      if (objs.length > 1) {
        var A = function (ic, t, f) { return U.btn(ic, t, f, { title: t }); };
        host.appendChild(sect('Alinear y distribuir', [h('div', { 'class': 'hmi-bgrid' }, [A('alL', 'Alinear a la izquierda', function () { ed.align('left'); }), A('alC', 'Centrar horizontalmente', function () { ed.align('hcenter'); }), A('alR', 'Alinear a la derecha', function () { ed.align('right'); }), A('alT', 'Alinear arriba', function () { ed.align('top'); }), A('alM', 'Centrar verticalmente', function () { ed.align('vcenter'); }), A('alB', 'Alinear abajo', function () { ed.align('bottom'); }), A('dH', 'Distribuir horizontalmente', function () { ed.distribute('h'); }), A('dV', 'Distribuir verticalmente', function () { ed.distribute('v'); })]), h('div', { 'class': 'hmi-row' }, [h('button', { type: 'button', 'class': 'hmi-btn txt', text: 'Igualar ancho', onclick: function () { ed.sameSize('w'); } }), h('button', { type: 'button', 'class': 'hmi-btn txt', text: 'Igualar alto', onclick: function () { ed.sameSize('h'); } })])]));
      }
      // apariencia
      var look = [];
      ['fill', 'stroke', 'sw', 'dash', 'rx', 'opacity', 'lvlColor', 'lvlDir', 'onColor', 'offColor', 'shape'].forEach(function (k) {
        if (!objs.every(function (o) { return allowed(o, k); })) return; var d = M.PD[k], v = val(o0, k), ctl;
        if (d[0] === 'c') ctl = U.colorField(P, v, function (c) { set(k, c); }, { label: LBL[k] });
        else if (d[0] === 'n') ctl = numInput(v, { key: k, label: LBL[k], min: d[1], max: d[2], step: k === 'opacity' ? 0.05 : 1 }, function (n) { set(k, n); });
        else if (d[0] === 'e') ctl = selectInput(v, d[1].map(function (x) { return [x, (ENUM_L[k] || {})[x] || x]; }), { key: k, label: LBL[k] }, function (s) { set(k, s); });
        else return; look.push(row(LBL[k], ctl));
      });
      if (look.length) host.appendChild(sect('Apariencia', look));
      var txt = [];
      ['text', 'label', 'fs', 'fw', 'ta', 'font', 'fc'].forEach(function (k) {
        if (!objs.every(function (o) { return allowed(o, k); })) return; var d = M.PD[k], v = val(o0, k), ctl;
        if (d[0] === 'c') ctl = U.colorField(P, v, function (c) { set(k, c); }, { label: LBL[k] });
        else if (d[0] === 'n') ctl = numInput(v, { key: k, label: LBL[k], min: d[1], max: d[2] }, function (n) { set(k, n); });
        else if (d[0] === 'e') ctl = selectInput(v, d[1].map(function (x) { return [x, (ENUM_L[k] || {})[x] || x]; }), { key: k, label: LBL[k] }, function (s) { set(k, s); });
        else ctl = textInput(v, { key: k, label: LBL[k], max: d[1] }, function (s) { set(k, s); });
        txt.push(row(LBL[k], ctl));
      });
      if (txt.length) host.appendChild(sect('Texto', txt));
      // datos
      var dat = [];
      if (single && allowed(o0, 'tag')) dat.push(row('TAG', tagField(o0.tag || '', { key: 'tag', label: 'TAG', writable: false }, function (v) { set('tag', v); })));
      if (single && allowed(o0, 'ex')) dat.push(row('Expresión', textInput(o0.ex || '', { key: 'ex', label: 'Expresión', max: 240, mono: true, ph: 'opcional, p. ej. AI0 * 2' }, function (v) { set('ex', v); })));
      ['min', 'max', 'dec', 'unit', 'orient', 'ticks'].forEach(function (k) {
        if (!objs.every(function (o) { return allowed(o, k); })) return; var d = M.PD[k], v = val(o0, k), ctl;
        if (d[0] === 'n') ctl = numInput(v, { key: k, label: LBL[k], min: d[1], max: d[2], step: k === 'dec' || k === 'ticks' ? 1 : 'any' }, function (n) { set(k, n); });
        else if (d[0] === 'e') ctl = selectInput(v, d[1].map(function (x) { return [x, (ENUM_L[k] || {})[x] || x]; }), { key: k, label: LBL[k] }, function (s) { set(k, s); });
        else ctl = textInput(v, { key: k, label: LBL[k], max: d[1] }, function (s) { set(k, s); });
        dat.push(row(LBL[k], ctl));
      });
      if (dat.length) host.appendChild(sect(single && o0.type === 'slider' || o0.type === 'input' || o0.type === 'switch' ? 'Datos y escritura' : 'Datos', dat.concat(single && ['slider', 'input', 'switch'].indexOf(o0.type) >= 0 ? [h('p', { 'class': 'hmi-hint', text: 'En modo Operación escribe en este TAG (VC o VS) mediante el mismo mecanismo con concesión y confirmación del resto del SCADA.' })] : [])));
      if (single && (o0.type === 'alarmlist' || o0.type === 'trend' || o0.type === 'diaglist')) {
        var sk = [];
        if (o0.type === 'diaglist') {
          sk.push(row('Filas visibles', numInput(val(o0, 'rows'), { key: 'rows', label: 'Filas visibles', min: 3, max: 30, step: 1 }, function (n) { set('rows', n); })));
        } else if (o0.type === 'alarmlist') {
          sk.push(row('Filas visibles', numInput(val(o0, 'rows'), { key: 'rows', label: 'Filas visibles', min: 3, max: 30, step: 1 }, function (n) { set('rows', n); })));
          sk.push(row('Mostrar', selectInput(val(o0, 'show'), [['active', 'Alarmas abiertas (activas o por reconocer)'], ['unack', 'Solo sin reconocer'], ['all', 'Todas las configuradas']], { key: 'show', label: 'Mostrar' }, function (v) { set('show', v); })));
        } else {
          sk.push(row('Ventana de tiempo', selectInput(String(val(o0, 'win')), [['60', '1 minuto'], ['300', '5 minutos'], ['900', '15 minutos'], ['3600', '1 hora'], ['21600', '6 horas'], ['86400', '24 horas']], { key: 'win', label: 'Ventana de tiempo' }, function (v) { set('win', Number(v)); })));
          sk.push(row('Escala vertical', selectInput(val(o0, 'ymode'), [['norm', 'Normalizada (0–100 % de cada serie)'], ['abs', 'Común (mismas unidades)']], { key: 'ymode', label: 'Escala vertical' }, function (v) { set('ymode', v); })));
          var sel = String(o0.tlist || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean), box = h('div', { 'class': 'hmi-chk', role: 'group', 'aria-label': 'TAGs de la tendencia (máx. 8)' });
          env.tags().forEach(function (t) {
            var on = sel.indexOf(t.name) >= 0, cb = h('input', { type: 'checkbox', checked: on, 'aria-label': t.name, 'data-key': 'tl:' + t.name, onchange: function () {
              var cur = String(o0.tlist || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean), i = cur.indexOf(t.name);
              if (this.checked && i < 0) { if (cur.length >= 8) { this.checked = false; U.toast('Máximo 8 series por tendencia.', 'warn'); return; } cur.push(t.name); } else if (!this.checked && i >= 0) cur.splice(i, 1);
              set('tlist', cur.join(',')); } });
            box.appendChild(h('label', { 'class': 'hmi-chkrow' }, [cb, h('span', { text: t.name }), h('small', { text: t.ref })]));
          });
          sk.push(box);
        }
        sk.push(h('p', { 'class': 'hmi-hint', text: o0.type === 'trend' ? 'La tendencia dibuja lo que adquirió ESTE navegador mientras la página estuvo abierta; los tramos sin adquisición se sombrean. No es historial del PLC.' : 'Reconocer una alarma aquí es una acción local del navegador (no es un comando al PLC).' }));
        host.appendChild(sect('Supervisión', sk));
      }
      if (single && o0.type === 'image') {
        host.appendChild(sect('Imagen', [row('Ajuste', selectInput(val(o0, 'fit'), M.PD.fit[1].map(function (x) { return [x, ENUM_L.fit[x]]; }), { key: 'fit', label: 'Ajuste' }, function (s) { set('fit', s); })), h('div', { 'class': 'hmi-row' }, [h('button', { type: 'button', 'class': 'hmi-btn txt', text: 'Cambiar imagen…', onclick: function () { U.pickImage(function (s) { set('src', s); ed.flush(); }); } })]), h('p', { 'class': 'hmi-hint', text: 'Se guarda dentro del proyecto (máx. ' + Math.floor(M.LIM.IMG * 0.74 / 1024) + ' KB).' })]));
      }
      if (single && o0.type === 'gauge') host.appendChild(bandsEditor(o0));
      if (single && o0.pts) host.appendChild(sect('Forma', [h('div', { 'class': 'hmi-row' }, [h('button', { type: 'button', 'class': 'hmi-btn txt', text: 'Voltear horizontal', onclick: function () { ed.flip('h'); } }), h('button', { type: 'button', 'class': 'hmi-btn txt', text: 'Voltear vertical', onclick: function () { ed.flip('v'); } })])]));
      if (single && o0.type === 'comp') host.appendChild(compParams(o0));
      if (single && o0.type === 'group') host.appendChild(h('p', { 'class': 'hmi-hint', text: 'Grupo: se mueve, gira y escala como una sola pieza. Desagrupa (Ctrl+Mayús+G) para editar sus partes; los enlaces de cada parte se conservan.' }));
      restoreKey(host, fk);
    }
    function bandsEditor(o) {
      var list = h('div', { 'class': 'hmi-bands' });
      function commit(b) { ed.setProps([o.id], { bands: b }, 'bands'); }
      function paint() {
        list.textContent = ''; var b = (o.bands || []).map(function (x) { return Object.assign({}, x); });
        b.forEach(function (x, i) {
          list.appendChild(h('div', { 'class': 'hmi-brow' }, [numInput(x.a, { key: 'ba' + i, label: 'Desde' }, function (n) { b[i].a = n; commit(b); }), numInput(x.b, { key: 'bb' + i, label: 'Hasta' }, function (n) { b[i].b = n; commit(b); }), U.colorField(P, x.c, function (c) { b[i].c = c; commit(b); }, { label: 'Color de zona' }), h('button', { type: 'button', 'class': 'hmi-btn', 'aria-label': 'Quitar zona', title: 'Quitar zona', onclick: function () { b.splice(i, 1); commit(b); ed.flush(); paintProps(); } }, [icon('trash', 14)])]));
        });
        if (b.length < M.LIM.BANDS) list.appendChild(h('button', { type: 'button', 'class': 'hmi-btn txt', onclick: function () { b.push({ a: 0, b: 100, c: '@ok' }); commit(b); ed.flush(); paintProps(); } }, [icon('plus', 14), h('span', { text: 'Zona de color' })]));
      }
      paint(); return sect('Zonas de color del indicador', [list]);
    }
    function compParams(o) {
      var def = ed.S.project.components.filter(function (c) { return c.id === o.comp; })[0], kids = [];
      if (!def) return sect('Componente', [h('p', { 'class': 'hmi-hint', text: 'El componente de esta copia ya no existe.' })]);
      kids.push(h('div', { 'class': 'hmi-row' }, [h('button', { type: 'button', 'class': 'hmi-btn txt', onclick: function () { ed.editComponent(def.id); } }, [icon('edit', 14), h('span', { text: 'Editar «' + def.name + '»' })])]));
      def.params.forEach(function (p) {
        var cur = o.params && o.params[p.n] !== undefined ? o.params[p.n] : p.def, ctl;
        function put(v) { var np = Object.assign({}, o.params || {}); np[p.n] = v; ed.setProps([o.id], { params: np }, 'p:' + p.n); }
        if (p.t === 'tag') ctl = tagField(cur, { key: 'par-' + p.n, label: p.label }, put);
        else if (p.t === 'number') ctl = numInput(cur, { key: 'par-' + p.n, label: p.label }, put);
        else if (p.t === 'color') ctl = U.colorField(P, cur, put, { label: p.label });
        else if (p.t === 'bool') { ctl = h('input', { type: 'checkbox', 'data-key': 'par-' + p.n, checked: !!cur, 'aria-label': p.label, onchange: function () { put(this.checked); } }); }
        else ctl = textInput(cur, { key: 'par-' + p.n, label: p.label, max: 80 }, put);
        kids.push(row(p.label, ctl));
      });
      if (!def.params.length) kids.push(h('p', { 'class': 'hmi-hint', text: 'Este componente no tiene parámetros.' }));
      return sect('Parámetros de «' + def.name + '»', kids);
    }

    /* ═════ Enlaces ═════ */
    var TPL = [
      { id: 'color', t: 'Cambiar color según un TAG (sí / no)', mk: function (o) { var p = o.type === 'line' || o.type === 'polyline' ? 'stroke' : (o.type === 'text' ? 'fill' : 'fill'); return { prop: p, mode: 'bool', t: '@ok', f: '@muted' }; } },
      { id: 'range', t: 'Color por rangos (verde / amarillo / rojo)', mk: function (o) { return { prop: o.type === 'line' || o.type === 'polyline' ? 'stroke' : 'fill', mode: 'steps', rows: [{ k: 0, v: '@ok' }, { k: 60, v: '@warn' }, { k: 85, v: '@bad' }], d: '@muted' }; } },
      { id: 'vis', t: 'Mostrar u ocultar según un TAG', mk: function () { return { prop: 'visible', mode: 'direct' }; } },
      { id: 'lvl', t: 'Nivel de relleno proporcional', mk: function () { return { prop: 'lvl', mode: 'linear', i0: 0, i1: 100, o0: 0, o1: 1 }; } },
      { id: 'text', t: 'Texto dinámico (valor del TAG)', mk: function () { return { prop: 'text', mode: 'direct' }; } },
      { id: 'mov', t: 'Mover en X con el valor', mk: function (o) { return { prop: 'x', mode: 'linear', i0: 0, i1: 100, o0: o.x, o1: o.x + 100 }; } },
      { id: 'movy', t: 'Mover en Y con el valor', mk: function (o) { return { prop: 'y', mode: 'linear', i0: 0, i1: 100, o0: o.y, o1: o.y - 100 }; } },
      { id: 'rot', t: 'Girar con el valor (aguja)', mk: function () { return { prop: 'rot', mode: 'linear', i0: 0, i1: 100, o0: -90, o1: 90 }; } },
      { id: 'scale', t: 'Cambiar el tamaño con el valor', mk: function (o) { return { prop: 'h', mode: 'linear', i0: 0, i1: 100, o0: 4, o1: Math.max(8, o.h) }; } },
      { id: 'spin', t: 'Giro continuo cuando el TAG está activo', mk: function () { return { prop: 'spin', mode: 'bool', t: 180, f: 0 }; } },
      { id: 'flow', t: 'Flujo animado cuando el TAG está activo', mk: function () { return { prop: 'flow', mode: 'bool', t: 2, f: 0 }; } },
      { id: 'blink', t: 'Parpadeo cuando el TAG está activo', mk: function () { return { prop: 'blink', mode: 'bool', t: 2, f: 0 }; } },
      { id: 'op', t: 'Opacidad según el valor', mk: function () { return { prop: 'opacity', mode: 'linear', i0: 0, i1: 100, o0: 0.2, o1: 1 }; } }
    ];
    function supports(o, p) {
      var T = o.type;
      if (p === 'lvl' || p === 'lvlColor') return T === 'rect' || T === 'ellipse' || T === 'polygon';
      if (p === 'text') return T === 'text';
      if (p === 'onColor' || p === 'offColor') return T === 'lamp' || T === 'switch';
      if (p === 'fs' || p === 'fc') return ['text', 'display', 'button', 'bar', 'gauge', 'lamp', 'switch', 'slider', 'input'].indexOf(T) >= 0;
      if (p === 'fill') return ['line', 'polyline', 'image', 'group', 'comp'].indexOf(T) < 0;
      if (p === 'stroke' || p === 'sw') return ['group', 'comp', 'image', 'text'].indexOf(T) < 0;
      if (p === 'flow') return T === 'line' || T === 'polyline';
      return true;
    }
    function outEditor(prop, v, key, cb) {
      var t = M.ANIM[prop];
      if (t === 'n') return numInput(v, { key: key, label: 'Valor de salida' }, cb);
      if (t === 'b') return selectInput(v ? '1' : '0', [['1', 'Sí'], ['0', 'No']], { key: key, label: 'Valor de salida' }, function (s) { cb(s === '1'); });
      if (t === 'c') return U.colorField(P, typeof v === 'string' ? v : '@text', cb, { label: 'Color de salida' });
      return textInput(v === undefined ? '' : String(v), { key: key, label: 'Texto de salida', max: 200 }, cb);
    }
    function defOut(prop) { var t = M.ANIM[prop]; return t === 'n' ? 0 : t === 'b' ? true : t === 'c' ? '@text' : ''; }
    function paintBind() {
      var host = panes.bind, fk = activeKey(host); host.textContent = ''; var objs = ed.selObjs();
      if (objs.length !== 1) { host.appendChild(h('div', { 'class': 'hmi-tip' }, [h('b', { text: objs.length ? 'Selecciona un solo objeto' : 'Selecciona un objeto' }), h('p', { text: 'Un enlace conecta una propiedad (color, posición, giro, texto, nivel…) con una expresión sobre TAGs. Sirve para cualquier objeto y cualquier proceso.' })])); return; }
      var o = objs[0], binds = o.bind || [];
      function save(nb, key) { ed.setProps([o.id], { bind: nb.length ? nb : undefined }, key || 'bind'); }
      function cl() { return JSON.parse(JSON.stringify(o.bind || [])); }
      var addBtn = h('button', { type: 'button', 'class': 'hmi-btn txt primary', 'data-cmd': 'add-bind', disabled: binds.length >= M.LIM.BIND }, [icon('plus', 16), h('span', { text: 'Nuevo enlace' })]);
      addBtn.addEventListener('click', function () {
        var items = TPL.map(function (t) { return { label: t.t, run: function () { var b = t.mk(o); if (!supports(o, b.prop)) { U.toast('Esta plantilla no aplica a «' + U.TYPE_LBL(o.type) + '». Prueba otra propiedad.', 'warn'); return; } var nb = cl(); b.src = o.tag && o.tag.charAt(0) !== '$' || o.tag ? o.tag : ''; nb.push(b); save(nb, 'bind+'); ed.flush(); paintBind(); var ex = panes.bind.querySelector('[data-key="b' + (nb.length - 1) + ':src"]'); if (ex) ex.focus(); } }; });
        items.push('-'); items.push({ label: 'Enlace en blanco (elegir propiedad)', run: function () { var nb = cl(); nb.push({ prop: 'fill', src: '', mode: 'direct' }); save(nb, 'bind+'); ed.flush(); paintBind(); } });
        U.menu(addBtn, items);
      });
      host.appendChild(h('div', { 'class': 'hmi-row' }, [addBtn, h('span', { 'class': 'hmi-hint', text: binds.length + ' / ' + M.LIM.BIND })]));
      if (!binds.length) host.appendChild(h('div', { 'class': 'hmi-tip' }, [h('p', { text: 'Este objeto no tiene enlaces. Pulsa «Nuevo enlace» y elige una plantilla: por ejemplo «Cambiar color según un TAG» o «Nivel de relleno proporcional».' }), h('p', { 'class': 'hmi-hint', text: 'Si un TAG no tiene dato (sin enlace, calidad mala), el enlace no se aplica y el objeto se marca como inválido en Vista previa: nunca se inventa un cero.' })]));
      binds.forEach(function (b, i) {
        var card = h('div', { 'class': 'hmi-bcard' + (b.on === false ? ' off' : '') });
        var propOpts = Object.keys(M.ANIM).filter(function (p) { return supports(o, p) || p === b.prop; }).map(function (p) { return [p, PROP_L[p] || p]; });
        var head = h('div', { 'class': 'hmi-bh' }, [
          h('input', { type: 'checkbox', checked: b.on !== false, 'aria-label': 'Enlace activo', title: 'Activar / desactivar', onchange: function () { var nb = cl(); if (this.checked) delete nb[i].on; else nb[i].on = false; save(nb, 'b' + i + 'on'); ed.flush(); paintBind(); } }),
          selectInput(b.prop, propOpts, { key: 'b' + i + ':prop', label: 'Propiedad animada' }, function (s) { var nb = cl(); nb[i].prop = s; var ok = M.ANIM[s]; if (nb[i].mode === 'bool' || nb[i].mode === 'steps' || nb[i].mode === 'enum') { nb[i].t = defOut(s); nb[i].f = defOut(s); nb[i].d = defOut(s); nb[i].rows = (nb[i].rows || []).map(function (r) { return { k: r.k, v: defOut(s) }; }); } save(nb, 'b' + i + 'prop'); ed.flush(); paintBind(); }),
          h('button', { type: 'button', 'class': 'hmi-btn', title: 'Eliminar enlace', 'aria-label': 'Eliminar enlace', onclick: function () { var nb = cl(); nb.splice(i, 1); save(nb, 'bdel'); ed.flush(); paintBind(); } }, [icon('trash', 16)])
        ]);
        card.appendChild(head);
        var exIn = textInput(b.src, { key: 'b' + i + ':src', label: 'Expresión del enlace', max: 240, mono: true, ph: 'p. ej.  AI0 > 50   o   $tag1 * 2' }, function (v) { var nb = cl(); nb[i].src = v; save(nb, 'b' + i + 'src'); status(v); });
        var pickB = h('button', { type: 'button', 'class': 'hmi-btn', title: 'Insertar un TAG', 'aria-label': 'Insertar un TAG en la expresión', onclick: function () { tagPicker(pickB, function (nm) { var s = exIn.selectionStart === null ? exIn.value.length : exIn.selectionStart, e2 = exIn.selectionEnd === null ? s : exIn.selectionEnd; exIn.value = exIn.value.slice(0, s) + nm + exIn.value.slice(e2); var nb = cl(); nb[i].src = exIn.value; save(nb, 'b' + i + 'src'); status(exIn.value); exIn.focus(); }); } }, [icon('bind', 16)]);
        card.appendChild(h('div', { 'class': 'hmi-tagf' }, [exIn, pickB]));
        var st = h('div', { 'class': 'hmi-bstat', 'aria-live': 'polite' }); card.appendChild(st);
        function status(src) {
          st.className = 'hmi-bstat'; if (!src) { st.textContent = 'Escribe una expresión o elige un TAG.'; st.classList.add('warn'); return; }
          var c = X.compile(src); if (!c.ok) { st.textContent = '⚠ ' + c.err; st.classList.add('bad'); return; }
          var unk = c.refs.filter(function (r) { return r.charAt(0) !== '$' && !env.tagByName(r) && r !== 'true' && r !== 'false' && r !== 'null'; });
          if (unk.length) { st.textContent = '⚠ TAG inexistente: ' + unk.join(', '); st.classList.add('warn'); return; }
          var r = env.probe(src); st.textContent = r.unknown ? '= (sin dato)' + (r.err ? ' · ' + r.err : '') : '= ' + (typeof r.v === 'number' ? Math.round(r.v * 1000) / 1000 : String(r.v)); st.classList.add(r.unknown ? 'muted' : 'ok');
        }
        status(b.src);
        card.appendChild(row('Modo', selectInput(b.mode, ['direct', 'linear', 'bool', 'steps', 'enum'].filter(function (m) { return !(M.ANIM[b.prop] === 'c' && m === 'linear'); }).map(function (m) { return [m, MODE_L[m]]; }), { key: 'b' + i + ':mode', label: 'Modo' }, function (s) {
          var nb = cl(), x = nb[i]; x.mode = s; var pr = x.prop;
          if (s === 'linear') { x.i0 = x.i0 === undefined ? 0 : x.i0; x.i1 = x.i1 === undefined ? 100 : x.i1; x.o0 = x.o0 === undefined ? 0 : x.o0; x.o1 = x.o1 === undefined ? 1 : x.o1; }
          if (s === 'bool') { if (x.t === undefined) { x.t = M.ANIM[pr] === 'n' ? 1 : defOut(pr); x.f = M.ANIM[pr] === 'n' ? 0 : (M.ANIM[pr] === 'b' ? false : defOut(pr)); } }
          if ((s === 'steps' || s === 'enum') && !x.rows) { x.rows = [{ k: 0, v: defOut(pr) }]; x.d = defOut(pr); }
          save(nb, 'b' + i + 'mode'); ed.flush(); paintBind();
        })));
        var body = h('div', { 'class': 'hmi-bbody' });
        function nin(k, lbl) { return h('label', { 'class': 'hmi-g2' }, [h('span', { text: lbl }), numInput(b[k], { key: 'b' + i + ':' + k, label: lbl }, function (n) { var nb = cl(); nb[i][k] = n; save(nb, 'b' + i + k); })]); }
        if (b.mode === 'linear') { body.appendChild(h('div', { 'class': 'hmi-grid2' }, [nin('i0', 'Entrada mín.'), nin('i1', 'Entrada máx.'), nin('o0', 'Salida mín.'), nin('o1', 'Salida máx.')])); body.appendChild(h('p', { 'class': 'hmi-hint', text: 'Fuera del rango de entrada la salida se satura en los extremos.' })); }
        else if (b.mode === 'bool') { body.appendChild(row('Si es verdadero', outEditor(b.prop, b.t, 'b' + i + ':t', function (v) { var nb = cl(); nb[i].t = v; save(nb, 'b' + i + 't'); }))); body.appendChild(row('Si es falso', outEditor(b.prop, b.f, 'b' + i + ':f', function (v) { var nb = cl(); nb[i].f = v; save(nb, 'b' + i + 'f'); }))); }
        else if (b.mode === 'steps' || b.mode === 'enum') {
          body.appendChild(h('p', { 'class': 'hmi-hint', text: b.mode === 'steps' ? 'Se aplica el último umbral que el valor alcanza (valor ≥ umbral).' : 'Se aplica la fila cuyo valor coincide exactamente.' }));
          (b.rows || []).forEach(function (r, j) {
            body.appendChild(h('div', { 'class': 'hmi-rrow' }, [h('span', { text: b.mode === 'steps' ? '≥' : '=' }), numInput(r.k, { key: 'b' + i + ':k' + j, label: 'Umbral' }, function (n) { var nb = cl(); nb[i].rows[j].k = n; save(nb, 'b' + i + 'k' + j); }), h('span', { text: '→' }), outEditor(b.prop, r.v, 'b' + i + ':v' + j, function (v) { var nb = cl(); nb[i].rows[j].v = v; save(nb, 'b' + i + 'v' + j); }), h('button', { type: 'button', 'class': 'hmi-btn', title: 'Quitar fila', 'aria-label': 'Quitar fila', onclick: function () { var nb = cl(); nb[i].rows.splice(j, 1); save(nb, 'brow'); ed.flush(); paintBind(); } }, [icon('x', 14)])]));
          });
          if ((b.rows || []).length < 16) body.appendChild(h('button', { type: 'button', 'class': 'hmi-btn txt', onclick: function () { var nb = cl(); var last = (nb[i].rows || []).slice(-1)[0]; nb[i].rows = (nb[i].rows || []).concat([{ k: last ? last.k + 10 : 0, v: defOut(b.prop) }]); save(nb, 'brow'); ed.flush(); paintBind(); } }, [icon('plus', 14), h('span', { text: 'Fila' })]));
          body.appendChild(row('En otro caso', outEditor(b.prop, b.d, 'b' + i + ':d', function (v) { var nb = cl(); nb[i].d = v; save(nb, 'b' + i + 'd'); })));
        }
        card.appendChild(body); host.appendChild(card);
      });
      host.appendChild(h('details', { 'class': 'hmi-help' }, [h('summary', { text: 'Ayuda de expresiones' }), h('p', { text: 'Operadores: + − * / % **  < <= > >= == !=  && || !  ?:  ??   ·  Valor de un TAG: su nombre (AI0, V3…).' }), h('p', { text: 'Calidad del dato: TAG.ok, TAG.q, TAG.raw, TAG.stale.   Funciones: abs min max clamp round floor ceil sqrt pow sin cos sign map between ok bit fmt if t blink.' }), h('p', { text: 'Un dato desconocido no se convierte en 0: el resultado es «sin dato» y el enlace no se aplica.' })]));
      restoreKey(host, fk);
    }

    /* ═════ Acciones ═════ */
    function paintAct() {
      var host = panes.act, fk = activeKey(host); host.textContent = ''; var objs = ed.selObjs();
      if (objs.length !== 1) { host.appendChild(h('div', { 'class': 'hmi-tip' }, [h('b', { text: 'Selecciona un solo objeto' }), h('p', { text: 'Las acciones se ejecutan al tocar el objeto en modo Operación.' })])); return; }
      var o = objs[0], acts = o.act || [];
      function cl() { return JSON.parse(JSON.stringify(o.act || [])); }
      function save(na, key) { ed.setProps([o.id], { act: na.length ? na : undefined }, key || 'act'); }
      host.appendChild(h('div', { 'class': 'hmi-warnbox' }, [h('b', { text: 'Solo en modo Operación. ' }), h('span', { text: 'Requiere la concesión armada (PIN) y la operación remota habilitada. Cada comando se confirma leyendo el bit de vuelta; eso no prueba que el actuador físico se haya movido. No es una función de seguridad.' })]));
      host.appendChild(h('div', { 'class': 'hmi-row' }, [h('button', { type: 'button', 'class': 'hmi-btn txt primary', disabled: acts.length >= M.LIM.ACT, 'data-cmd': 'add-act', onclick: function () { var na = cl(); na.push({ ev: 'click', do: 'vcmd', tag: '', op: 'toggle' }); save(na, 'act+'); ed.flush(); paintAct(); } }, [icon('plus', 16), h('span', { text: 'Nueva acción' })])]));
      if (!acts.length) host.appendChild(h('p', { 'class': 'hmi-hint', text: 'Sin acciones. Los interruptores, deslizadores y entradas numéricas escriben directamente en su TAG; para un botón o una forma cualquiera, agrega una acción.' }));
      acts.forEach(function (a, i) {
        var card = h('div', { 'class': 'hmi-bcard' });
        var head = h('div', { 'class': 'hmi-bh' }, [selectInput(a.ev, [['click', 'Al tocar'], ['press', 'Al presionar'], ['release', 'Al soltar']], { key: 'a' + i + ':ev', label: 'Evento' }, function (s) { var na = cl(); na[i].ev = s; save(na, 'a' + i + 'ev'); }),
          selectInput(a.do, [['vcmd', 'Comando de bit'], ['vset', 'Escribir consigna'], ['goto', 'Ir a pantalla'], ['info', 'Ventana informativa']], { key: 'a' + i + ':do', label: 'Tipo de acción' }, function (s) { var na = cl(); var x = { ev: na[i].ev, do: s }; if (s === 'vcmd') { x.tag = ''; x.op = 'toggle'; } else if (s === 'vset') { x.tag = ''; x.val = 'ask'; } else if (s === 'info') { x.ev = 'click'; x.title = ''; x.tags = []; } else x.screen = ed.S.project.screens[0].id; na[i] = x; save(na, 'a' + i + 'do'); ed.flush(); paintAct(); }),
          h('button', { type: 'button', 'class': 'hmi-btn', title: 'Eliminar acción', 'aria-label': 'Eliminar acción', onclick: function () { var na = cl(); na.splice(i, 1); save(na, 'adel'); ed.flush(); paintAct(); } }, [icon('trash', 16)])]);
        card.appendChild(head);
        if (a.do === 'vcmd' || a.do === 'vset') card.appendChild(row('TAG', tagField(a.tag, { key: 'a' + i + ':tag', label: 'TAG a escribir', writable: true }, function (v) { var na = cl(); na[i].tag = v; save(na, 'a' + i + 'tag'); })));
        if (a.do === 'vcmd') card.appendChild(row('Operación', selectInput(a.op, [['on', 'Poner en ON'], ['off', 'Poner en OFF'], ['toggle', 'Invertir'], ['hold', 'Mantener mientras se pulsa']], { key: 'a' + i + ':op', label: 'Operación' }, function (s) { var na = cl(); na[i].op = s; save(na, 'a' + i + 'op'); })));
        if (a.do === 'vset') { card.appendChild(row('Valor', selectInput(a.val === 'ask' ? 'ask' : 'fix', [['ask', 'Pedir al operador'], ['fix', 'Valor fijo']], { key: 'a' + i + ':vm', label: 'Origen del valor' }, function (s) { var na = cl(); na[i].val = s === 'ask' ? 'ask' : 0; save(na, 'a' + i + 'vm'); ed.flush(); paintAct(); }))); if (a.val !== 'ask') card.appendChild(row('Valor fijo', numInput(a.val, { key: 'a' + i + ':val', label: 'Valor fijo' }, function (n) { var na = cl(); na[i].val = n; save(na, 'a' + i + 'val'); }))); }
        if (a.do === 'info') { card.appendChild(row('Título', h('input', { type: 'text', 'class': 'hmi-in', value: a.title || '', maxlength: 40, 'aria-label': 'Título de la ventana', onchange: function () { var na = cl(); na[i].title = this.value; save(na, 'a' + i + 'ti'); ed.flush(); } }))); card.appendChild(row('TAGs', h('input', { type: 'text', 'class': 'hmi-in', value: (a.tags || []).join(', '), placeholder: 'TAG1, TAG2 (máx. 8; admite $tag1…)', 'aria-label': 'TAGs informativos', onchange: function () { var na = cl(); na[i].tags = this.value.split(',').map(function (t) { return t.trim(); }).filter(Boolean).slice(0, 8); save(na, 'a' + i + 'tg'); ed.flush(); } }))); }
        if (a.do === 'goto') card.appendChild(row('Pantalla', selectInput(a.screen, ed.S.project.screens.map(function (s) { return [s.id, s.name]; }), { key: 'a' + i + ':scr', label: 'Pantalla de destino' }, function (s) { var na = cl(); na[i].screen = s; save(na, 'a' + i + 'scr'); })));
        host.appendChild(card);
      });
      restoreKey(host, fk);
    }

    /* ═════ Pantalla ═════ */
    function paintScreen() {
      var host = panes.screen, fk = activeKey(host); host.textContent = ''; var s = ed.surf(), isC = ed.isComp(), P0 = ed.S.project;
      function sp(patch) { ed.setScreenProps(patch); }
      host.appendChild(row(isC ? 'Componente' : 'Pantalla', textInput(s.name, { key: 'sname', label: 'Nombre', max: 40 }, function (v) { ed.setProps2(s, { name: v || s.name }, 'sname'); emit(); })));
      var sizeSel = selectInput('', [['', 'Tamaños…'], ['1280x720', '1280 × 720 (16:9)'], ['1024x600', '1024 × 600 (7")'], ['800x480', '800 × 480 (5")'], ['480x800', '480 × 800 (vertical)'], ['1920x1080', '1920 × 1080']], { key: 'ssz', label: 'Tamaños predefinidos' }, function (v) { if (!v) return; var p = v.split('x'); sp({ w: +p[0], h: +p[1] }); paintScreen(); ed.fit(); });
      host.appendChild(h('div', { 'class': 'hmi-sec2' }, [h('div', { 'class': 'hmi-grid2' }, [h('label', { 'class': 'hmi-g2' }, [h('span', { text: 'Ancho' }), numInput(s.w, { key: 'sw', label: 'Ancho', min: isC ? 8 : M.LIM.SCREEN_MIN, max: M.LIM.SCREEN_MAX }, function (n) { sp({ w: n }); })]), h('label', { 'class': 'hmi-g2' }, [h('span', { text: 'Alto' }), numInput(s.h, { key: 'sh', label: 'Alto', min: isC ? 8 : M.LIM.SCREEN_MIN, max: M.LIM.SCREEN_MAX }, function (n) { sp({ h: n }); })])]), isC ? null : row('Predefinidos', sizeSel)]));
      if (!isC) {
        host.appendChild(row('Fondo', U.colorField(P, s.bg || '@bg', function (c) { sp({ bg: c }); }, { label: 'Fondo de la pantalla' })));
        host.appendChild(row('Tema', selectInput(s.theme || 'follow', [['follow', 'Seguir al sistema (claro/oscuro)'], ['dark', 'Siempre oscuro'], ['light', 'Siempre claro']], { key: 'sth', label: 'Tema de la pantalla' }, function (v) { sp({ theme: v }); })));
        host.appendChild(row('Pantalla de inicio', h('input', { type: 'checkbox', checked: P0.start === s.id, 'aria-label': 'Es la pantalla de inicio', onchange: function () { if (this.checked) { ed.begin(); P0.start = s.id; ed.end(); emit(); } } })));
      }
      var g = s.grid || { size: 20, show: true, snap: true };
      host.appendChild(sect('Cuadrícula', [row('Tamaño', numInput(g.size, { key: 'gsz', label: 'Tamaño de cuadrícula', min: 2, max: 200 }, function (n) { sp({ grid: Object.assign({}, g, { size: n }) }); })), row('Mostrar', h('input', { type: 'checkbox', checked: g.show, 'aria-label': 'Mostrar cuadrícula', onchange: function () { sp({ grid: Object.assign({}, g, { show: this.checked }) }); } })), row('Imán', h('input', { type: 'checkbox', checked: g.snap, 'aria-label': 'Ajustar a la cuadrícula', onchange: function () { sp({ grid: Object.assign({}, g, { snap: this.checked }) }); } }))]));
      if (!isC) host.appendChild(sect('Proyecto', [row('Nombre', textInput(P0.name, { key: 'pname', label: 'Nombre del proyecto', max: 40 }, function (v) { ed.setProps2(P0, { name: v || 'Proyecto HMI' }, 'pname'); emit(); }))]));
      function emit() { ed.emit('screen'); }
      restoreKey(host, fk);
    }

    /* ═════ Datos y simulación ═════ */
    var GENS = [['fixed', 'Fijo'], ['sine', 'Senoide'], ['ramp', 'Rampa'], ['pulse', 'Pulso (ON/OFF)']];
    function paintData() {
      var host = panes.data, fk = activeKey(host); host.textContent = ''; var D = ed.S.demo;
      host.appendChild(h('div', { 'class': 'hmi-row' }, [h('label', { 'class': 'hmi-sw2' }, [h('input', { type: 'checkbox', checked: D.on, 'data-key': 'demo-on', onchange: function () { env.setDemo(this.checked); paintData(); } }), h('span', { text: 'Simulación local en Diseño' })])]));
      host.appendChild(h('p', { 'class': 'hmi-hint', text: 'Valores de prueba para ver cómo se anima la pantalla sin PLC. No se envían nunca al PLC. En Vista previa y Operación se usan los datos reales.' }));
      var names = M.tagsUsed(ed.surf().objects).concat(ed.isComp() ? [] : []).filter(function (n, i, a) { return a.indexOf(n) === i; });
      if (ed.isComp()) host.appendChild(h('p', { 'class': 'hmi-hint', text: 'Dentro de un componente los TAGs son parámetros ($tag1…): se simulan al usar una copia en una pantalla.' }));
      var sel = ed.selObjs(); if (sel.length === 1) { /* nada */ }
      if (!names.length) host.appendChild(h('p', { 'class': 'hmi-empty-t', text: 'Esta pantalla aún no usa TAGs. Enlaza un objeto a un TAG y aparecerá aquí.' }));
      names.forEach(function (n, i) {
        var t = env.tagByName(n), isB = t ? t.type === 'BOOL' : false, d = D.vals[n] || (D.vals[n] = { v: isB ? false : 0, gen: 'fixed', lo: t && t.eng ? t.eng.min : 0, hi: t && t.eng ? t.eng.max : 100, per: 4 });
        var card = h('div', { 'class': 'hmi-dcard' }), ctl;
        if (isB) ctl = h('input', { type: 'checkbox', checked: !!d.v, 'aria-label': 'Valor simulado de ' + n, onchange: function () { d.v = this.checked; if (d.gen === 'fixed') ed.refresh(); } });
        else { ctl = h('input', { type: 'range', min: d.lo, max: d.hi, step: (d.hi - d.lo) / 200, value: +d.v || 0, 'aria-label': 'Valor simulado de ' + n, oninput: function () { d.v = Number(this.value); num.value = String(Math.round(d.v * 100) / 100); if (d.gen === 'fixed') ed.refresh(); } }); var num = h('input', { type: 'number', 'class': 'hmi-in sm', value: String(Math.round((+d.v || 0) * 100) / 100), 'aria-label': 'Valor numérico de ' + n, onchange: function () { d.v = Number(this.value) || 0; ctl.value = d.v; if (d.gen === 'fixed') ed.refresh(); } }); }
        card.appendChild(h('div', { 'class': 'hmi-dh' }, [h('b', { text: n }), h('small', { text: t ? t.ref + ' · ' + t.type : 'TAG no registrado' })]));
        card.appendChild(h('div', { 'class': 'hmi-row' }, [ctl, isB ? null : num]));
        card.appendChild(h('div', { 'class': 'hmi-row' }, [selectInput(d.gen, GENS.filter(function (g2) { return !isB || g2[0] === 'fixed' || g2[0] === 'pulse'; }), { key: 'dg' + i, label: 'Generador de ' + n }, function (v) { d.gen = v; ed.refresh(); })]));
        host.appendChild(card);
      });
      host.appendChild(h('div', { 'class': 'hmi-gh', text: 'TAGs del proyecto (' + env.tags().length + ')' }));
      host.appendChild(h('div', { 'class': 'hmi-row' }, [h('button', { type: 'button', 'class': 'hmi-btn txt', 'data-cmd': 'new-tag', onclick: function () { env.createTag(function () { paintData(); }); } }, [icon('plus', 16), h('span', { text: 'Nuevo TAG…' })])]));
      var tl = h('div', { 'class': 'hmi-tlist' }); host.appendChild(tl);
      env.tags().forEach(function (t) {
        var mine = env.userTag && env.userTag(t.name), kids = [h('b', { text: t.name }), h('small', { text: t.ref + ' · ' + t.type + (t.perm === 'RW' ? ' · RW' : '') })];
        if (mine) { kids.push(h('button', { type: 'button', 'class': 'hmi-btn txt sm', 'data-cmd': 'tag-rename', 'data-tag': t.name, 'aria-label': 'Renombrar ' + t.name, onclick: function () { env.renameTag(t.name, function () { paintData(); }); } }, [h('span', { text: 'Renombrar' })]));
          kids.push(h('button', { type: 'button', 'class': 'hmi-btn txt sm', 'data-cmd': 'tag-remove', 'data-tag': t.name, 'aria-label': 'Eliminar ' + t.name, onclick: function () { env.removeTag(t.name, function () { paintData(); }); } }, [h('span', { text: 'Eliminar' })])); }
        tl.appendChild(h('div', { 'class': 'hmi-trow' }, kids)); });
      restoreKey(host, fk);
    }

    var timers = {};
    function later(k, f) { clearTimeout(timers[k]); timers[k] = setTimeout(f, 0); }
    ed.on('select', function () { later('p', paintProps); later('b', paintBind); later('a', paintAct); });
    ed.on('change', function () { later('p', paintProps); later('b', paintBind); later('a', paintAct); later('d', paintData); });
    ed.on('project', function () { later('p', paintProps); later('b', paintBind); later('a', paintAct); later('s', paintScreen); later('d', paintData); });
    ed.on('screen', function () { later('s', paintScreen); later('d', paintData); });
    // al arrastrar/escribir se actualizan solo los números de geometría (sin reconstruir el panel)
    ed.on('props', function () { var host = panes.props, os = ed.selObjs(); if (!os.length) return; var o0 = os[0]; ['x', 'y', 'w', 'h', 'rot'].forEach(function (k) { var el = host.querySelector('[data-key="' + k + '"]'); if (el && document.activeElement !== el && os.every(function (o) { return val(o, k) === val(o0, k); })) el.value = String(Math.round(val(o0, k) * 1000) / 1000); }); });
    ed.on('tags', function () { later('d', paintData); later('b', paintBind); later('p', paintProps); });
    paintProps(); paintBind(); paintAct(); paintScreen(); paintData();
    return { paintProps: paintProps, paintBind: paintBind, paintAct: paintAct, paintScreen: paintScreen, paintData: paintData, tagPicker: tagPicker, TPL: TPL };
  }
  return { create: create, LBL: LBL, PROP_L: PROP_L };
}));
