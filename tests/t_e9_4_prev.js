'use strict';
// E9.4 §2 — Hallazgos de la auditoría E9.3: reloj, retención, coordinación entre pestañas, orden de stop(), alarmas restauradas.
// Estas pruebas se escribieron ANTES de corregir (evidencia en docs/evidencia_E9_4_antes.log) y deben pasar con la corrección.
const A = require('../js/scada/scada_alarm.js'), H = require('../js/scada/scada_hist.js'), S = require('../js/scada/scada_sup.js');
let pass = 0, fail = 0; const check = (n, ok, d) => { if (ok) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d !== undefined ? '  -> ' + JSON.stringify(d).slice(0, 200) : '')); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const T1 = 'T0001';
const mkStorage = () => { const m = {}; return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; } }; };
function rig(o) {
  o = o || {}; const clk = { c: 1.7e12, m: 5000 }; const ev = { T0001: { value: 10, quality: 'GOOD' }, T0002: { value: 1, quality: 'GOOD' }, T0003: { value: 2, quality: 'GOOD' } };
  const reg = { get: id => ({ id, name: id, unit: '' }), evaluate: () => ev }; const link = { status: () => ({ state: 'ok' }), snapshot: () => ({ run: 1 }) };
  const be = o.backend || H.MemoryBackend();
  const sup = S.create(Object.assign({ registry: reg, link, backend: be, now: () => (o.clk || clk).c, perf: () => (o.clk || clk).m, useIdb: false, storage: o.storage === undefined ? null : o.storage, locks: o.locks === undefined ? null : o.locks, leaseVerifyMs: 20, leaseTtlMs: 4000, leaseRenewMs: 1000 }, o.extra || {}));
  return { clk: o.clk || clk, ev, sup, be, adv(dc, dm) { const k = o.clk || clk; k.c += dc; k.m += (dm === undefined ? dc : dm); } };
}
const blk = async (name, fn) => { try { await fn(); } catch (e) { fail++; console.log('FAIL ' + name + ' (excepción) -> ' + (e && e.message)); } };
(async () => {
  // ── RELOJ ──
  await blk("B1", async () => { const r = rig(); r.sup.hist.addSeries(T1, { intervalMs: 1000, deadband: 0, heartbeatMs: 1000 }); await r.sup.start(); for (let i = 0; i < 5; i++) { r.adv(1000); r.sup.tick(); }
    const n0 = r.sup.hist.raw(T1).length; r.adv(-3600000, 1000); r.sup.tick(); for (let i = 0; i < 5; i++) { r.adv(1000); r.sup.tick(); }
    const a = r.sup.hist.raw(T1), inc = a.every((p, i) => i === 0 || p[0] > a[i - 1][0]);
    check('K1 el reloj civil retrocede 1 h: el historiador sigue muestreando (sin pérdida silenciosa)', a.length >= n0 + 5, [n0, a.length]);
    check('K2 tras el retroceso las marcas siguen estrictamente crecientes (sin claves duplicadas)', inc);
    check('K3 el salto se registra (estadística y evento) para que no pase inadvertido', r.sup.hist.stats().clockJumps >= 1 && r.sup.alarms.events({ type: 'SYSTEM' }).some(e => /reloj/i.test(e.reason)), r.sup.hist.stats().clockJumps); });
  await blk("B2", async () => { const r = rig(); r.sup.alarms.add({ name: 'H', tag: T1, kind: 'H', limit: 50, deadband: 0, priority: 2, onDelayMs: 5000 }); await r.sup.start(); r.ev.T0001.value = 90; r.adv(500); r.sup.tick();
    r.adv(3600000, 1000); r.sup.tick(); check('K4 un ADELANTO del reloj civil (+1 h) no vence el retardo de activación (1 s monotónico < 5 s)', r.sup.alarms.state('A0001') === 'NORMAL', r.sup.alarms.state('A0001'));
    r.adv(5000); r.sup.tick(); check('K5 transcurridos 5 s monotónicos la alarma se activa', r.sup.alarms.state('A0001') === 'ACTIVE_UNACK'); });
  await blk("B3", async () => { const r = rig(); r.sup.alarms.add({ name: 'H', tag: T1, kind: 'H', limit: 50, deadband: 0, priority: 2, onDelayMs: 5000 }); await r.sup.start(); r.ev.T0001.value = 90; r.adv(500); r.sup.tick();
    r.adv(-3600000, 2500); r.sup.tick(); r.adv(-0, 2500); r.sup.tick(); r.adv(500); r.sup.tick(); check('K6 un RETROCESO del reloj civil no congela el retardo (pasaron ≥ 5 s monotónicos)', r.sup.alarms.state('A0001') === 'ACTIVE_UNACK', r.sup.alarms.state('A0001')); });
  // ── RETENCIÓN ──
  const preload = async (be, tags, n, t0, step) => { const s = []; tags.forEach(t => { for (let i = 0; i < n; i++) s.push({ tag: t, t: t0 + i * step, v: i % 100, q: 0 }); }); await be.append(s, []); };
  const CFG = { series: [T1, 'T0002', 'T0003'].map(t => ({ tag: t, intervalMs: 1000, deadband: 0, heartbeatMs: 5000 })), cfg: { maxPerSeries: 1000, maxTotal: 1500, maxAgeMs: 86400000 } };
  await blk("B4", async () => { const be = H.MemoryBackend(), now = 1.7e12; await preload(be, [T1, 'T0002', 'T0003', 'T0099'], 50000, now - 50000 * 1000 + 1000, 1000);
    const r = rig({ backend: be }); r.clk.c = now; r.sup.hist.setConfig(CFG); await r.sup.start();
    const tot = r.sup.hist.stats().samplesInMemory; check('R1 base grande: tras start() la memoria respeta el límite TOTAL (≤ 1500) y por serie (≤ 1000)', tot <= 1500 && r.sup.hist.series().every(t => r.sup.hist.range(t).n <= 1000), tot);
    await r.sup.hist.prune(); const raw = be._raw().S; const bt = Object.keys(raw).reduce((a, k) => a + raw[k].length, 0);
    check('R2 el almacenamiento se poda a los límites (total ≤ 1500) y desaparecen las series huérfanas', bt <= 1500 && !raw['T0099'] || (raw['T0099'] || []).length === 0, [bt, Object.keys(raw)]);
    const r2 = rig({ backend: be }); r2.clk.c = now; r2.sup.hist.setConfig(CFG); await r2.sup.start(); r2.sup.hist.setWriter(false); await r2.sup.hist.reload(now); check('R3 una pestaña lectora no carga más que los límites tras reload()', r2.sup.hist.stats().samplesInMemory <= 1500, r2.sup.hist.stats().samplesInMemory); });
  await blk("B5", async () => { const be = H.MemoryBackend(), now = 1.7e12; await preload(be, [T1, 'T0002', 'T0003', 'T0099'], 20000, now - 20000 * 1000 + 1000, 1000);
    const r = rig({ backend: be }); r.clk.c = now; r.sup.hist.setConfig(CFG); await r.sup.start(); r.adv(1000); r.sup.tick(); await r.sup.housekeepingNow();
    const raw = be._raw().S, bt = Object.keys(raw).reduce((a, k) => a + raw[k].length, 0); check('R4 el mantenimiento periódico poda el respaldo y las series eliminadas de la configuración', bt <= 1500 && !(raw['T0099'] || []).length, [bt, Object.keys(raw)]);
    r.sup.hist.removeSeries('T0003'); await r.sup.housekeepingNow(); check('R5 al quitar una serie se eliminan sus muestras del respaldo', !(be._raw().S['T0003'] || []).length); });
  // ── COORDINACIÓN ENTRE PESTAÑAS SIN Web Locks ──
  await blk("B6", async () => { const st = mkStorage(), be = H.MemoryBackend(), clk = { c: 1.7e12, m: 5000 }; const a = rig({ storage: st, backend: be, clk }), b = rig({ storage: st, backend: be, clk });
    await Promise.all([a.sup.start(), b.sup.start()]); await sleep(60); for (let i = 0; i < 3; i++) { a.adv(500); a.sup.tick(); b.sup.tick(); await sleep(30); }
    const ra = a.sup.role(), rb = b.sup.role(); check('L1 sin Web Locks (HTTP 192.168.4.1) dos pestañas: exactamente UNA escritora', [ra, rb].sort().join() === 'reader,writer', [ra, rb]);
    check('L2 el modo de coordinación se informa (no se finge exclusión)', /lease|degradad/i.test(a.sup.coordination().mode + a.sup.coordination().note), a.sup.coordination());
    const rd = ra === 'reader' ? a : b, wr = ra === 'reader' ? b : a;
    let thrown = false; try { rd.sup.alarms.add({ name: 'x', tag: T1, kind: 'H', limit: 1, priority: 2 }); } catch (e) { thrown = true; }
    check('L3 la pestaña lectora NO puede modificar configuración (se rechaza explícitamente)', thrown && rd.sup.alarms.list().length === 0);
    wr.sup.alarms.add({ name: 'Nivel', tag: T1, kind: 'H', limit: 50, deadband: 0, priority: 2 }); wr.ev.T0001.value = 90; wr.adv(500); wr.sup.tick(); rd.ev.T0001.value = 90; rd.sup.tick();
    check('L4 la pestaña lectora no reconoce alarmas (acción rechazada, no se pierde en silencio)', rd.sup.ack('A0001') === false);
    wr.sup.ack('A0001'); await wr.sup.housekeepingNow(); await wr.sup.saveState();
    // la escritora «muere» sin liberar nada; el lector toma el relevo tras expirar el arrendamiento
    for (let i = 0; i < 12; i++) { rd.adv(500); rd.sup.tick(); await sleep(5); } await sleep(40); rd.adv(500); rd.sup.tick(); await sleep(40);
    check('L5 cierre abrupto de la escritora: el lector asume el rol en pocos segundos', rd.sup.role() === 'writer', rd.sup.role());
    check('L6 el nuevo escritor recupera el reconocimiento persistido por la anterior', rd.sup.alarms.state('A0001') === 'ACTIVE_ACK', rd.sup.alarms.state('A0001')); });
  await blk("B7", async () => { const st = mkStorage(), be = H.MemoryBackend(), clk = { c: 1.7e12, m: 5000 }; const a = rig({ storage: st, backend: be, clk }), b = rig({ storage: st, backend: be, clk });
    await a.sup.start(); await sleep(40); await b.sup.start(); await sleep(40);
    await b.sup.takeOver(); await sleep(60); for (let i = 0; i < 4; i++) { a.adv(500); a.sup.tick(); b.sup.tick(); await sleep(30); }
    check('L7 «tomar el control» transfiere la escritura de forma segura (una sola escritora)', b.sup.role() === 'writer' && a.sup.role() === 'reader', [a.sup.role(), b.sup.role()]); });
  // ── stop(): primero volcar y guardar, después liberar ──
  await blk("B8", async () => { const log = []; const be = H.MemoryBackend(), sm = be.setMeta; be.setMeta = (k, v) => { log.push('meta:' + k); return sm(k, v); };
    const locks = { held: false, request(name, o, cb) { if (this.held && o && o.ifAvailable) return Promise.resolve(cb(null)); this.held = true; return Promise.resolve(cb({ name })).then(() => { log.push('release'); this.held = false; }); } };
    const r = rig({ backend: be, locks }); r.sup.alarms.add({ name: 'H', tag: T1, kind: 'H', limit: 5, deadband: 0, priority: 2 }); await r.sup.start(); r.sup.tick(); log.length = 0; await r.sup.stop(); await sleep(10);
    const iS = log.indexOf('meta:alarmState'), iR = log.indexOf('release'); check('S1 stop(): el estado de alarmas se guarda ANTES de liberar el bloqueo de escritura', iS >= 0 && iR > iS, log); });
  // ── ALARMAS RESTAURADAS ──
  await blk("B9", async () => { const mk = (def) => { const e = A.createEngine(); e.add(Object.assign({ name: 'H', tag: T1, kind: 'H', limit: 50, deadband: 0, priority: 2, onDelayMs: 5000, offDelayMs: 5000 }, def)); return e; }; const E = v => ({ T0001: { value: v, quality: 'GOOD' } });
    { const e = mk(); e.importState({ version: 1, alarms: { A0001: { active: false, acked: true, rtn: false } } }); e.step(E(90), 1000, 1000); check('A1 restaurada inactiva y condición presente al reabrir: respeta el retardo de activación (desde la observación)', e.state('A0001') === 'NORMAL', e.state('A0001'));
      e.step(E(90), 6100, 6100); const ev = e.events({ type: 'ALM_ACTIVE' }).pop(); check('A2 se activa tras el retardo y el evento lo marca como NO observada (inicio desconocido)', e.state('A0001') === 'ACTIVE_UNACK' && ev && ev.unobserved === true && /reabrir|cerrada/.test(ev.reason), ev); }
    { const e = mk(); e.importState({ version: 1, alarms: { A0001: { active: true, acked: false, rtn: false, tOn: 500 } } }); e.step(E(10), 1000, 1000); check('A3 restaurada activa y condición ausente: no retorna a normal antes del retardo de retorno', e.state('A0001') === 'ACTIVE_UNACK', e.state('A0001'));
      e.step(E(10), 6100, 6100); const ev = e.events({ type: 'ALM_RTN' }).pop(); check('A4 retorna tras el retardo con evento marcado como transición NO observada', e.state('A0001') === 'RTN_UNACK' && ev && ev.unobserved === true, ev); }
    { const e = mk(); e.importState({ version: 1, alarms: { A0001: { active: true, acked: false, rtn: false } } }); e.step(E(90), 1000, 1000); e.step(E(90), 2000, 2000); check('A5 restaurada activa y condición aún presente: sigue activa sin eventos duplicados', e.state('A0001') === 'ACTIVE_UNACK' && e.events({ type: 'ALM_ACTIVE' }).length === 0); }
    { const e = mk({ onDelayMs: 0, offDelayMs: 0 }); e.importState({ version: 1, alarms: { A0001: { active: true, acked: true, rtn: false } } }); e.step(E(10), 1000, 1000); const ev = e.events({ type: 'ALM_RTN' }).pop(); check('A6 sin retardos configurados el retorno es inmediato y se marca como no observado', e.state('A0001') === 'NORMAL' && ev && ev.unobserved === true && /cerrada|reabrir/.test(ev.reason), ev); } });
  console.log('E9.4 hallazgos E9.3: PASS ' + pass + ' FAIL ' + fail); process.exit(fail ? 1 : 0);
})();
