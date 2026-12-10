# Revisión focalizada previa a E9.2 — E9.1-D (versión 6.4.1-e9.1d)

> Estado: **PENDIENTE DE COMPILACIÓN Y VALIDACIÓN EN ESP32 FÍSICO.** Todo lo medido aquí se midió en HOST (clases de evidencia [V] verificado en host, [P] por análisis, [E] estimación, [X] no verificable en este entorno). Un resultado de host no equivale a una compilación ni a una ejecución en ESP32. Siguen sin poder verificarse ([X]): cppcheck, `-m32`/multilib, Arduino CLI, ocupación real de partición/SPIFFS, heap real, comportamiento del planificador FreeRTOS en 2 núcleos.

Alcance: cuatro puntos pedidos tras E9.1-C. Se corrigieron los de bajo impacto y se agregaron pruebas; lo que exigiría cambios arquitectónicos se documenta con alternativas y riesgos. No se tocaron `plc_state.*` (base E8 protegida) ni la infraestructura de pruebas, salvo una falla simulada nueva en el shim de SPIFFS.

## R1 — RAM durante la deserialización de TAGs (hallazgo H7) — RESUELTO en lo esencial

**Distinción previa:** la capacidad SPIFFS (almacenamiento flash, ~1,4 MB en la partición supuesta) no es RAM. El problema era el *heap*: `tagsFromJSONEx` creaba un `DynamicJsonDocument` de ≈ 92 KB en **un único bloque contiguo**, además del búfer de lectura del archivo (≤ 48 KiB). En un ESP32 con heap fragmentado (WiFi/WebServer activos) un bloque contiguo de ese tamaño puede no existir aunque haya RAM libre total.

**Cambio (`plc_tags.cpp`):** lectura progresiva en tres pasadas sobre el texto ya presente en memoria, sin copiar el documento:
0. validación estructural completa (analizador recursivo estricto, profundidad ≤ 10, sin asignar memoria) + conteo de elementos;
1. validación de **cada registro** `{…}` con un `StaticJsonDocument<1280>` reutilizado (registro ≤ 1024 B), marcando `seen[]` y, en modo estricto, los nombres efectivos (`g_eff`);
2. aplicación registro por registro (mismos bytes, analizador determinista: no puede fallar si 0 y 1 pasaron).

Se conserva: transaccionalidad (nada cambia si algo falla), códigos y mensajes (`TAGS_ERR_*`), tope de 48 KiB, orden de errores (JSON mal formado se detecta *antes* que errores de campo, como con el documento completo), AO/RAO ignorados, nombres/comentarios largos truncados como antes.

**Medido en host [V] (`t_oom`):** peor caso de 232 TAGs (46 070 B): mayor petición de heap durante el análisis **0 B** (antes ≈ 92 KB), pico 0 B. RAM estática añadida ≈ 3 KB (`g_doc` 1280 B, `g_rec` 1025 B, `g_eff` 5568 B solo se usa en modo estricto, `g_seen/g_used` 464 B) frente a los ≈ 4,6 KB del arreglo `items[]` que desaparece. **[X]** el consumo real en ESP32 no se midió.

**Cambios de comportamiento deliberados (documentados):** un registro individual > 1024 B se rechaza con `TAGS_ERR_CAP` ("registro demasiado largo"); el serializador emite ≤ ~500 B por registro, así que ningún archivo propio se ve afectado. Un registro con claves desconocidas de gran tamaño anidado puede dar `TAGS_ERR_CAP`. Claves del objeto raíz repetidas: vale la primera `"tags"`. Se acepta solo JSON estricto (ya no comillas simples ni comentarios que toleraba ArduinoJson); el editor web y el simulador generan JSON estándar.

**Residual (no resuelto, se documenta):**
- `readAll()` aún reserva un búfer contiguo de hasta 48 KiB para leer `/tags.json` (con el tope previo `TAGS_JSON_MAX_IN` que impide reservar el tamaño de un archivo corrupto/enorme; ver P05). El cuerpo de `POST /tags/save` también llega como `String` completo de `WebServer` (`server.arg("plain")`).
- Alternativa (cambio mayor, no aplicado): lector que recorra el `File` con 3 aperturas/`seek` en una ventana de 512 B y un tokenizador con estado, y limitar `/tags/save` a trozos con `HTTPUpload`. Riesgo: más código nuevo en un camino estable, y los registros que cruzan el borde de la ventana. Beneficio: el pico baja a ≈ 3 KB totales. Recomendación: evaluarlo solo si la medición real en ESP32 muestra fallos de reserva de 48 KiB.
- El barrido de inyección de fallos de `malloc` ya no ejerce el análisis (no asigna); sigue ejerciendo `readAll` (asignaciones 1–6 en carga).

## R2 — Concurrencia apStart()/apStop() y WebServer (hallazgo H8) — RESUELTO

**Antes:** `ledTask` (Core 0) llamaba `apStart()/apStop()`, es decir `server.begin()/stop()`, `WiFi.softAP*`, `WiFi.mode`, mientras `loopTask` ejecutaba `server.handleClient()`. `WebServer` de Arduino-ESP32 no es seguro entre hilos: era una operación concurrente sobre sus recursos (sockets, `_currentClient`, listas de manejadores).

**Después:** `wifiSync()` concilia el AP con la intención y se llama **solo desde `loop()`** (loopTask), justo antes de `server.handleClient()`; `setup()` también corre en loopTask. `ledTask` solo registra la intención con `wifiToggle()` (compare-and-swap atómico; ya no se pierde una pulsación concurrente con `/wifi/toggle`) y lee `apIsUp()` para el LED. `/wifi/toggle` responde y el AP cambia en la iteración siguiente, **ya enviada la respuesta**. Efecto colateral positivo: cierra además la ventana en la que el AP se bajaba durante el envío de otra respuesta.

**Pruebas [V]:** invariante de código `check_ap_single_task.py` (apStart/apStop solo desde `wifiSync`/`setup`; `server.begin/stop`, `WiFi.softAP*`, `WiFi.mode` solo dentro de ellas; falla sobre el `.ino` de E9.1-C con 2 violaciones en `ledTask`); escenario TSan **D** (hilo "led" conmutando y leyendo + hilo loop + hilo PLC): 0 carreras, el AP vuelve a levantar y baja a pedido.
**Alternativas descartadas por ahora:** una tarea dedicada de red con cola (cambio de arquitectura: mover `handleClient` y `modbusPoll` a otra tarea); mutex alrededor de `WebServer` (invasivo, no cubre `WiFi.*`). **Límite [X]:** el modelo de hilos de host no es FreeRTOS en 2 núcleos.

## R3 — Carrera considerada benigna sobre `plcMode` (hallazgo H9) — JUSTIFICACIÓN Y CORRECCIÓN

**Justificación técnica de por qué era una carrera real, aunque de bajo efecto:**
- `volatile` solo obliga al compilador a generar el acceso; **no** da atomicidad garantizada por el lenguaje, **no** da orden respecto de otras escrituras y **no** crea relación *happens-before* entre tareas. En C++ una carrera sobre un `volatile` no atómico sigue siendo comportamiento indefinido formalmente y TSan la informa (lo hizo: 1 reporte en el escenario B).
- Por qué en la práctica era benigna en el ESP32 [P]: `PLC_MODE` es un `enum` de 32 bits alineado, y en Xtensa un `l32i/s32i` alineado no se desgarra; el modo es una sola bandera y las decisiones peligrosas (energizar salidas) están protegidas por `plcMutex` y por la re-verificación de FASE 4 del scan; el peor caso es un scan de retraso (10 ms), no un estado corrupto.
- Por qué eso no bastaba: dependía de propiedades de arquitectura y compilador no declaradas, y del orden de otras variables (por ejemplo, publicar un programa nuevo antes de pasar a RUN no tenía garantía de orden).

**Corrección (bajo impacto):** `firmware/plc_mode.h` (nuevo; `plc_state.*` intacto) con `plcModeGet()` = *load-acquire* y `plcModeSet()` = *store-release* mediante `__atomic_*` de GCC (soportados para 32 bits en el toolchain Xtensa; **[X]** no compilado para ESP32 aquí). Se reemplazaron todos los accesos en `plc_runtime.cpp`, `plc_control.cpp`, `scada_cmd.cpp`, `scada_api.cpp` y `.ino`. Tampoco reemplaza a `plcMutex`: la exclusión de salidas sigue dependiendo del mutex y de la guarda de FASE 4.
**Evidencia [V]:** TSan escenario B ahora informa **0** carreras (antes 1 sobre `plcMode`; el script ya no hace excepciones); un mutante con acceso solo-`volatile` vuelve a dar 1 reporte (la prueba detecta la regresión); `t_stop_race`, escenario C y mutantes C01/C02 siguen verdes.

## R4 — Mutantes supervivientes de E9.1-C — AMBOS ELIMINADOS, riesgo evaluado

| Mutante | Qué elimina | Por qué sobrevivía | ¿Riesgo real? | Acción |
|---|---|---|---|---|
| **P02_sin_verificar_tamano** | la verificación `tamaño en disco == bytes escritos` tras escribir `/tags.tmp` | el shim no podía simular una escritura corta que *informa éxito* | **Sí, defensa real.** Un SPIFFS real podría (por error del medio, fallo de GC o corte al cerrar) devolver éxito con menos bytes; sin la verificación se renombraría un `/tags.tmp` truncado sobre `/tags.json` y el respaldo `/tags.bak` perdería el estado bueno en el siguiente guardado. La carga posterior lo detectaría (JSON inválido → recupera `.bak`), pero se habría degradado la cadena de recuperación. | Nueva falla del shim `fsf.silentTruncateAt` (fwrite devuelve éxito y persiste menos). 3 comprobaciones × 4 cortes: ERR_IO, `/tags.json` intacto, sin `/tags.tmp`, recarga = estado anterior. Mutante **muerto**. |
| **P05_sin_tope_48k** | el tope `TAGS_JSON_MAX_IN` al leer el archivo (`readAll`) | `tagsFromJSONEx` repite el tope (segunda guarda) → conducta observable idéntica | **Sí, pero de memoria, no funcional.** Sin la primera guarda, un archivo corrupto de MB se leería entero a un `malloc(size+1)` antes de ser rechazado: OOM/fragmentación y posible reinicio en arranque. | `t_oom`: archivo de 2 MiB, la mayor petición de heap debe ser ≤ tope+1 y la carga cae a respaldo/defaults. `mutation_persist.sh` ahora ejecuta P05 contra `t_oom` (con `--wrap=malloc`). Mutante **muerto**. |

Resultado: mutación de persistencia **7/7 muertos**, concurrencia 2/2 (C02 actualizado al nuevo accesor), 12 + 7 + 2 + 7 sin supervivientes.

## Estado de hallazgos tras esta revisión
- H7 (RAM TAGs): **cerrado en lo esencial**; residual BAJO documentado (búfer de lectura ≤ 48 KiB, cuerpo de `/tags/save`).
- H8 (AP/WebServer): **cerrado**.
- H9 (plcMode): **cerrado** (atómico acquire/release; TSan limpio).
- P02/P05: **cerrados**.
- H10–H12 (BAJO) se mantienen como en `docs/Limitaciones_validacion_firmware.md`.
- **No quedan hallazgos críticos ni altos sin resolver** en lo verificable en host; E9.2 queda habilitado según la condición indicada.

## Reproducción
`ARDUINOJSON=/ruta/ArduinoJson/src sh tests/hostino/run_hostino.sh` (MUTATION=1 para los mutantes), `sh tests/hostino/mutation_persist.sh`, `sh tests/hostino/mutation_conc.sh`. Resultados completos de esta corrida: `docs/resultados_E9_1D.log` (generado en la verificación final).
