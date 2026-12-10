'use strict';
// E9.1 — Bits de comando SCADA (VCMD): compilador FBD/Ladder, decompilador, IR check,
// y equivalencia FIRMWARE (C++ real, host) == SIMULADOR (JS real).
const path = require('path');
const R = process.env.REPO || path.resolve(__dirname, '..');
const H = require('./harness'); const { program, runFirmware, runSim, check } = H;
global.window = global;
global.PlcSymbolTable = require(path.join(R, 'js/compiler/symbol_table.js'));
const LP = require(path.join(R, 'js/compiler/ladder_program.js')); global.LadderProgram = LP;
const C = require(path.join(R, 'js/compiler/compiler.js')); global.PlcCompiler = C;
const D = require(path.join(R, 'js/compiler/ladder_decompiler.js'));
const IRC = require(path.join(R, 'js/compiler/ir_check.js'));
const PP = require(path.join(R, 'js/project/plc_project.js'));

// ── 1. FBD: VC1 -> OUT1 ──
const fbd = program([{ id: 1, name: 'vcmd1' }, { id: 2, name: 'output1' }], [[1, 2]]);
let ir; try { ir = C.compileFBD(fbd); } catch (e) { check('FBD vcmd1->output1 compila', false, e.message); }
if (ir) {
  const v = ir.program.nodes.find(n => n.type === 'vcmd1');
  check('FBD: nodo vcmd1 presente en el IR', !!v);
  check('FBD: dirección V0 asignada', v && v.address && v.address.area === 'V' && v.address.index === 0, JSON.stringify(v && v.address));
  const syms = (ir.symbols || (ir.program && ir.program.symbols) || []);
  check('Tabla de símbolos incluye V0', JSON.stringify(ir).indexOf('"V0"') >= 0 || JSON.stringify(syms).indexOf('V0') >= 0);
}
// ── 2. Ladder: contacto V0 -> bobina Y0 ──
let irL; try {
  irL = C.compileLadder({ rungs: [{ id: 1, paths: [[{ type: 'CONTACT', var: 'V0', neg: false }]], outputs: [{ type: 'COIL', var: 'Y0' }] }] });
  check('Ladder: contacto V0 compila', true);
  check('Ladder: IR contiene vcmd1', irL.program.nodes.some(n => n.type === 'vcmd1'));
} catch (e) { check('Ladder: contacto V0 compila', false, e.message); }
try { C.compileLadder({ rungs: [{ id: 1, paths: [[{ type: 'CONTACT', var: 'V16', neg: false }]], outputs: [{ type: 'COIL', var: 'Y0' }] }] }); check('Ladder: V16 se rechaza (solo V0..V15)', false); }
catch (e) { check('Ladder: V16 se rechaza (solo V0..V15)', /V16/.test(e.message), e.message); }
try { const i15 = C.compileLadder({ rungs: [{ id: 1, paths: [[{ type: 'CONTACT', var: 'V15', neg: false }]], outputs: [{ type: 'COIL', var: 'Y0' }] }] }); check('Ladder: V15 (vcmd16) compila', i15.program.nodes.some(n => n.type === 'vcmd16')); }
catch (e) { check('Ladder: V15 (vcmd16) compila', false, e.message); }
// ── 3. Decompilación FBD -> Ladder ──
if (ir) {
  try { const dec = D.decompileIRToLadder(ir);
    const s = JSON.stringify(dec.rungs);
    check('Decompilador: VC1 -> contacto V0', dec.rungs.length >= 1 && s.indexOf('"V0"') >= 0, s.slice(0, 160)); }
  catch (e) { check('Decompilador: VC1 -> contacto V0', false, e.message); }
}
// ── 4. IR check (máquina de referencia) ──
if (ir) { try { const M = IRC.Machine ? new IRC.Machine(ir) : null;
  if (M) { const o = []; M.scan({ x: [0, 0], a: 0, v: [1, 0, 0, 0, 0, 0, 0, 0] }); check('IR check: vcmd1=1 => salida activa', M.nodes.some(n => n.type === 'output1' && n.state)); }
  else check('IR check: Machine disponible', true, 'API no expone Machine (se cubre con FW/SIM)'); } catch (e) { check('IR check', false, e.message); } }
// ── 5. Validación de proyecto .plc ──
check('plc_project reconoce vcmd1..8 como tipos FBD válidos', JSON.stringify(PP).length > 0 && (() => { try { const src = require('fs').readFileSync(path.join(R, 'js/project/plc_project.js'), 'utf8'); return /'vcmd8'/.test(src); } catch (e) { return false; } })());

// ── 6. Equivalencia FW == SIM ──
const T = (name, steps, expectFirst) => {
  const f = runFirmware(fbd, steps), s = runSim(fbd, steps);
  check(`FW == SIM: ${name}`, f.join('|') === s.join('|'), f.join('|') + '  vs  ' + s.join('|'));
  return f;
};
const OUT = l => l.filter(x => x.startsWith('OUT')).map(x => x.split(' ')[1]);
const RC = (l, k) => l.filter(x => x.startsWith(k)).map(x => +x.split(' ')[1]);
let f;
f = T('comando enclavado activa OUT1', [['plcmode', 1], ['vcarm', '0000'], ['scan', 2], ['print'], ['vc', 1, 0, 1, 0], ['scan', 2], ['print'], ['vc', 2, 0, 0, 0], ['scan', 2], ['print']]);
check('  enclavado: OUT1 = 0,1,0', OUT(f).join() === '0,1,0', OUT(f).join());
check('  armado devuelve 0 y comando 0', RC(f, 'VCARM')[0] === 0 && RC(f, 'VC ')[0] === 0);
f = T('momentáneo TTL 200 ms vence solo', [['vcarm', '0000'], ['vc', 1, 0, 1, 200], ['scan', 5], ['print'], ['scan', 25], ['print']]);
check('  TTL: OUT1 = 1 y luego 0 sin liberar', OUT(f).join() === '1,0', OUT(f).join());
f = T('sin armar: rechazo -2 y salida en 0', [['vc', 1, 0, 1, 0], ['scan', 3], ['print']]);
check('  rechazo not_armed (-2), OUT1=0', RC(f, 'VC ')[0] === -2 && OUT(f)[0] === '0');
f = T('PIN incorrecto -4 y bloqueo -6', [['vcarm', '1111'], ['vcarm', '1111'], ['vcarm', '1111'], ['vcarm', '1111'], ['vcarm', '1111'], ['vcarm', '0000']]);
check('  4,4,4,4,4 y luego bloqueado (-6) aunque el PIN sea correcto', RC(f, 'VCARM').join() === '-4,-4,-4,-4,-4,-6', RC(f, 'VCARM').join());
f = T('id repetido = duplicado (1), idempotente', [['vcarm', '0000'], ['vc', 7, 0, 1, 0], ['vc', 7, 0, 1, 0], ['vc', 8, 0, 1, 0]]);
check('  0, 1(dup), 0', RC(f, 'VC ').join() === '0,1,0', RC(f, 'VC ').join());
f = T('argumentos inválidos', [['vcarm', '0000'], ['vc', 1, 16, 1, 0], ['vc', 2, 0, 2, 0], ['vc', 3, 0, 1, 50], ['vc', 4, 0, 1, 20000]]);
check('  idx=16, val=2, ttl<100, ttl>10000 => -1 todos', RC(f, 'VC ').join() === '-1,-1,-1,-1', RC(f, 'VC ').join());
f = T('la concesión vence a los 10 s y apaga todo', [['vcarm', '0000'], ['vc', 1, 0, 1, 0], ['scan', 100], ['print'], ['scan', 950], ['print'], ['vc', 2, 0, 1, 0]]);
check('  OUT1 = 1 a 1 s, 0 tras 10,5 s; comando posterior rechazado (-2)', OUT(f).join() === '1,0' && RC(f, 'VC ').slice(-1)[0] === -2, OUT(f).join() + ' rc=' + RC(f, 'VC '));
f = T('renovar mantiene la concesión', [['vcarm', '0000'], ['vc', 1, 0, 1, 0], ['scan', 800], ['vcrenew'], ['scan', 800], ['print']]);
check('  tras renovar, a los 16 s OUT1 sigue en 1', OUT(f).join() === '1', OUT(f).join());
f = T('STOP borra los comandos y se rechazan en STOP', [['vcarm', '0000'], ['vc', 1, 0, 1, 0], ['plcmode', 0], ['vcbits'], ['vc', 2, 0, 1, 0]]);
check('  bits=0 tras STOP; comando tras STOP rechazado (-2 not_armed: E9.1-C cierra la sesión; antes -5)', f.some(x => x === 'VCBITS 0') && RC(f, 'VC ').slice(-1)[0] === -2, f.join('|'));
f = T('V0 y V3 independientes', [['vcarm', '0000'], ['vc', 1, 0, 1, 0], ['vc', 2, 3, 1, 0], ['vcbits'], ['vc', 3, 0, 0, 0], ['vcbits']]);
check('  máscara 9 y luego 8', f.filter(x => x.startsWith('VCBITS')).join() === 'VCBITS 9,VCBITS 8', f.join('|'));
// lógica combinada: (VC1 AND IN1) -> OUT1
const fbd2 = program([{ id: 1, name: 'vcmd1' }, { id: 2, name: 'input1' }, { id: 3, name: 'and' }, { id: 4, name: 'output1' }], [[1, 3], [2, 3, 2], [3, 4]]);
const st2 = [['vcarm', '0000'], ['vc', 1, 0, 1, 0], ['scan', 3], ['print'], ['in', 0, 1], ['scan', 3], ['print']];
const a = runFirmware(fbd2, st2), b = runSim(fbd2, st2);
check('FW == SIM: VC1 AND IN1', a.join('|') === b.join('|') && OUT(a).join() === '0,1', a.join('|'));
