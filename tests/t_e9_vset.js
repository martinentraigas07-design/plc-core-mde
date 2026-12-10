'use strict';
// E9.1-B — Setpoints numéricos SCADA (VSET / VS0..VS7): FBD, Ladder, IR, decompilador,
// semántica retenida, validación de rangos y equivalencia FIRMWARE (C++ real, host) == SIMULADOR (JS real).
const path = require('path');
const R = process.env.REPO || path.resolve(__dirname, '..');
const H = require('./harness'); const { program, runFirmware, runSim, check } = H;
global.window = global;
global.PlcSymbolTable = require(path.join(R, 'js/compiler/symbol_table.js'));
const LP = require(path.join(R, 'js/compiler/ladder_program.js')); global.LadderProgram = LP;
const C = require(path.join(R, 'js/compiler/compiler.js')); global.PlcCompiler = C;
const D = require(path.join(R, 'js/compiler/ladder_decompiler.js'));
const IRC = require(path.join(R, 'js/compiler/ir_check.js'));
const AST = require(path.join(R, 'js/compiler/ladder_ast.js'));
const DIS = path.join(__dirname, 'hostfw/fwhost_dis');

const OUT = l => l.filter(x => x.startsWith('OUT')).map(x => x.split(' ').slice(1, 5).join(''));
const RC = (l, k) => l.filter(x => x.startsWith(k + ' ')).map(x => +x.split(' ')[1]);
const VSG = l => l.filter(x => x.startsWith('VSGET')).map(x => x.split(' ').slice(1).join(','));
const eq = (name, prog, steps, bin) => {
  const f = runFirmware(prog, steps, bin), s = runSim(prog, steps);
  check(`FW == SIM: ${name}`, f.join('|') === s.join('|'), f.join('|') + '  vs  ' + s.join('|'));
  return f;
};

// ── 1. FBD: VS1 > 50 -> OUT1 ──
const pCmp = program([{ id: 1, name: 'vset1' }, { id: 2, name: 'cmp', data: { op: '>', value: '50' } }, { id: 3, name: 'output1' }], [[1, 2], [2, 3]]);
let ir; try { ir = C.compileFBD(pCmp); check('FBD vset1->cmp->output1 compila', true); } catch (e) { check('FBD vset1->cmp->output1 compila', false, e.message); }
if (ir) {
  const v = ir.program.nodes.find(n => n.type === 'vset1');
  check('FBD: dirección VS0 (área VS) asignada', v && v.address && v.address.area === 'VS' && v.address.index === 0, JSON.stringify(v && v.address));
  check('Tabla de símbolos incluye VS0', JSON.stringify(ir).indexOf('"VS0"') >= 0 || JSON.stringify(ir).indexOf('"VS"') >= 0);
  try { const M = new IRC.Machine(ir); M.scan({ x: [0, 0], a: 0, v: [], vs: [60] }); const a = M.nodes.some(n => n.type === 'output1' && n.state);
    M.scan({ x: [0, 0], a: 0, v: [], vs: [10] }); const b = M.nodes.some(n => n.type === 'output1' && n.state);
    check('IR check: VS0=60 activa OUT1; VS0=10 la apaga', a === true && b === false, a + '/' + b); } catch (e) { check('IR check VSET', false, e.message); }
}
// ── 2. Ladder: CMP con fuente VS3 y SCALE/PWM alimentados por VS0 ──
let irL;
try {
  irL = C.compileLadder({ rungs: [
    { id: 1, paths: [[{ type: 'CMP', src: 'VS3', op: '>=', value: 100 }]], outputs: [{ type: 'COIL', var: 'Y0' }] },
    { id: 2, kind: 'NUM', paths: [], outputs: [], chain: [{ fn: 'SCALE', id: 'S0', src: 'VS0', inMin: 0, inMax: 1000, outMin: 0, outMax: 100 }, { fn: 'PWM', out: 1 }] }] });
  check('Ladder: CMP(VS3) y SCALE(VS0)->PWM compilan', true);
  check('Ladder: IR contiene vset4 y vset1', irL.program.nodes.some(n => n.type === 'vset4') && irL.program.nodes.some(n => n.type === 'vset1'));
} catch (e) { check('Ladder: CMP(VS3) y SCALE(VS0)->PWM compilan', false, e.message); }
['VS8', 'VS-1', 'VS', 'V0S'].forEach(bad => {
  try { C.compileLadder({ rungs: [{ id: 1, paths: [[{ type: 'CMP', src: bad, op: '>', value: 1 }]], outputs: [{ type: 'COIL', var: 'Y0' }] }] }); check(`Ladder: fuente numérica inválida "${bad}" se rechaza`, false); }
  catch (e) { check(`Ladder: fuente numérica inválida "${bad}" se rechaza`, true, e.message.slice(0, 70)); }
});
// ── 3. Decompilación FBD -> Ladder (vset1 -> cmp -> output1) ──
if (ir) { try { const dec = D.decompileIRToLadder(ir); const s = JSON.stringify(dec.rungs);
  check('Decompilador: vset1 -> CMP con src VS0', /"src":"VS0"/.test(s), s.slice(0, 200)); } catch (e) { check('Decompilador VSET', false, e.message); } }
// ── 4. Ida y vuelta Ladder -> IR -> FBD(drawflow) conserva vset ──
if (irL) { try { const df = C.irToDrawflow(irL.program.nodes); const names = Object.values(df.drawflow.Home.data).map(n => n.name);
  check('irToDrawflow conserva vset1 y vset4', names.includes('vset1') && names.includes('vset4'), names.join(',')); } catch (e) { check('irToDrawflow vset', false, e.message); } }

// ── 5. Semántica en C++ real == JS real ──
let f;
f = eq('escribir VS0=60 activa OUT1 (CMP > 50)', pCmp, [['plcmode', 1], ['vcarm', '0000'], ['scan', 2], ['print'], ['vs', 1, 0, 60], ['scan', 2], ['print'], ['vs', 2, 0, 10], ['scan', 2], ['print'], ['vsget']]);
check('  0,60 -> OUT1=1; 10 -> OUT1=0', RC(f, 'VS').join() === '0,0' && OUT(f).join() === '0000,1000,0000' && VSG(f)[0] === '10,0,0,0,0,0,0,0', RC(f, 'VS') + ' ' + OUT(f) + ' ' + VSG(f));
f = eq('sin armar: -2; no cambia', pCmp, [['plcmode', 1], ['vs', 1, 0, 60], ['vsget']]);
check('  not_armed (-2) y valor 0', RC(f, 'VS')[0] === -2 && VSG(f)[0].startsWith('0,'), f.join('|'));
f = eq('idx inválido (8, -1) = -1', pCmp, [['plcmode', 1], ['vcarm', '0000'], ['vs', 1, 8, 1], ['vs', 2, -1, 1]]);
check('  ambos -1', RC(f, 'VS').join() === '-1,-1', RC(f, 'VS').join());
f = eq('fuera de rango (-7) y no consume el id', pCmp, [['plcmode', 1], ['vcarm', '0000'], ['vs', 5, 0, 40000], ['vs', 5, 0, 40], ['vsget']]);
check('  -7 y luego 0 con el MISMO id; valor 40', RC(f, 'VS').join() === '-7,0' && VSG(f)[0].startsWith('40,'), f.join('|'));
f = eq('id repetido = duplicado (1) sin reaplicar', pCmp, [['plcmode', 1], ['vcarm', '0000'], ['vs', 7, 0, 11], ['vs', 7, 0, 99], ['vsget']]);
check('  0, 1; valor queda 11', RC(f, 'VS').join() === '0,1' && VSG(f)[0].startsWith('11,'), f.join('|'));
f = eq('retención: STOP/RUN no borra VSET; reload sí', pCmp, [['plcmode', 1], ['vcarm', '0000'], ['vs', 1, 2, 123], ['plcmode', 0], ['vsget'], ['plcmode', 1], ['vsget'], ['vsreset'], ['vsget']]);
check('  retenido tras STOP y RUN; 0 tras reset', VSG(f).join('|') === '0,0,123,0,0,0,0,0|0,0,123,0,0,0,0,0|0,0,0,0,0,0,0,0', VSG(f).join('|'));
f = eq('en STOP: escritura rechazada (-2: STOP cierra la sesión SCADA, E9.1-C)', pCmp, [['plcmode', 1], ['vcarm', '0000'], ['plcmode', 0], ['vs', 1, 0, 5]]);
check('  -2 not_armed (E9.1-C: el STOP cerró la sesión; antes del cierre de sesión era -5)', RC(f, 'VS')[0] === -2, f.join('|'));
f = eq('E9.1-C: armar en STOP => -5; tras RUN el token viejo no sirve (-2) y rearmar funciona', pCmp, [['plcmode', 1], ['vcarm', '0000'], ['plcmode', 0], ['vcarm', '0000'], ['plcmode', 1], ['vs', 1, 0, 5], ['vcarm', '0000'], ['vs', 2, 0, 5], ['vsget']]);
check('  armar en STOP -5; token viejo -2; rearmado OK y escribe', RC(f, 'VCARM').join() === '0,-5,0' && RC(f, 'VS').join() === '-2,0' && VSG(f)[0].split(',')[0] === '5', f.join('|'));
f = eq('la concesión vencida no permite escribir', pCmp, [['plcmode', 1], ['vcarm', '0000'], ['vs', 1, 0, 5], ['scan', 1050], ['vs', 2, 0, 6], ['vsget']]);
check('  0 y luego -2; valor retenido 5 tras perder la concesión', RC(f, 'VS').join() === '0,-2' && VSG(f)[0].startsWith('5,'), f.join('|'));
f = eq('renovación y escritura mantienen la concesión', pCmp, [['plcmode', 1], ['vcarm', '0000'], ['scan', 600], ['vs', 1, 0, 1], ['scan', 600], ['vs', 2, 0, 2], ['vsget']]);
check('  ambas aceptadas', RC(f, 'VS').join() === '0,0', f.join('|'));
// ── 6. SCALE y PWM alimentados por VS (Ladder -> drawflow -> FW/SIM) ──
if (irL) {
  const pL = { drawflow: C.irToDrawflow(irL.program.nodes).drawflow };
  f = eq('SCALE(VS0 0..1000 -> 0..100) -> PWM2 y CMP(VS3>=100) -> Y0', pL, [['plcmode', 1], ['vcarm', '0000'], ['vs', 1, 0, 500], ['vs', 2, 3, 100], ['scan', 3], ['print']]);
  check('  Y0=1 y PWM2 ≈ 50% del rango', /OUT 1 0 0 0 PWM 0 (\d+) 0 0/.test(f.filter(x => x.startsWith('OUT')).pop()) && +/PWM 0 (\d+)/.exec(f.pop())[1] > 0, f.join('|'));
}
// ── 7. Operación remota deshabilitada (fwhost_dis / CFG.COMMANDS_ENABLED=false) ──
{
  const steps = [['plcmode', 1], ['vcarm', '0000'], ['vs', 1, 0, 5], ['vc', 1, 0, 1, 0], ['vsget']];
  const fd = runFirmware(pCmp, steps, DIS);
  check('FW deshabilitado: arm/vs/vc = -8 (disabled) y VSET sigue en 0', RC(fd, 'VS').join() === '-8' && RC(fd, 'VC').join() === '-8' && VSG(fd)[0].startsWith('0,'), fd.join('|'));
}
// ── 8. API HTTP POST /api/v1/set: mismos códigos y cuerpos en C++ real y JS real ──
{
  const A = (w, o) => ['api', w, typeof o === 'string' ? o : JSON.stringify(o).split('"@TOK"').join('@TOK')];
  const steps = [['plcmode', 1],
    A('set', { tok: 1, id: 1, idx: 0, val: 5 }),                       // sin armar -> 409 not_armed
    ['vcarm', '0000'],
    A('set', { tok: 1, id: 2, idx: 0, val: 5 }),                       // token malo -> 403
    A('set', { tok: '@TOK', id: 3, idx: 0, val: 77 }),                  // 
    A('set', { tok: '@TOK', id: 3, idx: 0, val: 78 }),                  // duplicado -> 200 dup
    A('set', { tok: '@TOK', id: 4, idx: 9, val: 1 }),                   // idx fuera -> 400 bad_args
    A('set', { tok: '@TOK', id: 5, idx: 0, val: 40000 }),               // fuera de rango -> 400 out_of_range
    A('set', { tok: '@TOK', id: 6, idx: 0, val: 1.5 }),                 // no entero -> 400 bad_args
    A('set', { tok: '@TOK', id: 7, idx: 0, val: '5' }),                 // texto -> 400 bad_args
    A('set', { tok: '@TOK', idx: 0, val: 5 }),                          // sin id -> 400
    A('set', '{no es json'),                                           // 400 bad_json
    A('set', '{"tok":1,"id":1,"idx":0,"val":1,"x":"' + 'A'.repeat(400) + '"}'),   // cuerpo > 240 B -> 400
    ['snap'], ['plcmode', 0], A('set', { tok: '@TOK', id: 9, idx: 0, val: 1 })];
  const f = runFirmware(pCmp, steps), s = runSim(pCmp, steps.filter(x => x[0] !== 'snap'));
  const P = l => l.filter(x => x.startsWith('API ')).map(x => { const m = /^API (\d+) (.*)$/.exec(x); const b = JSON.parse(m[2]); return [+m[1], b.res, b.ok]; });
  const pf = P(f), ps = P(s);
  const exp = [[409, 'not_armed'], [403, 'bad_token'], [200, 'accepted'], [200, 'duplicate'], [400, 'bad_args'], [400, 'out_of_range'], [400, 'bad_args'], [400, 'bad_args'], [400, 'bad_args'], [400, 'bad_json'], [400, 'bad_json'], [409, 'not_armed']];   // E9.1-C: tras el STOP la sesión está cerrada: not_armed (antes plc_stopped)
  exp.forEach((e, i) => check(`FW api set #${i}: ${e[0]} ${e[1]}`, pf[i] && pf[i][0] === e[0] && pf[i][1] === e[1], JSON.stringify(pf[i])));
  check('SIM == FW en las 12 respuestas /set (código, res, ok)', JSON.stringify(pf) === JSON.stringify(ps), JSON.stringify(pf) + ' vs ' + JSON.stringify(ps));
  const snap = f.find(x => x.startsWith('SNAP ')); const sj = JSON.parse(snap.replace(/^SNAP \d+ /, ''));
  check('snapshot: vs[0]=77 (el duplicado NO reaplicó 78) y vc/vs con 16/8 elementos', sj.vs[0] === 77 && sj.vs.length === 8 && sj.vc.length === 16, JSON.stringify(sj.vs));
  const fd = runFirmware(pCmp, [['plcmode', 1], A('arm', { pin: '0000' }), A('set', { tok: '@TOK', id: 1, idx: 0, val: 5 })], DIS).filter(x => x.startsWith('API ')).map(x => /^API (\d+) (.*)$/.exec(x)).map(m => [+m[1], JSON.parse(m[2]).res]);
  check('FW deshabilitado: arm y set responden 403 disabled', fd.length === 2 && fd.every(r => r[0] === 403 && r[1] === 'disabled'), JSON.stringify(fd));
}
// ── 9. .plc: un archivo E8/E9.1 (8 VCMD, sin vset) se sigue importando; uno con vset también ──
{
  const PP = require(path.join(R, 'js/project/plc_project.js'));
  const old = PP.build({ name: 'viejo', editor: 'fbd', fbd: program([{ id: 1, name: 'vcmd8' }, { id: 2, name: 'output1' }], [[1, 2]]) });
  const nuevo = PP.build({ name: 'nuevo', editor: 'fbd', fbd: pCmp });
  const r1 = PP.parse(PP.serialize(old)), r2 = PP.parse(PP.serialize(nuevo));
  check('.plc: proyecto previo (vcmd8) importa', r1.ok, (r1.errors || []).join('|'));
  check('.plc: proyecto con vset1 importa', r2.ok, (r2.errors || []).join('|'));
}
const { fail } = H.summary();
console.log(`E9.1-B VSET: PASS ${H.summary().pass} FAIL ${fail}`);
process.exit(fail ? 1 : 0);
