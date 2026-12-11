'use strict';
// E10 · Sesión 1 · Contrato PWM (pwm[4], pm, PW:n) — FIRMWARE real (host) == SIMULADOR real, canal por canal, mínimo/intermedio/máximo, STOP.
const H = require('./harness'); const { program, runFirmware, runSim, check } = H;
const path = require('path');
const core = require(path.join(H.REPO, 'js/scada/scada_core.js'));
const snapOf = (lines) => lines.filter(l => l.startsWith('SNAP ')).map(l => JSON.parse(l.slice(l.indexOf('{'))));
const infoOf = (lines) => lines.filter(l => l.startsWith('INFO ')).map(l => JSON.parse(l.slice(l.indexOf('{'))));
const strip = (s) => { const c = Object.assign({}, s); delete c.seq; delete c.up; return c; };
const LEVELS = [0, 2048, 4095];   // mínimo, intermedio, máximo (cuentas)
let compared = 0;
// ── info: io.pw = 4 en ambos ──
{ const p = program([{ id: 1, name: 'input1' }, { id: 2, name: 'output1' }], [[1, 2]]);
  const f = infoOf(runFirmware(p, [['info']]))[0], s = infoOf(runSim(p, [['info']]))[0];
  check('info.io.pw = 4 en firmware', f && f.io.pw === 4, JSON.stringify(f && f.io));
  check('info.io.pw = 4 en simulador', s && s.io.pw === 4, JSON.stringify(s && s.io));
  check('info conserva io.in/ai/out/vc/vs (compatibilidad API v1)', ['in', 'ai', 'out', 'vc', 'vs'].every(k => f.io[k] === s.io[k]) && f.api === 1 && s.api === 1, JSON.stringify(f.io) + ' / ' + JSON.stringify(s.io)); }
// ── cada canal como PWM, con los otros como digital ──
for (let c = 0; c < 4; c++) {
  const dig = c === 0 ? 2 : 1;                                   // un canal digital distinto del PWM (output1..4 ↔ canal 0..3)
  const p = program([{ id: 1, name: 'analog1' }, { id: 2, name: 'pwm', data: { out: String(c) } }, { id: 3, name: 'input1' }, { id: 4, name: 'output' + dig }], [[1, 2], [3, 4]]);
  for (const lv of LEVELS) {
    const steps = [['plcmode', 1], ['ai', 0, lv], ['in', 0, 0], ['scan', 3], ['snap'], ['in', 0, 1], ['scan', 3], ['snap']];
    const f = snapOf(runFirmware(p, steps)), s = snapOf(runSim(p, steps));
    check(`canal Y${c + 1} PWM ${lv}: pwm[${c}] efectivo = ${lv} (FW y SIM)`, f[0].pwm[c] === lv && s[0].pwm[c] === lv, `fw=${f[0].pwm} sim=${s[0].pwm}`);
    check(`canal Y${c + 1} PWM ${lv}: pm = máscara del canal (FW y SIM)`, f[0].pm === (1 << c) && s[0].pm === (1 << c), `fw=${f[0].pm} sim=${s[0].pm}`);
    check(`canal Y${c + 1} PWM ${lv}: porcentaje = ${(lv * 100 / 4095).toFixed(1)} %`, Math.abs(f[0].pwm[c] * 100 / 4095 - lv * 100 / 4095) < 1e-9);
    check(`canal Y${c + 1} PWM ${lv}: el canal digital Y${dig + 1} OFF→0 y ON→4095 (efectivo)`, f[0].pwm[dig - 1 + 0] === 0 && f[1].pwm[dig - 1] === 4095 && s[0].pwm[dig - 1] === 0 && s[1].pwm[dig - 1] === 4095, `fw=${f.map(x => x.pwm)} sim=${s.map(x => x.pwm)}`);
    check(`canal Y${c + 1} PWM ${lv}: out[] conserva su significado (salida digital calculada, el canal PWM no aparece)`, f[1].out[dig - 1] === 1 && f[1].out[c] === 0 && s[1].out[dig - 1] === 1 && s[1].out[c] === 0, `fw=${f[1].out} sim=${s[1].out}`);
    check(`canal Y${c + 1} PWM ${lv}: snapshot FW == SIM completo (salvo seq/up)`, JSON.stringify(strip(f[1])) === JSON.stringify(strip(s[1])), JSON.stringify(strip(f[1])) + '\n  ' + JSON.stringify(strip(s[1])));
    compared += 2;
  }
}
// ── cuatro canales PWM a la vez con valores distintos (constantes del nodo) ──
{ const p = program([{ id: 1, name: 'pwm', data: { out: '0', value: '0' } }, { id: 2, name: 'pwm', data: { out: '1', value: '1024' } },
                     { id: 3, name: 'pwm', data: { out: '2', value: '2048' } }, { id: 4, name: 'pwm', data: { out: '3', value: '4095' } }], []);
  const steps = [['plcmode', 1], ['scan', 3], ['snap']];
  const f = snapOf(runFirmware(p, steps))[0], s = snapOf(runSim(p, steps))[0];
  check('4 canales PWM simultáneos: 0 / 1024 / 2048 / 4095 (FW)', f.pwm.join() === '0,1024,2048,4095' && f.pm === 15, JSON.stringify(f.pwm) + ' pm=' + f.pm);
  check('4 canales PWM simultáneos: simulador idéntico', s.pwm.join() === f.pwm.join() && s.pm === 15 && JSON.stringify(strip(f)) === JSON.stringify(strip(s))); }
// ── STOP: lo efectivo difiere de lo calculado ──
{ const p = program([{ id: 1, name: 'analog1' }, { id: 2, name: 'pwm', data: { out: '0' } }, { id: 3, name: 'input1' }, { id: 4, name: 'output2' }], [[1, 2], [3, 4]]);
  const steps = [['plcmode', 1], ['ai', 0, 3000], ['in', 0, 1], ['scan', 3], ['snap'], ['plcmode', 0], ['scan', 3], ['snap']];
  const f = snapOf(runFirmware(p, steps)), s = snapOf(runSim(p, steps));
  check('STOP: el canal digital efectivo pasa a 0 aunque out[] conserve el valor calculado (FW)', f[0].pwm[1] === 4095 && f[1].pwm[1] === 0 && f[1].out[1] === 1 && f[1].run === 0, JSON.stringify(f[1]));
  check('STOP: ídem en el simulador', s[0].pwm[1] === 4095 && s[1].pwm[1] === 0 && s[1].out[1] === 1 && s[1].run === 0, JSON.stringify(s[1]));
  // E10-S2 (A.1, autorizado): STOP apaga también el PWM → duty 0 en FW y SIM; out[] conserva el estado lógico calculado; ef = 0
  check('STOP: el duty PWM pasa a 0 en FW y SIM (política E10-S2)', f[1].pwm[0] === 0 && s[1].pwm[0] === 0 && f[0].pwm[0] === 3000 && s[0].pwm[0] === 3000, `fw=${f[1].pwm} sim=${s[1].pwm}`);
  check('STOP: ef (salidas efectivas) = 0 y en RUN refleja los canales con duty>0 (FW y SIM)', f[1].ef === 0 && s[1].ef === 0 && f[0].ef === 3 && s[0].ef === 3, `fw=${f[0].ef}/${f[1].ef} sim=${s[0].ef}/${s[1].ef}`);
  check('STOP: snapshot FW == SIM', JSON.stringify(strip(f[1])) === JSON.stringify(strip(s[1])), JSON.stringify(strip(f[1])) + '\n  ' + JSON.stringify(strip(s[1]))); }
// ── PW:n en el núcleo SCADA ──
{ check('parseRef acepta PW:0..3', [0, 1, 2, 3].every(i => core.parseRef('PW:' + i) && core.parseRef('PW:' + i).kind === 'PW'));
  const snap = { pwm: [0, 1024, 2048, 4095] };
  check('readRef PW:2 = 2048 y PW:3 = 4095', core.readRef(snap, 'PW:2').v === 2048 && core.readRef(snap, 'PW:3').v === 4095);
  check('readRef PW sin campo pwm (PLC anterior a E10) → no disponible, NO cero silencioso', core.readRef({ out: [0, 0, 0, 0] }, 'PW:0').ok === false);
  const reg = core.createRegistry();
  const thr = (f) => { try { f(); return ''; } catch (e) { return String(e.message || e); } };
  { reg.setInfo({ io: { in: 2, ai: 1, out: 4, vc: 16, vs: 8, pw: 4 } });
    check('PW:4 no existe en este PLC', /no existe/.test(thr(() => reg.add({ name: 'PW4', ref: 'PW:4', type: 'REAL' }))));
    reg.add({ name: 'PW0', ref: 'PW:0', type: 'REAL', raw: { min: 0, max: 4095 }, eng: { min: 0, max: 100 }, unit: '%', dec: 1 });
    check('un TAG PW:n no admite permiso RW (la salida solo se escribe desde el programa)', /solo los bits de comando/.test((() => { try { reg.add({ name: 'PWX', ref: 'PW:1', type: 'REAL', perm: 'RW' }); } catch (e) { return String(e.message || e); } return ''; })()));
    const sc = core.scale ? core.scale(2048, reg.list()[0]) : null;
    check('PW0 a 2048 cuentas = 50,0 % (duty, no velocidad medida)', !sc || Math.abs(sc.value - 50.01221) < 0.01, sc && JSON.stringify(sc)); } }
console.log(`# comparaciones FW==SIM del contrato PWM: ${compared}`);
// ── E10-S2 (A.2): estado LÓGICO (DL, out[]) vs EFECTIVO (DO, ef) en el cliente SCADA ──
{ const snapRun = { run: 1, out: [1, 0, 1, 0], ef: 5, pwm: [4095, 0, 4095, 0], pm: 0 }, snapStop = { run: 0, out: [1, 0, 1, 0], ef: 0, pwm: [0, 0, 0, 0], pm: 0 };
  check('DO:0 en RUN = efectiva 1 y DL:0 lógica 1', core.readRef(snapRun, 'DO:0').v === 1 && core.readRef(snapRun, 'DL:0').v === 1);
  check('DO:0 en STOP = 0 (pin apagado) aunque DL:0 conserva 1 (estado lógico)', core.readRef(snapStop, 'DO:0').v === 0 && core.readRef(snapStop, 'DL:0').v === 1);
  check('PLC anterior sin ef: DO = lógica Y en RUN (compatible)', core.readRef({ run: 1, out: [1, 0] }, 'DO:0').v === 1 && core.readRef({ run: 0, out: [1, 0] }, 'DO:0').v === 0);
  check('DL es una referencia válida y de solo lectura (no existe escritura)', !!core.parseRef('DL:3') && core.parseRef('DL:3').kind === 'DL'); }
const S = H.summary(); console.log(`
RESULTADO t_e10_pwm: ${S.pass} PASS, ${S.fail} FAIL`); process.exit(S.fail ? 1 : 0);
