/* PLC-CORE-MDE — Supervisor SCADA (E9.3): une enlace, TAGs, alarmas e historiador en el NAVEGADOR.
 *
 * Distingue tres cosas que NO deben confundirse (se muestran por separado en la interfaz):
 *   · ENLACE   conectividad con el PLC (respuesta HTTP reciente);
 *   · SCAN     si el PLC está ejecutando su ciclo (RUN/STOP) y si el contador de scan avanza;
 *   · DATOS    calidad de los valores de los TAGs (GOOD/UNCERTAIN/STALE/BAD/UNAVAILABLE).
 * Todo lo que se registra aquí lo adquiere ESTE navegador mientras la página está abierta. No hay adquisición autónoma del PLC.
 * Las alarmas se reconocen LOCALMENTE (no hay sincronización entre clientes ni autenticación de operador).
 * UMD: navegador (window.ScadaSup) y Node (pruebas con relojes y respaldos inyectados).
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory(require('./scada_alarm.js'), require('./scada_hist.js'), require('./scada_diag.js'), require('./scada_diag_kb.js'));
  else root.ScadaSup = factory(root.ScadaAlarm, root.ScadaHist, root.ScadaDiag, root.ScadaDiagKb);
}(typeof self !== 'undefined' ? self : this, function (AL, HI, DG, KB) {
  'use strict';

  var LS_KEY = 'plc-core-mde.sup.v1';
  function create(o) {
    o = o || {};
    var registry = o.registry, link = o.link, now = o.now || Date.now, tickMs = o.tickMs || 500;
    var perf = o.perf || (typeof performance !== 'undefined' && performance && performance.now ? function () { return performance.now(); } : null);
    var alarms = AL.createEngine({ hasTag: function (id) { return !!(registry && registry.get(id)); } });
    var ls = o.storage === undefined ? (function () { try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch (e) { return null; } })() : o.storage;
    /* Exclusión de escritura entre pestañas (E9.5 §2): TOKENS DE PROPIEDAD con generación creciente (fencing) en IndexedDB. La comprobación del token y la escritura ocurren en la MISMA
       transacción, de modo que una pestaña que perdió la propiedad (suspendida, expulsada, con un token viejo) NO puede modificar datos persistentes, aunque se crea escritora.
       Web Locks (solo en contextos seguros; NO en http://192.168.4.1) es opcional: elige a la escritora, pero la garantía la da el token. Sin respaldo compartido → memoria sola. */
    var beRaw = o.backend ? (o.backend.claim ? o.backend.claim() : o.backend) : (o.useIdb !== false && typeof indexedDB !== 'undefined' ? HI.IdbBackend(o.dbName) : undefined);
    var fenceCap = !!(beRaw && beRaw.fenceCapable);
    var locksApi = o.locks !== undefined ? o.locks : (o.useLocks !== false && typeof navigator !== 'undefined' && navigator.locks && navigator.locks.request ? navigator.locks : null);
    var coordMode = !beRaw || !fenceCap ? 'none' : (locksApi ? 'weblocks' : 'fence');
    var token = null;
    var diag = DG.createDiag({ kb: KB.get, perf: perf });      // E9.4: diagnóstico experto (solo supervisa; jamás escribe al PLC)
    var diagSig = '', lastJumps = 0, lastInfo = null;
    var hist = HI.createHistorian({ backend: beRaw, now: now, cfg: o.cfg });
    var timer = null, started = false, lastEv = {}, lastStatus = null, listeners = [], dirtyCfg = false, dirtyState = false, lastStateSave = 0, lastReload = 0, lastLink = '', lastFrozen = false, lastRun = null, lockRelease = null, role = 'single', errors = [], lockHeld = false;
    var evSeqSaved = 0;
    var LOCK_NAME = 'plc-core-mde-historian-writer', LEASE_KEY = 'plc-core-mde.sup.writer', JUMP_MS = 2000;
    var myId = o.tabId || (Math.random().toString(36).slice(2, 10) + Date.now().toString(36)), leaseSeen = { key: '', atM: null }, lastRenewM = null, lastPollM = null, lastSync = null, acquiring = false, lastPrune = null, renewing = false, fenceLosses = 0;
    var leaseTtl = o.leaseTtlMs || 4000, leaseRenew = o.leaseRenewMs || 1000, leaseVerify = o.leaseVerifyMs || 120, pollMs = o.pollMs || 2000, pruneEveryMs = o.pruneEveryMs || 60000;
    var NOTES = { weblocks: 'Web Locks + tokens de propiedad en IndexedDB (la garantía la da el token: una pestaña sin propiedad no puede escribir)', fence: 'tokens de propiedad en IndexedDB (lease con fencing; sin Web Locks, p. ej. http://192.168.4.1): una pestaña sin propiedad no puede escribir', none: 'MODO DEGRADADO: sin respaldo compartido con exclusión; el historial se guarda SOLO EN MEMORIA y no se escribe nada persistente' };
    var coordNote = NOTES[coordMode];
    /* Reloj: marcas civiles (Date) separadas del tiempo monotónico (performance.now) usado en retardos e intervalos. */
    var clk = { lastC: null, lastM: null, skew: 0, lastT: 0 };
    function clockStep(tExplicit) {
      var c = tExplicit === undefined ? now() : tExplicit, m;
      if (perf) m = perf(); else m = clk.lastM === null ? c : clk.lastM + (clk.lastC !== null && c > clk.lastC ? c - clk.lastC : 0);
      if (clk.lastC !== null) {
        var dC = c - clk.lastC, dM = m - clk.lastM, j = dC - dM;
        if (Math.abs(j) > JUMP_MS) {
          if (j < 0) clk.skew += -j;                             // retroceso: la línea de tiempo del historial no retrocede (se conserva la continuidad)
          hist.noteClockJump(j);
          alarms.log('SYSTEM', j < 0 ? 'el reloj del navegador RETROCEDIÓ ' + Math.round(-j / 1000) + ' s: las marcas continúan sin retroceder (desplazadas)' : 'el reloj del navegador ADELANTÓ ' + Math.round(j / 1000) + ' s sin transcurrir ese tiempo: se marca un hueco', c + clk.skew);
        }
      }
      clk.lastC = c; clk.lastM = m; var t = Math.max(c + clk.skew, clk.lastT); clk.lastT = t; return { t: t, m: m };
    }

    function notify() { listeners.forEach(function (f) { try { f(); } catch (e) { /* */ } }); }
    function err(m) { errors.push(m); if (errors.length > 20) errors.shift(); }
    alarms.onEvent(function (e) { hist.logEvent(e); if (e.type === 'CONFIG') dirtyCfg = true; dirtyState = true; notify(); });
    hist.onChange(function () { dirtyCfg = true; notify(); });

    function dataSummary(ev) {
      var c = { GOOD: 0, UNCERTAIN: 0, STALE: 0, BAD: 0, UNAVAILABLE: 0 }, n = 0; Object.keys(ev || {}).forEach(function (k) { var q = ev[k].quality;
        if ((q === 'UNAVAILABLE' || q === 'BAD') && registry) { var td = registry.get(k); if (td && /^(PD|MV)\d$/.test(td.name || '')) return; }   /* RC3: recursos OPCIONALES integrados (duty de un canal digital, variable de modelo ausente) no cuentan como «sin dato» del proceso */
        if (c[q] !== undefined) { c[q]++; n++; } });
      var worst = c.BAD ? 'BAD' : c.UNAVAILABLE ? 'UNAVAILABLE' : c.STALE ? 'STALE' : c.UNCERTAIN ? 'UNCERTAIN' : n ? 'GOOD' : 'UNAVAILABLE';
      return { counts: c, total: n, worst: worst };
    }
    function statusOf(ev, st, snap) {
      st = st || { state: 'init' };
      var linkOk = st.state === 'ok', run = snap && st.state !== 'lost' && st.state !== 'init' ? (snap.run ? 1 : 0) : null;
      var scan = run === null ? 'DESCONOCIDO' : st.scanFrozen ? 'CONGELADO' : run ? 'EN EJECUCIÓN' : 'DETENIDO';
      return { link: { state: st.state, label: { ok: 'ENLACE OK', init: 'CONECTANDO', stale: 'DATOS VIEJOS', lost: 'SIN ENLACE' }[st.state] || st.state, rttMs: st.rttMs === undefined ? null : st.rttMs, fails: st.fails || 0, ok: linkOk },
               scan: { state: scan, run: run, frozen: !!st.scanFrozen }, data: dataSummary(ev) };
    }

    /* ── coordinación de la escritura entre pestañas ── */
    function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
    function nowM() { return perf ? perf() : now(); }
    function lockAttempt(ifAvailable, steal) {          // → Promise<bool> (true = esta pestaña ya posee el bloqueo)
      return new Promise(function (res) {
        var done = false; function fin(v) { if (!done) { done = true; res(v); } }
        var opt = steal ? { steal: true } : { ifAvailable: !!ifAvailable };
        try {
          locksApi.request(LOCK_NAME, opt, function (lock) {
            if (!lock) { fin(false); return undefined; }
            lockHeld = true; fin(true); return new Promise(function (rel) { lockRelease = function () { lockHeld = false; rel(); }; });
          }).catch(function () { if (done && lockHeld) { lockHeld = false; lockRelease = null; loseOwnership('otra pestaña tomó el bloqueo de escritura'); } else fin(false); });
        } catch (e) { fin(false); }
        setTimeout(function () { fin(false); }, 3000);          // nunca bloquea el arranque
      });
    }
    function bk() { return hist.backend(); }
    function adopt(tk) { token = tk; bk().setFence(tk, coordMode !== 'none'); return !!tk; }   // sin token, la exclusión SIGUE activa: toda escritura se rechaza
    /* Intenta tomar la propiedad. force=true (el usuario, o quien ya tiene Web Locks): sin condición; si no, compara-y-cambia contra lo observado. */
    function tryAcquire(force) {
      var b = bk();
      if (force) return b.fenceAcquire(myId, undefined).then(adopt);
      return b.fenceRead().then(function (cur) { return b.fenceAcquire(myId, cur ? cur : null).then(adopt); });
    }
    function observe(mm) {                                   // ¿la dueña dejó de renovar durante el TTL? (reloj MONOTÓNICO propio; sin reloj civil)
      return bk().fenceRead().then(function (cur) {
        if (!cur || cur.owner === null) return { free: true, cur: cur };
        var k = cur.gen + ':' + cur.owner + ':' + cur.n;
        if (k !== leaseSeen.key) { leaseSeen = { key: k, atM: mm }; return { free: false, stale: false, cur: cur }; }
        return { free: false, stale: mm - leaseSeen.atM > leaseTtl, cur: cur };
      });
    }
    function acquireInitial() {
      if (coordMode === 'none') return Promise.resolve(true);          // memoria sola: no hay nada compartido que proteger
      var opened = bk().open ? bk().open() : Promise.resolve({ ok: true });
      return opened.then(function (r) {
        if (r && r.ok === false) { coordMode = 'none'; coordNote = NOTES.none; return true; }
        if (coordMode === 'weblocks') { var tries = 0; var go = function () { tries++; return lockAttempt(true).then(function (ok) { if (ok || tries >= 8) return ok; return sleep(150).then(go); }); }; return go().then(function (ok) { return ok ? tryAcquire(true) : false; }); }   // tras recargar, el bloqueo de la página anterior tarda unos ms en liberarse
        return observe(nowM()).then(function (r2) { return r2.free ? tryAcquire(false) : false; });
      });
    }
    function promote(why) {
      role = 'writer'; var t = clk.lastT || now();
      return hist.promote(t).then(function () { return applyPersisted(t); }).then(function () { alarms.log('SYSTEM', 'esta pestaña pasó a ser ESCRITORA (' + why + ')', t); notify(); });
    }
    /* Pestañas lectoras / nueva escritora: adopta la configuración y los reconocimientos persistidos por la escritora (sin pisar lo observado aquí). */
    function applyPersisted(t) {
      var b = hist.backend();
      return b.getMeta('cfg').then(function (cfg) {
        if (cfg && cfg.version === 1) {
          var cur = JSON.stringify({ a: alarms.toJSON(), s: hist.config().series, d: diag.toJSON() }), nw = JSON.stringify({ a: cfg.alarms, s: (cfg.hist || { series: [] }).series, d: cfg.diag || diag.toJSON() });
          if (cur !== nw) { try { alarms.setHasTag(null); alarms.load(cfg.alarms); hist.setConfig(cfg.hist || { series: [] }); diag.load(cfg.diag || null); } catch (e) { err('configuración persistida inválida: ' + e.message); } finally { alarms.setHasTag(function (id) { return !!(registry && registry.get(id)); }); } }
        }
        return b.getMeta('alarmState');
      }).then(function (st) { if (st) alarms.mergeState(st, t); });
    }
    /* Pérdida de la propiedad (token vencido o sustituido, bloqueo robado, renovación rechazada): se deja de escribir YA. Lo pendiente se descarta (otra pestaña es dueña). */
    function loseOwnership(why) {
      if (role !== 'writer') return; role = 'reader'; lastPollM = nowM(); fenceLosses++;
      var dropped = hist.discardPending(); adopt(null); hist.setWriter(false);
      if (lockRelease) { try { lockRelease(); } catch (e) { /* */ } lockRelease = null; }
      alarms.log('SYSTEM', 'esta pestaña pasó a ser LECTORA (' + why + (dropped ? '; se descartaron ' + dropped + ' registros pendientes' : '') + ')', clk.lastT || now()); notify();
    }
    bk().onFenceLost && bk().onFenceLost(function () { loseOwnership('una escritura fue rechazada: la propiedad pasó a otra pestaña'); });
    function pollTakeover(mm) {
      if (coordMode === 'none') return;
      acquiring = true;
      var p = coordMode === 'weblocks' ? lockAttempt(true).then(function (ok) { return ok ? tryAcquire(true) : false; })
        : observe(mm).then(function (r) { if (r.free) return tryAcquire(false); if (!r.stale) return false; return bk().fenceAcquire(myId, r.cur).then(adopt); });
      p.then(function (ok) { return ok ? promote('la escritora anterior cerró o dejó de responder') : null; }).then(function () { acquiring = false; }, function () { acquiring = false; });
    }
    function releaseWriter() {
      if (lockRelease) { try { lockRelease(); } catch (e) { /* */ } lockRelease = null; }
      var t = token; if (!t) return Promise.resolve();
      adopt(null); return bk().fenceRelease(t).then(null, function () { /* queda vencida por falta de renovación */ });
    }
    var READER_MSG = 'Esta pestaña es LECTORA: solo la pestaña escritora modifica alarmas y configuración (use «Tomar el control»).';
    function guard(obj, names) {
      var g = {}; Object.keys(obj).forEach(function (k) {
        var f = obj[k]; g[k] = (typeof f === 'function' && names.indexOf(k) >= 0) ? function () { if (role === 'reader') throw new Error(READER_MSG); return f.apply(obj, arguments); } : f;
      }); return g;
    }

    var api = {
      alarms: guard(alarms, ['add', 'update', 'remove', 'load', 'ack', 'ackAll', 'shelve', 'unshelve', 'disable', 'enable', 'importState', 'mergeState']),
      hist: guard(hist, ['setConfig', 'addSeries', 'removeSeries', 'clear']),
      diag: (function () {
        var g = guard(diag, ['add', 'update', 'remove', 'setEnabled', 'importText', 'load', 'clearHistory']);
        ['add', 'update', 'remove', 'setEnabled', 'importText', 'load', 'clearHistory'].forEach(function (k) { var f = g[k]; g[k] = function () { var r = f.apply(g, arguments); dirtyCfg = true; dirtyState = true; notify(); return r; }; });
        return g;
      }()),
      coordination: function () { return { mode: coordMode, role: role, note: coordNote, degraded: coordMode === 'none', fenced: coordMode !== 'none', gen: token ? token.gen : null, losses: fenceLosses, id: myId }; },
      takeOver: function () {
        if (role === 'writer' || coordMode === 'none') return Promise.resolve(role === 'writer');
        acquiring = true;
        var p = coordMode === 'weblocks' ? lockAttempt(false, true).then(function (ok) { return ok ? tryAcquire(true) : false; }) : bk().open().then(function () { return tryAcquire(true); });
        return p.then(function (ok) { return ok ? promote('el usuario tomó el control') : null; }).then(function () { acquiring = false; return role === 'writer'; }, function () { acquiring = false; return false; });
      },

      onChange: function (f) { listeners.push(f); },
      status: function () { return lastStatus || statusOf({}, null, null); },
      summary: function () { return alarms.summary(now()); },
      lastEval: function () { return lastEv; },
      lastInfo: function () { return lastInfo; },
      errors: function () { return errors.slice(); },
      /* Un ciclo de evaluación (la interfaz lo llama cada tickMs) */
      tick: function (t0) {
        var cs = clockStep(t0), t = cs.t, m = cs.m; var st = link.status(), snap = link.snapshot(), ev = registry.evaluate(snap, st);
        lastEv = ev; lastStatus = statusOf(ev, st, snap);
        var key = st.state + (st.scanFrozen ? 'F' : '') + (snap && snap.run !== undefined ? snap.run : '');
        if (started && key !== lastLink) { var prev = lastLink; lastLink = key; if (prev !== '') alarms.log('SYSTEM', 'enlace ' + st.state + (st.scanFrozen ? ' · scan congelado' : '') + (snap && st.state !== 'lost' ? ' · ' + (snap.run ? 'RUN' : 'STOP') : ''), t); }
        alarms.step(ev, t, m); hist.sample(ev, t, m);
        try { var hs = hist.stats(), jn = hs.clockJumps | 0, dc = diag.stats();
          lastInfo = { link: st, snap: snap, hist: { errors: 0, clockJumps: jn }, cfg: null };
          var ran = diag.step(ev, t, m, { link: st, snap: snap, hist: { errors: (hs.persistError ? 1 : 0) + (errors.length && /historial|IndexedDB|flush/i.test(errors[errors.length - 1]) ? 1 : 0), clockJumps: jn }, clockJumpNew: jn > lastJumps,
            cfg: { alarmTags: alarms.toJSON().alarms.map(function (d) { return d.tag; }), histTags: hist.config().series.map(function (x) { return x.tag; }) } });
          if (ran) lastJumps = jn; var sg = dc.activations + ':' + dc.active + ':' + dc.history; if (sg !== diagSig) { diagSig = sg; dirtyState = true; notify(); }
        } catch (e) { err('diagnóstico: ' + e.message); }
        api.housekeeping(t, m); return lastStatus;
      },
      housekeeping: function (t, mm) {
        if (mm === undefined) mm = perf ? perf() : t;
        if (hist.isWriter()) {
          hist.flush(false).then(function () { /* ok */ }, function () { /* ya registrado */ });
          if (dirtyState && t - lastStateSave >= 2000) { lastStateSave = t; dirtyState = false; api.saveState(); }
          if (dirtyCfg) { dirtyCfg = false; api.saveConfig(); }
          if (coordMode !== 'none' && token && !renewing && (lastRenewM === null || mm - lastRenewM >= leaseRenew)) {          // renueva la propiedad; si fue rechazada, cede
            lastRenewM = mm; renewing = true; var tk = token;
            bk().fenceRenew(tk).then(function (ok) { renewing = false; if (!ok && token === tk) loseOwnership('la renovación de la propiedad fue rechazada (otra pestaña tomó el control)'); }, function () { renewing = false; });
          }
          if (lastPrune === null || mm - lastPrune >= pruneEveryMs || hist.needsPrune()) { lastPrune = mm; hist.prune().then(null, function () { /* registrado */ }); }
        } else if (role === 'reader' && mm - (lastSync === null ? -1e9 : lastSync) >= 5000) {      // lectora: relee historial, configuración y reconocimientos de la escritora
          lastSync = mm; hist.reload(t).then(function () { return applyPersisted(t); }).then(null, function () { /* la escritora aún no guardó */ });
        }
        if (!hist.isWriter() && role === 'reader' && !acquiring && (lastPollM === null || mm - lastPollM >= pollMs)) {         // lectora: ¿quedó libre la escritura? (cierre normal o abrupto de la escritora)
          lastPollM = mm; pollTakeover(mm);
        }
      },
      /* Mantenimiento inmediato (también para pruebas): volcar, guardar estado/configuración y podar. */
      housekeepingNow: function () {
        if (!hist.isWriter()) return Promise.resolve();
        return hist.flush(true).then(function () { return api.saveState(); }).then(function () { return api.saveConfig(); }).then(function () { return hist.prune(); });
      },
      /* ── persistencia de configuración y estado ── */
      saveConfig: function () {
        var cfg = { version: 1, alarms: alarms.toJSON(), hist: hist.config(), diag: diag.toJSON() };
        var b = hist.backend(); var p = b.setMeta('cfg', cfg).catch(function (e) { err('no se pudo guardar la configuración: ' + e.message); });
        if (ls && !b.persistent) { try { ls.setItem(LS_KEY, JSON.stringify(cfg)); } catch (e) { err('localStorage: ' + e.message); } }
        return p;
      },
      saveState: function () { try { hist.backend().setMeta('diagState', diag.exportState()).catch(function () { /* se registra abajo */ }); } catch (e) { /* */ } return hist.backend().setMeta('alarmState', alarms.exportState()).catch(function (e) { err('no se pudo guardar el estado de alarmas: ' + e.message); }); },
      loadConfig: function (cfg) {                           // transaccional (alarmas + historiador)
        if (!cfg || cfg.version !== 1) throw new Error('formato de configuración inválido');
        var before = { a: alarms.toJSON(), h: hist.config(), d: diag.toJSON() };
        try { alarms.load(cfg.alarms); hist.setConfig(cfg.hist || { series: [] }); diag.load(cfg.diag || null); } catch (e) { try { alarms.load(before.a); hist.setConfig(before.h); diag.load(before.d); } catch (e2) { /* */ } throw e; }
        dirtyCfg = true; notify();
      },
      exportConfig: function () { return { version: 1, alarms: alarms.toJSON(), hist: hist.config(), diag: diag.toJSON(), generator: 'PLC-CORE-MDE E9.4', note: 'configuración de alarmas e historial de ESTE navegador' }; },
      /* ── arranque ── */
      start: function () {
        return Promise.resolve().then(function () { return acquireInitial(); 
        }).then(function (isW) {
          hist.setWriter(isW); role = isW ? 'writer' : 'reader'; if (coordMode !== 'none') bk().setFence(token, true);   // un lector JAMÁS escribe en lo persistente: sin token, toda escritura se rechaza
          var t = now(); return hist.start(t);
        }).then(function (r) {
          var b = hist.backend();
          return b.getMeta('cfg').then(function (cfg) {
            if (!cfg && ls && !b.persistent) { try { cfg = JSON.parse(ls.getItem(LS_KEY) || 'null'); } catch (e) { cfg = null; } }
            if (cfg && cfg.version === 1) { try { alarms.setHasTag(null); alarms.load(cfg.alarms); hist.setConfig(cfg.hist || { series: [] }); diag.load(cfg.diag || null); } catch (e) { err('configuración guardada inválida, se ignora: ' + e.message); } finally { alarms.setHasTag(function (id) { return !!(registry && registry.get(id)); }); } }   // los TAGs de usuario pueden registrarse después: una alarma sin TAG queda «sin dato», no se pierde
            return hist.start(now());           // vuelve a leer las series ya configuradas (los huecos se marcan allí)
          }).then(function () { return b.getMeta('alarmState'); }).then(function (s) { if (s) alarms.importState(s); return b.getMeta('diagState'); }).then(function (ds) { if (ds) diag.importState(ds); });
        }).then(function () {
          return hist.backend().loadEvents(hist.config().cfg.maxEvents);
        }).then(function (evs) {
          var last = evs.reduce(function (m, e) { return Math.max(m, e.seq || 0); }, 0); alarms.seedEvents(evs, last);
          started = true; alarms.log('SYSTEM', 'supervisión iniciada (' + role + '; ' + hist.stats().persist + '; coordinación: ' + coordMode + ')', now()); lastPrune = nowM();
          return (hist.isWriter() ? hist.prune() : Promise.resolve()).then(function () { return api.status(); });
        });
      },
      begin: function () { if (timer || typeof setInterval === 'undefined') return; timer = setInterval(function () { try { api.tick(); } catch (e) { err('tick: ' + e.message); } }, tickMs); },
      /* Cierre ordenado: 1) volcar muestras, 2) guardar estado/configuración, 3) SOLO ENTONCES liberar la escritura. */
      stop: function () {
        if (timer) { clearInterval(timer); timer = null; }
        var w = hist.isWriter(), p = w ? hist.flush(true).then(function () { return api.saveState(); }).then(function () { return dirtyCfg ? api.saveConfig() : null; }) : Promise.resolve();
        return p.then(function (r) { return releaseWriter().then(function () { return r; }); }, function (e) { return releaseWriter().then(function () { throw e; }); });
      },
      role: function () { return role; },
      /* ── acciones del operador (locales) ── */
      ack: function (id, user) { if (role === 'reader') { err(READER_MSG); return false; } var r = alarms.ack(id, user || 'operador', now()); if (r) dirtyState = true; return r; },
      ackAll: function (user, maxPrio) { if (role === 'reader') { err(READER_MSG); return 0; } var n = alarms.ackAll(user || 'operador', now(), maxPrio); if (n) dirtyState = true; return n; },
      exportEventsCsv: function (f, o2) { return HI.eventsCsv(alarms.events(f), o2); },
      exportSeriesCsv: function (tags, t0, t1, o2) {
        var s = tags.map(function (id) { var t = registry.get(id); return { tag: t ? t.name : id, unit: t ? t.unit : '', samples: hist.raw(id, t0, t1) }; });
        return HI.seriesCsv(s, o2);
      },
      exportWideCsv: function (tags, t0, t1, o2) {
        var s = tags.map(function (id) { var t = registry.get(id); return { tag: t ? t.name : id, samples: hist.raw(id, t0, t1) }; });
        return HI.wideCsv(s, Object.assign({ t0: t0, t1: t1 }, o2 || {}));
      }
    };
    return api;
  }
  return { create: create, LS_KEY: LS_KEY };
}));
