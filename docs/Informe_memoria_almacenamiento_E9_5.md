# Informe de memoria y almacenamiento — E9.5

**Alcance:** cuantifica el efecto de E9.5 sobre SPIFFS (interfaz web + proyecto guardado) y sobre RAM/CPU del firmware. Cifras de **host** (`tools/storage_budget.js`, `tools/check_partitions.js`, hostino con ASan): son **estimaciones de diseño [P]/[V]**, no mediciones en el ESP32 [E]. *El firmware continúa PENDIENTE DE COMPILACIÓN Y VALIDACIÓN EN ESP32 FÍSICO.*

## 1. Decisión de particiones

**No se cambia la tabla de particiones** (flash 4 MB, SPIFFS, **sin LittleFS**, sin OTA). Se mantiene `firmware/partitions.csv`:

| Partición | Inicio–fin | Tamaño |
|---|---|---|
| nvs | 0x009000 – 0x00e000 | 20 KiB |
| app0 (factory) | 0x010000 – 0x1c0000 | 1728 KiB |
| **spiffs** | 0x1c0000 – 0x3f0000 | **2 293 760 B (2240 KiB)** |
| coredump | 0x3f0000 – 0x400000 | 64 KiB |

Justificación: tras E9.5 el presupuesto sigue cerrando con holgura positiva (§3). No se presentan alternativas de re-particionado porque no hay necesidad; si una medición en hardware cambiara esto, las opciones cuantificadas están en `Informe_almacenamiento_E9.md` §«Alternativas».

## 2. Interfaz web en SPIFFS (`firmware/data/`, solo `node tools/build_web.js`)

| | E9.4 (referencia) | **E9.5** | Δ |
|---|---|---|---|
| Archivos | 46 | **49** | +3 |
| Distribuido (bytes en SPIFFS, 48 `.gz`) | 436 912 B | **456 936 B** | +20 024 B |
| Estimación SPIFFS (con sobrecarga de bloques) `storage_budget` | 493 312 B | **516 864 B** | **+23 552 B (+4,8 %)** |
| Fracción de la partición (`webPct`) | 21,5 % | **22,5 %** | +1,0 pt |
| Libre sin asignar | 63 744 B | **40 192 B** | −23 552 B |

Archivos nuevos que viajan al ESP32 (gzip): `plc_integral.js.gz` 6 199 B · `scada_proj.js.gz` 4 500 B · `scada_proj_ui.js.gz` 6 709 B (= 17 408 B); el resto del aumento (≈ 2,6 KB) son cambios en `scada.html` (pestaña «Proyecto») y en `scada_hist/scada_sup` (fencing). `plc_project.js` ya estaba desde E9.4. **Se mantiene GZIP** (−67,1 % sobre las fuentes: 1 390 288 → 456 936 B).

**Recursos exclusivos del simulador (NO ocupan SPIFFS):** `sim_process.js` 21 275 B, `sim_process_ui.js` 8 968 B, `sim_process_examples.js` 6 720 B, `procesos.html` 1 799 B (≈ 38,8 KB de fuentes sin comprimir) y los cinco ejemplos integrales (`examples/integrales/`, 168 705 B entre `.mdeproj.json` y `.plc`). Se sirven desde el repositorio/host del simulador. Comprobado por `t_e9_5_stress.js` S1–S4.

## 3. Presupuesto de la partición SPIFFS (2 293 760 B)

| Concepto | Bytes |
|---|---|
| Interfaz web estimada | 516 864 |
| Reserva: configuración | 16 384 |
| Reserva: programas PLC | 163 840 |
| Reserva: **proyectos HMI/SCADA** (`/proj.json` + `/proj.prev` + `/proj.tmp`) | 589 824 |
| Reserva: gráficos propios | 262 144 |
| Reserva: temporales | 131 072 |
| **Total reservado** | **1 163 264** |
| Comprometido (web + reservas) | 2 253 568 |
| **Libre sin asignar** | **40 192** |
| Margen operativo (sobre reservas) | 573 440 |
| Útil al 75 % (SPIFFS degrada cerca de lleno) | 1 203 456 |

**Cómo se usa la reserva de proyectos:** un proyecto ocupa hasta `PROJ_MAX_BYTES` = 192 KiB (196 608 B). Los tres archivos simultáneos pueden sumar 3 × 192 KiB = 589 824 B — exactamente la reserva —, de modo que **el peor caso entra**. Los cinco ejemplos integrales miden entre 12 y 18 KiB (≤ 9,4 % del máximo): en la práctica un proyecto típico usa < 60 KiB con sus dos versiones.

**Regla de espacio libre:** antes de aceptar una transferencia el firmware exige que, tras reservarla, queden `PROJ_RESERVE_BYTES` = 32 KiB libres (SPIFFS necesita holgura para recolección de basura). Si no los hay responde con error y no toca la versión activa.

## 4. RAM y CPU del firmware

* El firmware **no interpreta** el proyecto: ni lo carga entero ni arma un documento ArduinoJson con él. Recibe **fragmentos ≤ 4 KiB** y los escribe directo al archivo temporal con CRC-32 en streaming. **Pico de RAM adicional ≈ un fragmento + estructuras de sesión** (decenas de bytes + buffer de ≤ 4 KiB, dependiente del manejador) [P].
* hostino (fuentes reales de Arduino-ESP32 2.0.17, ASan, intercepción de `malloc`): `t_proj` 89 PASS / 0 FAIL, sin fugas ni accesos fuera de límites; las 19 baterías hostino pasan. Esto valida **lógica y manejo de memoria en host**, no los tiempos en el chip.
* Costo de CPU: el CRC-32 por fragmento (tabla de 1 KiB o cálculo bit a bit según la implementación) es despreciable frente a la E/S de flash [P]. **Pendiente medir en hardware** el tiempo de un guardado de 192 KiB (escritura a SPIFFS ≈ decenas de KiB/s).
* **Desgaste de flash:** cada guardado reescribe `/proj.tmp` y rota dos archivos. Con un guardado por hora (uso de aula) son ~8 760 ciclos/año sobre bloques de SPIFFS con nivelación de desgaste; muy por debajo de los ~100 000 ciclos de borrado típicos [P]. No se midió.
* **El motor de procesos no consume nada del ESP32** (no existe en el firmware).

## 5. Memoria del navegador (simulador)

`t_e9_5_stress.js`: un modelo de **32 estados y 32 elementos** ejecutó 600 000 pasos (2 000 scans a 100× y 4 000 más) sin errores; la memoria no creció de forma sostenida (< 25 MB de diferencia, los historiales de `delay` están acotados a 6 000 muestras = 60 s). Fuzz de 600 modelos mutados: 0 excepciones.

## 6. Qué falta medir (hardware)

1. Capacidad real y tiempos de SPIFFS con 192 KiB; comportamiento cerca del 90 %.
2. RAM libre mínima durante un guardado con SCADA activo y varios clientes.
3. Latencia por fragmento a 4 KiB con Wi-Fi congestionado (reintentos del cliente).
4. Si `PROJ_MAX_BYTES` conviene reducir o ampliar.
Ver `Limitaciones_y_pendientes_E9_5.md`.
