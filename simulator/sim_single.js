/* PLC-CORE-MDE — E9.1-B: un solo PLC simulado, varias interfaces.
 *
 * Problema: cada página del simulador (Inicio, FBD, Ladder, Monitor, SCADA) cargaba su PROPIO runtime y lo
 * reiniciaba al navegar; dos pestañas abiertas ejecutaban dos PLC distintos.
 *
 * Reglas (este archivo se carga primero en cada página):
 *   embedded : la página está dentro del contenedor simulador.html (marco same-origin). NO ejecuta runtime: usa
 *              el SimState y el fetch del contenedor. Navegar entre interfaces NO reinicia el programa.
 *   owner    : este contexto ejecuta el único runtime. Se decide con un candado del navegador (Web Locks,
 *              navigator.locks, solo contextos seguros: https, localhost) y, si no existe, con un acuerdo por
 *              BroadcastChannel (menos fuerte: ver docs/Arquitectura_runtime_simulador_E9.md).
 *   follower : otro contexto ya ejecuta el runtime: este NO arranca scan ni acepta /save, /plc/*; muestra un aviso
 *              con la opción explícita «Tomar el control» (el otro contexto se detiene).
 *   solo     : no hay Web Locks ni BroadcastChannel (entorno sin ambos, p. ej. pruebas jsdom): se comporta como E8.
 * No usa localStorage como sustituto del runtime: solo el programa guardado (plc_program) sigue allí, como antes.
 * Sin red, sin eval, sin librerías. */
(function (root) {
  'use strict';
  var LOCK = 'plc-core-mde:sim-runtime', CH = 'plc-core-mde:sim-runtime-ch';
  var emb = false, shell = null;
  try { var p = root.parent; if (p && p !== root && p.__PLC_SHELL && p.__PLC_SHELL.version === 1) { emb = true; shell = p.__PLC_SHELL; } } catch (e) { emb = false; shell = null; }

  var S = { embedded: emb, shell: shell, sharedState: emb ? shell.SimState : null,
            role: emb ? 'embedded' : 'pending', mechanism: emb ? 'shell' : null, listeners: [], claimed: false };
  function setRole(r, mech) { if (S.role === r && S.mechanism === mech) return; S.role = r; S.mechanism = mech; S.listeners.slice().forEach(function (f) { try { f(r, mech); } catch (e) {} }); }

  /* Reloj común: performance.now() tiene un origen distinto en cada documento, así que una página embebida debe
     leer el reloj del contenedor para comparar con timerStart (que lo escribe el runtime del contenedor). */
  S.now = function () { return (emb && shell && typeof shell.now === 'function') ? shell.now() : (root.SimVClock ? root.SimVClock.base() : root.performance.now()); };

  S.onRole = function (f) { S.listeners.push(f); if (S.role !== 'pending') { try { f(S.role, S.mechanism); } catch (e) {} } };
  S.canRun = function () { return S.role === 'owner' || S.role === 'solo'; };

  /* claim(opts): opts.onLost() se llama si otro contexto nos quita el control (takeover). Devuelve una Promise<role>. */
  S.claim = function (opts) {
    opts = opts || {};
    if (emb) return Promise.resolve('embedded');
    if (S.claimed) return Promise.resolve(S.role);
    S.claimed = true;
    var nav = root.navigator, locks = nav && nav.locks;
    if (locks && typeof locks.request === 'function' && typeof root.AbortController === 'function') return claimLock(locks, opts);
    if (typeof root.BroadcastChannel === 'function') return claimChannel(opts);
    setRole('solo', 'none'); return Promise.resolve('solo');
  };

  function claimLock(locks, opts) {
    return new Promise(function (resolve) {
      var ac = new root.AbortController(), settled = false;
      var timer = root.setTimeout(function () { if (!settled) { settled = true; ac.abort(); setRole('follower', 'weblocks'); resolve('follower'); } }, opts.waitMs === undefined ? 1500 : opts.waitMs);
      // request en cola: al navegar entre páginas independientes el candado del documento anterior se libera al descargarse.
      locks.request(LOCK, { signal: ac.signal }, function (lock) {
        if (settled) return undefined;                       // el plazo ya venció: no tomar el control tarde
        settled = true; root.clearTimeout(timer); setRole('owner', 'weblocks'); resolve('owner');
        return new Promise(function () { /* se mantiene hasta cerrar/recargar el documento */ });
      }).catch(function (e) {
        if (e && e.name === 'AbortError' && settled) { if (S.role === 'owner') { setRole('follower', 'weblocks'); if (opts.onLost) opts.onLost(); } }   // nos robaron el candado
      });
    });
  }

  function claimChannel(opts) {
    return new Promise(function (resolve) {
      var ch = new root.BroadcastChannel(CH), id = Math.random().toString(36).slice(2), owner = false, done = false;
      ch.onmessage = function (m) {
        var d = m.data || {};
        if (d.t === 'who' && owner) ch.postMessage({ t: 'owner', id: id });
        else if (d.t === 'owner' && !owner && !done) { done = true; setRole('follower', 'broadcast'); resolve('follower'); }
        else if (d.t === 'takeover' && owner && d.id !== id) { owner = false; setRole('follower', 'broadcast'); if (opts.onLost) opts.onLost(); }
      };
      S._takeoverCh = function () { owner = true; ch.postMessage({ t: 'takeover', id: id }); setRole('owner', 'broadcast'); };
      ch.postMessage({ t: 'who', id: id });
      root.setTimeout(function () { if (done) return; done = true; owner = true; setRole('owner', 'broadcast'); resolve('owner'); }, opts.waitMs === undefined ? 400 : Math.min(opts.waitMs, 400));
    });
  }

  /* takeover(): el contexto follower pide el control; el dueño actual se detiene (onLost). */
  S.takeover = function (opts) {
    opts = opts || {};
    var locks = root.navigator && root.navigator.locks;
    if (S.mechanism === 'weblocks' && locks) {
      return new Promise(function (resolve) {
        locks.request(LOCK, { steal: true }, function () { setRole('owner', 'weblocks'); resolve('owner'); return new Promise(function () {}); })
          .catch(function (e) { if (S.role === 'owner') { setRole('follower', 'weblocks'); if (opts.onLost) opts.onLost(); } });
      });
    }
    if (S._takeoverCh) { S._takeoverCh(); return Promise.resolve('owner'); }
    return Promise.resolve(S.role);
  };

  root.SimSingle = S;
}(typeof self !== 'undefined' ? self : this));
