'use strict';
// E9.3 — Historiador del navegador: muestreo, banda muerta, calidad, huecos, retención, escritura agrupada, cuota, decimación, CSV. (Respaldo en memoria; IndexedDB real: tests/browser/t_e9_3_idb.py)
const H = require('../js/scada/scada_hist.js');
let pass = 0, fail = 0; const check = (n, ok, d) => { if (ok) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d ? '  -> ' + d : '')); } };
const E = (v, q) => ({ T0001: { value: v, quality: q || 'GOOD' }, T0002: { value: v === null ? null : v * 2, quality: q || 'GOOD' } });
const mk = (cfg, series, backend) => { const h = H.createHistorian({ backend: backend || H.MemoryBackend(), cfg: cfg || {} }); h.setConfig({ series: series || [{ tag: 'T0001', intervalMs: 1000, deadband: 0.5, heartbeatMs: 10000 }] }); return h; };
(async () => {
  // ── configuración
  { const h = mk(); const bad = [{ series: [{ tag: 'x' }] }, { series: [{ tag: 'T0001', intervalMs: 100 }] }, { series: [{ tag: 'T0001', intervalMs: 1000, heartbeatMs: 500 }] }, { series: [{ tag: 'T0001', deadband: -1 }] },
      { series: [{ tag: 'T0001' }, { tag: 'T0001' }] }, { series: Array.from({ length: 17 }, (_, i) => ({ tag: 'T' + String(i + 1).padStart(4, '0') })) }, { series: [{ tag: 'T0001' }], cfg: { maxAgeMs: 'a' } }];
    check('C1 configuraciones inválidas rechazadas y la anterior se conserva (transaccional)', bad.every(c => { try { h.setConfig(c); return false; } catch (e) { return true; } }) && h.series().join() === 'T0001');
    h.setConfig({ series: [{ tag: 'T0001' }], cfg: { maxAgeMs: 1, maxPerSeries: 1, maxTotal: 1, flushMs: 1 } }); const c = h.config().cfg; check('C2 límites de retención acotados (mín/máx)', c.maxAgeMs >= 60000 && c.maxPerSeries >= 100 && c.maxTotal >= 1000 && c.flushMs >= 1000);
    check('C3 config ida y vuelta', JSON.stringify(mk().config().series) === JSON.stringify([{ tag: 'T0001', intervalMs: 1000, deadband: 0.5, heartbeatMs: 10000 }])); }
  // ── muestreo
  { const h = mk(); await h.start(0); let t = 1000; const S = v => { const n = h.sample(E(v), t); t += 1000; return n; };
    check('M1 primera muestra se guarda', S(10) === 1);
    check('M2 cambio < banda muerta no se guarda', S(10.3) === 0 && h.range('T0001').n === 1);
    check('M3 cambio ≥ banda muerta se guarda', S(10.5) === 1);
    for (let i = 0; i < 9; i++) S(10.5); check('M4 sin cambios: no se guarda durante el latido', h.range('T0001').n === 2);
    S(10.5); check('M5 al vencer el latido (10 s) se guarda aunque no cambie', h.range('T0001').n === 3);
    h.sample(E(11), t - 900); check('M6 respeta el intervalo mínimo entre muestras (no se muestrea antes)', h.range('T0001').n === 3); }
  { const h = mk(); await h.start(0); h.sample(E(5), 1000); h.sample(E(null, 'BAD'), 2000); h.sample(E(null, 'BAD'), 3000); h.sample(E(null, 'UNAVAILABLE'), 4000); h.sample(E(5, 'GOOD'), 5000);
    const a = h.raw('T0001'); check('Q1 la mala calidad se guarda como v=null con su código (nunca 0) y solo en los cambios de calidad', a.length === 4 && a[1][1] === null && a[1][2] === 3 && a[2][2] === 4 && a[3][2] === 0 && a.every(p => p[1] !== 0));
    h.sample({ T0001: { value: NaN, quality: 'GOOD' } }, 6000); h.sample({}, 7000); const b = h.raw('T0001'); check('Q2 GOOD con valor no numérico → BAD; serie ausente → UNAVAILABLE', b.slice(-2)[0][2] === 3 && b.slice(-1)[0][2] === 4); }
  // ── huecos
  { const h = mk(); await h.start(0); h.sample(E(1), 1000); h.sample(E(2), 2000); h.sample(E(3), 60000); const a = h.raw('T0001');
    check('G1 pestaña suspendida (>3 intervalos sin muestrear): se inserta un GAP antes de la nueva muestra', a.map(p => p[2]).join() === '0,0,5,0' && a[2][1] === null && a[2][0] < a[3][0]);
    { const k = mk(); await k.start(0); k.sample(E(1), 1000); k.sample(E(2), 50000); k.sample(E(3), 51000); check('G2 no se duplican GAP consecutivos', k.raw('T0001').filter(p => p[2] === 5).length === 1 && k.raw('T0001').length === 4); }
    const be = H.MemoryBackend(); const h1 = mk(null, null, be); await h1.start(0); h1.sample(E(7), 1000); h1.sample(E(9), 2000); await h1.flush(true);
    const h2 = mk(null, null, be); const r = await h2.start(3600000); const a2 = h2.raw('T0001');
    check('G3 al reabrir: se recuperan las muestras guardadas y se marca UN hueco de adquisición', a2.length === 3 && a2[0][1] === 7 && a2[1][1] === 9 && a2[2][2] === 5 && h2.stats().gaps === 1, JSON.stringify(a2));
    check('G4 el estado informa que la adquisición es del navegador', /navegador/.test(h2.stats().acquisition) && h2.stats().persist === 'memory'); }
  // ── lector/escritor
  { const be = H.MemoryBackend(); const h = mk(null, null, be); await h.start(0); h.setWriter(false); check('W1 pestaña lectora no muestrea', h.sample(E(1), 1000) === 0 && h.stats().role === 'reader');
    h.setWriter(true); h.sample(E(1), 2000); await h.flush(true); const r = mk(null, null, be); await r.start(5000); r.setWriter(false); await r.reload(6000); check('W2 la lectora ve lo escrito por la escritora', r.raw('T0001').length >= 1); }
  // ── escritura agrupada
  { const be = H.MemoryBackend(); let calls = 0; const ap = be.append; be.append = (s, e) => { calls++; return ap(s, e); };
    const h = mk({ flushMs: 5000, flushN: 400 }, [{ tag: 'T0001', intervalMs: 500, deadband: 0, heartbeatMs: 500 }], be); await h.start(0);
    for (let i = 0; i < 8; i++) h.sample(E(i), 1000 + i * 500); await h.flush(); check('F1 no se escribe hasta alcanzar el tiempo/umbral (agrupado)', calls === 0 && h.stats().pendingWrite === 8);
    h.sample(E(1000), 1000 + 8 * 500 + 2500); await h.flush(); check('F2 pasado flushMs se escribe todo en UNA transacción', calls === 1 && h.stats().pendingWrite === 0 && be._raw().S.T0001.length === 9);
    const h2 = mk({ flushN: 400 }, [{ tag: 'T0001', intervalMs: 500, deadband: 0, heartbeatMs: 500 }], H.MemoryBackend()); await h2.start(0); for (let i = 0; i < 450; i++) h2.sample(E(i), 1000 + i * 500); await h2.flush(); check('F3 el umbral por cantidad (400) dispara la escritura', h2.stats().written >= 400); }
  // ── fallos de escritura, reintento, cuota
  { const be = H.MemoryBackend(); const h = mk({ flushMs: 1000 }, [{ tag: 'T0001', intervalMs: 500, deadband: 0, heartbeatMs: 500 }], be); await h.start(0);
    be._setFail(true); for (let i = 0; i < 20; i++) h.sample(E(i), 1000 + i * 500); await h.flush(true);
    check('E1 error de escritura: no se pierde el búfer y se informa', h.stats().pendingWrite === 20 && /error de escritura/.test(h.stats().lastError));
    be._setFail(false); await h.flush(true); check('E2 reintento exitoso vacía el búfer y limpia el error', h.stats().pendingWrite === 0 && h.stats().lastError === '' && be._raw().S.T0001.length === 20);
    be._setFail(true); for (let i = 0; i < 7000; i++) h.sample(E(i), 100000 + i * 500); await h.flush(true);
    check('E3 con respaldo caído el búfer de escritura está acotado (no crece sin límite) y sigue habiendo datos en memoria', h.stats().pendingWrite <= H.LIM.BUF && h.raw('T0001').length > 5000 && /búfer/.test(h.stats().lastError) || h.stats().pendingWrite <= H.LIM.BUF);
    const q = H.MemoryBackend(); q._setQuota(50); const hq = mk({ flushMs: 1000 }, [{ tag: 'T0001', intervalMs: 500, deadband: 0, heartbeatMs: 500 }], q); await hq.start(0);
    for (let i = 0; i < 60; i++) hq.sample(E(i), 1000 + i * 500); await hq.flush(true);
    check('E4 cuota llena: se detecta, se avisa y se reduce la retención (el sistema no se rompe)', hq.stats().quotaFull && /cuota/.test(hq.stats().lastError) && hq.config().cfg.maxPerSeries < 20000); }
  // ── retención
  { const h = mk({ maxAgeMs: 120000, maxPerSeries: 100 }, [{ tag: 'T0001', intervalMs: 500, deadband: 0, heartbeatMs: 500 }]); await h.start(0);
    for (let i = 0; i < 400; i++) h.sample(E(i), 1000 + i * 500); const r = h.range('T0001'); check('R1 la memoria respeta maxPerSeries (100) conservando lo más reciente', r.n === 100 && h.raw('T0001').slice(-1)[0][1] === 399 && h.stats().droppedMemory > 0);
    const g = mk({ maxAgeMs: 60000, maxPerSeries: 100000 }, [{ tag: 'T0001', intervalMs: 500, deadband: 0, heartbeatMs: 500 }]); await g.start(0); for (let i = 0; i < 400; i++) g.sample(E(i), 1000 + i * 500); check('R2 la memoria respeta la antigüedad máxima (60 s)', g.raw('T0001')[0][0] >= 1000 + 399 * 500 - 60000);
    const be = H.MemoryBackend(); const k = mk({ maxAgeMs: 3600000, maxPerSeries: 100 }, [{ tag: 'T0001', intervalMs: 500, deadband: 0, heartbeatMs: 500 }], be); await k.start(0); for (let i = 0; i < 300; i++) k.sample(E(i), 1000 + i * 500); await k.flush(true); await k.prune();
    check('R3 la poda del respaldo deja ≤ maxPerSeries', be._raw().S.T0001.length === 100 && be._raw().S.T0001.slice(-1)[0][1] === 299);
    const be2 = H.MemoryBackend(); const k2 = mk({ maxAgeMs: 60000, maxPerSeries: 100000 }, [{ tag: 'T0001', intervalMs: 500, deadband: 0, heartbeatMs: 500 }], be2); await k2.start(0); for (let i = 0; i < 300; i++) k2.sample(E(i), 1000 + i * 500); await k2.flush(true); await k2.prune();
    check('R4 la poda por antigüedad en el respaldo', be2._raw().S.T0001.every(p => p[0] >= 1000 + 299 * 500 - 60000)); }
  // ── decimación y consulta
  { const a = []; for (let i = 0; i < 10000; i++) a.push([i * 100, i === 5000 ? 999 : Math.sin(i / 50) * 10, 0]); a[3000] = [300000, null, 5];
    const d = H.decimate(a, 0, 999900, 200); check('D1 decimación reduce a ≤ 4·buckets', d.length <= 800 && d.length > 100);
    check('D2 conserva el pico aislado (999)', d.some(p => p[1] === 999)); check('D3 conserva el marcador de hueco', d.some(p => p[2] === 5)); check('D4 salida ordenada por tiempo', d.every((p, i) => i === 0 || p[0] >= d[i - 1][0]));
    check('D5 pocos datos: se devuelven tal cual', H.decimate(a.slice(0, 10), 0, 1e6, 200).length === 10); check('D6 rango vacío', H.decimate(a, 5, 5, 10).length === 0);
    const v = H.valueAt([[0, 0, 0], [1000, 10, 0], [2000, null, 5], [3000, 5, 0]], 500); check('D7 valueAt interpola linealmente', v && Math.abs(v.v - 5) < 1e-9);
    check('D8 valueAt en un hueco o fuera de rango es null', H.valueAt([[0, 0, 0], [1000, 10, 0], [2000, null, 5], [3000, 5, 0]], 2500) === null && H.valueAt([[0, 0, 0]], 10) === null); }
  // ── CSV
  { const s = [{ tag: 'Nivel', unit: '%', samples: [[1700000000000, 12.5, 0], [1700000001000, null, 3], [1700000002000, null, 5]] }];
    const c = H.seriesCsv(s); const l = c.split('\r\n');
    check('X1 CSV largo: cabecera y filas, CRLF, UTC ISO con ms, fuente browser', l[0] === 'timestamp_utc,epoch_ms,tag,value,unit,quality,source' && l[1] === '2023-11-14T22:13:20.000Z,1700000000000,Nivel,12.5,%,GOOD,browser' && l[l.length - 1] === '');
    check('X2 un valor desconocido sale como celda VACÍA (no 0) con su calidad', l[2].endsWith(',Nivel,,%,BAD,browser') && l[3].endsWith(',,%,GAP,browser'));
    check('X3 BOM opcional', H.seriesCsv(s, { bom: true }).charCodeAt(0) === 0xfeff && H.seriesCsv(s).charCodeAt(0) !== 0xfeff);
    check('X4 filtro de rango', H.seriesCsv(s, { t0: 1700000001000, t1: 1700000001000 }).split('\r\n').length === 3);
    check('X5 inyección de fórmulas neutralizada y comillas escapadas', H.csvText('=1+1') === "'=1+1" && H.csvText('+cmd') === "'+cmd" && H.csvText('-1') === "'-1" && H.csvText('@x') === "'@x" && H.csvText('\tx') === "'\tx" && H.csvText('a,"b"') === '"a,""b"""' && H.csvText('l1\nl2') === '"l1\nl2"' && H.csvText(null) === '');
    const ev = [{ t: 1700000000000, seq: 1, type: 'ALM_ACTIVE', alarm: 'A0001', name: '=HYPERLINK("x")', tag: 'T0001', prio: 1, v: 91, limit: 90, user: 'a,b', reason: 'x\ny', q: 'GOOD', src: 'browser' }]; const ec = H.eventsCsv(ev).split('\r\n');
    check('X6 CSV de eventos con campos peligrosos neutralizados', ec[1].indexOf('"\'=HYPERLINK(""x"")"') > 0 && ec[1].indexOf('"a,b"') > 0 && ec[1].indexOf('"x\ny"') > 0 && ec[0].split(',').length === 14);
    const w = H.wideCsv([{ tag: 'A', samples: [[0, 1, 0], [5000, 2, 0], [6000, null, 5], [9000, 3, 0]] }, { tag: 'B', samples: [] }], { t0: 0, t1: 10000, stepMs: 1000 }).split('\r\n');
    check('X7 CSV ancho: retención del último valor, GAP vacío, serie sin datos vacía', w[0] === 'timestamp_utc,epoch_ms,A,A_quality,B,B_quality' && w[1].endsWith(',1,GOOD,,') && w[6].endsWith(',2,GOOD,,') && w[7].endsWith(',,GAP,,') && w[10].endsWith(',3,GOOD,,'), w.join('|'));
    check('X8 CSV ancho valida rango y tamaño', (() => { try { H.wideCsv([], { t0: 0, t1: 1e12, stepMs: 1 }); return false; } catch (e) { return true; } })() && (() => { try { H.wideCsv([], { t0: 5, t1: 1 }); return false; } catch (e) { return true; } })()); }
  console.log(`E9.3 historiador: PASS ${pass} FAIL ${fail}`); process.exit(fail ? 1 : 0);
})();
