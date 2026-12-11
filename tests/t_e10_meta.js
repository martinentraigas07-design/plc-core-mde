'use strict';
// E10-S2 (A.3) — Pruebas NEGATIVAS del sistema de validación: el ejecutor debe rechazar las formas de «pasar en falso» que la auditoría detectó.
// Se ejecutan scripts falsos (Python y Node) con run_battery.js y se comprueba el veredicto. No reduce la exigencia: la endurece.
const { spawnSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
let pass = 0, fail = 0; const check = (n, c, d) => { if (c) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d ? '  -> ' + d : '')); } };
const tmp = fs.mkdtempSync(path.join(process.env.PLC_TEST_TMP || os.tmpdir(), 'meta10-'));
const mk = (n, body) => { const f = path.join(tmp, n); fs.writeFileSync(f, body); return f; };
const run = (f, env) => { const r = spawnSync(process.execPath, [path.join(__dirname, 'lib/run_battery.js'), f], { encoding: 'utf8', env: Object.assign({}, process.env, env || {}) }); return { rc: r.status, out: r.stdout }; };
// 1) Python: imprime FAIL pero termina con código 0 (el defecto de los 4 scripts de la auditoría) ⇒ FAIL
let r = run(mk('a.py', "print('PASS x')\nprint('FAIL y -> d')\nprint('PASS 1 FAIL 1')\n"));
check('py: líneas FAIL con código 0 ⇒ rechazada (FAIL)', r.rc === 1 && /VERDICT FAIL/.test(r.out), r.out);
// 2) Python: el resumen final dice FAIL>0 aunque no haya línea FAIL suelta
r = run(mk('b.py', "print('PASS x')\nprint('PASS 1 FAIL 2')\n"));
check('py: resumen «FAIL 2» con código 0 ⇒ rechazada', r.rc === 1 && /VERDICT FAIL/.test(r.out), r.out);
// 3) Python: 0 pruebas ⇒ ERROR (no éxito)
r = run(mk('c.py', "print('hola')\n"));
check('py: 0 pruebas ejecutadas ⇒ ERROR (no aprobada)', r.rc === 2 && /VERDICT ERROR/.test(r.out), r.out);
// 4) Python: excepción tras PASS ⇒ FAIL
r = run(mk('d.py', "print('PASS x')\nraise SystemExit(3)\n"));
check('py: terminar con código ≠ 0 tras PASS ⇒ FAIL', r.rc === 1, r.out);
// 5) Python: bloqueo ⇒ FAIL por tiempo
r = run(mk('e.py', "import time\nprint('PASS x')\ntime.sleep(30)\n"), { PLC_TEST_TIMEOUT_S: '2' });
check('py: bloqueo (tiempo máximo) ⇒ FAIL', r.rc === 1 && /tiempo máximo/.test(r.out), r.out);
// 6) Python: aprobada de verdad
r = run(mk('f.py', "print('PASS x')\nprint('PASS 1 FAIL 0')\n"));
check('py: PASS con FAIL 0 y código 0 ⇒ OK', r.rc === 0 && /VERDICT OK/.test(r.out), r.out);
// 7) Python: entorno incompleto (código 2, sin pruebas) ⇒ ERROR, nunca OK
r = run(mk('g.py', "import sys\nprint('falta Chromium')\nsys.exit(2)\n"));
check('py: entorno incompleto (código 2) ⇒ ERROR', r.rc === 2, r.out);
// 8) Node: omitida/sin pruebas ⇒ ERROR
r = run(mk('h.js', "console.log('nada');\n"));
check('node: 0 pruebas ⇒ ERROR', r.rc === 2, r.out);
// 9) los cuatro scripts señalados por la auditoría propagan t.done()
for (const f of ['t_e9_6_examples_ui', 't_e9_6_manager_ui', 't_e9_6_model_editor_ui', 't_e9_6_ui_audit']) {
  const src = fs.readFileSync(path.join(__dirname, 'browser', f + '.py'), 'utf8').trim().split('\n').pop();
  check(`${f}.py propaga el código de t.done() (sys.exit)`, /^sys\.exit\(\s*t\.done\(\)\s*\)$/.test(src), src);
}
// 10) ningún script de navegador descarta t.done()
const bad = fs.readdirSync(path.join(__dirname, 'browser')).filter(f => f.endsWith('.py')).filter(f => /^\s*t\.done\(\)\s*$/m.test(fs.readFileSync(path.join(__dirname, 'browser', f), 'utf8')));
check('ningún script de navegador llama t.done() descartando su valor', bad.length === 0, bad.join(','));
// 11) run_all clasifica TODAS las baterías de navegador con run_battery.js
const ra = fs.readFileSync(path.join(__dirname, 'run_all.sh'), 'utf8');
check('run_all.sh clasifica las baterías de navegador con lib/run_battery.js', /run_battery\.js "browser\//.test(ra));
// 12) run_hostino rechaza veredicto 0 con líneas de falla
const rh = fs.readFileSync(path.join(__dirname, 'hostino/run_hostino.sh'), 'utf8');
check('run_hostino.sh rechaza un proceso con código 0 que imprimió fallas', /imprimió fallas/.test(rh));
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`RESULTADO t_e10_meta: ${pass} PASS, ${fail} FAIL`); process.exit(fail ? 1 : 0);
