'use strict';
// E10-RC2 — Sexto ejemplo integral «Motor con velocidad proporcional (PWM)»: archivo, compilación con el compilador REAL, equivalencia FBD↔Ladder (IR),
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

const crypto = require('crypto');
const ex = load('motor').r, SPECT = ex.sections;
check('M1 el proyecto integral es válido, sin avisos ni descartes y con las 6 secciones', ex.ok && ex.warnings.length === 0 && ex.ignored.length === 0 && ['plc', 'hmi', 'alarms', 'trends', 'diag', 'sim'].every(k => SPECT[k]), [ex.errors, ex.warnings, ex.ignored]);
check('M1b exportar→importar→exportar es idéntico byte a byte', I.serialize(I.build({ name: ex.doc.meta.name, description: ex.doc.meta.description, plc: SPECT.plc, hmi: SPECT.hmi, alarms: SPECT.alarms, trends: SPECT.trends, diag: SPECT.diag, sim: SPECT.sim })) === load('motor').text);
check('M1c sin secretos, PIN, tokens ni historiales', !/"password"|"pin"|"token"|"armed"|"history"|"events"/.test(load('motor').text));
check('M1d el modelo no puede escribir salidas del PLC y solo lee PWM1/Y2', SP.validate(SPECT.sim).ok && SP.validate(SPECT.sim).model.sensors.every(s => /^(X[12]|AI0)$/.test(s.to)) && JSON.stringify(SPECT.sim.inputs) === '{"hab":"Y2","pwm":"PWM1"}');
const names = Object.keys(SPECT.plc.diagram.fbd.drawflow.Home.data).map(k => SPECT.plc.diagram.fbd.drawflow.Home.data[k].name).sort().join(',');
check('M2 usa SOLO bloques existentes (vset, pwm, vcmd×2, rs, output2)', names === 'output2,pwm,rs,vcmd1,vcmd2,vset1', names);
// compilación REAL (FBD → IR → Ladder → IR → FBD), equivalencia y FW == SIM sobre el MISMO programa
global.window = global; global.PlcSymbolTable = require('../js/compiler/symbol_table.js'); global.LadderProgram = require('../js/compiler/ladder_program.js');
const C = require('../js/compiler/compiler.js'), LD = require('../js/compiler/ladder_decompiler.js'), IC = require('../js/compiler/ir_check.js'), HN = require('./harness');
{ const fb = SPECT.plc.diagram.fbd; let ir = null, cv = null, l2 = null, ir3 = null, err = '';
  try { ir = C.compileFBD(fb); } catch (e) { err = String(e && e.message || e); }
  check('M3 el FBD compila con el compilador REAL sin errores', !!ir, err);
  try { cv = LD.convertIRToLadder(ir, { compile: C.compileLadder, check: IC }); } catch (e) { err = String(e && e.message || e); }
  check('M3b FBD → Ladder: la representación Ladder es compatible (convertible y verificada por el oráculo)', !!(cv && cv.rungs && cv.rungs.length && cv.verified === true), cv && (cv.reasons || err));
  if (cv && cv.rungs) { try { l2 = C.compileLadder({ rungs: cv.rungs }); ir3 = C.compileFBD({ drawflow: C.irToDrawflow(l2.program.nodes).drawflow }); } catch (e) { err = String(e && e.message || e); }
    check('M3c Ladder recompila y vuelve a FBD sin errores', !!ir3, err);
    const e3 = ir3 && IC.equivalent(ir, ir3, { sequences: 8, length: 800 }); check('M3d ir_check: FBD ≡ Ladder ≡ FBD (equivalencia diferencial del IR)', !!(e3 && e3.ok), e3);
    const txt = JSON.stringify(cv.rungs); check('M3e el Ladder contiene el PWM numérico (PWM1 desde VS0), SET/RESET de la habilitación y la bobina de salida (el Ladder numera las salidas desde 0: «Y1» = salida 2 del panel)', /"fn":"PWM"/.test(txt) && /VS0/.test(txt) && /"mode":"SET"/.test(txt) && /"mode":"RESET"/.test(txt) && /"type":"COIL","var":"Y1"/.test(txt), txt.slice(0, 200));
    const p2 = { drawflow: C.irToDrawflow(l2.program.nodes).drawflow };
    // el MISMO programa: firmware (host) y simulador producen exactamente las mismas salidas/PWM/estado SCADA, incluido STOP
    const steps = [['vcarm', '0000'], ['plcmode', 1], ['scan', 3], ['vs', 1, 0, 2457], ['scan', 3], ['print'], ['vc', 2, 0, 1, 1000], ['scan', 3], ['print'], ['vs', 3, 0, 4095], ['scan', 3], ['print'], ['vs', 4, 0, 0], ['scan', 3], ['print'],
      ['vs', 5, 0, 1200], ['vc', 6, 1, 1, 1000], ['scan', 3], ['print'], ['vc', 7, 1, 0, 1000], ['vc', 8, 0, 1, 1000], ['scan', 3], ['print'], ['snap'], ['plcmode', 0], ['scan', 3], ['print'], ['snap']];
    const strip2 = l => l.filter(x => /^(SNAP|VC|VS)/.test(x)).map(x => x.replace(/"(seq|up)":\d+,?/g, ''));   // el eco «OUT» del driver de host difiere por diseño en el canal PWM (el simulador refleja el umbral); el contrato es el SNAPSHOT
    [['FBD', fb], ['Ladder→FBD', p2]].forEach(([nm, prog]) => { let f, sm; try { f = HN.runFirmware(prog, steps); sm = HN.runSim(prog, steps); } catch (e) { check('M3f ' + nm + ' FW/SIM ejecuta', false, String(e)); return; }
      check('M3f ' + nm + ': firmware == simulador (snapshot SCADA completo: salidas, PWM efectivo, os, con RUN→STOP)', JSON.stringify(strip2(f)) === JSON.stringify(strip2(sm)), [f.slice(-6), sm.slice(-6)]);
      const outs = f.filter(l => l.startsWith('OUT '));
      check('M3g ' + nm + ': consigna 60 % → PWM1 = 2457 sin habilitar; ARRANCAR habilita (Y2); 100 %/0 %; PARAR domina; re-arranque; STOP ⇒ PWM 0 y Y2 = 0', /OUT 0 0 0 0 PWM 2457/.test(outs[0]) && /OUT 0 1 0 0 PWM 2457/.test(outs[1]) && /OUT 0 1 0 0 PWM 4095/.test(outs[2]) && /OUT 0 1 0 0 PWM 0 /.test(outs[3]) && /OUT 0 0 0 0 PWM 1200/.test(outs[4]) && /OUT 0 1 0 0 PWM 1200/.test(outs[5]) && /OUT 0 0 0 0 PWM 0 0 0 0/.test(outs[6]), outs); }); } }
// ── lazo cerrado con el runtime real ──
const sp = pc => Math.round(pc * 4095 / 100);
{ const P = plant(ex); P.eng.start(); P.arm(); const dg = diagFor(P, ex);
  P.run(1, dg.step);
  check('M4 arranque: parado (puente Y2 = 0, PWM = 0, velocidad 0)', P.ok && tv(P, 'HAB_PUENTE') === 0 && tv(P, 'VELOCIDAD') < 0.5, [tv(P, 'HAB_PUENTE'), tv(P, 'VELOCIDAD')]);
  P.SS.setV(P.tok, ++P.n, 0, sp(60), Math.floor(P.T())); P.run(1, dg.step);
  check('M5 la consigna 60 % pasa al PWM1 (Y1) aunque el puente aún no esté habilitado, y el motor NO gira sin habilitación', Math.abs(tv(P, 'PWM_Y1') - 60) < 0.2 && tv(P, 'HAB_PUENTE') === 0 && tv(P, 'VELOCIDAD') < 0.5, [tv(P, 'PWM_Y1'), tv(P, 'VELOCIDAD')]);
  P.vc(0, 1); P.run(0.5, dg.step); P.vc(0, 0); P.run(10, dg.step);
  check('M6 ARRANCAR (pulso): el PLC retiene la habilitación (RS) y la velocidad llega ≈ 60 %', tv(P, 'HAB_PUENTE') === 1 && Math.abs(tv(P, 'VELOCIDAD') - 60) < 1.5 && Math.abs(P.eng.truth().vel - 60) < 1.5, [tv(P, 'HAB_PUENTE'), tv(P, 'VELOCIDAD')]);
  P.SS.setV(P.tok, ++P.n, 0, sp(25), Math.floor(P.T())); P.run(10, dg.step);
  check('M7 cambio proporcional de consigna a 25 %: PWM y velocidad siguen ≈ 25 %', Math.abs(tv(P, 'PWM_Y1') - 25) < 0.2 && Math.abs(tv(P, 'VELOCIDAD') - 25) < 1.5, [tv(P, 'PWM_Y1'), tv(P, 'VELOCIDAD')]);
  P.SS.setV(P.tok, ++P.n, 0, sp(100), Math.floor(P.T())); P.run(12, dg.step);
  check('M8 consigna 100 %: PWM 4095 y velocidad ≈ 100 %', P.S.pwmValues[0] === 4095 && tv(P, 'VELOCIDAD') > 98, [P.S.pwmValues[0], tv(P, 'VELOCIDAD')]);
  P.SS.setV(P.tok, ++P.n, 0, 5000, Math.floor(P.T())); P.run(1, dg.step);
  check('M8b consigna fuera de rango (5000 cuentas): el PWM EFECTIVO del snapshot nunca excede 4095 y el modelo no supera 100 %', P.snap().pwm[0] === 4095 && P.eng.truth().vel <= 100, [P.snap().pwm[0], P.eng.truth().vel]);
  P.SS.setV(P.tok, ++P.n, 0, sp(60), Math.floor(P.T())); P.run(3, dg.step);
  P.vc(1, 1); P.run(0.5, dg.step); P.vc(1, 0); P.run(10, dg.step);
  check('M9 PARAR: deshabilita el puente y la velocidad cae a 0 aunque la consigna siga en 60 % (el paro domina)', tv(P, 'HAB_PUENTE') === 0 && tv(P, 'VELOCIDAD') < 1 && Math.abs(tv(P, 'PWM_Y1') - 60) < 0.2, [tv(P, 'HAB_PUENTE'), tv(P, 'VELOCIDAD'), tv(P, 'PWM_Y1')]);
  P.vc(0, 1); P.vc(1, 1); P.run(1, dg.step);
  check('M10 ARRANCAR y PARAR a la vez: PARAR domina (puente deshabilitado)', tv(P, 'HAB_PUENTE') === 0);
  P.vc(0, 0); P.vc(1, 0); P.run(0.5, dg.step); P.vc(0, 1); P.run(0.5, dg.step); P.vc(0, 0); P.run(8, dg.step);
  check('M11 RE-ARRANQUE tras parar', tv(P, 'HAB_PUENTE') === 1 && Math.abs(tv(P, 'VELOCIDAD') - 60) < 1.5, [tv(P, 'HAB_PUENTE'), tv(P, 'VELOCIDAD')]);
  P.S.plcMode = 0; P.S.outputs.fill(false); P.S.pwmValues.fill(0); P.run(12, dg.step);
  check('M12 STOP del PLC: PWM = 0, puente deshabilitado y la velocidad cae a 0', P.S.pwmValues[0] === 0 && !P.S.outputs[1] && tv(P, 'VELOCIDAD') < 1.5, [P.S.pwmValues[0], tv(P, 'VELOCIDAD')]);
  check('M13 operación normal: el diagnóstico no levanta incidentes', dg.ids().length === 0, dg.ids()); }
// ── fallas simuladas ──
{ const P = plant(ex); P.eng.start(); P.arm(); P.eng.setFault('topeMecanico', true); const dg = diagFor(P, ex);
  P.SS.setV(P.tok, ++P.n, 0, sp(80), Math.floor(P.T())); P.vc(0, 1); P.run(0.5, dg.step); P.vc(0, 0); P.run(12, dg.step);
  check('M14 falla «tope mecánico»: con consigna 80 % la velocidad real no pasa de ≈ 40 % (50 % × 80 %)', Math.abs(tv(P, 'VELOCIDAD') - 40) < 1.5, tv(P, 'VELOCIDAD')); }
{ const P = plant(ex); P.eng.start(); P.arm(); P.eng.setFault('tacoTrabado', true); const dg = diagFor(P, ex);
  P.SS.setV(P.tok, ++P.n, 0, sp(70), Math.floor(P.T())); P.vc(0, 1); P.run(0.5, dg.step); P.vc(0, 0); P.run(4, dg.step);
  check('M15 falla «tacómetro trabado»: a los ~4 s el motor ya gira de verdad (modelo) pero el PLC lee 0, y aún no hay incidente', tv(P, 'VELOCIDAD') < 1 && P.eng.truth().vel > 40 && !dg.ids().includes('D0001'), [dg.ids(), tv(P, 'VELOCIDAD'), P.eng.truth().vel]);
  P.run(8, dg.step); check('M15b a los ~12 s el diagnóstico levanta D0001 «puente habilitado con PWM pero el motor no gira» usando solo señales observadas', dg.ids().includes('D0001'), dg.ids()); }
// ── HMI / TAGs ──
{ const h = SPECT.hmi, objs = h.screens[0].objects, tg = h.tags.map(t => t.name);
  check('M16 HMI: consigna (slider), arrancar/parar, indicador %, barra PWM y motor gráfico animado', ['slider', 'button', 'gauge', 'bar', 'display', 'ellipse'].every(t => objs.some(o => o.type === t)) && objs.some(o => (o.bind || []).some(b => b.prop === 'spin' && b.src === 'VELOCIDAD')), objs.map(o => o.type));
  check('M17 TAGs: ARRANCAR/PARAR (VC), VEL_SET (VS0 RW), HAB_PUENTE (DO), PWM_Y1 (PW:0), VELOCIDAD (AI0)', ['ARRANCAR', 'PARAR', 'VEL_SET', 'HAB_PUENTE', 'PWM_Y1', 'VELOCIDAD'].every(n => tg.includes(n)) && h.tags.find(t => t.name === 'PWM_Y1').ref === 'PW:0' && h.tags.find(t => t.name === 'VEL_SET').perm === 'RW');
  const txt = objs.filter(o => o.type === 'text').map(o => o.text).join('\n');
  check('M18 la pantalla explica el resultado esperado, RUN/STOP y que NO es conexión directa a un motor (etapa de potencia)', /Resultado esperado/.test(txt) && /STOP/.test(txt) && /etapa de potencia/i.test(txt) && /did[aá]ctic/i.test(txt + SPECT.sim.description), txt.slice(0, 200)); }
// ── los cinco ejemplos originales no cambiaron ──
{ const baseline = JSON.parse(fs.readFileSync(path.join(REPO, 'tests/baseline/E10_ejemplos_integrales_sha256.json'), 'utf8')); let same = true; const bad = [];
  Object.keys(baseline).forEach(f => { const h = crypto.createHash('sha256').update(fs.readFileSync(path.join(REPO, 'examples/integrales/' + f))).digest('hex'); if (h !== baseline[f]) { same = false; bad.push(f); } });
  check('M19 los 5 ejemplos originales (.mdeproj.json y .plc) son byte a byte idénticos a E10_FINAL (SHA-256)', same && Object.keys(baseline).length === 10, bad); }
console.log('PASS=' + pass + ' FAIL=' + fail); process.exit(fail ? 1 : 0);
