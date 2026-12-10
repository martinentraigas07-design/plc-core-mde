# Presupuesto de almacenamiento SPIFFS — PLC-CORE-MDE E9.3

**Estado de la evidencia:** todas las cifras de ocupación de SPIFFS son **estimaciones [E]**. No se midió SPIFFS real: no hay ESP32 en este entorno. La medición definitiva se hace en el equipo con `SPIFFS.usedBytes()` / `SPIFFS.totalBytes()` (ver `docs/Checklist_pruebas_fisicas.md`). Firmware: **PENDIENTE DE COMPILACIÓN Y VALIDACIÓN EN ESP32 FÍSICO**.

Generado y verificado por `node tools/storage_budget.js` y por `tests/t_e9_2b_gzip.js` (E1–E5), `tests/t_e7_web.js` (A11–A12b), `tests/t_e9_part.js`.

## 1. Qué se mide (conceptos separados)

| Concepto | Qué es | Valor actual | Clase |
|---|---|---|---|
| Tamaño de **fuentes** | Archivos legibles de la web embebida, sin comprimir | 1.219.327 B | [V] medido por el script de build |
| Tamaño **distribuido** | Lo que se guarda en `firmware/data` (43 archivos; 42 `.gz`) | 401.983 B (−67,0 %) | [V] |
| **Imagen SPIFFS estimada** | Distribuido + páginas de 256 B + 2 páginas de metadatos por archivo + `build_info.json` | ≈ 454.656 B | [E] |
| Partición SPIFFS E9 | `partitions.csv`, 0x230000 | 2.293.760 B (2240 KiB) | [V] por verificador de tablas |
| Web / partición | | 19,8 % (objetivo < 40 %) | [E] |
| Útil al 75 % de uso | 0,75 × partición − web | ≈ 1.265.664 B (objetivo ≥ 768 KiB) | [E] |

La partición por defecto de Arduino (1.441.792 B) también admite la web (31,5 %), aunque con menos reserva.

## 2. Presupuesto por destino (partición E9)

| Destino | Reserva | Criterio |
|---|---|---|
| Web embebida (estimada) | 454.656 B | tabla anterior |
| Configuración (WiFi, SCADA, preferencias) | 16 KiB | varios archivos pequeños |
| Programas PLC | 160 KiB | 2 × 80 KiB: programa + `.tmp` transaccional (límite del firmware) |
| Proyectos HMI | 576 KiB | 3 × 192 KiB: actual + versión anterior + `.tmp` (propuesta E9.5) |
| Recursos gráficos propios | 256 KiB | símbolos/imágenes cargados por el usuario |
| Temporales / transferencias / historiales cortos | 128 KiB | |
| **Margen operativo** | 25 % de la partición = 573.440 B | SPIFFS degrada su recolección de basura con poco espacio libre [E] |
| **Comprometido** | 2.191.360 B (95,5 %) | |
| **Libre sin asignar** | 102.400 B | |

El presupuesto cabe. Las reservas son una **propuesta revisable con evidencia** (medición real de uso, fragmentación y tiempos de GC en el equipo); no son límites ya implementados salvo los 80 KiB de programas PLC.

## 3. Criterios y por qué reemplazan a los anteriores

Las baterías históricas comparaban el **tamaño de fuentes** contra un presupuesto de 1 MB o contra una partición pequeña. Con el contenido SCADA/HMI esas fuentes superan 1 MB; **no se recortaron funciones ni se relajaron los controles**: la web se distribuye comprimida y los criterios pasaron a medir lo que realmente ocupa SPIFFS.

| Prueba histórica | Antes | Ahora (justificación) |
|---|---|---|
| `t_e7_web` A11 | total (fuentes) ≤ 1 MB | **distribuido** ≤ 1 MB + estimación ≤ 70 % de la partición por defecto + el manifiesto coincide con lo medido; fuentes informadas aparte |
| `t_e7_web` A12 | ≥ 2 × 80 KB libres | se mantiene, sobre la partición por defecto; se añade A12b (presupuesto E9 completo) |
| `t_e7_portable` A5 | `totalBytes` ≤ 1 MB | `distributedBytes` ≤ 1 MB, resto igual |
| `t_e9_part` | web ≤ 40 %, ≥ 768 KiB útiles | se mantiene; usa la estimación nueva |

Se conservan los umbrales (≤ 70 % por defecto, < 40 % en E9, ≥ 768 KiB útiles, ≥ 2 × 80 KB para programas). Lo único que cambió es qué magnitud se compara.

## 4. Qué NO se afirma
- No se midió ocupación real, fragmentación ni tiempo de GC de SPIFFS.
- La estimación (páginas de 256 B + 2 de metadatos por archivo) es conservadora pero no es una medición.
- Los 42 archivos `.gz` no pueden verificarse contra el cargador real (`ESP32 Sketch Data Upload`) en este entorno.
- La partición de 2240 KiB sigue siendo provisoria; si el equipo real demuestra otra necesidad, se revisa con esa evidencia.

## 5. Cómo reproducir
```
node tools/build_web.js            # regenera firmware/data (gzip)
node tools/build_web.js --check    # reproducibilidad / equivalencia
node tools/storage_budget.js       # presupuesto
node tests/t_e9_2b_gzip.js
```

## 4. E9.3 — el historial NO usa SPIFFS
Las alarmas y las tendencias de E9.3 se guardan **en IndexedDB del navegador** (ver `docs/Arquitectura_historico_E9_3.md`). El PLC/SPIFFS no recibe escrituras continuas: el presupuesto de arriba no incluye historiales y la «reserva de temporales / historiales cortos» (128 KiB) permanece sin usar por E9.3. Crecimiento de la web respecto de E9.2-B: +7 archivos y +38.100 B distribuidos (motor de alarmas, historiador, tendencias, interfaz de supervisión, widgets HMI) → libre sin asignar 147.200 B → 102.400 B [E].


## Actualización E9.4
E9.4 agrega 3 archivos JS de diagnóstico (scada_diag.js, scada_diag_kb.js, scada_diag_ui.js) y modificaciones menores. Total distribuido: 46 archivos, **436.912 B**; estimación SPIFFS 473.856 B = 20,7 % de la partición E9. **Libre sin asignar: 102.400 B → 63.744 B** [V `storage_budget`]. Particiones sin modificar. El historial de diagnósticos vive en el navegador (≈ 21 kB), no en SPIFFS.
