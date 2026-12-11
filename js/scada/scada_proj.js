/* PLC-CORE-MDE — Cliente de persistencia de proyectos HMI/SCADA en el ESP32 (E9.5-A).
 *
 * Habla con /api/v1/proj/* (firmware/scada_proj_http.cpp). Reglas del protocolo que este cliente CUMPLE:
 *   · los parámetros van en la RUTA (decimales y [A-Za-z0-9_.-]); los endpoints de control no llevan cuerpo;
 *   · el cuerpo de cada fragmento se RELLENA con ceros hasta un múltiplo de 1436 B (el WebServer crudo lee de a 1436 B); la longitud útil va en la ruta;
 *   · todo POST lleva «X-PLC-Action: 1» (NO es autenticación: solo evita envíos accidentales entre sitios);
 *   · guardar requiere habilitar la edición antes (token con vencimiento) — guardar NUNCA ejecuta órdenes de planta ni toca salidas/consignas;
 *   · integridad: CRC-32 por fragmento y del conjunto (sin Web Crypto: no existe en http://192.168.4.1);
 *   · concurrencia optimista: `base` = versión que el usuario creyó editar; si cambió → «conflict» y se pide confirmar `force`.
 * No hay guardado automático en el PLC: save() solo se llama por una acción explícita del usuario.
 * UMD: navegador y Node (pruebas con `fetch` inyectado).
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.ScadaProj = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var RAW = 1436, API = '/api/v1/proj/';

  /* ── CRC-32 (zlib/IEEE, el mismo que el firmware) sobre bytes ── */
  var T = (function () { var t = new Uint32Array(256); for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c >>> 0; } return t; }());
  function crc32(bytes, start) { var c = ((start === undefined ? 0 : start) ^ 0xFFFFFFFF) >>> 0; for (var i = 0; i < bytes.length; i++) c = T[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }

  function utf8(str) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str);
    var out = [], i, c;
    for (i = 0; i < str.length; i++) {
      c = str.charCodeAt(i);
      if (c >= 0xD800 && c < 0xDC00 && i + 1 < str.length) { var d = str.charCodeAt(i + 1); if (d >= 0xDC00 && d < 0xE000) { c = 0x10000 + ((c - 0xD800) << 10) + (d - 0xDC00); i++; } }
      if (c < 0x80) out.push(c); else if (c < 0x800) out.push(0xC0 | c >> 6, 0x80 | c & 63);
      else if (c < 0x10000) out.push(0xE0 | c >> 12, 0x80 | c >> 6 & 63, 0x80 | c & 63); else out.push(0xF0 | c >> 18, 0x80 | c >> 12 & 63, 0x80 | c >> 6 & 63, 0x80 | c & 63);
    }
    return Uint8Array.from(out);
  }
  function fromUtf8(bytes) { if (typeof TextDecoder !== 'undefined') return new TextDecoder('utf-8', { fatal: true }).decode(bytes); var s = ''; for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]); return decodeURIComponent(escape(s)); }

  /* ── Mensajes (español) por código del firmware ── */
  var MSG = {
    auth_required: 'Se necesita la sesión de Ingeniería (contraseña): inicie sesión e intente de nuevo.',
    ok: 'Listo.', duplicate: 'Fragmento ya recibido.', bad_args: 'Datos de la solicitud inválidos.',
    disabled: 'Este firmware no permite guardar proyectos desde la web (SCADA_PROJ_WRITE_ENABLED=0).',
    not_editing: 'La edición no está habilitada (o venció). Habilítela de nuevo.', bad_token: 'La habilitación de edición ya no es válida. Habilítela de nuevo.',
    bad_pin: 'PIN incorrecto.', locked: 'Demasiados intentos fallidos: espere unos segundos.',
    busy: 'Hay otro guardado en curso en el PLC.', no_session: 'La transferencia ya no existe en el PLC (venció o fue cancelada).',
    bad_seq: 'Fragmento fuera de orden.', bad_crc: 'El fragmento llegó dañado (CRC distinto).', too_big: 'El proyecto o fragmento supera el tamaño máximo.',
    no_space: 'No hay espacio suficiente en el PLC para guardar el proyecto. La versión anterior sigue intacta.', io_error: 'Error de escritura en la memoria del PLC. La versión anterior sigue intacta.',
    conflict: 'El proyecto en el PLC cambió desde que usted lo cargó.', incomplete: 'La transferencia está incompleta.', hash_mismatch: 'El proyecto recibido no coincide con su CRC; se descartó.',
    no_previous: 'No hay una versión anterior para restaurar.', no_project: 'El PLC no tiene un proyecto guardado.', expired: 'La transferencia venció por inactividad.',
    corrupt: 'El archivo guardado en el PLC está dañado.', error: 'Error interno del PLC.', network: 'Sin respuesta del PLC (red).', bad_response: 'Respuesta inesperada del PLC.',
    local_crc: 'El proyecto descargado no coincide con su CRC; no se usó.'
  };
  function msg(code) { return MSG[code] || MSG.error; }

  function create(o) {
    o = o || {};
    var f = o.fetch || (typeof fetch !== 'undefined' ? fetch.bind(typeof self !== 'undefined' ? self : this) : null);
    var base = o.base || '', chunk = o.chunk || 4096, retries = o.retries === undefined ? 3 : o.retries, now = o.now || Date.now;
    var edit = { tok: 0, until: 0, leaseMs: 0 };

    function res(ok, code, extra) { var r = { ok: ok, code: code, message: msg(code) }; if (extra) for (var k in extra) r[k] = extra[k]; return r; }
    function raw(method, path, body) {
      if (!f) return Promise.resolve({ status: 0, json: null, headers: null, bytes: null });
      var init = { method: method, headers: { 'X-PLC-Action': '1' }, cache: 'no-store' };
      if (method === 'GET') init.headers = {};
      if (body) { init.headers['Content-Type'] = 'application/octet-stream'; init.body = body; }
      return f(base + path, init).then(function (r) {
        return r.arrayBuffer().then(function (ab) { return { status: r.status, headers: r.headers, bytes: new Uint8Array(ab) }; });
      }, function () { return { status: 0, headers: null, bytes: null }; });
    }
    function asJson(r) { if (!r.bytes) return null; try { return JSON.parse(fromUtf8(r.bytes)); } catch (e) { return null; } }
    function control(path) {
      return raw('POST', API + path).then(function (r) {
        if (r.status === 0) return { net: true };
        var j = asJson(r); return { status: r.status, j: j };
      });
    }
    function fromCtl(c, okExtra) {
      if (c.net) return res(false, 'network');
      if (!c.j || typeof c.j.res !== 'string') return res(false, 'bad_response', { status: c.status });
      var ok = c.j.ok === 1 || c.j.ok === true; var ex = {}; if (okExtra) okExtra.forEach(function (k) { if (c.j[k] !== undefined) ex[k] = c.j[k]; });
      if (c.j.cur !== undefined) ex.cur = c.j.cur; ex.status = c.status; return res(ok, c.j.res, ex);
    }

    function info() {
      return raw('GET', API + 'info').then(function (r) {
        if (r.status === 0) return res(false, 'network'); var j = asJson(r); if (!j || j.ok !== 1) return res(false, 'bad_response', { status: r.status });
        return res(true, 'ok', { info: j });
      });
    }
    function enableEdit(pin) {
      var p = 'edit' + (pin !== undefined && pin !== null && pin !== '' ? '/' + encodeURIComponent(String(pin)) : '');
      return control(p).then(function (c) { var r = fromCtl(c, ['tok', 'lease_ms']); if (r.ok) { edit.tok = r.tok; edit.leaseMs = r.lease_ms || 120000; edit.until = now() + edit.leaseMs; } return r; });
    }
    function renew() { if (!edit.tok) return Promise.resolve(res(false, 'not_editing')); return control('renew/' + edit.tok).then(function (c) { var r = fromCtl(c); if (r.ok) edit.until = now() + edit.leaseMs; return r; }); }
    function lock() { var t = edit.tok; edit.tok = 0; edit.until = 0; if (!t) return Promise.resolve(res(true, 'ok')); return control('lock/' + t).then(function (c) { return fromCtl(c); }); }
    function editing() { return !!edit.tok && now() < edit.until; }

    function pad(bytes) { var n = Math.ceil(bytes.length / RAW) * RAW; if (n === bytes.length) return bytes; var o2 = new Uint8Array(n); o2.set(bytes); return o2; }
    function sendChunk(tok, sid, seq, bytes) {
      var path = API + 'chunk/' + tok + '/' + sid + '/' + seq + '/' + crc32(bytes) + '/' + bytes.length;
      var attempt = 0;
      function go() {
        return raw('POST', path, pad(bytes)).then(function (r) {
          var j = asJson(r), code = r.status === 0 ? 'network' : (j && j.res) || 'bad_response';
          if (r.status === 200 && j && (j.res === 'ok' || j.res === 'duplicate')) return res(true, 'ok');
          // reintentable: red caída, CRC dañado en tránsito, error de escritura transitorio (el firmware conserva la transferencia)
          if ((code === 'network' || code === 'bad_crc' || code === 'io_error') && attempt < retries) { attempt++; return go(); }
          return res(false, code, { status: r.status });
        });
      }
      return go();
    }

    /* Guarda `text` (JSON del proyecto) en el PLC. opts: { name, base (versión que el usuario cargó; 0 si ninguna), force, onProgress(done,total) }.
       Resultado: { ok, code, message, ver } — en 'conflict' trae `cur` (versión vigente en el PLC) para que la interfaz pida confirmar. */
    function save(text, opts) {
      opts = opts || {};
      var body = utf8(text), total = Math.ceil(body.length / chunk) || 1;
      if (!editing()) return Promise.resolve(res(false, 'not_editing'));
      var name = String(opts.name || 'proyecto').replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 24) || 'proyecto';
      var path = 'begin/' + edit.tok + '/' + body.length + '/' + crc32(body) + '/' + (opts.base || 0) + '/' + (opts.force ? 1 : 0) + '/' + Math.round(now()) + '/' + name;
      return control(path).then(function (c) {
        var b = fromCtl(c, ['sid', 'ver', 'chunk']); if (!b.ok) return b;
        var sid = b.sid, tok = edit.tok, off = 0, seq = 0;
        function abort(r) { return control('cancel/' + tok + '/' + sid).then(function () { return r; }); }
        function step() {
          if (off >= body.length) return control('commit/' + tok + '/' + sid).then(function (cc) { var r = fromCtl(cc, ['ver']); if (!r.ok) return abort(r); return r; });
          var piece = body.subarray(off, Math.min(off + chunk, body.length));
          return sendChunk(tok, sid, seq, piece).then(function (r) {
            if (!r.ok) return abort(r);
            off += piece.length; seq++; if (opts.onProgress) opts.onProgress(seq, total); return step();
          });
        }
        return step();
      });
    }

    function download(which) {
      return raw('GET', API + which).then(function (r) {
        if (r.status === 0) return res(false, 'network');
        if (r.status !== 200) { var j = asJson(r); return res(false, (j && j.res) || 'bad_response', { status: r.status }); }
        var H = function (k) { var v = r.headers && r.headers.get ? r.headers.get(k) : null; return v === null || v === undefined ? NaN : Number(v); };
        var ver = H('X-Proj-Ver'), crc = H('X-Proj-Crc'), len = H('X-Proj-Len');
        if (!(len === r.bytes.length) || crc32(r.bytes) !== crc) return res(false, 'local_crc');
        var text; try { text = fromUtf8(r.bytes); } catch (e) { return res(false, 'bad_response'); }
        return res(true, 'ok', { text: text, ver: ver, crc: crc, len: len });
      });
    }
    function verify() { return raw('GET', API + 'verify').then(function (r) { if (r.status === 0) return res(false, 'network'); var j = asJson(r); return j && j.ok === 1 ? res(true, 'ok', { active: j.active, prev: j.prev }) : res(false, 'bad_response'); }); }
    function restorePrev(baseVer, force) {
      if (!editing()) return Promise.resolve(res(false, 'not_editing'));
      return control('restore/' + edit.tok + '/' + (baseVer || 0) + '/' + (force ? 1 : 0)).then(function (c) { return fromCtl(c, ['ver']); });
    }

    return { info: info, enableEdit: enableEdit, renew: renew, lock: lock, editing: editing, save: save, load: function () { return download('get'); }, loadPrev: function () { return download('getprev'); }, verify: verify, restorePrev: restorePrev };
  }

  return { create: create, crc32: crc32, utf8: utf8, message: msg, CHUNK: 4096, RAW: RAW };
}));
