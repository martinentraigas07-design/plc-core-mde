'use strict';
// E9.5 — Separación simulador/firmware, estrés y memoria del motor de procesos, fuzz de modelos hostiles y límites del proyecto integral.
const fs = require('fs'), path = require('path'), vm = require('vm');
// E9.6: la medición de montón (T3) necesita recolección forzada; sin ella la lectura varía con la carga del equipo (falso FAIL de 27 MB observado en run_all).
if (!global.gc) { try { require('v8').setFlagsFromString('--expose-gc'); global.gc = vm.runInNewContext('gc'); } catch (e) { /* sin gc forzado: la prueba sigue, con mayor variación */ } }
const SP = require('../simulator/sim_process.js'), I = require('../js/project/plc_integral.js');
I.registerValidator('sim', SP.integralValidator);
let pass = 0, fail = 0; const check = (n, ok, d) => { if (ok) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d !== undefined ? ' -> ' + (typeof d === 'string' ? d : JSON.stringify(d)).slice(0, 300) : '')); } };
const R = path.resolve(__dirname, '..'), D = p => path.join(R, p), rd = p => fs.readFileSync(D(p), 'utf8');
// ── S: separación ──
const dataFiles = fs.readdirSync(D('firmware/data'));
check('S1 firmware/data NO contiene el motor de procesos, sus ejemplos, su UI ni la página Procesos', !dataFiles.some(f => /sim_process|procesos|plc_sim_|sim_panel|integrales/i.test(f)), dataFiles.filter(f => /sim_|proces/i.test(f)));
const bw = rd('tools/build_web.js'); check('S2 build_web.js no lista archivos del simulador (PAGES/JS)', !/sim_process|procesos\.html|plc_sim_/.test(bw));
check('S3 ningún archivo de firmware/data referencia sim_process ni procesos.html (el ESP32 no carga el motor)', !dataFiles.some(f => { const b = fs.readFileSync(D('firmware/data/' + f)); let t; try { t = /\.gz$/.test(f) ? require('zlib').gunzipSync(b).toString('utf8') : b.toString('utf8'); } catch (e) { t = ''; } return /sim_process\.js|procesos\.html|SimProcessUi/.test(t); }));
check('S4 los ejemplos integrales y el simulador NO están en la partición SPIFFS del firmware (examples/ no se sube)', !dataFiles.some(f => /mdeproj|\.plc$/.test(f)));
const ui = rd('js/scada/scada_proj_ui.js'), sc = rd('scada.html');
check('S5 scada_proj_ui.js y scada.html: sin «innerHTML =» y sin referencias a /plc/run|stop|reload', !/innerHTML\s*=/.test(ui + sc) && !/\/plc\/(run|stop|reload)/.test(ui + sc));
check('S6 scada_proj_ui.js solo usa el motor si hay simulador contenedor (sin motor en el firmware): el acceso está protegido y no hay fetch al motor', /__PLC_SHELL/.test(ui) && /try \{/.test(ui) && !/fetch\([^)]*sim/.test(ui));
check('S7 el motor no usa eval, new Function, XMLHttpRequest, fetch, localStorage ni document', !/\beval\s*\(|new\s+Function|XMLHttpRequest|\bfetch\s*\(|localStorage|\bdocument\b/.test(rd('simulator/sim_process.js').replace(/\/\*[\s\S]*?\*\//g, '')));
check('S8 el motor no escribe salidas del PLC (sin asignaciones a outputs/pwmValues/plcMode)', !/\boutputs\s*\[[^\]]*\]\s*=[^=]|pwmValues\s*\[[^\]]*\]\s*=[^=]|plcMode\s*=[^=]/.test(rd('simulator/sim_process.js')));
check('S9 plc_sim_scan.js solo invoca afterScan dentro de try/catch y después de plcScan', /plcScan\(\);[\s\S]{0,400}afterScan\(\)/.test(rd('simulator/plc_sim_scan.js')) && /try \{ window\.__simProcessEngine\.afterScan/.test(rd('simulator/plc_sim_scan.js')));
// ── T: estrés y memoria ──
const big = { kind: SP.KIND, version: 1, name: 'grande', params: {}, inputs: { u: 'Y1' }, states: [], elements: [], sensors: [{ id: 's', to: 'AI0', expr: 'x0 * 10' }, { id: 'b', to: 'X1', expr: 'x1 > 3' }], faults: [] };
for (let i = 0; i < 32; i++) { big.states.push({ id: 'x' + i, init: 0, min: -1e6, max: 1e6 }); big.params['p' + i] = i / 10; }
for (let i = 0; i < 32; i++) big.elements.push(i % 4 === 0 ? { type: 'integrator', state: 'x' + i, rate: 'u * p' + i + ' - x' + i + ' * 0.1' } : i % 4 === 1 ? { type: 'lag', state: 'x' + i, target: 'x' + (i - 1), tau: 0.5 } : i % 4 === 2 ? { type: 'ramp', state: 'x' + i, target: 'x' + (i - 1), rate: 3 } : { type: 'delay', state: 'x' + i, source: 'x' + (i - 1), time: 2 });
const vb = SP.validate(big); check('T1 modelo con 32 estados y 32 elementos (todas las primitivas) es válido', vb.ok, vb.errors);
function plant(model) { const S = { inputs: [false, false], analog: [0], outputs: [true, false, false, false], pwmValues: [0, 0, 0, 0], inputOwner: {} }; const e = SP.create({ state: S }); const r = e.load(model); return { S, e, r }; }
{ const P = plant(big); P.e.start(); P.e.setSpeed(100); const t0 = Date.now(); for (let i = 0; i < 2000; i++) P.e.afterScan(); const ms = Date.now() - t0, st = P.e.status();
  check('T2 estrés: 2000 scans a 100× (200 000 pasos, 32 elementos) terminan sin error y en tiempo acotado', st.run === 'running' && st.numericErrors === 0 && st.steps === 200000 && ms < 20000, [st.run, st.steps, ms]);
  global.gc && global.gc(); const h0 = process.memoryUsage().heapUsed; for (let i = 0; i < 4000; i++) P.e.afterScan(); global.gc && global.gc(); const h1 = process.memoryUsage().heapUsed;
  check('T3 memoria: otros 400 000 pasos no hacen crecer el montón de forma sostenida (< 25 MB) — los retardos usan historiales acotados', h1 - h0 < 25e6, (h1 - h0) / 1e6);
  P.e.restart(); check('T4 reiniciar vuelve a cero pasos y estado inicial', P.e.status().steps === 0 && P.e.truth().x0 === 0); }
{ const m = { kind: SP.KIND, version: 1, name: 'div', params: { z: 0 }, inputs: {}, states: [{ id: 'a', init: 1 }, { id: 'b', init: 0 }], elements: [{ type: 'calc', state: 'a', expr: '1 / z' }, { type: 'integrator', state: 'b', rate: '1' }], sensors: [{ id: 's', to: 'AI0', expr: 'a' }], faults: [] };
  const P = plant(m); P.e.start(); for (let i = 0; i < 10; i++) P.e.afterScan(); const st = P.e.status();
  check('T5 división por cero: se conserva el último valor, se cuenta el error y a los 3 pasos el motor se DETIENE en estado «error»', st.run === 'error' && st.numericErrors >= 3 && P.S.analog[0] === 1 && /finito|indefinido/.test(st.lastError), st); }
// ── Z: fuzz de modelos hostiles ──
let seed = 12345; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
const base = JSON.parse(fs.readFileSync(D('examples/integrales/porton.mdeproj.json'), 'utf8')).sections.sim;
const junk = [null, undefined, NaN, Infinity, -1, 1e400, '', 'x'.repeat(300), '__proto__', 'constructor', [], {}, [[]], { a: { b: { c: 1 } } }, true, 'while(1){}', '1/0', '((((((((((1))))))))))'];
let threw = 0, accepted = 0, rejected = 0, loadedBad = 0;
for (let n = 0; n < 600; n++) {
  const m = JSON.parse(JSON.stringify(base)); const muts = 1 + Math.floor(rnd() * 3);
  for (let k = 0; k < muts; k++) { const paths = []; (function w(o, p) { if (o && typeof o === 'object') Object.keys(o).forEach(key => { paths.push(p.concat(key)); w(o[key], p.concat(key)); }); }(m, [])); const pa = paths[Math.floor(rnd() * paths.length)]; if (!pa) continue; let o = m; for (let i = 0; i < pa.length - 1; i++) o = o[pa[i]]; const v = junk[Math.floor(rnd() * junk.length)]; if (v === undefined) delete o[pa[pa.length - 1]]; else o[pa[pa.length - 1]] = v; }
  try { const v = SP.validate(m); if (v.ok) accepted++; else rejected++; const P = plant(m); if (!P.r.ok && P.S.inputOwner.X1) loadedBad++; if (P.r.ok) { P.e.start(); for (let i = 0; i < 20; i++) P.e.afterScan(); } } catch (e) { threw++; }
}
check('Z1 fuzz de 600 modelos mutados: la validación y la carga NUNCA lanzan excepciones', threw === 0, threw);
check('Z2 ninguno de los rechazados deja entradas reclamadas, y hay modelos rechazados y aceptados (el fuzz es efectivo)', loadedBad === 0 && rejected > 50 && accepted > 20, { accepted, rejected, loadedBad });
// ── I: límites del proyecto integral ──
const ex = fs.readFileSync(D('examples/integrales/maquina.mdeproj.json'), 'utf8');
check('I1 el mayor ejemplo integral cabe holgado en el límite de 1 MiB (< 5 %)', Buffer.byteLength(ex) < 0.05 * I.MAX_BYTES, Buffer.byteLength(ex));
['tanque', 'porton', 'cinta', 'semaforo', 'maquina'].forEach(n => { const t = rd('examples/integrales/' + n + '.mdeproj.json'); check('I2 «' + n + '» cabe en el límite de proyecto del ESP32 (192 KiB) con margen (' + Buffer.byteLength(t) + ' B)', Buffer.byteLength(t) < 196608 / 4); });
console.log('\nE9.5 separación/estrés: ' + pass + ' PASS / ' + fail + ' FAIL'); process.exit(fail ? 1 : 0);
