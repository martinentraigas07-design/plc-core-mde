# Informe de almacenamiento — E9.1

Todas las cifras de este informe son **estimaciones calculadas por `tools/build_web.js`** (huella conservadora con páginas de 256 B), salvo que se indique lo contrario. **No hay medición en hardware** (`SPIFFS.usedBytes()` pendiente).

## 1. Resumen
| Concepto | E8 (6.3.0-rc.1) | E9.1 |
|---|---|---|
| Archivos en `firmware/data` | 23 | 27 (26 + `build_info.json`) |
| Bytes de la web | 708.063 | 746.242 (+38.179, +5,4 %) |
| Huella SPIFFS estimada | 736.768 | 777.728 |
| Partición SPIFFS | 1.441.792 (default) — E8 suponía 1.507.328 | 2.293.760 (`partitions.csv` propia) |
| Ocupación estimada | 51 % (con la cifra correcta de la partición) | **33,9 %** (54 % si se usara la default) |
| Reserva utilizable (hasta 75 %) | ≈ 336 KiB | ≈ 920 KiB |

Lo que sumó E9.1: `scada.html` 8.670 B + `scada_core.js` 12.294 + `scada_link.js` 12.739 + `scada_api.js` 1.696 (35,4 KB) y ~2,8 KB en el compilador/editores/API por los nodos `vcmd`.

## 2. Archivos de la web, de mayor a menor (bytes)
`ladder.html` 127.292 · `program.html` 88.974 · `manual.html` 74.376 · `index.html` 63.886 · `compiler.js` 58.450 · `drawflow.min.js` 46.190 · `monitor.html` 45.699 · `ladder_decompiler.js` 41.523 · `ladder_program.js` 38.402 · `ladder_ast.js` 26.469 · `plc_project.js` 22.493 · `symbol_table.js` 14.209 · `scada_link.js` 12.739 · `scada_core.js` 12.294 · `style.css` 11.833 · `ir_check.js` 10.845 · `scada.html` 8.670 · `about.html` 8.572 · `memory_panel.js` 7.133 · `editor.js` 6.649 · `LICENSE.txt` 6.428 · `theme.js` 3.986 · `plc_api_esp.js` 3.685 · `drawflow.min.css` 1.910 · `plc_api.js` 1.839 · `scada_api.js` 1.696.

## 3. Meta de 300 KB
La meta de 300 KB de la directiva es una **meta de diseño, no un límite**. Hoy la web es 746 KB porque ya traía editores, manual y decompilador (E8). El SCADA propio (HMI, trends, alarmas) se medirá aparte en E9.2–E9.6; el objetivo es que el **runtime SCADA** (sin editores) sea compacto. Reducciones posibles, **no aplicadas**: minificar JS/HTML (no se hace para mantener el código auditable), compresión gzip (el `WebServer` síncrono no la sirve de forma nativa en este firmware; requeriría cambios), mover el manual (74 KB) fuera del equipo.

## 4. Presupuesto de escritura y desgaste (diseño, no medido)
- `/program.json` y TAGs: escritura solo por acción del usuario (guardar), no cíclica.
- Trends/eventos persistentes (E9.3): se diseñarán como **buffer circular acotado en RAM con volcado explícito**, no escritura continua a SPIFFS. Sin esto, SPIFFS (sin nivelación de desgaste robusta) se degradaría.
- Mantener SPIFFS ≤ 75 % de uso.

## 5. RAM (solo lectura del código, sin medir)
- Snapshot `/api/v1/snapshot`: buffer **estático** de 2.560 B (no usa la pila de `loopTask`), construido con `snprintf`, sin `String`.
- Los nodos reportados se acotan a 64 (`MAX_NODES`) y el indicador `trunc` avisa si no entró todo.
- `/status` y `/nodes` de E8 siguen usando concatenación de `String` (deuda heredada, ver auditoría E9.0).

## 6. Pendiente
Compilar con Arduino-ESP32 y anotar tamaño del sketch/RAM global; medir `SPIFFS.usedBytes()` y `ESP.getFreeHeap()` en marcha con el SCADA abierto.
