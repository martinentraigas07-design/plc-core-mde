/* PLC-CORE-MDE — HMI: componentes de interfaz del editor (E9.2)
 * Utilidades DOM (nunca innerHTML), iconos SVG, ventanas, menús, avisos, barra de herramientas, paleta, componentes y capas.
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory(require('./hmi_model.js'));
  else root.HmiUI = factory(root.HmiModel);
}(typeof self !== 'undefined' ? self : this, function (M) {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg';

  function h(tag, attrs, kids) {
    var e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k]; if (v === false || v === null || v === undefined) return;
      if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v;
      else if (k.slice(0, 2) === 'on' && typeof v === 'function') e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : String(v));
    });
    (kids || []).forEach(function (c) { if (c !== null && c !== undefined && c !== false) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return e;
  }
  var ICONS = {
    select: 'M6 3l12 9-5.5 1.2L15 19l-2.6 1.2-2.6-5.6L6 17z', hand: 'M9 12V5.5a1.5 1.5 0 013 0V11m0-4.5a1.5 1.5 0 013 0V12m0-4a1.5 1.5 0 013 0v6.5A6.5 6.5 0 0112.5 21H12a6 6 0 01-5-2.7L3.8 13a1.5 1.5 0 012.4-1.8L9 14',
    rect: 'M4 6h16v12H4z', ellipse: 'M12 5.5c4.7 0 8 2.9 8 6.5s-3.3 6.5-8 6.5S4 15.600 4 12s3.300-6.500 8-6.500z', line: 'M5 19L19 5', polyline: 'M4 18l5-8 5 5 6-9', polygon: 'M12 4l8 6.500-3 9.500H7L4 10.500z',
    text: 'M5 6h14M12 6v13M9 19h6', image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.500 9.500h.01', display: 'M3 7h18v10H3zM7 12h4M14 12h3', bar: 'M8 3h8v18H8zM8 14h8', gauge: 'M4 17a8 8 0 1116 0M12 17l4-6',
    lamp: 'M12 4a5.500 5.500 0 100 11 5.500 5.500 0 000-11zM9 19h6M10 21h4', button: 'M4 8h16v8H4zM9 12h6', switch: 'M3 8h18v8H3zM15.500 12a2.500 2.500 0 11-5 0 2.500 2.500 0 015 0z', slider: 'M3 12h18M13 7.500h-2v9h2z', alarmbar: 'M4 6h16v12H4zM8 6v12M12 6v12M16 6v12', alarmlist: 'M4 5h16M4 10h16M4 15h16M4 20h10M18 17l2 3 2-3', trend: 'M3 4v16h18M6 15l4-5 3 3 5-7', input: 'M3 7h18v10H3zM7 10v4',
    undo: 'M9 8L4.500 12.500 9 17M5 12.500h9.500a5 5 0 010 10', redo: 'M15 8l4.500 4.500L15 17M19 12.500H9.500a5 5 0 000 10',
    group: 'M3.500 3.500h9v9h-9zM11.500 11.500h9v9h-9z', ungroup: 'M3.500 3.500h7v7h-7zM13.500 13.500h7v7h-7z', comp: 'M12 3l8 4.500v9L12 21l-8-4.500v-9zM4 7.500l8 4.500 8-4.500M12 12v9',
    alL: 'M4 3v18M8 6h12v4H8zM8 14h7v4H8z', alC: 'M12 3v18M6 6h12v4H6zM8 14h8v4H8z', alR: 'M20 3v18M4 6h12v4H4zM9 14h7v4H9z', alT: 'M3 4h18M6 8v12h4V8zM14 8v7h4V8z', alM: 'M3 12h18M6 6v12h4V6zM14 8v8h4V8z', alB: 'M3 20h18M6 4v12h4V4zM14 9v7h4V9z',
    dH: 'M4 4v16M20 4v16M10 8h4v8h-4z', dV: 'M4 4h16M4 20h16M8 10h8v4H8z', front: 'M8 8h12v12H8zM4 4h9v3M4 4v9h3', back: 'M4 4h12v12H4zM11 20h9V11h-3',
    zoomIn: 'M10.500 4a6.500 6.500 0 100 13 6.500 6.500 0 000-13zM15.500 15.500L20 20M8 10.500h5M10.500 8v5', zoomOut: 'M10.500 4a6.500 6.500 0 100 13 6.500 6.500 0 000-13zM15.500 15.500L20 20M8 10.500h5', fit: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
    full: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', grid: 'M4 4h16v16H4zM4 9.300h16M4 14.700h16M9.300 4v16M14.700 4v16', snap: 'M12 3v5M12 16v5M3 12h5M16 12h5M12 12m-2 0a2 2 0 104 0 2 2 0 10-4 0', save: 'M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6',
    open: 'M3 7h7l2 2h9v10H3z', download: 'M12 4v11M7.500 11l4.500 4.500 4.500-4.500M5 20h14', help: 'M12 3a9 9 0 100 18 9 9 0 000-18zM9.500 9.500a2.500 2.500 0 114 2c-1 .8-1.500 1.200-1.500 2.500M12 17.500h.01',
    plus: 'M12 5v14M5 12h14', trash: 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13', copy: 'M8 8h12v12H8zM4 16V4h12', eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9.500a2.500 2.500 0 100 5 2.500 2.500 0 000-5z',
    eyeOff: 'M3 3l18 18M10 6a9 9 0 0112 6 13 13 0 01-3 3.500M6 7.500A13 13 0 002 12s4 7 10 7a9 9 0 004-1', lock: 'M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 017 0v3', unlock: 'M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 016.500-1.800',
    up: 'M6 14l6-6 6 6', down: 'M6 10l6 6 6-6', play: 'M7 4l13 8-13 8z', edit: 'M4 20h4L19 9l-4-4L4 16zM13.500 6.500l4 4', eyeP: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9.500a2.500 2.500 0 100 5 2.500 2.500 0 000-5z', bolt: 'M13 3L5 13.500h6L10 21l8-10.500h-6z',
    bind: 'M9.500 14.500l5-5M7 12l-2 2a3.500 3.500 0 005 5l2-2M17 12l2-2a3.500 3.500 0 00-5-5l-2 2', x: 'M6 6l12 12M18 6L6 18', check: 'M5 12.500l4.500 4.500L19 7', more: 'M5 12h.01M12 12h.01M19 12h.01', flipH: 'M12 3v18M8 7L3 12l5 5zM16 7l5 5-5 5z', layers: 'M12 3l9 5-9 5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5'
  };
  function icon(name, size) {
    var s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', size || 18); s.setAttribute('height', size || 18); s.setAttribute('class', 'hmi-ico'); s.setAttribute('aria-hidden', 'true');
    var p = document.createElementNS(NS, 'path'); p.setAttribute('d', ICONS[name] || ICONS.rect); p.setAttribute('fill', 'none'); p.setAttribute('stroke', 'currentColor'); p.setAttribute('stroke-width', '1.7'); p.setAttribute('stroke-linecap', 'round'); p.setAttribute('stroke-linejoin', 'round'); s.appendChild(p); return s;
  }
  function btn(ic, label, onclick, o) {
    o = o || {}; var b = h('button', { type: 'button', 'class': 'hmi-btn' + (o.cls ? ' ' + o.cls : ''), title: o.title || label, 'aria-label': o.title || label, 'data-cmd': o.cmd, onclick: onclick });
    if (ic) b.appendChild(icon(ic)); if (o.text) b.appendChild(h('span', { text: o.text })); return b;
  }

  /* ── ventanas flotantes, menús, avisos ─────────────────────── */
  var openPop = null;
  function closePop() { if (openPop) { var p = openPop; openPop = null; if (p.el.parentNode) p.el.parentNode.removeChild(p.el); document.removeEventListener('pointerdown', p.out, true); document.removeEventListener('keydown', p.key, true); if (p.onClose) p.onClose(); } }
  function popover(anchor, content, o) {
    closePop(); o = o || {};
    var el = h('div', { 'class': 'hmi-pop' + (o.cls ? ' ' + o.cls : ''), role: o.role || 'dialog' }, [content]); document.body.appendChild(el);
    var r = anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: anchor.x, right: anchor.x, top: anchor.y, bottom: anchor.y, width: 0 };
    var w = el.offsetWidth, hh = el.offsetHeight, x = o.right ? r.right - w : r.left, y = r.bottom + 4;
    if (x + w > innerWidth - 6) x = Math.max(6, innerWidth - w - 6); if (x < 6) x = 6;
    if (y + hh > innerHeight - 6) y = Math.max(6, (r.top || 0) - hh - 4); el.style.left = x + 'px'; el.style.top = y + 'px';
    var p = { el: el, onClose: o.onClose };
    p.out = function (e) { if (!el.contains(e.target) && e.target !== anchor && !(anchor.contains && anchor.contains(e.target))) closePop(); };
    p.key = function (e) { if (e.key === 'Escape') { e.stopPropagation(); closePop(); } };
    document.addEventListener('pointerdown', p.out, true); document.addEventListener('keydown', p.key, true); openPop = p; return el;
  }
  function menu(anchor, items, o) {
    var box = h('div', { 'class': 'hmi-menu', role: 'menu' });
    items.forEach(function (it) {
      if (it === '-') { box.appendChild(h('div', { 'class': 'hmi-sep' })); return; }
      var b = h('button', { type: 'button', role: 'menuitem', 'class': 'hmi-mi', disabled: it.disabled, onclick: function () { closePop(); it.run(); } }, [it.icon ? icon(it.icon, 16) : h('span', { 'class': 'hmi-ico0' }), h('span', { text: it.label, 'class': 'hmi-mil' }), it.key ? h('kbd', { text: it.key }) : null]);
      box.appendChild(b);
    });
    var el = popover(anchor, box, Object.assign({ role: 'menu', cls: 'hmi-pop-menu' }, o || {}));
    var f = el.querySelector('button:not(:disabled)'); if (f) f.focus();
    box.addEventListener('keydown', function (e) { var bs = [].slice.call(box.querySelectorAll('button:not(:disabled)')), i = bs.indexOf(document.activeElement); if (e.key === 'ArrowDown') { e.preventDefault(); (bs[i + 1] || bs[0]).focus(); } else if (e.key === 'ArrowUp') { e.preventDefault(); (bs[i - 1] || bs[bs.length - 1]).focus(); } });
    return el;
  }
  var toastBox = null;
  function toast(msg, kind, ms) {
    if (!toastBox) { toastBox = h('div', { 'class': 'hmi-toasts', 'aria-live': 'polite', role: 'status' }); document.body.appendChild(toastBox); }
    /* RC3.1: no se apilan avisos repetidos (se reemplaza el de igual texto) y el máximo visible es 3; los errores/rechazos permanecen más tiempo y se cierran al tocarlos */
    var i; for (i = toastBox.children.length - 1; i >= 0; i--) if (toastBox.children[i].textContent === msg) toastBox.removeChild(toastBox.children[i]);
    var bad = kind === 'bad' || kind === 'warn';
    var t = h('div', { 'class': 'hmi-toast ' + (kind || 'info'), text: msg, role: bad ? 'alert' : 'status' }); toastBox.appendChild(t);
    while (toastBox.children.length > 3) toastBox.removeChild(toastBox.firstChild);
    t.addEventListener('pointerdown', function () { if (t.parentNode) t.parentNode.removeChild(t); }); if (bad) t.style.pointerEvents = 'auto';
    setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, ms || (bad ? 6500 : 3600)); return t;
  }
  /* RC3.1: confirmación BREVE y compacta junto al control (no tapa el proceso, no se apila: un solo marcador a la vez) */
  var markEl = null, markTimer = 0;
  function mark(anchor, msg, kind, ms) {
    if (markEl && markEl.parentNode) markEl.parentNode.removeChild(markEl); clearTimeout(markTimer);
    var m = h('div', { 'class': 'hmi-mark ' + (kind || 'ok'), text: msg, role: 'status', 'aria-live': 'polite' }); document.body.appendChild(m); markEl = m;
    var r = anchor && anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: 8, top: 60, width: 0, height: 0, bottom: 60 }, vw = document.documentElement.clientWidth, vh = document.documentElement.clientHeight;
    var w = m.offsetWidth, hh = m.offsetHeight, x = r.left + r.width / 2 - w / 2, y = r.top - hh - 4; if (y < 50) y = r.bottom + 4;
    x = Math.max(4, Math.min(vw - w - 4, x)); y = Math.max(48, Math.min(vh - hh - 4, y)); m.style.left = x + 'px'; m.style.top = y + 'px';
    markTimer = setTimeout(function () { if (m.parentNode) m.parentNode.removeChild(m); }, ms || 1400); return m;
  }
  function dialog(title, body, buttons, o) {
    closePop(); o = o || {}; var prev = document.activeElement;
    var back = h('div', { 'class': 'hmi-modal-back' }), box = h('div', { 'class': 'hmi-modal' + (o.wide ? ' wide' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': title });
    var head = h('div', { 'class': 'hmi-modal-h' }, [h('h2', { text: title }), h('button', { type: 'button', 'class': 'hmi-btn', 'aria-label': 'Cerrar', title: 'Cerrar', onclick: function () { close(null); } }, [icon('x')])]);
    var foot = h('div', { 'class': 'hmi-modal-f' }); box.appendChild(head); box.appendChild(h('div', { 'class': 'hmi-modal-b' }, [body])); box.appendChild(foot); back.appendChild(box); document.body.appendChild(back);
    function close(v) { document.removeEventListener('keydown', key, true); if (back.parentNode) back.parentNode.removeChild(back); if (prev && prev.focus) try { prev.focus(); } catch (e) { /* ok */ } if (o.onClose) o.onClose(v); }
    function key(e) { if (e.key === 'Escape') { e.stopPropagation(); close(null); } else if (e.key === 'Tab') { var f = [].slice.call(box.querySelectorAll('button,input,select,textarea,[tabindex="0"]')).filter(function (x) { return !x.disabled && x.offsetParent !== null; }); if (!f.length) return; var i = f.indexOf(document.activeElement); if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); } } }
    document.addEventListener('keydown', key, true);
    back.addEventListener('pointerdown', function (e) { if (e.target === back) close(null); });
    (buttons || [{ label: 'Cerrar', primary: true }]).forEach(function (b) { foot.appendChild(h('button', { type: 'button', 'class': 'hmi-btn txt' + (b.primary ? ' primary' : ''), text: b.label, onclick: function () { if (b.run) { var r = b.run(); if (r === false) return; } close(b.label); } })); });
    var first = box.querySelector('.hmi-modal-b input,.hmi-modal-b select') || foot.querySelector('button'); if (first) first.focus();
    return { close: close, box: box };
  }
  function field(label, input, hint) { return h('label', { 'class': 'hmi-f' }, [h('span', { 'class': 'hmi-fl', text: label }), input, hint ? h('span', { 'class': 'hmi-fh', text: hint }) : null]); }

  /* ── color: ficha + selector con los tokens del tema ─────── */
  var TOK_LBL = { bg: 'Fondo', panel: 'Panel', panel2: 'Panel 2', border: 'Borde', text: 'Texto', muted: 'Atenuado', accent: 'Acento', ok: 'OK', warn: 'Aviso', bad: 'Alarma', info: 'Info' };
  function colorField(getPal, value, onChange, o) {
    o = o || {};
    var sw = h('button', { type: 'button', 'class': 'hmi-sw', 'aria-label': (o.label || 'Color') + ': ' + value, title: value }), lab = h('span', { 'class': 'hmi-swl', text: value });
    function paint(v) { value = v; var P = getPal(); sw.style.background = v.charAt(0) === '@' ? (P[v.slice(1)] || '#888') : (v === 'none' ? 'transparent' : v); sw.title = v; sw.setAttribute('aria-label', (o.label || 'Color') + ': ' + v); lab.textContent = v.charAt(0) === '@' ? TOK_LBL[v.slice(1)] || v : v; sw.classList.toggle('none', v === 'none' || v === 'transparent'); }
    paint(value);
    var wrap = h('div', { 'class': 'hmi-color' }, [sw, lab]);
    wrap.setValue = paint; wrap.firstChild.addEventListener('click', openIt); lab.addEventListener('click', openIt);
    function openIt() {
      var P = getPal(), grid = h('div', { 'class': 'hmi-tokgrid' });
      M.TOKENS.forEach(function (t) { var b = h('button', { type: 'button', 'class': 'hmi-tok' + (value === '@' + t ? ' on' : ''), title: TOK_LBL[t], 'aria-label': TOK_LBL[t], onclick: function () { pick('@' + t); closePop(); } }); b.style.background = P[t]; b.appendChild(h('span', { text: TOK_LBL[t] })); grid.appendChild(b); });
      var hex = /^#[0-9a-fA-F]{6}$/.test(value) ? value : '#3b9bff';
      var nat = h('input', { type: 'color', value: hex, 'aria-label': 'Color personalizado', oninput: function () { pick(nat.value); } });
      var none = h('button', { type: 'button', 'class': 'hmi-btn txt', text: 'Sin color', onclick: function () { pick('none'); closePop(); } });
      var box = h('div', { 'class': 'hmi-colpop' }, [h('div', { 'class': 'hmi-pt', text: 'Colores del tema (cambian con el tema claro/oscuro)' }), grid, h('div', { 'class': 'hmi-pt', text: 'Color fijo' }), h('div', { 'class': 'hmi-row' }, [nat, none])]);
      popover(sw, box);
    }
    function pick(v) { paint(v); onChange(v); }
    return wrap;
  }

  /* ── paleta ─────────────────────────────────────────────────── */
  var PAL_ITEMS = [
    { g: 'Dibujo', items: [['rect', 'rect', 'Rectángulo', 'draw'], ['ellipse', 'ellipse', 'Elipse', 'draw'], ['line', 'line', 'Línea', 'draw'], ['polyline', 'polyline', 'Polilínea / tubería', 'draw'], ['polygon', 'polygon', 'Polígono', 'draw'], ['text', 'text', 'Texto', 'draw'], ['image', 'image', 'Imagen…', 'image']] },
    { g: 'Indicadores', items: [['display', 'display', 'Valor numérico'], ['bar', 'bar', 'Barra / nivel'], ['gauge', 'gauge', 'Indicador de aguja'], ['lamp', 'lamp', 'Lámpara']] },
    { g: 'Supervisión', items: [['alarmbar', 'alarmbar', 'Indicador de alarmas'], ['alarmlist', 'alarmlist', 'Lista de alarmas'], ['trend', 'trend', 'Tendencia'], ['diaglist', 'diaglist', 'Diagnósticos']] },
    { g: 'Controles', items: [['button', 'button', 'Botón'], ['switch', 'switch', 'Interruptor'], ['slider', 'slider', 'Deslizador (consigna)'], ['input', 'input', 'Entrada numérica']] }
  ];
  /* Componentes genéricos de partida (nada específico de una máquina: son bloques que el usuario reutiliza y adapta) */
  function starters(ed) {
    var P = M.newProject();
    function o(type, props, post) { var x = M.newObject(P, type, props); ed.applyDefaults(x); if (props) Object.keys(props).forEach(function (k) { x[k] = props[k]; }); if (post) post(x); return x; }
    function B(prop, src, mode, extra) { return Object.assign({ prop: prop, src: src, mode: mode }, extra || {}); }
    var L = [{ id: 'L1', name: 'Capa 1', visible: true, locked: false }];
    return [
      { key: 'tank', name: 'Depósito con nivel', desc: 'Relleno proporcional a un TAG', w: 110, h: 170, layers: L, params: [{ n: 'tag1', label: 'TAG de nivel', t: 'tag', def: '' }, { n: 'max', label: 'Valor máximo', t: 'number', def: 100 }, { n: 'color', label: 'Color del líquido', t: 'color', def: '@info' }],
        objects: [o('rect', { x: 0, y: 0, w: 110, h: 150, rx: 12, sw: 3, fill: '@panel', lvlColor: '@info', pl: { lvlColor: 'color' }, bind: [B('lvl', 'clamp($tag1 / $max, 0, 1)', 'direct')] }), o('text', { x: 0, y: 150, w: 110, h: 20, text: '0', fs: 15, fill: '@muted', font: 'mono', bind: [B('text', 'fmt($tag1, 1)', 'direct')] })] },
      { key: 'valve', name: 'Válvula', desc: 'Cambia de color según un TAG ON/OFF', w: 70, h: 44, layers: L, params: [{ n: 'tag1', label: 'TAG de estado', t: 'tag', def: '' }],
        objects: [o('polygon', { x: 0, y: 0, w: 35, h: 44, pts: [[0, 0], [1, 0.5], [0, 1]], sw: 2, bind: [B('fill', '$tag1', 'bool', { t: '@ok', f: '@muted' })] }), o('polygon', { x: 35, y: 0, w: 35, h: 44, pts: [[1, 0], [0, 0.5], [1, 1]], sw: 2, bind: [B('fill', '$tag1', 'bool', { t: '@ok', f: '@muted' })] })] },
      { key: 'rotor', name: 'Motor / ventilador', desc: 'Gira mientras el TAG está activo', w: 90, h: 90, layers: L, params: [{ n: 'tag1', label: 'TAG de marcha', t: 'tag', def: '' }],
        objects: [o('ellipse', { x: 0, y: 0, w: 90, h: 90, sw: 3, fill: '@panel2', bind: [B('stroke', '$tag1', 'bool', { t: '@ok', f: '@border' })] }), o('rect', { x: 10, y: 38, w: 70, h: 14, rx: 7, sw: 0, fill: '@accent', bind: [B('spin', '$tag1', 'bool', { t: 240, f: 0 })] }), o('rect', { x: 38, y: 10, w: 14, h: 70, rx: 7, sw: 0, fill: '@accent', bind: [B('spin', '$tag1', 'bool', { t: 240, f: 0 })] })] },
      { key: 'alarm', name: 'Luz de alarma', desc: 'Parpadea cuando el TAG está activo', w: 64, h: 64, layers: L, params: [{ n: 'tag1', label: 'TAG de alarma', t: 'tag', def: '' }, { n: 'color', label: 'Color', t: 'color', def: '@bad' }],
        objects: [o('lamp', { x: 4, y: 4, w: 56, h: 56, tag: '$tag1', onColor: '@bad', pl: { onColor: 'color' }, bind: [B('blink', '$tag1', 'bool', { t: 2, f: 0 })] })] },
      { key: 'push', name: 'Pulsador mantenido', desc: 'Activa un bit de comando mientras se pulsa', w: 140, h: 52, layers: L, params: [{ n: 'tag1', label: 'TAG de comando (VC)', t: 'tag', def: '' }, { n: 'label', label: 'Texto', t: 'text', def: 'Pulsar' }],
        objects: [o('button', { x: 0, y: 0, w: 140, h: 52, tag: '$tag1', label: 'Pulsar', pl: { label: 'label' }, act: [{ ev: 'press', do: 'vcmd', tag: '$tag1', op: 'hold' }, { ev: 'release', do: 'vcmd', tag: '$tag1', op: 'hold' }] })] },
      { key: 'pipe', name: 'Tubería con flujo', desc: 'Líneas animadas cuando el TAG está activo', w: 200, h: 24, layers: L, params: [{ n: 'tag1', label: 'TAG de flujo', t: 'tag', def: '' }, { n: 'color', label: 'Color', t: 'color', def: '@info' }],
        objects: [o('line', { x: 0, y: 6, w: 200, h: 12, sw: 10, stroke: '@info', pl: { stroke: 'color' }, bind: [B('flow', '$tag1', 'bool', { t: 2, f: 0 })] })] }
    ].concat(typeof HmiSymbols !== 'undefined' ? HmiSymbols.defs(M, function (x) { ed.applyDefaults(x); }) : []);   // RC3: Motor industrial y Portón corredizo (js/hmi/hmi_symbols.js)
  }
  function reId(ed, def) { var P = ed.S.project; (function re(list) { list.forEach(function (o) { o.id = M.nextId(P); if (o.children) re(o.children); }); })(def.objects); return def; }

  function buildPalette(ed, env, pane) {
    var host = h('div', { 'class': 'hmi-pal' }), ghost = null, dragSpec = null, start = null;
    PAL_ITEMS.forEach(function (grp) {
      host.appendChild(h('div', { 'class': 'hmi-gh', text: grp.g }));
      var grid = h('div', { 'class': 'hmi-pgrid' });
      grp.items.forEach(function (it) { grid.appendChild(palItem(it[1], it[2], it[2], { type: it[0], kind: it[3] || 'widget' })); });
      host.appendChild(grid);
    });
    host.appendChild(h('div', { 'class': 'hmi-gh', text: 'Bloques genéricos' }));
    var sg = h('div', { 'class': 'hmi-pgrid' }); host.appendChild(sg);
    starters(ed).forEach(function (s) { sg.appendChild(palItem('comp', s.name, s.desc, { starter: s, kind: 'starter' })); });
    host.appendChild(h('p', { 'class': 'hmi-hint', text: 'Clic = colocar en el centro · arrastrar = soltar donde quieras · formas: elegir y dibujar con el ratón o el dedo.' }));

    function palItem(ic, label, title, spec) {
      var b = h('button', { type: 'button', 'class': 'hmi-pi', title: title || label, 'data-kind': spec.type || spec.starter.key }, [icon(ic, 22), h('span', { text: label })]);
      b.addEventListener('pointerdown', function (e) { if (e.button !== 0 && e.pointerType === 'mouse') return; start = { x: e.clientX, y: e.clientY, spec: spec, el: b, id: e.pointerId }; try { b.setPointerCapture(e.pointerId); } catch (x) { /* ok */ } });
      b.addEventListener('pointermove', function (e) {
        if (!start || start.id !== e.pointerId) return;
        if (!ghost && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 6) { ghost = h('div', { 'class': 'hmi-ghost' }, [icon(ic, 20), h('span', { text: label })]); document.body.appendChild(ghost); }
        if (ghost) { ghost.style.left = e.clientX + 10 + 'px'; ghost.style.top = e.clientY + 10 + 'px'; }
      });
      function fin(e) {
        if (!start || start.id !== e.pointerId) return; var s = start; start = null; try { b.releasePointerCapture(e.pointerId); } catch (x) { /* ok */ }
        if (ghost) { ghost.parentNode.removeChild(ghost); ghost = null; var ok = place(s.spec, e.clientX, e.clientY); if (!ok && e.type === 'pointerup') toast('Suelta el objeto sobre el lienzo.', 'info'); }
        else if (e.type === 'pointerup') place(s.spec);
      }
      b.addEventListener('pointerup', fin); b.addEventListener('pointercancel', fin);
      b.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); place(spec); } });
      return b;
    }
    function place(spec, cx, cy) {
      if (env.mode() !== 'design') { toast('Pasa al modo Diseño para agregar objetos.', 'warn'); return false; }
      if (M.countObjects(ed.surf().objects) >= M.LIM.OBJECTS) { toast('Se alcanzó el máximo de objetos (' + M.LIM.OBJECTS + ').', 'warn'); return false; }
      if (spec.kind === 'draw') { if (cx !== undefined) { ed.setTool(spec.type); toast('Arrastra sobre el lienzo para dibujar.', 'info'); return true; } ed.setTool(spec.type); return true; }
      if (spec.kind === 'image') { pickImage(function (src) { var at = cx !== undefined ? ed.toWorld(cx, cy) : null; ed.addObject('image', { src: src }, at); }); return true; }
      if (spec.kind === 'starter') {
        var P = ed.S.project, def = P.components.filter(function (c) { return c.name === spec.starter.name; })[0];
        if (!def) { if (P.components.length >= M.LIM.COMPONENTS) { toast('Máximo de componentes alcanzado.', 'warn'); return false; } var copy = reId(ed, M.clone(spec.starter)); delete copy.key; delete copy.desc; def = ed.addStarter(copy); }
        if (!def) return false;
        if (cx !== undefined) return ed.dropAt(cx, cy, { comp: def.id }); ed.addComponentInstance(def.id); return true;
      }
      if (cx !== undefined) return ed.dropAt(cx, cy, { type: spec.type }); ed.addObject(spec.type); return true;
    }
    pane.appendChild(host); return { place: place };
  }
  function pickImage(cb) {
    var inp = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/webp,image/svg+xml', style: 'display:none' }); document.body.appendChild(inp);
    inp.addEventListener('change', function () {
      var f = inp.files && inp.files[0]; if (inp.parentNode) inp.parentNode.removeChild(inp); if (!f) return;
      if (f.size > M.LIM.IMG * 0.74) { toast('La imagen pesa ' + Math.round(f.size / 1024) + ' KB; el máximo es ' + Math.floor(M.LIM.IMG * 0.74 / 1024) + ' KB (se guarda dentro del proyecto).', 'bad', 6000); return; }
      var r = new FileReader(); r.onload = function () { var s = String(r.result); if (/^data:image\/(png|jpeg|gif|webp|svg\+xml);base64,/.test(s) && s.length <= M.LIM.IMG) cb(s); else toast('Formato de imagen no permitido.', 'bad'); }; r.readAsDataURL(f);
    });
    inp.click();
  }

  /* ── componentes ────────────────────────────────────────────── */
  function buildComponents(ed, env, pane) {
    var host = h('div', { 'class': 'hmi-comps' }); pane.appendChild(host);
    function paint() {
      host.textContent = '';
      var P = ed.S.project;
      host.appendChild(h('div', { 'class': 'hmi-row' }, [h('button', { type: 'button', 'class': 'hmi-btn txt primary', 'data-cmd': 'make-comp', onclick: function () { env.makeComponent(); }, disabled: !ed.S.sel.length || ed.isComp() }, [icon('comp', 16), h('span', { text: 'Crear desde la selección' })])]));
      host.appendChild(h('p', { 'class': 'hmi-hint', text: 'Selecciona objetos y conviértelos en un componente reutilizable. Los TAGs usados pasan a ser parámetros: cada copia puede apuntar a un TAG distinto.' }));
      if (ed.isComp()) host.appendChild(h('div', { 'class': 'hmi-banner' }, [h('span', { text: 'Editando un componente: los cambios afectan a todas sus copias.' }), h('button', { type: 'button', 'class': 'hmi-btn txt', text: 'Volver a la pantalla', onclick: function () { ed.exitComponent(); } })]));
      if (!P.components.length) { host.appendChild(h('p', { 'class': 'hmi-empty-t', text: 'Aún no hay componentes en este proyecto. Los bloques genéricos de la pestaña «Objetos» se agregan aquí al usarlos.' })); return; }
      P.components.forEach(function (c) {
        var uses = 0; P.screens.concat(P.components).forEach(function (s) { M.walk(s.objects, function (o) { if (o.type === 'comp' && o.comp === c.id) uses++; }); });
        var row = h('div', { 'class': 'hmi-crow' + (ed.S.comp === c.id ? ' on' : '') }, [
          h('button', { type: 'button', 'class': 'hmi-cn', title: 'Insertar una copia en el centro', onclick: function () { if (env.mode() === 'design' && !ed.isComp()) ed.addComponentInstance(c.id); else toast('Vuelve a una pantalla en modo Diseño para insertar.', 'warn'); } }, [icon('comp', 18), h('span', { 'class': 'hmi-cnt' }, [h('b', { text: c.name }), h('small', { text: c.params.length + ' parám. · ' + uses + ' uso' + (uses === 1 ? '' : 's') })])]),
          h('button', { type: 'button', 'class': 'hmi-btn', title: 'Editar componente', 'aria-label': 'Editar ' + c.name, onclick: function () { ed.editComponent(c.id); } }, [icon('edit', 16)]),
          h('button', { type: 'button', 'class': 'hmi-btn', title: uses ? 'En uso: no se puede eliminar' : 'Eliminar componente', 'aria-label': 'Eliminar ' + c.name, disabled: uses > 0, onclick: function () { if (!ed.deleteComponent(c.id)) toast('El componente está en uso.', 'warn'); } }, [icon('trash', 16)])
        ]);
        host.appendChild(row);
      });
    }
    ed.on('components', paint); ed.on('project', paint); ed.on('select', paint); ed.on('screen', paint); paint(); return { paint: paint };
  }
  /* ── capas y lista de objetos ───────────────────────────────── */
  var TYPE_LBL = function (t) { return (M.TYPES[t] || { label: t }).label; };
  function buildLayers(ed, env, pane) {
    var host = h('div', { 'class': 'hmi-layers' }); pane.appendChild(host);
    function paint() {
      host.textContent = ''; var s = ed.surf();
      host.appendChild(h('div', { 'class': 'hmi-gh', text: 'Capas' }));
      s.layers.slice().reverse().forEach(function (l, i) {
        var cur = ed.currentLayer() === l.id;
        host.appendChild(h('div', { 'class': 'hmi-lrow' + (cur ? ' on' : ''), 'data-layer': l.id }, [
          h('button', { type: 'button', 'class': 'hmi-btn', title: l.visible === false ? 'Mostrar capa' : 'Ocultar capa', 'aria-label': (l.visible === false ? 'Mostrar ' : 'Ocultar ') + l.name, onclick: function () { ed.layerProp(l.id, { visible: l.visible === false }); } }, [icon(l.visible === false ? 'eyeOff' : 'eye', 16)]),
          h('button', { type: 'button', 'class': 'hmi-btn', title: l.locked ? 'Desbloquear capa' : 'Bloquear capa', 'aria-label': (l.locked ? 'Desbloquear ' : 'Bloquear ') + l.name, onclick: function () { ed.layerProp(l.id, { locked: !l.locked }); } }, [icon(l.locked ? 'lock' : 'unlock', 16)]),
          h('input', { type: 'text', value: l.name, maxlength: 40, 'aria-label': 'Nombre de la capa', 'class': 'hmi-lname', onchange: function () { ed.layerProp(l.id, { name: this.value.slice(0, 40) || l.name }); } }),
          h('button', { type: 'button', 'class': 'hmi-btn', title: 'Subir capa', 'aria-label': 'Subir capa', onclick: function () { ed.moveLayer(l.id, 1); } }, [icon('up', 16)]),
          h('button', { type: 'button', 'class': 'hmi-btn', title: 'Bajar capa', 'aria-label': 'Bajar capa', onclick: function () { ed.moveLayer(l.id, -1); } }, [icon('down', 16)]),
          h('button', { type: 'button', 'class': 'hmi-btn', title: 'Eliminar capa (sus objetos pasan a otra)', 'aria-label': 'Eliminar capa', disabled: s.layers.length < 2, onclick: function () { ed.removeLayer(l.id); } }, [icon('trash', 16)])
        ]));
        host.lastChild.addEventListener('click', function (e) { if (e.target.tagName === 'INPUT' || e.target.closest('button')) return; ed.S.layerCur = l.id; ed.moveToLayer && ed.S.sel.length && ed.moveToLayer(l.id); });
      });
      host.appendChild(h('div', { 'class': 'hmi-row' }, [h('button', { type: 'button', 'class': 'hmi-btn txt', 'data-cmd': 'add-layer', onclick: function () { if (!ed.addLayer()) toast('Máximo de capas alcanzado.', 'warn'); }, 'aria-label': 'Agregar capa' }, [icon('plus', 16), h('span', { text: 'Capa' })])]));
      host.appendChild(h('p', { 'class': 'hmi-hint', text: 'Clic en una capa con objetos seleccionados = moverlos a esa capa.' }));
      host.appendChild(h('div', { 'class': 'hmi-gh', text: 'Objetos (de arriba hacia abajo)' }));
      var list = h('div', { 'class': 'hmi-olist' }); host.appendChild(list);
      s.objects.slice().reverse().forEach(function (o) {
        var lay = s.layers.filter(function (l) { return l.id === o.layer; })[0];
        list.appendChild(h('div', { 'class': 'hmi-orow' + (ed.S.sel.indexOf(o.id) >= 0 ? ' on' : ''), 'data-id': o.id, tabindex: '0', role: 'button', onclick: function (e) { if (e.target.closest('button')) return; ed.select([o.id], e.shiftKey || e.ctrlKey); }, onkeydown: function (e) { if (e.key === 'Enter') ed.select([o.id]); } }, [
          h('span', { 'class': 'hmi-ot', text: o.name || TYPE_LBL(o.type) }), h('small', { text: (o.name ? TYPE_LBL(o.type) + ' · ' : '') + (lay ? lay.name : '') }),
          h('button', { type: 'button', 'class': 'hmi-btn', title: o.locked ? 'Desbloquear' : 'Bloquear', 'aria-label': o.locked ? 'Desbloquear objeto' : 'Bloquear objeto', onclick: function () { ed.setProps([o.id], { locked: !o.locked }, 'lock' + o.id); ed.flush(); paint(); } }, [icon(o.locked ? 'lock' : 'unlock', 14)])
        ]));
      });
      if (!s.objects.length) list.appendChild(h('p', { 'class': 'hmi-empty-t', text: 'Sin objetos.' }));
    }
    ed.on('select', paint); ed.on('change', paint); ed.on('project', paint); ed.on('screen', paint); paint(); return { paint: paint };
  }

  return { h: h, icon: icon, btn: btn, popover: popover, closePop: closePop, menu: menu, toast: toast, mark: mark, dialog: dialog, field: field, colorField: colorField,
           buildPalette: buildPalette, buildComponents: buildComponents, buildLayers: buildLayers, pickImage: pickImage, starters: starters, TYPE_LBL: TYPE_LBL, TOK_LBL: TOK_LBL };
}));
