#!/usr/bin/env node
'use strict';
// Verifica una tabla de particiones CSV de ESP32: alineación, solapes, límites, tipos y espacio.
// Uso: node tools/check_partitions.js [firmware/partitions.csv] [flash_bytes=4194304]
const fs = require('fs'), path = require('path');
const file = process.argv[2] || path.join(__dirname, '..', 'firmware', 'partitions.csv');
const FLASH = parseInt(process.argv[3] || '4194304', 10);
const TABLE_OFFSET = 0x8000, FIRST_FREE = 0x9000;
const num = s => /^0x/i.test(s) ? parseInt(s, 16) : parseInt(s, 10);
function parse(txt) {
  return txt.split(/\r?\n/).map(l => l.replace(/#.*$/, '').trim()).filter(Boolean).map(l => {
    const c = l.split(',').map(x => x.trim()); return { name: c[0], type: c[1], sub: c[2], off: num(c[3]), size: num(c[4]), flags: c[5] || '' };
  });
}
function check(parts, flash) {
  const errs = [], warns = [];
  const names = new Set();
  parts.forEach(p => {
    if (!p.name || p.name.length > 15) errs.push(`${p.name}: nombre vacío o > 15 caracteres`);
    if (names.has(p.name)) errs.push(`${p.name}: nombre repetido`); names.add(p.name);
    if (!Number.isInteger(p.off) || !Number.isInteger(p.size) || p.size <= 0) errs.push(`${p.name}: offset/size inválidos`);
    if (p.type === 'app' && (p.off % 0x10000 || p.size % 0x1000)) errs.push(`${p.name}: una app debe empezar en múltiplo de 64 KB (0x10000) y medir múltiplo de 4 KB`);
    if (p.type !== 'app' && (p.off % 0x1000 || p.size % 0x1000)) errs.push(`${p.name}: offset y tamaño deben ser múltiplos de 4 KB`);
    if (p.off < FIRST_FREE) errs.push(`${p.name}: offset < 0x9000 (pisa bootloader/tabla)`);
    if (p.off + p.size > flash) errs.push(`${p.name}: excede la flash (${(p.off + p.size).toString(16)} > ${flash.toString(16)})`);
  });
  const s = parts.slice().sort((a, b) => a.off - b.off);
  for (let i = 1; i < s.length; i++) if (s[i].off < s[i - 1].off + s[i - 1].size) errs.push(`solape: ${s[i - 1].name} y ${s[i].name}`);
  const apps = parts.filter(p => p.type === 'app');
  if (!apps.length) errs.push('no hay partición de aplicación');
  const hasOta = parts.some(p => p.sub === 'ota') || apps.some(p => /^ota_/.test(p.sub));
  if (!hasOta && !apps.some(p => p.sub === 'factory')) errs.push('sin OTA, la app debe ser subtipo factory');
  if (apps.some(p => /^ota_/.test(p.sub)) && !parts.some(p => p.sub === 'ota')) errs.push('hay apps ota_* pero falta otadata');
  if (!parts.some(p => p.sub === 'nvs')) warns.push('no hay partición nvs (WiFi/PHY pueden fallar)');
  const sp = parts.filter(p => p.sub === 'spiffs'); if (sp.length !== 1) errs.push('debe haber exactamente una partición spiffs');
  const used = s.length ? s[s.length - 1].off + s[s.length - 1].size : 0;
  return { errs, warns, hasOta, freeTail: flash - used, parts: s };
}
module.exports = { parse, check };
if (require.main === module) {
  const parts = parse(fs.readFileSync(file, 'utf8')), r = check(parts, FLASH);
  console.log(`Tabla: ${file}  (flash ${FLASH / 1048576} MB, tabla en 0x${TABLE_OFFSET.toString(16)})`);
  r.parts.forEach(p => console.log(`  ${p.name.padEnd(9)} ${String(p.sub).padEnd(8)} 0x${p.off.toString(16).padStart(6, '0')} .. 0x${(p.off + p.size).toString(16).padStart(6, '0')}  ${String(p.size).padStart(8)} B  (${(p.size / 1024).toFixed(0)} KiB)`));
  console.log(`  OTA: ${r.hasOta ? 'sí' : 'NO'}   libre al final: ${r.freeTail} B`);
  r.warns.forEach(w => console.log('AVISO: ' + w)); r.errs.forEach(e => console.log('ERROR: ' + e));
  process.exit(r.errs.length ? 1 : 0);
}
