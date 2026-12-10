/* PLC-CORE-MDE — Motor de alarmas SCADA (E9.3)
 *
 * Qué es: un motor de alarmas que corre en el NAVEGADOR y evalúa los TAGs que llegan por el enlace con el PLC. Solo evalúa mientras la
 * página está abierta y el enlace entrega datos GOOD. NO es un sistema de alarmas autónomo del PLC y NO es un sistema de seguridad.
 * Marcas de tiempo: reloj del navegador (origen 'browser'); el ESP32 no tiene RTC en este proyecto.
 *
 * Modelo (inspirado en el ciclo de vida de ISA-18.2/IEC 62682, sin pretender certificarlo):
 *   NORMAL → ACTIVE_UNACK → ACTIVE_ACK → NORMAL            (reconocida antes de normalizarse)
 *   NORMAL → ACTIVE_UNACK → RTN_UNACK → NORMAL             (volvió a normal sin reconocer: exige reconocimiento)
 *   superposiciones: SHELVED (silenciada con vencimiento y motivo) y DISABLED (fuera de servicio, con motivo).
 * Tipos: HH, H, L, LL (límites con histéresis), ON, OFF (booleano), BADQ (calidad del dato ≠ GOOD).
 * Retardos: onDelayMs (la condición debe sostenerse) y offDelayMs (la normalidad debe sostenerse).
 * Calidad: con dato no GOOD la condición NO se evalúa (ni dispara ni borra): el estado se retiene y la alarma se marca «sin dato».
 * Sin dependencias ni eval. UMD: navegador (window.ScadaAlarm) y Node.
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.ScadaAlarm = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var KINDS = ['HH', 'H', 'L', 'LL', 'ON', 'OFF', 'BADQ'];
  var PRIO = { 1: 'CRÍTICA', 2: 'ALTA', 3: 'MEDIA', 4: 'BAJA' };
  var LIM = { ALARMS: 64, EVENTS: 2000, NAME: 40, MSG: 96, DELAY: 3600000, SHELVE_MAX: 8 * 3600000, REASON: 80, USER: 24,
              CHATTER_N: 5, CHATTER_MS: 60000 };
  var ID_RE = /^A\d{4,}$/, TAGID_RE = /^T\d{4,}$/;
  var EV = { ACTIVE: 'ALM_ACTIVE', RTN: 'ALM_RTN', ACK: 'ALM_ACK', SHELVE: 'ALM_SHELVE', UNSHELVE: 'ALM_UNSHELVE', DISABLE: 'ALM_DISABLE', ENABLE: 'ALM_ENABLE',
             CHATTER: 'ALM_CHATTER', NODATA: 'ALM_NODATA', DATAOK: 'ALM_DATAOK', CONFIG: 'CONFIG', SYSTEM: 'SYSTEM' };

  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function str(s, max) { return typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, max) : ''; }

  function validateDef(d, hasTag) {
    var e = [];
    if (!d || typeof d !== 'object') return ['definición inválida'];
    if (typeof d.id !== 'string' || !ID_RE.test(d.id)) e.push('id inválido (A0001…)');
    if (typeof d.name !== 'string' || !d.name.length || d.name.length > LIM.NAME) e.push('nombre vacío o > ' + LIM.NAME);
    if (typeof d.tag !== 'string' || !TAGID_RE.test(d.tag)) e.push('tag inválido');
    else if (hasTag && !hasTag(d.tag)) e.push('el TAG ' + d.tag + ' no existe');
    if (KINDS.indexOf(d.kind) < 0) e.push('tipo inválido');
    var needs = d.kind === 'HH' || d.kind === 'H' || d.kind === 'L' || d.kind === 'LL';
    if (needs && !isNum(d.limit)) e.push('límite numérico requerido');
    if (needs && Math.abs(d.limit) > 1e9) e.push('límite fuera de rango');
    if (d.deadband !== undefined && !(isNum(d.deadband) && d.deadband >= 0 && d.deadband <= 1e9)) e.push('histéresis inválida (≥ 0)');
    ['onDelayMs', 'offDelayMs'].forEach(function (k) { if (d[k] !== undefined && !(Number.isInteger(d[k]) && d[k] >= 0 && d[k] <= LIM.DELAY)) e.push(k + ' fuera de 0–' + LIM.DELAY); });
    if (!(Number.isInteger(d.priority) && d.priority >= 1 && d.priority <= 4)) e.push('prioridad 1–4');
    if (d.msg !== undefined && (typeof d.msg !== 'string' || d.msg.length > LIM.MSG)) e.push('mensaje > ' + LIM.MSG);
    return e;
  }
  function clean(d) {
    return { id: d.id, name: str(d.name, LIM.NAME), tag: d.tag, kind: d.kind,
             limit: (d.kind === 'HH' || d.kind === 'H' || d.kind === 'L' || d.kind === 'LL') ? d.limit : null,
             deadband: isNum(d.deadband) ? d.deadband : 0, onDelayMs: d.onDelayMs | 0, offDelayMs: d.offDelayMs | 0,
             priority: d.priority, msg: str(d.msg || '', LIM.MSG), ackRequired: d.ackRequired !== false, enabled: d.enabled !== false };
  }

  function createEngine(opts) {
    opts = opts || {};
    var defs = [], rt = {}, events = [], seq = 0, lastNow = 0, lastM = null, civM = null, subs = [], hasTag = opts.hasTag || null, maxEvents = opts.maxEvents || LIM.EVENTS;
    var dropped = 0;

    /* Tiempo MONOTÓNICO para retardos y silenciados: no depende del reloj civil (que puede saltar). Si el llamador no lo da, se deriva acumulando solo avances positivos. */
    function mono(now, m) {
      if (isNum(m)) { if (lastM === null || m > lastM) lastM = m; }
      else if (lastM === null) lastM = now;
      else if (civM !== null && now > civM) lastM += now - civM;
      civM = now; return lastM;
    }
    function shelvedNow(r) { return !!r.shelvedUntil && (r.shelvedUntilM !== null && lastM !== null ? lastM < r.shelvedUntilM : r.shelvedUntil > lastNow); }
    function clock(now) { if (!isNum(now)) now = lastNow; if (now < lastNow) now = lastNow; lastNow = now; return now; }   // nunca retrocede
    function newRt() { return { active: false, acked: true, rtn: false, pend: null, shelvedUntil: 0, shelvedUntilM: null, shelveReason: '', disabledReason: '', tOn: 0, tAck: 0, tRtn: 0,
                                count: 0, acts: [], chatter: false, dq: 'GOOD', lastV: null, restored: false, ackBy: '', onV: null }; }
    function find(id) { for (var i = 0; i < defs.length; i++) if (defs[i].id === id) return defs[i]; return null; }
    function emit(type, d, now, x) {
      x = x || {};
      var ev = { seq: ++seq, t: now, type: type, alarm: d ? d.id : '', name: d ? d.name : '', tag: d ? d.tag : '', prio: d ? d.priority : 0,
                 v: x.v === undefined ? null : x.v, limit: d && d.limit !== undefined ? d.limit : null, user: x.user ? str(x.user, LIM.USER) : '', reason: x.reason ? str(x.reason, LIM.REASON) : '',
                 msg: x.msg ? str(x.msg, LIM.MSG) : (d ? d.msg : ''), q: x.q || '', src: 'browser' };
      if (x.unobserved) ev.unobserved = true;        // la transición ocurrió en un instante desconocido (p. ej. con la página cerrada): no se conoce la hora real del cambio
      events.push(ev); if (events.length > maxEvents) { events.splice(0, events.length - maxEvents); dropped++; }
      subs.forEach(function (f) { try { f(ev); } catch (e) { /* un suscriptor defectuoso no detiene el motor */ } });
      return ev;
    }
    function stateOf(d) {
      var r = rt[d.id];
      if (r.disabledReason) return 'DISABLED';
      if (shelvedNow(r)) return 'SHELVED';
      if (r.active) return r.acked ? 'ACTIVE_ACK' : 'ACTIVE_UNACK';
      return r.rtn ? 'RTN_UNACK' : 'NORMAL';
    }
    function toActive(d, r, now, v, q, unobs) {
      var again = r.rtn; r.active = true; r.rtn = false; r.acked = !d.ackRequired; r.tOn = now; r.onV = v; r.count++; r.pend = null;
      r.acts.push(now); while (r.acts.length && now - r.acts[0] > LIM.CHATTER_MS) r.acts.shift();
      var adopt = r.adoptAck; r.adoptAck = null;
      emit(EV.ACTIVE, d, now, { v: v, q: q, reason: again ? 'reactivada sin reconocer el retorno' : (unobs ? 'condición presente al reabrir (inicio no observado); retardo contado desde la reapertura' : ''), unobserved: unobs });
      if (!d.ackRequired) emit(EV.ACK, d, now, { v: v, reason: 'sin reconocimiento requerido' });
      else if (adopt && lastM !== null && lastM <= adopt.until) { r.acked = true; r.tAck = adopt.tAck; r.ackBy = adopt.ackBy; emit(EV.ACK, d, now, { user: adopt.ackBy, v: v, reason: 'reconocida en otra pestaña' }); }
      if (r.acts.length >= LIM.CHATTER_N && !r.chatter) { r.chatter = true; emit(EV.CHATTER, d, now, { v: v, reason: r.acts.length + ' activaciones en ' + LIM.CHATTER_MS / 1000 + ' s' }); }
    }
    function toNormal(d, r, now, v, q, why, unobs) {
      r.active = false; r.pend = null; r.adoptAck = null; r.tRtn = now; r.rtn = d.ackRequired && !r.acked;
      emit(EV.RTN, d, now, { v: v, q: q, reason: why || (unobs ? 'retornó a normal mientras la página estaba cerrada o durante el retardo (instante desconocido)' : ''), unobserved: unobs });
      while (r.acts.length && now - r.acts[0] > LIM.CHATTER_MS) r.acts.shift();
      if (r.chatter && r.acts.length < LIM.CHATTER_N) r.chatter = false;
    }

    var api = {
      LIM: LIM, KINDS: KINDS, PRIO: PRIO, EV: EV,
      onEvent: function (f) { subs.push(f); return function () { subs = subs.filter(function (x) { return x !== f; }); }; },
      setHasTag: function (f) { hasTag = f; },
      add: function (d) {
        if (defs.length >= LIM.ALARMS) throw new Error('máximo de alarmas: ' + LIM.ALARMS);
        if (d && d.id === undefined) { var n = 1; while (find('A' + ('0000' + n).slice(-4))) n++; d = Object.assign({}, d, { id: 'A' + ('0000' + n).slice(-4) }); }
        var e = validateDef(d, hasTag); if (find(d && d.id)) e.push('id repetido');
        if (e.length) throw new Error(e.join('; '));
        var c = clean(d); defs.push(c); rt[c.id] = newRt();
        emit(EV.CONFIG, c, lastNow, { reason: 'alarma agregada' }); return c.id;
      },
      update: function (id, patch) {
        var d = find(id); if (!d) throw new Error('alarma inexistente: ' + id);
        if (patch && 'id' in patch && patch.id !== id) throw new Error('el id es inmutable');
        var m = Object.assign({}, d, patch, { id: id }), e = validateDef(m, hasTag); if (e.length) throw new Error(e.join('; '));
        var c = clean(m); defs[defs.indexOf(d)] = c;
        var r = rt[id]; if (r) { r.pend = null; if (!c.ackRequired && r.rtn) r.rtn = false; if (!c.ackRequired && r.active && !r.acked) r.acked = true; }
        emit(EV.CONFIG, c, lastNow, { reason: 'alarma modificada' }); return c;
      },
      remove: function (id) { var d = find(id); if (!d) return false; defs.splice(defs.indexOf(d), 1); delete rt[id]; emit(EV.CONFIG, d, lastNow, { reason: 'alarma eliminada' }); return true; },
      get: function (id) { return find(id); },
      list: function () { return defs.slice(); },
      toJSON: function () { return { version: 1, alarms: defs.map(function (d) { return JSON.parse(JSON.stringify(d)); }) }; },
      load: function (obj) {                                   // transaccional
        if (!obj || obj.version !== 1 || !Array.isArray(obj.alarms)) throw new Error('formato de alarmas inválido');
        if (obj.alarms.length > LIM.ALARMS) throw new Error('demasiadas alarmas');
        var tmp = createEngine({ hasTag: hasTag }); obj.alarms.forEach(function (d, i) { try { tmp.add(d); } catch (e) { throw new Error('alarma #' + (i + 1) + ': ' + e.message); } });
        defs = tmp.list(); rt = {}; defs.forEach(function (d) { rt[d.id] = newRt(); });
      },
      /* Evalúa todas las alarmas. ev: {tagId:{value,quality}} (salida de registry.evaluate). */
      step: function (ev, now, m) {
        now = clock(now); var tm = mono(now, m);
        defs.forEach(function (d) {
          var r = rt[d.id], e = ev && ev[d.tag], q = e ? e.quality : 'UNAVAILABLE', v = e ? e.value : null;
          if (r.shelvedUntil && r.shelvedUntilM === null) {      // silenciada restaurada: se pasa a tiempo monotónico con el tiempo restante (acotado)
            var rem = r.shelvedUntil - now; if (rem > 0) r.shelvedUntilM = tm + Math.min(rem, LIM.SHELVE_MAX); else r.shelvedUntilM = tm;
          }
          if (r.shelvedUntil && r.shelvedUntilM !== null && tm >= r.shelvedUntilM) {      // vencimiento de la silenciada (tiempo monotónico)
            r.shelvedUntil = 0; r.shelvedUntilM = null; r.shelveReason = ''; if (r.active) r.acked = !d.ackRequired;
            emit(EV.UNSHELVE, d, now, { reason: 'vencimiento', v: v });
          }
          if (r.disabledReason || !d.enabled) return;
          var prevDq = r.dq; r.dq = q; r.lastV = v;
          if (q !== 'GOOD' && d.kind !== 'BADQ') {              // sin dato confiable: no se evalúa, se retiene el estado
            r.pend = null; if (prevDq === 'GOOD') emit(EV.NODATA, d, now, { q: q, reason: 'dato ' + q + ': alarma sin evaluar' }); return;
          }
          if (prevDq !== 'GOOD' && q === 'GOOD' && d.kind !== 'BADQ') emit(EV.DATAOK, d, now, { v: v, q: q, reason: 'dato recuperado' });
          var want;
          if (d.kind === 'BADQ') want = q !== 'GOOD';
          else if (d.kind === 'ON' || d.kind === 'OFF') want = d.kind === 'ON' ? !!v : !v;
          else {
            var up = d.kind === 'HH' || d.kind === 'H';
            if (!r.active) want = up ? v >= d.limit : v <= d.limit;
            else want = up ? !(v < d.limit - d.deadband) : !(v > d.limit + d.deadband);   // histéresis: sigue activa hasta cruzar limit∓deadband
          }
          var unobs = r.restored; r.restored = false;            // primera evaluación válida tras reabrir: los retardos se cuentan desde ESTA observación (no se omiten) y la transición se marca como no observada
          if (want === r.active) { r.pend = null; return; }
          var delay = want ? d.onDelayMs : d.offDelayMs;
          if (!r.pend || r.pend.to !== want) r.pend = { to: want, since: tm, unobs: !!unobs };
          else if (unobs) r.pend.unobs = true;
          if (tm - r.pend.since >= delay) { var u = r.pend.unobs; if (want) toActive(d, r, now, v, q, u); else toNormal(d, r, now, v, q, '', u); }
        });
      },
      ack: function (id, user, now) {
        now = clock(now); var d = find(id), r = d && rt[id]; if (!r || r.disabledReason) return false;
        if (r.active && !r.acked) { r.acked = true; r.tAck = now; r.ackBy = str(user || '', LIM.USER); emit(EV.ACK, d, now, { user: user, v: r.lastV }); return true; }
        if (!r.active && r.rtn) { r.rtn = false; r.tAck = now; r.ackBy = str(user || '', LIM.USER); emit(EV.ACK, d, now, { user: user, reason: 'retorno a normal reconocido' }); return true; }
        return false;
      },
      ackAll: function (user, now, maxPrio) { var n = 0; defs.forEach(function (d) { if ((!maxPrio || d.priority <= maxPrio) && api.ack(d.id, user, now)) n++; }); return n; },
      shelve: function (id, ms, reason, user, now) {
        now = clock(now); var d = find(id), r = d && rt[id];
        if (!r) throw new Error('alarma inexistente'); if (!reason || !String(reason).trim()) throw new Error('el motivo es obligatorio');
        if (!(Number.isInteger(ms) && ms >= 1000 && ms <= LIM.SHELVE_MAX)) throw new Error('duración de 1 s a 8 h');
        r.shelvedUntil = now + ms; r.shelvedUntilM = (lastM === null ? now : lastM) + ms; r.shelveReason = str(reason, LIM.REASON); emit(EV.SHELVE, d, now, { reason: reason, user: user, v: r.lastV }); return true;
      },
      unshelve: function (id, user, now) { now = clock(now); var d = find(id), r = d && rt[id]; if (!r || !r.shelvedUntil) return false; r.shelvedUntil = 0; r.shelvedUntilM = null; r.shelveReason = ''; if (r.active) r.acked = !d.ackRequired; emit(EV.UNSHELVE, d, now, { user: user, reason: 'manual' }); return true; },
      disable: function (id, reason, user, now) {
        now = clock(now); var d = find(id), r = d && rt[id]; if (!r) throw new Error('alarma inexistente'); if (!reason || !String(reason).trim()) throw new Error('el motivo es obligatorio');
        r.disabledReason = str(reason, LIM.REASON); r.active = false; r.rtn = false; r.pend = null; emit(EV.DISABLE, d, now, { reason: reason, user: user }); return true;
      },
      enable: function (id, user, now) { now = clock(now); var d = find(id), r = d && rt[id]; if (!r || !r.disabledReason) return false; r.disabledReason = ''; r.dq = 'GOOD'; emit(EV.ENABLE, d, now, { user: user }); return true; },
      state: function (id) { var d = find(id); return d ? stateOf(d) : null; },
      /* Vista para la interfaz: una fila por alarma */
      snapshot: function (now) {
        now = isNum(now) ? Math.max(now, lastNow) : lastNow; var prev = lastNow; lastNow = now;
        var rows = defs.map(function (d) {
          var r = rt[d.id];
          return { id: d.id, name: d.name, tag: d.tag, kind: d.kind, limit: d.limit, deadband: d.deadband, prio: d.priority, prioName: PRIO[d.priority], msg: d.msg, state: stateOf(d),
                   enabled: d.enabled && !r.disabledReason, shelved: shelvedNow(r), shelvedUntil: r.shelvedUntil, shelveReason: r.shelveReason, disabledReason: r.disabledReason,
                   active: r.active, unack: (r.active && !r.acked) || (!r.active && r.rtn), tOn: r.tOn, tRtn: r.tRtn, tAck: r.tAck, ackBy: r.ackBy, count: r.count, chatter: r.chatter,
                   dq: r.dq, noData: r.dq !== 'GOOD' && d.kind !== 'BADQ' && d.enabled && !r.disabledReason, value: r.lastV, onValue: r.onV, pending: !!r.pend };
        });
        lastNow = prev; return rows;
      },
      summary: function (now) {
        var rows = api.snapshot(now), s = { total: rows.length, active: 0, unack: 0, rtnUnack: 0, shelved: 0, disabled: 0, noData: 0, chatter: 0, byPrio: { 1: { active: 0, unack: 0 }, 2: { active: 0, unack: 0 }, 3: { active: 0, unack: 0 }, 4: { active: 0, unack: 0 } }, top: 0, flash: false };
        rows.forEach(function (r) {
          if (r.state === 'DISABLED') { s.disabled++; return; }
          if (r.noData) s.noData++; if (r.chatter) s.chatter++;
          if (r.state === 'SHELVED') { s.shelved++; return; }
          if (r.active) { s.active++; s.byPrio[r.prio].active++; if (!s.top || r.prio < s.top) s.top = r.prio; }
          if (r.unack) { s.unack++; s.byPrio[r.prio].unack++; if (r.state === 'RTN_UNACK') s.rtnUnack++; }
        });
        s.flash = s.unack > 0; return s;
      },
      events: function (filter) {
        var f = filter || {}, out = events.filter(function (e) { return (!f.type || e.type === f.type) && (!f.alarm || e.alarm === f.alarm) && (!f.prio || e.prio === f.prio) && (!f.since || e.t >= f.since); });
        return f.limit ? out.slice(-f.limit) : out.slice();
      },
      eventCount: function () { return events.length; }, eventsDropped: function () { return dropped; },
      log: function (type, reason, now, user) { return emit(type || EV.SYSTEM, null, clock(now), { reason: reason, user: user }); },
      seedEvents: function (list, lastSeq) { events = (list || []).slice(-maxEvents); if (lastSeq > seq) seq = lastSeq; },
      /* Persistencia del estado de ciclo de vida (para reabrir la página). Es el estado conocido AL CERRAR, no una adquisición. */
      exportState: function () {
        var o = { version: 1, savedAt: lastNow, alarms: {} };
        defs.forEach(function (d) { var r = rt[d.id]; o.alarms[d.id] = { active: r.active, acked: r.acked, rtn: r.rtn, shelvedUntil: r.shelvedUntil, shelveReason: r.shelveReason, disabledReason: r.disabledReason, tOn: r.tOn, tAck: r.tAck, tRtn: r.tRtn, count: r.count, ackBy: r.ackBy, onV: r.onV }; });
        return o;
      },
      /* Fusiona el estado persistido por OTRA pestaña (escritora anterior) sin pisar lo observado aquí: reconocimientos y silenciados posteriores a la activación. */
      mergeState: function (o, now) {
        if (!o || o.version !== 1 || !o.alarms || typeof o.alarms !== 'object') return 0; var n = 0; now = clock(now);
        defs.forEach(function (d) {
          var s = Object.prototype.hasOwnProperty.call(o.alarms, d.id) ? o.alarms[d.id] : null, r = rt[d.id]; if (!s || typeof s !== 'object') return;
          if (s.active && s.acked && isNum(s.tAck) && isNum(s.tOn) && s.tAck >= s.tOn) {
            if (r.active && !r.acked) { r.acked = true; r.tAck = s.tAck; r.ackBy = str(s.ackBy, LIM.USER); emit(EV.ACK, d, now, { user: r.ackBy, v: r.lastV, reason: 'reconocida en otra pestaña' }); n++; }
            else if (!r.active) { r.adoptAck = { tAck: s.tAck, ackBy: str(s.ackBy, LIM.USER), until: (lastM === null ? now : lastM) + 10000 }; n++; }      // aún no se activó aquí: se adopta si se activa en los próximos 10 s (tiempo monotónico)
          }
          if (!shelvedNow(r) && isNum(s.shelvedUntil) && s.shelvedUntil > now && !r.disabledReason) { r.shelvedUntil = s.shelvedUntil; r.shelvedUntilM = null; r.shelveReason = str(s.shelveReason, LIM.REASON); n++; }
          if (!r.disabledReason && s.disabledReason) { r.disabledReason = str(s.disabledReason, LIM.REASON); r.active = false; r.rtn = false; r.pend = null; n++; }
        });
        return n;
      },
      importState: function (o) {
        if (!o || o.version !== 1 || !o.alarms || typeof o.alarms !== 'object') return 0; var n = 0;
        defs.forEach(function (d) {
          var s = Object.prototype.hasOwnProperty.call(o.alarms, d.id) ? o.alarms[d.id] : null, r = rt[d.id]; if (!s || typeof s !== 'object') return;
          r.active = !!s.active; r.acked = s.acked !== false; r.rtn = !!s.rtn && !s.active; r.shelvedUntil = isNum(s.shelvedUntil) ? s.shelvedUntil : 0; r.shelvedUntilM = null; r.shelveReason = str(s.shelveReason, LIM.REASON);
          r.disabledReason = str(s.disabledReason, LIM.REASON); r.tOn = isNum(s.tOn) ? s.tOn : 0; r.tAck = isNum(s.tAck) ? s.tAck : 0; r.tRtn = isNum(s.tRtn) ? s.tRtn : 0;
          r.count = Number.isInteger(s.count) && s.count >= 0 ? s.count : 0; r.ackBy = str(s.ackBy, LIM.USER); r.onV = isNum(s.onV) ? s.onV : null; r.restored = true; n++;
        });
        return n;
      }
    };
    return api;
  }

  return { KINDS: KINDS, PRIO: PRIO, LIM: LIM, EV: EV, validateDef: validateDef, createEngine: createEngine };
}));
