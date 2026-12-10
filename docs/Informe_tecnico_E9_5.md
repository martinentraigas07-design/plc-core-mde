# Informe técnico — Etapa E9.5: persistencia, portabilidad integral y simulación de procesos

**Versión:** `6.8.0-e9.5` · **Entrega:** `PLC-CORE-MDE_E9_5_INTEGRATED_PROCESS_SIMULATION.zip` · **No publicado en GitHub.**
**Estado del firmware: PENDIENTE DE COMPILACIÓN Y VALIDACIÓN EN ESP32 FÍSICO.** Evidencia de clase [V] (host) y [P] (diseño); **ninguna [E]** (hardware).
**Al finalizar E9.5 se detiene el trabajo para la auditoría; E9.6 no se inició.**

## 1. Resumen

| Bloque | Qué se hizo | Dónde corre |
|---|---|---|
| §2 | Exclusión de escritura entre pestañas con **tokens de propiedad (fencing)** en IndexedDB | navegador |
| A | **Persistencia HMI/SCADA en el ESP32**: versión activa + anterior, CRC-32, transferencia por fragmentos, recuperación, restauración, concurrencia optimista | firmware + navegador |
| B | **Proyecto integral portable** `plc-core-mde.project`: exportar/importar con vista previa, sin secretos, transaccional | navegador |
| C | **Motor de simulación de procesos** declarativo y determinista, cerrado con el único runtime | **solo simulador web** |
| D | **Cinco ejemplos integrales**, integración con el diagnóstico E9.4, validación y empaquetado | repositorio / simulador |

## 2. §2 — Fencing tokens

Cada pestaña que quiere escribir (historial, alarmas) toma un token `(gen, owner)` guardado en un almacén `fence` de la **misma base IndexedDB**. Toda escritura abre su transacción **incluyendo** ese almacén y la aborta si el token ya no es el vigente (`FenceLostError`). Una pestaña que se durmió y despierta tarde ya no puede pisar lo que otra escribió. Tomar, renovar y soltar el control son compara-y-cambia sobre el estado esperado. Pruebas: 28 con el respaldo en memoria (misma semántica) y 14 con **IndexedDB real** en Chromium con varias pestañas. Detalle: `Arquitectura_persistencia_SCADA_E9.md` §6.

## 3. A — Persistencia en el ESP32

* **Qué guarda:** bytes opacos de un proyecto; el firmware no los interpreta ni los carga en RAM (recibe ≤ 4 KiB por vez y los escribe a `/proj.tmp` con CRC-32 en streaming). Guardar **no ejecuta nada de planta**.
* **Archivos:** `/proj.json` (activo), `/proj.prev` (anterior), `/proj.tmp` (en curso); cada uno autocontenido (encabezado `{f,fv,ver,len,crc,ts,name}` + cuerpo). Rotación atómica tras verificar CRC y longitud.
* **Recuperación al arrancar:** la versión válida de mayor número; si hay una dañada se **informa**. **Restaurar** crea una versión **nueva** con los bytes anteriores.
* **Concurrencia:** `base` + `force`; conflicto ⇒ `409` con la versión actual.
* **Permisos:** `SCADA_PROJ_WRITE_ENABLED`, token de edición con arrendamiento, PIN opcional (5 fallos ⇒ 30 s de bloqueo), `X-PLC-Action`. **Ninguno es seguridad real**; los comandos remotos siguen desactivados.
* **Hallazgo de diseño verificado con las fuentes reales del `WebServer`:** el cuerpo crudo se lee en trozos de 1436 B y `Stream::readBytes` espera al *timeout* si faltan bytes. Por eso las operaciones de control **no llevan cuerpo** (parámetros en la ruta, solo `[A-Za-z0-9_.-]`) y los fragmentos se **rellenan con ceros** a múltiplos de 1436 B con la longitud útil en la ruta. El manejador se aloja en el heap (el destructor del `WebServer` lo libera; la versión estática produjo un SEGV bajo ASan al salir — corregido).
* **Pruebas:** hostino `t_proj` **89 PASS / 0 FAIL** con ASan e intercepción de `malloc` (corte de transferencia, CRC erróneo, archivo temporal huérfano, expiración por inactividad, recuperación con una/ambas versiones dañadas, límites, traversal de rutas, concurrencia); las 19 baterías hostino pasan. Réplica JS del protocolo (`tests/projmodel.js`) 31 PASS; interfaz en Chromium 24 PASS con capturas reales.
* Cliente: `scada_proj.js` (reintentos por fragmento ante red/CRC/E-S, cancelación al fallar) y pestaña **Proyecto** (`scada_proj_ui.js`): local vs PLC vs exportado, confirmación en línea antes de reemplazar o restaurar.

## 4. B — Proyecto integral

Formato definido y **documentado antes de implementar** (`Formato_proyecto_integral_E9.md`): `{format, formatVersion, meta, sections{plc,hmi,alarms,trends,diag,sim}, integrity}`; JSON canónico (claves ordenadas; la sección `plc` conserva su orden porque su propia suma depende de él) ⇒ exportar dos veces da **el mismo archivo byte a byte**.

* **Exportación:** excluye contraseñas, PIN, tokens, estado de comandos, estado en ejecución, historiales y eventos (lista `SECRET` aplicada a todas las secciones salvo `plc`); descarta imágenes SVG con contenido activo.
* **Importación:** límite de tamaño (1 MiB) **antes** de leer; rechaza JSON inválido, formato/versión incorrectos o futuros, `__proto__`/`constructor`/`prototype`, anidamiento excesivo, suma de integridad que no coincide (con opción explícita de «importar de todos modos»); valida cada sección con su validador real; **migra** (gancho) y **avisa** de incoherencias cruzadas (TAGs inexistentes, etc.).
* **Vista previa → selección de secciones → confirmación → aplicación transaccional** (instantánea, aplicar, restaurar todo si algo falla). Nunca guarda en el PLC, no toca salidas ni consignas, sin `eval`.
* Pruebas: `t_e9_5_integral` 58 PASS (round-trip de los ejemplos reales, determinismo, exclusiones, hostiles, transaccionalidad); Chromium 17 PASS (descarga real, vista previa, rechazo de hostiles, reversión, **cero escrituras al PLC**).

## 5. C — Motor de simulación de procesos

Detalle completo en `Arquitectura_motor_procesos_E9.md` y `Formato_modelos_fisicos_E9.md`. Puntos clave:

* **Un solo runtime.** Tras cada `plcScan()` el simulador llama al motor: lee Y1…Y4/PWM1…PWM4, avanza el modelo y escribe sensores en X1/X2/AI0 (para el scan siguiente). Luego TAGs, HMI, alarmas, tendencias y diagnóstico leen las señales observables como siempre. **No se modificó el runtime del PLC.**
* **Determinista:** paso fijo de 10 ms con reloj virtual; independiente del repintado; N× = N pasos por scan; ruido con semilla.
* **Seguro por construcción:** el esquema no tiene ningún campo capaz de escribir una salida; las fórmulas usan el evaluador seguro `HmiExpr` (lista cerrada, sin `eval`/`new Function`); modelo ≤ 64 KiB, ≤ 48 elementos.
* **Propiedad de entradas y origen visual:** las entradas gobernadas por el modelo quedan bloqueadas para el panel manual y rotuladas «origen: MODELO».
* **Fallas simuladas** siempre rotuladas (aviso «no es una falla real» + [SIMULADA]); el diagnóstico **no** las recibe.
* **Errores numéricos:** se conserva el último valor; a los 3 pasos seguidos el motor se detiene.
* Pruebas: `t_e9_5_process` 76 PASS (incluye hostiles y lazo cerrado con el runtime real del simulador en un `vm`), `t_e9_5_stress` 22 PASS (600 000 pasos, 600 modelos mutados sin excepciones, separación del firmware), Chromium `t_e9_5_process_ui` 31 PASS con capturas.
* **No está en el firmware ni en `firmware/data/`** (comprobado por prueba).

## 6. D — Ejemplos integrales y diagnóstico

Cinco proyectos en `examples/integrales/` (generados por `tools/build_integral_examples.js`, que arma el programa FBD con el **editor real** en jsdom): tanque con bomba, portón corredizo, cinta transportadora, semáforo de cruce y horno con termostato (máquina personalizada). Cada uno trae PLC + HMI + TAGs + alarmas + tendencias + reglas de diagnóstico + modelo físico con fallas simuladas.

`t_e9_5_examples` (87 PASS) ejecuta **el programa de cada ejemplo** contra su modelo en el runtime real y comprueba, entre otros:
* Tanque: el nivel oscila 20–80 % por control del PLC; con la fuga simulada el diagnóstico levanta «bomba en marcha sin que suba el nivel».
* **Portón (caso solicitado):** con el atasco simulado el motor queda energizado y la hoja inmóvil; a los 15 s el diagnóstico levanta *«no llega al final de carrera de abierto»* usando **solo** ABRIR, MOTOR_ON y FC_ABIERTO; el incidente no menciona la falla simulada ni el estado interno.
* Cinta: paro de emergencia y térmico desenergizan el motor; la sobrecarga dispara el térmico a 70 °C.
* Semáforo: ciclo verde 3 s / amarillo 3 s / rojo 6 s, nunca dos luces, amarillo intermitente deshabilitado; sin realimentación en el programa.
* Horno: regula 110–128 °C; con la sonda trabada en 0 la temperatura **real** supera los 195 °C mientras el PLC no ve sobretemperatura, y el diagnóstico detecta el síntoma por señales observadas.

**Hallazgo y corrección:** al construir estos ejemplos se detectó que el snapshot SCADA del simulador (`plc_sim_scada.js`) reportaba Y2–Y4 como Y1. Corregido (índice por nombre de nodo) con prueba de regresión (E8). El firmware no estaba afectado.

## 7. Almacenamiento y memoria

Particiones **sin cambios** (SPIFFS 2 293 760 B, sin LittleFS); GZIP se mantiene. Web: 49 archivos, 456 936 B distribuidos, estimación SPIFFS 516 864 B (+23 552 B respecto de E9.4) = 22,5 % de la partición; **libre sin asignar 40 192 B** (antes 63 744 B). La reserva de proyectos (589 824 B) cubre el peor caso de tres archivos de 192 KiB. Recursos del simulador (≈ 38,8 KB + ejemplos) fuera de SPIFFS. Detalle y cifras: `Informe_memoria_almacenamiento_E9_5.md`.

## 8. Verificación

* `tests/run_all.sh` (63+ baterías Node, navegador real) y hostino (19 baterías) — ver `resultados_E9_5.log`.
* `verify_clean.sh` desde una extracción limpia del ZIP — resultado en `resultados_E9_5.log` y en el mensaje de entrega.
* Las pruebas anteriores se conservaron; se agregaron `t_e9_5_fence` (28 + 14 navegador), `t_e9_5_proj` (31), `t_e9_5_integral` (58), `t_e9_5_process` (76), `t_e9_5_examples` (87), `t_e9_5_stress` (22), hostino `t_proj` (89), navegador `t_e9_5_proj_ui` (24), `t_e9_5_integral_ui` (17), `t_e9_5_process_ui` (31).
* No se debilitó ningún control para lograr verde; no hay pruebas omitidas contadas como aprobadas.

## 9. Cambios en archivos clave

Firmware: `scada_proj.h/.cpp`, `scada_proj_http.cpp`, `PLC_CORE_MDE.ino`, `scada_api.cpp` (fw `6.8.0-e9.5`). Navegador: `scada_hist.js`, `scada_sup.js`, `scada_proj.js`, `scada_proj_ui.js`, `plc_integral.js`, `scada.html`. Simulador: `sim_process.js`, `sim_process_ui.js`, `sim_process_examples.js`, `procesos.html`, `plc_sim_scan.js` (gancho), `plc_sim_scada.js` (corrección del snapshot), `sim_panel.js`, `simulador.html`. Herramientas: `tools/build_integral_examples.js`. Pruebas y documentos: ver `CHANGELOG.md`.

## 10. Pendientes y limitaciones

Ver `Limitaciones_y_pendientes_E9_5.md` (seguridad, límites provisionales a medir, motor de bajo orden, solo Chromium, sin ESP32 físico) y `Checklist_E9_5.md`.
