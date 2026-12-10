'use strict';
// Resolución ÚNICA de jsdom para todas las pruebas: JSDOM_PATH o tests/node_modules (lo instala run_all.sh con npm).
// Sin rutas de máquinas ajenas (/tmp/jsd ...). Si falta, falla con un mensaje claro (código de salida distinto de cero).
const fs = require('fs'), path = require('path');
const cands = [process.env.JSDOM_PATH, path.join(__dirname, '..', 'node_modules', 'jsdom')].filter(Boolean);
const found = cands.find(c => fs.existsSync(c));
if (!found) throw new Error('Falta jsdom: ejecute "cd tests && npm install" (o defina JSDOM_PATH). Buscado en: ' + cands.join(', '));
module.exports = require(found);
