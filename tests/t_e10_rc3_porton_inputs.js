'use strict';
// RC3 — Portón corredizo (objeto gráfico reutilizable, tiempo de viaje, finales de carrera automáticos, posición de modelo) y PROPIEDAD DE ENTRADAS (manual / modelo / mixta). Antes: integral «Motor con velocidad proporcional (PWM)»: archivo, compilación con el compilador REAL, equivalencia FBD↔Ladder (IR),
// lazo cerrado con el runtime REAL del simulador, STOP, fallas simuladas, HMI/TAGs y que los CINCO ejemplos originales no cambiaron (SHA-256).
const fs = require('fs'), vm = require('vm'), path = require('path');
const SP = require('../simulator/sim_process.js'), I = require('../js/project/plc_integral.js'), CORE = require('../js/scada/scada_core.js'), D = require('../js/scada/scada_diag.js'), K = require('../js/scada/scada_diag_kb.js'), HM = require('../js/hmi/hmi_model.js');
let pass = 0, fail = 0; const check = (n, ok, d) => { if (ok) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d !== undefined ? ' -> ' + (typeof d === 'string' ? d : JSON.stringify(d)).slice(0, 300) : '')); } };
I.registerValidator('sim', SP.integralValidator);
const REPO = path.resolve(__dirname, '..'), NAMES = ['motor'];
const load = n => { const t = fs.readFileSync(path.join(REPO, 'examples/integrales/' + n + '.mdeproj.json'), 'utf8'); return { text: t, r: I.parse(t) }; };

function plant(ex) {
  let T = 1000; const ctx = { console: { log() {}, warn() {}, error() {} }, performance: { now: () => T }, window: {}, document: { addEventListener() {} }, localStorage: {}, setInterval() {}, clearInterval() {} };
  vm.createContext(ctx);
  vm.runInContext(['plc_sim_state.js', 'plc_sim_io.js', 'plc_sim_scada.js', 'plc_sim_runtime.js'].map(f => fs.readFileSync(path.join(REPO, 'simulator', f), 'utf8')).join('\n') + '\n;this.__x={SimState,parseProgram,plcScan,PLC_MODE,ScadaSim};', ctx);
  const x = ctx.__x; x.ScadaSim.init(); x.ScadaSim.CFG.COMMANDS_ENABLED = true;
  x.parseProgram(JSON.stringify(ex.sections.plc.diagram.fbd)); x.SimState.plcMode = x.PLC_MODE.RUN;
  const eng = SP.create({ state: x.SimState }); const ld = eng.load(ex.sections.sim);
  ctx.window.__simProcessEngine = eng; const SS = x.ScadaSim, P = { S: x.SimState, SS, eng, ld, ok: ld.ok, tok: 0, n: 0, hooks: [], T: () => T };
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


const ai = pc => Math.round(pc * 4095 / 100), crypto = require('crypto');
const por = load('porton').r, S1 = por.sections;
check('P1 el proyecto Portón es válido (6 secciones, sin avisos ni descartes)', por.ok && por.warnings.length === 0 && por.ignored.length === 0 && ['plc', 'hmi', 'alarms', 'trends', 'diag', 'sim'].every(k => S1[k]), [por.errors, por.warnings, por.ignored]);
check('P2 el modelo declara tiempo de viaje configurable (tViaje, s), publica la posición (MV:0) y genera X1/X2 como sensores', S1.sim.params.tViaje > 0 && S1.sim.publish[0].state === 'pos' && S1.sim.sensors.map(q => q.to).sort().join() === 'X1,X2');
{ const h = S1.hmi, flat = []; (function w(l) { l.forEach(o => { flat.push(o); if (o.children) w(o.children); }); })(h.screens[0].objects); (h.components || []).forEach(c => (function w(l) { l.forEach(o => { flat.push(o); if (o.children) w(o.children); }); })(c.objects));
  const gate = (h.components || []).find(c => c.name === 'Portón corredizo');
  check('P3 HMI: usa el componente «Portón corredizo» (hoja con barrotes que se DESPLAZA por enlace de x a la posición), con finales de carrera, motor y sentido; los LEDs son solo complementarios', !!gate && gate.objects.some(o => o.type === 'group' && (o.bind || []).some(b => b.prop === 'x' && b.mode === 'linear')) && flat.some(o => o.type === 'comp' && o.params.tag1 === 'POSICION'), gate && gate.objects.map(o => o.type));
  check('P3b los comandos ABRIR/CERRAR son los únicos botones (operativos, previstos en el programa); no hay sliders', flat.filter(o => o.type === 'button').length === 2 && !flat.some(o => o.type === 'slider'));
  check('P3c TAG POSICION = MV:0 (variable de modelo, no medición) y FC_ABIERTO/FC_CERRADO = DI:0/DI:1', h.tags.find(t => t.name === 'POSICION').ref === 'MV:0' && h.tags.find(t => t.name === 'FC_ABIERTO').ref === 'DI:0' && h.tags.find(t => t.name === 'FC_CERRADO').ref === 'DI:1'); }
{ const P = plant(por); const dg = diagFor(P, por);
  check('P4 modelo CARGADO pero DETENIDO: ninguna entrada tiene dueño (X1/X2 manuales, consola editable) y la posición publicada vale su estado inicial', P.ok && Object.keys(P.S.inputOwner || {}).length === 0 && P.snap().mv[0] === 0);
  { const Q = plant(por); Q.eng.unload(); check('P4b SIN modelo cargado: no existe ninguna variable de modelo (MV sin dato) y las entradas siguen manuales', !('mv' in Q.snap()) && Object.keys(Q.S.inputOwner || {}).length === 0); }
  P.S.inputs[1] = true; P.arm(); P.vc(0, 1); P.run(1, dg.step);
  check('P5 manual: con el portón cerrado (X2) ABRIR mueve el motor (Y1) pero nada genera finales de carrera (el usuario los acciona)', P.S.outputs[0] === true && P.S.inputs[0] === false);
  P.vc(0, 0); P.eng.start();
  check('P6 al INICIAR el modelo, X1/X2 pasan a ser del MODELO (SS.inputOwner) y la consola las bloquea', P.S.inputOwner.X1 === 'model' && P.S.inputOwner.X2 === 'model' && P.eng.owns('X1') && P.eng.owns('X2'), P.S.inputOwner);
  P.run(0.5, dg.step); check('P7 el modelo escribe las entradas: posición 0 ⇒ FC cerrado (X2) activo y abierto (X1) inactivo', P.S.inputs[1] === true && P.S.inputs[0] === false && P.snap().mv[0] === 0, [P.S.inputs, P.snap().mv]);
  P.vc(0, 1); P.run(3, dg.step); const p3 = P.snap().mv[0];
  check('P8 APERTURA PROGRESIVA: tras 3 s la hoja está ≈ 25 % (tViaje 12 s), el FC cerrado se soltó y el abierto aún no', Math.abs(p3 - 25) < 2 && P.S.inputs[1] === false && P.S.inputs[0] === false, [p3, P.S.inputs]);
  P.run(5, dg.step); const p8 = P.snap().mv[0];
  check('P9 posición intermedia ≈ 67 % a los 8 s (movimiento continuo y proporcional al tiempo de simulación)', Math.abs(p8 - 66.7) < 2, p8);
  P.run(6, dg.step);
  check('P10 al llegar al extremo el MODELO genera X1 (abierto): el PLC detiene el motor (Y1 = 0) y la hoja queda en 100 %', P.snap().mv[0] === 100 && P.S.inputs[0] === true && P.S.outputs[0] === false, [P.snap().mv, P.S.inputs, P.S.outputs]);
  P.vc(0, 0); P.vc(1, 1); P.run(5, dg.step);
  check('P11 CIERRE progresivo: a los 5 s la hoja está ≈ 58 % y X1 (abierto) se soltó', Math.abs(P.snap().mv[0] - 58.3) < 2 && P.S.inputs[0] === false, [P.snap().mv, P.S.inputs]);
  P.vc(1, 0); P.run(1, dg.step); const stp = P.snap().mv[0]; P.run(2, dg.step);
  check('P12 DETENCIÓN INTERMEDIA: al soltar la orden la hoja se queda donde está (sin FC activos: posición intermedia)', Math.abs(P.snap().mv[0] - stp) < 0.01 && P.S.inputs[0] === false && P.S.inputs[1] === false, [stp, P.snap().mv]);
  P.eng.stop();
  check('P13 al DETENER el modelo, X1/X2 vuelven al control manual (SS.inputOwner liberado) y conservan el último valor', !P.S.inputOwner.X1 && !P.S.inputOwner.X2 && !P.eng.owns('X1'));
  P.eng.start(); P.eng.setFault('atasco', true); P.vc(1, 1); P.run(5, dg.step); const pa = P.snap().mv[0]; P.run(5, dg.step);
  check('P14 falla simulada «atasco»: el motor gira (Y2) pero la hoja no se mueve', P.S.outputs[1] === true && Math.abs(P.snap().mv[0] - pa) < 0.01, [pa, P.snap().mv]); }
// ── propiedad de entradas: MODO MIXTO con el ejemplo de la cinta (X1 manual; X2 y AI0 del modelo) ──
{ const cin = load('cinta').r; const P = plant(cin); P.eng.start();
  check('I1 modalidad MIXTA (cinta): el modelo es dueño SOLO de X2 y AI0; X1 (paro de emergencia) queda MANUAL', P.S.inputOwner.X2 === 'model' && P.S.inputOwner.AI0 === 'model' && !P.S.inputOwner.X1, P.S.inputOwner);
  P.S.inputs[0] = true; P.run(1, () => {});
  check('I2 el usuario acciona X1 (manual) y el modelo NO lo sobrescribe en ningún ciclo', P.S.inputs[0] === true);
  P.S.analog[0] = 123; P.run(0.2, () => {}); check('I3 AI0 gobernada por el modelo: un valor manual se sobrescribe en el siguiente ciclo (la consola lo bloquea para que no ocurra por accidente)', P.S.analog[0] !== 123 || P.S.analog[0] === 0, P.S.analog[0]);
  P.eng.stop(); check('I4 al detener el modelo se liberan X2/AI0; X1 sigue siendo manual', !P.S.inputOwner.X2 && !P.S.inputOwner.AI0 && P.S.inputs[0] === true); }
console.log('PASS=' + pass + ' FAIL=' + fail); process.exit(fail ? 1 : 0);
