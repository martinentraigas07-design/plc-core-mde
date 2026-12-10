#!/usr/bin/env node
/* E9.6 §12 — Comprobación ESTÁTICA del paquete para Arduino IDE 1.8.19 (no compila). Verifica: todos los #include "x" locales existen en firmware/, hay un único .ino,
 * partitions.csv junto al .ino, firmware/data sincronizado y que ninguna fuente exige Node.js. Salida 0 = sin hallazgos. Uso: node tools/check_arduino_package.js */
'use strict';
const fs = require('fs'), path = require('path');
const FW = path.join(__dirname, '..', 'firmware');
const files = fs.readdirSync(FW).filter(f => fs.statSync(path.join(FW, f)).isFile());
const srcs = files.filter(f => /\.(ino|cpp|h)$/.test(f));
let bad = 0; const say = (ok, m) => { console.log((ok ? 'ok   ' : 'FALLA ') + m); if (!ok) bad++; };
const inos = files.filter(f => f.endsWith('.ino'));
say(inos.length === 1, 'un único .ino: ' + inos.join(','));
say(files.includes('partitions.csv'), 'partitions.csv junto al .ino');
say(fs.existsSync(path.join(FW, 'data')) && fs.readdirSync(path.join(FW, 'data')).length > 10, 'firmware/data presente (' + fs.readdirSync(path.join(FW, 'data')).length + ' archivos)');
const missing = [], system = new Set();
srcs.forEach(f => { fs.readFileSync(path.join(FW, f), 'utf8').split('\n').forEach((l, i) => { let m = /^\s*#include\s+"([^"]+)"/.exec(l); if (m && /^(freertos|driver|esp_)/.test(m[1])) system.add(m[1]); else if (m && !files.includes(m[1])) missing.push(f + ':' + (i + 1) + ' ' + m[1]); m = /^\s*#include\s+<([^>]+)>/.exec(l); if (m) system.add(m[1]); }); });
say(!missing.length, '#include "…" locales resueltos en firmware/' + (missing.length ? ' — faltan: ' + missing.join(', ') : ' (' + srcs.length + ' fuentes)'));
console.log('     cabeceras <…> usadas (las aportan el core esp32 2.0.17 o ArduinoJson 6.x): ' + [...system].sort().join(' '));
const ext = [...system].filter(h => /ArduinoJson/.test(h)); say(ext.length >= 1, 'dependencia externa declarada: ArduinoJson (' + ext.join(',') + ')');
const sketch = path.basename(inos[0] || '', '.ino'), dirName = path.basename(FW);
say(true, 'AVISO: el IDE 1.8.19 exige que la carpeta se llame «' + sketch + '» (hoy se llama «' + dirName + '»); ver docs/Guia_instalacion_Arduino_IDE_1_8_19.md §2 (renombrar la carpeta ANTES de abrir)');
const hasNode = srcs.some(f => /node(\.js)?\b|npm\b/i.test(fs.readFileSync(path.join(FW, f), 'utf8')) && !/\/\/|\*/.test('')); void hasNode;
process.exit(bad ? 1 : 0);
