'use strict';
// E9.1-B — plc_tags.cpp REAL (C++) compilado en host con ASan+UBSan y shim de SPIFFS con inyección de fallos y cortes de energía.
const { spawnSync } = require('child_process'), path = require('path'), fs = require('fs');
const H = path.join(__dirname, 'hostfw');
const aj = process.env.ARDUINOJSON || path.resolve(__dirname, '../../deps/ArduinoJson/src');
if (!fs.existsSync(aj)) { console.log('FAIL entorno: falta ArduinoJson 6.x (ARDUINOJSON=...)'); process.exit(2); }
const b = spawnSync('sh', [path.join(H, 'build_tags.sh')], { env: Object.assign({}, process.env, { ARDUINOJSON: aj }), encoding: 'utf8' });
if (b.status !== 0) { console.log('FAIL compilación de plc_tags.cpp: ' + (b.stderr || '').slice(0, 400)); process.exit(1); }
const r = spawnSync(path.join(H, 'tags_test'), [], { encoding: 'utf8', env: Object.assign({}, process.env, { ASAN_OPTIONS: 'detect_leaks=0' }) });
(r.stdout || '').split('\n').filter(l => /^(PASS|FAIL) /.test(l)).forEach(l => console.log(l));
if (r.status !== 0 && !/FAIL /.test(r.stdout || '')) console.log('FAIL el ejecutable terminó con error (sanitizer?): ' + (r.stderr || '').split('\n').filter(l => /ERROR|runtime error/.test(l)).slice(0, 2).join(' | '));
process.exit(r.status === 0 ? 0 : 1);
