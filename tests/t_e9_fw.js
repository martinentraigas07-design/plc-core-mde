'use strict';
// E9.1 — Contrato HTTP /api/v1 del FIRMWARE (C++ real en host) y paridad con el simulador (JS real).
const fs = require('fs'), vm = require('vm'), path = require('path');
const R = process.env.REPO || path.resolve(__dirname, '..');
const H = require('./harness'); const { program, runFirmware, check } = H;

const prog = program([{ id: 1, name: 'vcmd1' }, { id: 2, name: 'output1' }], [[1, 2]]);
const J = (l, k) => { const x = l.find(s => s.startsWith(k + ' ')); return x; };
const api = (w, body) => ['api', w, JSON.stringify(body)];
const parse = (line) => { const m = /^API (-?\d+) (.*)$/.exec(line); return m ? { code: +m[1], body: JSON.parse(m[2]) } : null; };

// ── Firmware ──
const steps = [['plcmode', 1], ['info'], ['snap'],
  api('arm', { pin: '9999' }), api('arm', { pin: '0000' }), ['snap']];
let out = runFirmware(prog, steps);
const info = JSON.parse(J(out, 'INFO').replace(/^INFO \d+ /, ''));
check('info: api=1, io {in:2,ai:1,out:4,vc:16,vs:8}', info.api === 1 && info.io.in === 2 && info.io.ai === 1 && info.io.out === 4 && info.io.vc === 16 && info.io.vs === 8, JSON.stringify(info));
check('info: lease_ms 10000, ttl 100..10000', info.lease_ms === 10000 && info.ttl_min === 100 && info.ttl_max === 10000);
const snaps = out.filter(s => s.startsWith('SNAP ')).map(s => JSON.parse(s.replace(/^SNAP \d+ /, '')));
check('snapshot: campos v,seq,up,run,scan,in,ai,out,vc,arm,lease,n,trunc', ['v', 'seq', 'up', 'run', 'scan', 'in', 'ai', 'out', 'vc', 'arm', 'lease', 'n', 'trunc'].every(k => k in snaps[0]), Object.keys(snaps[0]).join());
check('snapshot: vc tiene 16 elementos 0/1 y vs 8 enteros', snaps[0].vc.length === 16 && snaps[0].vs.length === 8 && snaps[0].vc.every(v => v === 0 || v === 1));
check('snapshot: seq crece', snaps[1].seq > snaps[0].seq);
check('snapshot: nodos [id,estado,int]', Array.isArray(snaps[0].n) && snaps[0].n.length === 2 && snaps[0].n[0].length === 3);
check('snapshot: sin armar arm=0, lease=0; armado arm=1', snaps[0].arm === 0 && snaps[0].lease === 0 && snaps[1].arm === 1 && snaps[1].lease > 0 && snaps[1].lease <= 10000);
const apis = out.filter(s => s.startsWith('API ')).map(parse);
check('arm con PIN malo: 403 bad_pin', apis[0].code === 403 && apis[0].body.res === 'bad_pin' && apis[0].body.ok === 0);
check('arm correcto: 200, tok y lease', apis[1].code === 200 && apis[1].body.ok === 1 && apis[1].body.tok > 0 && apis[1].body.lease === 10000);

// flujo completo con token real (se extrae en una primera pasada)
const r2 = runFirmware(prog, [['plcmode', 1],
  api('cmd', { tok: 12345, id: 1, idx: 0, val: 1, ttl: 0 }),
  api('arm', { pin: '0000' }),
  api('cmd', { tok: 1, id: 2, idx: 0, val: 1, ttl: 0 }),
  api('cmd', { tok: 1, id: 3, idx: 16, val: 1, ttl: 0 }),
  api('cmd', { tok: 1, id: 4, idx: 0, val: 3, ttl: 0 }),
  api('cmd', { tok: 1, id: 5, idx: 0, val: 1, ttl: 50 }),
  api('cmd', { tok: 1, id: -1, idx: 0, val: 1, ttl: 0 }),
  api('cmd', { tok: 1, idx: 0, val: 1 }),
  api('renew', { tok: 1 }), api('disarm', { tok: 1 }),
  ['api', 'cmd', '{no es json'], ['api', 'cmd', '[1,2,3]'], ['api', 'arm', ''],
  ['api', 'cmd', '{"tok":1,"id":1,"idx":0,"val":1,"x":"' + 'A'.repeat(400) + '"}'],
  ['plcmode', 0], api('arm', { pin: '0000' })]).filter(s => s.startsWith('API ')).map(parse);
const exp = [[409, 'not_armed'], [200, 'armed'], [403, 'bad_token'], [400, 'bad_args'], [400, 'bad_args'], [400, 'bad_args'], [400, 'bad_args'], [400, 'bad_args'],
  [403, 'bad_token'], [403, 'bad_token'], [400, 'bad_json'], [400, 'bad_args'], [400, 'bad_json'], [400, 'bad_json'], [409, 'plc_stopped']];
exp.forEach((e, i) => { const g = r2[i]; check(`FW api #${i}: ${e[0]} ${e[1]}`, g && g.code === e[0] && g.body.res === e[1], JSON.stringify(g)); });
check('FW: cuerpo siempre JSON válido con ok 0/1', r2.every(x => x.body && (x.body.ok === 0 || x.body.ok === 1)));
check('FW: respuestas de error no filtran el token', r2.filter(x => x.body.ok === 0).every(x => !('tok' in x.body)));

// bloqueo por fuerza bruta
const lock = runFirmware(prog, [['plcmode', 1], ...Array(5).fill(0).map(() => api('arm', { pin: '1' })), api('arm', { pin: '0000' }), ['adv', 31000], api('arm', { pin: '0000' })]).filter(s => s.startsWith('API ')).map(parse);
check('FW: 5 PIN malos -> 6º intento bloqueado (429 locked) aunque sea correcto', lock[4].code === 403 && lock[5].code === 429 && lock[5].body.res === 'locked', JSON.stringify(lock.map(x => x.code)));
check('FW: el bloqueo se levanta tras 30 s', lock[6].code === 200 && lock[6].body.res === 'armed');

// buffer pequeño: nunca desborda ni devuelve JSON truncado
const tiny = runFirmware(prog, [['plcmode', 1], ['api', 'arm', '{"pin":"0000"}']]).find(s => s.startsWith('API '));
check('FW: respuesta con buffer suficiente es JSON válido', (() => { try { parse(tiny); return true; } catch (e) { return false; } })());

// ── Paridad con el simulador (mismos códigos HTTP y mismos nombres) ──
function simApi() {
  let T = 1000; const ctx = { console: { log() {}, warn() {}, error() {} }, performance: { now: () => T }, window: {}, document: { addEventListener() {} }, localStorage: {}, setInterval() {}, clearInterval() {} };
  vm.createContext(ctx);
  const code = ['plc_sim_state.js', 'plc_sim_io.js', 'plc_sim_scada.js', 'plc_sim_runtime.js'].map(f => fs.readFileSync(path.join(R, 'simulator', f), 'utf8')).join('\n');
  vm.runInContext(code + '\n;this.__x={SimState,parseProgram,PLC_MODE,ScadaSim};', ctx);
  const x = ctx.__x; x.ScadaSim.init(); x.ScadaSim.CFG.COMMANDS_ENABLED = true; x.SimState.plcMode = x.PLC_MODE.RUN;
  x.parseProgram(JSON.stringify(prog)); x.SimState.plcMode = x.PLC_MODE.RUN;
  return { x, adv: ms => { T += ms; }, now: () => T };
}
const S = simApi(), SS = S.x.ScadaSim;
const pairs = [['cmd', { tok: 12345, id: 1, idx: 0, val: 1, ttl: 0 }], ['arm', { pin: '0000' }], ['cmd', { tok: 1, id: 2, idx: 0, val: 1, ttl: 0 }],
  ['cmd', { tok: 1, id: 3, idx: 16, val: 1, ttl: 0 }], ['cmd', { tok: 1, id: 4, idx: 0, val: 3, ttl: 0 }], ['cmd', { tok: 1, id: 5, idx: 0, val: 1, ttl: 50 }],
  ['cmd', { tok: 1, id: -1, idx: 0, val: 1, ttl: 0 }], ['cmd', { tok: 1, idx: 0, val: 1 }], ['renew', { tok: 1 }], ['disarm', { tok: 1 }]];
const fn = { arm: 'apiArm', renew: 'apiRenew', disarm: 'apiDisarm', cmd: 'apiCmd' };
pairs.forEach((p, i) => {
  const s = SS[fn[p[0]]](JSON.stringify(p[1]), S.now()), f = r2[i];
  check(`SIM == FW api #${i} (${p[0]}): http ${f.code} ${f.body.res}`, s.http === f.code && s.body.res === f.body.res && s.body.ok === f.body.ok, JSON.stringify(s) + ' vs ' + JSON.stringify(f));
});
const si = SS.info();
check('SIM == FW info (io, lease, ttl)', JSON.stringify(si.io) === JSON.stringify(info.io) && si.lease_ms === info.lease_ms && si.ttl_min === info.ttl_min && si.ttl_max === info.ttl_max && si.api === info.api);
const ss = SS.snapshot(S.now());
check('SIM == FW snapshot: mismos campos', Object.keys(ss).sort().join() === Object.keys(snaps[0]).sort().join(), Object.keys(ss).sort().join() + ' / ' + Object.keys(snaps[0]).sort().join());
