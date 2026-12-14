/* version.js — identificador de versión ÚNICO que muestran Inicio, Acerca de y el Manual (E10-S2). Debe coincidir con el archivo VERSION de la raíz
 * (lo verifica tests/t_e10_s2_version.js). NO es la versión de ningún formato (proyecto, IR, API): esas se versionan aparte y no cambian aquí. */
(function (root) {
  'use strict';
  var V = { id: '6.10.0-rc.3.1', stage: 'E10', label: '6.10.0-rc.3.1 — E10 RC3.1' };
  root.PLC_VERSION = V;
  function fill() { var els = root.document ? root.document.querySelectorAll('[data-plc-version]') : []; for (var i = 0; i < els.length; i++) els[i].textContent = V.label; }
  if (root.document) { if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', fill); else fill(); }
  if (typeof module !== 'undefined' && module.exports) module.exports = V;
}(typeof window !== 'undefined' ? window : this));
