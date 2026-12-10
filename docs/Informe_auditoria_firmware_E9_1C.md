# Informe de auditoría del firmware — E9.1-C (versión 6.4.0-e9.1c)

**Estado del firmware: PENDIENTE DE COMPILACIÓN Y VALIDACIÓN EN ESP32 FÍSICO.**
Nada de lo que sigue es una compilación para ESP32 ni una prueba en hardware. Clases de evidencia: **[V]** verificado en host con el código real;
**[P]** revisión de código/documentación, no ejecutada; **[E]** estimado; **[X]** no se pudo hacer en este entorno.

## 1. Objetivo y alcance
Buscar defectos que las 43 baterías Node y las 55 comprobaciones de Chromium de E9.1-B **no** detectaban, sin compilador de ESP32 ni hardware.
Método: compilar el `.ino` COMPLETO y todos los `.cpp` en host contra las **fuentes reales de Arduino-ESP32 2.0.17** (WebServer, FS/VFS, WString, Print, Stream, IPAddress…) con shims
estrictos solo para lo que depende del SoC; ejecutar los **handlers HTTP reales**; análisis estático; sanitizadores; fuzz con oráculo independiente; fallos de SPIFFS; mutación.
El número de pruebas no se usa como criterio de calidad: el criterio es qué defectos aparecieron y si las pruebas los detectan (mutación).

## 2. Hallazgos (clasificación CRÍTICO / ALTO / MEDIO / BAJO)
| ID | Sev. | Hallazgo | Origen | Estado |
|----|------|----------|--------|--------|
| H1 | **ALTO** | `plc_tags.cpp` declaraba `static const char* HEX`. `HEX` es una **macro** (=16) de `Print.h`; el archivo incluye `SPIFFS.h`/`Arduino.h`, así que **no compilaba** en el IDE (`expected unqualified-id before numeric constant`). Lo detectó la compilación contra los headers reales. | E9.1-B | **Corregido** (`kHexDigits`) [V] |
| H2 | **ALTO** | `typedef … ScadaPostFn` estaba **después** de la primera función; el IDE 1.8.19 inserta los prototipos antes de la primera función y `scadaPost(ScadaPostFn)` queda con un tipo no declarado. Reproducido emulando la generación de prototipos. | E9.1-B | **Corregido** (typedef al inicio del sketch) [V] |
| H3 | **ALTO** | **STOP con un scan en curso deja salidas energizadas indefinidamente.** `plcStop()` no tomaba `plcMutex`, y la FASE 4 del scan escribía salidas aunque ya hubiera llegado un STOP; en STOP el scan no vuelve a tocar las salidas. Reproducido de forma determinista (preempción dentro de `plcScan`) y como carrera con hilos reales. | E8 (heredado), agravado por `scadaCmdClearAll` | **Corregido**: guarda de modo en FASE 4, `plcStop()` espera el scan (≤50 ms, sin bloquear el STOP si no lo logra), accesos volátiles a `plcMode` [V] |
| H4 | MEDIO | Aritmética de tiempo con `unsigned long`/`long`: correcta en ESP32 (32 bits) pero no verificable en un host de 64 bits y frágil. | E9.1 | **Corregido** (`uint32_t`/`int32_t` explícitos) [V] |
| H5 | MEDIO | La **sesión** SCADA (token, lease) sobrevivía a un STOP: en STOP el scan no corre y el lease no vencía; tras ~24,8 días un token viejo habría vuelto a ser válido (`timeReached` con signo). | E9.1 | **Corregido** (`scadaCmdEndSession()` en STOP y recarga; el simulador JS hace lo mismo) [V] |
| H6 | MEDIO | Laguna de pruebas hallada por mutación: cambiar `>` por `>=` en el comparador **no** hacía fallar ninguna batería (no había valores límite). | E9.1-B | **Corregido** con `t_e9_1c_equiv.js` [V] |
| H7 | MEDIO | **Memoria**: analizar el peor caso de TAGs (232 TAGs, 46 070 B de JSON) pide **un solo bloque de ≈92 248 B** (documento ArduinoJson) más el búfer de lectura (≈46 KB) → ≈138 KB simultáneos. En un ESP32 con WiFi puede no haber ese bloque contiguo. El fallo es **limpio y transaccional** (barrido OOM [V]) pero la función no estaría disponible. | E9.1-B | **Abierto** — requiere medir el heap real [X]; ver `Informe_memoria_y_concurrencia.md` |
| H8 | MEDIO | `apStart()/apStop()` se invocan desde `ledTask` (Core 0) mientras `server.handleClient()` corre en `loopTask`: carrera potencial sobre el servidor WebServer. Revisión de código; **no reproducible en host**. | E8 | **Abierto** [P] |
| H9 | BAJO | Carrera de datos benigna sobre `plcMode` (palabra alineada, acceso volátil) entre `plcStop/plcRun` y `plcScan`; TSan la reporta (única, identificada por variable). | E8 | Documentado, aceptado [V] |
| H10 | BAJO | PIN comparado con `strcmp` (no constante en tiempo) y bloqueo de 30 s tras 5 PIN erróneos permite **denegar** el armado a quien envíe PIN falsos. Comandos deshabilitados de fábrica. El PIN `0000` no es seguridad. | E9.1 | Documentado |
| H11 | BAJO | `/save` usa remove+rename (no atómico); recuperación por `/program.tmp` ya existente. | E8 | Documentado |
| H12 | BAJO | `plc_modbus.cpp`: `%lu` con `uint32_t` (mismo tamaño en Xtensa) y `req[24]` sin validar `qty` (>120 desborda). Sin cambios desde E8. | E8 | Documentado |
| H13 | BAJO | Comentario incorrecto "loop … Core 0": `loopTask` corre en `ARDUINO_RUNNING_CORE` (por defecto Core 1, el mismo que el task PLC). | E9.1 | **Corregido** (comentario); el diseño es seguro con Core 0 o 1 [P] |
| H14 | BAJO (upstream) | `HTTP_ANY=(HTTPMethod)255` del WebServer real provoca un aviso `-fsanitize=enum`; no es del firmware. | Arduino-ESP32 | Justificado; solo ese chequeo desactivado |

**Sin hallazgos CRÍTICOS.** Todos los ALTOS confirmados están corregidos. Los MEDIOS abiertos (H7, H8) no pueden resolverse sin ESP32 y quedan documentados.

## 3. Cambios de expectativa en pruebas (justificados)
Tres aserciones esperaban `-5 / plc_stopped` al enviar un comando en STOP (`t_e9_vcmd`, `t_e9_vset` ×2). Como STOP ahora cierra la sesión (H5), la respuesta es `-2 / not_armed`;
sigue **rechazándose** el comando. Se añadió una aserción nueva: armar en STOP devuelve `-5 plc_stopped`, el token viejo falla con `-2` tras volver a RUN y re-armar funciona.
No se borró ni debilitó ningún chequeo semántico.

## 4. Cumplimiento de los criterios de §17
Auditoría diferencial (`Inventario_cambios_firmware_E8_E9.md`) ✔ · `.ino` validado hasta donde es posible (compilación de host con fuentes reales, no ESP32) ✔ ·
compatibilidad 2.0.17 ✔ · análisis estático ✔ · sanitizadores ✔ · concurrencia ✔ (modelo; ver límites) · desbordamiento de `millis()` ✔ · estrés ✔ · persistencia ✔ (modelo) ·
seguridad ✔ · equivalencia C++/JS ✔ · regresión completa ✔ · críticos/altos sin resolver: **ninguno**. Limitaciones: `Limitaciones_validacion_firmware.md`.
