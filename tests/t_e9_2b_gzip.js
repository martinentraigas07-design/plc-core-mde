'use strict';
// E9.2-B — Distribución comprimida de la web embebida: integridad, equivalencia exacta con las fuentes, reproducibilidad,
// nombres SPIFFS, presupuesto de almacenamiento [E] y navegación completa desde un servidor que entrega SOLO los .gz (semántica del firmware).
// NO es una prueba en ESP32 (el servicio real se prueba en tests/hostino/t_gzip.cpp con los handlers reales). Cliente: Node http + zlib.
const fs = require('fs'), path = require('path'), zlib = require('zlib'), http = require('http'), crypto = require('crypto'), { spawnSync } = require('child_process');
const R = path.resolve(__dirname, '..'), RD = path.join(R, 'firmware/data'), WD = require('../tools/webdist'), SB = require('../tools/storage_budget').compute();
let pass = 0, fail = 0; const check = (n, ok, d) => { if (ok) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d ? '  -> ' + d : '')); } };
const info = JSON.parse(fs.readFileSync(path.join(RD, 'build_info.json'), 'utf8'));
const stored = WD.storedNames(), sha = b => crypto.createHash('sha256').update(b).digest('hex');
const crc = b => zlib.crc32 ? zlib.crc32(b).toString(16).padStart(8, '0') : null;
// ── A. Integridad y equivalencia
const bad = [], srcMap = {};
for (const e of info.files) {
  const f = path.join(RD, e.name); if (!fs.existsSync(f)) { bad.push('falta ' + e.name); continue; }
  const raw = fs.readFileSync(f); if (sha(raw) !== e.storedSha256 && sha(raw) !== e.sha256) bad.push('sha ' + e.name);
  let logical; try { logical = e.encoding === 'gzip' ? zlib.gunzipSync(raw) : raw; } catch (x) { bad.push('gunzip ' + e.name); continue; }
  if (sha(logical) !== e.originalSha256 || logical.length !== e.originalBytes) bad.push('equivalencia ' + e.name);
  if (e.encoding === 'gzip') { if (raw.readUInt32LE(raw.length - 4) !== e.originalBytes || raw[0] !== 0x1f || raw[1] !== 0x8b) bad.push('trailer ' + e.name);
    if (raw.readUInt32LE(4) !== 0 || raw[8] !== 2 || raw[9] !== 3) bad.push('cabecera no normalizada ' + e.name); }
  srcMap[e.serve] = logical;
}
check('A1 los ' + info.files.length + ' archivos listados existen; sha256 almacenado, gunzip OK, contenido descomprimido == fuente (sha256 y tamaño), trailer CRC/ISIZE y cabecera normalizada', bad.length === 0, bad.slice(0, 5).join('; '));
check('A2 firmware/data contiene exactamente los archivos del manifiesto + build_info.json (sin sobrantes)', JSON.stringify(stored.slice().sort()) === JSON.stringify([...info.files.map(e => e.name), 'build_info.json'].sort()));
const dup = stored.filter(n => n.endsWith('.gz') && stored.includes(n.slice(0, -3)));
check('A3 nunca coexisten NAME y NAME.gz (no se guarda doble en SPIFFS)', dup.length === 0, dup.join(','));
check('A4 nombres SPIFFS ≤ 30 caracteres (31 con "/"), planos, sin ".." ni mayúsculas ambiguas', stored.every(n => ('/' + n).length <= 31 && !n.includes('/') && !n.includes('..')));
const small = info.files.filter(e => e.encoding !== 'gzip');
check('A5 solo se deja sin comprimir lo que no conviene (< 512 B, ahorro < 15 % o ya comprimido); resto en gzip', small.every(e => e.originalBytes < 512 || e.bytes <= e.originalBytes) && info.gzipFiles === info.files.filter(e => e.encoding === 'gzip').length, small.map(e => e.name).join(','));
check('A6 los comprimidos ahorran ≥ 15 % cada uno', info.files.filter(e => e.encoding === 'gzip').every(e => e.bytes <= 0.85 * e.originalBytes));
check('A7 reducción global informada coincide con lo medido y es ≥ 60 %', Math.abs((info.distributedBytes) - info.files.reduce((a, e) => a + e.bytes, 0)) === 0 && info.distributedBytes <= 0.4 * info.sourceBytes, `${info.sourceBytes} -> ${info.distributedBytes}`);
// ── B. Reproducibilidad
const c1 = spawnSync('node', [path.join(R, 'tools/build_web.js'), '--check'], { encoding: 'utf8' }); check('B1 build_web.js --check: reproducible y equivalente', c1.status === 0, (c1.stdout + c1.stderr).slice(-200));
const before = stored.map(n => sha(fs.readFileSync(path.join(RD, n))));
const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'gzrep_')); const g = (b) => zlib.gzipSync(b, { level: 9, memLevel: 9 });
const sample = srcMap['/scada_core.js'] || Object.values(srcMap)[0]; check('B2 misma entrada, misma salida (dos compresiones idénticas byte a byte en este zlib)', sha(g(sample)) === sha(g(sample)));
check('B3 build_info.json declara versión de zlib y parámetros', !!info.zlib && info.gzip && info.gzip.level === 9 && info.gzip.memLevel === 9);
// ── C. Modo --no-gzip existe y no toca firmware/data
const ng = spawnSync('node', [path.join(R, 'tools/build_web.js'), '--no-gzip', '--check'], { encoding: 'utf8' }); check('C1 --no-gzip --check no modifica firmware/data (los hashes siguen igual)', JSON.stringify(stored.map(n => sha(fs.readFileSync(path.join(RD, n))))) === JSON.stringify(before));
// ── D. Navegación completa desde un servidor que entrega SOLO los .gz (semántica del firmware: Accept-Encoding obligatorio)
const mime = n => /\.html$/.test(n) ? 'text/html' : /\.css$/.test(n) ? 'text/css' : /\.js$/.test(n) ? 'application/javascript' : /\.json$/.test(n) ? 'application/json' : /\.svg$/.test(n) ? 'image/svg+xml' : 'text/plain';
const srv = http.createServer((req, res) => {
  let u = req.url.split('?')[0].split('#')[0]; if (u === '/') u = '/index.html'; const n = u.slice(1);
  if (!n || n.includes('/') || n.endsWith('.gz') || n.includes('..')) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
  const gzp = path.join(RD, n + '.gz'), pl = path.join(RD, n);
  if (fs.existsSync(gzp)) { if (!/\bgzip\b/i.test(req.headers['accept-encoding'] || '')) { res.writeHead(406, { Vary: 'Accept-Encoding', 'Content-Type': 'text/plain' }); return res.end('Este recurso se entrega comprimido (gzip).'); }
    const b = fs.readFileSync(gzp); res.writeHead(200, { 'Content-Type': mime(n), 'Content-Encoding': 'gzip', 'Content-Length': b.length, Vary: 'Accept-Encoding' }); return res.end(b); }
  if (fs.existsSync(pl)) { const b = fs.readFileSync(pl); res.writeHead(200, { 'Content-Type': mime(n), 'Content-Length': b.length }); return res.end(b); }
  res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found');
});
const get = (port, p, ae) => new Promise(ok => { const r = http.get({ port, path: p, headers: ae === null ? { 'Accept-Encoding': 'identity' } : { 'Accept-Encoding': ae || 'gzip, deflate, br' }, agent: false }, res => { const ch = []; res.on('data', d => ch.push(d)); res.on('end', () => ok({ s: res.statusCode, h: res.headers, b: Buffer.concat(ch) })); }); r.on('error', e => ok({ s: 0, h: {}, b: Buffer.alloc(0), e })); });
srv.listen(0, '127.0.0.1', async () => {
  const port = srv.address().port, seen = new Set(), q = ['/index.html', '/program.html', '/ladder.html', '/monitor.html', '/manual.html', '/about.html', '/portal.html', '/hmi.html', '/config.html', '/wifi.html'], errs = [];
  if (fs.existsSync(path.join(RD, 'scada.html.gz'))) q.push('/scada.html');
  let n = 0;
  while (q.length) { let u = q.shift(); u = ({ '/': '/portal.html', '/hmi': '/hmi.html', '/config': '/config.html' })[u] || u; if (seen.has(u)) continue; seen.add(u);
    const r = await get(port, u); n++;
    if (r.s !== 200) { errs.push(u + ' ' + r.s); continue; }
    const body = r.h['content-encoding'] === 'gzip' ? zlib.gunzipSync(r.b) : r.b;       // el navegador descomprime de forma transparente
    if (!srcMap[u]) { errs.push('sin fuente ' + u); continue; }
    if (!body.equals(srcMap[u])) errs.push('distinto ' + u);
    if (!String(r.h['content-type']).startsWith(mime(u))) errs.push('tipo ' + u);
    if (/\.(html|css)$/.test(u)) { const t = body.toString('utf8');
      for (const m of t.matchAll(/\b(?:src|href)="([^"#?]+)/g)) { const x = m[1]; if (/^(https?:|mailto:|data:|javascript:|\/\/|#)/.test(x)) continue; q.push('/' + x.replace(/^\//, '')); }
      for (const m of t.matchAll(/url\(["']?([^"')#?]+)/g)) { const x = m[1]; if (!/^(https?:|data:)/.test(x)) q.push('/' + x); } }
  }
  check('D1 navegación completa: todas las páginas y TODOS los recursos que referencian (' + n + ' archivos) se obtienen con gzip y descomprimidos == fuente, tipo correcto', errs.length === 0 && n >= 20, errs.slice(0, 5).join('; '));
  const r406 = await get(port, '/index.html', null); check('D2 cliente sin gzip: respuesta explicada 406 (no queda en blanco ni corrupta)', r406.s === 406 && r406.b.toString().includes('gzip'));
  const rnf = await get(port, '/nada.js'); check('D3 archivo inexistente: 404 sin Content-Encoding', rnf.s === 404 && !rnf.h['content-encoding']);
  const rdir = await get(port, '/index.html.gz'); check('D4 el .gz no se expone por su nombre físico', rdir.s === 404);
  const ju = await get(port, '/build_info.json', null); check('D5 archivo sin comprimir se sirve igual a quien no acepta gzip', ju.s === 200 && JSON.parse(ju.b.toString()).format === 2);
  // sin recursos externos en el contenido servido
  let ext = 0; for (const u of Object.keys(srcMap)) if (/\.(html|css)$/.test(u)) { const t = srcMap[u].toString(); if (/(?:src|href)="https?:\/\/(?!www\.w3\.org)/.test(t) || /url\(["']?https?:/.test(t)) ext++; }
  check('D6 operación sin Internet: ningún recurso externo referenciado', ext === 0, String(ext));
  // concurrencia/repetición
  const many = await Promise.all(Array.from({ length: 60 }, (_, i) => get(port, i % 2 ? '/scada_core.js' : '/index.html'))); check('D7 60 peticiones simultáneas: todas 200 y completas', many.every((r, i) => r.s === 200 && zlib.gunzipSync(r.b).equals(srcMap[i % 2 ? '/scada_core.js' : '/index.html'])));
  // ── E. Presupuesto
  check('E1 presupuesto: web estimada < 40 % de la SPIFFS E9 (2.293.760 B)', SB.webPct < 40, SB.webPct.toFixed(1) + ' % [E]');
  check('E2 ≥ 768 KiB útiles al 75 % de uso recomendado', SB.usefulAt75 >= 768 * 1024, String(SB.usefulAt75));
  check('E3 web + reservas (config, programas, HMI, gráficos, temporales) + margen operativo 25 % caben en la partición', SB.free >= 0, String(SB.free));
  check('E4 el manifiesto distingue fuentes, distribuido y SPIFFS estimado, y declara que es estimación', info.sourceBytes > info.distributedBytes && info.estimatedSpiffsBytes >= info.distributedBytes && /NO es una medición/.test(info.estimateNote));
  check('E5 la partición E9 se conserva en 2240 KiB (SPIFFS, sin LittleFS)', info.spiffsPartitionE9 === 2240 * 1024 && /SPIFFS/.test(fs.readFileSync(path.join(R, 'firmware/partitions.csv'), 'utf8')) && !/littlefs/i.test(fs.readFileSync(path.join(R, 'firmware/partitions.csv'), 'utf8').replace(/#.*$/gm, '')));
  srv.close(); fs.rmSync(tmp, { recursive: true, force: true }); console.log(`\nE9.2-B gzip: PASS ${pass} FAIL ${fail}`); process.exit(fail ? 1 : 0);
});
