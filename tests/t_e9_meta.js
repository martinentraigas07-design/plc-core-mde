'use strict';
// E9.1-B — Pruebas de la PROPIA infraestructura de pruebas (pruebas negativas): cada defecto conocido debe ser DETECTADO.
const fs = require('fs'), path = require('path'), os = require('os');
const { spawnSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..'); const T = __dirname;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'meta-'));
let pass = 0, fail = 0;
const check = (n, ok, d) => { if (ok) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d ? '  -> ' + String(d).slice(0, 300) : '')); } };
const sh = (cmd, args, o) => spawnSync(cmd, args, Object.assign({ encoding: 'utf8', cwd: T, maxBuffer: 64 << 20 }, o || {}));
const AJ = process.env.ARDUINOJSON;
if (!AJ) { console.log('FAIL ARDUINOJSON no definido (run_all.sh lo exporta)'); process.exit(1); }

// ── 1. El clasificador de baterías (lib/run_battery.js) ──
const rb = (name, body, env) => { const f = path.join(TMP, name + '.js'); fs.writeFileSync(f, body); const r = sh(process.execPath, ['lib/run_battery.js', f], { env: Object.assign({}, process.env, env || {}) }); return { code: r.status, out: r.stdout }; };
let r = rb('ok', "console.log('PASS a');console.log('PASS b');");
check('clasificador: batería correcta = OK (código 0)', r.code === 0 && /PASS 2 FAIL 0 .*VERDICT OK/.test(r.out), r.out);
r = rb('con_fail', "console.log('PASS a');console.log('FAIL b -> x');");
check('clasificador: una línea FAIL = FAIL (código 1) aunque el proceso salga con 0', r.code === 1 && /VERDICT FAIL/.test(r.out), r.out);
r = rb('caida', "console.log('PASS a');console.log('PASS b');throw new Error('boom');");
check('clasificador: excepción tras imprimir PASS = FAIL (antes pasaba en falso)', r.code === 1 && /VERDICT FAIL/.test(r.out) && /código 1/.test(r.out), r.out);
r = rb('exit_temprano', "console.log('PASS a');process.exit(3);");
check('clasificador: salida anticipada con código ≠ 0 = FAIL', r.code === 1, r.out);
r = rb('vacia', "/* no ejecuta ninguna prueba */");
check('clasificador: batería con 0 pruebas = ERROR de entorno (código 2), nunca OK', r.code === 2 && /VERDICT ERROR/.test(r.out), r.out);
r = rb('colgada', "setInterval(()=>{},1000);", { PLC_TEST_TIMEOUT_S: '1' });
check('clasificador: batería colgada = FAIL por tiempo máximo', r.code === 1 && /tiempo máximo/.test(r.out), r.out);
r = sh(process.execPath, ['lib/run_battery.js', path.join(TMP, 'no_existe.js')]);
check('clasificador: batería inexistente no cuenta como OK', r.status !== 0, r.stdout);

// ── 2. Entorno: dependencias ausentes o inválidas ──
r = sh('sh', ['run_all.sh', '--prep-only'], { env: Object.assign({}, process.env, { ARDUINOJSON: path.join(TMP, 'no_existe'), PLC_TEST_TMP: path.join(TMP, 'envtmp') }) });
check('entorno: ARDUINOJSON inválido => código 2 y mensaje claro (no descarga otra copia en silencio)', r.status === 2 && /ARDUINOJSON=.*no contiene ArduinoJson\.h/.test(r.stderr), r.stderr);
r = sh('sh', ['run_all.sh', '--prep-only'], { env: Object.assign({}, process.env, { PLC_TEST_TMP: path.join(TMP, 'envtmp2') }) });
check('entorno: con dependencias válidas la preparación termina en 0 y usa su propio directorio temporal', r.status === 0 && /TMP=.*envtmp2/.test(r.stdout), r.stdout + r.stderr);

// ── 3. Corpus ausente: debe FALLAR, no omitirse ──
{
  const empty = path.join(TMP, 'sin_corpus'); fs.mkdirSync(empty);
  const e = Object.assign({}, process.env, { TMPDIR: empty, PLC_REQUIRE_CORPUS: '1' });
  const a = sh(process.execPath, ['lib/run_battery.js', 't_persist'], { env: e });
  check('corpus: t_persist sin corpus generado FALLA (código ≠ 0)', a.status !== 0, a.stdout);
  const b = sh(process.execPath, ['t_e7_portable.js'], { env: Object.assign({}, e, { B12_MANUAL_DIR: empty }) });
  check('corpus: t_e7_portable (B12) con generador del manual vacío FALLA explícitamente (no se omite)', /FAIL B12 corpus del manual generado/.test(b.stdout), (b.stdout || '').split('\n').filter(l => /B12/.test(l)).join('|'));
}

// ── 4. Mutantes: la comparación firmware (C++ real) == simulador (JS real) debe detectarlos ──
const H_PROG = { drawflow: { Home: { data: {
  '1': { id: 1, name: 'input1', data: {}, class: 'input1', html: '', typenode: false, inputs: {}, outputs: { output_1: { connections: [{ node: '2', output: 'input_1' }] } }, pos_x: 0, pos_y: 0 },
  '2': { id: 2, name: 'ton', data: { time: 100 }, class: 'ton', html: '', typenode: false, inputs: { input_1: { connections: [] } }, outputs: { output_1: { connections: [{ node: '3', output: 'input_1' }] } }, pos_x: 0, pos_y: 0 },
  '3': { id: 3, name: 'output1', data: {}, class: 'output1', html: '', typenode: false, inputs: { input_1: { connections: [] } }, outputs: {}, pos_x: 0, pos_y: 0 } } } } };
const STEPS = [['in', 0, 1], ['scan', 3], ['print'], ['scan', 8], ['print'], ['scan', 20], ['print']];
const probe = path.join(TMP, 'probe.js');
fs.writeFileSync(probe, `
const H = require(${JSON.stringify(path.join(T, 'harness.js'))});
const prog = ${JSON.stringify(H_PROG)}, steps = ${JSON.stringify(STEPS)};
const f = H.runFirmware(prog, steps, process.env.FWBIN).join('|'), s = H.runSim(prog, steps).join('|');
console.log(JSON.stringify({ f, s, same: f === s }));
`);
const run = (env) => { const q = sh(process.execPath, [probe], { env: Object.assign({}, process.env, env) }); try { return JSON.parse(q.stdout.trim().split('\n').pop()); } catch (e) { return { err: q.stderr || q.stdout }; } };
const base = run({});
check('mutantes (control): el programa TON da el MISMO resultado en firmware y simulador originales', base.same === true && /OUT 1 0 0 0/.test(base.f), JSON.stringify(base));

// 4a. mutante del FIRMWARE: TON dispara 50 ms tarde
{
  const d = path.join(TMP, 'fw_mut'); fs.cpSync(path.join(ROOT, 'firmware'), d, { recursive: true, filter: s => !/firmware[\/\\]data/.test(s) });
  const cpp = path.join(d, 'plc_runtime.cpp'); let src = fs.readFileSync(cpp, 'utf8');
  const before = (src.match(/\(now - n\.timerStart\) >= n\.preset/g) || []).length;
  src = src.replace(/\(now - n\.timerStart\) >= n\.preset/g, '(now - n.timerStart) >= n.preset + 50'); fs.writeFileSync(cpp, src);
  const out = path.join(TMP, 'fwhost_mut');
  const c = sh('g++', ['-std=c++17', '-O1', '-Wno-cpp', '-DARDUINOJSON_ENABLE_ARDUINO_STRING=1', '-DSCADA_COMMANDS_ENABLED=1', '-I', path.join(T, 'hostfw/shim'), '-I', path.join(T, 'hostfw/shim/freertos'), '-I', d, '-I', AJ,
    path.join(T, 'hostfw/driver.cpp'), cpp, path.join(d, 'scada_cmd.cpp'), path.join(d, 'scada_api.cpp'), '-o', out]);
  check('mutante firmware: se aplicó la mutación (≥3 comparaciones de temporizador) y compiló', before >= 3 && c.status === 0, 'ocurrencias=' + before + ' ' + (c.stderr || '').slice(0, 200));
  const m = c.status === 0 ? run({ FWBIN: out }) : {};
  check('mutante firmware: la comparación FW == SIM LO DETECTA (same=false) y el simulador original sigue dando OUT 1', m.same === false && /OUT 1 0 0 0/.test(m.s || ''), JSON.stringify(m));
}
// 4b. mutante del SIMULADOR: el contador/temporizador del simulador cambia de comparador
{
  const d = path.join(TMP, 'repo_mut'); fs.mkdirSync(d); fs.cpSync(path.join(ROOT, 'simulator'), path.join(d, 'simulator'), { recursive: true });
  const js = path.join(d, 'simulator/plc_sim_runtime.js'); let src = fs.readFileSync(js, 'utf8');
  const before = (src.match(/\(now - n\.timerStart\) >= n\.preset/g) || []).length;
  src = src.replace(/\(now - n\.timerStart\) >= n\.preset/g, '(now - n.timerStart) >= n.preset + 50'); fs.writeFileSync(js, src);
  check('mutante simulador: se aplicó la mutación (≥3 comparaciones)', before >= 3, before);
  const m = run({ REPO: d });
  check('mutante simulador: la comparación FW == SIM LO DETECTA (same=false)', m.same === false && /OUT 1 0 0 0/.test(m.f || ''), JSON.stringify(m));
}

// ── 5. El defecto original de E9.1 (desborde de snprintf en tagsToJSON) debe ser detectado por ASan ──
{
  const src = path.join(T, 'negative/E9_1_original'), out = path.join(TMP, 'tags_old');
  const c = sh('g++', ['-std=c++17', '-g', '-O1', '-fsanitize=address,undefined', '-DARDUINOJSON_ENABLE_ARDUINO_STRING=1', '-I', src, '-I', path.join(T, 'hostfw/shim'), '-I', AJ,
    path.join(src, 'overflow_probe.cpp'), path.join(src, 'plc_tags.cpp'), '-o', out]);
  check('E9.1 original: el probe compila contra el plc_tags.cpp de E9.1', c.status === 0, c.stderr);
  const run1 = c.status === 0 ? sh(out, []) : { status: 0, stderr: '' };
  check('E9.1 original: ASan DETECTA el desborde de buffer (código ≠ 0 y reporte AddressSanitizer)', run1.status !== 0 && /AddressSanitizer: .*overflow/.test(run1.stderr || ''), (run1.stderr || '').split('\n')[1]);
  const r2 = sh(path.join(T, 'hostfw/tags_test'), []);
  check('E9.1-B: el plc_tags.cpp actual pasa las mismas condiciones (82+ comprobaciones, ASan limpio)', r2.status === 0 && /^FAIL/m.test(r2.stdout) === false && (r2.stdout.match(/^PASS/gm) || []).length >= 80, (r2.stdout || '').slice(-200) + (r2.stderr || '').slice(0, 200));
}

console.log(`\nE9.1-B meta: PASS ${pass} FAIL ${fail}`);
try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
process.exit(fail ? 1 : 0);
