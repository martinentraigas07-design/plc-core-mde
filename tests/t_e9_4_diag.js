'use strict';
// E9.4 — Motor experto de diagnóstico: reglas válidas/inválidas, calidad, información insuficiente, retardos, reloj, falsos positivos,
// recuperación de comunicaciones, tipos de regla, persistencia, importación hostil, estrés, ausencia de escrituras, mutación y ejemplos.
const fs = require('fs'), path = require('path'), vm = require('vm');
const D = require('../js/scada/scada_diag.js'), K = require('../js/scada/scada_diag_kb.js');
let pass = 0, fail = 0; const check = (n, ok, d) => { if (ok) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d !== undefined ? ' -> ' + JSON.stringify(d).slice(0, 300) : '')); } };
const blk = (name, fn) => { try { fn(); } catch (e) { fail++; console.log('FAIL ' + name + ' (excepción) -> ' + (e && e.stack || e).toString().split('\n').slice(0, 3).join(' | ')); } };
const T0 = 1.7e12;
const mkTags = (o) => { const ev = {}; let i = 1; Object.keys(o).forEach(n => { const v = o[n]; const q = v && typeof v === 'object' ? v.q : 'GOOD'; const val = v && typeof v === 'object' ? v.v : v; ev['T' + String(i).padStart(4, '0')] = { id: 'T' + String(i).padStart(4, '0'), name: n, value: val, raw: val, quality: q || 'GOOD', text: String(val) }; i++; }); return ev; };
const INFO = (o) => Object.assign({ link: { state: 'ok', ageMs: 50, scanFrozen: false }, snap: { run: 1, scan: 100 }, cfg: { alarmTags: [], histTags: [] }, hist: { errors: 0, clockJumps: 0 } }, o || {});
// simulador de tiempo: avanza en pasos de 500 ms
function run(d, tags, ms, o) { o = o || {}; const info = o.info || INFO(); const st = o.step || 500; let m = o.m0 || 0; for (let k = 0; k < ms; k += st) { m += st; const ev = typeof tags === 'function' ? tags(m) : tags; d.step(ev, T0 + (o.c0 || 0) + m, m, info); } return m; }
const R = (id, kind, o) => Object.assign({ id, name: 'Regla ' + id, category: 'process', severity: 'warning', kind, enabled: true, when: 'A', forMs: 0, clearForMs: 0 }, o);
const mk = (rules) => { const d = D.createDiag({ kb: K.get }); (rules || []).forEach(r => d.add(r)); return d; };
const keys = d => d.list().filter(x => x.source !== 'program').map(x => x.id);

// ── V: reglas válidas e inválidas ─────────────────────────────────────────────────────────────────────────────
blk('V', () => {
  check('V1 una regla válida se acepta', !!D.validateRule(R('D0001', 'cond')).rule);
  const bad = (n, r) => { const v = D.validateRule(r); check(n, !v.rule && v.errors.length > 0, v.errors); };
  bad('V2 id inválido', R('X1', 'cond')); bad('V3 tipo desconocido', R('D0001', 'magia')); bad('V4 expresión con error de sintaxis', R('D0001', 'cond', { when: 'A &&' }));
  bad('V5 expresión demasiado larga', R('D0001', 'cond', { when: 'A' + ' || A'.repeat(80) })); bad('V6 severidad inválida', R('D0001', 'cond', { severity: 'enorme' }));
  bad('V7 demasiadas variables', R('D0001', 'cond', { vars: Array.from({ length: 7 }, (_, i) => ({ name: 'v' + i, expr: 'A' })) }));
  bad('V8 variable con nombre reservado SYS_', R('D0001', 'cond', { vars: [{ name: 'SYS_RUN', expr: '1' }] })); bad('V9 sequence con un solo paso', R('D0001', 'sequence', { steps: ['A'] }));
  bad('V10 retardo fuera de rango', R('D0001', 'cond', { forMs: 1e9 })); bad('V11 evidencia sin etiqueta', R('D0001', 'cond', { evidence: [{ label: '', expr: 'A' }] }));
  bad('V12 noResponse sin confirmación', R('D0001', 'noResponse', { withinMs: 1000 })); bad('V13 recurrence con count 1', R('D0001', 'recurrence', { count: 1 }));
  bad('V14 demasiadas causas', R('D0001', 'cond', { causes: Array.from({ length: 7 }, (_, i) => 'c' + i) })); bad('V15 kb con formato inválido', R('D0001', 'cond', { kb: ['A B!'] }));
  const v = D.validateRule(R('D0001', 'cond', { name: 'x\u0000y\u0007z<b>', msg: 'a\nb' })); check('V16 se eliminan caracteres de control del texto', v.rule && !/[\u0000-\u001f]/.test(v.rule.name + v.rule.msg) , v.rule);
  const w = D.validateRule(R('D0001', 'cond', { when: 'A && B' }), n => n === 'A'); check('V17 aviso (no error) de TAGs inexistentes', w.rule && w.missing.join() === 'B', w);
  // sin eval ni JavaScript: nada de lo que entra como expresión ejecuta código del host
  globalThis.__pwn = 0;
  ['constructor.constructor("globalThis.__pwn=1")()', 'this.constructor', '(function(){globalThis.__pwn=1})()', '__proto__', 'A.constructor', 'eval("globalThis.__pwn=1")', 'Function("globalThis.__pwn=1")()', 'process.exit(1)', '`x`', 'A;B'].forEach(s => {
    const d = mk([]); try { d.add(R('D0001', 'cond', { when: s })); } catch (e) { /* rechazada */ } try { d.step(mkTags({ A: 1 }), T0, 0, INFO(), true); } catch (e) { /* */ } });
  check('V18 las expresiones hostiles no ejecutan código (sin eval)', globalThis.__pwn === 0);
  const d2 = mk([]); let n = 0; try { for (let i = 1; i <= 60; i++) { d2.add(R('D' + String(i).padStart(4, '0'), 'cond')); n++; } } catch (e) { /* tope */ }
  check('V19 tope de reglas (' + D.LIM.RULES + ')', n === D.LIM.RULES, n);
  check('V20 id repetido o colisión con regla incorporada se rechaza', (() => { const d = mk([R('D0001', 'cond')]); let a = 0, b = 0; try { d.add(R('D0001', 'cond')); a = 1; } catch (e) { } try { d.add(R('S0001', 'cond')); b = 1; } catch (e) { } return !a && !b; })());
});

// ── Q: calidad de datos e información insuficiente ───────────────────────────────────────────────────────────
blk('Q', () => {
  ['BAD', 'UNCERTAIN', 'STALE', 'UNAVAILABLE'].forEach((q, i) => {
    const d = mk([R('D0001', 'cond', { when: 'A > 5', forMs: 1000 })]); run(d, mkTags({ A: { v: 99, q } }), 5000);
    check('Q' + (i + 1) + ' calidad ' + q + ': NO dispara y la regla queda en información insuficiente', !keys(d).includes('D0001') && d.statuses().D0001.status === 'insufficient' && d.statuses().D0001.missing.join().includes('A'), d.statuses().D0001);
  });
  { const d = mk([R('D0001', 'cond', { when: 'FANTASMA > 5' })]); run(d, mkTags({ A: 1 }), 2000); check('Q5 TAG inexistente: información insuficiente, indica «no existe»', d.statuses().D0001.status === 'insufficient' && /no existe/.test(d.statuses().D0001.missing.join()), d.statuses().D0001); }
  { const d = mk([R('D0001', 'cond', { when: 'A > 5', forMs: 0, clearForMs: 0 })]); run(d, mkTags({ A: 9 }), 1000); check('Q6 se activa con dato bueno', keys(d).includes('D0001'));
    run(d, mkTags({ A: { v: 0, q: 'BAD' } }), 3000, { m0: 1000 }); check('Q7 con dato BAD el diagnóstico activo NO se limpia: se conserva y se marca «sin dato»', keys(d).includes('D0001') && d.list()[0].dataLost === true);
    run(d, mkTags({ A: 0 }), 1000, { m0: 4000 }); check('Q8 con dato bueno y condición normal se cierra y pasa al historial', !keys(d).includes('D0001') && d.history().length === 1 && d.history()[0].state === 'CLEARED'); }
  { const d = mk([R('D0001', 'cond', { when: 'A > 5', forMs: 3000 })]); let m = run(d, mkTags({ A: 9 }), 2000); m = run(d, mkTags({ A: { v: 9, q: 'BAD' } }), 10000, { m0: m });
    check('Q9 el tiempo sin dato NO cuenta para el retardo (2 s observados de 3 s)', !keys(d).includes('D0001')); m = run(d, mkTags({ A: 9 }), 500, { m0: m }); check('Q10 tras recuperar el dato faltan ~1 s (no se dispara de inmediato)', !keys(d).includes('D0001'));
    m = run(d, mkTags({ A: 9 }), 1500, { m0: m }); check('Q11 completado el retardo se activa', keys(d).includes('D0001')); check('Q12 tras un hueco de datos el inicio se marca como NO observado', d.list()[0].sinceObserved === false, d.list()[0]); }
  { const d = mk([R('D0001', 'cond', { when: 'A > 5' })]); const ev = mkTags({ A: 9 }); run(d, ev, 1000); const s = d.list()[0]; check('Q13 un diagnóstico que ya era verdadero al iniciar se marca como inicio NO observado', s.sinceObserved === false);
    const d2 = mk([R('D0001', 'cond', { when: 'A > 5' })]); let m = run(d2, mkTags({ A: 0 }), 1000); run(d2, mkTags({ A: 9 }), 1000, { m0: m }); check('Q14 una transición vista (normal→anormal) se marca como observada', d2.list()[0].sinceObserved === true); }
  { const d = mk([R('D0001', 'cond', { when: 'A > 5 && B > 5' })]); run(d, mkTags({ A: 0, B: { v: 9, q: 'BAD' } }), 1000); check('Q15 lógica de 3 valores: falso Y desconocido = falso (se evalúa, no es insuficiente)', d.statuses().D0001.status === 'ok');
    const d2 = mk([R('D0001', 'cond', { when: 'A > 5 && B > 5' })]); run(d2, mkTags({ A: 9, B: { v: 9, q: 'BAD' } }), 1000); check('Q16 verdadero Y desconocido = desconocido (insuficiente)', d2.statuses().D0001.status === 'insufficient'); }
  { const d = mk([R('D0001', 'cond', { when: '!A.ok' })]); run(d, mkTags({ A: { v: 1, q: 'BAD' } }), 1000); check('Q17 reglas sobre la calidad (A.ok) funcionan con dato malo', keys(d).includes('D0001')); }
  { const d = mk([R('D0001', 'cond', { when: 'D > 5' })]); const ev = mkTags({ A: 9 }); run(d, ev, 1000); check('Q18 sin información del enlace las reglas SYS_ quedan insuficientes (no se supone nada)', (() => { const e = D.createDiag({}); e.step({}, T0, 0, undefined, true); return e.statuses().S0001.status === 'insufficient'; })()); }
});

// ── D: retardos, filtrado de rebotes y reloj ─────────────────────────────────────────────────────────────────
blk('D', () => {
  { const d = mk([R('D0001', 'cond', { when: 'A', forMs: 3000, clearForMs: 2000 })]); let m = 0; const ev1 = mkTags({ A: 1 }), ev0 = mkTags({ A: 0 });
    m = run(d, ev0, 1000); m = run(d, ev1, 2500, { m0: m }); check('D1 no se activa antes del retardo', !keys(d).includes('D0001')); m = run(d, ev1, 1000, { m0: m }); check('D2 se activa al cumplir el retardo', keys(d).includes('D0001'));
    m = run(d, ev0, 1500, { m0: m }); check('D3 no se limpia antes de clearForMs', keys(d).includes('D0001')); m = run(d, ev0, 1000, { m0: m }); check('D4 se limpia al cumplirse clearForMs', !keys(d).includes('D0001')); }
  { const d = mk([R('D0001', 'cond', { when: 'A', forMs: 3000 })]); let m = 0; for (let i = 0; i < 20; i++) { m = run(d, mkTags({ A: 1 }), 2000, { m0: m }); m = run(d, mkTags({ A: 0 }), 500, { m0: m }); } check('D5 una condición intermitente más corta que el retardo no dispara (sin falso positivo)', d.history().length === 0 && !keys(d).includes('D0001')); }
  { const d = mk([R('D0001', 'cond', { when: 'A', forMs: 5000 })]); let m = run(d, mkTags({ A: 1 }), 2000);
    // el reloj civil retrocede 1 h y luego adelanta 1 día; el monotónico sigue su curso normal
    m = run(d, mkTags({ A: 1 }), 1500, { m0: m, c0: -3600000 }); check('K1 retroceso del reloj civil: el retardo (monotónico) no se reinicia ni se acorta', !keys(d).includes('D0001'));
    m = run(d, mkTags({ A: 1 }), 2000, { m0: m, c0: 86400000 }); check('K2 tras un salto civil hacia adelante se activa en el instante monotónico correcto (5 s)', keys(d).includes('D0001'), d.list()[0]);
    check('K3 las marcas civiles mostradas son números finitos', isFinite(d.list()[0].detectedAt) && isFinite(d.list()[0].since)); }
  { const d = mk([R('D0001', 'cond', { when: 'A', forMs: 2500 })]); const ev = mkTags({ A: 1 }); let t = T0; for (let i = 0; i < 6; i++) { t += (i === 2 ? -7200000 : 500); d.step(ev, t, undefined); }
    check('K4 sin reloj monotónico inyectado: un retroceso civil no inventa tiempo ni lo borra (deriva de saltos positivos)', !keys(d).includes('D0001')); for (let i = 0; i < 6; i++) { t += 500; d.step(ev, t, undefined); } check('K5 y luego se activa con el tiempo realmente transcurrido', keys(d).includes('D0001')); }
  { const d = mk([R('D0001', 'cond', { when: 'A' })]); let m = run(d, mkTags({ A: 1 }), 2000, { step: 100 }); const s = d.stats(); check('D6 la frecuencia de evaluación está acotada (mín. 500 ms)', s.evals <= 5 && s.skipped > 10, s); }
});

// ── Tipos de regla ───────────────────────────────────────────────────────────────────────────────────────────
blk('T', () => {
  { const d = mk([R('D0001', 'noResponse', { when: 'CMD', expect: 'FB', withinMs: 3000 })]); let m = run(d, mkTags({ CMD: 0, FB: 0 }), 1000); m = run(d, mkTags({ CMD: 1, FB: 0 }), 2500, { m0: m }); check('T1 noResponse: antes de la ventana no dispara', !keys(d).includes('D0001'));
    m = run(d, mkTags({ CMD: 1, FB: 0 }), 1000, { m0: m }); check('T2 noResponse: vencida la ventana sin confirmación, dispara', keys(d).includes('D0001'));
    m = run(d, mkTags({ CMD: 1, FB: 1 }), 1000, { m0: m }); check('T3 noResponse: la confirmación tardía cierra el diagnóstico', !keys(d).includes('D0001'));
    m = run(d, mkTags({ CMD: 0, FB: 0 }), 1000, { m0: m }); m = run(d, mkTags({ CMD: 1, FB: 1 }), 5000, { m0: m }); check('T4 noResponse: orden confirmada a tiempo no genera diagnóstico (sin falso positivo)', !keys(d).includes('D0001') && d.history().length === 1); }
  { const d = mk([R('D0001', 'noChange', { when: 'RUN', expect: 'LVL', minDelta: 2, withinMs: 5000 })]); let v = 10; const f = () => mkTags({ RUN: 1, LVL: v }); let m = 0;
    for (let i = 0; i < 20; i++) { v += 1; m = run(d, f, 1000, { m0: m }); } check('T5 noChange: valor que evoluciona no dispara', !keys(d).includes('D0001') && d.history().length === 0);
    m = run(d, f, 6000, { m0: m }); check('T6 noChange: valor sin evolución en la ventana, dispara', keys(d).includes('D0001'));
    v += 5; m = run(d, f, 1000, { m0: m }); check('T7 noChange: el valor vuelve a evolucionar y el diagnóstico se cierra', !keys(d).includes('D0001'));
    m = run(d, mkTags({ RUN: 0, LVL: v }), 20000, { m0: m }); check('T8 noChange: sin condición de marcha no hay diagnóstico (habilitación)', !keys(d).includes('D0001')); }
  { const d = mk([R('D0001', 'recurrence', { when: 'A', count: 3, withinMs: 10000 })]); let m = run(d, mkTags({ A: 0 }), 500); for (let i = 0; i < 2; i++) { m = run(d, mkTags({ A: 1 }), 500, { m0: m }); m = run(d, mkTags({ A: 0 }), 500, { m0: m }); }
    check('T9 recurrence: 2 repeticiones de 3 no disparan', !keys(d).includes('D0001')); m = run(d, mkTags({ A: 1 }), 500, { m0: m }); check('T10 recurrence: la 3.ª repetición dispara', keys(d).includes('D0001'));
    m = run(d, mkTags({ A: 0 }), 15000, { m0: m }); check('T11 recurrence: pasada la ventana el diagnóstico se cierra', !keys(d).includes('D0001'));
    const d2 = mk([R('D0001', 'recurrence', { when: 'A', count: 3, withinMs: 10000 })]); let m2 = run(d2, mkTags({ A: 1 }), 20000); check('T12 recurrence: un nivel sostenido NO cuenta como repeticiones (solo flancos observados)', !keys(d2).includes('D0001')); }
  { const d = mk([R('D0001', 'sequence', { steps: ['S0', 'S1', 'S2'], withinMs: 3000 })]); let m = run(d, mkTags({ S0: 0, S1: 0, S2: 0 }), 1000);
    m = run(d, mkTags({ S0: 1, S1: 1, S2: 0 }), 2000, { m0: m }); m = run(d, mkTags({ S0: 1, S1: 1, S2: 1 }), 1000, { m0: m }); m = run(d, mkTags({ S0: 1, S1: 1, S2: 1 }), 6000, { m0: m });
    check('T13 sequence completa a tiempo: sin diagnóstico', !keys(d).includes('D0001') && d.history().length === 0);
    m = run(d, mkTags({ S0: 0, S1: 0, S2: 0 }), 1000, { m0: m }); m = run(d, mkTags({ S0: 1, S1: 1, S2: 0 }), 4500, { m0: m }); check('T14 sequence detenida en la 3.ª etapa: dispara', keys(d).includes('D0001'));
    m = run(d, mkTags({ S0: 0, S1: 0, S2: 0 }), 1000, { m0: m }); check('T15 sequence: al abortarse la secuencia (paso 0 en falso) se cierra', !keys(d).includes('D0001')); }
  { const d = mk([R('D0001', 'cond', { vars: [{ name: 'n', expr: 'A + B + C' }, { name: 'dos', expr: 'n > 1' }], when: 'dos', enable: 'SYS_RUN == 1' })]); run(d, mkTags({ A: 1, B: 1, C: 0 }), 1000); check('T16 variables derivadas encadenadas y habilitación', keys(d).includes('D0001'));
    run(d, mkTags({ A: 1, B: 1, C: 0 }), 2000, { info: INFO({ snap: { run: 0, scan: 1 } }), m0: 1000 }); check('T17 si la habilitación es falsa la regla queda «no aplica» y cierra el diagnóstico', !keys(d).includes('D0001') && d.statuses().D0001.status === 'na'); }
  { const d = mk([R('D0001', 'cond', { when: 'A', evidence: [{ label: 'A', expr: 'A' }, { label: 'x2', expr: 'A * 2' }], causes: ['c1'], checks: ['v1'], kb: ['process.no_response'], expected: 'e', detected: 'dd' })]); run(d, mkTags({ A: 7 }), 1000);
    const x = d.list()[0]; check('T18 el diagnóstico trae id, título, categoría, severidad, estado, regla, TAGs, evidencia, esperado/detectado, causas, verificaciones y manual',
      x.id && x.title && x.category && x.severity && x.state === 'ACTIVE' && x.rule && x.tags.join() === 'A' && x.evidence.length === 2 && x.evidence[1].text === '14' && x.expected === 'e' && x.detected === 'dd' && x.causes[0] === 'c1' && x.checks[0] === 'v1' && x.manual.length === 1 && x.manual[0].refs.length >= 1, x);
    check('T19 separa hecho observado (evidencia), inferencia y hipótesis (causas)', x.evidence.length && typeof x.inference === 'string' && Array.isArray(x.causes) && !/%/.test(JSON.stringify(x.evidence)) && !('confidence' in x)); }
});

// ── Reglas del sistema, comunicaciones y recuperación ────────────────────────────────────────────────────────
blk('S', () => {
  const d = mk([R('D0001', 'noChange', { when: 'A', expect: 'V', minDelta: 1, withinMs: 8000 })]); let v = 0; const f = () => mkTags({ A: 1, V: v }); let m = 0;
  for (let i = 0; i < 10; i++) { v++; m = run(d, f, 1000, { m0: m }); }
  m = run(d, f, 4000, { m0: m, info: INFO({ link: { state: 'lost', ageMs: 9000, scanFrozen: false }, snap: null }) });
  check('S1 enlace perdido ≥ 3 s: S0001 crítico', keys(d).includes('S0001') && d.list().find(x => x.id === 'S0001').severity === 'critical');
  check('S2 con el enlace perdido NO se inventan diagnósticos de proceso (datos UNAVAILABLE)', !keys(d).includes('D0001'));
  const lost = mkTags({ A: { v: null, q: 'UNAVAILABLE' }, V: { v: null, q: 'UNAVAILABLE' } });
  m = run(d, lost, 20000, { m0: m, info: INFO({ link: { state: 'lost', ageMs: 9000, scanFrozen: false }, snap: null }) });
  m = run(d, f, 2500, { m0: m }); check('S3 recuperación: S0001 se cierra y queda en el historial', !keys(d).includes('S0001') && d.history().some(x => x.id === 'S0001' && x.state === 'CLEARED'));
  check('S4 tras recuperar el enlace no hay falso positivo inmediato de proceso (el tiempo sin dato no cuenta)', !keys(d).includes('D0001'), d.list().map(x => x.id));
  const d2 = mk([]); run(d2, mkTags({ A: 1 }), 4000, { info: INFO({ link: { state: 'ok', ageMs: 10, scanFrozen: true } }) }); check('S5 RUN con scan congelado: S0003', keys(d2).includes('S0003'));
  const d3 = mk([]); run(d3, mkTags({ A: 1 }), 3000, { info: INFO({ snap: { run: 0, scan: 5 } }) }); check('S6 PLC en STOP: S0004 informativo', keys(d3).includes('S0004') && d3.list().find(x => x.id === 'S0004').severity === 'info');
  const d4 = mk([]); run(d4, mkTags({ A: { v: null, q: 'UNAVAILABLE' }, B: 1 }), 6000); check('S7 TAG sin dato con enlace sano: S0005', keys(d4).includes('S0005'));
  const d5 = mk([]); run(d5, mkTags({ A: 1 }), 1000, { info: INFO({ cfg: { alarmTags: ['T9999'], histTags: [] } }) }); check('S8 alarma que apunta a un TAG inexistente: S0006', keys(d5).includes('S0006'));
  const d6 = mk([]); run(d6, mkTags({ A: 1 }), 1000, { info: INFO({ hist: { errors: 2, clockJumps: 0 } }) }); check('S9 error del historial: S0007', keys(d6).includes('S0007'));
  const d7 = mk([]); let mm = run(d7, mkTags({ A: 1 }), 1000); for (let i = 0; i < 2; i++) { mm = run(d7, mkTags({ A: 1 }), 1000, { m0: mm, info: INFO({ clockJumpNew: true, hist: { errors: 0, clockJumps: i + 1 } }) }); mm = run(d7, mkTags({ A: 1 }), 1000, { m0: mm }); }
  check('S10 saltos repetidos del reloj: S0008 informativo', keys(d7).includes('S0008'));
  const d8 = mk([]); d8.setEnabled('S0001', false); run(d8, mkTags({ A: 1 }), 5000, { info: INFO({ link: { state: 'lost', ageMs: 9e3 }, snap: null }) }); check('S11 una regla del sistema puede deshabilitarse', !keys(d8).includes('S0001') && d8.availability().disabled === 1);
  check('S12 disponibilidad: cuenta reglas evaluadas/insuficientes/no aplica sin porcentajes de confianza', (() => { const a = mk([R('D0001', 'cond', { when: 'FANTASMA' })]); run(a, mkTags({ A: 1 }), 1000); const v = a.availability(); return v.rules === 9 && v.insufficient >= 1 && !JSON.stringify(v).includes('conf'); })());
});

// ── Falsos positivos: operación normal prolongada de los ejemplos ────────────────────────────────────────────
const EX = path.join(__dirname, '..', 'examples', 'diagnostico');
const exLoad = n => { const d = D.createDiag({ kb: K.get }); d.importText(fs.readFileSync(path.join(EX, n + '.json'), 'utf8')); return d; };
blk('F', () => {
  { const d = exLoad('tanque_bomba'); let lvl = 20, pump = 0; const f = () => { if (pump) lvl = Math.min(90, lvl + 0.1); else lvl = Math.max(15, lvl - 0.075); if (lvl >= 85) pump = 0; if (lvl <= 25) pump = 1; return mkTags({ BOMBA_ON: pump, NIVEL: lvl, NIVEL_ALTO: lvl >= 85 ? 1 : 0, NIVEL_BAJO: lvl <= 18 ? 1 : 0, FLUJO: pump }); };
    run(d, f, 3600000, { step: 500 }); check('F1 tanque+bomba: 1 h de operación normal sin diagnósticos ni historial', keys(d).length === 0 && d.history().length === 0, d.list().map(x => x.id)); }
  { const d = exLoad('tanque_bomba'); let lvl = 40; const f = (m) => mkTags({ BOMBA_ON: 1, NIVEL: 40, NIVEL_ALTO: 0, NIVEL_BAJO: 0, FLUJO: 1 }); run(d, f, 40000);
    check('F2 tanque: bomba en marcha con nivel inmóvil 40 s → D0001 (nivel no evoluciona)', keys(d).includes('D0001') && d.list().find(x => x.id === 'D0001').kbText.length === 1); }
  { const d = exLoad('tanque_bomba'); run(d, mkTags({ BOMBA_ON: 1, NIVEL: 40, NIVEL_ALTO: 0, NIVEL_BAJO: 0, FLUJO: { v: 0, q: 'UNCERTAIN' } }), 20000, { info: INFO({ snap: { run: 0, scan: 5 } }) }); check('F3 tanque: PLC en STOP (valores congelados, calidad UNCERTAIN) no produce diagnósticos de proceso', !keys(d).some(k => /^D/.test(k)), keys(d)); }
  { const d = exLoad('tanque_bomba'); run(d, mkTags({ BOMBA_ON: 1, NIVEL: 50, NIVEL_ALTO: 1, NIVEL_BAJO: 1, FLUJO: 1 }), 3000); check('F4 tanque: sensores de nivel contradictorios → D0002 crítico', keys(d).includes('D0002')); }
  { const d = exLoad('tanque_bomba'); run(d, mkTags({ BOMBA_ON: 1, NIVEL: 50, NIVEL_ALTO: 0, NIVEL_BAJO: 0, FLUJO: 0 }), 7000); check('F5 tanque: bomba sin caudal en 5 s → D0003', keys(d).includes('D0003')); }
  { const d = exLoad('porton'); run(d, mkTags({ ABRIR: 1, CERRAR: 0, FC_ABIERTO: 0, FC_CERRADO: 0, MOTOR_ON: 1 }), 16000); check('F6 portón: no llega al final de carrera de abierto en 15 s → D0001', keys(d).includes('D0001'));
    const e = exLoad('porton'); run(e, (m) => mkTags({ ABRIR: m < 8000 ? 1 : 0, CERRAR: 0, FC_ABIERTO: m >= 6000 ? 1 : 0, FC_CERRADO: 0, MOTOR_ON: m < 8000 ? 1 : 0 }), 30000); check('F7 portón: apertura normal (llega en 6 s) sin diagnósticos', keys(e).length === 0, e.list().map(x => x.id)); }
  { const d = exLoad('cinta'); run(d, mkTags({ MOTOR_CMD: 1, MOTOR_ON: 0, VEL_OK: 0, PARO_EMERG: 0, TERMICO: 0 }), 4000); check('F8 cinta: orden sin confirmación del contactor → D0001', keys(d).includes('D0001'));
    const e = exLoad('cinta'); run(e, mkTags({ MOTOR_CMD: 1, MOTOR_ON: 0, VEL_OK: 0, PARO_EMERG: 1, TERMICO: 0 }), 10000); check('F9 cinta: con paro de emergencia no hay falso positivo de falta de confirmación', !keys(e).includes('D0001'));
    const g = exLoad('cinta'); run(g, (m) => mkTags({ MOTOR_CMD: 1, MOTOR_ON: m >= 1000 ? 1 : 0, VEL_OK: m >= 3000 ? 1 : 0, PARO_EMERG: 0, TERMICO: 0 }), 30000); check('F10 cinta: arranque normal sin diagnósticos', keys(g).length === 0, g.list().map(x => x.id));
    const h = exLoad('cinta'); run(h, mkTags({ MOTOR_CMD: 1, MOTOR_ON: 1, VEL_OK: 0, PARO_EMERG: 0, TERMICO: 0 }), 10000); check('F11 cinta: arranque sin llegar a velocidad → D0002 (secuencia incompleta)', keys(h).includes('D0002')); }
  { const d = exLoad('semaforo'); let m = 0; const ciclo = (t) => { const s = Math.floor(t / 1000) % 12; return mkTags({ LUZ_VERDE: s < 5 ? 1 : 0, LUZ_AMARILLA: s >= 5 && s < 7 ? 1 : 0, LUZ_ROJA: s >= 7 ? 1 : 0 }); }; run(d, ciclo, 600000); check('F12 semáforo: 10 min de ciclo normal sin diagnósticos', keys(d).length === 0, d.list().map(x => x.id));
    const e = exLoad('semaforo'); run(e, mkTags({ LUZ_VERDE: 1, LUZ_AMARILLA: 0, LUZ_ROJA: 1 }), 2000); check('F13 semáforo: dos luces encendidas → D0001 crítico', keys(e).includes('D0001'));
    const g = exLoad('semaforo'); run(g, mkTags({ LUZ_VERDE: 0, LUZ_AMARILLA: 0, LUZ_ROJA: 0 }), 4000); check('F14 semáforo: todo apagado con RUN → D0002', keys(g).includes('D0002'));
    const h = exLoad('semaforo'); run(h, mkTags({ LUZ_VERDE: 0, LUZ_AMARILLA: 0, LUZ_ROJA: 0 }), 10000, { info: INFO({ snap: { run: 0, scan: 1 } }) }); check('F15 semáforo: apagado con el PLC en STOP es normal (habilitación)', !keys(h).includes('D0002')); }
  { const d = exLoad('comunicaciones'); run(d, mkTags({ NIVEL: { v: 1, q: 'UNCERTAIN' }, TEMPERATURA: 20 }), 8000); check('F16 comunicaciones: calidad dudosa con enlace sano → D0001', keys(d).includes('D0001'));
    const e = exLoad('comunicaciones'); let m = 0; for (let i = 0; i < 3; i++) { m = run(e, mkTags({ NIVEL: 1, TEMPERATURA: 20 + i }), 3000, { m0: m }); m = run(e, mkTags({ NIVEL: { v: null, q: 'UNAVAILABLE' }, TEMPERATURA: { v: null, q: 'UNAVAILABLE' } }), 2000, { m0: m, info: INFO({ link: { state: 'lost', ageMs: 9e3 }, snap: null }) }); }
    check('F17 comunicaciones: 3 pérdidas del enlace en 10 min → D0002 «enlace inestable»', keys(e).includes('D0002'), e.list().map(x => x.id)); }
  const names = fs.readdirSync(EX).filter(n => /\.json$/.test(n) && !/\.tags\./.test(n));
  names.forEach((n, i) => { const j = JSON.parse(fs.readFileSync(path.join(EX, n), 'utf8')); const t = JSON.parse(fs.readFileSync(path.join(EX, n.replace('.json', '.tags.json')), 'utf8')).tags;
    const d = D.createDiag({ kb: K.get }); d.importText(JSON.stringify(j)); const unk = d.unknownTags(nm => t.includes(nm)); const kbBad = j.rules.flatMap(r => r.kb).filter(k => !K.get(k));
    check('F' + (18 + i) + ' ejemplo ' + n + ': TAGs declarados cubren todas las referencias y la base de conocimiento existe', unk.length === 0 && kbBad.length === 0, { unk, kbBad }); });
});

// ── P: persistencia ──────────────────────────────────────────────────────────────────────────────────────────
blk('P', () => {
  const d = mk([R('D0001', 'cond', { when: 'A' })]); run(d, mkTags({ A: 1 }), 1000); run(d, mkTags({ A: 0 }), 1000, { m0: 1000 }); run(d, mkTags({ A: 1 }), 1000, { m0: 2000 });
  const st = d.exportState(); check('P1 exportState incluye el historial y el diagnóstico activo cerrado por fin de observación', st.history.length === 2 && st.history[0].state === 'CLOSED' && /instante de normalización desconocido/.test(st.history[0].closeReason), st.history.map(h => h.state));
  const e = mk([R('D0001', 'cond', { when: 'A' })]); check('P2 importState restaura el historial', e.importState(JSON.parse(JSON.stringify(st))) && e.history().length === 2);
  check('P3 los diagnósticos activos NO se restauran como activos (se reevalúan en vivo)', e.list().filter(x => x.source !== 'program').length === 0);
  run(e, mkTags({ A: 1 }), 1000); check('P4 el contador de ocurrencias continúa (no repite claves)', e.list()[0].key === 'D0001#3', e.list()[0].key);
  const c = mk([]); check('P5 importState rechaza formatos ajenos', !c.importState({ version: 9 }) && !c.importState(null) && !c.importState({ version: 1, history: 'x' }));
  const hostile = JSON.parse(JSON.stringify(st)); hostile.occ = { __proto__: 5, 'D0001': -4, 'X': 1 }; hostile.history.push(null, 5, { key: 1 }); check('P6 estado hostil: se descartan entradas inválidas', (() => { const z = mk([]); z.importState(hostile); return z.history().length === 2; })());
  const f = mk([R('D0001', 'cond', { when: 'A' })]); for (let i = 0; i < 260; i++) { run(f, mkTags({ A: 1 }), 500, { m0: i * 2000 }); run(f, mkTags({ A: 0 }), 500, { m0: i * 2000 + 500 }); } check('P7 el historial de diagnósticos está acotado (' + D.LIM.HIST + ')', f.history().length === D.LIM.HIST && f.exportState().history.length <= D.LIM.HIST, f.history().length);
  const g = mk([R('D0001', 'cond', { when: 'A', causes: ['x'] })]); const j = g.toJSON(); const h = D.createDiag({}); h.load(JSON.parse(JSON.stringify(j))); check('P8 toJSON/load ida y vuelta conserva las reglas', JSON.stringify(h.toJSON()) === JSON.stringify(j));
  const size = JSON.stringify(f.exportState()).length; check('P9 tamaño del estado persistido acotado (< 200 kB con 200 entradas)', size < 200000, size);
  const p = mk([R('D0001', 'cond', { when: 'A' })]); run(p, mkTags({ A: 1 }), 500); p.remove('D0001'); run(p, mkTags({ A: 1 }), 500, { m0: 500 }); check('P10 al eliminar una regla con diagnóstico activo, se cierra con el motivo', !keys(p).includes('D0001') && /deshabilitada o eliminada/.test(p.history()[0].closeReason));
});

// ── H: importación hostil ────────────────────────────────────────────────────────────────────────────────────
blk('H', () => {
  const good = JSON.parse(fs.readFileSync(path.join(EX, 'tanque_bomba.json'), 'utf8'));
  const rej = (n, t, mode) => { const d = mk([R('D0099', 'cond', { name: 'previa' })]); const before = d.exportText(); let thrown = null; try { d.importText(typeof t === 'string' ? t : JSON.stringify(t), { mode }); } catch (e) { thrown = e; } check(n, thrown && d.exportText() === before, thrown && thrown.message); };
  rej('H1 no es JSON', 'hola {'); rej('H2 formato ajeno', { version: 1, kind: 'otra-cosa', rules: [] }); rej('H3 versión desconocida', { version: 2, kind: 'plc-core-mde.diag.rules', rules: [] });
  rej('H4 sin lista de reglas', { version: 1, kind: 'plc-core-mde.diag.rules' }); rej('H5 archivo demasiado grande (JSON válido con relleno)', '{"version":1,"kind":"plc-core-mde.diag.rules","rules":[]}' + ' '.repeat(D.LIM.IMPORT));
  rej('H6 demasiadas reglas', { version: 1, kind: 'plc-core-mde.diag.rules', rules: Array.from({ length: 49 }, (_, i) => R('D' + String(i + 1).padStart(4, '0'), 'cond')) });
  rej('H7 una regla inválida entre válidas: todo se rechaza (transaccional)', { version: 1, kind: 'plc-core-mde.diag.rules', rules: [good.rules[0], R('D0777', 'cond', { when: '((' })] });
  rej('H8 ids repetidos', { version: 1, kind: 'plc-core-mde.diag.rules', rules: [good.rules[0], good.rules[0]] });
  rej('H9 clave __proto__ en una regla', '{"version":1,"kind":"plc-core-mde.diag.rules","rules":[{"__proto__":{"x":1},"id":"D0001","name":"x","category":"process","severity":"info","kind":"cond","when":"A"}]}');
  rej('H10 regla que choca con una incorporada', { version: 1, kind: 'plc-core-mde.diag.rules', rules: [R('S0001', 'cond')] });
  rej('H11 complejidad total excesiva', { version: 1, kind: 'plc-core-mde.diag.rules', rules: Array.from({ length: 48 }, (_, i) => R('D' + String(i + 1).padStart(4, '0'), 'cond', { when: Array(20).fill('A').join(' || '), vars: Array.from({ length: 6 }, (_, k) => ({ name: 'v' + k, expr: Array(20).fill('A').join(' + ') })), evidence: Array.from({ length: 8 }, (_, k) => ({ label: 'e' + k, expr: Array(20).fill('A').join(' + ') })) })) });
  rej('H12 tipos erróneos (número en lugar de texto)', { version: 1, kind: 'plc-core-mde.diag.rules', rules: [{ id: 'D0001', name: 7, category: 'process', severity: 'info', kind: 'cond', when: 5 }] });
  { const d = mk([R('D0099', 'cond')]); const n = d.importText(JSON.stringify(good), { mode: 'merge' }); check('H13 merge conserva las existentes y suma las nuevas', n === 6 && d.rules().length === 7); }
  { const d = mk([R('D0001', 'cond')]); d.importText(JSON.stringify(good), { mode: 'merge' }); check('H14 merge reasigna los ids repetidos', new Set(d.rules().map(r => r.id)).size === 7); }
  { const d = mk([]); d.importText(JSON.stringify(Object.assign({}, good, { builtinDisabled: ['S0001', '__proto__', 'Z9'] }))); check('H15 replace restaura solo reglas incorporadas válidas deshabilitadas', d.availability().disabled === 1); }
  { const d = mk([]); d.importText(JSON.stringify({ version: 1, kind: 'plc-core-mde.diag.rules', rules: [R('D0001', 'cond', { name: '<img src=x onerror=alert(1)>' })], extra: { a: 1 } })); check('H16 campos desconocidos se ignoran y el texto se guarda tal cual (la UI lo muestra con textContent)', d.rules()[0].name.includes('<img') && !('extra' in d.toJSON())); }
});

// ── Análisis estático del programa ───────────────────────────────────────────────────────────────────────────
blk('G', () => {
  const N = (type, o) => Object.assign({ id: 0, type, in1: null, in2: null, outputs: [], preset: 0, outIdx: 0 }, o);
  const ir = nodes => ({ program: { nodes: nodes.map((n, i) => Object.assign({ id: i + 1 }, n)) } });
  const ids = (nodes) => D.analyzeProgram(ir(nodes)).map(f => f.ruleKey + (f.severity === 'info' ? 'i' : ''));
  check('G1 salida escrita por dos bloques → L0001', ids([N('input1', { outputs: [1, 2] }), N('output1', { in1: 0, address: { area: 'Y', index: 0 } }), N('output1', { in1: 0, address: { area: 'Y', index: 0 } })]).includes('L0001'));
  check('G2 referencia a bloque inexistente → L0002 crítico', D.analyzeProgram(ir([N('input1', { outputs: [1] }), N('not', { in1: 7 })])).some(f => f.ruleKey === 'L0002' && f.severity === 'critical'));
  check('G3 bloque con entrada sin conectar → L0003', ids([N('and', { in1: null, in2: null })]).includes('L0003'));
  check('G4 x AND NOT x → L0004', ids([N('input1', { outputs: [1, 2] }), N('not', { in1: 0, outputs: [2] }), N('and', { in1: 0, in2: 1, outputs: [3] }), N('output1', { in1: 2, address: { area: 'Y', index: 0 } })]).includes('L0004'));
  check('G5 lazo combinacional → L0005 aviso; lazo con memoria (RS) → L0005 informativo', ids([N('and', { in1: 1, in2: 0 }), N('not', { in1: 0 })]).includes('L0005') && ids([N('rs', { in1: 1, in2: 0 }), N('not', { in1: 0 })]).includes('L0005i'));
  check('G6 temporizador con preset 0 → L0006; contador sin preset → L0006', ids([N('input1', { outputs: [1] }), N('ton', { in1: 0, preset: 0, outputs: [2] }), N('output1', { in1: 1 })]).includes('L0006') && ids([N('input1', { outputs: [1] }), N('ctu', { in1: 0, preset: 0, outputs: [2] }), N('output1', { in1: 1 })]).includes('L0006'));
  check('G7 programas vacíos o inválidos no fallan', D.analyzeProgram(null).length === 0 && D.analyzeProgram({}).length === 0 && D.analyzeProgram({ program: { nodes: 'x' } }).length === 0);
  let hostile = Array.from({ length: 2001 }, () => N('and')); check('G8 programa gigante: se omite el análisis con un aviso (acotado)', D.analyzeProgram(ir(hostile)).length === 1);
  const chain = Array.from({ length: 1500 }, (_, i) => N('not', { in1: i === 0 ? 1499 : i - 1 })); check('G9 un lazo de 1500 bloques se resuelve sin desbordar la pila (Tarjan iterativo)', D.analyzeProgram(ir(chain)).some(f => f.ruleKey === 'L0005'));
  const exs = ['Control_Tanque_FBD.plc', 'Control_Tanque_Ladder.plc'].map(f => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'examples', f), 'utf8')));
  exs.forEach((p, i) => { const fs_ = D.analyzeProgram(p.ir).filter(f => f.severity !== 'info'); check('G' + (10 + i) + ' el programa de ejemplo ' + (i ? 'Ladder' : 'FBD') + ' no genera avisos (sin falsos positivos)', fs_.length === 0, fs_.map(f => f.id)); });
  const d = mk([]); d.setProgram(ir([N('and')])); check('G12 los hallazgos del programa aparecen como diagnósticos de lógica de origen «program» y con referencia al manual', d.list().some(x => x.source === 'program' && x.category === 'logic' && x.manual.length));
  d.setProgram(null); check('G13 al quitar el programa desaparecen', d.list().every(x => x.source !== 'program'));
});

// ── Seguridad: solo supervisa ────────────────────────────────────────────────────────────────────────────────
blk('W', () => {
  const src = ['scada_diag.js', 'scada_diag_kb.js'].map(f => fs.readFileSync(path.join(__dirname, '..', 'js', 'scada', f), 'utf8')).join('\n');
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  const forb = [/\bfetch\s*\(/, /XMLHttpRequest/, /WebSocket/, /sendBeacon/, /\beval\s*\(/, /new\s+Function/, /\.innerHTML\s*=/, /localStorage/, /indexedDB/, /document\./, /window\./, /\/api\/v1/, /\/plc\//, /\bPOST\b/, /importScripts/, /\bsetTimeout\b|\bsetInterval\b/];
  forb.forEach((re, i) => check('W' + (i + 1) + ' el motor y la base de conocimiento no contienen ' + re.source, !re.test(code)));
  check('W17 las únicas dependencias son hmi_expr.js (sin red ni servicios)', (code.match(/require\(['"][^'"]+['"]\)/g) || []).join() === "require('../hmi/hmi_expr.js')", code.match(/require\(['"][^'"]+['"]\)/g));
  // en ejecución: ninguna llamada de red ni escritura; los datos de entrada no se modifican (congelados)
  const calls = []; const saved = { fetch: globalThis.fetch, XMLHttpRequest: globalThis.XMLHttpRequest }; globalThis.fetch = () => { calls.push('fetch'); }; globalThis.XMLHttpRequest = function () { calls.push('xhr'); };
  const ev = mkTags({ A: 1, B: 0 }); Object.keys(ev).forEach(k => Object.freeze(ev[k])); Object.freeze(ev); const info = INFO(); Object.freeze(info.link); Object.freeze(info.snap); Object.freeze(info);
  const d = exLoad('tanque_bomba'); d.importText(fs.readFileSync(path.join(EX, 'comunicaciones.json'), 'utf8')); let thrown = null; try { run(d, ev, 60000, { info }); } catch (e) { thrown = e; }
  globalThis.fetch = saved.fetch; globalThis.XMLHttpRequest = saved.XMLHttpRequest;
  check('W18 al evaluar no hay llamadas de red y las entradas congeladas no se tocan', calls.length === 0 && !thrown, thrown && thrown.message);
  const api = Object.keys(d).join(' '); check('W19 la API del motor no expone funciones de escritura al PLC (cmd/run/stop/write/set/ack)', !/\b(cmd|run|stop|reload|write|vcmd|vset|ack|restart)\b/i.test(api.replace(/setEnabled|setProgram|importState|exportState/g, '')), api);
});

// ── Estrés y rendimiento ─────────────────────────────────────────────────────────────────────────────────────
blk('E', () => {
  const tags = {}; for (let i = 0; i < 200; i++) tags['TAG' + i] = i % 7; const ev = mkTags(tags);
  const rules = Array.from({ length: 48 }, (_, i) => R('D' + String(i + 1).padStart(4, '0'), ['cond', 'noChange', 'recurrence', 'noResponse', 'sequence'][i % 5], { when: Array.from({ length: 12 }, (_, k) => 'TAG' + ((i + k) % 200) + ' > ' + (k % 4)).join(' || '), expect: 'TAG' + (i % 200), minDelta: 1, withinMs: 5000, count: 3, steps: ['TAG1', 'TAG2', 'TAG3'], forMs: 1000, clearForMs: 1000, vars: [{ name: 'q', expr: 'TAG1 + TAG2 * TAG3' }], evidence: [{ label: 'a', expr: 'TAG1' }, { label: 'b', expr: 'q * 2' }] }));
  const d = D.createDiag({ kb: K.get, perf: () => Number(process.hrtime.bigint() / 1000n) / 1000 }); const lim = { n: 0 }; rules.forEach(r => { try { d.add(r); lim.n++; } catch (e) { lim.err = e.message; } });
  check('E1 48 reglas de complejidad alta se cargan', lim.n === 48, lim);
  const t0 = Date.now(); let m = 0; const f = (mm) => { const e2 = mkTags(Object.assign({}, tags, { TAG1: (mm / 500) % 3, TAG2: (mm / 700) % 2 })); return e2; };
  m = run(d, f, 600000, { step: 500 }); const dt = Date.now() - t0, s = d.stats();
  check('E2 1200 evaluaciones con 48 reglas × 200 TAGs en tiempo acotado (< 8 s)', dt < 8000 && s.evals >= 1199, { dt, evals: s.evals });
  check('E3 costo medio por evaluación < 15 ms en Node (acotado; el navegador del PLC evalúa cada 500 ms)', dt / s.evals < 15, dt / s.evals);
  check('E4 la memoria del motor está acotada (historial ≤ ' + D.LIM.HIST + ', activos ≤ ' + D.LIM.ACTIVE + ')', d.history().length <= D.LIM.HIST && d.list().length <= D.LIM.ACTIVE + D.LIM.FINDINGS, [d.history().length, d.list().length]);
  console.log('INFO costo por evaluación: medio ' + (dt / s.evals).toFixed(2) + ' ms, máximo ' + s.maxEvalCostMs.toFixed(2) + ' ms; estado persistido ' + JSON.stringify(d.exportState()).length + ' B; reglas ' + JSON.stringify(d.toJSON()).length + ' B');
  const mem0 = process.memoryUsage().heapUsed; const e = mk([R('D0001', 'cond', { when: 'A', forMs: 0, clearForMs: 0 })]); for (let i = 0; i < 20000; i++) run(e, mkTags({ A: i % 2 }), 500, { m0: i * 1000 }); global.gc && global.gc();
  check('E5 20 000 activaciones/cierres: historial acotado y sin crecimiento sin límite', e.history().length === D.LIM.HIST && (process.memoryUsage().heapUsed - mem0) < 80e6, process.memoryUsage().heapUsed - mem0);
  const huge = mkTags(Object.fromEntries(Array.from({ length: 500 }, (_, i) => ['N' + i, i]))); const g = mk([R('D0001', 'cond', { when: 'N499 > 0' })]); const a = Date.now(); run(g, huge, 5000); check('E6 500 TAGs: la evaluación sigue acotada', Date.now() - a < 500 && keys(g).includes('D0001'));
  const wide = mk([]); const evs = {}; for (let i = 0; i < 100; i++) { evs['T' + String(i + 1).padStart(4, '0')] = { id: 'T' + String(i + 1).padStart(4, '0'), name: 'X' + i, value: 1, raw: 1, quality: 'GOOD', text: '1' }; }
  let okAll = true; for (let i = 0; i < 100; i++) { try { wide.step(evs, T0 + i * 600, i * 600, INFO()); } catch (e2) { okAll = false; } } check('E7 pasos repetidos sin excepciones', okAll);
});

// ── Mutación: las pruebas deben detectar cambios que rompen el comportamiento ────────────────────────────────
blk('M', () => {
  const srcPath = path.join(__dirname, '..', 'js', 'scada', 'scada_diag.js'); const src = fs.readFileSync(srcPath, 'utf8');
  function load(code) { const m = { exports: {} }; const req = (p) => p.endsWith('hmi_expr.js') ? require('../js/hmi/hmi_expr.js') : require(p); new vm.Script('(function(module,require){' + code + '\n})').runInThisContext()(m, req); return m.exports; }
  function quick(DX) {
    const bad = []; const t = (n, f) => { try { if (!f()) bad.push(n); } catch (e) { bad.push(n + '!'); } };
    const mkq = rs => { const d = DX.createDiag({}); rs.forEach(r => d.add(r)); return d; }; const ks = d => d.list().map(x => x.id);
    t('delay', () => { const d = mkq([R('D0001', 'cond', { forMs: 3000 })]); run(d, mkTags({ A: 0 }), 500); run(d, mkTags({ A: 1 }), 2000, { m0: 500 }); return !ks(d).includes('D0001'); });
    t('clear', () => { const d = mkq([R('D0001', 'cond', { clearForMs: 3000 })]); run(d, mkTags({ A: 0 }), 500); let m = run(d, mkTags({ A: 1 }), 1000, { m0: 500 }); run(d, mkTags({ A: 0 }), 1500, { m0: m }); return ks(d).includes('D0001'); });
    t('gap', () => { const d = mkq([R('D0001', 'cond', { forMs: 3000 })]); let m = run(d, mkTags({ A: 1 }), 2000); m = run(d, mkTags({ A: { v: 1, q: 'BAD' } }), 10000, { m0: m }); run(d, mkTags({ A: 1 }), 500, { m0: m }); return !ks(d).includes('D0001'); });
    t('mono', () => { const d = mkq([R('D0001', 'cond', { forMs: 2500 })]); let c = T0; const ev = mkTags({ A: 1 }); for (let i = 0; i < 6; i++) { c += (i === 2 ? -7200000 : 500); d.step(ev, c, undefined); } const a = !ks(d).includes('D0001'); for (let i = 0; i < 6; i++) { c += 500; d.step(ev, c, undefined); } return a && ks(d).includes('D0001'); });
    t('quality', () => { const d = mkq([R('D0001', 'cond', { when: 'A > 5' })]); run(d, mkTags({ A: { v: 99, q: 'BAD' } }), 2000); return !ks(d).includes('D0001'); });
    t('unknown', () => { const d = mkq([R('D0001', 'cond', { when: 'A > 5 && B > 5' })]); run(d, mkTags({ A: 9, B: { v: 9, q: 'BAD' } }), 1000); return d.statuses().D0001.status === 'insufficient'; });
    t('keep', () => { const d = mkq([R('D0001', 'cond', { when: 'A > 5' })]); let m = run(d, mkTags({ A: 9 }), 1000); run(d, mkTags({ A: { v: 0, q: 'BAD' } }), 2000, { m0: m }); return ks(d).includes('D0001'); });
    t('recur', () => { const d = mkq([R('D0001', 'recurrence', { count: 3, withinMs: 10000 })]); let m = run(d, mkTags({ A: 0 }), 500); for (let i = 0; i < 2; i++) { m = run(d, mkTags({ A: 1 }), 500, { m0: m }); m = run(d, mkTags({ A: 0 }), 500, { m0: m }); } const a = !ks(d).includes('D0001'); run(d, mkTags({ A: 1 }), 500, { m0: m }); return a && ks(d).includes('D0001'); });
    t('sat', () => { const d = mkq([R('D0001', 'noResponse', { when: 'C', expect: 'F', withinMs: 2000 })]); let m = run(d, mkTags({ C: 1, F: 1 }), 500); run(d, mkTags({ C: 1, F: 0 }), 5000, { m0: m }); return !ks(d).includes('D0001'); });
    t('observed', () => { const d = mkq([R('D0001', 'cond')]); run(d, mkTags({ A: 1 }), 1000); return d.list()[0].sinceObserved === false; });
    t('import', () => { const d = mkq([]); try { d.importText('{"version":1,"kind":"plc-core-mde.diag.rules","rules":[]}' + ' '.repeat(D.LIM.IMPORT)); return false; } catch (e) { return true; } });
    t('proto', () => { const d = mkq([]); try { d.importText('{"version":1,"kind":"plc-core-mde.diag.rules","rules":[{"__proto__":{},"id":"D0001","name":"x","category":"process","severity":"info","kind":"cond","when":"A"}]}'); return false; } catch (e) { return true; } });
    t('histcap', () => { const d = mkq([R('D0001', 'cond')]); for (let i = 0; i < 230; i++) { run(d, mkTags({ A: 1 }), 500, { m0: i * 2000 }); run(d, mkTags({ A: 0 }), 500, { m0: i * 2000 + 500 }); } return d.history().length <= 200; });
    t('active', () => { const d = mkq([R('D0001', 'cond', { when: 'A', enable: 'B' })]); run(d, mkTags({ A: 1, B: 1 }), 1000); run(d, mkTags({ A: 1, B: 0 }), 1000, { m0: 1000 }); return !ks(d).includes('D0001'); });
    t('seq', () => { const d = mkq([R('D0001', 'sequence', { steps: ['S0', 'S1'], withinMs: 2000 })]); let m = run(d, mkTags({ S0: 1, S1: 0 }), 500); run(d, mkTags({ S0: 1, S1: 0 }), 3000, { m0: m }); return ks(d).includes('D0001'); });
    t('nochange', () => { const d = mkq([R('D0001', 'noChange', { when: 'A', expect: 'V', minDelta: 1, withinMs: 3000 })]); let v = 0, m = 0; for (let i = 0; i < 10; i++) { v++; m = run(d, () => mkTags({ A: 1, V: v }), 1000, { m0: m }); } return !ks(d).includes('D0001'); });
    t('mono2', () => { const d = mkq([R('D0001', 'cond', { forMs: 1000 })]); const i = INFO(); d.step(mkTags({ A: 0 }), T0, 1000, i, true); d.step(mkTags({ A: 1 }), T0 + 10, 100, i, true); d.step(mkTags({ A: 1 }), T0 + 20, 1500, i, true); return !ks(d).includes('D0001'); });
    t('persist', () => { const d = mkq([R('D0001', 'cond')]); run(d, mkTags({ A: 1 }), 1000); const e = DX.createDiag({}); e.add(R('D0001', 'cond')); const sx = d.exportState(); sx.occ = {}; e.importState(sx); run(e, mkTags({ A: 1 }), 1000); return e.list()[0].key === 'D0001#2'; });
    return bad;
  }
  const base = quick(D); check('M0 las comprobaciones rápidas pasan sobre el código original', base.length === 0, base);
  const muts = [
    ['retardo de activación ignorado', '(m - st.since) >= r.forMs', '(m - st.since) >= 0'], ['retardo de limpieza ignorado', 'm - st.clearSince >= r.clearForMs', 'true'],
    ['el tiempo sin dato cuenta', 'if (st.since !== null) st.since += dt;', ''], ['el reloj monotónico retrocede', 'if (lastM !== null && m < lastM) m = lastM;', ''], ['no deriva m de saltos positivos', 'if (lastT !== null && t > lastT) civM += t - lastT;', 'civM = t;'],
    ['calidad no GOOD se usa como valor', "good = e.quality === 'GOOD'", 'good = true'], ['desconocido se trata como falso', 'if (c === null) return { c: null, state: \'insufficient\'', 'if (c === null) c = false; if (c === null) return { c: null, state: \'insufficient\''],
    ['recurrence con >', 'c = st.stamps.length >= r.count', 'c = st.stamps.length > r.count'], ['noResponse sin memoria de confirmación', 'else if (st.sat) c = false;', ''], ['inicio siempre observado', 'st.onsetObserved = (st.prevC === false)', 'st.onsetObserved = true'],
    ['importación sin límite de tamaño', 'text.length > LIM.IMPORT', 'false'], ['sin filtro de claves peligrosas', "Object.keys(raw).some(function (k) { return BAD_KEYS[k]; })", 'false'],
    ['historial sin tope', 'if (hist.length > LIM.HIST) hist.length = LIM.HIST;', ''], ['habilitación ignorada', "if (en === false) return { c: false, state: 'na'", "if (false) return { c: false, state: 'na'"], ['sequence nunca dispara', 'else c = (m - st.stageM) >= r.withinMs;', 'else c = false;'],
    ['noChange no reinicia la ventana', 'if (Math.abs(v - st.base) >= r.minDelta) { st.base = v; st.winM = m; }', ''], ['contador de ocurrencias no persiste', 'if (n > (occ[d.id] || 0)) occ[d.id] = n;', ''],
    ['se pierde el diagnóstico activo al caer el dato', 'if (cur) { cur.dataLost = true;', 'if (cur) { close(r.id, t, \'x\'); cur = null; if (0) cur.dataLost = true;']
  ];
  muts.forEach(([name, a, b], i) => { if (!src.includes(a)) { check('M' + (i + 1) + ' mutante «' + name + '»: el patrón existe en el código', false, a); return; }
    let killed = false, why = ''; try { const DX = load(src.replace(a, b)); const r = quick(DX); killed = r.length > 0; why = r.join(','); } catch (e) { killed = true; why = 'excepción'; }
    check('M' + (i + 1) + ' mutante «' + name + '» detectado (' + why + ')', killed); });
});

console.log('E9.4 motor de diagnóstico: PASS ' + pass + ' FAIL ' + fail); process.exit(fail ? 1 : 0);
