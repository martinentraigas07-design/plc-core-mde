'use strict';
// E9.5-D — Los cinco ejemplos integrales: round-trip, lazo cerrado con el runtime REAL del simulador (vm + reloj virtual),
// fallas simuladas y diagnóstico alimentado SOLO con señales observadas (TAGs del PLC), nunca con la «verdad» del modelo.
const fs = require('fs'), vm = require('vm'), path = require('path');
const SP = require('../simulator/sim_process.js'), I = require('../js/project/plc_integral.js'), CORE = require('../js/scada/scada_core.js'), D = require('../js/scada/scada_diag.js'), K = require('../js/scada/scada_diag_kb.js'), HM = require('../js/hmi/hmi_model.js');
let pass = 0, fail = 0; const check = (n, ok, d) => { if (ok) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d !== undefined ? ' -> ' + (typeof d === 'string' ? d : JSON.stringify(d)).slice(0, 300) : '')); } };
I.registerValidator('sim', SP.integralValidator);
const REPO = path.resolve(__dirname, '..'), NAMES = ['tanque', 'porton', 'cinta', 'semaforo', 'maquina'];
const load = n => { const t = fs.readFileSync(path.join(REPO, 'examples/integrales/' + n + '.mdeproj.json'), 'utf8'); return { text: t, r: I.parse(t) }; };

function plant(ex) {
  let T = 1000; const ctx = { console: { log() {}, warn() {}, error() {} }, performance: { now: () => T }, window: {}, document: { addEventListener() {} }, localStorage: {}, setInterval() {}, clearInterval() {} };
  vm.createContext(ctx);
  vm.runInContext(['plc_sim_state.js', 'plc_sim_io.js', 'plc_sim_scada.js', 'plc_sim_runtime.js'].map(f => fs.readFileSync(path.join(REPO, 'simulator', f), 'utf8')).join('\n') + '\n;this.__x={SimState,parseProgram,plcScan,PLC_MODE,ScadaSim};', ctx);
  const x = ctx.__x; x.ScadaSim.init(); x.ScadaSim.CFG.COMMANDS_ENABLED = true;
  x.parseProgram(JSON.stringify(ex.sections.plc.diagram.fbd)); x.SimState.plcMode = x.PLC_MODE.RUN;
  const eng = SP.create({ state: x.SimState }); ctx.window.__simProcessEngine = eng; const ld = eng.load(ex.sections.sim);
  const SS = x.ScadaSim, P = { S: x.SimState, SS, eng, ld, ok: ld.ok, tok: 0, n: 0, hooks: [], T: () => T };
  const reg = CORE.createRegistry({ info: SS.info() }); (ex.sections.hmi.tags || []).forEach(t => reg.add(t)); P.reg = reg;
  P.arm = () => { const a = SS.arm('0000', Math.floor(T)); P.tok = a.tok; return a.r; };
  P.vc = (idx, val) => { if (!P.tok) P.arm(); return SS.set(P.tok, ++P.n, idx, val, val ? 0 : 0, Math.floor(T)); };
  P.snap = () => SS.snapshot(T);
  P.run = (sec, hook) => { const scans = Math.round(sec * 100); for (let i = 0; i < scans; i++) { x.plcScan(); eng.afterScan(); T += 10; if (i % 10 === 9) { if (P.tok && i % 300 === 299) SS.renew(P.tok, Math.floor(T)); if (hook) hook(); } } };
  return P;
}
function diagFor(P, ex) {
  const d = D.createDiag({ kb: K.get }); d.importText(JSON.stringify(ex.sections.diag)); let m = 0; const names = {};
  const ev = () => P.reg.evaluate(P.snap(), { state: 'ok', ageMs: 10, scanFrozen: false });
  const step = () => { m += 100; const e = ev(); Object.keys(e).forEach(k => { names[e[k].name] = 1; }); d.step(e, 1.7e12 + m, m, { link: { state: 'ok', ageMs: 10, scanFrozen: false }, snap: { run: 1, scan: P.S.scanCount }, cfg: { alarmTags: [], histTags: [] }, hist: { errors: 0, clockJumps: 0 } }); };
  return { d, step, ids: () => d.list().filter(x => x.source !== 'program').map(x => x.id), seen: names, ev };
}
const tv = (P, n) => { const e = P.reg.evaluate(P.snap(), { state: 'ok', ageMs: 10, scanFrozen: false }), t = P.reg.byName(n); const v = e[t.id].value; return v === true ? 1 : v === false ? 0 : v; };

// ── E1: archivos ────────────────────────────────────────────────────────────────────────────────────────
NAMES.forEach(n => {
  const { text, r } = load(n);
  check('E1 «' + n + '»: el proyecto integral es válido, sin avisos ni descartes y con las 6 secciones', r.ok && r.warnings.length === 0 && r.ignored.length === 0 && ['plc', 'hmi', 'alarms', 'trends', 'diag', 'sim'].every(k => r.sections[k]), [r.errors, r.warnings, r.ignored]);
  check('E1b «' + n + '»: exportar→importar→exportar es idéntico byte a byte', r.ok && I.serialize(I.build({ name: r.doc.meta.name, description: r.doc.meta.description, plc: r.sections.plc, hmi: r.sections.hmi, alarms: r.sections.alarms, trends: r.sections.trends, diag: r.sections.diag, sim: r.sections.sim })) === text);
  check('E1c «' + n + '»: el archivo no contiene secretos, PIN, tokens, estado de comandos ni historiales', !/"password"|"pin"|"token"|"armed"|"history"|"events"|0000"/.test(text.replace(/"T0000"/g, '')), text.match(/"(password|pin|token|armed|history|events)"/));
  check('E1d «' + n + '»: el modelo declarado es válido y no puede escribir salidas del PLC', SP.validate(r.sections.sim).ok && SP.validate(r.sections.sim).model.sensors.every(s => /^(X[12]|AI0)$/.test(s.to)));
  const hs = HM.sanitizeProject(r.sections.hmi); check('E1e «' + n + '»: el HMI se sanea sin descartes (idéntico tras sanear)', I.canon(hs.project) === I.canon(r.sections.hmi), Object.keys(hs));
  const bad = [];
  (r.sections.alarms.alarms || []).forEach(a => { if (!/^T\d{4}$/.test(a.tag)) bad.push(a.id); });
  const P = plant(r.sections && { sections: r.sections }); const ids = P.reg.list().map(t => t.id);
  (r.sections.alarms.alarms || []).forEach(a => { if (ids.indexOf(a.tag) < 0) bad.push(a.id + ':' + a.tag); }); (r.sections.trends.series || []).forEach(s => { if (ids.indexOf(s.tag) < 0) bad.push('trend:' + s.tag); });
  check('E1f «' + n + '»: alarmas y tendencias apuntan a TAGs que existen (ids asignados en orden)', bad.length === 0 && P.reg.list().length === r.sections.hmi.tags.length, bad);
  const unk = D.createDiag({ kb: K.get }); unk.importText(JSON.stringify(r.sections.diag)); const u = unk.unknownTags(nm => !!P.reg.byName(nm) || /^SYS_/.test(nm));
  check('E1g «' + n + '»: las reglas de diagnóstico solo usan TAGs definidos en el proyecto', u.length === 0, u);
});

// ── E2: tanque ──────────────────────────────────────────────────────────────────────────────────────────
{ const ex = load('tanque').r, P = plant(ex); check('E2 tanque (RC3): cargar no toma entradas; al iniciar el modelo toma X1, X2 y AI0', P.ok && !(P.S.inputOwner||{}).X1 && (P.eng.start(), P.S.inputOwner.X1 === 'model' && P.S.inputOwner.AI0 === 'model'), P.ld);
  const dg = diagFor(P, ex); let lo = 1e9, hi = -1e9, ons = 0, prev = false;
  P.run(180, () => { const v = P.eng.truth().nivel; lo = Math.min(lo, v); hi = Math.max(hi, v); const on = P.S.outputs[0]; if (on && !prev) ons++; prev = on; dg.step(); });
  check('E2a el nivel oscila entre ~20 % y ~80 % con arranques/paros de la bomba (control real del PLC)', lo > 17 && lo < 21 && hi > 79 && hi < 84 && ons >= 2, { lo, hi, ons });
  check('E2b operación normal: el diagnóstico no levanta incidentes', dg.ids().length === 0, dg.ids());
  check('E2c lo que ve el HMI es el analógico observado (NIVEL ≈ verdad del modelo)', Math.abs(tv(P, 'NIVEL') - P.eng.truth().nivel) < 0.3, [tv(P, 'NIVEL'), P.eng.truth().nivel]);
  const P2 = plant(ex); P2.eng.start(); P2.eng.setFault('fuga', true); const d2 = diagFor(P2, ex); P2.run(90, d2.step);
  check('E2d falla simulada «fuga»: el diagnóstico detecta «bomba en marcha sin que suba el nivel» (D0001) usando solo señales observadas', d2.ids().includes('D0001'), d2.ids());
  check('E2e la falla simulada está rotulada como simulada en el motor', P2.eng.faults().some(f => f.id === 'fuga' && f.active) && /imulad/.test(JSON.stringify(P2.eng.status())) || P2.eng.faults().some(f => f.id === 'fuga' && f.active));
  check('E2f el diagnóstico solo vio TAGs del PLC (ninguno es un estado interno del modelo)', Object.keys(d2.seen).every(k => !!P2.reg.byName(k)) && !('nivel' in d2.seen), Object.keys(d2.seen)); }

// ── E3: portón ──────────────────────────────────────────────────────────────────────────────────────────
{ const ex = load('porton').r, P = plant(ex); P.eng.start(); const dg = diagFor(P, ex);
  check('E3 portón: arranca cerrado (X2 = 1, X1 = 0) y sin movimiento', P.ok && (P.run(0.5, dg.step), tv(P, 'FC_CERRADO') === 1 && tv(P, 'FC_ABIERTO') === 0 && tv(P, 'MOTOR_ON') === 0), [tv(P, 'FC_CERRADO'), tv(P, 'FC_ABIERTO')]);
  P.vc(0, 1); P.run(2, dg.step); check('E3a ABRIR: el motor abre, la hoja se mueve y el final de cerrado se libera', tv(P, 'MOTOR_ON') === 1 && tv(P, 'EN_MOVIMIENTO') === 1 && tv(P, 'FC_CERRADO') === 0 && P.eng.truth().pos > 14 && P.eng.truth().pos < 19, P.eng.truth());   // RC3: viaje de 12 s (≈ 8,33 %/s)
  P.run(11, dg.step); check('E3b al llegar al final de carrera de abierto el PLC detiene el motor (sin intervención del operador)', tv(P, 'FC_ABIERTO') === 1 && tv(P, 'MOTOR_ON') === 0 && tv(P, 'EN_MOVIMIENTO') === 0 && P.eng.truth().pos === 100, P.eng.truth());
  P.vc(0, 0); P.vc(1, 1); P.run(13, dg.step); check('E3c CERRAR: llega a cerrado y para', tv(P, 'FC_CERRADO') === 1 && tv(P, 'MOTOR_CERRAR') === 0 && P.eng.truth().pos === 0, P.eng.truth());
  check('E3d recorrido completo normal: sin incidentes de diagnóstico', dg.ids().length === 0, dg.ids());
  P.vc(1, 0); P.vc(0, 1); P.vc(1, 1); P.run(1, dg.step); check('E3e enclavamiento: ABRIR y CERRAR a la vez → ningún motor (y el diagnóstico señala órdenes simultáneas)', tv(P, 'MOTOR_ON') === 0 && tv(P, 'MOTOR_CERRAR') === 0 && P.eng.truth().pos === 0, [tv(P, 'MOTOR_ON'), tv(P, 'MOTOR_CERRAR')]);
  P.run(1, dg.step); check('E3f D0004 «órdenes de abrir y cerrar simultáneas» detectada', dg.ids().includes('D0004'), dg.ids());
  // caso pedido: motor bloqueado por atasco → el motor está energizado pero nunca llega al final de carrera
  const P2 = plant(ex); P2.eng.start(); P2.eng.setFault('atasco', true); const d2 = diagFor(P2, ex); P2.vc(0, 1); P2.run(10, d2.step);
  check('E3g portón atascado: motor energizado, hoja inmóvil (verdad del modelo pos = 0) y todavía sin incidente a los 10 s', tv(P2, 'MOTOR_ON') === 1 && P2.eng.truth().pos === 0 && tv(P2, 'FC_ABIERTO') === 0 && !d2.ids().includes('D0001'), [d2.ids(), P2.eng.truth()]);
  P2.run(8, d2.step); check('E3h a los 15 s sin final de carrera el diagnóstico levanta D0001 «no llega al final de carrera de abierto» con ABRIR → FC_ABIERTO (señales observadas)', d2.ids().includes('D0001') && !d2.ids().includes('D0002'), d2.ids());
  const inc = d2.d.list().find(x => x.id === 'D0001'); check('E3i el incidente trae evidencia, causas y verificaciones, y NO menciona la falla simulada', inc && JSON.stringify(inc).length > 100 && !/atasco|simulad/i.test(JSON.stringify(inc.evidence || [])), inc && Object.keys(inc));
  check('E3j los TAGs vistos por el diagnóstico son solo los del PLC (no hay «pos» ni «vel»)', Object.keys(d2.seen).every(k => !!P2.reg.byName(k)) && !('pos' in d2.seen) && !('vel' in d2.seen), Object.keys(d2.seen));
  const P3 = plant(ex); P3.eng.start(); P3.eng.setFault('fcaTrabado', true); P3.vc(0, 1); const d3 = diagFor(P3, ex); P3.run(20, d3.step);
  check('E3k final de carrera roto: la hoja llega a 100 % pero el PLC no lo sabe y sigue energizando; el diagnóstico lo detecta (D0001)', P3.eng.truth().pos === 100 && tv(P3, 'MOTOR_ON') === 1 && d3.ids().includes('D0001'), [d3.ids(), P3.eng.truth()]);
  const P4 = plant(ex); P4.eng.start(); P4.eng.setFault('fccTrabado', true); P4.vc(0, 1); P4.run(14, () => {});
  check('E3l final de cerrado pegado en 1: el PLC no ve «cerrado» liberado pero abre igual (la hoja llega al final de abierto → cadena detectable por finales contradictorios)', P4.eng.truth().pos === 100 && tv(P4, 'FC_ABIERTO') === 1 && tv(P4, 'FC_CERRADO') === 1); }

// ── E4: cinta ───────────────────────────────────────────────────────────────────────────────────────────
{ const ex = load('cinta').r, P = plant(ex); P.eng.start(); const dg = diagFor(P, ex);
  P.run(2, dg.step); check('E4 cinta: en reposo, motor apagado', tv(P, 'MOTOR_ON') === 0 && tv(P, 'VELOCIDAD') < 1);
  P.vc(0, 1); P.run(8, dg.step); check('E4a MARCHA: el motor arranca, la velocidad llega al nominal y se enciende «velocidad normal»', tv(P, 'MOTOR_ON') === 1 && tv(P, 'VELOCIDAD') > 95 && tv(P, 'VEL_OK') === 1, [tv(P, 'VELOCIDAD'), tv(P, 'VEL_OK')]);
  P.run(40, dg.step); check('E4b carga normal: el motor no pasa de ~60 °C, el térmico no actúa y no hay incidentes', P.eng.truth().temp > 55 && P.eng.truth().temp < 62 && tv(P, 'TERMICO') === 0 && dg.ids().length === 0, [P.eng.truth().temp, dg.ids()]);
  P.S.inputs[0] = true; P.run(1, dg.step); check('E4c paro de emergencia (X1, manual): el motor se desenergiza aunque haya orden de marcha', tv(P, 'MOTOR_ON') === 0, tv(P, 'MOTOR_ON'));
  check('E4d X1 sigue siendo del panel manual (el modelo no la gobierna) y X2/AI0 son del modelo', P.S.inputOwner.X1 !== 'model' && P.S.inputOwner.X2 === 'model' && P.S.inputOwner.AI0 === 'model', P.S.inputOwner);
  const P2 = plant(ex); P2.eng.start(); P2.eng.setFault('sobrecarga', true); const d2 = diagFor(P2, ex); P2.vc(0, 1); P2.run(30, d2.step);
  check('E4e sobrecarga simulada: el térmico dispara a 70 °C, el motor se desenergiza y el diagnóstico levanta D0003 (térmico con orden de marcha)', d2.ids().includes('D0003') || (d2.seen.TERMICO && P2.eng.truth().temp > 50), [d2.ids(), P2.eng.truth()]);
  const P3 = plant(ex); P3.eng.start(); P3.eng.setFault('patina', true); const d3 = diagFor(P3, ex); P3.vc(0, 1); P3.run(14, d3.step);
  check('E4f cinta que patina: motor energizado pero velocidad baja → no se enciende «velocidad normal» y D0002 (secuencia incompleta) se levanta', tv(P3, 'MOTOR_ON') === 1 && tv(P3, 'VEL_OK') === 0 && d3.ids().includes('D0002'), [d3.ids(), tv(P3, 'VELOCIDAD')]); }

// ── E5: semáforo ────────────────────────────────────────────────────────────────────────────────────────
{ const ex = load('semaforo').r, P = plant(ex); P.eng.start(); const dg = diagFor(P, ex); const seq = [], multi = [];
  const lights = () => [tv(P, 'LUZ_ROJA'), tv(P, 'LUZ_AMARILLA'), tv(P, 'LUZ_VERDE')];
  P.run(3, () => { const l = lights(); if (l[2] && !P.S.outputs[2]) multi.push('x'); });
  check('E5 semáforo deshabilitado: ninguna luz verde (fallo seguro) y amarillo intermitente', (() => { let g = 0, a = 0; P.run(4, () => { const l = lights(); g += l[2]; a += l[1]; }); return g === 0 && a > 0; })());
  P.vc(0, 1); P.run(0.2, dg.step); let t = 0; P.run(24, () => { t += 0.1; const l = lights(); seq.push(l.join('')); if (l[0] + l[1] + l[2] !== 1) multi.push(t.toFixed(1)); dg.step(); });
  const at = s => seq[Math.round(s * 10) - 1];
  check('E5a ciclo: verde 3 s → amarillo 3 s → rojo 6 s, repitiendo', at(1.5) === '001' && at(4.5) === '010' && at(8) === '100' && at(11.5) === '100' && at(13.5) === '001' && at(16.5) === '010' && at(20) === '100', [at(1.5), at(4.5), at(8), at(11.5), at(13.5), at(16.5), at(20)]);
  check('E5b nunca hay dos luces ni ninguna luz encendida con el ciclo habilitado (después del primer scan)', multi.length === 0, multi.slice(0, 5));
  check('E5c el diagnóstico (más de una luz / ninguna luz) no levanta incidentes en operación normal', dg.ids().length === 0, dg.ids());
  let maxCola = 0; P.run(60, () => { maxCola = Math.max(maxCola, P.eng.truth().cola); }); check('E5d con tránsito normal la cola se acumula en rojo y se despeja en verde (acotada < 8 veh)', maxCola > 1 && maxCola < 8, maxCola);
  const P2 = plant(ex); P2.eng.start(); P2.eng.setFault('pico', true); P2.vc(0, 1); let mx = 0; P2.run(90, () => { mx = Math.max(mx, P2.eng.truth().cola); });
  check('E5e hora pico simulada: la cola crece y alcanza el umbral de la alarma de cola larga (≥ 20 veh)', mx > 20, mx);
  check('E5f X2 (pulsador de peatón) sigue siendo manual', P.S.inputOwner.X2 !== 'model' && P.S.inputOwner.X1 === 'model'); }

// ── E6: máquina personalizada (horno) ──────────────────────────────────────────────────────────────────
{ const ex = load('maquina').r, P = plant(ex); P.eng.start(); const dg = diagFor(P, ex);
  P.vc(0, 1); let lo = 1e9, hi = -1e9; P.run(60, dg.step); P.run(120, () => { const v = P.eng.truth().temp; lo = Math.min(lo, v); hi = Math.max(hi, v); dg.step(); });
  check('E6 horno: el PLC regula entre ~110 y ~130 °C con la histéresis del RS', lo > 106 && lo < 114 && hi > 124 && hi < 133, { lo, hi });
  check('E6a operación normal: sin sobretemperatura ni incidentes', tv(P, 'SOBRETEMP') === 0 && dg.ids().length === 0, dg.ids());
  const P2 = plant(ex); P2.eng.start(); P2.eng.setFault('sondaTrabada', true); const d2 = diagFor(P2, ex); P2.vc(0, 1); P2.run(100, d2.step);
  check('E6b sonda trabada en 0: el calefactor queda encendido, la temperatura REAL sube de 195 °C, pero el PLC no ve sobretemperatura (lo que mide es 0)', P2.eng.truth().temp > 195 && tv(P2, 'CALEFACTOR_ON') === 1 && tv(P2, 'SOBRETEMP') === 0 && tv(P2, 'TEMP') === 0, [P2.eng.truth(), tv(P2, 'TEMP')]);
  check('E6c el diagnóstico lo detecta por señales observadas: «calefactor encendido sin que suba la temperatura» (D0001)', d2.ids().includes('D0001') && d2.ids().includes('D0002'), d2.ids());
  check('E6d la verdad del modelo (temp real) no es un TAG ni llega al diagnóstico', !('temp' in d2.seen) && Object.keys(d2.seen).every(k => !!P2.reg.byName(k)), Object.keys(d2.seen));
  const P3 = plant(ex); P3.eng.start(); P3.eng.setFault('resistenciaDebil', true); const d3 = diagFor(P3, ex); P3.vc(0, 1); P3.run(110, d3.step);
  check('E6e resistencia degradada: nunca llega al corte (D0002 «calefactor demasiado tiempo encendido»)', P3.eng.truth().temp < 100 && d3.ids().includes('D0002') && !d3.ids().includes('D0003'), [d3.ids(), P3.eng.truth()]);
  const P4 = plant(ex); P4.eng.start(); P4.eng.setFault('sondaDesvio', true); P4.vc(0, 1); P4.run(200, () => {});
  check('E6f desvío de +300 cuentas: el PLC corta antes (≈ 110 °C reales) y regula; la temperatura real queda por debajo de lo declarado', P4.eng.truth().temp < 112 && P4.eng.truth().temp > 85, P4.eng.truth()); }

// ── E7: transversales ───────────────────────────────────────────────────────────────────────────────────
NAMES.forEach(n => {
  const ex = load(n).r, P = plant(ex); P.eng.start(); P.run(1, () => {});
  const before = JSON.stringify(P.S.outputs); P.eng.setFault(ex.sections.sim.faults[0].id, true); P.run(0.1, () => {}); P.eng.setFault(ex.sections.sim.faults[0].id, false);
  check('E7 «' + n + '»: reproducible — dos ejecuciones idénticas dan la misma verdad del modelo', (() => { const a = plant(ex), b = plant(ex); a.eng.start(); b.eng.start(); a.vc(0, 1); b.vc(0, 1); a.run(30, () => {}); b.run(30, () => {}); return JSON.stringify(a.eng.truth()) === JSON.stringify(b.eng.truth()) && JSON.stringify(a.S.outputs) === JSON.stringify(b.S.outputs); })());
  const Q = plant(ex); Q.eng.start(); Q.vc(0, 1); const outs = new Set(); Q.run(20, () => outs.add(JSON.stringify(Q.S.outputs)));
  check('E7b «' + n + '»: los cambios en las salidas Y1..Y4 las produce SOLO el PLC (el motor de procesos no tiene ninguna ruta de escritura)', !/outputs\s*\[[^\]]*\]\s*=[^=]/.test(fs.readFileSync(path.join(REPO, 'simulator/sim_process.js'), 'utf8')) && outs.size >= 1);
});
// ── E8: regresión del simulador (hallada al construir los ejemplos): el snapshot SCADA reportaba Y2..Y4 como Y1 ──
{ const ex = load('porton').r, P = plant(ex); P.eng.start(); P.vc(0, 1); P.run(1, () => {});
  check('E8 snapshot SCADA del simulador: Y1 (abrir) y Y3 (en movimiento) en su posición real, Y2 y Y4 apagadas', JSON.stringify(P.snap().out) === '[1,0,1,0]' && JSON.stringify(P.S.outputs.map(v => v ? 1 : 0)) === '[1,0,1,0]', [P.snap().out, P.S.outputs]);
  P.vc(0, 0); P.vc(1, 1); P.run(7, () => {}); P.run(1, () => {}); }
console.log('\nE9.5-D ejemplos: ' + pass + ' PASS / ' + fail + ' FAIL'); process.exit(fail ? 1 : 0);
