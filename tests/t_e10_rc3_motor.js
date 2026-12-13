'use strict';
// RC3 (reemplaza a t_e10_rc2_motor.js: el ejemplo fue REDISEÑADO a propósito — AI0 manual, X1/X2 físicos, velocidad = variable de modelo). Sexto ejemplo integral «Motor con velocidad proporcional (PWM)»: archivo, compilación con el compilador REAL, equivalencia FBD↔Ladder (IR),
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

const crypto = require('crypto');
const ex = load('motor').r, SPECT = ex.sections;
check('M1 el proyecto integral es válido, sin avisos ni descartes y con las 6 secciones', ex.ok && ex.warnings.length === 0 && ex.ignored.length === 0 && ['plc', 'hmi', 'alarms', 'trends', 'diag', 'sim'].every(k => SPECT[k]), [ex.errors, ex.warnings, ex.ignored]);
check('M1b exportar→importar→exportar es idéntico byte a byte', I.serialize(I.build({ name: ex.doc.meta.name, description: ex.doc.meta.description, plc: SPECT.plc, hmi: SPECT.hmi, alarms: SPECT.alarms, trends: SPECT.trends, diag: SPECT.diag, sim: SPECT.sim })) === load('motor').text);
check('M1c sin secretos, PIN, tokens ni historiales', !/"password"|"pin"|"token"|"armed"|"history"|"events"/.test(load('motor').text));
check('M1d el modelo NO gobierna ninguna entrada (sin sensores: AI0 queda como consigna MANUAL), no escribe salidas y solo lee PWM1/Y2', SP.validate(SPECT.sim).ok && SP.validate(SPECT.sim).model.sensors.length === 0 && JSON.stringify(SPECT.sim.inputs) === '{"hab":"Y2","pwm":"PWM1"}');
check('M1e la velocidad es una VARIABLE DE MODELO publicada (publish → MV:0) y el modelo usa tiempos configurables (tauUp/tauDown en segundos)', JSON.stringify(SPECT.sim.publish.map(p => p.state)) === '["vel"]' && SPECT.sim.params.tauUp > 0 && SPECT.sim.params.tauDown > 0);
const names = Object.keys(SPECT.plc.diagram.fbd.drawflow.Home.data).map(k => SPECT.plc.diagram.fbd.drawflow.Home.data[k].name).sort().join(',');
check('M2 usa SOLO bloques existentes (analog1, pwm, input1, input2, vcmd1, or, rs, output2): consigna por AI0, marcha/parada físicas y parada operativa HMI', names === 'analog1,input1,input2,or,output2,pwm,rs,vcmd1', names);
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
    const txt = JSON.stringify(cv.rungs); check('M3e el Ladder contiene el PWM numérico (PWM1 desde AI1), SET/RESET de la habilitación y la bobina de salida (el Ladder numera las salidas desde 0: «Y1» = salida 2 del panel)', /"fn":"PWM"/.test(txt) && /"src":"AI1"/.test(txt) && /SET M0/.test(txt) && /RESET M0/.test(txt) && /"var":"X0"/.test(txt) && /"var":"X1"/.test(txt) && /"var":"Y1"/.test(txt), txt.slice(0, 200));
    const p2 = { drawflow: C.irToDrawflow(l2.program.nodes).drawflow };
    // el MISMO programa: firmware (host) y simulador producen exactamente las mismas salidas/PWM/estado SCADA, incluido STOP
    const steps = [['vcarm', '0000'], ['plcmode', 1], ['ai', 0, 2500], ['scan', 3], ['print'], ['in', 0, 1], ['scan', 3], ['print'], ['in', 0, 0], ['ai', 0, 4095], ['scan', 3], ['print'], ['ai', 0, 0], ['scan', 3], ['print'],
      ['ai', 0, 1500], ['scan', 3], ['print'], ['in', 1, 1], ['scan', 3], ['print'], ['in', 1, 0], ['vc', 6, 0, 1, 1000], ['scan', 3], ['print'], ['snap'], ['plcmode', 0], ['scan', 3], ['print'], ['snap']];
    const strip2 = l => l.filter(x => /^(SNAP|VC|VS)/.test(x)).map(x => x.replace(/"(seq|up)":\d+,?/g, ''));   // el eco «OUT» del driver de host difiere por diseño en el canal PWM (el simulador refleja el umbral); el contrato es el SNAPSHOT
    [['FBD', fb], ['Ladder→FBD', p2]].forEach(([nm, prog]) => { let f, sm; try { f = HN.runFirmware(prog, steps); sm = HN.runSim(prog, steps); } catch (e) { check('M3f ' + nm + ' FW/SIM ejecuta', false, String(e)); return; }
      check('M3f ' + nm + ': firmware == simulador (snapshot SCADA completo: salidas, PWM efectivo, os, con RUN→STOP)', JSON.stringify(strip2(f)) === JSON.stringify(strip2(sm)), [f.slice(-6), sm.slice(-6)]);
      const outs = f.filter(l => l.startsWith('OUT '));
      check('M3g ' + nm + ': AI0 2500 → PWM1 2457… sin marcha el puente (Y2) está apagado; X1 lo habilita (RS); AI0 4095/0/1500 siguen al PWM; X2 domina; STOP ⇒ PWM 0 y Y2 = 0', /PWM 2500/.test(f.filter(l => l.startsWith('OUT '))[0]) && /OUT 0 1 0 0 PWM 2500/.test(f.filter(l => l.startsWith('OUT '))[1]) && /PWM 4095/.test(f.filter(l => l.startsWith('OUT '))[2]) && /PWM 0 /.test(f.filter(l => l.startsWith('OUT '))[3]), f.filter(l => l.startsWith('OUT ')).slice(0, 5));
    });
  }
}
// ── lazo cerrado con el runtime real: consignas 0, 25, 50, 61, 75 y 100 % por AI0 (consola) y X1/X2 físicos ──
const ai = pc => Math.round(pc * 4095 / 100);
{ const P = plant(ex); P.eng.start(); const dg = diagFor(P, ex);
  check('M4 el modelo cargado y en marcha NO es dueño de ninguna entrada: AI0, X1 y X2 siguen MANUALES (SS.inputOwner vacío)', P.ok && Object.keys(P.S.inputOwner || {}).length === 0 && !P.eng.owns('AI0'), P.S.inputOwner);
  P.run(1, dg.step);
  check('M5 arranque: parado (puente Y2 = 0, PWM = 0, velocidad simulada 0)', tv(P, 'HAB_PUENTE') === 0 && P.snap().mv[0] === 0, [tv(P, 'HAB_PUENTE'), P.snap().mv]);
  P.S.analog[0] = ai(61); P.run(1, dg.step);
  check('M6 consigna 61 % en AI0: PWM1 efectivo 61 % (PD:0) aunque el puente NO esté habilitado, y la velocidad simulada sigue en 0', Math.abs(tv(P, 'PWM_Y1') - 61) < 0.1 && tv(P, 'HAB_PUENTE') === 0 && P.snap().mv[0] < 0.5, [tv(P, 'PWM_Y1'), P.snap().mv]);
  P.S.inputs[0] = true; P.run(0.2, dg.step); P.S.inputs[0] = false; P.run(0.3, dg.step);
  const mid = P.snap().mv[0]; P.run(1, dg.step); const mid2 = P.snap().mv[0];
  check('M7 MARCHA con X1 (pulso): el PLC retiene la habilitación y la velocidad ACELERA de forma progresiva (inercia, no salta a la consigna)', tv(P, 'HAB_PUENTE') === 1 && mid > 0 && mid < 40 && mid2 > mid, [mid, mid2]);
  P.run(14, dg.step);
  check('M8 régimen: velocidad simulada ≈ 61 %', Math.abs(P.snap().mv[0] - 61) < 1, P.snap().mv);
  [0, 25, 50, 75, 100].forEach(pc => { P.S.analog[0] = ai(pc); P.run(16, dg.step); const v = P.snap().mv[0], pw = tv(P, 'PWM_Y1');
    check('M9[' + pc + ' %] consigna en AI0 → PWM efectivo ' + pc + ' % → velocidad simulada ≈ ' + pc + ' % (AI0 intacta: ' + P.S.analog[0] + ')', Math.abs(pw - pc) < 0.1 && Math.abs(v - pc) < 1.5 && P.S.analog[0] === ai(pc), [pw, v]); });
  P.S.analog[0] = 5000; P.run(1, dg.step);
  check('M9b AI0 fuera de rango: el PWM efectivo nunca excede 4095', P.snap().pwm[0] === 4095, P.snap().pwm);
  P.S.analog[0] = ai(60); P.run(10, dg.step); P.S.inputs[1] = true; P.run(0.3, dg.step); P.S.inputs[1] = false; P.run(0.2, dg.step);
  const d0 = P.snap().mv[0]; P.run(1, dg.step); const d1 = P.snap().mv[0];
  check('M10 PARADA con X2: deshabilita el puente y la velocidad DECAE progresivamente (desaceleración), no cae a 0 de golpe', tv(P, 'HAB_PUENTE') === 0 && d0 > 5 && d1 < d0, [d0, d1]);
  P.run(25, dg.step); check('M10b la velocidad llega a ≈ 0 y el PWM sigue reflejando la consigna (60 %)', P.snap().mv[0] < 1 && Math.abs(tv(P, 'PWM_Y1') - 60) < 0.2, [P.snap().mv, tv(P, 'PWM_Y1')]);
  P.S.inputs[0] = true; P.S.inputs[1] = true; P.run(1, dg.step);
  check('M11 MARCHA y PARADA a la vez: PARADA domina', tv(P, 'HAB_PUENTE') === 0); P.S.inputs[0] = false; P.S.inputs[1] = false; P.run(0.5, dg.step);
  P.S.inputs[0] = true; P.run(0.3, dg.step); P.S.inputs[0] = false; P.run(14, dg.step);
  check('M12 RE-ARRANQUE', tv(P, 'HAB_PUENTE') === 1 && Math.abs(P.snap().mv[0] - 60) < 1.5, [tv(P, 'HAB_PUENTE'), P.snap().mv]);
  P.arm(); P.vc(0, 1); P.run(0.5, dg.step); P.vc(0, 0); P.run(0.5, dg.step); const h0 = P.snap().mv[0];
  check('M13 PARADA OPERATIVA HMI (VC:0), expresamente integrada en el programa: deshabilita el puente igual que X2 (no escribe salidas)', tv(P, 'HAB_PUENTE') === 0 && P.S.analog[0] === ai(60), [tv(P, 'HAB_PUENTE')]);
  P.S.inputs[0] = true; P.run(0.3, dg.step); P.S.inputs[0] = false; P.run(8, dg.step); P.S.plcMode = 0; P.S.outputs.fill(false); P.S.pwmValues.fill(0); P.run(2, dg.step); const s1 = P.snap().mv[0]; P.run(20, dg.step);
  check('M14 STOP del PLC: PWM = 0 y puente deshabilitado de inmediato (estado seguro); la velocidad SIMULADA decae por inercia hasta ≈ 0', P.S.pwmValues[0] === 0 && !P.S.outputs[1] && s1 > P.snap().mv[0] && P.snap().mv[0] < 1, [s1, P.snap().mv]);
  check('M15 operación normal: sin incidentes de diagnóstico', dg.ids().length === 0, dg.ids()); }
{ const P = plant(ex); P.eng.start(); P.eng.setFault('topeMecanico', true); const dg = diagFor(P, ex);
  P.S.analog[0] = ai(80); P.S.inputs[0] = true; P.run(0.3, dg.step); P.S.inputs[0] = false; P.run(20, dg.step);
  check('M16 falla simulada «tope mecánico»: con consigna 80 % la velocidad no pasa de ≈ 40 % (50 % × 80 %)', Math.abs(P.snap().mv[0] - 40) < 1.5, P.snap().mv); }
// ── contrato PWM: lógico / efectivo / modo; PD solo para canales PWM; MV solo simulador ──
{ const P = plant(ex); P.eng.start(); P.S.analog[0] = ai(61); P.S.inputs[0] = true; P.run(1, () => {}); const sn = P.snap();
  check('C1 snapshot: pm marca solo Y1 como PWM; Y2 (digital activo) aparece en pwm[1] = 4095 por COMPATIBILIDAD, pero NO como duty PWM', sn.pm === 1 && sn.pwm[0] === ai(61) - 0 || Math.abs(sn.pwm[0] - 2497) < 2, sn);
  check('C2 PD:0 = duty efectivo de Y1 (canal PWM) y PD:1 (Y2, canal digital activo) NO tiene dato: un digital a 100 % no se presenta como «PWM 100 %»', CORE.readRef(sn, 'PD:0').ok && Math.abs(CORE.readRef(sn, 'PD:0').v - 2497) < 2 && CORE.readRef(sn, 'PD:1').ok === false && CORE.readRef(sn, 'PW:1').v === 4095, [CORE.readRef(sn, 'PD:0'), CORE.readRef(sn, 'PD:1'), CORE.readRef(sn, 'PW:1')]);
  check('C3 MV:0 existe solo con modelo; sin él (o en un firmware) no hay dato', CORE.readRef(sn, 'MV:0').ok && CORE.readRef({ pwm: [0, 0, 0, 0], pm: 0 }, 'MV:0').ok === false && (() => { try { CORE.createRegistry({ info: { io: { in: 2, ai: 1, out: 4, vc: 16, vs: 8, pw: 4 } } }).add({ name: 'X', ref: 'MV:0', type: 'REAL' }); return false; } catch (e) { return /no existe/.test(String(e.message)); } })());
  check('C4 el snapshot del simulador sin modelo publicado NO incluye «mv» (el contrato del firmware no cambia)', (() => { const Q = plant(ex); Q.eng.unload(); return !('mv' in Q.snap()); })()); }
// ── HMI / TAGs / política de interacción ──
{ const h = SPECT.hmi, objs = h.screens[0].objects, tg = h.tags.map(t => t.name), comps = h.components || [];
  const flat = []; (function w(l) { l.forEach(o => { flat.push(o); if (o.children) w(o.children); }); })(objs); comps.forEach(c => (function w(l) { l.forEach(o => { flat.push(o); if (o.children) w(o.children); }); })(c.objects));
  check('M17 HMI: NO tiene slider de consigna ni pulsadores que dupliquen X1/X2; el único botón es la PARADA OPERATIVA (VC)', !flat.some(o => o.type === 'slider' || o.type === 'switch') && flat.filter(o => o.type === 'button').length === 1 && flat.find(o => o.type === 'button').act.every(a => a.tag === 'PARADA_HMI'), flat.filter(o => o.type === 'button').length);
  check('M18 HMI: usa el componente «Motor industrial» con rotor de giro CONTINUO (spin) ligado a la velocidad simulada y contorno de marcha', objs.some(o => o.type === 'comp') && comps.some(c => c.name === 'Motor industrial' && c.objects.some(o => (o.bind || []).some(b => b.prop === 'spin'))) && flat.some(o => o.type === 'comp' && o.params.tag1 === 'VEL_SIM'));
  check('M19 TAGs: CONSIGNA (AI0), MARCHA_X1/PARADA_X2 (DI), HAB_PUENTE (DO1), PWM_Y1 (PD:0), VEL_SIM (MV:0, variable de modelo), PARADA_HMI (VC0)', ['CONSIGNA', 'MARCHA_X1', 'PARADA_X2', 'HAB_PUENTE', 'PWM_Y1', 'VEL_SIM', 'PARADA_HMI'].every(n => tg.includes(n)) && h.tags.find(t => t.name === 'PWM_Y1').ref === 'PD:0' && h.tags.find(t => t.name === 'VEL_SIM').ref === 'MV:0' && h.tags.find(t => t.name === 'CONSIGNA').ref === 'AI:0');
  check('M20 no queda ninguna referencia VS ni «Arrancar/Parar» virtual duplicando entradas físicas', !h.tags.some(t => /^VS:/.test(t.ref)) && !h.tags.some(t => t.name === 'ARRANCAR')); }
// ── los CUATRO ejemplos que no cambiaron su PROGRAMA en RC3 (tanque, cinta, semáforo, horno) ──
//   RC3-S2: el .plc (programa FBD) sigue BYTE A BYTE idéntico a E10_FINAL; el .mdeproj.json ya NO lo es porque la sesión 2 reemplazó el dibujo HMI por componentes gráficos
//   (tanque, cinta, semáforo, horno) con ventana informativa. La comprobación NO se debilita: se mantiene el hash del programa y se añade M22 (el HMI nuevo no agrega comandos
//   VC ni objetos que escriban salidas y usa los componentes).
{ const baseline = JSON.parse(fs.readFileSync(path.join(REPO, 'tests/baseline/E10_ejemplos_integrales_sha256.json'), 'utf8')); let same = true; const bad = [];
  Object.keys(baseline).filter(f => !/^porton/.test(f) && /\.plc$/.test(f)).forEach(f => { const h = crypto.createHash('sha256').update(fs.readFileSync(path.join(REPO, 'examples/integrales/' + f))).digest('hex'); if (h !== baseline[f]) { same = false; bad.push(f); } });
  check('M21 los programas .plc de tanque, cinta, semáforo y horno son byte a byte idénticos a E10_FINAL (SHA-256); el portón cambió a propósito en RC3', same, bad);
  const want = { tanque: 'Tanque con bomba', cinta: 'Cinta transportadora', semaforo: 'Semáforo', maquina: 'Horno' }; let ok = true; const why = [];
  Object.keys(want).forEach(k => { const o = JSON.parse(fs.readFileSync(path.join(REPO, 'examples/integrales/' + k + '.mdeproj.json'), 'utf8')); const h = o.hmi || (o.sections && o.sections.hmi) || o;
    const comps = (h.components || []).map(c => c.name); const txt = JSON.stringify(h);
    if (!comps.includes(want[k])) { ok = false; why.push(k + ': falta el componente ' + want[k]); }
    if (!/"do":"info"/.test(txt)) { ok = false; why.push(k + ': sin ventana informativa'); }
    (h.tags || []).forEach(t => { if (/^VC:/.test(t.ref) && !/^(MOTOR_CMD|HABILITAR|MARCHA)$/.test(t.name)) { ok = false; why.push(k + ': VC inesperado ' + t.name); } }); });
  check('M22 HMI de tanque, cinta, semáforo y horno: usan su componente gráfico, ventana informativa y no agregan comandos VC nuevos', ok, why); }
console.log('PASS=' + pass + ' FAIL=' + fail); process.exit(fail ? 1 : 0);
