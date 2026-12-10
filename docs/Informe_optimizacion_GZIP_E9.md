# Informe de optimización GZIP del servidor web — E9.2-B

Evidencia: [V] verificado (host) · [P] parcial · [E] estimado · [X] no verificado.
**Firmware: PENDIENTE DE COMPILACIÓN Y VALIDACIÓN EN ESP32 FÍSICO.** No se afirma medición de SPIFFS real.

## 1. Qué se hizo
- `tools/build_web.js` (con `tools/webdist.js`) genera `firmware/data/` **completo** a partir de las fuentes legibles: comprime con `zlib` de Node (nivel 9, memLevel 9), cabecera normalizada (mtime 0, XFL 2, OS 3) → salida **reproducible**. Solo adopta `.gz` si ahorra ≥ 15 % y ≥ 512 B; nunca se guardan `.gz` y plano del mismo recurso. `build_info.json` queda como manifiesto (tamaños, SHA-256, zlib). `--check` verifica reproducibilidad y equivalencia (descomprimir = fuente). [V]
- Las fuentes legibles y el simulador de GitHub Pages **no cambian** (se sirven sin comprimir allí).
- `handleFile()` del ESP32 sirve el `.gz` sin tocarlo: `Content-Type` del original, `Content-Encoding: gzip`, `Content-Length`, `Vary: Accept-Encoding`, `ETag` (CRC32+ISIZE del trailer) y `If-None-Match` → 304; `406` si el cliente no acepta gzip; `404` para rutas `.gz` explícitas, `..` y anidadas; HEAD soportado; sin doble compresión. El runtime del PLC no se modificó. [V en host]
- Cabeceras recolectadas: `X-PLC-Action`, `Accept-Encoding`, `If-None-Match` (el test S3 se actualizó para exigir las tres antes de `server.begin()`; no se debilitó).

## 2. Resultados de tamaño [V] (medida en host)
| Concepto | Valor |
|---|---|
| Archivos en `firmware/data` | 37 (36 en gzip + `build_info.json`) |
| Fuentes | 1.104.142 B |
| Distribuido | 363.883 B (−67,0 %) |
| SPIFFS estimado [E] | ≈ 409.856 B = 17,9 % de la partición E9 (2.293.760 B), 28,4 % de la por defecto |
Detalle y reservas: `docs/Presupuesto_almacenamiento_E9.md`.

## 3. Las 4 baterías de tamaño
No se eliminó ningún control. Se separó fuente / distribuido / SPIFFS estimado / reservas / margen y se re-basaron los criterios (justificación en el presupuesto §3): los umbrales útiles (< 40 % estático, ≥ 768 KiB útiles, ≥ 2×80 KB programas, ≤ 70 % por defecto) se conservan; deja de limitarse el tamaño de las **fuentes** por un presupuesto histórico de 1 MB. Resultado: `t_e7_web` 41/0, `t_e7_portable` 140/0, `t_e8_theme` 66/0, `t_e9_part` 18/0. [V]

## 4. Validación
- Harness hostino con **fuentes reales Arduino-ESP32 2.0.17** (WebServer, FS/VFS reales): `t_gzip` 56 checks × 2 configuraciones (comandos deshabilitados/habilitados). [V en host]
- `t_e9_2b_gzip` (Node) 23/0. Regresión completa: ver `resultados_E9_2B.log`.
- Límites: el WiFi, el SPIFFS real, la latencia de transferencia, el heap y la compilación para ESP32 siguen siendo [X]. Un cliente sin gzip recibe 406 (decisión de diseño: no se guarda copia plana en SPIFFS).

## 5. Reproducir
`node tools/build_web.js` · `node tools/build_web.js --check` · `node tools/check_partitions.js` · `sh tests/hostino/run_hostino.sh`.
