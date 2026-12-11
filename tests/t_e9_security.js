'use strict';
// E9.1-B — seguridad de los endpoints de control (heredados) y de la operación remota.
// Comprueba: (1) el firmware (.ino) ya no registra GET para /plc/*, exige POST + X-PLC-Action y recoge la cabecera;
// (2) el simulador responde 405 a GET / POST sin cabecera y no cambia el modo; (3) ninguna página ni cliente usa GET;
// (4) la operación remota está deshabilitada de fábrica (firmware y simulador); (5) la API SCADA no usa /plc/*.
const fs = require('fs'), path = require('path');
const L = require('./portable_lib'); const { bootPage, tick } = L;
const R = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
let pass = 0, fail = 0;
const check = (n, ok, d) => { if (ok) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d ? '  -> ' + d : '')); } };

// 1. firmware: análisis del texto fuente (no sustituye la compilación; verifica la intención)
const ino = R('firmware/PLC_CORE_MDE.ino');
check('S1 .ino: ningún server.on("/plc/…", HTTP_GET …) queda registrado', !/server\.on\("\/plc\/[a-z]+",\s*HTTP_GET/.test(ino));
check('S2 .ino: los tres /plc/* exigen método POST y cabecera X-PLC-Action: 1 (405 si no)', /legacyOk/.test(ino) && /server\.method\(\) != HTTP_POST/.test(ino) && /X-PLC-Action"\) != "1"/.test(ino) && /send\(405/.test(ino));
check('S3 .ino (E10: radioHook): collectHeaders(X-PLC-Action, Cookie…) antes de server.begin() (sin esto header() devuelve vacío y todo se rechaza)', /hk\[\]\s*=\s*\{[^}]*"X-PLC-Action"[^}]*"Cookie"[^}]*\}\s*;[^\n]*\n\s*server\.collectHeaders\(hk, 5\)[^\n]*\n\s*server\.begin\(\)/.test(ino));
check('S4 .ino: plcRun/plcStop/plcReload solo se invocan dentro de los manejadores protegidos', (ino.match(/\bplc(Run|Stop|Reload)\(\)/g) || []).length >= 3 && !/server\.on\([^)]*\)\s*,\s*HTTP_GET[^\n]*plc(Run|Stop|Reload)\(/.test(ino));
const cfg = R('firmware/scada_config.h');
check('S5 firmware: SCADA_COMMANDS_ENABLED vale 0 por defecto', /#define SCADA_COMMANDS_ENABLED\s+0\b/.test(cfg));
check('S6 firmware: el PIN por defecto está marcado como de PRUEBA y genera #warning si se habilita', /PIN de PRUEBA/.test(cfg) && /#warning/.test(cfg));

// 2/3. clientes: ninguna página usa GET para /plc/*
const html = ['index.html', 'program.html', 'monitor.html', 'ladder.html', 'scada.html', 'simulador.html'].map(f => R(f)).join('\n') + R('js/api/plc_api.js');
const bad = (html.match(/fetch\(\s*['"]\/plc\/(run|stop|reload)['"]\s*\)/g) || []);
check('S7 ninguna página ni plc_api.js llama a /plc/* con GET (fetch sin opciones)', bad.length === 0, bad.join(','));
check('S8 los clientes envían method POST + X-PLC-Action', /_ENG = \{ method:'POST', headers:\{'X-PLC-Action':'1'\} \}/.test(R('js/api/plc_api.js')) && (R('program.html').match(/X-PLC-Action/g) || []).length >= 3);
const scadaJs = ['js/scada/scada_api.js', 'js/scada/scada_link.js', 'js/scada/scada_core.js', 'scada.html'].map(R).join('\n');
check('S9 la API/UI SCADA nunca usa /plc/run|stop|reload (no hay camino SCADA que eluda lease/PIN)', !/\/plc\/(run|stop|reload)/.test(scadaJs));

(async () => {
  // 4. simulador real en jsdom
  const S = await bootPage('program.html', 'sim'); const w = S.w; await tick(800);
  const SST = w.eval('SimState'), PM = w.eval('PLC_MODE'), SIM = w.eval('ScadaSim');
  const f = (u, o) => w.fetch(u, o).then(async r => ({ s: r.status, t: await r.text() }));
  const m0 = SST.plcMode;
  let r = await f('/plc/stop');
  check('S10 sim: GET /plc/stop → 405 y el modo NO cambia', r.s === 405 && SST.plcMode === m0, r.s + ' ' + SST.plcMode);
  r = await f('/plc/stop', { method: 'POST' });
  check('S11 sim: POST /plc/stop sin cabecera → 405 y el modo NO cambia', r.s === 405 && SST.plcMode === m0, r.s);
  r = await f('/plc/stop', { method: 'POST', headers: { 'X-PLC-Action': '0' } });
  check('S12 sim: cabecera con valor distinto de "1" → 405', r.s === 405, r.s);
  r = await f('/plc/run', { method: 'POST', headers: { 'X-PLC-Action': '1' } });
  check('S13 sim: POST /plc/run con cabecera correcta → 200 RUN', r.s === 200 && /RUN/.test(r.t), r.s + r.t);
  for (const g of ['/plc/run', '/plc/reload']) { r = await f(g); check('S14 sim: GET ' + g + ' → 405', r.s === 405, r.s); }
  r = await f('/plc/stop', { method: 'POST', headers: { 'X-PLC-Action': '1' } });
  check('S15 sim: POST /plc/stop correcto → 200 y el PLC pasa a STOP', r.s === 200 && SST.plcMode === PM.STOP, r.s + ' ' + SST.plcMode);
  // 5. operación remota deshabilitada de fábrica: arm rechazado con "disabled"
  SST.plcMode = PM.RUN;
  const a = await f('/api/v1/arm', { method: 'POST', body: JSON.stringify({ pin: '0000' }) });
  check('S16 sim: arm con PIN 0000 y operación remota deshabilitada → rechazado "disabled"', /disabled/.test(a.t) && SIM.CFG.COMMANDS_ENABLED === false, a.t);
  const sn = await f('/api/v1/snapshot');
  check('S17 sim: la lectura (snapshot) sigue disponible con la operación deshabilitada', sn.s === 200 && /"vc"/.test(sn.t), sn.s);
  console.log(`E9 seguridad: PASS ${pass} FAIL ${fail}`); process.exit(fail ? 1 : 0);
})().catch(e => { console.log('FAIL excepción ' + e.stack); process.exit(1); });
