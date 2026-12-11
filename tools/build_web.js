#!/usr/bin/env node
'use strict';
/* PLC-CORE-MDE — Construcción reproducible de firmware/data/ (interfaz que sirve el ESP32)
 *
 *   node tools/build_web.js            genera firmware/data/ desde las páginas de la raíz
 *   node tools/build_web.js --check    no escribe: falla (exit 1) si firmware/data/ no coincide con lo que generaría
 *   node tools/build_web.js --out DIR  genera en otro directorio
 *   node tools/build_web.js --no-gzip  genera todo SIN comprimir (para comparar tamaños y para clientes de prueba)
 *
 * Fuente de verdad: las páginas HTML de la raíz, js/, style.css, etc. (la misma base que usa la versión web/simulador).
 * Transformaciones para el ESP32 (todas verificadas por tests/t_e7_web.js):
 *   1. se quitan los <script src="simulator/..."> (el simulador intercepta fetch y no debe correr en el PLC real);
 *   2. después de plc_api.js se inyecta plc_api_esp.js (arma /api/memory desde /status + /nodes: el firmware no la implementa);
 *   3. se aplanan las rutas (SPIFFS no tiene directorios y limita el nombre completo a 31 caracteres);
 *   4. se eliminan los @import de Google Fonts (sin Internet; las fuentes caen a sans-serif / monospace);
 *   5. solo se copian los recursos referenciados por las páginas (+ LICENSE.txt, enlazado desde manual.html).
 *   6. (E9.2-B) HTML/CSS/JS/JSON/TXT/SVG ≥ 512 B se distribuyen como NOMBRE.gz (gzip nivel 9 con zlib de Node, cabecera normalizada: mtime 0,
 *      XFL 2, OS 3) SOLO si ahorran ≥ 15 % y el nombre .gz cabe en SPIFFS. Nunca se guardan las dos versiones. El firmware (handleFile) sirve el
 *      .gz tal cual, con Content-Encoding: gzip, sin descomprimir. Cada .gz se verifica aquí: descomprimido == contenido original, byte a byte.
 *      Las fuentes de la raíz NO cambian (GitHub Pages / simulador siguen sirviéndolas sin comprimir).
 * No hay marcas de tiempo: la salida es idéntica en cada ejecución (con la misma versión de zlib; si cambia, --check exige equivalencia exacta del
 * contenido descomprimido y avisa de que los bytes comprimidos pueden diferir).
 */
const fs = require('fs'), path = require('path'), crypto = require('crypto'), zlib = require('zlib');
const ROOT = path.resolve(__dirname, '..');
const PAGES = ['index.html', 'program.html', 'ladder.html', 'monitor.html', 'scada.html', 'manual.html', 'about.html', 'portal.html', 'hmi.html', 'config.html', 'wifi.html'];   // E10-S2: portal (/), HMI de operación (/hmi), Ingeniería (/config), WiFi y seguridad
const ROUTES = ['hmi', 'config'];                    // E10-S2: rutas que el firmware resuelve a hmi.html / config.html (no son archivos)
const EXTRA = ['LICENSE.txt'];                       // referenciado desde manual.html ("Ver licencia completa")
const INJECT_AFTER = { 'js/api/plc_api.js': 'js/api/plc_api_esp.js' };
const MAX_NAME = 31;                                  // SPIFFS (arduino-esp32): CONFIG_SPIFFS_OBJ_NAME_LEN = 32 incluyendo el '\0'
// Particiones SPIFFS (verificado en arduino-esp32 2.0.17, tools/partitions/default.csv y no_ota.csv):
//   default (OTA)  : 0x160000 = 1.441.792 B   (E8 supuso 0x170000: era incorrecto)
//   E9 (partitions.csv propia, sin OTA): 0x230000 = 2.293.760 B
const SPIFFS_BUDGET_DEFAULT = 1441792;
const SPIFFS_BUDGET_E9 = 2293760;
const args = process.argv.slice(2);
const CHECK = args.includes('--check');
const outDir = args.includes('--out') ? path.resolve(args[args.indexOf('--out') + 1]) : path.join(ROOT, 'firmware', 'data');

const read = f => fs.readFileSync(path.join(ROOT, f));
const flat = rel => '/' === rel[0] ? rel : path.posix.basename(rel);
const errors = [];
const files = new Map();                              // nombre plano -> {buf, from}
function put(name, buf, from) {
  if (name.length + 1 > MAX_NAME) errors.push(`nombre demasiado largo para SPIFFS (${name.length + 1} > ${MAX_NAME}): /${name}`);
  if (files.has(name) && files.get(name).from !== from) errors.push(`colisión de nombres planos: ${name} <- ${files.get(name).from} y ${from}`);
  files.set(name, { buf, from });
}
function stripFonts(txt) { return txt.replace(/@import\s+url\(\s*['"]?https?:\/\/[^)]*\)\s*;?[ \t]*\r?\n?/g, ''); }
const localRef = u => u && !/^(https?:|mailto:|data:|javascript:|#|\/\/|\/)/.test(u);
const seen = new Set();
function addAsset(rel, via) {
  rel = rel.replace(/^\.\//, '');
  const name = flat(rel);
  if (seen.has(rel)) return name;
  seen.add(rel);
  if (!fs.existsSync(path.join(ROOT, rel))) { errors.push(`recurso inexistente: ${rel} (referenciado desde ${via})`); return name; }
  if (/\.css$/.test(rel)) put(name, Buffer.from(stripFonts(read(rel).toString('utf8'))), rel);
  else put(name, read(rel), rel);
  return name;
}
function transformPage(page) {
  let h = read(page).toString('utf8');
  // 1. simulador fuera (y el comentario que lo rodea)
  h = h.replace(/[ \t]*<script\s+src="simulator\/[^"]*"><\/script>[ \t]*\r?\n/g, '');
  h = h.replace(/[ \t]*<!--\s*[═=─\s]*SIMULADOR PLC-CORE-MDE[^>]*-->[ \t]*\r?\n/g, '');
  h = h.replace(/[ \t]*<!--\s*═{6,}\s*-->[ \t]*\r?\n(?=\s*<script)/g, '');
  // 4. fuentes externas
  h = stripFonts(h);
  // 2. adaptador ESP
  for (const [after, inj] of Object.entries(INJECT_AFTER)) {
    const tag = `<script src="${after}"></script>`;
    if (h.includes(tag)) h = h.replace(tag, tag + `\n<script src="${inj}"></script>`);
  }
  // 3/5. recursos referenciados -> planos
  h = h.replace(/\b(src|href)="([^"#?]+)((?:[?#][^"]*)?)"/g, (m, attr, u, rest) => {
    if (!localRef(u)) return m;
    if (PAGES.includes(u) || ROUTES.includes(u)) return m;   // enlaces entre páginas (ya planas) y rutas limpias del firmware (/hmi, /config)
    return `${attr}="${addAsset(u, page)}${rest}"`;
  });
  // inline <style>: url() locales
  return h;
}
for (const p of PAGES) { if (!fs.existsSync(path.join(ROOT, p))) { errors.push('falta la página ' + p); continue; } put(p, Buffer.from(transformPage(p)), p); }
for (const e of EXTRA) addAsset(e, 'EXTRA');
if (!PAGES.every(p => files.has(p))) errors.push('páginas incompletas');
// ── verificación interna de la salida ──────────────────────────────────
const sortedSrc = [...files.keys()].sort();
for (const n of sortedSrc) {
  if (!/\.(html|css|js)$/.test(n) && n !== 'LICENSE.txt') continue;
  const t = files.get(n).buf.toString('utf8');
  if (/\.html$/.test(n)) {
    for (const m of t.replace(/data:[^"')]+/g, '').matchAll(/\b(?:src|href)="([^"#?]+)/g)) {
      if (localRef(m[1]) && !ROUTES.includes(m[1]) && !files.has(m[1])) errors.push(`${n}: referencia rota tras aplanar: ${m[1]}`);
      if (/^simulator\//.test(m[1])) errors.push(`${n}: todavía referencia el simulador`);
    }
  }
}
// ── Distribución (E9.2-B): gzip selectivo, verificado ─────────────────────────────────────────
const NO_GZIP = args.includes('--no-gzip');
const GZ_RE = /\.(html|css|js|json|txt|svg)$/, GZ_MIN = 512, GZ_MAX_RATIO = 0.85;
function sha(b, n) { const h = crypto.createHash('sha256').update(b).digest('hex'); return n ? h.slice(0, n) : h; }
function crc32(b) { let c, crc = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) { c = (crc ^ b[i]) & 0xFF; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xEDB88320 : c >>> 1; crc = (crc >>> 8) ^ c; } return (crc ^ 0xFFFFFFFF) >>> 0; }
function gz(buf) {                                   // determinista: nivel 9, memLevel 9, cabecera normalizada
  const z = zlib.gzipSync(buf, { level: 9, memLevel: 9 });
  z[4] = z[5] = z[6] = z[7] = 0; z[8] = 2; z[9] = 3;   // mtime 0, XFL "máxima compresión", OS Unix (zlib pone el SO de la plataforma)
  return z;
}
const sorted = [...files.keys()].sort();
const dist = new Map();                              // nombre almacenado en SPIFFS -> {buf, serve, enc, orig, from}
for (const n of sorted) {
  const f = files.get(n); let stored = n, buf = f.buf, enc = 'identity';
  if (!NO_GZIP && GZ_RE.test(n) && f.buf.length >= GZ_MIN) {
    const z = gz(f.buf);
    if (z.length <= f.buf.length * GZ_MAX_RATIO && (n + '.gz').length + 1 <= MAX_NAME) { stored = n + '.gz'; buf = z; enc = 'gzip'; }
    else if (z.length <= f.buf.length * GZ_MAX_RATIO) errors.push(`nombre .gz demasiado largo para SPIFFS: /${n}.gz`);
  }
  if (enc === 'gzip') {                              // equivalencia exacta con el original (si falla no se entrega nada)
    if (!zlib.gunzipSync(buf).equals(f.buf)) errors.push(`gzip no equivalente al original: ${n}`);
    if (buf.readUInt32LE(buf.length - 8) !== crc32(f.buf) || buf.readUInt32LE(buf.length - 4) !== (f.buf.length >>> 0)) errors.push(`trailer gzip inconsistente: ${n}`);
  }
  dist.set(stored, { buf, serve: n, enc, orig: f.buf, from: f.from });
}
// ── informe ────────────────────────────────────────────────────────────
function spiffsFootprint(n) {                         // estimación: páginas de 256 B con ~251 B útiles + cabecera/índice por archivo
  const pages = Math.ceil(n / 251) + 2; return pages * 256;
}
let srcTotal = 0, total = 0, foot = 0, nGz = 0;
const info = { generator: 'tools/build_web.js', version: fs.readFileSync(path.join(ROOT, 'VERSION'), 'utf8').trim(), format: 2, zlib: process.versions.zlib, gzip: NO_GZIP ? null : { level: 9, memLevel: 9, minBytes: GZ_MIN, maxRatio: GZ_MAX_RATIO, header: 'mtime 0, XFL 2, OS 3' }, maxNameWithSlash: MAX_NAME, files: [] };
for (const n of [...dist.keys()].sort()) {
  const d = dist.get(n); srcTotal += d.orig.length; total += d.buf.length; foot += spiffsFootprint(d.buf.length); if (d.enc === 'gzip') nGz++;
  info.files.push({ name: n, serve: '/' + d.serve, encoding: d.enc, bytes: d.buf.length, originalBytes: d.orig.length, sha256: sha(d.orig, 16), originalSha256: sha(d.orig), storedSha256: sha(d.buf), crc32: crc32(d.orig).toString(16).padStart(8, '0'), from: d.from });
}
info.sourceBytes = srcTotal; info.totalBytes = total; info.distributedBytes = total; info.gzipFiles = nGz; info.estimatedSpiffsBytes = foot;
info.spiffsPartitionDefault = SPIFFS_BUDGET_DEFAULT; info.spiffsPartitionE9 = SPIFFS_BUDGET_E9;
info.estimateNote = 'estimación conservadora (páginas de 256 B, +2 por archivo); NO es una medición: medir con SPIFFS.usedBytes() en el equipo. totalBytes/distributedBytes no incluyen build_info.json';
const infoBuf = Buffer.from(JSON.stringify(info, null, 1) + '\n');
if (errors.length) { console.error('ERRORES:\n - ' + errors.join('\n - ')); process.exit(2); }
dist.set('build_info.json', { buf: infoBuf, serve: 'build_info.json', enc: 'identity', orig: infoBuf, from: 'generado' });
// Compara el build_info.json del disco con el esperado. Campos DEPENDIENTES DEL ENTORNO (con otra versión de zlib): zlib, y de los archivos gzip
// bytes/storedSha256 y los totales derivados (totalBytes, distributedBytes, estimatedSpiffsBytes). Todo lo demás (nombres, orígenes, tamaños y
// hashes del ORIGINAL, crc32, configuración, límites) debe coincidir EXACTO. Además, lo que el disco declara de los .gz debe ser cierto.
function infoEnvDiff(disk, exp, dir) {
  const out = [], envTop = new Set(['zlib', 'totalBytes', 'distributedBytes', 'estimatedSpiffsBytes', 'files']);
  for (const k of new Set([...Object.keys(disk), ...Object.keys(exp)])) if (!envTop.has(k) && JSON.stringify(disk[k]) !== JSON.stringify(exp[k])) out.push('campo no dependiente del entorno difiere: ' + k);
  const df = disk.files || [], ef = exp.files || [];
  if (df.length !== ef.length) out.push('cantidad de archivos distinta');
  ef.forEach((e, i) => {
    const d = df[i] || {};
    for (const k of new Set([...Object.keys(d), ...Object.keys(e)])) {
      if (e.encoding === 'gzip' && (k === 'bytes' || k === 'storedSha256')) continue;
      if (JSON.stringify(d[k]) !== JSON.stringify(e[k])) out.push(`${e.name}: ${k} difiere`);
    }
    if (e.encoding === 'gzip') {                           // consistencia interna: lo declarado coincide con el archivo real del disco
      try { const b = fs.readFileSync(path.join(dir, e.name)); if (d.bytes !== b.length || d.storedSha256 !== sha(b)) out.push(`${e.name}: build_info no describe el .gz del disco`); } catch (x) { out.push(`${e.name}: ilegible`); }
    }
  });
  return out;
}
if (CHECK) {
  let bad = 0, warn = 0;
  const onDisk = fs.existsSync(outDir) ? fs.readdirSync(outDir) : [];
  let diskInfo = null; try { diskInfo = JSON.parse(fs.readFileSync(path.join(outDir, 'build_info.json'), 'utf8')); } catch (e) { /* se informa abajo */ }
  const sameZlib = diskInfo && diskInfo.zlib === process.versions.zlib;
  for (const [n, f] of dist) {
    const p = path.join(outDir, n);
    if (!fs.existsSync(p)) { console.error('FALTA: ' + n); bad++; continue; }
    const got = fs.readFileSync(p);
    if (got.equals(f.buf)) continue;
    if (n === 'build_info.json' && !sameZlib && diskInfo) {   // E9.3: solo difieren campos que dependen del ENTORNO (zlib); todo lo demás debe ser exacto
      const r = infoEnvDiff(diskInfo, info, outDir);
      if (r.length === 0) { warn++; continue; }
      for (const m of r) console.error('build_info.json: ' + m);
      console.error('DIFERENTE: ' + n); bad++; continue;
    }
    if (f.enc === 'gzip' && !sameZlib) {                // otra versión de zlib: los bytes pueden diferir; el CONTENIDO debe ser exacto
      let ok = false; try { ok = zlib.gunzipSync(got).equals(f.orig); } catch (e) { ok = false; }
      if (ok) { warn++; continue; }
    }
    console.error('DIFERENTE: ' + n); bad++;
  }
  for (const n of onDisk) if (!dist.has(n)) { console.error('SOBRA en firmware/data: ' + n); bad++; }
  if (warn) console.log(`AVISO: zlib ${process.versions.zlib} ≠ ${diskInfo && diskInfo.zlib}: ${warn} archivo(s) .gz difieren en bytes pero su contenido descomprimido es EXACTO`);
  console.log(bad ? `firmware/data NO está sincronizado (${bad} diferencias). Ejecutá: node tools/build_web.js` : `firmware/data sincronizado (${dist.size} archivos, ${total} B distribuidos de ${srcTotal} B de fuentes; ${nGz} en gzip)`);
  process.exit(bad ? 1 : 0);
}
if (fs.existsSync(outDir)) {
  const old = fs.readdirSync(outDir);
  if (old.length && !old.includes('build_info.json') && !args.includes('--force')) { console.error(`${outDir} contiene archivos no generados por esta herramienta (¿interfaz anterior?). Muévalos o use --force.`); process.exit(3); }
  for (const n of old) fs.rmSync(path.join(outDir, n), { recursive: true, force: true });
} else fs.mkdirSync(outDir, { recursive: true });
for (const [n, f] of dist) fs.writeFileSync(path.join(outDir, n), f.buf);
console.log(`firmware/data generado: ${dist.size} archivos, ${total} B distribuidos (fuentes: ${srcTotal} B; ${nGz} en gzip, -${(100 * (1 - total / srcTotal)).toFixed(1)} %); SPIFFS estimado ${foot} B = ${(100 * foot / SPIFFS_BUDGET_E9).toFixed(1)} % de la partición E9 (${(100 * foot / SPIFFS_BUDGET_DEFAULT).toFixed(0)} % de la por defecto)`);
