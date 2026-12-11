/* plc_auth.js — Sesión de INGENIERÍA en las páginas servidas por el PLC físico (E10 · Sesión 2).
 *
 * Qué hace: envuelve window.fetch (solo para peticiones del mismo origen) para
 *   · añadir «X-PLC-Action: 1» (el firmware lo exige en toda operación que cambia algo) y enviar la cookie de sesión;
 *   · si el PLC responde 401 «auth_required», mostrar un cuadro de acceso y REINTENTAR la petición una vez al ingresar.
 * Qué NO hace: no es la protección. La protección está en el firmware (plc_auth.cpp / plc_auth_http.cpp); este archivo solo evita que la página
 *   «falle en silencio». Ocultar un botón aquí nunca protege nada.
 * En el simulador (contenedor con __PLC_SHELL) no hay autenticación: este módulo queda inerte y PlcAuth.sim === true.
 * Aviso de seguridad: el PLC usa HTTP sin TLS; la contraseña y la cookie viajan SIN cifrar por la red WiFi. Úselo en una red local controlada.
 * UMD: navegador y Node (pruebas con fetch/document inyectados).
 */
(function (root) {
  'use strict';
  var PlcAuth = { sim: false, role: 'hmi', isDefault: false, ready: false };
  var inSim = false; try { inSim = !!(root.__PLC_SHELL || (root.parent && root.parent !== root && root.parent.__PLC_SHELL)); } catch (e) { inSim = false; }
  if (!root.fetch || inSim) {
    PlcAuth.sim = inSim; PlcAuth.role = inSim ? 'eng' : 'hmi';
    PlcAuth.require = function () { return Promise.resolve(true); }; PlcAuth.status = function () { return Promise.resolve({ role: PlcAuth.role }); };
    PlcAuth.login = PlcAuth.logout = function () { return Promise.resolve({ ok: true }); }; PlcAuth.onChange = function () {};
    root.PlcAuth = PlcAuth; return;
  }
  var nativeFetch = root.fetch.bind(root), doc = root.document, listeners = [], pending = null;
  function emit() { listeners.forEach(function (f) { try { f(PlcAuth.role); } catch (e) { /* un oyente roto no frena a los demás */ } }); }
  function setRole(r, def) { var ch = r !== PlcAuth.role || (def !== undefined && !!def !== PlcAuth.isDefault); PlcAuth.role = r; if (def !== undefined) PlcAuth.isDefault = !!def; PlcAuth.ready = true; if (ch) { paintWarn(); emit(); } }
  function urlOf(i) { return typeof i === 'string' ? i : (i && i.url) || ''; }
  function same(u) { try { return new URL(u, root.location.href).origin === root.location.origin; } catch (e) { return false; } }
  function isAuthPath(u) { return /\/api\/auth\//.test(u); }
  function J(r) { return r.json().catch(function () { return {}; }); }

  PlcAuth.status = function () { return nativeFetch('/api/auth/status', { cache: 'no-store', credentials: 'same-origin' }).then(J).then(function (j) { setRole(j.role === 'eng' ? 'eng' : 'hmi', j.default === 1); return j; }, function () { return { role: PlcAuth.role, net: false }; }); };
  PlcAuth.login = function (pw) {
    return nativeFetch('/api/auth/login', { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'X-PLC-Action': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ pw: String(pw) }) })
      .then(function (r) { return J(r).then(function (j) { if (r.status === 200 && j.ok) { setRole('eng', j.default === 1); return { ok: true, def: j.default === 1 }; } return { ok: false, res: j.res || 'error', retryMs: j.retry_ms || 0 }; }); }, function () { return { ok: false, res: 'net' }; });
  };
  PlcAuth.logout = function () { return nativeFetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin', headers: { 'X-PLC-Action': '1' } }).then(function () { setRole('hmi'); return { ok: true }; }, function () { setRole('hmi'); return { ok: true }; }); };
  PlcAuth.onChange = function (f) { listeners.push(f); };
  PlcAuth.require = function () { return PlcAuth.status().then(function (j) { return j.role === 'eng' ? true : ask(); }); };

  var MSG = { bad_password: 'Contraseña incorrecta.', locked: 'Demasiados intentos fallidos: acceso bloqueado temporalmente.', bad_args: 'Escriba la contraseña.', net: 'Sin respuesta del PLC. Revise la conexión WiFi.' };
  function ask() {
    if (pending) return pending;
    pending = new Promise(function (resolve) {
      var ov = doc.createElement('div'); ov.id = 'plc-auth-ov'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-labelledby', 'plc-auth-t');
      ov.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;padding:12px;box-sizing:border-box;font-family:system-ui,Segoe UI,Roboto,sans-serif';
      var box = doc.createElement('form'); box.style.cssText = 'background:var(--panel,#161b22);color:var(--text,#e6edf3);border:1px solid var(--border2,#30363d);border-radius:10px;padding:18px 20px;width:min(380px,100%);box-sizing:border-box;display:flex;flex-direction:column;gap:10px';
      var t = doc.createElement('h2'); t.id = 'plc-auth-t'; t.textContent = 'Acceso de Ingeniería'; t.style.cssText = 'margin:0;font-size:17px';
      var p = doc.createElement('p'); p.textContent = 'Programar, guardar y configurar el PLC exige la contraseña de Ingeniería. La HMI de operación no la necesita.'; p.style.cssText = 'margin:0;font-size:12px;color:var(--text-mid,#8b949e);line-height:1.4';
      var inp = doc.createElement('input'); inp.type = 'password'; inp.autocomplete = 'current-password'; inp.setAttribute('aria-label', 'Contraseña de Ingeniería'); inp.id = 'plc-auth-pw'; inp.maxLength = 64;
      inp.style.cssText = 'padding:10px;font-size:16px;border-radius:6px;border:1px solid var(--border2,#30363d);background:var(--bg2,#0d1117);color:inherit';
      var msg = doc.createElement('div'); msg.id = 'plc-auth-msg'; msg.setAttribute('role', 'alert'); msg.style.cssText = 'min-height:1.2em;font-size:12px;color:var(--red,#f85149)';
      var row = doc.createElement('div'); row.style.cssText = 'display:flex;gap:8px;justify-content:flex-end';
      var cancel = doc.createElement('button'); cancel.type = 'button'; cancel.textContent = 'Cancelar'; cancel.id = 'plc-auth-cancel';
      var ok = doc.createElement('button'); ok.type = 'submit'; ok.textContent = 'Ingresar'; ok.id = 'plc-auth-ok';
      [cancel, ok].forEach(function (b) { b.style.cssText = 'padding:9px 16px;font-size:14px;border-radius:6px;border:1px solid var(--border2,#30363d);background:var(--panel2,#21262d);color:inherit;cursor:pointer;min-height:40px'; });
      ok.style.borderColor = 'var(--accent2,#58a6ff)';
      row.appendChild(cancel); row.appendChild(ok); [t, p, inp, msg, row].forEach(function (e) { box.appendChild(e); }); ov.appendChild(box); doc.body.appendChild(ov); inp.focus();
      var busy = false, tick = 0;
      function close(v) { clearInterval(tick); if (ov.parentNode) ov.parentNode.removeChild(ov); pending = null; resolve(v); }
      cancel.onclick = function () { close(false); };
      box.onsubmit = function (e) {
        e.preventDefault(); if (busy) return; busy = true; ok.disabled = true; msg.textContent = '';
        PlcAuth.login(inp.value).then(function (r) {
          busy = false; ok.disabled = false;
          if (r.ok) { close(true); return; }
          inp.value = ''; inp.focus(); var left = Math.ceil((r.retryMs || 0) / 1000);
          msg.textContent = (MSG[r.res] || 'No se pudo ingresar.') + (r.res === 'locked' && left ? ' Reintente en ' + left + ' s.' : '');
          if (r.res === 'locked' && left) { ok.disabled = true; clearInterval(tick); tick = setInterval(function () { left--; if (left <= 0) { clearInterval(tick); ok.disabled = false; msg.textContent = ''; } else msg.textContent = MSG.locked + ' Reintente en ' + left + ' s.'; }, 1000); }
        });
      };
    });
    return pending;
  }
  function paintWarn() {
    var id = 'plc-auth-warn', e = doc.getElementById(id);
    if (PlcAuth.role === 'eng' && PlcAuth.isDefault) {
      if (e || !doc.body) return; e = doc.createElement('div'); e.id = id; e.setAttribute('role', 'status');
      e.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:99990;background:#7a4b00;color:#fff;font:13px system-ui,sans-serif;padding:6px 12px;text-align:center';
      e.textContent = 'Contraseña de Ingeniería de DESARROLLO (123456) sin cambiar. Cámbiela en «WiFi y seguridad» antes de dejar el PLC en una red compartida.'; doc.body.appendChild(e);
    } else if (e && e.parentNode) e.parentNode.removeChild(e);
  }

  root.fetch = function (input, init) {
    var u = urlOf(input);
    if (typeof input !== 'string' || !same(u) || isAuthPath(u) || typeof ScadaSim !== 'undefined') return nativeFetch(input, init);   // donde existe el PLC virtual no hay autenticación: se respetan las cabeceras que envía cada página
    init = init || {}; var h = {}, ih = init.headers || {}; if (typeof ih.forEach === 'function' && !Array.isArray(ih)) ih.forEach(function (v, k) { h[k] = v; }); else if (Array.isArray(ih)) ih.forEach(function (p) { h[p[0]] = p[1]; }); else for (var hk in ih) h[hk] = ih[hk];
    var hasAct = false; for (var hn in h) if (hn.toLowerCase() === 'x-plc-action') hasAct = true; if (!hasAct) h['X-PLC-Action'] = '1';
    var i2 = {}; for (var k in init) i2[k] = init[k]; i2.headers = h; if (!i2.credentials) i2.credentials = 'same-origin';
    return nativeFetch(input, i2).then(function (r) {
      if (r.status !== 401) return r;
      return r.clone().text().then(function (txt) {
        if (txt.indexOf('auth_required') < 0) return r;                       // 401 de otra causa (PIN/lease del SCADA): se devuelve tal cual
        setRole('hmi');
        return ask().then(function (ok) { return ok ? nativeFetch(input, i2) : r; });
      }, function () { return r; });
    });
  };
  root.PlcAuth = PlcAuth;
  if (typeof module !== 'undefined' && module.exports) module.exports = PlcAuth;
}(typeof window !== 'undefined' ? window : (typeof self !== 'undefined' ? self : this)));
