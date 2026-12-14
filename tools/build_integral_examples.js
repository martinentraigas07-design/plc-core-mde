#!/usr/bin/env node
'use strict';
// E9.5-D — Genera (o con --check verifica) los cinco proyectos integrales de ejemplo:
//   examples/integrales/{tanque,porton,cinta,semaforo,maquina}.mdeproj.json   y   simulator/sim_process_examples.js
// Cada proyecto reúne PLC (FBD armado con el editor REAL en jsdom) + HMI + TAGs + alarmas + tendencias + diagnóstico + modelo físico.
// Determinista: dos ejecuciones producen exactamente los mismos bytes.
//   node tools/build_integral_examples.js            escribe
//   node tools/build_integral_examples.js --check    falla si el repositorio difiere de lo que se regenera
const fs = require('fs'), path = require('path');
const L = require('../tests/portable_lib');
const PP = require('../js/project/plc_project.js'), I = require('../js/project/plc_integral.js'), HM = require('../js/hmi/hmi_model.js'), SP = require('../simulator/sim_process.js');
I.registerValidator('sim', SP.integralValidator);
const R = L.R, OUT = path.join(R, 'examples', 'integrales');
const J = p => JSON.parse(fs.readFileSync(path.join(R, p), 'utf8'));
const TXT = new WeakMap();   // texto exacto que exporta el editor, para publicar también cada programa como .plc importable

/* ── PLC: se arma con las funciones REALES del editor FBD (los ids siguen el orden de creación) ───────────── */
async function fbd(name, descr, spec) {
  const S = await L.bootPage('program.html', 'sim'), w = S.w, ids = {};
  w.__noCascade = true;   /* los ejemplos publicados conservan sus posiciones originales (RC3.1: la cascada es solo para bloques añadidos por el usuario) */
  w.document.getElementById('proj-name').value = name;
  spec.nodes.forEach(([key, fn, arg]) => { const before = Object.keys(w.editor.export().drawflow.Home.data).length; w[fn](arg); ids[key] = before + 1; });
  spec.links.forEach(([a, b, port]) => w.editor.addConnection(ids[a], ids[b], 'output_1', 'input_' + (port || 1)));
  (spec.data || []).forEach(([k, d]) => w.editor.updateNodeDataFromId(ids[k], d));
  await L.tick(100);
  w.exportProject(); const txt = w.__dl.text; w.close();
  const p = JSON.parse(txt); p.project.description = descr; const out = JSON.parse(JSON.stringify(p)); TXT.set(out, JSON.stringify(out, null, 2)); return out;
}

/* ── HMI mínima y coherente con cada proceso (se construye con las primitivas reales del modelo HMI) ───────── */
let oid = 0;
const O = (type, x, y, w, h, extra) => Object.assign({ id: 'o' + (++oid), type, name: '', layer: 'L1', x, y, w, h, rot: 0 }, extra);
const T = (x, y, text, fs, w) => O('text', x, y, w || 900, fs + 12, { text, fs, fw: fs > 20 ? 'bold' : 'normal', ta: 'start', fill: '@text' });
const LAMP = (x, y, tag, label, on) => O('lamp', x, y, 64, 64, { tag, label, onColor: on || '@ok', offColor: '@panel2', stroke: '@border', fc: '@muted' });
const DISP = (x, y, tag, label, unit, dec) => O('display', x, y, 280, 76, { tag, label, dec: dec === undefined ? 1 : dec, fill: '@panel', stroke: '@border', fc: '@text', unit: unit || '' });
const GAUGE = (x, y, tag, label, min, max, unit, bands) => O('gauge', x, y, 300, 250, { bands, tag, min, max, unit, label, fill: '@panel', stroke: '@border', lvlColor: '@accent', fc: '@text' });
const BTN = (x, y, label, tag, fill) => O('button', x, y, 150, 52, { label, fill: fill || '@info', act: [{ ev: 'press', do: 'vcmd', tag, op: 'hold' }, { ev: 'release', do: 'vcmd', tag, op: 'hold' }], stroke: '@border', fc: '#ffffff' });
/* E10: instrucciones breves y resultado esperado, dentro de la propia pantalla del ejemplo (texto atenuado, una línea por renglón) */
const G = (y, lines) => lines.map((t, i) => O('text', 40, y + i * 26, 1200, 26, { text: t, fs: 14, fw: i === 0 ? 'bold' : 'normal', ta: 'start', fill: i === 0 ? '@text' : '@muted' }));
const SW = (x, y, tag, label) => O('switch', x, y, 180, 48, { tag, label, onColor: '@ok', offColor: '@muted', fc: '@muted' });
const SYM = require('../js/hmi/hmi_symbols.js');
let comps = [];
const USE = (key, x, y, w, h, params) => { const d = SYM.defs(HM).find(q => q.key === key); let c = comps.find(q => q.name === d.name); if (!c) { c = JSON.parse(JSON.stringify(d)); delete c.key; delete c.desc; c.id = 'C' + (comps.length + 1); comps.push(c); } return O('comp', x, y, w, h, { comp: c.id, params }); };
const BAR = (x, y, tag, label, min, max, unit) => O('bar', x, y, 90, 300, { tag, min, max, unit, label, fill: '@panel', stroke: '@border', lvlColor: '@info', fc: '@text' });
function hmi(name, screenName, objs, tags) {
  oid = 0; comps = []; const objects = objs(); const p = HM.newProject(name); p.components = comps;
  p.screens[0].name = screenName; p.screens[0].objects = objects; tags.forEach((t, i) => { t.id = 'T' + (1001 + i); }); p.tags = tags; p.tagSeq = 1000 + tags.length; p.seq = objects.length + 1;
  const s = HM.sanitizeProject(JSON.parse(JSON.stringify(p))); if (s.errs && s.errs.length) throw new Error('HMI ' + name + ': ' + s.errs.join('; '));
  return s.project;
}
const B = (name, ref, type, desc, extra) => Object.assign({ name, ref, type, desc, perm: 'R' }, extra || {});
const idOf = (tags, name) => { const t = tags.find(x => x.name === name); return t.id; };   // E9.6-C: cada TAG de usuario trae su identificador PERSISTENTE (T1001…), independiente del orden
const pick = (file, ids) => { const j = J(file); return Object.assign({}, j, { rules: j.rules.filter(r => ids.indexOf(r.id) >= 0) }); };
const alarm = (n, tag, kind, limit, prio, msg, name, extra) => Object.assign({ id: 'A' + ('0000' + n).slice(-4), name, tag, kind, limit: limit === null ? null : limit, deadband: kind === 'ON' || kind === 'OFF' ? 0 : 2, onDelayMs: 0, offDelayMs: 0, priority: prio, msg, ackRequired: true, enabled: true }, extra || {});
const alarms = list => ({ version: 1, alarms: list });
const trends = (tags, names) => ({ cfg: {}, series: names.map(n => ({ tag: idOf(tags, n), intervalMs: 500, deadband: 0.2, heartbeatMs: 5000 })) });
const AB = [{ a: 0, b: 60, c: '@ok' }, { a: 60, b: 85, c: '@warn' }, { a: 85, b: 100, c: '@bad' }];

/* ══════════════ Modelos físicos (JSON declarativo; solo simulador web) ══════════════ */
const M = {};
M.tanque = {
  kind: SP.KIND, version: 1, name: 'Tanque con bomba de llenado',
  description: 'Un tanque se llena con la bomba (Y1) y se vacía por consumo. Sensores: nivel bajo (X1), nivel alto (X2) y analógico de nivel (AI0 = 0…100 % → 0…4095).',
  params: { caudal: 6, consumo: 2 }, inputs: { bomba: 'Y1' },
  states: [{ id: 'nivel', init: 50, min: 0, max: 100, unit: '%' }],
  elements: [{ type: 'integrator', state: 'nivel', rate: 'bomba * caudal - consumo' }],
  sensors: [{ id: 'bajo', to: 'X1', expr: 'nivel <= 20' }, { id: 'alto', to: 'X2', expr: 'nivel >= 80' }, { id: 'nivelAdc', to: 'AI0', expr: 'nivel * 40.95' }],
  faults: [{ id: 'fuga', label: 'Fuga: el consumo iguala al caudal de la bomba', kind: 'param', param: 'consumo', value: 6 },
    { id: 'altoTrabado', label: 'Sensor de nivel alto trabado en «no alcanzado»', kind: 'stuck', target: 'alto', value: 0 },
    { id: 'adcTrabado', label: 'Analógico de nivel trabado en 50 %', kind: 'stuck', target: 'nivelAdc', value: 2048 }]
};
M.porton = {
  kind: SP.KIND, version: 1, name: 'Portón corredizo',
  description: 'La hoja se mueve entre 0 % (cerrado) y 100 % (abierto) en tViaje segundos de simulación (parámetro DIDÁCTICO, no una característica de un portón real). Y1 abre, Y2 cierra. Los finales de carrera X1 (abierto) y X2 (cerrado) los genera el modelo al llegar a los extremos. La posición es una variable del modelo (MV:0, solo simulador).',
  params: { tViaje: 12, libre: 1 }, inputs: { abrir: 'Y1', cerrar: 'Y2' },
  states: [{ id: 'pos', init: 0, min: 0, max: 100, unit: '%' }],
  elements: [{ type: 'integrator', state: 'pos', rate: '(abrir - cerrar) * libre * 100 / tViaje' }],
  sensors: [{ id: 'fca', to: 'X1', expr: 'pos >= 100' }, { id: 'fcc', to: 'X2', expr: 'pos <= 0' }],
  publish: [{ state: 'pos', label: 'Posición simulada de la hoja', unit: '%' }],
  faults: [{ id: 'atasco', label: 'Portón atascado: el motor gira pero la hoja no se mueve', kind: 'param', param: 'libre', value: 0 },
    { id: 'fcaTrabado', label: 'Final de carrera «abierto» roto (nunca da señal)', kind: 'stuck', target: 'fca', value: 0 },
    { id: 'fccTrabado', label: 'Final de carrera «cerrado» pegado (siempre da señal)', kind: 'stuck', target: 'fcc', value: 1 }]
};
M.cinta = {
  kind: SP.KIND, version: 1, name: 'Cinta transportadora',
  description: 'El motor (Y1) acelera la cinta y la calienta con la carga. El relé térmico (X2) actúa a 70 °C y rearma a 50 °C. AI0 = velocidad (0…100 % → 0…4095). El pulsador de emergencia (X1) es manual.',
  params: { vnom: 100, calor: 35 }, inputs: { motor: 'Y1' },
  states: [{ id: 'vel', init: 0, min: 0, max: 100, unit: '%' }, { id: 'temp', init: 25, min: 0, max: 200, unit: '°C' }, { id: 'term', init: 0, min: 0, max: 1 }],
  elements: [{ type: 'lag', state: 'vel', target: 'motor * vnom', tau: 1.2 }, { type: 'lag', state: 'temp', target: '25 + motor * calor', tau: 8 },
    { type: 'hysteresis', state: 'term', source: 'temp', on: 70, off: 50 }],
  sensors: [{ id: 'termico', to: 'X2', expr: 'term' }, { id: 'velAdc', to: 'AI0', expr: 'vel * 40.95' }],
  faults: [{ id: 'sobrecarga', label: 'Sobrecarga mecánica: el motor se calienta de más', kind: 'param', param: 'calor', value: 80 },
    { id: 'patina', label: 'La cinta patina: no alcanza la velocidad', kind: 'param', param: 'vnom', value: 20 },
    { id: 'velTrabada', label: 'Sensor de velocidad trabado en 0', kind: 'stuck', target: 'velAdc', value: 0 }]
};
M.semaforo = {
  kind: SP.KIND, version: 1, name: 'Cruce con semáforo',
  description: 'Los vehículos llegan al cruce y solo avanzan con la luz verde (Y3). X1 detecta presencia; AI0 = largo de la cola (0…30 vehículos → 0…4095). El pulsador de peatón (X2) es manual.',
  params: { llegada: 0.5, salida: 3 }, inputs: { verde: 'Y3' },
  states: [{ id: 'cola', init: 0, min: 0, max: 30, unit: 'veh' }],
  elements: [{ type: 'integrator', state: 'cola', rate: 'llegada - verde * salida' }],
  sensors: [{ id: 'presencia', to: 'X1', expr: 'cola >= 1' }, { id: 'colaAdc', to: 'AI0', expr: 'cola * 136.5' }],
  faults: [{ id: 'pico', label: 'Hora pico: llegan 5 veces más vehículos', kind: 'param', param: 'llegada', value: 2.5 },
    { id: 'detSordo', label: 'Detector de presencia sin señal', kind: 'stuck', target: 'presencia', value: 0 }]
};
M.maquina = {
  kind: SP.KIND, version: 1, name: 'Horno con termostato',
  description: 'Máquina personalizada: un horno con resistencia (Y1), constante de tiempo de 20 s y sensor analógico (AI0 = 0…250 °C → 0…4095). El PLC regula entre 110 y 128 °C.',
  params: { potencia: 180, tau: 20 }, inputs: { calefactor: 'Y1' },
  states: [{ id: 'temp', init: 25, min: 0, max: 400, unit: '°C' }],
  elements: [{ type: 'lag', state: 'temp', target: '25 + calefactor * potencia', tau: 'tau' }],
  sensors: [{ id: 'sondaAdc', to: 'AI0', expr: 'temp * 16.38' }],
  faults: [{ id: 'sondaTrabada', label: 'Sonda de temperatura trabada en 0 (el PLC cree que el horno está frío)', kind: 'stuck', target: 'sondaAdc', value: 0 },
    { id: 'resistenciaDebil', label: 'Resistencia degradada: solo entrega un tercio de la potencia', kind: 'param', param: 'potencia', value: 60 },
    { id: 'sondaDesvio', label: 'Sonda con desvío de +300 cuentas', kind: 'offset', target: 'sondaAdc', value: 300 }]
};

M.motor = {
  kind: SP.KIND, version: 1, name: 'Motor con velocidad proporcional (PWM)',
  description: 'Modelo DIDÁCTICO de un motor de CC con etapa de potencia externa: PWM1 (Y1) fija la velocidad objetivo y Y2 habilita el puente. La velocidad es una VARIABLE DE MODELO (MV:0, solo simulador): el modelo NO escribe ninguna entrada, AI0 queda como consigna MANUAL (potenciómetro). Aceleración y desaceleración de primer orden (tauUp/tauDown, en segundos de simulación).',
  params: { vmax: 100, tauUp: 2.5, tauDown: 4 }, inputs: { pwm: 'PWM1', hab: 'Y2' },
  states: [{ id: 'vel', init: 0, min: 0, max: 100, unit: '%' }],
  elements: [{ type: 'lag', state: 'vel', target: 'hab * pwm * vmax', tau: '(hab * pwm * vmax > vel) ? tauUp : tauDown' }],
  sensors: [], publish: [{ state: 'vel', label: 'Velocidad simulada del motor', unit: '%' }],
  faults: [{ id: 'topeMecanico', label: 'Carga excesiva: la velocidad máxima baja al 50 %', kind: 'param', param: 'vmax', value: 50 }]
};

/* ══════════════ Definición de cada proyecto ══════════════ */
async function build() {
  const out = {};

  // ── Tanque: se reutiliza el programa FBD de referencia del repositorio (IN1 bajo → S, IN2 alto → R, RS → bomba)
  { const plc = J('examples/Control_Tanque_FBD.plc');
    const tags = [B('BOMBA_ON', 'DO:0', 'BOOL', 'Bomba de llenado (Y1)'), B('NIVEL_BAJO', 'DI:0', 'BOOL', 'Sensor de nivel bajo (X1)'), B('NIVEL_ALTO', 'DI:1', 'BOOL', 'Sensor de nivel alto (X2)'),
      B('NIVEL', 'AI:0', 'REAL', 'Nivel del tanque', { unit: '%', dec: 1, raw: { min: 0, max: 4095 }, eng: { min: 0, max: 100 } }), B('AVISO_BOMBA', 'DO:1', 'BOOL', 'Aviso de bomba en marcha (Y2)')];
    out.tanque = { name: 'Tanque con bomba', description: 'Control de nivel: la bomba arranca con nivel bajo y para con nivel alto. Modelo físico de llenado y consumo.', plc,
      hmi: hmi('Tanque', 'Control de nivel', () => [T(40, 24, 'Tanque con bomba de llenado', 30), T(40, 68, 'Nivel desde AI0 (modelo) · bomba = Y1 · toque el tanque para ver el detalle', 16, 1000),
        USE('tank', 40, 100, 360, 330, { tag1: 'NIVEL', tag2: 'BOMBA_ON', tag3: 'NIVEL_BAJO', tag4: 'NIVEL_ALTO', max: 100, label: 'T1' }),
        GAUGE(460, 110, 'NIVEL', 'Nivel', 0, 100, '%', AB), DISP(800, 130, 'NIVEL', 'Nivel (%)', '%'), LAMP(800, 260, 'BOMBA_ON', 'Bomba'), LAMP(910, 260, 'NIVEL_BAJO', 'Nivel bajo', '@warn'),
        LAMP(1020, 260, 'NIVEL_ALTO', 'Nivel alto', '@info')].concat(G(470, [
          'Cómo probarlo: 1) En la consola de E/S pulse RUN y luego «Iniciar» en MODELO FÍSICO. 2) Observe el nivel: el modelo físico lo hace subir y bajar.',
          'Entradas: X1 (nivel bajo) y X2 (nivel alto) las gobierna el modelo; en la consola figuran como MODELO.',
          'Resultado esperado: con nivel bajo arranca la bomba (Y1) y el nivel sube; al llegar a nivel alto la bomba se detiene.',
          'Para provocar una falla use Procesos → «Fuga»: el diagnóstico avisa que la bomba marcha sin que suba el nivel.'])), tags),
      alarms: alarms([alarm(1, idOf(tags, 'NIVEL'), 'HH', 90, 1, 'Desborde inminente', 'Nivel muy alto'), alarm(2, idOf(tags, 'NIVEL'), 'L', 10, 2, 'Nivel muy bajo', 'Nivel muy bajo')]),
      trends: trends(tags, ['NIVEL', 'BOMBA_ON']), diag: pick('examples/diagnostico/tanque_bomba.json', ['D0001', 'D0002', 'D0004', 'D0005', 'D0006']), sim: M.tanque }; }

  // ── Portón: vcmd1 = ABRIR (V0), vcmd2 = CERRAR (V1); FCA = X1, FCC = X2; Y1 abre, Y2 cierra, Y3 = hoja en movimiento. Enclavamiento en el PLC.
  { const plc = await fbd('Portón corredizo', 'Abrir/cerrar con finales de carrera y enclavamiento. La orden se mantiene mientras se pulsa.', {
      nodes: [['ab', 'addVcmd', 1], ['ce', 'addVcmd', 2], ['fca', 'addInput1'], ['fcc', 'addInput2'], ['nfca', 'addNOT'], ['nfcc', 'addNOT'], ['nce', 'addNOT'], ['nab', 'addNOT'],
        ['a1', 'addAND'], ['a2', 'addAND'], ['c1', 'addAND'], ['c2', 'addAND'], ['o1', 'addOutput1'], ['o2', 'addOutput2'], ['mv', 'addOR'], ['o3', 'addOutput3']],
      links: [['fca', 'nfca'], ['fcc', 'nfcc'], ['ce', 'nce'], ['ab', 'nab'], ['ab', 'a1', 1], ['nfca', 'a1', 2], ['a1', 'a2', 1], ['nce', 'a2', 2], ['a2', 'o1'],
        ['ce', 'c1', 1], ['nfcc', 'c1', 2], ['c1', 'c2', 1], ['nab', 'c2', 2], ['c2', 'o2'], ['a2', 'mv', 1], ['c2', 'mv', 2], ['mv', 'o3']] });
    const tags = [B('ABRIR', 'VC:0', 'BOOL', 'Orden de abrir', { perm: 'RW', cmd: { mode: 'momentary', ttl: 1000 } }), B('CERRAR', 'VC:1', 'BOOL', 'Orden de cerrar', { perm: 'RW', cmd: { mode: 'momentary', ttl: 1000 } }),
      B('FC_ABIERTO', 'DI:0', 'BOOL', 'Final de carrera abierto (X1)'), B('FC_CERRADO', 'DI:1', 'BOOL', 'Final de carrera cerrado (X2)'), B('MOTOR_ON', 'DO:0', 'BOOL', 'Motor abriendo (Y1)'),
      B('MOTOR_CERRAR', 'DO:1', 'BOOL', 'Motor cerrando (Y2)'), B('EN_MOVIMIENTO', 'DO:2', 'BOOL', 'Hoja en movimiento (Y3)'),
      B('POSICION', 'MV:0', 'REAL', 'Posición SIMULADA de la hoja (variable de modelo: solo simulador; no es una medición)', { unit: '%', dec: 0 })];
    out.porton = { name: 'Portón corredizo', description: 'Portón con finales de carrera y diagnóstico de «no llega al final de carrera».', plc,
      hmi: hmi('Portón', 'Portón corredizo', () => [T(40, 20, 'Portón corredizo automático', 30), T(40, 62, 'La hoja se desplaza según la posición del modelo; los finales de carrera X1/X2 los genera el modelo', 15, 1100),
        USE('gate', 50, 110, 860, 460, { tag1: 'POSICION', tag2: 'FC_ABIERTO', tag3: 'FC_CERRADO', tag4: 'EN_MOVIMIENTO', tag5: 'MOTOR_ON', tag6: 'MOTOR_CERRAR' }),
        DISP(950, 130, 'POSICION', 'Posición simulada (%)', '%', 0), LAMP(950, 240, 'EN_MOVIMIENTO', 'En movimiento', '@warn'), LAMP(1060, 240, 'FC_ABIERTO', 'Abierto', '@ok'),
        LAMP(1170, 240, 'FC_CERRADO', 'Cerrado', '@info'),
        BTN(950, 350, 'Abrir', 'ABRIR'), BTN(950, 430, 'Cerrar', 'CERRAR')].concat(G(610, [
          'Abrir/Cerrar son comandos OPERATIVOS del HMI previstos en el programa (el CORE solo tiene 2 entradas físicas y ambas son finales de carrera X1/X2). Los gobierna el enclavamiento del PLC.',
          'La posición es una variable del MODELO (solo simulador). En el PLC físico solo se conocen los finales de carrera: la posición intermedia es DESCONOCIDA («sin dato»).'])), tags),
      alarms: alarms([alarm(1, idOf(tags, 'FC_ABIERTO'), 'ON', null, 3, 'Portón completamente abierto', 'Portón abierto', { ackRequired: false }), alarm(2, idOf(tags, 'EN_MOVIMIENTO'), 'ON', null, 2, 'Hoja en movimiento', 'En movimiento', { ackRequired: false, onDelayMs: 20000 })]),
      trends: trends(tags, ['FC_ABIERTO', 'FC_CERRADO', 'MOTOR_ON']), diag: J('examples/diagnostico/porton.json'), sim: M.porton }; }

  // ── Cinta: vcmd1 = MARCHA (V0), X1 = PARO_EMERG (manual, 1 = pulsado), X2 = TERMICO (modelo), Y1 = motor, Y2 = velocidad normal (AI0 ≥ 2400)
  { const plc = await fbd('Cinta transportadora', 'Marcha con paro de emergencia y térmico; señal de velocidad normal por comparador.', {
      nodes: [['mar', 'addVcmd', 1], ['par', 'addInput1'], ['ter', 'addInput2'], ['npar', 'addNOT'], ['nter', 'addNOT'], ['a1', 'addAND'], ['a2', 'addAND'], ['ai', 'addAnalog1'], ['cmp', 'addCmp'], ['o1', 'addOutput1'], ['o2', 'addOutput2']],
      links: [['par', 'npar'], ['ter', 'nter'], ['mar', 'a1', 1], ['npar', 'a1', 2], ['a1', 'a2', 1], ['nter', 'a2', 2], ['a2', 'o1'], ['ai', 'cmp'], ['cmp', 'o2']], data: [['cmp', { op: '>=', value: 2400 }]] });
    const tags = [B('MOTOR_CMD', 'VC:0', 'BOOL', 'Orden de marcha', { perm: 'RW', cmd: { mode: 'latched', ttl: 1000 } }), B('PARO_EMERG', 'DI:0', 'BOOL', 'Paro de emergencia pulsado (X1)'), B('TERMICO', 'DI:1', 'BOOL', 'Relé térmico disparado (X2)'),
      B('MOTOR_ON', 'DO:0', 'BOOL', 'Contactor del motor (Y1)'), B('VEL_OK', 'DO:1', 'BOOL', 'Velocidad normal (Y2)'), B('VELOCIDAD', 'AI:0', 'REAL', 'Velocidad de la cinta', { unit: '%', dec: 1, raw: { min: 0, max: 4095 }, eng: { min: 0, max: 100 } })];
    out.cinta = { name: 'Cinta transportadora', description: 'Cinta con paro de emergencia, térmico y verificación de velocidad.', plc,
      hmi: hmi('Cinta', 'Cinta transportadora', () => [T(40, 24, 'Cinta transportadora', 30), T(40, 68, 'Marcha con enclavamiento de paro de emergencia (X1) y térmico (X2)', 16, 1100),
        USE('conveyor', 40, 100, 460, 220, { tag1: 'VELOCIDAD', tag2: 'MOTOR_ON', tag3: 'TERMICO', tag4: 'PARO_EMERG', max: 100 }),
        SW(60, 400, 'MOTOR_CMD', 'Marcha'), LAMP(280, 380, 'MOTOR_ON', 'Motor'), LAMP(390, 380, 'VEL_OK', 'Velocidad OK'), LAMP(500, 380, 'TERMICO', 'Térmico', '@bad'), LAMP(610, 380, 'PARO_EMERG', 'Paro', '@bad'),
        GAUGE(560, 100, 'VELOCIDAD', 'Velocidad', 0, 100, '%', AB), DISP(900, 130, 'VELOCIDAD', 'Velocidad (%)', '%')].concat(G(520, [
          'Cómo probarlo: 1) En la consola de E/S pulse RUN y luego «Iniciar» en MODELO FÍSICO. 2) Active el interruptor «Marcha» (o el comando MOTOR_CMD de la consola).',
          'Resultado esperado: se enciende el motor (Y1) y la velocidad sube; al superar aproximadamente el 59 % se enciende «Velocidad OK» (Y2).',
          'Paro de emergencia: ponga DI0 (X1) en ON en la consola; el motor se apaga aunque «Marcha» siga activa.',
          'Para provocar una falla use Procesos → «Sobrecarga»: se dispara el térmico (X2) y el diagnóstico lo detecta.'])), tags),
      alarms: alarms([alarm(1, idOf(tags, 'TERMICO'), 'ON', null, 1, 'El relé térmico actuó', 'Térmico disparado'), alarm(2, idOf(tags, 'PARO_EMERG'), 'ON', null, 1, 'Paro de emergencia pulsado', 'Paro de emergencia')]),
      trends: trends(tags, ['VELOCIDAD', 'TERMICO']), diag: J('examples/diagnostico/cinta.json'), sim: M.cinta }; }

  // ── Semáforo: V0 = HABILITAR. Dos BLINK (3 s y 6 s) forman un contador de 2 bits → verde 3 s, amarillo 3 s, rojo 6 s. Deshabilitado: amarillo intermitente (BLINK 500 ms).
  { const plc = await fbd('Semáforo', 'Ciclo de 12 s por temporizadores independientes (sin realimentación); deshabilitado queda en amarillo intermitente.', {
      nodes: [['hab', 'addVcmd', 1], ['b1', 'addBlink'], ['b2', 'addBlink'], ['nb1', 'addNOT'], ['nb2', 'addNOT'], ['vd', 'addAND'], ['vdh', 'addAND'], ['am', 'addAND'], ['nh', 'addNOT'], ['b3', 'addBlink'], ['amo', 'addOR'],
        ['o1', 'addOutput1'], ['o2', 'addOutput2'], ['o3', 'addOutput3']],
      links: [['hab', 'b1'], ['hab', 'b2'], ['b1', 'nb1'], ['b2', 'nb2'], ['nb1', 'vd', 1], ['nb2', 'vd', 2], ['vd', 'vdh', 1], ['hab', 'vdh', 2], ['nb2', 'am', 1], ['b1', 'am', 2], ['hab', 'nh'], ['nh', 'b3'],
        ['am', 'amo', 1], ['b3', 'amo', 2], ['b2', 'o1'], ['amo', 'o2'], ['vdh', 'o3']], data: [['b1', { time: 3000 }], ['b2', { time: 6000 }], ['b3', { time: 500 }]] });
    const tags = [B('LUZ_ROJA', 'DO:0', 'BOOL', 'Luz roja (Y1)'), B('LUZ_AMARILLA', 'DO:1', 'BOOL', 'Luz amarilla (Y2)'), B('LUZ_VERDE', 'DO:2', 'BOOL', 'Luz verde (Y3)'), B('HABILITAR', 'VC:0', 'BOOL', 'Habilitar ciclo', { perm: 'RW', cmd: { mode: 'latched', ttl: 1000 } }),
      B('VEHICULO', 'DI:0', 'BOOL', 'Detector de presencia (X1)'), B('PEATON', 'DI:1', 'BOOL', 'Pulsador de peatón (X2)'), B('COLA', 'AI:0', 'REAL', 'Vehículos en espera', { unit: 'veh', dec: 1, raw: { min: 0, max: 4095 }, eng: { min: 0, max: 30 } })];
    out.semaforo = { name: 'Semáforo de cruce', description: 'Ciclo verde-amarillo-rojo con fallo seguro (amarillo intermitente) y cola de vehículos simulada.', plc,
      hmi: hmi('Semáforo', 'Cruce con semáforo', () => [T(40, 24, 'Semáforo de cruce', 30), T(40, 68, 'Ciclo de 12 s: verde 3 s, amarillo 3 s, rojo 6 s', 16, 1100),
        USE('trafficlight', 60, 100, 150, 340, { tag1: 'LUZ_ROJA', tag2: 'LUZ_AMARILLA', tag3: 'LUZ_VERDE', tag4: 'VEHICULO' }),
        SW(280, 130, 'HABILITAR', 'Habilitar'), LAMP(500, 120, 'VEHICULO', 'Vehículo', '@info'), GAUGE(280, 260, 'COLA', 'Cola', 0, 30, 'veh', AB), DISP(620, 290, 'COLA', 'Vehículos en espera', 'veh')].concat(G(596, [
          'Cómo probarlo: 1) En la consola pulse RUN e «Iniciar» el modelo. Sin habilitar, el amarillo parpadea (modo seguro). 2) Active «Habilitar» (o HABILITAR en la consola).',
          'Resultado esperado: se suceden verde, amarillo y rojo en un ciclo de 12 s; deshabilitado, vuelve el amarillo intermitente.',
          'La cola de vehículos la simula el modelo físico; con cola larga salta la alarma «Cola larga».'])), tags),
      alarms: alarms([alarm(1, idOf(tags, 'COLA'), 'H', 20, 2, 'Cola larga en el cruce', 'Cola larga', { deadband: 2 })]),
      trends: trends(tags, ['COLA', 'LUZ_VERDE']), diag: J('examples/diagnostico/semaforo.json'), sim: M.semaforo }; }

  // ── Máquina personalizada: horno. V0 = MARCHA; Y1 = calefactor (RS entre 110 y 128 °C), Y2 = sobretemperatura (>195 °C), Y3 = marcha.
  { const plc = await fbd('Horno con termostato', 'Regulación por histéresis con dos comparadores y RS; indicación de sobretemperatura.', {
      nodes: [['mar', 'addVcmd', 1], ['ai', 'addAnalog1'], ['lo', 'addCmp'], ['hi', 'addCmp'], ['ot', 'addCmp'], ['rs', 'addRS'], ['an', 'addAND'], ['o1', 'addOutput1'], ['o2', 'addOutput2'], ['o3', 'addOutput3']],
      links: [['ai', 'lo'], ['ai', 'hi'], ['ai', 'ot'], ['lo', 'rs', 1], ['hi', 'rs', 2], ['rs', 'an', 1], ['mar', 'an', 2], ['an', 'o1'], ['ot', 'o2'], ['mar', 'o3']],
      data: [['lo', { op: '<', value: 1800 }], ['hi', { op: '>', value: 2100 }], ['ot', { op: '>', value: 3200 }]] });
    const tags = [B('MARCHA', 'VC:0', 'BOOL', 'Marcha del horno', { perm: 'RW', cmd: { mode: 'latched', ttl: 1000 } }), B('CALEFACTOR_ON', 'DO:0', 'BOOL', 'Calefactor (Y1)'), B('SOBRETEMP', 'DO:1', 'BOOL', 'Sobretemperatura (Y2)'),
      B('HORNO_MARCHA', 'DO:2', 'BOOL', 'Horno en marcha (Y3)'), B('TEMP', 'AI:0', 'REAL', 'Temperatura del horno', { unit: '°C', dec: 1, raw: { min: 0, max: 4095 }, eng: { min: 0, max: 250 } })];
    const rule = (id, name, sev, kind, extra) => Object.assign({ id, name, category: 'process', severity: sev, kind, enabled: true, forMs: 0, clearForMs: 1000, vars: [], enable: '', kb: ['process.out_of_limits'], expected: '', detected: '' }, extra);
    const diag = { version: 1, kind: J('examples/diagnostico/porton.json').kind, builtinDisabled: [], rules: [
      rule('D0001', 'Calefactor encendido sin que suba la temperatura', 'warning', 'noChange', { when: 'CALEFACTOR_ON', expect: 'TEMP', minDelta: 2, withinMs: 40000, kb: ['process.level_stuck'],
        evidence: [{ label: 'Calefactor', expr: 'CALEFACTOR_ON' }, { label: 'Temperatura (°C)', expr: 'TEMP' }], causes: ['Sonda de temperatura trabada', 'Resistencia cortada'], checks: ['Comparar la lectura con un termómetro independiente', 'Medir la corriente de la resistencia'],
        expected: 'Con el calefactor encendido la temperatura sube.', detected: 'El calefactor lleva 40 s encendido y la temperatura medida no cambió.' }),
      rule('D0002', 'Calefactor encendido demasiado tiempo', 'warning', 'cond', { forMs: 90000, clearForMs: 2000, when: 'CALEFACTOR_ON', evidence: [{ label: 'Calefactor', expr: 'CALEFACTOR_ON' }, { label: 'Temperatura (°C)', expr: 'TEMP' }],
        causes: ['Resistencia degradada', 'Pérdidas excesivas de calor'], checks: ['Verificar el estado de la resistencia'], expected: 'El horno llega a la temperatura de corte en menos de 90 s.', detected: 'El calefactor lleva más de 90 s encendido sin alcanzar el corte.' }),
      rule('D0003', 'Sobretemperatura', 'critical', 'cond', { forMs: 500, clearForMs: 2000, when: 'SOBRETEMP', evidence: [{ label: 'Temperatura (°C)', expr: 'TEMP' }], causes: ['Regulación fuera de control', 'Sonda con desvío'],
        checks: ['Cortar la alimentación del calefactor y verificar la sonda'], expected: 'La temperatura se mantiene por debajo de 195 °C.', detected: 'La temperatura medida superó 195 °C.' })] };
    out.maquina = { name: 'Horno con termostato', description: 'Máquina personalizada: regulación por histéresis y diagnóstico por señales observadas (la verdad del modelo no se publica).', plc,
      hmi: hmi('Horno', 'Horno con termostato', () => [T(40, 24, 'Horno con termostato', 30), T(40, 68, 'Regulación entre 110 y 128 °C; sobretemperatura a 195 °C', 16, 1100),
        USE('oven', 40, 100, 380, 300, { tag1: 'TEMP', tag2: 'CALEFACTOR_ON', tag3: 'SOBRETEMP', tag4: 'HORNO_MARCHA', max: 250 }),
        SW(470, 120, 'MARCHA', 'Marcha'), LAMP(690, 110, 'CALEFACTOR_ON', 'Calefactor', '@warn'), LAMP(800, 110, 'SOBRETEMP', 'Sobretemp.', '@bad'), LAMP(910, 110, 'HORNO_MARCHA', 'En marcha'),
        GAUGE(470, 250, 'TEMP', 'Temperatura', 0, 250, '°C', [{ a: 0, b: 150, c: '@ok' }, { a: 150, b: 195, c: '@warn' }, { a: 195, b: 250, c: '@bad' }]), DISP(810, 290, 'TEMP', 'Temperatura (°C)', '°C')].concat(G(550, [
          'Cómo probarlo: 1) En la consola de E/S pulse RUN y luego «Iniciar» en MODELO FÍSICO. 2) Active el interruptor «Marcha» (o el comando MARCHA de la consola).',
          'Resultado esperado: el calefactor (Y1) enciende con temperatura menor a 110 °C y apaga al superar 128 °C; la temperatura oscila en ese rango.',
          'Si la temperatura supera 195 °C se enciende «Sobretemp.» (Y2) y salta la alarma. Para provocarlo use Procesos → «Resistencia débil» o «Sonda con desvío».'])), tags),
      alarms: alarms([alarm(1, idOf(tags, 'TEMP'), 'HH', 195, 1, 'Sobretemperatura del horno', 'Sobretemperatura', { deadband: 5 }), alarm(2, idOf(tags, 'SOBRETEMP'), 'ON', null, 1, 'Indicador de sobretemperatura', 'Indicador de sobretemperatura')]),
      trends: trends(tags, ['TEMP', 'CALEFACTOR_ON']), diag, sim: M.maquina }; }

  // ── Motor (RC3): AI0 = consigna MANUAL (potenciómetro, desde la consola) → PWM1 (Y1); X1 = MARCHA y X2 = PARADA (pulsadores físicos) → RS → Y2 = habilitación del puente.
  //    PARADA OPERATIVA HMI (VC:0) está EXPRESAMENTE integrada en el programa (se suma a X2 en el reset): no sustituye a ningún pulsador físico y NO es el STOP del runtime ni una parada de emergencia.
  //    Solo bloques y compiladores existentes: analog1 → pwm; in1 → rs.S; (in2 OR vcmd1) → rs.R; rs → output2. DIDÁCTICO: el PLC no se conecta directo a un motor (requiere etapa de potencia).
  { const plc = await fbd('Motor con velocidad proporcional', 'AI0 (potenciómetro, 0–4095) → PWM1 (Y1, 5 kHz, 12 bits, misma resolución: sin reescalar); X1 = MARCHA, X2 = PARADA (pulsadores físicos) y VC1 = PARADA OPERATIVA HMI → RS (PARAR domina) → Y2 habilita el puente de potencia. Ejemplo didáctico.', {
      nodes: [['an', 'addAnalog1'], ['pw', 'addPWM'], ['i1', 'addInput1'], ['i2', 'addInput2'], ['pa', 'addVcmd', 1], ['or', 'addOR'], ['rs', 'addRS'], ['o2', 'addOutput2']],
      links: [['an', 'pw'], ['i1', 'rs', 1], ['i2', 'or', 1], ['pa', 'or', 2], ['or', 'rs', 2], ['rs', 'o2']], data: [['pw', { out: '0' }]] });
    const tags = [B('PARADA_HMI', 'VC:0', 'BOOL', 'PARADA OPERATIVA desde el HMI (prevista en el programa; no es STOP ni emergencia)', { perm: 'RW', cmd: { mode: 'momentary', ttl: 1000 } }),
      B('CONSIGNA', 'AI:0', 'REAL', 'Consigna de velocidad (AI0: potenciómetro)', { unit: '%', dec: 1, raw: { min: 0, max: 4095 }, eng: { min: 0, max: 100 } }),
      B('MARCHA_X1', 'DI:0', 'BOOL', 'Pulsador físico de MARCHA (X1)'), B('PARADA_X2', 'DI:1', 'BOOL', 'Pulsador físico de PARADA (X2)'),
      B('HAB_PUENTE', 'DO:1', 'BOOL', 'Puente de potencia habilitado (Y2)'), B('PWM_Y1', 'PD:0', 'REAL', 'Duty PWM efectivo de Y1 (solo si Y1 está en modo PWM)', { unit: '%', dec: 1, raw: { min: 0, max: 4095 }, eng: { min: 0, max: 100 } }),
      B('VEL_SIM', 'MV:0', 'REAL', 'Velocidad SIMULADA del motor (variable de modelo: solo simulador, no es una medición)', { unit: '%', dec: 1 })];
    out.motor = { name: 'Motor con velocidad proporcional (PWM)', description: 'Ejemplo DIDÁCTICO: consigna por la entrada analógica AI0 → PWM; marcha/parada con pulsadores físicos X1/X2; la velocidad es una variable del modelo simulado (con inercia). No es una conexión eléctrica directa a un motor (requiere etapa de potencia).', plc,
      hmi: hmi('Motor PWM', 'Motor', () => [T(40, 20, 'Motor con velocidad proporcional (PWM)', 30), T(40, 62, 'AI0 = consigna · X1 marcha · X2 parada · velocidad = variable del MODELO', 15, 1100),
        USE('motor', 50, 110, 560, 354, { tag1: 'VEL_SIM', tag2: 'HAB_PUENTE', tag3: 'CONSIGNA', tag4: 'PWM_Y1', max: 100, spd: 900, label: 'M1' }),
        GAUGE(660, 100, 'VEL_SIM', 'Velocidad simulada', 0, 100, '%', AB), Object.assign(BAR(990, 100, 'PWM_Y1', 'PWM Y1', 0, 100, '%'), { h: 300 }),
        DISP(660, 370, 'CONSIGNA', 'Consigna AI0 (%)', '%'), DISP(660, 460, 'PWM_Y1', 'Duty PWM efectivo Y1 (%)', '%'), DISP(950, 460, 'VEL_SIM', 'Velocidad simulada (%)', '%'),
        LAMP(70, 500, 'HAB_PUENTE', 'Puente (Y2)', '@ok'), LAMP(190, 500, 'MARCHA_X1', 'Marcha X1', '@info'), LAMP(310, 500, 'PARADA_X2', 'Parada X2', '@bad'),
        BTN(440, 504, 'Parada operativa', 'PARADA_HMI', '@bad')].concat(G(600, [
          'Consigna con AI0 · marcha con X1 · parada con X2 (consola E/S). «Parada operativa» es un comando HMI previsto en el programa; no sustituye a X2 ni es emergencia.',
          'Velocidad = variable del modelo simulado (aceleración/desaceleración configurables); en un PLC físico sin sensor no existe y se muestra «sin dato».'])), tags),
      alarms: alarms([alarm(1, idOf(tags, 'VEL_SIM'), 'H', 90, 2, 'Velocidad alta del motor (simulada)', 'Velocidad alta', { deadband: 3 })]),
      trends: trends(tags, ['VEL_SIM', 'PWM_Y1', 'CONSIGNA']),
      diag: { version: 1, kind: J('examples/diagnostico/porton.json').kind, builtinDisabled: [], rules: [] },
      sim: M.motor }; }
  return out;
}

(async () => {
  const check = process.argv.includes('--check'), jobs = [], ex = {};
  const defs = await build();
  Object.keys(defs).forEach(k => {
    const d = defs[k], v = SP.validate(d.sim); if (!v.ok) throw new Error('modelo ' + k + ': ' + v.errors.join('; '));
    const o = I.build({ name: d.name, description: d.description, plc: d.plc, hmi: d.hmi, alarms: d.alarms, trends: d.trends, diag: d.diag, sim: d.sim });
    const text = I.serialize(o), r = I.parse(text); if (!r.ok) throw new Error('integral ' + k + ': ' + r.errors.join('; '));
    jobs.push([path.join(OUT, k + '.mdeproj.json'), text]); ex[k] = d.sim;
    jobs.push([path.join(OUT, k + '.plc'), TXT.get(d.plc) || fs.readFileSync(path.join(R, 'examples/Control_Tanque_FBD.plc'), 'utf8')]);   // el tanque reutiliza el .plc de referencia
  });
  const js = '/* PLC-CORE-MDE — modelos físicos de ejemplo del simulador (E9.5). GENERADO por tools/build_integral_examples.js — no editar a mano. SOLO simulador web. */\n' +
    'window.SimProcessExamples = ' + JSON.stringify(ex, null, 1) + ';\n';
  jobs.push([path.join(R, 'simulator', 'sim_process_examples.js'), js]);
  const gal = {}; Object.keys(defs).forEach(k => { const d = defs[k], o = I.build({ name: d.name, description: d.description, plc: d.plc, hmi: d.hmi, alarms: d.alarms, trends: d.trends, diag: d.diag, sim: d.sim }); gal[k] = { name: d.name, description: d.description || '', text: I.serialize(o) }; });
  jobs.push([path.join(R, 'simulator', 'sim_examples_integral.js'), '/* PLC-CORE-MDE — galería de proyectos integrales de ejemplo del SIMULADOR (E9.6). GENERADO por tools/build_integral_examples.js — no editar a mano. SOLO simulador web: no entra en firmware/data. */\nwindow.SimIntegralExamples = ' + JSON.stringify(gal) + ';\n']);
  let bad = 0;
  for (const [f, t] of jobs) {
    if (check) { const cur = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null; if (cur !== t) { console.error('DIFIERE: ' + path.relative(R, f)); bad++; } else console.log('ok ' + path.relative(R, f)); }
    else { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); console.log('escrito ' + path.relative(R, f) + ' (' + t.length + ' B)'); }
  }
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e.stack || e); process.exit(1); });
