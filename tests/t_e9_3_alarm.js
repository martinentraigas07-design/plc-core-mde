'use strict';
// E9.3 — Motor de alarmas: ciclo de vida, límites, histéresis, retardos, calidad, shelve/disable, eventos, persistencia de estado, fuzz.
const A = require('../js/scada/scada_alarm.js');
let pass = 0, fail = 0; const check = (n, ok, d) => { if (ok) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d ? '  -> ' + d : '')); } };
const ev = (v, q) => ({ T0001: { value: v, quality: q || 'GOOD' }, T0002: { value: v, quality: q || 'GOOD' } });
const mk = (def, o) => { const e = A.createEngine(o); e.add(Object.assign({ id: 'A0001', name: 'Nivel alto', tag: 'T0001', kind: 'H', limit: 80, deadband: 5, priority: 2, msg: 'Nivel alto' }, def || {})); return e; };
const st = e => e.state('A0001');
// ── validación
{ const e = A.createEngine(); const bad = [{}, { id: 'X1' }, { id: 'A0001', name: '', tag: 'T0001', kind: 'H', limit: 1, priority: 1 }, { id: 'A0001', name: 'n', tag: 'tag', kind: 'H', limit: 1, priority: 1 },
  { id: 'A0001', name: 'n', tag: 'T0001', kind: 'ZZ', priority: 1 }, { id: 'A0001', name: 'n', tag: 'T0001', kind: 'H', priority: 1 }, { id: 'A0001', name: 'n', tag: 'T0001', kind: 'H', limit: NaN, priority: 1 },
  { id: 'A0001', name: 'n', tag: 'T0001', kind: 'H', limit: 1, priority: 5 }, { id: 'A0001', name: 'n', tag: 'T0001', kind: 'H', limit: 1, priority: 1, deadband: -1 },
  { id: 'A0001', name: 'n', tag: 'T0001', kind: 'H', limit: 1, priority: 1, onDelayMs: 4e6 }, { id: 'A0001', name: 'n', tag: 'T0001', kind: 'H', limit: 1, priority: 1, msg: 'x'.repeat(97) },
  { id: 'A0001', name: 'x'.repeat(41), tag: 'T0001', kind: 'ON', priority: 1 }, { id: '__proto__', name: 'n', tag: 'T0001', kind: 'ON', priority: 1 }];
  check('V1 definiciones inválidas rechazadas (' + bad.length + ')', bad.every(d => { try { e.add(d); return false; } catch (x) { return true; } }) && e.list().length === 0);
  const e2 = A.createEngine({ hasTag: id => id === 'T0001' }); let r = false; try { e2.add({ name: 'n', tag: 'T0009', kind: 'ON', priority: 1 }); } catch (x) { r = true; }
  check('V2 un TAG inexistente se rechaza (hasTag)', r);
  const id = e2.add({ name: 'auto', tag: 'T0001', kind: 'ON', priority: 3 }); check('V3 id automático A0001, siguiente A0002', id === 'A0001' && e2.add({ name: 'b', tag: 'T0001', kind: 'OFF', priority: 3 }) === 'A0002');
  let dup = false; try { e2.add({ id: 'A0001', name: 'dup', tag: 'T0001', kind: 'ON', priority: 1 }); } catch (x) { dup = true; } check('V4 id repetido rechazado', dup);
  const e3 = A.createEngine(); let n = 0; try { for (let i = 0; i < 70; i++) { e3.add({ name: 'a' + i, tag: 'T0001', kind: 'ON', priority: 4 }); n++; } } catch (x) { /* límite */ } check('V5 máximo 64 alarmas', n === 64); }
// ── H con histéresis
{ const e = mk(); let t = 1000; const S = v => { e.step(ev(v), t); t += 100; };
  S(79.9); check('H1 bajo el límite: NORMAL', st(e) === 'NORMAL');
  S(80); check('H2 v == límite: ACTIVE_UNACK', st(e) === 'ACTIVE_UNACK');
  S(78); check('H3 dentro de la banda de histéresis (80–5<78<80): sigue activa', st(e) === 'ACTIVE_UNACK');
  S(75.0); check('H4 v == límite−histéresis: sigue activa (el retorno exige estar por debajo)', st(e) === 'ACTIVE_UNACK');
  S(74.99); check('H5 v < límite−histéresis: retorno sin reconocer → RTN_UNACK', st(e) === 'RTN_UNACK');
  check('H6 reconocer el retorno → NORMAL', e.ack('A0001', 'op', t) && st(e) === 'NORMAL' && !e.ack('A0001', 'op', t)); }
// ── L y LL
{ const e = mk({ kind: 'L', limit: 20, deadband: 2 }); let t = 0; const S = v => { e.step(ev(v), t); t += 50; };
  S(20.1); check('L1 sobre el límite: normal', st(e) === 'NORMAL'); S(20); check('L2 v==límite: activa', st(e) === 'ACTIVE_UNACK'); S(21.9); check('L3 histéresis: sigue', st(e) === 'ACTIVE_UNACK'); S(22.01); check('L4 sobre límite+histéresis: RTN', st(e) === 'RTN_UNACK');
  const h = mk({ kind: 'HH', limit: 95, deadband: 0 }); h.step(ev(95), 0); check('L5 HH con histéresis 0 dispara en el límite', st(h) === 'ACTIVE_UNACK'); h.step(ev(94.999), 10); check('L6 HH deadband 0 retorna al bajar del límite', st(h) === 'RTN_UNACK'); }
// ── booleanas
{ const e = mk({ kind: 'ON', limit: undefined, deadband: 0 }); e.step(ev(0), 0); check('B1 ON con 0: normal', st(e) === 'NORMAL'); e.step(ev(1), 10); check('B2 ON con 1: activa', st(e) === 'ACTIVE_UNACK');
  const o = mk({ kind: 'OFF', limit: undefined, deadband: 0 }); o.step(ev(1), 0); check('B3 OFF con 1: normal', st(o) === 'NORMAL'); o.step(ev(0), 10); check('B4 OFF con 0: activa', st(o) === 'ACTIVE_UNACK'); }
// ── retardos
{ const e = mk({ onDelayMs: 1000, offDelayMs: 2000, deadband: 0 }); e.step(ev(90), 0); check('D1 retardo de activación: aún NORMAL', st(e) === 'NORMAL' && e.snapshot()[0].pending);
  e.step(ev(90), 999); check('D2 a 999 ms aún NORMAL', st(e) === 'NORMAL'); e.step(ev(90), 1000); check('D3 a 1000 ms: activa', st(e) === 'ACTIVE_UNACK');
  const g = mk({ onDelayMs: 1000, deadband: 0 }); g.step(ev(90), 0); g.step(ev(10), 500); g.step(ev(90), 600); g.step(ev(90), 1500); check('D4 un pico corto reinicia el retardo (no dispara a 1500 porque contó desde 600)', st(g) === 'NORMAL'); g.step(ev(90), 1600); check('D5 se sostiene 1000 ms desde el último flanco: activa', st(g) === 'ACTIVE_UNACK');
  e.ack('A0001', 'op', 1100); e.step(ev(10), 1200); check('D6 retardo de retorno: sigue activa', st(e) === 'ACTIVE_ACK'); e.step(ev(10), 3199); check('D7 a 1999 ms sigue activa', st(e) === 'ACTIVE_ACK'); e.step(ev(10), 3200); check('D8 a 2000 ms normaliza (reconocida → NORMAL)', st(e) === 'NORMAL');
  const f = mk({ offDelayMs: 1000, deadband: 0 }); f.step(ev(90), 0); f.ack('A0001', 'op', 1); f.step(ev(10), 10); f.step(ev(90), 500); f.step(ev(10), 600); f.step(ev(10), 1500); check('D9 rebote durante el retorno reinicia el retardo', st(f) === 'ACTIVE_ACK'); f.step(ev(10), 1600); check('D10 retorno confirmado', st(f) === 'NORMAL'); }
// ── ciclo de vida
{ const e = mk({ deadband: 0 }); e.step(ev(90), 0); check('C1 activa sin reconocer', st(e) === 'ACTIVE_UNACK'); check('C2 reconocer', e.ack('A0001', 'ana', 5) && st(e) === 'ACTIVE_ACK'); check('C3 no se reconoce dos veces', !e.ack('A0001', 'ana', 6));
  e.step(ev(10), 10); check('C4 reconocida y normalizada: NORMAL directo', st(e) === 'NORMAL');
  const f = mk({ deadband: 0 }); f.step(ev(90), 0); f.step(ev(10), 10); check('C5 normalizada sin reconocer: RTN_UNACK', st(f) === 'RTN_UNACK'); f.step(ev(90), 20); check('C6 reactiva en RTN_UNACK → ACTIVE_UNACK', st(f) === 'ACTIVE_UNACK' && f.snapshot()[0].count === 2);
  check('C7 el evento de reactivación lo indica', f.events({ type: 'ALM_ACTIVE' }).pop().reason.indexOf('reactivada') >= 0);
  const g = mk({ deadband: 0, ackRequired: false }); g.step(ev(90), 0); check('C8 sin reconocimiento requerido: activa y ya reconocida', st(g) === 'ACTIVE_ACK'); g.step(ev(10), 5); check('C9 y normaliza directamente a NORMAL', st(g) === 'NORMAL');
  const h = mk({ deadband: 0 }); h.step(ev(90), 0); const n = h.ackAll('op', 1); check('C10 ackAll reconoce las pendientes', n === 1 && st(h) === 'ACTIVE_ACK');
  const ts = e.events().map(x => x.t); check('C11 eventos ordenados por seq y tiempo', e.events().every((x, i, a) => i === 0 || (x.seq > a[i - 1].seq && x.t >= a[i - 1].t))); }
// ── prioridades e indicadores globales
{ const e = A.createEngine(); [[1, 'ON'], [2, 'ON'], [2, 'ON'], [4, 'ON']].forEach(([p, k], i) => e.add({ name: 'a' + i, tag: 'T0001', kind: k, priority: p }));
  e.step(ev(1), 0); let s = e.summary(1); check('P1 conteo por prioridad', s.active === 4 && s.byPrio[1].active === 1 && s.byPrio[2].active === 2 && s.byPrio[3].active === 0 && s.byPrio[4].active === 1 && s.top === 1 && s.flash);
  e.ack('A0001', 'op', 2); s = e.summary(3); check('P2 reconocer una crítica baja unack y mantiene la prioridad máxima activa', s.unack === 3 && s.top === 1 && s.byPrio[1].unack === 0);
  e.ackAll('op', 4, 2); s = e.summary(5); check('P3 ackAll con tope de prioridad solo reconoce 1–2', s.unack === 1 && s.byPrio[4].unack === 1);
  e.step(ev(0), 10); s = e.summary(11); check('P4 todas retornan: 1 sin reconocer (la de prioridad 4) y ninguna activa', s.active === 0 && s.unack === 1 && s.rtnUnack === 1); }
// ── calidad
{ const e = mk({ deadband: 0 }); e.step(ev(90), 0); e.ack('A0001', 'op', 1);
  e.step(ev(null, 'BAD'), 10); check('Q1 dato BAD: la alarma activa NO se borra', st(e) === 'ACTIVE_ACK' && e.snapshot()[0].noData);
  e.step(ev(null, 'UNAVAILABLE'), 20); e.step(ev(0, 'STALE'), 30); check('Q2 UNAVAILABLE/STALE: tampoco se normaliza con un 0 inventado', st(e) === 'ACTIVE_ACK');
  const f = mk({ deadband: 0 }); f.step(ev(null, 'UNAVAILABLE'), 0); check('Q3 sin dato no dispara', st(f) === 'NORMAL');
  f.step(ev(90, 'UNCERTAIN'), 10); check('Q4 UNCERTAIN (p. ej. scan congelado) no dispara', st(f) === 'NORMAL' && f.snapshot()[0].noData);
  check('Q5 se registra ALM_NODATA una vez (no en cada ciclo)', f.events({ type: 'ALM_NODATA' }).length === 1);
  f.step(ev(90, 'GOOD'), 20); check('Q6 al volver GOOD se evalúa y se registra DATAOK', st(f) === 'ACTIVE_UNACK' && f.events({ type: 'ALM_DATAOK' }).length === 1);
  const g = mk({ kind: 'BADQ', limit: undefined, deadband: 0, onDelayMs: 500 }); g.step(ev(null, 'BAD'), 0); g.step(ev(null, 'BAD'), 500); check('Q7 alarma de calidad (BADQ) con retardo', st(g) === 'ACTIVE_UNACK'); g.step(ev(1, 'GOOD'), 600); check('Q8 BADQ normaliza cuando vuelve GOOD', st(g) === 'RTN_UNACK');
  const h = mk({ onDelayMs: 1000, deadband: 0 }); h.step(ev(90), 0); h.step(ev(null, 'BAD'), 500); h.step(ev(90), 600); h.step(ev(90), 1200); check('Q9 un hueco de datos reinicia el retardo (no se cuenta tiempo sin dato)', st(h) === 'NORMAL'); }
// ── shelve / disable
{ const e = mk({ deadband: 0 }); e.step(ev(90), 0); let t = false; try { e.shelve('A0001', 60000, '', 'op', 1); } catch (x) { t = true; } check('S1 shelve exige motivo', t);
  [0, 500, 8 * 3600000 + 1, 1.5].forEach(ms => { try { e.shelve('A0001', ms, 'm', 'op', 1); t = false; } catch (x) { /* ok */ } }); check('S2 duración fuera de 1 s – 8 h rechazada', t);
  e.shelve('A0001', 60000, 'mantenimiento', 'op', 10); check('S3 silenciada: estado SHELVED y no cuenta en indicadores', st(e) === 'SHELVED' && e.summary(11).active === 0 && e.summary(11).shelved === 1);
  e.step(ev(90), 30000); check('S4 sigue silenciada antes del vencimiento', st(e) === 'SHELVED'); e.step(ev(90), 60010); check('S5 vence: vuelve ACTIVE_UNACK (si persiste) y se registra', st(e) === 'ACTIVE_UNACK' && e.events({ type: 'ALM_UNSHELVE' }).length === 1);
  e.shelve('A0001', 60000, 'otra', 'op', 61000); check('S6 unshelve manual', e.unshelve('A0001', 'op', 62000) && st(e) === 'ACTIVE_UNACK');
  e.disable('A0001', 'sensor en reparación', 'op', 63000); check('S7 fuera de servicio: DISABLED, no evalúa ni cuenta', st(e) === 'DISABLED' && e.summary(64000).disabled === 1 && e.summary(64000).active === 0);
  e.step(ev(0), 64000); check('S8 DISABLED mantiene el estado y no genera eventos de retorno', e.events({ type: 'ALM_RTN' }).length === 0);
  check('S9 habilitar de nuevo', e.enable('A0001', 'op', 65000) && !e.enable('A0001', 'op', 65001)); }
// ── chattering
{ const e = mk({ deadband: 0, ackRequired: false }); for (let i = 0; i < 6; i++) { e.step(ev(90), i * 1000); e.step(ev(10), i * 1000 + 500); } check('X1 chattering detectado (≥5 activaciones/min) y registrado una vez', e.snapshot()[0].chatter && e.events({ type: 'ALM_CHATTER' }).length === 1);
  for (let i = 0; i < 3; i++) { e.step(ev(90), 200000 + i * 70000); e.step(ev(10), 200000 + i * 70000 + 500); } check('X2 el indicador de chattering se limpia al espaciarse', !e.snapshot()[0].chatter); }
// ── reloj y eventos acotados
{ const e = mk({ deadband: 0 }); e.step(ev(90), 5000); e.step(ev(10), 1000); check('T1 un reloj que retrocede no rompe el orden de eventos', e.events().every((x, i, a) => i === 0 || x.t >= a[i - 1].t));
  const f = A.createEngine({ maxEvents: 50 }); f.add({ name: 'a', tag: 'T0001', kind: 'ON', priority: 3, ackRequired: false }); for (let i = 0; i < 200; i++) f.step(ev(i % 2), i * 100); check('T2 el registro de eventos está acotado (50) y cuenta lo descartado', f.eventCount() === 50 && f.eventsDropped() > 0 && f.events().length === 50);
  check('T3 los eventos llevan origen «browser» y el último seq es el mayor', f.events().every(x => x.src === 'browser') && f.events().slice(-1)[0].seq >= 200); }
// ── persistencia de estado (reabrir)
{ const e = mk({ deadband: 0 }); e.step(ev(90), 0); const s = JSON.parse(JSON.stringify(e.exportState()));
  const f = mk({ deadband: 0 }); check('R1 importState restaura', f.importState(s) === 1 && f.state('A0001') === 'ACTIVE_UNACK');
  f.step(ev(10), 100000); check('R2 si al reabrir ya está normal: RTN con motivo «cerrada» (sin inventar el instante)', f.state('A0001') === 'RTN_UNACK' && /cerrada/.test(f.events({ type: 'ALM_RTN' }).pop().reason));
  const g = mk({ deadband: 0 }); g.importState(s); g.step(ev(90), 100000); check('R3 si sigue activa al reabrir: sigue activa sin duplicar la activación', g.state('A0001') === 'ACTIVE_UNACK' && g.events({ type: 'ALM_ACTIVE' }).length === 0);
  const h = mk({ deadband: 0 }); h.importState(s); h.step(ev(null, 'UNAVAILABLE'), 1000); check('R4 sin dato al reabrir: el estado restaurado se retiene', h.state('A0001') === 'ACTIVE_UNACK');
  const bad = [null, {}, { version: 2, alarms: {} }, { version: 1, alarms: null }, JSON.parse('{"version":1,"alarms":{"__proto__":{"active":true},"A0001":{"active":"x","count":-5,"shelvedUntil":"a","tOn":"x"}}}')];
  check('R5 estados hostiles no rompen ni contaminan', bad.every(b => { const k = mk(); try { k.importState(b); return ['NORMAL', 'ACTIVE_ACK', 'ACTIVE_UNACK'].indexOf(k.state('A0001')) >= 0 && ({}).active === undefined; } catch (x) { return false; } })); }
// ── carga transaccional
{ const e = mk(); const j = JSON.parse(JSON.stringify(e.toJSON())); const f = A.createEngine(); f.load(j); check('L1 toJSON/load ida y vuelta', JSON.stringify(f.toJSON()) === JSON.stringify(j));
  let fb = false; try { f.load({ version: 1, alarms: [j.alarms[0], { id: 'A0002', name: '', tag: 'T0001', kind: 'ON', priority: 1 }] }); } catch (x) { fb = true; } check('L2 carga inválida: todo o nada (se conserva lo anterior)', fb && f.list().length === 1);
  check('L3 formato/versión desconocidos rechazados', [null, {}, { version: 1 }, { version: 2, alarms: [] }].every(o => { try { f.load(o); return false; } catch (x) { return true; } })); }
// ── fuzz de invariantes
{ let seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const e = A.createEngine({ maxEvents: 300 }); const kinds = ['HH', 'H', 'L', 'LL', 'ON', 'OFF', 'BADQ']; kinds.forEach((k, i) => e.add({ name: 'f' + i, tag: i % 2 ? 'T0002' : 'T0001', kind: k, limit: 50, deadband: rnd() * 5, onDelayMs: (rnd() * 3 | 0) * 300, offDelayMs: (rnd() * 3 | 0) * 300, priority: 1 + (i % 4), ackRequired: i !== 3 }));
  let ok = true, t = 0, why = '';
  for (let i = 0; i < 20000 && ok; i++) { t += 50 + rnd() * 400; const q = rnd() < .1 ? ['BAD', 'STALE', 'UNAVAILABLE', 'UNCERTAIN'][rnd() * 4 | 0] : 'GOOD'; e.step(ev(q === 'GOOD' ? rnd() * 100 : null, q), t);
    const r = rnd(); if (r < .05) e.ack('A000' + (1 + (rnd() * 7 | 0)), 'u', t); else if (r < .06) e.ackAll('u', t); else if (r < .065) { try { e.shelve('A000' + (1 + (rnd() * 7 | 0)), 5000, 'f', 'u', t); } catch (x) { /* */ } } else if (r < .067) e.unshelve('A000' + (1 + (rnd() * 7 | 0)), 'u', t); else if (r < .069) { try { e.disable('A000' + (1 + (rnd() * 7 | 0)), 'f', 'u', t); } catch (x) { /* */ } } else if (r < .075) e.enable('A000' + (1 + (rnd() * 7 | 0)), 'u', t);
    if (i % 25 === 0) { const rows = e.snapshot(t), s = e.summary(t);
      for (const w of rows) { if (w.active && w.state === 'NORMAL') { ok = false; why = 'active+NORMAL'; } if (w.state === 'RTN_UNACK' && w.active) { ok = false; why = 'rtn+active'; } if (['NORMAL', 'ACTIVE_UNACK', 'ACTIVE_ACK', 'RTN_UNACK', 'SHELVED', 'DISABLED'].indexOf(w.state) < 0) { ok = false; why = 'estado ' + w.state; } if (w.prio < 1 || w.prio > 4) { ok = false; why = 'prio'; } }
      if (s.active > s.total || s.unack > s.total || s.byPrio[1].active + s.byPrio[2].active + s.byPrio[3].active + s.byPrio[4].active !== s.active) { ok = false; why = 'conteo'; }
      const evs = e.events(); for (let k = 1; k < evs.length; k++) if (evs[k].seq <= evs[k - 1].seq || evs[k].t < evs[k - 1].t) { ok = false; why = 'orden eventos'; break; } } }
  check('Z1 fuzz 20000 ciclos con calidad variable, ack, shelve, disable: invariantes se mantienen', ok, why); }
console.log(`E9.3 alarmas: PASS ${pass} FAIL ${fail}`); process.exit(fail ? 1 : 0);
