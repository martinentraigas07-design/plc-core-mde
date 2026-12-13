'use strict';
// E9.5-C — Motor de simulación de procesos: validación, primitivas, lazo cerrado con el runtime REAL del simulador (vm + reloj virtual), determinismo, propiedad de entradas,
// fallas simuladas, errores numéricos, y que NUNCA escribe salidas del PLC.
const fs = require('fs'), vm = require('vm'), path = require('path');
const { program } = require('./harness.js'); const SP = require('../simulator/sim_process.js');
let pass = 0, fail = 0; const check = (n, ok, d) => { if (ok) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d !== undefined ? ' -> ' + (typeof d === 'string' ? d : JSON.stringify(d)).slice(0, 300) : '')); } };
const REPO = path.resolve(__dirname, '..');
function plant(prog) {
  let T = 1000; const ctx = { console: { log() {}, warn() {}, error() {} }, performance: { now: () => T }, window: {}, document: { addEventListener() {} }, localStorage: {}, setInterval() {}, clearInterval() {} };
  vm.createContext(ctx);
  const code = ['plc_sim_state.js', 'plc_sim_io.js', 'plc_sim_scada.js', 'plc_sim_runtime.js'].map(f => fs.readFileSync(path.join(REPO, 'simulator', f), 'utf8')).join('\n');
  vm.runInContext(code + '\n;this.__x={SimState,parseProgram,plcScan,PLC_MODE,ScadaSim};', ctx);
  const x = ctx.__x; x.ScadaSim.init(); if (prog) x.parseProgram(JSON.stringify(prog)); x.SimState.plcMode = x.PLC_MODE.RUN;
  const eng = SP.create({ state: x.SimState }); ctx.window.__simProcessEngine = eng;
  return { S: x.SimState, eng, scan(n, render) { for (let i = 0; i < n; i++) { x.plcScan(); eng.afterScan(); T += 10; if (render && i % render === 0) { eng.status(); eng.truth(); } } }, T: () => T };
}
const tank = (extra) => Object.assign({ kind: SP.KIND, version: 1, name: 'Tanque', params: { qin: 8, qout: 3, leak: 0 }, inputs: { bomba: 'Y1' },
  states: [{ id: 'nivel', init: 50, min: 0, max: 100, unit: '%' }],
  elements: [{ type: 'integrator', state: 'nivel', rate: 'qin*bomba - qout - leak' }],
  sensors: [{ id: 'alto', to: 'X1', expr: 'nivel >= 90' }, { id: 'bajo', to: 'X2', expr: 'nivel <= 10' }, { id: 'nivel', to: 'AI0', expr: 'nivel*40.95' }],
  faults: [{ id: 'f_alto', label: 'Sensor de nivel alto pegado en 0', kind: 'stuck', target: 'alto', value: 0 }, { id: 'f_fuga', label: 'Fuga', kind: 'param', param: 'leak', value: 4 }, { id: 'f_bomba', label: 'Bomba no arranca', kind: 'inputForce', input: 'bomba', value: 0 }] }, extra || {});
// PLC: bomba (Y1) = NOT alto (X1)
const progTank = program([{ id: 1, name: 'input1' }, { id: 2, name: 'not' }, { id: 3, name: 'output1' }], [[1, 2], [2, 3]]);

// ── V: validación ──
const ok = SP.validate(tank()); check('V1 modelo de tanque válido', ok.ok, ok.errors);
const bad = (n, mut, rx) => { const m = JSON.parse(JSON.stringify(tank())); mut(m); const r = SP.validate(m); check('V ' + n, !r.ok && (!rx || rx.test(r.errors.join(' | '))), r.errors); };
bad('formato desconocido', m => { m.kind = 'x'; }, /formato/); bad('versión futura', m => { m.version = 2; }, /formato/);
bad('entrada que lee una salida inexistente (Y9)', m => { m.inputs.bomba = 'Y9'; }, /entrada/);
bad('entrada que intenta leer una ENTRADA del PLC (X1)', m => { m.inputs.bomba = 'X1'; }, /entrada/);
bad('sensor que intenta ESCRIBIR una salida del PLC (Y1)', m => { m.sensors[0].to = 'Y1'; }, /X1, X2 o AI0/);
bad('sensor sobre PWM1', m => { m.sensors[0].to = 'PWM1'; }, /X1, X2 o AI0/);
bad('dos sensores en la misma entrada', m => { m.sensors[1].to = 'X1'; }, /ya tiene otro sensor/);
bad('fórmula con variable no declarada', m => { m.elements[0].rate = 'qin*zzz'; }, /no está declarado/);
bad('fórmula con función no permitida (process.exit)', m => { m.elements[0].rate = 'process.exit(1)'; });
bad('fórmula con constructor', m => { m.elements[0].rate = 'constructor.constructor("x")()'; });
bad('fórmula con asignación/bucle', m => { m.elements[0].rate = 'while(1){}'; });
bad('fórmula demasiado larga', m => { m.elements[0].rate = '1+'.repeat(200) + '1'; }, /larga/);
bad('tipo de elemento desconocido', m => { m.elements[0].type = 'js'; }, /tipo desconocido/);
bad('elemento que calcula un estado no declarado', m => { m.elements[0].state = 'nada'; }, /declarado/);
bad('dos elementos para el mismo estado', m => { m.elements.push(Object.assign({}, m.elements[0])); }, /ya lo calcula/);
bad('parámetro no numérico', m => { m.params.qin = 'x'; }, /número/); bad('parámetro NaN/Infinity', m => { m.params.qin = 1e999; }, /finito/);
bad('nombre reservado (SYS_X)', m => { m.params.SYS_X = 1; }, /reservado/); bad('nombre repetido', m => { m.states[0].id = 'qin'; m.elements[0].state = 'qin'; }, /repetido/);
check('V clave __proto__ en el JSON (texto)', !SP.validate('{"kind":"plc-core-mde.sim.model","version":1,"params":{"__proto__":{"a":1}},"states":[]}').ok && /no permitida/.test(SP.validate('{"kind":"plc-core-mde.sim.model","version":1,"params":{"__proto__":{"a":1}},"states":[]}').errors.join()));
bad('falla sobre sensor inexistente', m => { m.faults[0].target = 'zz'; }, /sensor/); bad('falla de tipo desconocido', m => { m.faults[0].kind = 'rm'; }, /desconocido/);
bad('sin estados', m => { m.states = []; m.elements = []; m.sensors = []; m.faults = []; }, /estados/);
bad('demasiados elementos', m => { m.elements = Array.from({ length: 60 }, () => m.elements[0]); }, /demasiados/);
check('V2 JSON inválido/ no objeto', !SP.validate('{x').ok && !SP.validate('[1]').ok && !SP.validate(null).ok);
check('V3 modelo gigante rechazado', !SP.validate('{"a":"' + 'x'.repeat(70000) + '"}').ok);

// ── C: lazo cerrado con el runtime real ──
{ const P = plant(progTank); check('C0 (RC3) cargar el modelo NO toma posesión de las entradas; al INICIARLO toma X1, X2 y AI0', P.eng.load(tank()).ok && !(P.S.inputOwner||{}).X1 && !(P.S.inputOwner||{}).AI0 && (P.eng.start(), P.S.inputOwner.X1 === 'model' && P.S.inputOwner.X2 === 'model' && P.S.inputOwner.AI0 === 'model'));
   P.scan(10);
  check('C1 con nivel 50% (<90): sensor alto=0, bomba (Y1) encendida por el PLC y el nivel SUBE', P.S.inputs[0] === false && P.S.outputs[0] === true && P.eng.truth().nivel > 50, [P.S.inputs[0], P.S.outputs[0], P.eng.truth().nivel]);
  P.scan(900);
  const lv = P.eng.truth().nivel; check('C2 tras 9 s el nivel llega a ~90% y se MANTIENE oscilando (bomba apaga/enciende por el sensor)', lv > 85 && lv < 91, lv);
  const adc = P.S.analog[0]; check('C3 AI0 refleja el nivel (ADC 0–4095, entero)', Number.isInteger(adc) && Math.abs(adc - Math.round(lv * 40.95)) <= 1, [adc, lv]);
  // orden exacto del lazo: el sensor se escribe tras el paso y el PLC lo ve en el scan SIGUIENTE
  const P2 = plant(progTank); P2.eng.load(tank({ states: [{ id: 'nivel', init: 89.95, min: 0, max: 100 }] })); P2.eng.start();
  const seq = []; for (let i = 0; i < 4; i++) { P2.S.plcMode = 'RUN'; P2.scan(1); seq.push([P2.S.outputs[0] ? 1 : 0, P2.S.inputs[0] ? 1 : 0, +P2.eng.truth().nivel.toFixed(3)]); }
  check('C4 orden del lazo: scan → salida → modelo → sensor → siguiente scan (latencia de 1 scan documentada)', seq[0][0] === 1 && seq[0][1] === 1 && seq[1][0] === 0, seq);
}
// ── D: determinismo e independencia de la frecuencia de refresco ──
{ const run = (render) => { const P = plant(progTank); P.eng.load(tank()); P.eng.start(); P.scan(2000, render); return JSON.stringify([P.eng.truth(), P.S.analog[0], P.S.inputs.slice(), P.S.outputs.slice(), P.eng.status().steps]); };
  const a = run(0), b = run(1), c = run(7);
  check('D1 mismo resultado sin refrescar, refrescando cada scan y cada 7 scans (independiente del render)', a === b && b === c, [a, b]);
  check('D2 repetir la simulación da exactamente lo mismo', run(0) === a);
  const fixed = sp => { const P = plant(null); P.eng.load(tank()); P.S.outputs[0] = true; P.eng.setSpeed(sp); P.eng.start(); P.scan(sp === 1 ? 1000 : sp === 10 ? 100 : 5000); return P.eng.truth().nivel; };
  check('D3 velocidad 10× en 100 scans == velocidad 1× en 1000 scans (mismos 1000 pasos)', fixed(10) === fixed(1), [fixed(10), fixed(1)]);
  const slow = (() => { const P = plant(null); P.eng.load(tank()); P.S.outputs[0] = true; P.eng.setSpeed(0.5); P.eng.start(); P.scan(2000); return P.eng.status().steps; })();
  check('D4 velocidad 0,5×: 2000 scans = 1000 pasos', slow === 1000, slow);
  check('D5 velocidad fuera de rango rechazada', !plant(null).eng.setSpeed(0) && !plant(null).eng.setSpeed(1000));
}
// ── S: seguridad: nunca escribe salidas ──
{ const P = plant(progTank); P.eng.load(tank()); P.eng.start(); let diff = 0;
  for (let i = 0; i < 300; i++) { P.S.plcMode = 'RUN'; require('vm'); const before = JSON.stringify([P.S.outputs, P.S.pwmValues]); P.eng.afterScan(); if (JSON.stringify([P.S.outputs, P.S.pwmValues]) !== before) diff++; }
  check('S1 afterScan() jamás modifica salidas ni PWM del PLC', diff === 0, diff);
  const src = fs.readFileSync(path.join(REPO, 'simulator/sim_process.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  check('S2 el código del motor no asigna SS.outputs/pwmValues ni llama a plcWrite*', !/outputs\s*\[[^\]]*\]\s*=[^=]|pwmValues\s*\[[^\]]*\]\s*=[^=]|plcWrite|\.mem\b|nodes\[/.test(src));
  check('S3 sin eval/new Function/fetch/DOM/almacenamiento en el motor', !/\beval\(|new Function|\bfetch\b|XMLHttpRequest|document\.|localStorage|innerHTML|setTimeout|setInterval|Date\.now|Math\.random|performance\.now/.test(src));
}
// ── O: propiedad de entradas ──
{ const P = plant(progTank); P.eng.load(tank()); P.eng.start(); check('O1 iniciado (RC3): el modelo es dueño de X1/X2/AI0', P.eng.owns('X1') && P.eng.owns('AI0'));
  P.eng.start(); P.eng.stop(); check('O2 detener libera las entradas para el panel manual', !P.S.inputOwner.X1 && !P.S.inputOwner.AI0 && !P.eng.owns('X1'), P.S.inputOwner);
  P.eng.start(); check('O3 al reanudar vuelve a tomar posesión', P.S.inputOwner.X1 === 'model');
  P.eng.unload(); check('O4 descargar libera todo', !P.S.inputOwner.X1 && !P.S.inputOwner.X2 && !P.S.inputOwner.AI0);
  const q = plant(null); q.eng.load(tank({ sensors: [{ id: 'a', to: 'X1', expr: 'nivel>=90' }], faults: [] })); q.eng.start(); check('O5 solo posee las entradas que declara (X2 y AI0 siguen siendo manuales)', !q.S.inputOwner.X2 && !q.S.inputOwner.AI0 && q.S.inputOwner.X1 === 'model'); }
// ── F: fallas simuladas ──
{ const P = plant(progTank); P.eng.load(tank()); P.eng.start();
  check('F1 todas las fallas se declaran como SIMULADAS y empiezan inactivas', P.eng.faults().every(f => f.simulated === true && f.active === false));
  P.eng.setFault('f_bomba', true); P.scan(300); const l1 = P.eng.truth().nivel; check('F2 «bomba no arranca» (simulada): el PLC ordena marcha pero el nivel BAJA; el estado lo rotula como simulada', P.S.outputs[0] === true && l1 < 50 && P.eng.status().simulatedFaults.includes('f_bomba'), [P.S.outputs[0], l1, P.eng.status().simulatedFaults]);
  P.eng.setFault('f_bomba', false); P.scan(600); P.eng.setFault('f_alto', true); P.scan(1500);
  check('F3 «sensor alto pegado en 0»: el nivel real rebasa 90 (verdad del modelo) pero X1 sigue en 0 (lo que el PLC OBSERVA)', P.eng.truth().nivel > 95 && P.S.inputs[0] === false, [P.eng.truth().nivel, P.S.inputs[0]]);
  P.eng.setFault('f_alto', false); P.scan(5); check('F4 quitar la falla restablece la lectura', P.S.inputs[0] === true);
  P.eng.reset(); P.eng.start(); P.eng.setFault('f_fuga', true); P.scan(200); const l2 = P.eng.truth().nivel; check('F5 falla de parámetro (fuga): cambia la dinámica', l2 < 55, l2);
  check('F6 setFault con id inexistente es rechazado', !P.eng.setFault('nada', true));
  check('F7 la «verdad del modelo» NO está en el SimState (el diagnóstico solo ve señales observadas)', !JSON.stringify(P.S).includes('nivel') || !('nivel' in P.S)); }
// ── N: errores numéricos ──
{ const P = plant(null); const m = tank({ params: { z: 0 }, elements: [{ type: 'calc', state: 'nivel', expr: '1/z' }], faults: [], sensors: [{ id: 'a', to: 'AI0', expr: 'nivel' }] });
  const r = P.eng.load(m); check('N0 el modelo con división por cero compila (el error es de ejecución)', r.ok, r.errors); P.eng.start(); P.scan(10);
  check('N1 valor no finito: NO se propaga a las entradas del PLC, se cuenta y el motor se DETIENE con error tras 3 pasos', P.eng.status().run === 'error' && P.eng.status().numericErrors >= 3 && /no finito|indefinido/.test(P.eng.status().lastError) && Number.isInteger(P.S.analog[0]) && isFinite(P.S.analog[0]), P.eng.status());
  check('N2 en estado de error no arranca hasta cargar/reiniciar', !P.eng.start()); }
// ── P: primitivas ──
function one(el, st, params, sensors, n, ins) { const P = plant(null); const m = { kind: SP.KIND, version: 1, name: 'p', params: params || {}, inputs: ins || {}, states: st, elements: el, sensors: sensors || [{ id: 'a', to: 'AI0', expr: '0' }], faults: [] }; const r = P.eng.load(m); if (!r.ok) throw new Error(r.errors.join('|')); P.eng.start(); P.scan(n); return P; }
{ let P = one([{ type: 'lag', state: 'y', target: '100', tau: '1' }], [{ id: 'y', init: 0 }], {}, null, 100); const y = P.eng.truth().y; check('P1 lag: a t = tau alcanza ≈63 % (Euler fijo dt=10 ms)', Math.abs(y - 63.4) < 1.2, y);
  P = one([{ type: 'ramp', state: 'y', target: '100', rate: '20' }], [{ id: 'y', init: 0 }], {}, null, 200); check('P2 ramp: 20 u/s durante 2 s = 40', Math.abs(P.eng.truth().y - 40) < 1e-9, P.eng.truth().y);
  P = one([{ type: 'ramp', state: 'y', target: '30', rate: '20' }], [{ id: 'y', init: 0 }], {}, null, 400); check('P3 ramp: se detiene exactamente en el objetivo (sin sobrepaso)', P.eng.truth().y === 30);
  P = one([{ type: 'integrator', state: 'y', rate: '1000' }], [{ id: 'y', init: 0, min: 0, max: 100 }], {}, null, 100); check('P4 integrador: saturado por max del estado', P.eng.truth().y === 100);
  P = one([{ type: 'calc', state: 'x', expr: 'dt*0 + 5' }, { type: 'delay', state: 'y', source: 'x', time: '0.5' }], [{ id: 'x', init: 0 }, { id: 'y', init: 0 }], {}, null, 49); check('P5 retardo: antes de 0,5 s la salida sigue en el inicial', P.eng.truth().y === 0, P.eng.truth().y);
  P = one([{ type: 'calc', state: 'x', expr: '5' }, { type: 'delay', state: 'y', source: 'x', time: '0.5' }], [{ id: 'x', init: 0 }, { id: 'y', init: 0 }], {}, null, 60); check('P6 retardo: tras 0,5 s llega el valor', P.eng.truth().y === 5, P.eng.truth().y);
  P = one([{ type: 'calc', state: 'x', expr: 'time' }, { type: 'hysteresis', state: 'h', source: 'x', on: 0.5, off: 0.2 }], [{ id: 'x', init: 0 }, { id: 'h', init: 0, min: 0, max: 1 }], {}, null, 30); check('P7 histéresis: no conmuta bajo el umbral', P.eng.truth().h === 0);
  P = one([{ type: 'calc', state: 'x', expr: 'time' }, { type: 'hysteresis', state: 'h', source: 'x', on: 0.5, off: 0.2 }], [{ id: 'x', init: 0 }, { id: 'h', init: 0, min: 0, max: 1 }], {}, null, 80); check('P8 histéresis: conmuta al pasar el umbral y mantiene', P.eng.truth().h === 1);
  const ns = seed => { const q = one([{ type: 'noise', state: 'n', amp: '1', seed }], [{ id: 'n', init: 0, min: -5, max: 5 }], {}, null, 50); return q.eng.truth().n; };
  check('P9 ruido DETERMINISTA: misma semilla = mismo valor; otra semilla = otro', ns(3) === ns(3) && ns(3) !== ns(4));
  P = one([{ type: 'calc', state: 'a', expr: '2' }, { type: 'calc', state: 'b', expr: 'a*3' }], [{ id: 'a', init: 0 }, { id: 'b', init: 0 }], {}, null, 3); check('P10 calc en orden: b ve el valor de a calculado en el mismo paso', P.eng.truth().b === 6);
  P = one([{ type: 'integrator', state: 'x', rate: '1' }, { type: 'integrator', state: 'y', rate: 'x' }], [{ id: 'x', init: 0 }, { id: 'y', init: 0 }], {}, null, 100);
  const Q = one([{ type: 'integrator', state: 'y', rate: 'x' }, { type: 'integrator', state: 'x', rate: '1' }], [{ id: 'x', init: 0 }, { id: 'y', init: 0 }], {}, null, 100); check('P11 dinámicos simultáneos: el resultado NO depende del orden de los elementos', P.eng.truth().x === Q.eng.truth().x && P.eng.truth().y === Q.eng.truth().y, [P.eng.truth(), Q.eng.truth()]);
  P = one([{ type: 'integrator', state: 'y', rate: 'p1' }], [{ id: 'y', init: 0 }], { p1: 1 }, null, 100); P.eng.setParam('p1', 3); P.scan(100); check('P12 setParam en caliente cambia la dinámica', Math.abs(P.eng.truth().y - 4) < 1e-6, P.eng.truth().y);
  check('P13 setParam inexistente/ inválido rechazado', !P.eng.setParam('zz', 1) && !P.eng.setParam('p1', NaN)); }
// ── K: control de ejecución ──
{ const P = plant(progTank); P.eng.load(tank()); check('K0 recién cargado: detenido; scan no mueve el modelo', P.eng.status().run === 'stopped' && (P.scan(50), P.eng.status().steps === 0));
  P.eng.start(); P.scan(10); P.eng.pause(); const s1 = P.eng.status().steps; P.scan(50); check('K1 pausa: el PLC sigue ejecutándose pero el modelo NO avanza', P.eng.status().steps === s1 && P.eng.status().run === 'paused');
  P.eng.resume(); P.scan(10); check('K2 reanudar continúa desde donde quedó', P.eng.status().steps === s1 + 10);
  P.eng.pause(); const s2 = P.eng.status().steps; P.eng.stepOnce(); check('K3 paso a paso: exactamente 1 paso y vuelve a pausa', P.eng.status().steps === s2 + 1 && P.eng.status().run === 'paused');
  P.eng.restart(); check('K4 reiniciar: estados iniciales y en marcha', P.eng.status().steps === 0 && P.eng.truth().nivel === 50 && P.eng.status().run === 'running');
  P.scan(20); P.eng.reset(); check('K5 restablecer: vuelve al inicio y queda detenido, sin tocar el programa del PLC', P.eng.status().steps === 0 && P.eng.status().run === 'stopped' && P.eng.truth().nivel === 50 && P.S.plcMode === 'RUN');
  check('K6 stepOnce no actúa estando en marcha', (P.eng.start(), !P.eng.stepOnce())); }
console.log('PASS=' + pass + ' FAIL=' + fail); process.exit(fail ? 1 : 0);
