'use strict';
// Ejecuta UNA batería de pruebas como proceso hijo y la clasifica. Lo usa run_all.sh y lo prueban las pruebas negativas (t_meta.js).
//   node lib/run_battery.js <ruta/al/script.js>     (la ruta es relativa a tests/ salvo que sea absoluta; el sufijo .js es opcional)
// Salida (una línea): "<nombre> PASS <n> FAIL <m> STATUS <código> VERDICT <OK|FAIL|ERROR> [motivo]"
// Código de salida: 0 = OK, 1 = FAIL (hubo fallos o el proceso terminó con error), 2 = ERROR de entorno (0 pruebas ejecutadas).
// Reglas (cada una es una forma real de "pasar en falso" que se cerró):
//   · el código de salida del proceso cuenta: una batería que muere por excepción tras imprimir PASS NO es un éxito;
//   · 0 pruebas = ERROR (falta de dependencias/corpus), nunca éxito;
//   · cualquier línea FAIL = FAIL aunque el proceso salga con 0;
//   · tiempo máximo por batería (PLC_TEST_TIMEOUT_S, 600 s por defecto): colgarse es FAIL.
const { spawnSync } = require('child_process'), path = require('path'), fs = require('fs');
const arg = process.argv[2]; const extra = process.argv.slice(3);   // E10-S2: argumentos extra (p. ej. directorio de capturas de las baterías de navegador)
if (!arg) { console.log('uso: run_battery.js <script>'); process.exit(2); }
let file = path.isAbsolute(arg) ? arg : path.join(__dirname, '..', arg);
if (!fs.existsSync(file) && fs.existsSync(file + '.js')) file += '.js';
const isPy = /\.py$/.test(file);   // E10-S2: las baterías de navegador (Python/Playwright) se clasifican con las MISMAS reglas que las de Node
const name = path.basename(arg).replace(/\.(js|py)$/, '');
const r = spawnSync(isPy ? 'python3' : process.execPath, isPy ? ['-I', file].concat(extra) : [file].concat(extra), { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, timeout: (+process.env.PLC_TEST_TIMEOUT_S || (isPy ? 1500 : 600)) * 1000, cwd: path.join(__dirname, '..') });
const out = (r.stdout || '') + (r.stderr || '');
let pass = (out.match(/^PASS\b/gm) || []).length, fail = (out.match(/^FAIL\b/gm) || []).length;
// resumen final explícito ("PASS n FAIL m" / "... PASS n FAIL m"): si existe y no coincide con las líneas, prevalece el MAYOR de los FAIL y se exige coherencia
const sm = /(?:^|\n)[^\n]*?PASS (\d+) FAIL (\d+)\s*(?:\n|$)/g; let last, mm; while ((mm = sm.exec(out))) last = mm; const summaryFail = last ? +last[2] : 0; if (summaryFail > fail) fail = summaryFail;
// t_ladder imprime un resumen propio "passed= N failed= M" en lugar de líneas PASS/FAIL
const m = /passed=\s*(\d+)\s+failed=\s*(\d+)/.exec(out); if (m && pass === 0 && fail === 0) { pass = +m[1]; fail = +m[2]; }
let verdict = 'OK', why = '';
if (r.error && r.error.code === 'ETIMEDOUT') { verdict = 'FAIL'; why = 'tiempo máximo excedido'; }
else if (r.error && r.error.code === 'ENOENT') { verdict = 'ERROR'; why = 'intérprete no disponible: ' + r.error.message; }
else if (r.error) { verdict = 'ERROR'; why = 'no se pudo ejecutar: ' + r.error.message; }
else if (fail > 0) { verdict = 'FAIL'; why = fail + ' prueba(s) fallida(s)'; }
else if (r.status === 2 && pass === 0) { verdict = 'ERROR'; why = 'entorno incompleto (código 2): ' + out.trim().split('\n').slice(0, 1).join(' ').slice(0, 200); }
else if (r.status !== 0) { verdict = 'FAIL'; why = 'el proceso terminó con código ' + r.status + ' (excepción o salida anticipada): ' + out.trim().split('\n').slice(-2).join(' ⏎ ').slice(0, 200); }
else if (pass === 0) { verdict = 'ERROR'; why = '0 pruebas ejecutadas (¿falta jsdom, un corpus o una dependencia?): ' + out.trim().split('\n').slice(-2).join(' ⏎ ').slice(0, 200); }
console.log(`${name} PASS ${pass} FAIL ${fail} STATUS ${r.status === null ? 'null' : r.status} VERDICT ${verdict}${why ? ' ' + why : ''}`);
if (process.env.PLC_TEST_VERBOSE === '1' || verdict !== 'OK') { const bad = out.split('\n').filter(l => /^FAIL\b/.test(l)).slice(0, 8); if (bad.length) console.log(bad.map(l => '    ' + l.slice(0, 220)).join('\n')); }
process.exit(verdict === 'OK' ? 0 : verdict === 'ERROR' ? 2 : 1);
