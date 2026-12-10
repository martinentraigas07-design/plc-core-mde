/* PLC-CORE-MDE — SCADA API (E9.1): contrato /api/v1 (mismo en simulador y ESP32)
 * Rutas relativas a la raíz del sitio; sin host, IP ni protocolo fijos.
 * No lanza por códigos HTTP de rechazo (400/403/409/429): devuelve {status, body}.
 * Solo lanza ante fallos de red. */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.ScadaApi = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  function create(fetchFn) {
    fetchFn = fetchFn || (typeof fetch !== 'undefined' ? fetch.bind(typeof self !== 'undefined' ? self : this) : null);
    function call(path, body) {
      var opts = body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
      return fetchFn(path, opts).then(function (r) {
        return r.json().catch(function () { return null; }).then(function (b) { return { status: r.status, body: b }; });
      });
    }
    function getJson(path) {
      return call(path).then(function (r) { if (r.status !== 200 || !r.body) throw new Error('HTTP ' + r.status); return r.body; });
    }
    return {
      snapshot: function () { return getJson('/api/v1/snapshot'); },
      info: function () { return getJson('/api/v1/info'); },
      arm: function (pin) { return call('/api/v1/arm', { pin: String(pin === undefined ? '' : pin) }); },
      renew: function (tok) { return call('/api/v1/renew', { tok: tok }); },
      disarm: function (tok) { return call('/api/v1/disarm', { tok: tok }); },
      cmd: function (c) { return call('/api/v1/cmd', c); },
      set: function (c) { return call('/api/v1/set', c); }
    };
  }
  return { create: create };
}));
