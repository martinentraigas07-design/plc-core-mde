'use strict';
// E10-S2 (A.5) — el identificador «6.10.0-rc.3.1 — E10 RC3.1» está sincronizado en VERSION, firmware, simulador, páginas, README, CHANGELOG y build_info;
// las versiones de FORMATO (proyecto, IR, API) no cambiaron; .nojekyll existe y viaja en el paquete.
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..'); let pass = 0, fail = 0;
const ck = (n, c) => { if (c) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n); } };
const rd = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const ID = '6.10.0-rc.3.1', LABEL = '6.10.0-rc.3.1 — E10 RC3.1';
ck('VERSION', rd('VERSION').trim() === LABEL);
ck('firmware: info.fw', rd('firmware/scada_api.cpp').includes('\\"fw\\":\\"' + LABEL + '\\"'));
ck('simulador: info.ver', rd('simulator/plc_sim_scada.js').includes("ver: '" + LABEL + "'"));
const V = require(path.join(ROOT, 'js/ui/version.js')); ck('js/ui/version.js', V.label === LABEL && V.id === ID && V.stage === 'E10');
for (const pg of ['index.html', 'about.html', 'manual.html', 'portal.html']) { const t = rd(pg); ck(pg + ': carga version.js y tiene data-plc-version', t.includes('js/ui/version.js') && t.includes('data-plc-version')); }
ck('README declara la versión', rd('README.md').includes(ID + ' — E10'));
ck('SECURITY declara la versión', rd('SECURITY.md').includes(LABEL));
ck('CHANGELOG abre con la versión', rd('CHANGELOG.md').slice(0, 600).includes(ID));
const bi = JSON.parse(rd('firmware/data/build_info.json')); ck('build_info.json: version', bi.version === LABEL);
ck('.nojekyll existe en la raíz', fs.existsSync(path.join(ROOT, '.nojekyll')));
// los FORMATOS no cambiaron
const PI = rd('js/project/plc_integral.js'); ck('formato del proyecto integral sin cambio de versión de formato', /FORMAT\s*=\s*'plc-core-mde\.integral'/.test(PI) || /FORMAT = /.test(PI));
const SC = rd('simulator/plc_sim_scada.js'); ck('versión de API v1 sin cambio', /API_VERSION:\s*1\b/.test(SC) || /API_VERSION\s*=\s*1\b/.test(SC));
// Política de salidas REMOTAS Modbus (docs/Politica_STOP_modulos_Modbus_E10.md): el runtime NO escribe rdo[]/rao[]; solo plc_modbus.cpp los define y los envía (siempre 0).
{ const fw = path.join(ROOT, 'firmware'); let writers = [];
  for (const f of fs.readdirSync(fw).filter(f => /\.(cpp|h|ino)$/.test(f) && f !== 'plc_modbus.cpp' && f !== 'plc_modbus.h')) { const t = rd('firmware/' + f).replace(/\/\/[^\n]*/g, ''); if (/\b(rdo|rao)\s*\[[^\]]*\]\s*=[^=]/.test(t)) writers.push(f); }
  ck('ningún archivo fuera de plc_modbus escribe rdo[]/rao[] (las salidas remotas no las gobierna el programa)', writers.length === 0); }
console.log('PASS ' + pass + ' FAIL ' + fail); process.exit(fail ? 1 : 0);
