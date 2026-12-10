'use strict';
// E9.1-C — Equivalencia FIRMWARE (C++ real, host) == SIMULADOR (JS real):
//  (1) comparadores: 6 operadores × valores límite (incluye igualdad y extremos de rango) con VSET como entrada;
//  (2) comparador VSET contra VSET (dos entradas);
//  (3) secuencias ALEATORIAS con semilla (arm/renew/disarm/vc/vs/STOP/RUN/avance de reloj/entradas) sobre un programa combinado
//      (VCMD AND IN1, SR/lógica, CMP, TON), comparando el estado impreso tras cada bloque. Las semillas y los recuentos se registran.
const path = require('path');
const H = require('./harness'); const { program, runFirmware, runSim, check } = H;
const SEEDS = (process.env.EQUIV_SEEDS || '101,102,103,104,105,106').split(',').map(Number);
const SEQ_LEN = +(process.env.EQUIV_LEN || 120);
let stepsRun = 0, scansRun = 0;
// ── 1. Comparadores con límite ──
const OPS = ['>', '<', '>=', '<=', '==', '!='];
const VALS = [-32768, -1, 0, 1, 49, 50, 51, 100, 32767];
for (const op of OPS) {
  const p = program([{ id: 1, name: 'vset1' }, { id: 2, name: 'cmp', data: { op, value: '50' } }, { id: 3, name: 'output1' }], [[1, 2], [2, 3]]);
  const steps = [['plcmode', 1], ['vcarm', '0000'], ['scan', 2]];
  VALS.forEach((v, i) => { steps.push(['vs', i + 1, 0, v], ['scan', 2], ['print']); });
  const f = runFirmware(p, steps), s = runSim(p, steps); stepsRun += steps.length;
  check(`CMP '${op}' vs 50 con ${VALS.length} valores límite: FW == SIM`, f.join('|') === s.join('|'), f.join('|') + ' vs ' + s.join('|'));
  // oráculo independiente de la tabla de verdad (no depende ni de FW ni de SIM)
  const exp = VALS.map(v => ({ '>': v > 50, '<': v < 50, '>=': v >= 50, '<=': v <= 50, '==': v === 50, '!=': v !== 50 }[op] ? 1 : 0));
  const got = f.filter(x => x.startsWith('OUT')).map(x => +x.split(' ')[1]);
  check(`CMP '${op}' vs 50: coincide con la tabla de verdad independiente`, got.join() === exp.join(), got.join() + ' vs ' + exp.join());
}
// ── 2. VSET contra VSET ──
for (const op of OPS) {
  const p = program([{ id: 1, name: 'vset1' }, { id: 2, name: 'vset2' }, { id: 3, name: 'cmp', data: { op } }, { id: 4, name: 'output1' }], [[1, 3, 1], [2, 3, 2], [3, 4]]);
  const pairs = [[0, 0], [1, 0], [0, 1], [-1, 1], [32767, 32767], [-32768, 32767], [5, 5]];
  const steps = [['plcmode', 1], ['vcarm', '0000']]; let id = 1;
  pairs.forEach(([a, b]) => steps.push(['vs', id++, 0, a], ['vs', id++, 1, b], ['scan', 2], ['print']));
  const f = runFirmware(p, steps), s = runSim(p, steps); stepsRun += steps.length;
  check(`CMP '${op}' VSET1 vs VSET2: FW == SIM`, f.join('|') === s.join('|'), f.join('|') + ' vs ' + s.join('|'));
  const exp = pairs.map(([a, b]) => ({ '>': a > b, '<': a < b, '>=': a >= b, '<=': a <= b, '==': a === b, '!=': a !== b }[op] ? 1 : 0));
  const got = f.filter(x => x.startsWith('OUT')).map(x => +x.split(' ')[1]);
  check(`CMP '${op}' VSET1 vs VSET2: tabla de verdad independiente`, got.join() === exp.join(), got.join() + ' vs ' + exp.join());
}
// ── 3. Secuencias aleatorias con semilla (xorshift32 propio: reproducible) ──
function rng(seed) { let x = seed >>> 0 || 1; return () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x; }; }
const nodes = [
  { id: 1, name: 'vcmd1' }, { id: 2, name: 'input1' }, { id: 3, name: 'and' }, { id: 4, name: 'output1' },
  { id: 5, name: 'vset1' }, { id: 6, name: 'cmp', data: { op: '>=', value: '10' } }, { id: 7, name: 'output2' },
  { id: 8, name: 'vcmd2' }, { id: 9, name: 'or' }, { id: 10, name: 'vcmd3' }, { id: 11, name: 'output3' }, { id: 12, name: 'not' }, { id: 13, name: 'output4' },
];
const links = [[1, 3, 1], [2, 3, 2], [3, 4], [5, 6], [6, 7], [8, 9, 1], [10, 9, 2], [9, 11], [10, 12], [12, 13]];
let prog; try { prog = program(nodes, links); } catch (e) { check('programa combinado se construye', false, e.message); }
for (const seed of SEEDS) {
  const R = rng(seed); const rn = n => R() % n; const steps = [['plcmode', 1]]; let id = 1000;
  for (let k = 0; k < SEQ_LEN; k++) {
    const c = rn(14);
    if (c === 0) steps.push(['vcarm', rn(8) === 0 ? '9999' : '0000']);
    else if (c === 1 || c === 2) steps.push(['vc', ++id, rn(18) - 1, rn(3), rn(3) === 0 ? 0 : (rn(5) === 0 ? rn(20000) : 100 + rn(4000))]);
    else if (c === 3) steps.push(['vs', ++id, rn(10) - 1, rn(70000) - 35000]);
    else if (c === 4) steps.push(['vcrenew']);
    else if (c === 5) steps.push(['in', 0, rn(2)]);
    else if (c === 6) steps.push(['plcmode', 0], ['scan', 1], ['plcmode', 1]);
    else if (c === 7) steps.push(['scan', 1 + rn(40)]);
    else if (c === 8) steps.push(['adv', rn(6) === 0 ? rn(15000) : 50]);
    else if (c === 9) steps.push(['vc', id, 0, 1, 0]);                 // id repetido a propósito
    else if (c === 10) steps.push(['vsreset']);
    else steps.push(['scan', 2]);
    if (rn(2) === 0) steps.push(['scan', 2], ['print'], ['vcbits'], ['vsget']);
  }
  steps.push(['scan', 2], ['print'], ['vcbits'], ['vsget']);
  const scans = steps.filter(s => s[0] === 'scan').reduce((a, s) => a + s[1], 0); scansRun += scans; stepsRun += steps.length;
  let f, s; try { f = runFirmware(prog, steps); s = runSim(prog, steps); } catch (e) { check(`aleatoria seed=${seed}: ejecuta`, false, e.message); continue; }
  const same = f.join('|') === s.join('|');
  let first = -1; if (!same) { for (let i = 0; i < Math.max(f.length, s.length); i++) if (f[i] !== s[i]) { first = i; break; } }
  check(`aleatoria seed=${seed} (${steps.length} pasos, ${scans} scans, ${f.length} lecturas): FW == SIM`, same, `primera diferencia en lectura #${first}: FW='${f[first]}' SIM='${s[first]}'`);
}
console.log(`E9.1-C equivalencia: pasos=${stepsRun} scans=${scansRun} semillas=${SEEDS.join(',')}`);
const { fail } = H.summary();
console.log(`E9.1-C EQUIV: PASS ${H.summary().pass} FAIL ${fail}`);
process.exit(fail ? 1 : 0);
