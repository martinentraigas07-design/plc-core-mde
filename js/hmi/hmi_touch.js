/* PLC-CORE-MDE — Capa táctil del HMI de operación (E10 RC3-S2). Sin dependencias. Reutiliza los motores y los datos existentes (ScadaSupUi, ScadaDiagUi):
 * solo REORGANIZA su presentación para pantallas pequeñas (800×480): subsecciones, detalle de alarma, estado general del diagnóstico, y ventanas informativas
 * de objetos gráficos. NO escribe entradas, salidas ni TAGs. */
(function (root, factory) { if (typeof module === 'object' && module.exports) module.exports = factory(); else root.HmiTouch = factory(); }(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  function h(tag, a, kids) { var e = document.createElement(tag); a = a || {}; Object.keys(a).forEach(function (k) { var v = a[k]; if (v === undefined || v === null || v === false) return; if (k === 'text') e.textContent = v; else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v); else e.setAttribute(k, v === true ? '' : v); }); (kids || []).forEach(function (c) { if (c) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); }); return e; }
  function subnav(rootEl, defs, key, onChange) {
    var bar = h('div', { 'class': 'k-sub', role: 'tablist' });
    defs.forEach(function (d) { var b = h('button', { type: 'button', role: 'tab', id: 'ks-' + key + '-' + d[0], 'data-sub': d[0], text: d[1], onclick: function () { set(d[0]); } }); bar.appendChild(b); });
    function set(k) { rootEl.setAttribute('data-sub', k); Array.prototype.forEach.call(bar.children, function (b) { var on = b.getAttribute('data-sub') === k; b.classList.toggle('on', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); }); if (onChange) onChange(k); }
    rootEl.insertBefore(bar, rootEl.firstChild); set(defs[0][0]); return { set: set, bar: bar };
  }
  function modal(title, rows, extra) {
    var old = document.getElementById('k-modal'); if (old) old.remove();
    var body = h('div', { 'class': 'k-mbody' });
    rows.forEach(function (r) { body.appendChild(h('div', { 'class': 'k-mrow' }, [h('span', { 'class': 'k-mk', text: r[0] }), h('span', { 'class': 'k-mv', text: r[1] })])); });
    if (extra) body.appendChild(extra);
    var box = h('div', { 'class': 'k-mbox', role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, [h('div', { 'class': 'k-mhd' }, [h('strong', { text: title }), h('button', { type: 'button', id: 'k-mclose', 'aria-label': 'Cerrar', text: '✕', onclick: close })]), body]);
    var ov = h('div', { id: 'k-modal', 'class': 'k-modal', onclick: function (e) { if (e.target === ov) close(); } }, [box]);
    function close() { ov.remove(); document.removeEventListener('keydown', esc); } function esc(e) { if (e.key === 'Escape') close(); }
    document.addEventListener('keydown', esc); document.body.appendChild(ov); return { close: close, update: function (rs) { body.textContent = ''; rs.forEach(function (r) { body.appendChild(h('div', { 'class': 'k-mrow' }, [h('span', { 'class': 'k-mk', text: r[0] }), h('span', { 'class': 'k-mv', text: r[1] })])); }); } };
  }
  /* Alarmas y tendencias: Alarmas | Tendencias | Eventos | Configuración (las mismas tarjetas, una por vez: el gráfico ocupa toda la superficie) */
  function mountSup(rootEl) {
    var host = rootEl; host.classList.add('k-supwrap');
    var sn = subnav(host, [['alarms', 'Alarmas'], ['trends', 'Tendencias'], ['events', 'Eventos'], ['config', 'Configuración']], 'sup', function () { try { window.dispatchEvent(new Event('resize')); } catch (e) { /* */ } });
    var acq = host.querySelector('#sup-acq'); if (acq && !host.querySelector('#k-acq')) { var det = h('details', { id: 'k-acq', 'class': 'k-det' }, [h('summary', { text: 'Acerca de la adquisición' })]); acq.parentNode.insertBefore(det, acq); Array.prototype.slice.call(det.parentNode.querySelectorAll('.note')).forEach(function (n) { if (n.parentNode === det.parentNode && n.closest('#sup-sum')) det.appendChild(n); }); }
    host.addEventListener('click', function (e) {
      var tr = e.target.closest && e.target.closest('#sup-atable tbody tr'); if (!tr || e.target.closest('button,select,input,a')) return;
      var heads = Array.prototype.map.call(host.querySelectorAll('#sup-atable thead th'), function (t) { return t.textContent; }), cells = Array.prototype.slice.call(tr.children), rows = [];
      cells.forEach(function (c, i) { if (heads[i] && heads[i] !== 'Acciones' && c.textContent.trim()) rows.push([heads[i], c.textContent.trim()]); });
      var acts = h('div', { 'class': 'k-macts' }); Array.prototype.forEach.call(tr.querySelectorAll('button'), function (b) { acts.appendChild(h('button', { type: 'button', text: b.textContent, onclick: function () { b.click(); var m = document.getElementById('k-modal'); if (m) m.remove(); } })); });
      modal('Detalle de la alarma', rows, acts.children.length ? acts : null);
    });
    return sn;
  }
  /* Diagnóstico: Resumen (estado general claro) | Diagnósticos | Reglas | Eventos */
  function mountDiag(rootEl, o) {
    o = o || {}; var host = rootEl; host.classList.add('k-diagwrap');
    var banner = h('div', { id: 'k-dg-banner', 'class': 'k-banner' }); var diagRoot = host.querySelector('#diag-root'); var head = host.querySelector('#dg-head'); if (head) head.insertBefore(banner, head.firstChild);
    var sn = subnav(host, [['sum', 'Resumen'], ['list', 'Diagnósticos'], ['rules', 'Reglas'], ['log', 'Eventos']], 'dg');
    if (head && !host.querySelector('#k-dg-note')) { var note = host.querySelector('#dg-note'); if (note) { var d = h('details', { id: 'k-dg-note', 'class': 'k-det' }, [h('summary', { text: 'Alcance del diagnóstico' })]); note.parentNode.insertBefore(d, note); d.appendChild(note); } }
    function paintBanner() {
      var st = o.link ? o.link.status().state : 'ok', s = (window.__diagUi && window.__diagUi.summary) ? window.__diagUi.summary() : { critical: 0, warning: 0, info: 0, total: 0 };
      var cls, txt, sub;
      if (st === 'lost' || st === 'stale') { cls = 'lost'; txt = 'PÉRDIDA DE COMUNICACIÓN'; sub = 'Los valores no son actuales; no se evalúan los diagnósticos con datos viejos.'; }
      else if (s.critical) { cls = 'fail'; txt = 'FALLA · ' + s.critical + ' crítico' + (s.critical > 1 ? 's' : ''); sub = 'Revise «Diagnósticos» para la explicación y las verificaciones sugeridas.'; }
      else if (s.warning) { cls = 'warn'; txt = 'ADVERTENCIA · ' + s.warning + ' aviso' + (s.warning > 1 ? 's' : ''); sub = 'Hay condiciones a revisar; el proceso puede seguir operando.'; }
      else { cls = 'ok'; txt = 'NORMAL'; sub = s.info ? s.info + ' informativo(s).' : 'Sin diagnósticos activos.'; }
      banner.className = 'k-banner k-' + cls; banner.textContent = ''; banner.appendChild(h('strong', { text: txt })); banner.appendChild(h('span', { text: sub }));
    }
    paintBanner(); var tm = setInterval(paintBanner, 700);
    return { sub: sn, paintBanner: paintBanner, destroy: function () { clearInterval(tm); } };
  }
  /* Ventana informativa de un objeto gráfico: solo CONSULTA (no escribe nada). rows: [[etiqueta, valor, tipo]] con tipo medido|calculado|simulado|comando */
  function infoWindow(title, getRows) {
    var kinds = { measured: 'medido', calc: 'calculado', sim: 'simulado', cmd: 'estado de comando', cfg: 'configuración' };
    function fmt(rs) { return rs.map(function (r) { return [r[0], r[1] + (r[2] && kinds[r[2]] ? '   · ' + kinds[r[2]] : '')]; }); }
    var m = modal(title, fmt(getRows()), h('div', { 'class': 'k-mnote', text: 'Ventana informativa: no modifica entradas, salidas ni el proceso. «Simulado» = variable de un modelo del simulador (no es una medición del PLC).' }));
    var t = setInterval(function () { if (!document.getElementById('k-modal')) { clearInterval(t); return; } try { m.update(fmt(getRows())); } catch (e) { /* */ } }, 400);
    return m;
  }
  return { mountSup: mountSup, mountDiag: mountDiag, modal: modal, infoWindow: infoWindow };
}));
