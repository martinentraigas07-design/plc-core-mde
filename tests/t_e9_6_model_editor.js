'use strict';
// E9.6-E — Lógica pura del editor visual de modelos físicos (simulator/sim_model_editor.js): construir un proceso SIN escribir JSON, refactor de nombres,
// usos, comprobación por campo, vista previa aislada, fallas/perturbaciones, equivalencia con el motor real. La interfaz se prueba en Chromium (tests/browser/t_e9_6_model_editor_ui.py).
const E = require('../simulator/sim_model_editor.js'), SP = require('../simulator/sim_process.js');
let pass = 0, fail = 0; const check = (n, ok, d) => { if (ok) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d !== undefined ? ' -> ' + (typeof d === 'string' ? d : JSON.stringify(d)) : '')); } };

// 1) Construir un tanque desde cero solo con operaciones del editor
const d = E.blank('Tanque propio');
E.addParam(d, 'qin', 8, 'L/s'); E.addParam(d, 'qout', 3, 'L/s'); E.addInput(d, 'bomba', 'Y1');
E.addState(d, 'nivel', 20, '%'); E.setElement(d, 'nivel', 'integrator'); d.elements[0].rate = 'bomba*qin - qout';
const sid = E.addSensor(d, 'AI0'); d.sensors[0].expr = 'nivel*40.95';
const sid2 = E.addSensor(d, 'X1'); d.sensors[1].expr = 'nivel >= 80';
check('E1 el editor produce un modelo VÁLIDO sin tocar JSON', E.check(d).ok, E.check(d).errors);
check('E2 el modelo creado es el formato declarativo estándar', d.kind === 'plc-core-mde.sim.model' && d.version === 1);
check('E3 «units» (unidades de parámetros) se conserva en el modelo', d.units.qin === 'L/s');
const mk = E.check(d).model; check('E4 el motor lo carga: 1 estado, 1 elemento, 2 sensores', mk.states.length === 1 && mk.elements.length === 1 && mk.sensors.length === 2);

// 2) Vista previa aislada
let p = E.preview(d, { seconds: 10, inputs: { bomba: 1 } });
check('P1 vista previa con bomba ON: el nivel sube (5 L/s sobre %)', p.ok && p.series.nivel[p.series.nivel.length - 1] > p.series.nivel[0] + 40, p.series && p.series.nivel.slice(-1));
check('P2 con bomba OFF el nivel baja y se detiene en el mínimo declarado', (() => { const q = E.preview(d, { seconds: 30, inputs: { bomba: 0 } }); return q.ok && q.series.nivel[q.series.nivel.length - 1] === 0; })());
check('P3 el sensor AI0 sigue al nivel (cuentas 0–4095)', p.series['→AI0'][0] === Math.round(20 * 40.95) && p.series['→AI0'].slice(-1)[0] > p.series['→AI0'][0]);
check('P4 el sensor digital X1 conmuta al llegar a 80', (() => { const q = E.preview(d, { seconds: 20, inputs: { bomba: 1 } }); return q.series['→X1'][0] === 0 && q.series['→X1'].slice(-1)[0] === 1; })());
check('P5 una entrada programada cambia a mitad de la simulación', (() => { const q = E.preview(d, { seconds: 20, inputs: { bomba: 1 }, schedule: [{ t: 5, input: 'bomba', value: 0 }] }); const i5 = q.t.findIndex(t => t >= 5.2); return q.series.nivel[i5] > q.series.nivel[0] && q.series.nivel.slice(-1)[0] < q.series.nivel[i5]; })());
check('P6 la vista previa NO usa el motor real ni el PLC simulado (estado aislado)', (() => { const a = E.preview(d, { seconds: 3, inputs: { bomba: 1 } }), b = E.preview(d, { seconds: 3, inputs: { bomba: 1 } }); return JSON.stringify(a) === JSON.stringify(b); })());
check('P7 hasta ~400 puntos por señal aunque dure 300 s', E.preview(d, { seconds: 300, inputs: { bomba: 1 } }).t.length <= 402);
check('P8 modelo inválido => ok:false con errores (no se ejecuta)', (() => { const bad = JSON.parse(JSON.stringify(d)); bad.elements[0].rate = 'noexiste*2'; const q = E.preview(bad, {}); return !q.ok && q.errors.length > 0; })());

// 3) Fallas y perturbaciones
const fid = E.addFault(d, 'param'); const f = d.faults[0]; f.label = 'Fuga en el tanque'; f.param = 'qout'; f.value = 7;
check('F1 la falla de parámetro es válida', E.check(d).ok, E.check(d).errors);
check('F2 con la perturbación activa el nivel sube menos', (() => { const a = E.preview(d, { seconds: 10, inputs: { bomba: 1 } }), b = E.preview(d, { seconds: 10, inputs: { bomba: 1 }, faults: [fid] }); return b.series.nivel.slice(-1)[0] < a.series.nivel.slice(-1)[0]; })());
const fid2 = E.addFault(d, 'stuck'); d.faults[1].target = 'AI0x'; check('F3 falla sobre un sensor inexistente => error legible', !E.check(d).ok && /target|sensor/.test(E.check(d).errors.join(' ')), E.check(d).errors);
d.faults[1].target = d.sensors[0].id; d.faults[1].value = 1234;
check('F4 sensor clavado: la vista previa muestra el valor fijo', (() => { const q = E.preview(d, { seconds: 5, inputs: { bomba: 1 }, faults: [fid2] }); return q.series['→AI0'].slice(1).every(v => v === 1234); })());

// 4) Refactor de nombres y usos
check('U1 usos de «qin»: la fórmula del nivel', E.usage(d, 'qin').some(x => /nivel/.test(x)));
check('U2 usos de «bomba»: fórmula y falla no (la falla es de param)', E.usage(d, 'bomba').length === 1);
let r = E.rename(d, 'param', 'qin', 'caudal_in'); check('R1 renombrar parámetro actualiza la fórmula', r.ok && d.elements[0].rate === 'bomba*caudal_in - qout' && d.params.caudal_in === 8 && d.units.caudal_in === 'L/s' && E.check(d).ok, d.elements[0].rate);
r = E.rename(d, 'input', 'bomba', 'motobomba'); check('R2 renombrar entrada actualiza las fórmulas', r.ok && /motobomba\*caudal_in/.test(d.elements[0].rate) && E.check(d).ok);
r = E.rename(d, 'state', 'nivel', 'altura'); check('R3 renombrar estado actualiza elemento y sensores', r.ok && d.elements[0].state === 'altura' && /altura\*40\.95/.test(d.sensors[0].expr) && /altura >= 80/.test(d.sensors[1].expr) && E.check(d).ok, [d.sensors.map(s => s.expr)]);
r = E.rename(d, 'sensor', d.sensors[0].id, 'medidor'); check('R4 renombrar sensor actualiza las fallas que lo apuntan', r.ok && d.faults[1].target === 'medidor' && E.check(d).ok);
check('R4b renombrar conserva el ORDEN de parámetros y entradas', (() => { const c = E.blank('o'); E.addParam(c, 'a', 1); E.addParam(c, 'b', 2); E.addParam(c, 'c', 3); E.rename(c, 'param', 'a', 'zeta'); return Object.keys(c.params).join() === 'zeta,b,c'; })());
check('R5 nombre repetido => rechazado con mensaje', !E.rename(d, 'param', 'qout', 'altura').ok && /en uso/.test(E.rename(d, 'param', 'qout', 'altura').error));
check('R6 nombres inválidos/reservados (1x, time, abs, __proto__, constructor) => rechazados', ['1x', 'time', 'abs', '__proto__', 'constructor', 'a b', ''].every(n => !E.rename(d, 'param', 'qout', n).ok));
check('R7 renombrar no toca nombres de funciones: «max(...)» sigue igual al renombrar un parámetro llamado max', E.renameInFormula('max(a, 1) + max', 'max', 'tope') === 'max(a, 1) + tope');
check('R8 renombrar no cambia subcadenas (nivel vs nivelx)', E.renameInFormula('nivelx + nivel*2', 'nivel', 'h') === 'nivelx + h*2');

// 5) comprobación por campo
check('K1 fórmula correcta con variables declaradas', E.checkFormula(d, 'motobomba*caudal_in').ok);
check('K2 fórmula con variable no declarada => dice cuál', /zeta/.test(E.checkFormula(d, 'zeta*2').err));
check('K3 fórmula con sintaxis inválida => mensaje', !E.checkFormula(d, '2 +* 3').ok);
check('K4 fórmula vacía => «falta la fórmula»', E.checkFormula(d, '  ').err === 'falta la fórmula');
check('K5 intentos de inyección (constructor, __proto__, function) => rechazados', ['constructor.constructor(1)()', '__proto__', 'this', 'window.x', 'Function("x")()'].every(s => !E.checkFormula(d, s).ok));
check('K6 variables disponibles incluyen parámetros, entradas, estados y time/PI', (() => { const a = E.available(d).map(x => x.name); return ['caudal_in', 'qout', 'motobomba', 'altura', 'time', 'PI'].every(n => a.indexOf(n) >= 0); })());

// 6) Todos los tipos de elementos se pueden crear y simular
const T = E.blank('Todos'); E.addParam(T, 'k', 2); E.addInput(T, 'u', 'Y1');
['integrator', 'lag', 'ramp', 'delay', 'calc', 'hysteresis', 'noise'].forEach(t => { E.addState(T, 's_' + t, 0); E.setElement(T, 's_' + t, t); });
T.elements.forEach(e => { if (e.type === 'delay') e.source = 'u'; if (e.type === 'hysteresis') { e.source = 'u'; e.on = 0.6; e.off = 0.2; } if (e.type === 'calc') e.expr = 'k*u'; if (e.type === 'integrator') e.rate = 'u'; if (e.type === 'lag') { e.target = '10*u'; e.tau = '1'; } if (e.type === 'ramp') { e.target = '5*u'; e.rate = '2'; } if (e.type === 'noise') e.amp = '0.1'; });
T.states.forEach(s => { s.min = -100; s.max = 100; });
check('T1 los 7 tipos de elemento con sus valores por defecto producen un modelo válido', E.check(T).ok, E.check(T).errors);
const pt = E.preview(T, { seconds: 5, inputs: { u: 1 } }); check('T2 y se simulan los 7 sin error numérico', pt.ok && !pt.stoppedAt && Object.keys(pt.series).length === 7, pt.errors);
check('T3 la histéresis conecta y el ruido es reproducible (misma semilla)', pt.series.s_hysteresis.slice(-1)[0] === 1 && JSON.stringify(E.preview(T, { seconds: 5, inputs: { u: 1 } }).series.s_noise) === JSON.stringify(pt.series.s_noise));
check('T4 con eliminar un estado se eliminan también sus elementos', (() => { const c = JSON.parse(JSON.stringify(T)); E.removeState(c, 's_lag'); return !c.elements.some(e => e.state === 's_lag') && !c.states.some(s => s.id === 's_lag'); })());

// 7) Equivalencia: el modelo del editor, cargado en el motor real, da la MISMA trayectoria que la vista previa
const SS = { inputs: [false, false], analog: [0], outputs: [true, false, false, false], pwmValues: [0, 0, 0, 0], inputOwner: {} }, eng = SP.create({ state: SS }); eng.load(JSON.stringify(d)); for (let i = 0; i < 500; i++) eng.stepOnce();
const q = E.preview(d, { seconds: 5, inputs: { motobomba: 1 } }); check('Q1 vista previa == motor real tras 5 s (mismo nivel y mismas cuentas AI0)', Math.abs(eng.truth().altura - q.series.altura.slice(-1)[0]) < 1e-9 && SS.analog[0] === q.series['→AI0'].slice(-1)[0], [eng.truth().altura, q.series.altura.slice(-1)[0]]);
check('Q2 JSON ida y vuelta: el modelo exportado es idéntico al del editor', (() => { const j = JSON.stringify(d); return JSON.stringify(JSON.parse(j)) === j && E.check(JSON.parse(j)).ok; })());
check('Q3 el modelo del editor pasa el validador del proyecto integral', (() => { const R = { errors: [], warnings: [] }; return !!SP.integralValidator(d, R) && R.errors.length === 0; })());
// ejemplos E9.5: se pueden abrir en el editor (norm) y siguen válidos y equivalentes
global.window = {}; require('../simulator/sim_process_examples.js'); const ex = global.window.SimProcessExamples; const keys = Object.keys(ex);
check('X1 los 5 ejemplos de E9.5 siguen válidos al pasar por el editor (norm + clone)', keys.length >= 5 && keys.every(k => E.check(E.norm(JSON.parse(JSON.stringify(ex[k])))).ok), keys.map(k => [k, E.check(E.norm(JSON.parse(JSON.stringify(ex[k])))).ok]));
check('X2 y la vista previa de cada uno corre 20 s sin error numérico', keys.every(k => { const m = E.norm(JSON.parse(JSON.stringify(ex[k]))); const i = {}; Object.keys(m.inputs).forEach(a => { i[a] = 1; }); const v = E.preview(m, { seconds: 20, inputs: i }); return v.ok && !v.stoppedAt; }));
console.log('PASS ' + pass + ' FAIL ' + fail); process.exit(fail ? 1 : 0);
