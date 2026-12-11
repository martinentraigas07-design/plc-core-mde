/* PLC-CORE-MDE — Recorrido de primer uso y galería de ejemplos en la página de Inicio (E9.6, §6). SOLO SIMULADOR WEB: no entra en firmware/data.
 * Se muestra únicamente dentro del simulador (window.parent.__PLC_SHELL). E10: solo un acceso directo a la guía del Manual y a la galería de ejemplos (SCADA → Proyecto). */
(function () {
  'use strict';
  var sh = null; try { sh = window.parent && window.parent.__PLC_SHELL; } catch (e) { sh = null; }
  if (!sh || typeof sh.go !== 'function') return;
  /* E10: la guía de primeros pasos vive en el MANUAL (sección «Primeros pasos con el simulador»). En Inicio queda solo un acceso directo de UNA línea de alto fijo:
     no hay desplegable, de modo que las dimensiones de la página no cambian. */
  function h(tag, a, kids) { var e = document.createElement(tag); a = a || {}; Object.keys(a).forEach(function (k) { var v = a[k]; if (v === undefined || v === null || v === false) return; if (k === 'text') e.textContent = v; else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v); else e.setAttribute(k, v === true ? '' : v); }); (kids || []).forEach(function (c) { if (c) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); }); return e; }
  function build() {
    var host = document.querySelector('.menu-grid'); if (!host || document.getElementById('fu-guide')) return;
    var box = h('section', { id: 'fu-guide', 'aria-label': 'Primeros pasos', 'class': 'fu-guide' }, [
      h('strong', { text: '¿Primera vez? ' }),
      h('button', { type: 'button', id: 'fu-manual', onclick: function () { sh.go('manual.html', 'primeros-pasos'); }, text: 'Primeros pasos' }),
      h('button', { type: 'button', id: 'fu-gallery', onclick: function () { sh.go('scada.html', 'proj'); }, text: 'Abrir un ejemplo' }),
      h('span', { 'class': 'fu-note', text: 'Simulador educativo/experimental: no es un PLC certificado.' })]);
    host.parentNode.insertBefore(box, host.nextSibling);
    var st = document.createElement('style'); st.textContent = '.fu-guide{max-width:960px;margin:10px auto;padding:6px 12px;border:1px solid var(--border2);border-radius:8px;background:var(--panel);color:var(--text);font:14px/1.4 system-ui,sans-serif;position:relative;z-index:1;display:flex;gap:8px;flex-wrap:wrap;align-items:center;min-height:40px}.fu-guide button{background:var(--panel2);color:var(--text);border:1px solid var(--border2);border-radius:6px;padding:4px 12px;cursor:pointer;font-size:13px;min-height:32px}.fu-guide button:hover{border-color:var(--accent2)}.fu-note{color:var(--text-mid);font-size:12px}'; document.head.appendChild(st);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build); else build();
}());
