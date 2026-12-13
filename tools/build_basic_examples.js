'use strict';
/* PLC-CORE-MDE RC3-S2 — Ejemplos básicos didácticos (FBD + Ladder equivalente VERIFICADO).
 * Genera examples/basicos/*.json, docs/Ejemplos_basicos_RC3.md y el fragmento del Manual (manual.html entre marcadores BASICOS).
 * La equivalencia FBD↔Ladder NO se afirma a mano: cada programa se compila (compileFBD), se convierte (convertIRToLadder, con su oráculo interno),
 * se recompila (compileLadder) y se compara con ir_check.equivalent; además se ejecuta la TABLA DE VERDAD esperada en el simulador JS real.
 * Si un programa no es representable en Ladder el Manual lo dice con el motivo que da el conversor (no se inventa un equivalente).
 * Uso: node tools/build_basic_examples.js [--check] */
const fs = require('fs'), path = require('path');
const R = path.resolve(__dirname, '..');
global.window = global;
global.PlcSymbolTable = require(path.join(R, 'js/compiler/symbol_table.js'));
global.LadderProgram = require(path.join(R, 'js/compiler/ladder_program.js'));
const C = require(path.join(R, 'js/compiler/compiler.js')), D = require(path.join(R, 'js/compiler/ladder_decompiler.js')), IC = require(path.join(R, 'js/compiler/ir_check.js'));
const H = require(path.join(R, 'tests/harness.js'));
const N = (id, name, data) => ({ id, name, data: data || {} });

const EX = [
  { id: 'salida_por_entrada', titulo: 'Una salida activada por una entrada', objetivo: 'Encender la salida Y1 mientras el pulsador X1 está presionado.',
    nodes: [N(1, 'input1'), N(2, 'output1')], links: [[1, 2]],
    tags: [['PULSADOR', 'DI:0', 'X1: pulsador'], ['LUZ', 'DO:0', 'Y1: lámpara']], esperado: 'Y1 = X1 en cada scan: se enciende al presionar y se apaga al soltar.',
    seq: [[[0], 0], [[1], 1], [[0], 0]], sim: 'Consola de E/S → RUN → conmute DI0: la salida DO0 lo sigue.', scada: ['Lámpara enlazada a LUZ (color verde encendido).', 'Interruptor/lámpara solo informativa en el SCADA: el pulsador físico es X1 (la HMI no simula sensores).'] },
  { id: 'and', titulo: 'Compuerta AND', objetivo: 'Encender Y1 solo si X1 Y X2 están activas (p. ej. dos guardas cerradas).',
    nodes: [N(1, 'input1'), N(2, 'input2'), N(3, 'and'), N(4, 'output1')], links: [[1, 3, 1], [2, 3, 2], [3, 4]],
    tags: [['GUARDA_A', 'DI:0', 'X1'], ['GUARDA_B', 'DI:1', 'X2'], ['PERMISO', 'DO:0', 'Y1']], esperado: 'Y1 = X1 · X2.',
    seq: [[[0, 0], 0], [[1, 0], 0], [[0, 1], 0], [[1, 1], 1]], sim: 'DI0 y DI1 en la consola: Y1 solo enciende con ambas.', scada: ['Dos lámparas para GUARDA_A y GUARDA_B y una para PERMISO.'] },
  { id: 'or', titulo: 'Compuerta OR', objetivo: 'Encender Y1 si X1 O X2 están activas (dos pulsadores en paralelo).',
    nodes: [N(1, 'input1'), N(2, 'input2'), N(3, 'or'), N(4, 'output1')], links: [[1, 3, 1], [2, 3, 2], [3, 4]],
    tags: [['PULSADOR_A', 'DI:0', 'X1'], ['PULSADOR_B', 'DI:1', 'X2'], ['SIRENA', 'DO:0', 'Y1']], esperado: 'Y1 = X1 + X2.',
    seq: [[[0, 0], 0], [[1, 0], 1], [[0, 1], 1], [[1, 1], 1]], sim: 'Active DI0, DI1 o ambas: Y1 enciende con cualquiera.', scada: ['Lámpara SIRENA; dos lámparas informativas para los pulsadores.'] },
  { id: 'not', titulo: 'Inversión (NOT)', objetivo: 'Y1 enciende cuando X1 está en reposo (p. ej. alarma por pérdida de señal).',
    nodes: [N(1, 'input1'), N(2, 'not'), N(3, 'output1')], links: [[1, 2], [2, 3]],
    tags: [['SENAL', 'DI:0', 'X1'], ['ALARMA', 'DO:0', 'Y1']], esperado: 'Y1 = no X1.', seq: [[[0], 1], [[1], 0]], sim: 'Con DI0 en 0 la salida está encendida; al activar DI0 se apaga.', scada: ['Lámpara ALARMA en rojo.'] },
  { id: 'marcha_paro', titulo: 'Marcha / paro con enclavamiento (RS)', objetivo: 'X1 (marcha) arranca y mantiene Y1; X2 (paro) lo detiene. El paro domina.',
    nodes: [N(1, 'input1'), N(2, 'input2'), N(3, 'rs'), N(4, 'output1')], links: [[1, 3, 1], [2, 3, 2], [3, 4]],
    tags: [['MARCHA', 'DI:0', 'X1'], ['PARO', 'DI:1', 'X2'], ['MOTOR', 'DO:0', 'Y1']], esperado: 'Un pulso en X1 deja Y1 en 1 (memoria); un pulso en X2 lo pone en 0. Con ambas a la vez gana el paro.',
    seq: [[[0, 0], 0], [[1, 0], 1], [[0, 0], 1], [[0, 1], 0], [[0, 0], 0], [[1, 1], 0]], sim: 'Pulse DI0 y suéltelo: DO0 sigue encendida. Pulse DI1: se apaga.', scada: ['Lámpara MOTOR; el pulsador físico es X1/X2 (o un comando VC previsto en el programa si lo agrega).'] },
  { id: 'temporizador', titulo: 'Temporizador a la conexión (TON)', objetivo: 'Y1 enciende 2 s después de que X1 se active y se apaga al soltar X1.',
    nodes: [N(1, 'input1'), N(2, 'ton', { time: 2000 }), N(3, 'output1')], links: [[1, 2], [2, 3]],
    tags: [['ENTRADA', 'DI:0', 'X1'], ['RETARDADA', 'DO:0', 'Y1']], esperado: 'Y1 = 1 cuando X1 lleva ≥ 2000 ms en 1.', timed: { on: 2000 }, sim: 'Active DI0 y espere 2 s: DO0 enciende. Suelte DI0: apaga de inmediato.', scada: ['Lámpara RETARDADA y un indicador numérico opcional.'] },
  { id: 'contador', titulo: 'Contador ascendente (CTU)', objetivo: 'Cada flanco de X1 cuenta una pieza; con 3 piezas Y1 enciende; X2 reinicia el contador.',
    nodes: [N(1, 'input1'), N(2, 'input2'), N(3, 'ctu', { value: 3 }), N(4, 'output1')], links: [[1, 3, 1], [2, 3, 2], [3, 4]],
    tags: [['SENSOR_PIEZAS', 'DI:0', 'X1'], ['REINICIO', 'DI:1', 'X2'], ['LOTE_COMPLETO', 'DO:0', 'Y1']], esperado: 'Tras 3 flancos de X1, Y1 = 1 hasta que X2 reinicie.',
    counter: 3, sim: 'Conmute DI0 tres veces (subida y bajada): DO0 enciende. DI1 reinicia.', scada: ['Lámpara LOTE_COMPLETO.'] },
  { id: 'pwm_analogica', titulo: 'PWM proporcional a una entrada analógica', objetivo: 'El ciclo de trabajo de Y1 sigue a la entrada analógica AI0 (0–4095 → 0–100 %).',
    nodes: [N(1, 'analog1'), N(2, 'pwm', { out: '0' })], links: [[1, 2]],
    tags: [['CONSIGNA', 'AI:0', 'AI0: potenciómetro (consigna manual)'], ['PWM_Y1', 'PD:0', 'Duty PWM efectivo de Y1 (no es velocidad medida)']], esperado: 'Duty(Y1) = AI0/4095. 0, 25, 50, 61, 75 y 100 % de la consigna ↔ el mismo duty.', pwm: true,
    sim: 'Mueva el deslizador AI0 en la consola: la barra PWM de OUT0 sigue el valor.', scada: ['Indicador de barra enlazado a PWM_Y1 (PD:0) y otro a CONSIGNA. Una barra del PWM NO es la velocidad del motor.'] }
];

function refLabel(ref) { return ref; }
function lad(rungs) {
  const out = [];
  rungs.forEach((r, i) => {
    const c = x => x.type === 'CONTACT' ? (x.negated ? '-|/ ' : '-| ') + x.var + (x.negated ? ' |-' : ' |-') : x.type === 'BLOCK' ? '-[' + x.blockType + ' ' + x.id + (x.preset ? ' ' + x.preset + (x.blockType === 'CTU' ? '' : ' ms') : '') + ']-' : '?';
    if (r.kind === 'NUM') { out.push((i + 1) + ': ' + (r.chain || []).map(b => '[' + b.fn + ' ' + (b.out !== undefined ? 'OUT' + (b.out + 1) : '') + ' ← ' + (b.src || '') + ']').join(' → ')); return; }
    const paths = (r.paths || []).map(p => p.map(c).join('')), o = (r.outputs || []).map(q => q.mode === 'SET' ? '-(S ' + q.var + ')' : q.mode === 'RESET' ? '-(R ' + q.var + ')' : '-( ' + q.var + ' )').join('');
    out.push((i + 1) + ': ' + (paths.length > 1 ? paths.map(p => '(' + p + ')').join(' // ') : paths[0] || '') + o);
  });
  return out;
}
function run() {
  const res = [];
  EX.forEach(e => {
    const prog = H.program(e.nodes, e.links), ir = C.compileFBD(prog);
    const cv = D.convertIRToLadder(ir, { compile: C.compileLadder, check: IC });
    const v = { fbd_compila: true, ladder: null, ladder_verificado: false, ir_check: null, tabla: null, motivo: null };
    if (cv.ok) { const l2 = C.compileLadder({ rungs: cv.rungs }); const ir3 = C.compileFBD({ drawflow: C.irToDrawflow(l2.program.nodes).drawflow });
      const eq = IC.equivalent(ir, ir3, { sequences: 6, length: 400 }); v.ladder = lad(cv.rungs); v.ladder_verificado = cv.verified === true && eq.ok; v.ir_check = !!eq.ok; }
    else v.motivo = (cv.reasons || []).join(' | ').slice(0, 200);
    // tabla de verdad esperada (simulador JS real)
    if (e.seq) { const st = [['plcmode', 1]]; const want = [];
      e.seq.forEach(([ins, y]) => { ins.forEach((b, k) => st.push(['in', k, b])); st.push(['scan', 3], ['print']); want.push(y); });
      const got = H.runSim(prog, st).filter(x => x.startsWith('OUT')).map(x => +x.split(' ')[1]); v.tabla = got.join() === want.join(); if (!v.tabla) throw new Error(e.id + ' tabla: ' + got + ' vs ' + want); }
    if (e.timed) { const st = [['in', 0, 1], ['scan', 1], ['adv', e.timed.on - 200], ['scan', 1], ['print'], ['adv', 400], ['scan', 1], ['print'], ['in', 0, 0], ['scan', 1], ['print']];
      const got = H.runSim(prog, st).map(x => +x.split(' ')[1]); v.tabla = got.join() === '0,1,0'; if (!v.tabla) throw new Error(e.id + ' timer ' + got); }
    if (e.counter) { const st = [['in', 1, 0]]; for (let k = 0; k < e.counter; k++) { st.push(['in', 0, 1], ['scan', 2], ['print'], ['in', 0, 0], ['scan', 2]); }
      const got = H.runSim(prog, st).map(x => +x.split(' ')[1]); v.tabla = got.join() === '0,0,1'; if (!v.tabla) throw new Error(e.id + ' ctu ' + got); }
    if (e.pwm) { const pts = [0, 25, 50, 61, 75, 100], st = []; pts.forEach(p => st.push(['ai', 0, Math.round(p * 4095 / 100)], ['scan', 2], ['print']));
      const got = H.runSim(prog, st).map(x => { const m = /PWM (\S+)/.exec(x); return Math.round(+m[1] * 100 / 4095); }); v.tabla = got.join() === pts.join(); if (!v.tabla) throw new Error(e.id + ' pwm ' + got); }
    res.push({ id: e.id, titulo: e.titulo, objetivo: e.objetivo, tags: e.tags.map(t => ({ name: t[0], ref: t[1], desc: t[2] })), esperado: e.esperado, simulacion: e.sim, scada: e.scada,
      fbd: { nodes: e.nodes.map(n => ({ id: n.id, type: n.name, data: n.data })), links: e.links.map(l => ({ from: l[0], to: l[1], port: l[2] || 1 })) },
      ladder: v.ladder, ladder_motivo: v.motivo, verificacion: v });
  });
  return res;
}
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const FBDTXT = e => e.fbd.nodes.map(n => n.type.toUpperCase() + (n.data && Object.keys(n.data).length ? '(' + Object.keys(n.data).map(k => k + '=' + n.data[k]).join(',') + ')' : '') + '#' + n.id).join(' · ') + ' — conexiones: ' + e.fbd.links.map(l => '#' + l.from + '→#' + l.to + (l.port > 1 ? '.in' + l.port : '')).join(', ');
function html(res) {
  let h = '<h1 id="basicos">Ejemplos básicos paso a paso (FBD, Ladder y SCADA)</h1>\n<p>Orden didáctico: de lo más simple a lo más completo. Cada ejemplo trae objetivo, entradas/salidas, tabla de TAGs, programa FBD, el <strong>Ladder equivalente</strong>, el resultado esperado y cómo probarlo en el simulador. El Ladder se <strong>generó con el conversor del propio editor y se verificó automáticamente</strong> (recompilación y comparación con las secuencias del PLC); donde no se pudo representar en Ladder se indica el motivo. Los diagramas se escriben en texto (contactos <code>-| X1 |-</code>, contacto negado <code>-|/ X1 |-</code>, bobina <code>-( Y1 )</code>, <code>S</code>/<code>R</code> = set/reset, <code>//</code> = ramas en paralelo).</p>\n';
  h += '<h3>Cómo se relacionan las piezas</h3><ul><li><strong>Programa del PLC (FBD o Ladder)</strong>: es lo que ejecuta el PLC. Decide las salidas.</li><li><strong>Consola E/S (solo simulador)</strong>: simula las <em>señales externas</em> (entradas X1, X2 y AI0) y muestra las salidas.</li><li><strong>Modelo físico (solo simulador, pestaña Procesos)</strong>: representa el proceso (tanque, cinta, horno…); produce señales de sensores que se ven en la consola como «MODELO». Cuando una entrada la gobierna un modelo, la consola la bloquea; se distingue: manual / modelo / sin uso.</li><li><strong>TAGs</strong>: nombres para las variables del PLC (DI, DO, AI, PD, MV, VC…). SCADA y HMI se enlazan a TAGs.</li><li><strong>SCADA</strong> (editor): donde usted dibuja la pantalla y enlaza objetos a TAGs. <strong>HMI</strong>: la misma pantalla en modo operación (táctil): <em>solo supervisa</em> y emite las órdenes operativas que el programa previó (comandos VC). La HMI no es otro simulador: no activa salidas ni simula sensores.</li><li><strong>Monitor</strong>: vista técnica del estado interno del PLC (entradas, salidas, nodos); no dibuja el proceso.</li></ul>\n';
  res.forEach((e, i) => {
    h += '<h2 id="basico-' + e.id + '">B' + (i + 1) + ' — ' + esc(e.titulo) + '</h2>\n<p><strong>Objetivo:</strong> ' + esc(e.objetivo) + '</p>\n';
    h += '<table class="tbl"><tr><th>TAG</th><th>Referencia</th><th>Descripción</th></tr>' + e.tags.map(t => '<tr><td><code>' + t.name + '</code></td><td><code>' + t.ref + '</code></td><td>' + esc(t.desc) + '</td></tr>').join('') + '</table>\n';
    h += '<p><strong>Programa FBD:</strong> <code>' + esc(FBDTXT(e)) + '</code></p>\n';
    h += e.ladder ? '<p><strong>Ladder equivalente</strong> (' + (e.verificacion.ladder_verificado ? 'verificado automáticamente' : 'NO verificado') + '):</p><pre>' + esc(e.ladder.join('\n')) + '</pre>\n' : '<p><strong>Ladder:</strong> no representable con los bloques de Ladder del editor (' + esc(e.ladder_motivo || '') + ').</p>\n';
    h += '<p><strong>Resultado esperado:</strong> ' + esc(e.esperado) + '</p>\n<p><strong>Cargar y ejecutar:</strong> en FBD (o Ladder) arme el programa, <em>Guardar</em>/<em>Cargar en el simulador</em>, pulse <strong>RUN</strong> en la Consola E/S. <strong>Simular:</strong> ' + esc(e.simulacion) + '</p>\n';
    h += '<p><strong>SCADA paso a paso:</strong></p><ol><li>Cree los TAGs de la tabla (SCADA → TAGs).</li><li>Agregue los objetos del SCADA y enlácelos a esos TAGs.</li>' + e.scada.map(s => '<li>' + esc(s) + '</li>').join('') + '<li>Pase a <em>Vista previa</em> y accione la consola: el objeto debe seguir al TAG.</li></ol>\n';
  });
  return h;
}
function md(res) {
  let m = '# Ejemplos básicos RC3 — generados y verificados\n\nGenerado por `tools/build_basic_examples.js`. Cada Ladder se obtiene con el conversor del editor y se recompila y compara (ir_check) con el FBD; la tabla de verdad se ejecuta en el simulador.\n\n| Ejemplo | Ladder | Equivalencia verificada | Tabla/valores esperados |\n|---|---|---|---|\n';
  res.forEach(e => { m += '| ' + e.titulo + ' | ' + (e.ladder ? 'sí' : 'no representable') + ' | ' + (e.ladder ? (e.verificacion.ladder_verificado ? 'sí (ir_check + oráculo del conversor)' : 'NO') : 'n/a') + ' | ' + (e.verificacion.tabla === null ? 'n/a' : e.verificacion.tabla ? 'OK' : 'FALLA') + ' |\n'; });
  return m;
}
const res = run(), check = process.argv.includes('--check'), jobs = [];
res.forEach(e => jobs.push([path.join(R, 'examples/basicos', e.id + '.json'), JSON.stringify(e, null, 1) + '\n']));
jobs.push([path.join(R, 'docs/Ejemplos_basicos_RC3.md'), md(res)]);
const MAN = path.join(R, 'manual.html'); let man = fs.readFileSync(MAN, 'utf8'); const A = '<!--BASICOS:begin-->', Z = '<!--BASICOS:end-->';
const frag = A + '\n' + html(res) + Z;
if (man.includes(A)) man = man.replace(new RegExp(A + '[\\s\\S]*?' + Z), () => frag); else man = man.replace('<h1 id="hmi-ingenieria">', () => frag + '\n\n    <h1 id="hmi-ingenieria">');
jobs.push([MAN, man]);
let bad = 0;
jobs.forEach(([f, t]) => { if (check) { const cur = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null; if (cur !== t) { console.error('DIFIERE ' + path.relative(R, f)); bad++; } else console.log('ok ' + path.relative(R, f)); } else { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); console.log('escrito ' + path.relative(R, f)); } });
const nl = res.filter(e => !e.ladder).map(e => e.id), nv = res.filter(e => e.ladder && !e.verificacion.ladder_verificado).map(e => e.id);
console.log('sin Ladder:', nl.join(',') || '-', '| Ladder no verificado:', nv.join(',') || '-'); process.exit(bad || nv.length ? 1 : 0);
