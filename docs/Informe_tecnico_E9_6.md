# Informe técnico — E9.6: consolidación integral y versión candidata final (6.9.0-rc.1)

**El firmware continúa PENDIENTE DE COMPILACIÓN Y VALIDACIÓN EN ESP32 FÍSICO.** Todo lo verificado es de host (Node, Chromium real y hostino con las fuentes de Arduino-ESP32 2.0.17 y shims). PLC-CORE-MDE es educativo y experimental, **no un PLC de seguridad**, sin cumplimiento normativo declarado. **No se publicó en GitHub. No se inició E10.**

## 1. Resumen
E9.6 no agrega funciones de ESP32 nuevas: consolida lo de E9.1–E9.5 en un producto coherente (proyecto único, tiempo virtual, ids estables, seguridad de edición, editor de modelos, interfaz unificada, ejemplos validados, manual integral y paquete preparado). Versión: `6.9.0-rc.1` (`VERSION`, `firmware/scada_api.cpp`, `CHANGELOG.md`).

## 2. Trazabilidad directiva → entrega
| § | Pedido | Entrega | Evidencia |
|---|---|---|---|
| 3.1 | Gestor central de proyecto | `js/project/plc_manager.js` + pestaña Proyecto; acciones separadas | `t_e9_6_manager` (50), `browser/t_e9_6_manager_ui` (33) |
| 3.2 | Reloj virtual | `simulator/sim_clock.js` (pausa, paso, 0,1×–100×, velocidad efectiva) | `t_e9_6_clock` (38) |
| 3.3 | Ids persistentes de TAGs | `scada_tagref.js`, formato v2, migración v1→v2 | `t_e9_6_tags` (26) |
| 3.4 | Seguridad de persistencia/edición | `scada_proj.*` (PIN constante, bloqueo, revocación) | hostino `t_proj_sec` (39); `docs/Seguridad_persistencia_E9_6.md` |
| 4 | Editor visual de modelos | `simulator/sim_model_editor.js` (solo simulador) | `t_e9_6_model_editor` (42), `browser/t_e9_6_model_editor_ui` (31) |
| 5 | Integración de UI | 8 páginas, marco único, panel colapsable, sin desbordes 1440/1366/1024/768/390, claro/oscuro | `browser/t_e9_6_ui_audit`; `docs/capturas_E9_6/ui_*` |
| 6 | Primer uso + galería | `sim_firstuse.js` (9 pasos), galería de 5 ejemplos | `browser/t_e9_6_examples_ui` |
| 7 | Validación de los 5 ejemplos | operación normal, falla simulada, diagnóstico sin ver la falla, recuperación, 1×/10×/100×, capturas claro/oscuro | `browser/t_e9_6_examples_ui` (48) |
| 8 | Rendimiento | `docs/Informe_rendimiento_E9_6.md`, `tools/measure_performance.py` | `docs/capturas_E9_6/rendimiento*.json` |
| 9 | Almacenamiento | `docs/Informe_almacenamiento_E9_6.md`; particiones y reservas **sin modificar** | `check_partitions.js`, `storage_budget.js` |
| 10 | Manual integral | 28 temas, web y PDF, español | `docs/manual_integral/`; `t_e9_4_kb` (referencias) |
| 11 | Preparación GitHub (sin publicar) | README, CHANGELOG, VERSION, licencias, avisos de terceros, SECURITY, `.gitignore` | `docs/Preparacion_GitHub_E9_6.md` |
| 12 | Arduino IDE 1.8.19 | guía actualizada; `tools/check_arduino_package.js`; **no se pudo compilar** | `docs/Guia_instalacion_Arduino_IDE_1_8_19.md` |
| 13 | Validación final | `run_all.sh` + `verify_clean` desde el ZIP | `resultados_E9_6.log` y `verify_clean_E9_6.log` (se entregan **junto al ZIP**: no pueden estar dentro del archivo que verifican); corrida previa en `docs/resultados_E9_6_corrida_previa.log` |

## 3. Hallazgos y defectos de la etapa (clasificación)
Severidad: **Mayor** = produce un resultado engañoso o impide usar una función; **Menor** = molestia o riesgo acotado; **Cosmético**.
| # | Hallazgo | Severidad | Estado |
|---|---|---|---|
| 1 | Cargar un proyecto en el simulador **heredaba entradas/salidas forzadas** del anterior: la cinta quedaba bloqueada y el diagnóstico mostraba una falla falsa (hallado al validar los ejemplos en secuencia) | Mayor | **Corregido** (`simLoadNoRun`), cubierto por `E1b[*]` |
| 2 | La guía decía abrir `firmware/PLC_CORE_MDE.ino`: el IDE 1.8.19 exige que la carpeta se llame `PLC_CORE_MDE` y, si no, **mueve solo el `.ino`** y la compilación falla | Mayor (documentación) | **Corregido** en guías y README |
| 3 | El observador de SCADA inyectaba datos con el enlace cortado | Menor | **Corregido** (`linkUp`) |
| 4 | Comparación del PIN no era de tiempo constante y no había bloqueo creciente ni revocación por tokens inválidos | Menor (seguridad en red de confianza) | **Corregido** y probado en host; **sin validar en ESP32** |
| 5 | La página Manual desbordaba a 390 px | Menor | **Corregido** |
| 6 | Renombrar un elemento en el editor de modelos reordenaba claves | Menor | **Corregido** |
| 7 | El panel flotante colapsado por defecto rompía la lectura del temporizador en `t_e9_runtime_unico` | Menor (prueba) | Prueba adaptada: expande el panel antes de leer |
| 8 | Mensaje «Modelo INVÁLIDO: no se cargó nada.» puede quedar al pie de Procesos | Cosmético | **Abierto** |
| 9 | Libre sin asignar en SPIFFS bajó a 23 808 B | Riesgo | **Abierto** (no se tocaron particiones ni reservas) |
| 10 | PIN `0000` y contraseña WiFi `12345678` públicos | Riesgo | Documentado (`SECURITY.md`); cambiar antes de usar con alumnos |
| 11 | No se pudo compilar con Arduino IDE/CLI (descarga bloqueada) | Limitación | **Abierto**: requiere ESP32/IDE |
| 12 | `t_e9_5_stress` T3 (memoria) dio un **falso FAIL** (27,0 MB > 25 MB) en una corrida completa de `run_all` porque medía el montón sin recolección forzada y con el equipo cargado; sola pasó 6/6 veces. No es un defecto del producto | Menor (prueba frágil) | **Corregido**: la prueba fuerza `gc` (`--expose-gc` vía `v8`); registro de la corrida con el falso fallo en `docs/resultados_E9_6_corrida_previa.log` |

Ningún defecto bloqueante conocido en el alcance de host.

## 4. Clases de evidencia
* **Verificado en host (PASS automático):** lógica JS, interfaz en Chromium real, lógica C++ del firmware compilada con shims.
* **Verificado por inspección/estático:** consistencia de `#include`, particiones, presupuesto de almacenamiento.
* **No verificado:** compilación con Arduino IDE 1.8.19, ejecución en ESP32, SPIFFS real, WiFi, varios clientes, Safari/Firefox/tabletas.

## 5. Resultados finales
La verificación definitiva (`verify_clean`: extrae el ZIP en un directorio vacío y ejecuta `run_all.sh` completo) se entrega en `verify_clean_E9_6.log` junto al ZIP, con el SHA-256 del archivo verificado. Corrida previa en el árbol de desarrollo: `docs/resultados_E9_6_corrida_previa.log` (un falso FAIL de memoria, defecto n.º 12, ya corregido).
