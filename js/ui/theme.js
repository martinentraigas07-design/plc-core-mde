/* PLC-CORE-MDE — Tema claro / oscuro (E8)
 *
 * - Aplica el tema ANTES del primer render (este script va en <head>, sin defer): sin destello del tema equivocado.
 * - Tema inicial: el guardado en localStorage; si no hay, OSCURO (apariencia original).
 * - Cambiar de tema solo cambia el atributo data-theme de <html>: no recarga, no toca el editor, el programa ni la simulación.
 * - La preferencia pertenece al navegador: no forma parte del programa del PLC ni del archivo .plc.
 * - Si localStorage no está disponible (modo privado, política del navegador, file:// restringido) todo sigue funcionando:
 *   el tema vale para la página abierta y la próxima página arranca en oscuro.
 * - Sin red, sin librerías, sin fuentes externas: funciona igual en GitHub Pages que en el servidor del ESP32.
 */
(function (root) {
  'use strict';
  var KEY = 'plc-core-mde.theme', DEFAULT = 'dark', current = DEFAULT, listeners = [];
  var doc = root.document;

  function valid(t) { return t === 'light' || t === 'dark'; }
  function read() { try { var v = root.localStorage.getItem(KEY); return valid(v) ? v : null; } catch (e) { return null; } }
  function write(t) { try { root.localStorage.setItem(KEY, t); return true; } catch (e) { return false; } }

  function label(t) { return t === 'light' ? 'Modo claro activo. Cambiar a modo oscuro' : 'Modo oscuro activo. Cambiar a modo claro'; }

  function paint(t) {
    var changed = t !== current;
    current = t;
    doc.documentElement.setAttribute('data-theme', t);
    var meta = doc.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', t === 'light' ? '#eef1f5' : '#0a0d12');
    var b = doc.getElementById('theme-toggle');
    if (b) {
      b.setAttribute('data-mode', t);
      b.setAttribute('aria-label', label(t)); b.title = label(t);
      b.setAttribute('aria-pressed', t === 'light' ? 'true' : 'false');
    }
    if (changed) for (var i = 0; i < listeners.length; i++) { try { listeners[i](t); } catch (e) {} }
  }

  function set(t, persist) {
    if (!valid(t)) return false;
    paint(t);
    if (persist !== false) write(t);
    return true;
  }
  function toggle() { return set(current === 'light' ? 'dark' : 'light') && current; }

  var SUN = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
  var MOON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';

  function mount() {
    if (doc.getElementById('theme-toggle')) return;
    // E9.1-B: dentro del contenedor del simulador el único interruptor es el del contenedor (la preferencia se sincroniza por 'storage')
    try { if (root.parent && root.parent !== root && root.parent.__PLC_SHELL) return; } catch (e) { /* marco de otro origen: se monta */ }
    var b = doc.createElement('button');
    b.id = 'theme-toggle'; b.type = 'button'; b.className = 'theme-toggle';
    b.innerHTML = '<span class="tt-seg tt-sun" title="Modo claro">' + SUN + '</span><span class="tt-seg tt-moon" title="Modo oscuro">' + MOON + '</span>';
    b.addEventListener('click', function () { toggle(); });
    var bar = doc.querySelector('.topbar');
    if (bar) { b.className += ' theme-in-bar'; bar.appendChild(b); }
    else { b.className += ' theme-float'; doc.body.appendChild(b); }
    paint(current);
  }

  // Aplicación inmediata (antes de pintar)
  paint(read() || DEFAULT);

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', mount); else mount();

  // Sincroniza pestañas/páginas abiertas a la vez
  root.addEventListener('storage', function (e) { if (e.key === KEY && valid(e.newValue) && e.newValue !== current) paint(e.newValue); });

  root.PlcTheme = {
    KEY: KEY, DEFAULT: DEFAULT,
    get: function () { return current; },
    set: set, toggle: toggle,
    onChange: function (fn) { if (typeof fn === 'function') listeners.push(fn); },
    persistent: function () { var t = '__plc_theme_probe__'; try { root.localStorage.setItem(t, '1'); root.localStorage.removeItem(t); return true; } catch (e) { return false; } }
  };
}(typeof self !== 'undefined' ? self : this));
