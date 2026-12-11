'use strict';
// E9.2-B — Presupuesto de almacenamiento SPIFFS (ESTIMACIÓN [E], no medición). Separa: tamaño de fuentes, tamaño distribuido,
// imagen SPIFFS estimada, reservas (configuración, programas PLC, proyectos HMI, gráficos propios, temporales) y margen operativo.
// Los números de reserva son una PROPUESTA revisable con evidencia (medir con SPIFFS.usedBytes()/totalBytes() en el equipo).
const fs = require('fs'), path = require('path');
const R = path.resolve(__dirname, '..');
const PAGE = 256, OVERHEAD = 2;                                        // mismo criterio conservador que tools/build_web.js
const foot = n => Math.ceil(n / PAGE) * PAGE + OVERHEAD * PAGE;       // páginas de 256 B + cabecera/índice por archivo (conservador)
const KiB = 1024;
function compute(opts) {
  opts = opts || {};
  const info = JSON.parse(fs.readFileSync(path.join(R, 'firmware/data/build_info.json'), 'utf8'));
  const part = opts.partition || info.spiffsPartitionE9;
  const biBytes = fs.statSync(path.join(R, 'firmware/data/build_info.json')).size;
  const web = info.estimatedSpiffsBytes + foot(biBytes);              // la estimación de build_info no incluye el propio manifiesto
  const reserves = {
    configuracion: 16 * KiB,                                           // WiFi, SCADA, preferencias (varios archivos pequeños)
    programas_plc: 2 * 80 * KiB,                                       // programa actual + .tmp transaccional (80 KiB: límite del firmware)
    proyectos_hmi: 3 * 192 * KiB,                                      // actual + versión anterior + .tmp (192 KiB c/u: propuesta E9.5)
    graficos_propios: 192 * KiB,                                       // símbolos/imágenes del usuario (recursos gráficos personalizados). E10-S2: 256→192 KiB; el firmware NO tiene endpoint de carga de gráficos (se verificó) y las páginas nuevas (/hmi, /config, WiFi) ocupan ~100 KiB más de interfaz
    temporales: 128 * KiB,                                             // transferencias progresivas, historiales cortos, exportaciones
  };
  const reserved = Object.values(reserves).reduce((a, b) => a + b, 0);
  const margin = Math.round(0.25 * part);                              // SPIFFS necesita ~25 % libre para recolección de basura sin degradarse [E]
  const total = web + reserved + margin;
  return { partition: part, sourceBytes: info.sourceBytes, distributedBytes: info.distributedBytes, webEstimated: web, reserves, reserved, margin,
    committed: total, free: part - total, webPct: 100 * web / part, usefulAt75: 0.75 * part - web,
    defaultPartition: { size: info.spiffsPartitionDefault, webPct: 100 * web / info.spiffsPartitionDefault } };
}
module.exports = { compute, foot };
if (require.main === module) { const b = compute(); console.log(JSON.stringify(b, null, 2)); }
