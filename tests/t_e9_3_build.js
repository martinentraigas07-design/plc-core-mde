'use strict';
// E9.3 — build_web.js --check distingue metadatos del entorno (versión de zlib) de diferencias reales de contenido.
const fs = require('fs'), path = require('path'), os = require('os'), zlib = require('zlib'), crypto = require('crypto'), { spawnSync } = require('child_process');
const R = path.resolve(__dirname, '..'), RD = path.join(R, 'firmware/data'), BW = path.join(R, 'tools/build_web.js');
let pass = 0, fail = 0; const check = (n, ok, d) => { if (ok) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d ? '  -> ' + d : '')); } };
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const run = d => spawnSync('node', [BW, '--check', '--out', d], { encoding: 'utf8' });
function clone() { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-')); for (const n of fs.readdirSync(RD)) fs.copyFileSync(path.join(RD, n), path.join(d, n)); return d; }
const rd = d => JSON.parse(fs.readFileSync(path.join(d, 'build_info.json'), 'utf8')), wr = (d, i) => fs.writeFileSync(path.join(d, 'build_info.json'), JSON.stringify(i, null, 1) + '\n');
// entorno "otra zlib": recomprime con otro nivel (bytes distintos, contenido idéntico), mismo header normalizado, y actualiza lo que build_info declara
function otherZlib(d) { const i = rd(d); i.zlib = '9.9.9-simulada'; let tot = 0;
  for (const e of i.files) { const p = path.join(d, e.name); if (e.encoding === 'gzip') { const z = zlib.gzipSync(zlib.gunzipSync(fs.readFileSync(p)), { level: 5 }); z[4] = z[5] = z[6] = z[7] = 0; z[8] = 2; z[9] = 3; fs.writeFileSync(p, z); e.bytes = z.length; e.storedSha256 = sha(z); } tot += e.bytes; }
  i.totalBytes = i.distributedBytes = tot; wr(d, i); return i; }
let d = clone(); let r = run(d); check('B1 idéntico: --check OK (exit 0)', r.status === 0, r.stdout + r.stderr);
d = clone(); otherZlib(d); r = run(d);
check('B2 otra versión de zlib (bytes .gz y build_info distintos, contenido idéntico) => OK con AVISO', r.status === 0 && /AVISO/.test(r.stdout), r.stdout + r.stderr);
d = clone(); let i = otherZlib(d); i.files[3].originalSha256 = '0'.repeat(64); wr(d, i); r = run(d);
check('B3 otra zlib + hash del ORIGINAL alterado en build_info => FALLA', r.status === 1 && /originalSha256/.test(r.stderr), r.stdout + r.stderr);
d = clone(); i = otherZlib(d); i.files[2].originalBytes += 1; wr(d, i); r = run(d); check('B4 otra zlib + tamaño original alterado => FALLA', r.status === 1, r.stdout);
d = clone(); i = otherZlib(d); i.gzip.level = 1; wr(d, i); r = run(d); check('B5 otra zlib + configuración de gzip alterada => FALLA', r.status === 1, r.stdout);
d = clone(); i = otherZlib(d); const gz = i.files.find(e => e.encoding === 'gzip'); const p = path.join(d, gz.name); const z = zlib.gzipSync(Buffer.from('contenido distinto'), { level: 5 }); fs.writeFileSync(p, z); gz.bytes = z.length; gz.storedSha256 = sha(z); wr(d, i); r = run(d);
check('B6 otra zlib + CONTENIDO de un .gz cambiado (build_info coherente) => FALLA', r.status === 1 && /DIFERENTE/.test(r.stderr), r.stdout + r.stderr);
d = clone(); i = otherZlib(d); i.files.find(e => e.encoding === 'gzip').storedSha256 = 'f'.repeat(64); wr(d, i); r = run(d);
check('B7 otra zlib + build_info declara un hash que no corresponde al .gz del disco => FALLA', r.status === 1 && /no describe/.test(r.stderr), r.stdout + r.stderr);
d = clone(); const g2 = rd(d).files.find(e => e.encoding === 'gzip'); const q = path.join(d, g2.name); const b = fs.readFileSync(q); b[b.length - 9] ^= 1; fs.writeFileSync(q, b); r = run(d);
check('B8 misma zlib + un byte alterado en un .gz => FALLA', r.status === 1, r.stdout);
d = clone(); i = rd(d); i.files[0].crc32 = 'deadbeef'; wr(d, i); r = run(d); check('B9 misma zlib + build_info alterado => FALLA (comparación exacta)', r.status === 1, r.stdout);
d = clone(); fs.writeFileSync(path.join(d, 'sobra.txt'), 'x'); r = run(d); check('B10 archivo sobrante => FALLA', r.status === 1 && /SOBRA/.test(r.stderr));
d = clone(); fs.unlinkSync(path.join(d, fs.readdirSync(d).find(n => n.endsWith('.gz')))); r = run(d); check('B11 archivo faltante => FALLA', r.status === 1 && /FALTA/.test(r.stderr));
console.log(`E9.3 build --check: PASS ${pass} FAIL ${fail}`); process.exit(fail ? 1 : 0);
