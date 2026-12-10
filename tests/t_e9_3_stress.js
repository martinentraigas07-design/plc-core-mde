'use strict';
// E9.3 — Estrés del motor de alarmas y del historiador (host, Node). Verifica ACOTAMIENTO (memoria/almacenamiento), coherencia y tiempos holgados.
// No mide el ESP32: el motor corre en el navegador.
const A = require('../js/scada/scada_alarm.js'), H = require('../js/scada/scada_hist.js');
let pass = 0, fail = 0; const check = (n, ok, d) => { if (ok) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d ? '  -> ' + d : '')); } };
const tag = i => 'T' + String(i).padStart(4, '0');
(async () => {
  // ── S1: 64 alarmas (máximo), 200 000 ciclos con señal ruidosa: sin excepciones, registro de eventos acotado, estados siempre válidos
  { const MAXEV = 500; const e = A.createEngine({ maxEvents: MAXEV }); for (let i = 1; i <= 64; i++) e.add({ name: 'A' + i, tag: tag(1 + (i % 16)), kind: i % 4 ? 'H' : 'L', limit: i % 4 ? 60 : 40, deadband: 2, priority: 1 + (i % 4), on: i % 3 ? 0 : 200, off: i % 5 ? 0 : 200 });
    let seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff; const t0 = Date.now(); let t = 1e12, bad = 0;
    for (let k = 0; k < 200000; k++) { const ev = {}; for (let j = 1; j <= 16; j++) ev[tag(j)] = rnd() < 0.002 ? { value: null, quality: 'BAD' } : { value: 100 * rnd(), quality: 'GOOD' }; e.step(ev, t); t += 100; if (k % 20000 === 0) for (const a of e.list()) if (!['NORMAL', 'ACTIVE_UNACK', 'ACTIVE_ACK', 'RTN_UNACK'].includes(e.state(a.id))) bad++; if (k % 5000 === 0 && k) e.ackAll('t', t); }
    const dt = Date.now() - t0; check('S1 200 000 ciclos × 64 alarmas (máximo) × 16 TAGs sin excepción y con estados válidos (' + dt + ' ms)', bad === 0 && dt < 60000);
    check('S2 el registro de eventos permanece acotado (≤ ' + MAXEV + ') y cuenta lo descartado', e.eventCount() <= MAXEV && e.eventsDropped() > 0, e.eventCount() + '/' + e.eventsDropped()); }
  // ── S3: chattering sostenido no desborda nada y se señala
  { const e = A.createEngine({ maxEvents: 300 }); e.add({ name: 'chat', tag: tag(1), kind: 'H', limit: 50, deadband: 0, priority: 2 }); let t = 1e12; for (let k = 0; k < 20000; k++) { e.step({ [tag(1)]: { value: k % 2 ? 90 : 10, quality: 'GOOD' } }, t); t += 100; }
    check('S3 el chattering mantiene el registro acotado', e.eventCount() <= 300); }
  // ── S4: historiador con 16 series muy activas durante ~3 días simulados: retención por muestras/serie y total
  { const be = H.MemoryBackend(); const h = H.createHistorian({ backend: be, cfg: {} }); h.setConfig({ series: Array.from({ length: 16 }, (_, i) => ({ tag: tag(i + 1), intervalMs: 1000, deadband: 0, heartbeatMs: 1000 })), cfg: { maxPerSeries: 2000, maxTotal: 20000, maxAgeMs: 3 * 864e5, flushMs: 1000 } });
    await h.start(1e12); let t = 1e12; const t0 = Date.now(); let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    for (let k = 0; k < 20000; k++) { const ev = {}; for (let j = 1; j <= 16; j++) ev[tag(j)] = { value: rnd() * 100, quality: 'GOOD' }; h.sample(ev, t); t += 1000; if (k % 500 === 0) { await h.flush(true); await h.prune(t); } }
    await h.flush(true); await h.prune(t); const dt = Date.now() - t0; let tot = 0, mx = 0; for (const id of h.series()) { const n = h.range(id).n; tot += n; mx = Math.max(mx, n); }
    check('S4 retención: ≤ 2000 por serie y ≤ 20000 en total tras 320 000 muestras ofrecidas (' + dt + ' ms)', mx <= 2000 && tot <= 20000 && tot > 0, mx + '/' + tot);
    const csv = H.seriesCsv([{ tag: tag(1), unit: '', samples: h.raw(tag(1)) }]); check('S5 el CSV de la serie completa se genera y es coherente (filas = muestras + cabecera)', csv.split('\r\n').filter(Boolean).length === h.raw(tag(1)).length + 1, csv.split('\r\n').length); }
  // ── S6: cuota de almacenamiento agotada: no se rompe, reduce y avisa
  { const be = H.MemoryBackend(); let fails = 0; const put = be.putSamples; be.putSamples = function (a) { if (fails++ < 2) { const e = new Error('q'); e.name = 'QuotaExceededError'; return Promise.reject(e); } return put.call(be, a); };
    const h = H.createHistorian({ backend: be, cfg: {} }); h.setConfig({ series: [{ tag: tag(1), intervalMs: 1000, deadband: 0, heartbeatMs: 1000 }] }); await h.start(1e12); for (let i = 0; i < 300; i++) h.sample({ [tag(1)]: { value: i, quality: 'GOOD' } }, 1e12 + i * 1000);
    let thrown = false; try { await h.flush(true); await h.flush(true); await h.flush(true); } catch (e) { thrown = true; } check('S6 QuotaExceededError no rompe el historiador (se recupera o avisa)', !thrown && h.range(tag(1)).n > 0, JSON.stringify(h.stats()).slice(0, 160)); }
  console.log('Estrés E9.3: PASS ' + pass + ' FAIL ' + fail); process.exit(fail ? 1 : 0);
})();
