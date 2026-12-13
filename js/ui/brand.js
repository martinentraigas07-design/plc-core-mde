/* PLC-CORE-MDE — Identidad MDE compartida (E10 RC3-S2): logo pequeño en la barra superior y marca «in-shell» (página embebida en el simulador).
 * Reutiliza el logo original reducido a 72 px de alto (JPEG ≈ 1,6 KB). Sin dependencias; sirve igual en el PLC físico y en el simulador. */
(function () {
  'use strict';
  var LOGO = 'data:image/jpeg;base64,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';
  var sh = null; try { sh = window.parent !== window && window.parent.__PLC_SHELL; } catch (e) { sh = null; }
  if (sh) document.documentElement.classList.add('in-shell');   // la barra del contenedor ya ofrece la navegación: las páginas ocultan sus enlaces duplicados
  window.MDE_BRAND = { logo: LOGO, inShell: !!sh };
  function add() {
    var bars = document.querySelectorAll('.topbar');
    Array.prototype.forEach.call(bars, function (bar) {
      if (bar.querySelector('.topbar-logo, .brand-mini')) return;
      var a = document.createElement('a'); a.className = 'brand-mini'; a.setAttribute('aria-label', 'PLC-CORE-MDE — Inicio'); a.href = sh ? '#' : '/';
      a.onclick = function (ev) { if (sh) { ev.preventDefault(); try { sh.go(sh.publicMode ? 'portal.html' : 'index.html'); } catch (e) {} } };
      var i = document.createElement('span'); i.className = 'brand-logo'; i.setAttribute('role', 'img'); i.setAttribute('aria-label', 'MDE'); i.style.backgroundImage = 'url(' + LOGO + ')'; a.appendChild(i);   // fondo CSS (no <img>): no altera el DOM de contenido de la página
      bar.insertBefore(a, bar.firstChild);
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', add); else add();
}());
