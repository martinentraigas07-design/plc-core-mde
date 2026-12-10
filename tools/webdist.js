'use strict';
// E9.2-B — Acceso a firmware/data desde pruebas y herramientas. firmware/data guarda NAME.gz para los recursos comprimidos
// (el ESP32 los sirve tal cual con Content-Encoding: gzip). Este módulo recupera el contenido LÓGICO (descomprimido) para poder
// analizarlo como siempre. Solo Node + zlib; no escribe en firmware/data.
const fs = require('fs'), path = require('path'), os = require('os'), zlib = require('zlib'), crypto = require('crypto');
const REAL = path.resolve(__dirname, '..', 'firmware', 'data');
const storedNames = (dir) => fs.readdirSync(dir || REAL).sort();
const logicalName = (n) => n.endsWith('.gz') ? n.slice(0, -3) : n;
const readLogical = (name, dir) => {
  dir = dir || REAL; const gz = path.join(dir, name + '.gz'), pl = path.join(dir, name);
  if (fs.existsSync(gz)) return zlib.gunzipSync(fs.readFileSync(gz));
  return fs.readFileSync(pl);
};
const listLogical = (dir) => storedNames(dir).map(logicalName).sort();
// Copia descomprimida (espejo) en un directorio temporal, determinista por contenido; para JSDOM.fromFile y similares.
function mirror(dir) {
  dir = dir || REAL; const h = crypto.createHash('sha256');
  for (const n of storedNames(dir)) h.update(n).update(fs.readFileSync(path.join(dir, n)));
  const out = path.join(os.tmpdir(), 'plc_web_logical_' + h.digest('hex').slice(0, 16));
  if (!fs.existsSync(out + '.ok')) {
    fs.mkdirSync(out, { recursive: true });
    for (const n of storedNames(dir)) fs.writeFileSync(path.join(out, logicalName(n)), n.endsWith('.gz') ? zlib.gunzipSync(fs.readFileSync(path.join(dir, n))) : fs.readFileSync(path.join(dir, n)));
    fs.writeFileSync(out + '.ok', '');
  }
  return out;
}
module.exports = { REAL, storedNames, logicalName, readLogical, listLogical, mirror };
