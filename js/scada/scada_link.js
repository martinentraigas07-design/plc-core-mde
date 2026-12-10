/* PLC-CORE-MDE — SCADA link (E9.1): transporte por polling seguro + gestor de comandos
 *
 * Transporte: UNA sola petición en vuelo, timeout, backoff exponencial, detección de
 * datos obsoletos (STALE) y de scan congelado. No usa SSE ni WebSocket (el WebServer del
 * ESP32 es síncrono y un stream bloquea el resto de las rutas).
 * Comandos: nunca se modifica el estado local por adelantado. Ciclo:
 *   REQUESTED → PENDING → ACCEPTED → CONFIRMED (el bit se leyó de vuelta en el PLC)
 *                       ↘ REJECTED / TIMEOUT / UNCONFIRMED      y  BLOCKED (no se envió)
 * "CONFIRMED" significa que el bit de comando está activo en el PLC; NO que el actuador
 * físico se movió: para eso hace falta un TAG de realimentación.
 * Todo el tiempo/temporizadores son inyectables (pruebas deterministas).
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.ScadaLink = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function defaults(o) {
    o = o || {};
    return {
      now: o.now || function () { return Date.now(); },
      setT: o.setTimeout || function (f, ms) { return setTimeout(f, ms); },
      clrT: o.clearTimeout || function (h) { clearTimeout(h); }
    };
  }

  /* ───────────── Transporte ───────────── */
  function createLink(opts) {
    var T = defaults(opts), o = Object.assign({ intervalMs: 500, timeoutMs: 1500, staleMs: 3000, lostAfter: 3, backoffMax: 4000, frozenPolls: 6 }, opts || {});
    var request = o.request;                       // () => Promise<snapshot>
    var running = false, inflight = false, timer = null, fails = 0, last = null, lastAt = null, rtt = null;
    var frozen = 0, listeners = [], ever = false;
    function emit() { var s = api.status(); listeners.slice().forEach(function (f) { try { f(last, s); } catch (e) { /* un oyente roto no frena el enlace */ } }); }
    function schedule() {
      if (!running) return;
      var d = fails ? Math.min(o.intervalMs * Math.pow(2, fails), o.backoffMax) : o.intervalMs;
      timer = T.setT(poll, d);
    }
    function poll() {
      timer = null;
      if (!running || inflight) return;            // sin solicitudes superpuestas
      inflight = true;
      var t0 = T.now(), done = false, tmo;
      function finish(ok, snap) {
        if (done) return; done = true; T.clrT(tmo); inflight = false;
        if (ok) {
          var prev = last;
          last = snap; lastAt = T.now(); rtt = lastAt - t0; fails = 0; ever = true;
          if (prev && snap && snap.run === 1 && prev.run === 1 && snap.scan !== undefined && snap.scan === prev.scan) frozen++; else frozen = 0;
        } else fails++;
        emit(); schedule();
      }
      tmo = T.setT(function () { finish(false); }, o.timeoutMs);
      var p; try { p = Promise.resolve(request()); } catch (e) { finish(false); return; }
      p.then(function (s) { if (s && typeof s === 'object' && !Array.isArray(s)) finish(true, s); else finish(false); }, function () { finish(false); });
    }
    var api = {
      start: function () { if (running) return; running = true; fails = 0; poll(); },
      stop: function () { running = false; if (timer) { T.clrT(timer); timer = null; } },
      /* E9.6-B: instantánea entregada por el simulador (mismo efecto que un sondeo exitoso, sin red). Solo para el simulador con reloj virtual. */
      inject: function (snap) {
        if (!snap || typeof snap !== 'object' || Array.isArray(snap)) return false;
        var prev = last; last = snap; lastAt = T.now(); fails = 0; ever = true;
        if (prev && snap.run === 1 && prev.run === 1 && snap.scan !== undefined && snap.scan === prev.scan) frozen++; else frozen = 0;
        emit(); return true;
      },
      pollNow: function () { if (timer) { T.clrT(timer); timer = null; } poll(); },
      onUpdate: function (f) { listeners.push(f); return function () { listeners = listeners.filter(function (x) { return x !== f; }); }; },
      snapshot: function () { return last; },
      status: function () {
        var now = T.now(), age = lastAt === null ? null : now - lastAt, state;
        if (!ever) state = fails >= o.lostAfter ? 'lost' : 'init';
        else if (age > o.staleMs) state = fails >= o.lostAfter ? 'lost' : 'stale';
        else state = 'ok';
        return { state: state, ageMs: age, lastGoodAt: lastAt, fails: fails, rttMs: rtt, inflight: inflight,
                 scanFrozen: frozen >= o.frozenPolls, seq: last ? last.seq : null };
      }
    };
    return api;
  }

  /* ───────────── Comandos ───────────── */
  var S = { REQUESTED: 'REQUESTED', PENDING: 'PENDING', ACCEPTED: 'ACCEPTED', CONFIRMED: 'CONFIRMED',
            REJECTED: 'REJECTED', TIMEOUT: 'TIMEOUT', UNCONFIRMED: 'UNCONFIRMED', BLOCKED: 'BLOCKED' };

  function createCommander(opts) {
    var T = defaults(opts), o = Object.assign({ confirmMs: 2000, requestTimeoutMs: 2000, heartbeatMs: 3000 }, opts || {});
    var api_ = o.api, reg = o.registry, link = o.link, log = o.onEvent || function () {};
    var mode = 'design', tok = 0, sessionTimer = null, idSeq = 0, active = {}, momentary = {}, history = [];
    var idBase = (Math.floor(T.now()) % 1000000) * 1000;
    function nextId() { idSeq = (idSeq + 1) % 1000; return idBase + idSeq; }
    function ev(type, tag, extra) { var e = Object.assign({ t: T.now(), type: type, tag: tag ? tag.name : null, tagId: tag ? tag.id : null }, extra || {}); log(e); return e; }
    function withTimeout(p, ms) {
      return new Promise(function (res, rej) {
        var h = T.setT(function () { rej(new Error('timeout')); }, ms);
        Promise.resolve(p).then(function (v) { T.clrT(h); res(v); }, function (e) { T.clrT(h); rej(e); });
      });
    }
    function blocked(tag, reason) { var rec = { state: S.BLOCKED, reason: reason, tagId: tag ? tag.id : null }; ev('cmd_blocked', tag, { reason: reason }); return Promise.resolve(rec); }
    function linkOk() { var s = link.status(); return s.state === 'ok'; }

    var self = {
      setMode: function (m) {
        if (['design', 'preview', 'operate'].indexOf(m) < 0) throw new Error('modo inválido');
        mode = m;
        if (m !== 'operate') self.releaseAll();
      },
      getMode: function () { return mode; },
      hasSession: function () { return tok !== 0; },
      /* Sesión de comandos (arm + latido). Sin sesión no se envía ningún comando. */
      arm: function (pin) {
        return withTimeout(api_.arm(pin), o.requestTimeoutMs).then(function (r) {
          if (r.status === 200 && r.body && r.body.ok && r.body.tok) { tok = r.body.tok; startHeartbeat(); ev('session_armed', null); return { ok: true }; }
          ev('session_denied', null, { reason: r.body && r.body.res }); return { ok: false, reason: (r.body && r.body.res) || 'error' };
        }, function () { ev('session_denied', null, { reason: 'timeout' }); return { ok: false, reason: 'timeout' }; });
      },
      disarm: function () {
        var t = tok; self.releaseAll(); lose('disarmed', true);
        return t ? withTimeout(api_.disarm(t), o.requestTimeoutMs).catch(function () {}) : Promise.resolve();
      },
      request: function (tagId, value, ropts) {
        ropts = ropts || {};
        var tag = reg.get(tagId);
        if (mode !== 'operate') return blocked(tag, 'mode');
        if (!tag || tag.perm !== 'RW' || !/^VC:\d+$/.test(tag.ref)) return blocked(tag, 'tag');   // E9.1-B: un setpoint (VS) no es un bit de comando
        if (value !== 0 && value !== 1 && value !== true && value !== false) return blocked(tag, 'value');
        var val = value ? 1 : 0;
        if (!linkOk()) return blocked(tag, 'link');
        if (!tok) return blocked(tag, 'not_armed');
        if (active[tag.id]) return blocked(tag, 'busy');
        if (tag.cmd && tag.cmd.critical && !ropts.confirmed) return blocked(tag, 'needs_confirm');
        var idx = parseInt(tag.ref.slice(3), 10);
        var ttl = ropts.ttl !== undefined ? ropts.ttl : 0;
        return send(tag, idx, val, ttl);
      },
      /* Setpoint numérico retenido (VS:n). Valor en unidades de ingeniería; se convierte a registro int32.
         Validación local (límites del TAG y de /api/v1/info.vs_lim) solo para evitar tráfico inútil:
         el firmware valida de nuevo y su límite es el único que vale. CONFIRMADO = valor leído de vuelta en snap.vs. */
      setpoint: function (tagId, value, ropts) {
        ropts = ropts || {};
        var tag = reg.get(tagId);
        if (mode !== 'operate') return blocked(tag, 'mode');
        if (!tag || tag.perm !== 'RW' || !/^VS:\d+$/.test(tag.ref)) return blocked(tag, 'tag');
        var conv = toRaw(value, tag);
        if (!conv.ok) return blocked(tag, 'value');
        var idx = parseInt(tag.ref.slice(3), 10);
        if (tag.limits) {
          if (tag.limits.lo !== undefined && value < tag.limits.lo) return blocked(tag, 'out_of_range');
          if (tag.limits.hi !== undefined && value > tag.limits.hi) return blocked(tag, 'out_of_range');
        }
        var inf = reg.getInfo && reg.getInfo(), lim = inf && inf.vs_lim && inf.vs_lim[idx];
        if (lim && (conv.raw < lim[0] || conv.raw > lim[1])) return blocked(tag, 'out_of_range');
        if (!linkOk()) return blocked(tag, 'link');
        if (!tok) return blocked(tag, 'not_armed');
        if (active[tag.id]) return blocked(tag, 'busy');
        if (tag.cmd && tag.cmd.critical && !ropts.confirmed) return blocked(tag, 'needs_confirm');
        return sendSet(tag, idx, conv.raw);
      },
      /* Pulsador momentáneo: renueva mientras se mantiene presionado; libera por TTL si el navegador desaparece. */
      press: function (tagId) {
        var tag = reg.get(tagId);
        if (mode !== 'operate') return blocked(tag, 'mode');
        if (!tag || tag.perm !== 'RW' || !/^VC:\d+$/.test(tag.ref)) return blocked(tag, 'tag');   // E9.1-B: un setpoint (VS) no es un bit de comando
        if (momentary[tag.id]) return blocked(tag, 'busy');
        var ttl = (tag.cmd && tag.cmd.ttl) || 1000, idx = parseInt(tag.ref.slice(3), 10);
        if (!linkOk()) return blocked(tag, 'link');
        if (!tok) return blocked(tag, 'not_armed');
        if (tag.cmd && tag.cmd.critical) return blocked(tag, 'needs_confirm');
        momentary[tag.id] = { timer: null, ttl: ttl };
        return send(tag, idx, 1, ttl).then(function (rec) {
          if (rec.state !== S.ACCEPTED && rec.state !== S.CONFIRMED && rec.state !== S.UNCONFIRMED) { delete momentary[tag.id]; return rec; }
          var m = momentary[tag.id]; if (!m) return rec;
          (function renew() {
            m.timer = T.setT(function () {
              if (!momentary[tag.id]) return;
              direct(tag, idx, 1, ttl).then(function (r) { if (r !== 'accepted' && r !== 'duplicate') { stopMomentary(tag.id); ev('cmd_lost', tag, { reason: r }); } else renew(); });
            }, Math.max(50, Math.floor(ttl / 2)));
          }());
          return rec;
        });
      },
      release: function (tagId) {
        var tag = reg.get(tagId), m = momentary[tagId]; if (!m || !tag) return Promise.resolve(null);
        stopMomentary(tagId);
        return direct(tag, parseInt(tag.ref.slice(3), 10), 0, 0).then(function (r) { ev('cmd_release', tag, { result: r }); return r; });
      },
      releaseAll: function () { Object.keys(momentary).forEach(function (id) { self.release(id); }); },
      history: function () { return history.slice(); },
      onSessionLost: null
    };

    function toRaw(eng, def) {
      if (typeof eng !== 'number' || !isFinite(eng)) return { ok: false };
      var r = def.raw, e = def.eng, v = eng;
      if (r && e) { if (e.max === e.min) return { ok: false }; v = r.min + (eng - e.min) * (r.max - r.min) / (e.max - e.min); }
      v = Math.round(v);
      return (isFinite(v) && v >= -2147483648 && v <= 2147483647) ? { ok: true, raw: v } : { ok: false };
    }
    function sendSet(tag, idx, raw) {
      var id = nextId(), rec = { id: id, tagId: tag.id, tag: tag.name, idx: idx, value: raw, state: S.REQUESTED, t0: T.now(), kind: 'set' };
      active[tag.id] = rec; ev('cmd_requested', tag, { value: raw });
      rec.state = S.PENDING;
      return withTimeout(api_.set({ tok: tok, id: id, idx: idx, val: raw }), o.requestTimeoutMs).then(function (r) {
        var b = r.body || {};
        if (r.status === 200 && b.ok) { rec.state = S.ACCEPTED; ev('cmd_accepted', tag, { value: raw }); return confirmSet(tag, rec); }
        rec.state = S.REJECTED; rec.reason = b.res || ('http_' + r.status); delete active[tag.id];
        if (b.res === 'not_armed' || b.res === 'bad_token' || b.res === 'plc_stopped') lose(b.res);
        ev('cmd_rejected', tag, { reason: rec.reason }); return record(rec);
      }, function () {
        rec.state = S.TIMEOUT; rec.reason = 'no_response'; delete active[tag.id];
        ev('cmd_timeout', tag, { note: 'resultado desconocido' }); return record(rec);
      });
    }
    function confirmSet(tag, rec) {
      return new Promise(function (resolve) {
        var idx = rec.idx, done = false, unsub, h;
        function end(state) { if (done) return; done = true; if (unsub) unsub(); T.clrT(h); rec.state = state; delete active[tag.id]; ev(state === S.CONFIRMED ? 'cmd_confirmed' : 'cmd_unconfirmed', tag, { value: rec.value }); resolve(record(rec)); }
        function check(snap) { if (snap && snap.vs && snap.vs[idx] === rec.value) end(S.CONFIRMED); }
        unsub = link.onUpdate(function (snap) { check(snap); });
        h = T.setT(function () { end(S.UNCONFIRMED); }, o.confirmMs);
        link.pollNow();
      });
    }
    function stopMomentary(id) { var m = momentary[id]; if (m && m.timer) T.clrT(m.timer); delete momentary[id]; }
    function record(rec) { history.push(rec); if (history.length > 200) history.shift(); return rec; }
    // Envío sin estado de ciclo (renovaciones y liberaciones)
    function direct(tag, idx, val, ttl) {
      if (!tok) return Promise.resolve('not_armed');
      return withTimeout(api_.cmd({ tok: tok, id: nextId(), idx: idx, val: val, ttl: ttl }), o.requestTimeoutMs)
        .then(function (r) { return (r.body && r.body.res) || 'error'; }, function () { return 'timeout'; });
    }
    function send(tag, idx, val, ttl) {
      var id = nextId(), rec = { id: id, tagId: tag.id, tag: tag.name, idx: idx, value: val, state: S.REQUESTED, t0: T.now() };
      active[tag.id] = rec; ev('cmd_requested', tag, { value: val });
      rec.state = S.PENDING;
      return withTimeout(api_.cmd({ tok: tok, id: id, idx: idx, val: val, ttl: ttl }), o.requestTimeoutMs).then(function (r) {
        var b = r.body || {};
        if (r.status === 200 && b.ok) { rec.state = S.ACCEPTED; ev('cmd_accepted', tag, { value: val }); return confirm(tag, rec); }
        rec.state = S.REJECTED; rec.reason = b.res || ('http_' + r.status); delete active[tag.id];
        if (b.res === 'not_armed' || b.res === 'bad_token' || b.res === 'plc_stopped') lose(b.res);
        ev('cmd_rejected', tag, { reason: rec.reason }); return record(rec);
      }, function () {
        rec.state = S.TIMEOUT; rec.reason = 'no_response'; delete active[tag.id];   // el PLC pudo o no aplicarlo: resultado desconocido
        ev('cmd_timeout', tag, { note: 'resultado desconocido' }); return record(rec);
      });
    }
    function confirm(tag, rec) {
      return new Promise(function (resolve) {
        var idx = rec.idx, done = false, unsub, h;
        function end(state) { if (done) return; done = true; if (unsub) unsub(); T.clrT(h); rec.state = state; delete active[tag.id]; ev(state === S.CONFIRMED ? 'cmd_confirmed' : 'cmd_unconfirmed', tag, { value: rec.value }); resolve(record(rec)); }
        function check(snap) { if (snap && snap.vc && snap.vc[idx] === rec.value) end(S.CONFIRMED); }
        unsub = link.onUpdate(function (snap) { check(snap); });
        h = T.setT(function () { end(S.UNCONFIRMED); }, o.confirmMs);
        link.pollNow();
      });
    }
    function startHeartbeat() {
      if (sessionTimer) T.clrT(sessionTimer);
      (function beat() {
        sessionTimer = T.setT(function () {
          if (!tok) return;
          withTimeout(api_.renew(tok), o.requestTimeoutMs).then(function (r) {
            if (r.status === 200 && r.body && r.body.ok) beat(); else lose((r.body && r.body.res) || 'error');
          }, function () { lose('heartbeat_timeout'); });
        }, o.heartbeatMs);
      }());
    }
    function lose(reason, silent) {
      if (sessionTimer) { T.clrT(sessionTimer); sessionTimer = null; }
      var had = tok !== 0; tok = 0;
      Object.keys(momentary).forEach(stopMomentary);
      if (had && !silent) { ev('session_lost', null, { reason: reason }); if (typeof self.onSessionLost === 'function') self.onSessionLost(reason); }
    }
    return self;
  }

  return { createLink: createLink, createCommander: createCommander, CMD_STATE: S };
}));
