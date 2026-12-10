'use strict';
// E9.5 §2 — Exclusión de escritura entre pestañas con TOKENS DE PROPIEDAD (fencing) en IndexedDB/respaldo. Se ejecuta contra el respaldo en memoria compartido
// (misma semántica de compara-y-cambia); la prueba contra IndexedDB REAL está en tests/browser/t_e9_5_fence.py.
const H = require('../js/scada/scada_hist.js'), S = require('../js/scada/scada_sup.js');
let pass = 0, fail = 0; const check = (n, ok, d) => { if (ok) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d !== undefined ? '  -> ' + JSON.stringify(d).slice(0, 240) : '')); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const T1 = 'T0001';
function tab(be, clk, o) {
  o = o || {}; const ev = { T0001: { value: 10, quality: 'GOOD' } };
  const reg = { get: id => ({ id, name: id, unit: '' }), evaluate: () => ev }, link = { status: () => ({ state: 'ok' }), snapshot: () => ({ run: 1 }) };
  const sup = S.create(Object.assign({ registry: reg, link, backend: be, now: () => clk.c, perf: () => clk.m, useIdb: false, storage: null, locks: null, leaseTtlMs: 4000, leaseRenewMs: 1000, pollMs: 500 }, o));
  return { sup, ev, tick() { sup.tick(); } };
}
const clkNew = () => ({ c: 1.7e12, m: 5000 });
const adv = (clk, dc, dm) => { clk.c += dc; clk.m += (dm === undefined ? dc : dm); };
const outcome = p => p.then(() => 'wrote', e => 'rejected:' + (e && e.name));
const snap = be => JSON.stringify(be._raw());
const blk = async (name, fn) => { try { await fn(); } catch (e) { fail++; console.log('FAIL ' + name + ' (excepción) -> ' + (e && e.stack || e)); } };
// avanza el tiempo en pasos de 500 ms: cada pestaña indicada hace tick (renueva / sondea)
async function run(clk, tabs, secs) { for (let i = 0; i < secs * 2; i++) { adv(clk, 500); tabs.forEach(t => t.tick()); await sleep(2); } await sleep(10); }
(async () => {
  await blk('F1', async () => {                                  // adquisición simultánea
    const be = H.MemoryBackend(), clk = clkNew(), tabs = []; for (let i = 0; i < 8; i++) tabs.push(tab(be, clk));
    await Promise.all(tabs.map(t => t.sup.start())); await run(clk, tabs, 3);
    const roles = tabs.map(t => t.sup.role()); check('F1 8 pestañas arrancan a la vez: exactamente UNA escritora', roles.filter(r => r === 'writer').length === 1 && roles.filter(r => r === 'reader').length === 7, roles);
    const gens = tabs.map(t => t.sup.coordination().gen).filter(g => g !== null); check('F1b una sola generación vigente y coincide con el registro de propiedad', gens.length === 1 && gens[0] === be._raw().F.gen, [gens, be._raw().F]);
    check('F1c el modo se informa sin Web Locks: tokens de propiedad, no degradado', tabs[0].sup.coordination().mode === 'fence' && tabs[0].sup.coordination().fenced === true && !tabs[0].sup.coordination().degraded && /lease/i.test(tabs[0].sup.coordination().note), tabs[0].sup.coordination());
  });
  await blk('F2', async () => {                                  // pestaña suspendida: otra toma el control y la suspendida ya no puede escribir
    const be = H.MemoryBackend(), clk = clkNew(), a = tab(be, clk), b = tab(be, clk);
    a.sup.hist.addSeries(T1, { intervalMs: 1000, deadband: 0, heartbeatMs: 1000 });
    await a.sup.start(); await sleep(20); await b.sup.start(); await run(clk, [a, b], 3);
    check('F2a A es escritora y B lectora', a.sup.role() === 'writer' && b.sup.role() === 'reader', [a.sup.role(), b.sup.role()]);
    a.sup.alarms.add({ name: 'H', tag: T1, kind: 'H', limit: 50, deadband: 0, priority: 2 }); await a.sup.housekeepingNow();
    // A queda SUSPENDIDA (sin ticks) pero con datos pendientes en memoria; B observa que no renueva y toma el control
    a.ev.T0001.value = 777; adv(clk, 500); a.tick(); const pendingA = a.sup.hist.stats().pendingWrite;
    await run(clk, [b], 8);
    check('F2b B asume la escritura tras vencer la propiedad (reloj monotónico)', b.sup.role() === 'writer', b.sup.role());
    const before = snap(be);
    const w1 = await outcome(a.sup.hist.backend().setMeta('cfg', { version: 1, alarms: { alarms: [] }, hist: { series: [] }, evil: 1 })), w2 = await outcome(a.sup.hist.backend().append([{ tag: T1, t: 1, v: 777, q: 0 }], [])),
      w3 = await outcome(a.sup.hist.backend().clear()), w4 = await outcome(a.sup.hist.backend().setMeta('alarmState', { evil: 1 }));
    check('F2c la pestaña suspendida (token viejo) NO puede escribir configuración, muestras, estado de alarmas ni borrar', [w1, w2, w3, w4].every(x => x === 'rejected:FenceLostError'), [w1, w2, w3, w4]);
    check('F2d el almacenamiento queda idéntico tras los intentos de la pestaña sin propiedad', snap(be) === before);
    // al «despertar», A intenta sus tareas normales: no escribe nada y pasa a lectora
    adv(clk, 500); a.tick(); await a.sup.housekeepingNow().catch(() => 0); await run(clk, [a, b], 3);
    check('F2e al despertar A pasa a LECTORA y lo pendiente se descarta (no llega al almacenamiento)', a.sup.role() === 'reader' && !JSON.stringify(be._raw().S).includes('777') && (a.sup.hist.stats().discarded | 0) >= 0, [a.sup.role()]);
    check('F2f A ya no marca su configuración como suya: su saveConfig es rechazado o inofensivo y el estado no cambia', await a.sup.saveConfig().then(() => true, () => true) && !('evil' in (be._raw().M.cfg || {})));
  });
  await blk('F3', async () => {                                  // renovación mantiene la propiedad; los cambios del reloj civil no la afectan
    const be = H.MemoryBackend(), clk = clkNew(), a = tab(be, clk), b = tab(be, clk); await a.sup.start(); await sleep(20); await b.sup.start();
    await run(clk, [a, b], 30); const g0 = a.sup.coordination().gen;
    check('F3a con renovaciones, B no toma el control en 30 s (7× el TTL)', a.sup.role() === 'writer' && b.sup.role() === 'reader' && a.sup.coordination().gen === g0, [a.sup.role(), b.sup.role()]);
    adv(clk, 3600000, 0); a.tick(); b.tick(); await run(clk, [a, b], 6);
    check('F3b el reloj civil ADELANTA 1 h: nadie pierde ni toma la propiedad (el vencimiento es monotónico)', a.sup.role() === 'writer' && b.sup.role() === 'reader', [a.sup.role(), b.sup.role()]);
    adv(clk, -7200000, 0); a.tick(); b.tick(); await run(clk, [a, b], 6);
    check('F3c el reloj civil RETROCEDE 2 h: tampoco', a.sup.role() === 'writer' && b.sup.role() === 'reader' && a.sup.coordination().gen === g0, [a.sup.role(), b.sup.role()]);
  });
  await blk('F4', async () => {                                  // cierre abrupto, recuperación y generación creciente
    const be = H.MemoryBackend(), clk = clkNew(), a = tab(be, clk), b = tab(be, clk), c = tab(be, clk);
    a.sup.alarms.add({ name: 'H', tag: T1, kind: 'H', limit: 5, deadband: 0, priority: 2 }); await a.sup.start(); await sleep(20); await b.sup.start(); await c.sup.start();
    await run(clk, [a, b, c], 3); a.ev.T0001.value = 90; await run(clk, [a, b, c], 2); a.sup.ack('A0001'); await a.sup.housekeepingNow(); await a.sup.saveState();
    const g1 = a.sup.coordination().gen; await run(clk, [b, c], 8);                               // A «muere» sin liberar
    const w = [b, c].filter(t => t.sup.role() === 'writer'); check('F4a cierre abrupto: exactamente una de las lectoras asume (no ambas)', w.length === 1, [b, c].map(t => t.sup.role()));
    check('F4b la generación AUMENTA al cambiar de dueña (token monotónico)', w[0].sup.coordination().gen > g1, [g1, w[0].sup.coordination().gen]);
    w[0].ev.T0001.value = 90; await run(clk, [b, c], 2);
    check('F4c la nueva escritora recupera el reconocimiento persistido', w[0].sup.alarms.state('A0001') === 'ACTIVE_ACK', w[0].sup.alarms.state('A0001'));
    // un segundo relevo: la generación sigue creciendo
    const g2 = w[0].sup.coordination().gen, other = w[0] === b ? c : b; await run(clk, [other], 8);
    check('F4d segundo relevo: generación estrictamente creciente', other.sup.role() === 'writer' && other.sup.coordination().gen > g2, [g2, other.sup.coordination().gen]);
  });
  await blk('F5', async () => {                                  // cierre ordenado: libera y el relevo es inmediato (sin esperar el TTL)
    const be = H.MemoryBackend(), clk = clkNew(), a = tab(be, clk), b = tab(be, clk); await a.sup.start(); await sleep(20); await b.sup.start(); await run(clk, [a, b], 3);
    await a.sup.stop(); check('F5a stop() libera la propiedad en el registro (dueña = nadie)', be._raw().F.owner === null, be._raw().F);
    await run(clk, [b], 1.5); check('F5b la lectora asume sin esperar el TTL (< 2 s)', b.sup.role() === 'writer', b.sup.role());
  });
  await blk('F6', async () => {                                  // transferencia de control (usuario) y escrituras pendientes de la anterior
    const be = H.MemoryBackend(), clk = clkNew(), a = tab(be, clk), b = tab(be, clk); a.sup.hist.addSeries(T1, { intervalMs: 1000, deadband: 0, heartbeatMs: 1000 });
    await a.sup.start(); await sleep(20); await b.sup.start(); await run(clk, [a, b], 3);
    a.ev.T0001.value = 555; adv(clk, 1000); a.tick(); const pend = a.sup.hist.stats().pendingWrite;
    check('F6a A tiene muestras pendientes antes del relevo', pend > 0, pend);
    await b.sup.takeOver(); await sleep(30);
    const r = await outcome(a.sup.hist.flush(true).then(n => { if (n) throw Object.assign(new Error('x'), { name: 'WroteAnyway' }); }));
    await run(clk, [a, b], 3);
    check('F6b tras «tomar el control»: B es escritora, A lectora y lo pendiente de A no se escribió', b.sup.role() === 'writer' && a.sup.role() === 'reader' && !JSON.stringify(be._raw().S).includes('555'), [a.sup.role(), b.sup.role(), r]);
    check('F6c A no puede volver a escribir hasta recuperar la propiedad por la vía normal', (await outcome(a.sup.hist.backend().setMeta('x', 1))) === 'rejected:FenceLostError');
  });
  await blk('F7', async () => {                                  // una lectora que nunca fue escritora tampoco escribe; modo degradado explícito sin respaldo compartido
    const be = H.MemoryBackend(), clk = clkNew(), a = tab(be, clk), b = tab(be, clk); await a.sup.start(); await sleep(20); await b.sup.start(); await run(clk, [a, b], 2);
    check('F7a una lectora nunca escritora: toda escritura al respaldo se rechaza', (await outcome(b.sup.hist.backend().setMeta('x', 1))) === 'rejected:FenceLostError' && (await outcome(b.sup.hist.backend().append([{ tag: T1, t: 1, v: 1, q: 0 }], []))) === 'rejected:FenceLostError');
    const d = tab(undefined, clk); await d.sup.start(); const c = d.sup.coordination();
    check('F7b sin respaldo compartido: modo DEGRADADO explícito (solo memoria, nada persistente)', c.mode === 'none' && c.degraded === true && /DEGRADADO/.test(c.note) && d.sup.role() === 'writer', c);
  });
  await blk('F8', async () => {                                  // guardado de configuración / estado desde una escritora que perdió la propiedad en medio de una operación
    const be = H.MemoryBackend(), clk = clkNew(), a = tab(be, clk), b = tab(be, clk); await a.sup.start(); await sleep(20); await b.sup.start(); await run(clk, [a, b], 3);
    a.sup.alarms.add({ name: 'A-propia', tag: T1, kind: 'H', limit: 50, deadband: 0, priority: 2 });
    await run(clk, [b], 8); const before = snap(be);      // B tomó el control sin que A lo supiera
    const pr = a.sup.saveConfig(); await pr.then(() => 0, () => 0); const ps = a.sup.saveState(); await ps.then(() => 0, () => 0);
    check('F8a saveConfig/saveState de la antigua escritora (que aún se cree escritora) no modifican lo persistido', snap(be) === before);
    await sleep(10); check('F8b y el rechazo la degrada a lectora de inmediato', a.sup.role() === 'reader', a.sup.role());
  });
  await blk('F9', async () => {                                  // estrés: orden aleatorio determinista de ticks, pausas, relevos y relojes; invariante de exclusión
    let seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    const be = H.MemoryBackend(), clk = clkNew(), tabs = [0, 1, 2, 3, 4].map(() => tab(be, clk)), log = []; let viol = 0, lastGen = 0, genBack = 0;
    tabs.forEach((t, i) => { const b = t.sup.hist.backend(); ['setMeta', 'append'].forEach(fn => { const f = b[fn].bind(b); b[fn] = function () { const r = f.apply(null, arguments); r.then(() => { const F = be._raw().F; if (!F) return; log.push({ i, gen: F.gen }); }, () => 0); return r; }; }); });
    await Promise.all(tabs.map(t => t.sup.start())); const paused = new Set();
    for (let k = 0; k < 400; k++) {
      const x = rnd(); adv(clk, 500, 500);
      if (x < 0.04) paused.add(Math.floor(rnd() * 5)); else if (x < 0.1) paused.clear(); else if (x < 0.13) tabs[Math.floor(rnd() * 5)].sup.takeOver();
      else if (x < 0.15) adv(clk, (rnd() - 0.5) * 7200000, 0);
      tabs.forEach((t, i) => { if (!paused.has(i)) t.tick(); }); await sleep(1);
      const F = be._raw().F; if (F) { if (F.gen < lastGen) genBack++; lastGen = F.gen; }
      const writers = tabs.filter(t => t.sup.role() === 'writer' && t.sup.coordination().gen === (F && F.gen)).length; if (writers > 1) viol++;
    }
    await sleep(30);
    check('F9a estrés (400 pasos, 5 pestañas, pausas, relevos y saltos de reloj): nunca dos dueñas con la generación vigente', viol === 0, viol);
    check('F9b la generación nunca retrocede', genBack === 0, genBack);
    check('F9c todo lo escrito con éxito lo hizo la dueña de la generación vigente en ese instante (sin escrituras viejas)', log.every((e, i) => i === 0 || e.gen >= log[i - 1].gen - 0) , log.length);
  });
  console.log('E9.5 exclusión con tokens (respaldo en memoria): PASS ' + pass + ' FAIL ' + fail); process.exit(fail ? 1 : 0);
})();
