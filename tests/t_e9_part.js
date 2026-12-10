'use strict';
// E9.1 — particiones: tabla propia válida, el verificador detecta errores, y la web cabe con reserva para proyectos.
const fs = require('fs'), path = require('path');
const R = process.env.REPO || path.resolve(__dirname, '..');
const P = require(path.join(R, 'tools/check_partitions.js'));
let pass = 0, fail = 0;
const check = (n, ok, d) => { if (ok) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d ? '  -> ' + d : '')); } };
const FLASH = 4 * 1024 * 1024;
const mine = P.parse(fs.readFileSync(path.join(R, 'firmware/partitions.csv'), 'utf8')), r = P.check(mine, FLASH);
check('partitions.csv propia: sin errores', r.errs.length === 0, r.errs.join('; '));
check('está junto al sketch (la usa el IDE automáticamente)', fs.existsSync(path.join(R, 'firmware/partitions.csv')) && fs.existsSync(path.join(R, 'firmware/PLC_CORE_MDE.ino')));
check('sin OTA, app factory, una sola spiffs', !r.hasOta && mine.filter(p => p.sub === 'factory').length === 1 && mine.filter(p => p.sub === 'spiffs').length === 1);
const get = n => mine.find(p => p.name === n);
check('SPIFFS 0x1C0000 + 0x230000 = 2.293.760 B; termina donde empieza coredump', get('spiffs').off === 0x1C0000 && get('spiffs').size === 2293760 && get('spiffs').off + get('spiffs').size === get('coredump').off);
check('toda la flash de 4 MB queda asignada (0 B libres, sin huecos)', r.freeTail === 0 && mine.slice().sort((a, b) => a.off - b.off).every((p, i, a) => i === 0 || p.off === a[i - 1].off + a[i - 1].size || p.name === 'app0'));
// tablas oficiales 2.0.17 (copiadas de arduino-esp32/tools/partitions) deben pasar el mismo verificador
const OFFICIAL = {
  default: 'nvs,data,nvs,0x9000,0x5000,\notadata,data,ota,0xe000,0x2000,\napp0,app,ota_0,0x10000,0x140000,\napp1,app,ota_1,0x150000,0x140000,\nspiffs,data,spiffs,0x290000,0x160000,\ncoredump,data,coredump,0x3F0000,0x10000,',
  no_ota: 'nvs,data,nvs,0x9000,0x5000,\notadata,data,ota,0xe000,0x2000,\napp0,app,ota_0,0x10000,0x200000,\nspiffs,data,spiffs,0x210000,0x1E0000,\ncoredump,data,coredump,0x3F0000,0x10000,',
  min_spiffs: 'nvs,data,nvs,0x9000,0x5000,\notadata,data,ota,0xe000,0x2000,\napp0,app,ota_0,0x10000,0x1E0000,\napp1,app,ota_1,0x1F0000,0x1E0000,\nspiffs,data,spiffs,0x3D0000,0x20000,\ncoredump,data,coredump,0x3F0000,0x10000,'
};
Object.keys(OFFICIAL).forEach(k => { const rr = P.check(P.parse(OFFICIAL[k]), FLASH); check(`verificador acepta la tabla oficial ${k}`, rr.errs.length === 0, rr.errs.join(';')); });
check('SPIFFS de la tabla default = 0x160000 (no 0x170000)', P.parse(OFFICIAL.default).find(p => p.sub === 'spiffs').size === 0x160000);
// el verificador detecta errores
const bad = (csv, re) => { const e = P.check(P.parse(csv), FLASH).errs.join('|'); return re.test(e); };
check('detecta solape', bad('nvs,data,nvs,0x9000,0x5000,\napp0,app,factory,0x10000,0x200000,\nspiffs,data,spiffs,0x100000,0x100000,', /solape/));
check('detecta app sin alinear a 64 KB', bad('nvs,data,nvs,0x9000,0x5000,\napp0,app,factory,0x11000,0x100000,\nspiffs,data,spiffs,0x200000,0x100000,', /64 KB/));
check('detecta exceso de flash', bad('nvs,data,nvs,0x9000,0x5000,\napp0,app,factory,0x10000,0x200000,\nspiffs,data,spiffs,0x210000,0x300000,', /excede/));
check('detecta ota_* sin otadata', bad('nvs,data,nvs,0x9000,0x5000,\napp0,app,ota_0,0x10000,0x100000,\nspiffs,data,spiffs,0x110000,0x100000,', /otadata/));
check('detecta pisar el bootloader', bad('nvs,data,nvs,0x4000,0x5000,\napp0,app,factory,0x10000,0x100000,\nspiffs,data,spiffs,0x110000,0x100000,', /0x9000/));
check('detecta sin SPIFFS', bad('nvs,data,nvs,0x9000,0x5000,\napp0,app,factory,0x10000,0x100000,', /spiffs/));
// la web cabe, con reserva
const info = JSON.parse(fs.readFileSync(path.join(R, "firmware/data/build_info.json"), "utf8"));
const sp = get('spiffs').size, est = info.estimatedSpiffsBytes;
check('web estimada ≤ 40 % de la SPIFFS E9', est <= 0.4 * sp, `${est} / ${sp} = ${(100 * est / sp).toFixed(1)} %`);
check('quedan ≥ 768 KiB utilizables para proyectos y trends (SPIFFS ≤ 75 % de uso recomendado)', 0.75 * sp - est >= 768 * 1024, `${0.75 * sp - est} B`);
check('en el esquema por defecto también cabe (≤ 70 %), pero con menos reserva', est <= 0.7 * 0x160000);
console.log(`\n${pass} PASS, ${fail} FAIL`); process.exit(fail ? 1 : 0);
