/* PLC-CORE-MDE — E9.6-B: reloj virtual ÚNICO del simulador (solo simulador; el firmware físico no se toca).
 *
 * Tres tiempos, siempre separados:
 *   · VIRTUAL    (virtualMs)  tiempo del proceso simulado. Lo avanza SOLO este objeto, en pasos fijos de 10 ms (un scan).
 *                Lo usan: temporizadores y contadores del PLC simulado, modelo físico, retardos de alarmas, diagnóstico y tendencias SIMULADAS.
 *   · REAL       (realMs)     reloj monotónico del navegador. Lo usan: concesión/TTL de comandos SCADA (sesión de comunicación, no proceso),
 *                reintentos y medición de rendimiento.
 *   · CIVIL      (civilMs)    marca de fecha/hora para mostrar. En simulación = origen civil + tiempo virtual (no salta con la pausa).
 *
 * Un «ciclo» = scan PLC → paso del modelo (10 ms) → sensores → observadores (alarmas/diagnóstico/tendencias cada OBS_MS virtuales).
 * Velocidad N× = N ciclos por cada 10 ms reales de presupuesto: las relaciones temporales PLC↔proceso NO cambian, solo cuántos ciclos
 * caben por segundo real. La pausa integral detiene el tiempo virtual. Si el equipo no sostiene la velocidad pedida, se descarta el
 * atraso (no se acumula) y se informa la velocidad EFECTIVA; el tiempo virtual nunca se «salta» ciclos.
 * Sin DOM, sin red, sin eval. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SimClock = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var DT = 10;                                   // ms virtuales por ciclo (= período de scan del firmware, 10 ms)
  var SPEEDS = [0.1, 0.25, 0.5, 1, 2, 5, 10, 20, 50, 100];
  var LIM = { MAX_CYCLES_PER_TICK: 4000, BUDGET_MS: 12, OBS_MS: 100 };
  function create(o) {
    o = o || {};
    var realNow = o.realNow || function () { return (typeof performance !== 'undefined' ? performance.now() : Date.now()); };
    var civilBase = o.civilBase === undefined ? Date.now() : o.civilBase;
    var v = o.start || 0, speed = 1, run = 'stopped', acc = 0, lastReal = null, cyc = null, observers = [], obsAcc = 0;
    var st = { cycles: 0, ticks: 0, dropped: 0, effective: 1, avgCycleMs: 0, worstTickMs: 0, lastTickMs: 0 };
    var driven = false, stateL = [];
    function emit() { stateL.slice().forEach(function (f) { try { f(run, v); } catch (e) { /* oyente roto */ } }); }
    var api = {
      DT: DT, SPEEDS: SPEEDS, LIM: LIM,
      /* tres relojes */
      now: function () { return v; },                         // VIRTUAL (ms)
      base: function () { return driven ? v : realNow(); },    // base de tiempo de los temporizadores del PLC (virtual si el reloj manda; real si no)
      virtualMs: function () { return v; },
      realMs: function () { return realNow(); },              // REAL monotónico (ms)
      civilMs: function () { return civilBase + v; },         // CIVIL simulado (ms epoch)
      setCivilBase: function (ms) { civilBase = ms; },
      isDriven: function () { return driven; },
      state: function () { return run; },
      speed: function () { return speed; },
      /* ciclo completo: lo registra la integración (plcScan → motor → sensores). Debe ejecutar EXACTAMENTE un scan de 10 ms. */
      setCycle: function (f) { cyc = f; },
      onState: function (f) { stateL.push(f); return function () { stateL = stateL.filter(function (x) { return x !== f; }); }; },
      onObserve: function (f) { observers.push(f); return function () { observers = observers.filter(function (x) { return x !== f; }); }; },
      setSpeed: function (s) { if (!(s >= 0.1 && s <= 100) || typeof s !== 'number') return false; speed = s; return true; },
      start: function () { if (!cyc) return false; run = 'running'; driven = true; lastReal = realNow(); acc = 0; emit(); return true; },
      pause: function () { if (run === 'running') { run = 'paused'; lastReal = null; acc = 0; emit(); } },     // pausa INTEGRAL: se detiene el tiempo virtual
      resume: function () { if (run === 'paused') { run = 'running'; lastReal = realNow(); acc = 0; emit(); } },
      stop: function () { var was = run; run = 'stopped'; driven = false; lastReal = null; acc = 0; if (was !== 'stopped') emit(); },
      /* Avance por pasos: UN ciclo completo y determinista PLC → proceso → sensores. Solo con la simulación pausada o detenida. */
      step: function (n) {
        if (run === 'running' || !cyc) return false; n = n === undefined ? 1 : n; var was = driven; driven = true;
        for (var i = 0; i < n; i++) oneCycle();
        driven = was || run === 'paused'; return true;
      },
      reset: function (to) { civilBase += v - (to || 0); v = to || 0; acc = 0; obsAcc = 0; st.cycles = 0; st.dropped = 0; lastReal = run === 'running' ? realNow() : null; },
      /* Llamar desde un temporizador del navegador (p. ej. cada 10 ms reales). Avanza lo que el presupuesto permita. */
      tick: function () {
        if (run !== 'running') return 0;
        var t = realNow(); if (lastReal === null) lastReal = t;
        var el = t - lastReal; if (el < 0) el = 0; lastReal = t;
        if (el > 250) { st.dropped += Math.floor((el - 250) * speed / DT); el = 250; }                // pestaña dormida: no se «recupera» media hora de golpe
        acc += el * speed; var want = Math.floor(acc / DT), n = 0, t0 = t;
        var cap = Math.min(want, LIM.MAX_CYCLES_PER_TICK);
        while (n < cap) {
          oneCycle(); n++;
          if (n % 8 === 0 && realNow() - t0 > LIM.BUDGET_MS * Math.max(1, Math.min(4, el / 10))) break;       // presupuesto de CPU por tick agotado
        }
        acc -= n * DT; if (n < want) { st.dropped += want - n; acc = 0; }                                   // atraso descartado y contado
        var dtk = realNow() - t0; st.ticks++; st.lastTickMs = dtk; if (dtk > st.worstTickMs) st.worstTickMs = dtk;
        if (n > 0) { var c = dtk / n; st.avgCycleMs = st.avgCycleMs ? st.avgCycleMs * 0.9 + c * 0.1 : c; }
        st.effective = el > 0 ? Math.min(speed, (n * DT) / el) : st.effective;
        return n;
      },
      /* Velocidad máxima SOSTENIBLE estimada (60 % del presupuesto de CPU) según el costo medido de un ciclo; 0 si aún no hay medición. */
      maxSustainable: function () { return st.avgCycleMs > 0 ? Math.max(0.1, Math.floor((DT * 0.6) / st.avgCycleMs * 10) / 10) : 0; },
      stats: function () { return { cycles: st.cycles, ticks: st.ticks, dropped: st.dropped, effectiveSpeed: st.effective, avgCycleMs: st.avgCycleMs, worstTickMs: st.worstTickMs, lastTickMs: st.lastTickMs, virtualMs: v, speed: speed, state: run }; }
    };
    function oneCycle() {
      v += DT; st.cycles++;
      var a = realNow(); cyc(v);
      if (!api._noCost) { var c = realNow() - a; if (st.cycles < 3 || !st.avgCycleMs) st.avgCycleMs = c; }
      obsAcc += DT; if (obsAcc >= LIM.OBS_MS) { obsAcc -= LIM.OBS_MS; observers.slice().forEach(function (f) { try { f(v, api.civilMs()); } catch (e) { /* un observador roto no frena el reloj */ } }); }
    }
    return api;
  }
  var out = { DT: DT, SPEEDS: SPEEDS, LIM: LIM, create: create };
  if (typeof window !== 'undefined' && !(window.SimSingle && window.SimSingle.embedded)) { try { window.SimVClock = create(); } catch (e) { /* sin reloj: bucle E9.5 */ } }
  return out;
}));
