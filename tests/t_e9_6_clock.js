'use strict';
// E9.6-B — Reloj virtual único: tiempo virtual / real / civil, pausa integral, paso a paso determinista PLC→proceso→sensores,
// equivalencia de trayectorias, temporizadores, alarmas y diagnóstico a distintas velocidades, y CPU limitada.
// Incluye la REPRODUCCIÓN del hallazgo de la auditoría E9.5 (modo anterior: velocidad del modelo desacoplada del scan del PLC).
const fs = require('fs'), vm = require('vm'), path = require('path');
const SP = require('../simulator/sim_process.js'), CLK = require('../simulator/sim_clock.js'), I = require('../js/project/plc_integral.js'),
  CORE = require('../js/scada/scada_core.js'), AL = require('../js/scada/scada_alarm.js'), D = require('../js/scada/scada_diag.js'), K = require('../js/scada/scada_diag_kb.js');
let pass = 0, fail = 0; const check = (n, ok, d) => { if (ok) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d !== undefined ? ' -> ' + (typeof d === 'string' ? d : JSON.stringify(d)) : '')); } };
I.registerValidator('sim', SP.integralValidator);
const REPO = path.resolve(__dirname, '..');
const ex = n => I.parse(fs.readFileSync(path.join(REPO, 'examples/integrales/' + n + '.mdeproj.json'), 'utf8'));

/* Planta: runtime REAL del simulador en vm, con reloj REAL simulado (T) y reloj virtual real (sim_clock.js). */
function plant(doc, o) {
  o = o || {}; let T = 5000; const ctx = { console: { log() {}, warn() {}, error() {} }, performance: { now: () => T }, document: { addEventListener() {} }, localStorage: {}, setInterval() {}, clearInterval() {} };
  ctx.window = ctx; vm.createContext(ctx);
  vm.runInContext(['plc_sim_state.js', 'plc_sim_io.js', 'plc_sim_scada.js', 'plc_sim_runtime.js'].map(f => fs.readFileSync(path.join(REPO, 'simulator', f), 'utf8')).join('\n') + '\n;this.__x={SimState,parseProgram,plcScan,PLC_MODE,ScadaSim};', ctx);
  const x = ctx.__x; x.ScadaSim.init();
  x.parseProgram(JSON.stringify(doc.sections.plc.diagram.fbd)); x.SimState.plcMode = x.PLC_MODE.RUN;
  const eng = SP.create({ state: x.SimState }); eng.load(doc.sections.sim);
  const clock = CLK.create({ realNow: () => T + (o.cost ? o.costState.t : 0), civilBase: 1.7e12 }); ctx.SimVClock = clock;
  const P = { x, eng, clock, S: x.SimState, SS: x.ScadaSim, rec: [], T: () => T, ctx, tickReal: ms => { T += ms; return clock.tick(); } };
  P.scans = 0;
  clock.setCycle(() => { x.plcScan(); eng.afterScan(); P.scans++; if (P.onCycle) P.onCycle(clock.virtualMs()); });
  return P;
}
const attach = P => { P.eng.attachClock(true); P.eng.start(); P.clock.start(); };

// ── K1: tres tiempos, ciclos fijos, pausa y paso ─────────────────────────────
{
  const P = plant(ex('tanque')); attach(P);
  check('K1 tiempo virtual inicial 0; el civil es origen + virtual; el real es el monotónico del navegador', P.clock.virtualMs() === 0 && P.clock.civilMs() === 1.7e12 && P.clock.realMs() === P.T());
  P.tickReal(10); check('K1a un tick real de 10 ms a 1× ejecuta exactamente 1 ciclo (10 ms virtuales, 1 scan, 1 paso del modelo)', P.clock.virtualMs() === 10 && P.scans === 1 && P.eng.status().steps === 1, [P.clock.virtualMs(), P.scans, P.eng.status().steps]);
  P.clock.pause(); const v0 = P.clock.virtualMs(), s0 = P.scans, m0 = P.eng.status().steps, sc0 = P.S.scanCount;
  for (let i = 0; i < 100; i++) P.tickReal(10);
  check('K2 pausa INTEGRAL: no avanzan tiempo virtual, scans, pasos del modelo ni el contador de scan del PLC', P.clock.virtualMs() === v0 && P.scans === s0 && P.eng.status().steps === m0 && P.S.scanCount === sc0, [P.clock.virtualMs(), P.scans, P.eng.status().steps]);
  check('K2a en pausa el tiempo real SÍ avanza (son relojes distintos) y el civil simulado queda quieto', P.clock.realMs() > 5000 + 900 && P.clock.civilMs() === 1.7e12 + v0);
  const ok = P.clock.step(1);
  check('K3 paso a paso: UN ciclo completo PLC→proceso→sensores (10 ms virtuales, 1 scan, 1 paso)', ok && P.clock.virtualMs() === v0 + 10 && P.scans === s0 + 1 && P.eng.status().steps === m0 + 1 && P.S.scanCount === sc0 + 1, [P.clock.virtualMs(), P.scans]);
  P.clock.step(5); check('K3a step(5) = 5 ciclos y sigue pausado', P.clock.virtualMs() === v0 + 60 && P.clock.state() === 'paused');
  P.clock.resume(); P.tickReal(10); check('K4 al reanudar continúa desde el mismo tiempo virtual (sin saltos por el tiempo real transcurrido)', P.clock.virtualMs() === v0 + 70, P.clock.virtualMs());
  check('K4a no se permite el paso a paso mientras corre', P.clock.step(1) === false);
  check('K5 velocidades fuera de rango o no numéricas se rechazan', !P.clock.setSpeed(0) && !P.clock.setSpeed(101) && !P.clock.setSpeed('5') && !P.clock.setSpeed(NaN) && P.clock.setSpeed(5) && P.clock.speed() === 5);
  P.clock.stop(); check('K6 detener libera el control del tiempo del runtime (vuelve al reloj real)', !P.clock.isDriven() && P.clock.base() === P.T());
}

// ── K7: hallazgo E9.5 reproducido — modo anterior (sin reloj) ───────────────
{
  // E9.5: el modelo avanzaba N pasos por scan, pero los temporizadores del PLC seguían el reloj real: la relación PLC↔proceso cambiaba con la velocidad.
  const run = speed => { const P = plant(ex('semaforo')); P.eng.start(); P.eng.setSpeed(speed); for (let i = 0; i < 300; i++) { P.x.plcScan(); P.eng.afterScan(); P.ctx.performance.now = () => 0; } return P.eng.status().steps; };
  const a = run(1), b = run(10);
  check('K7 (hallazgo E9.5, modo sin reloj) a 10× el modelo da 10× más pasos por el MISMO número de scans: el desacople existe', b === a * 10, [a, b]);
}

// ── K8: equivalencia de trayectorias a distintas velocidades ─────────────────
function trace(name, speed, seconds, setup) {
  const P = plant(ex(name)); attach(P); P.clock.setSpeed(speed); if (setup) setup(P); const rec = [];
  P.onCycle = v => { if (v % 500 === 0) { const t = P.eng.truth(); rec.push([v, JSON.stringify(t), P.S.outputs.map(o => o ? 1 : 0).join('')]); } };
  const lim = seconds * 1000; let guard = 0; while (P.clock.virtualMs() < lim && guard++ < 1e6) P.tickReal(10);
  return { rec: rec.filter(r => r[0] <= lim), P };
}
const SPD = [0.5, 1, 2, 10, 50, 100];
['tanque', 'semaforo', 'cinta'].forEach(n => {
  const base = trace(n, 1, 90);
  SPD.forEach(s => { const t = trace(n, s, 90); check('K8 «' + n + '»: la trayectoria a ' + s + '× es IDÉNTICA a la de 1× (estado del modelo y salidas cada 500 ms virtuales)', t.rec.length === base.rec.length && t.rec.every((r, i) => r[0] === base.rec[i][0] && r[1] === base.rec[i][1] && r[2] === base.rec[i][2]), [t.rec.length, base.rec.length]); });
});
{ // temporizadores del PLC (semáforo: blink 3000/6000 ms) — instantes de conmutación de las salidas
  const sw = s => { const P = plant(ex('semaforo')); attach(P); P.clock.setSpeed(s); const ev = []; let last = ''; P.onCycle = v => { const o = P.S.outputs.map(q => q ? 1 : 0).join(''); if (o !== last) { ev.push(v + ':' + o); last = o; } };
    let g = 0; while (P.clock.virtualMs() < 40000 && g++ < 1e6) P.tickReal(10); return ev.filter(e => +e.split(':')[0] <= 40000); };
  const b = sw(1); check('K9 los temporizadores del PLC conmutan en los mismos instantes VIRTUALES a todas las velocidades (semáforo)', b.length >= 6 && SPD.every(s => JSON.stringify(sw(s)) === JSON.stringify(b)), b.slice(0, 8));
}

// ── K10: alarmas con retardo y diagnóstico: mismos instantes a todas las velocidades ───────────────────
function observed(speed, fault) {
  const d = ex('tanque'), P = plant(d); attach(P); P.clock.setSpeed(speed);
  const reg = CORE.createRegistry({ info: P.SS.info() }); (d.sections.hmi.tags || []).forEach(t => reg.add(t));
  const al = AL.createEngine({ hasTag: id => !!reg.get(id) }); const lvl = reg.byName('NIVEL').id;
  al.load({ version: 1, alarms: [{ id: 'A0001', name: 'Alto', tag: lvl, kind: 'H', limit: 60, deadband: 1, onDelayMs: 2000, offDelayMs: 1500, priority: 2, ackRequired: false, enabled: true, msg: 'x' }] });
  const dg = D.createDiag({ kb: K.get }); dg.importText(JSON.stringify(d.sections.diag)); if (fault) P.eng.setFault('fuga', true);
  const evs = [], inc = [];
  P.clock.onObserve((v, civil) => { const snap = P.SS.snapshot(v), ev = reg.evaluate(snap, { state: 'ok', ageMs: 10, scanFrozen: false });
    al.step(ev, civil, v); dg.step(ev, civil, v, { link: { state: 'ok', ageMs: 10, scanFrozen: false }, snap: { run: 1 }, hist: { errors: 0, clockJumps: 0 }, cfg: {} }); });
  let g = 0; while (P.clock.virtualMs() < 120000 && g++ < 1e6) P.tickReal(10);
  return { ev: al.events().filter(e => e.t <= 1.7e12 + 120000).map(e => [e.type, e.t - 1.7e12]), inc: dg.list().filter(x => x.source !== 'program').map(x => x.id).sort() };
}
{
  const b = observed(1, false), bf = observed(1, true);
  check('K10 con retardo de alarma de 2 s: la alarma se activa en el instante virtual correcto a todas las velocidades', b.ev.length > 0 && SPD.every(s => JSON.stringify(observed(s, false).ev) === JSON.stringify(b.ev)), b.ev.slice(0, 4));
  check('K10a el diagnóstico (falla simulada «fuga») levanta los mismos incidentes a todas las velocidades', bf.inc.length > 0 && SPD.every(s => JSON.stringify(observed(s, true).inc) === JSON.stringify(bf.inc)), bf.inc);
}

// ── K11: CPU limitada — nunca se promete una velocidad que el equipo no sostiene ─────────────────────────
{
  const cs = { t: 0 }, P = plant(ex('tanque'), { cost: true, costState: cs }); attach(P); P.clock.setSpeed(100);
  P.clock.setCycle(() => { P.x.plcScan(); P.eng.afterScan(); cs.t += 2; });          // cada ciclo «cuesta» 2 ms reales
  for (let i = 0; i < 200; i++) P.tickReal(10);
  const st = P.clock.stats();
  check('K11 con ciclos costosos la velocidad EFECTIVA queda muy por debajo de 100× y se informa', st.effectiveSpeed < 50 && st.dropped > 0, st);
  check('K11a el tiempo virtual avanza SOLO en múltiplos exactos de 10 ms (no se saltan ciclos dentro de uno ejecutado)', P.clock.virtualMs() % 10 === 0 && P.clock.virtualMs() === P.clock.stats().cycles * 10, [P.clock.virtualMs(), st.cycles]);
  check('K11b la velocidad máxima sostenible estimada es menor que 100× y mayor que 0', P.clock.maxSustainable() > 0 && P.clock.maxSustainable() < 100, P.clock.maxSustainable());
  const Q = plant(ex('tanque')); attach(Q); Q.clock.setSpeed(1); Q.tickReal(10); Q.T = Q.T; Q.tickReal(60000);
  check('K12 una pestaña dormida (60 s reales sin ticks) no obliga a «recuperar» 60 s de golpe: el atraso se descarta y se cuenta', Q.clock.virtualMs() <= 10 + 250 && Q.clock.stats().dropped > 0, Q.clock.stats());
}

// ── K13: el firmware físico no cambia ────────────────────────────────────────
{
  const fw = ['firmware/PLC_CORE_MDE/plc_runtime.cpp', 'firmware/PLC_CORE_MDE/PLC_CORE_MDE.ino'].map(f => path.join(REPO, f)).filter(fs.existsSync);
  const data = fs.readdirSync(path.join(REPO, 'firmware/data'));
  check('K13 el reloj virtual NO está en firmware/data (solo simulador)', !data.some(f => /sim_clock|sim_process|plc_sim_/.test(f)));
  check('K13a ningún archivo del firmware C++ referencia el reloj virtual', fw.every(f => !/SimClock|SimVClock|sim_clock/.test(fs.readFileSync(f, 'utf8'))), fw);
}
console.log('\nt_e9_6_clock: PASS ' + pass + ' FAIL ' + fail); process.exit(fail ? 1 : 0);
