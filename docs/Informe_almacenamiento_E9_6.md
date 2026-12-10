# Informe de almacenamiento — E9.6 (6.9.0-rc.1)

**El firmware continúa PENDIENTE DE COMPILACIÓN Y VALIDACIÓN EN ESP32 FÍSICO.** Las cifras son de **host** (`tools/storage_budget.js`, `tools/check_partitions.js`, `tools/build_web.js --check`); son estimaciones, no mediciones de SPIFFS en el equipo.

## 1. Decisiones (E9.6 §9)
* **No se modificó la tabla de particiones** (`firmware/partitions.csv` idéntico al de E9.5): flash 4 MB, SPIFFS (sin LittleFS), sin OTA.
* **No se redujeron las reservas** para hacer pasar ninguna prueba (configuración 16 KiB, programas 160 KiB, proyectos HMI/SCADA 576 KiB, gráficos propios 256 KiB, temporales 128 KiB).
* **El editor de modelos físicos, los modelos, la galería, la guía de primer uso y los ejemplos son solo del simulador:** `tools/build_web.js` no los copia a `firmware/data` (y quita de las páginas las etiquetas `<script>` de `simulator/`). Las fuentes exclusivas del simulador suman **301 670 B sin comprimir** (`simulator/*.js` + `procesos.html`) y **no ocupan SPIFFS**.
* La web que sí viaja al ESP32 se entrega **comprimida con GZIP**: 50 de 51 archivos (`build_info.json` va sin comprimir).

## 2. Interfaz web en SPIFFS

| | E9.5 | **E9.6** | Δ |
|---|---|---|---|
| Archivos | 49 | **51** | +2 |
| Distribuido (bytes) | 456 936 B | **470 559 B** | +13 623 B |
| Estimación SPIFFS (con sobrecarga de bloques) | 516 864 B | **533 248 B** | +16 384 B |
| Fracción de la partición | 22,5 % | **23,2 %** | +0,7 pt |
| Libre sin asignar | 40 192 B | **23 808 B** | −16 384 B |

Mayores archivos distribuidos: `program.html.gz` 45 748 B, `manual.html.gz` 40 468 B, `index.html.gz` 36 928 B, `ladder.html.gz` 35 007 B.

## 3. Presupuesto de la partición SPIFFS (2 293 760 B)

| Concepto | Bytes |
|---|---|
| Interfaz web estimada | 533 248 |
| Reservas (configuración, programas, proyectos, gráficos, temporales) | 1 163 264 |
| Comprometido | 2 269 952 |
| **Libre sin asignar** | **23 808** |
| Margen operativo (sobre las reservas) | 573 440 |
| Útil al 75 % (SPIFFS degrada cerca de lleno) | 1 187 072 |

## 4. Lectura honesta
* El presupuesto **sigue cerrando con holgura positiva**, pero el **libre sin asignar bajó a 23 808 B (≈ 1 % de la partición)**. **Una etapa futura que agregue web al firmware agotaría ese margen**: antes habría que decidir (con mediciones en hardware) entre mover algo al simulador, comprimir más o replantear las reservas. **No se tomó ninguna de esas decisiones** y no se pide autorización para tocar particiones.
* Archivos nuevos que viajan al ESP32 (gzip): `plc_manager.js.gz` (gestor de proyecto) y `scada_tagref.js.gz` (ids persistentes de TAGs); el resto del aumento son cambios en archivos existentes (`plc_integral.js` formato v2, `scada_proj_ui.js`, `scada.html`).
* La reserva de proyectos (576 KiB) cubre tres copias simultáneas de 192 KiB. La regla de espacio libre (32 KiB tras reservar una transferencia) no cambió.
* **No medido:** desgaste de flash, tiempos reales de escritura de SPIFFS, comportamiento cerca de lleno, RAM libre durante un guardado. Pendiente de ESP32 físico.

## 5. Cómo reproducir
```
node tools/build_web.js            # regenera firmware/data
node tools/build_web.js --check    # verifica sincronía
node tools/check_partitions.js     # valida la tabla
node tools/storage_budget.js       # presupuesto
```
