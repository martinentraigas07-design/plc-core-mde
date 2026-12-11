# Informe técnico — PLC-CORE-MDE 6.10.0-rc.1 — E10 (Sesión 2 y cierre)

## 0. Estado (categorías separadas)
| Categoría | Estado |
|---|---|
| Desarrollo | **Completado** (bloques A–L; ver §2 y las excepciones del §10) |
| Pruebas en host (firmware real compilado en computadora con shims de GPIO/LEDC/WiFi/SPIFFS/reloj) | **Realizadas** (§5) |
| Pruebas de navegador (Chromium de escritorio, contra simulador y contra el firmware real vía proxy) | **Realizadas** (§5) |
| Compilación para ESP32 | **PENDIENTE**: este entorno no tiene `arduino-cli`, `pio` ni la cadena `xtensa-esp32-elf`, y las descargas están bloqueadas por el proxy. Ver §7 |
| Validación física (ESP32, Raspberry Pi, RF, motores) | **PENDIENTE** |

La compilación de host (`tests/hostino`) **no** es compilación para ESP32. Chromium de escritorio **no** es un Raspberry Pi físico. Los mocks **no** representan el comportamiento de radio. No se publicó nada en GitHub; no se creó tag ni release.

## 1. Diagnóstico inicial y auditoría
Se partió de E9.6 (6.9.0-rc.1) y de la entrega intermedia E10-S1. La auditoría independiente de S1 produjo los hallazgos A.1–A.5, todos tratados:
- **A.1** STOP dejaba el duty PWM activo → ahora cero en las 4 salidas locales; un scan en vuelo no las re-energiza.
- **A.2** estado efectivo vs lógico mezclados → TAGs `DO` (efectivo) y `DL` (lógico), snapshot `ef`.
- **A.3** falsos aprobados en la infraestructura de pruebas → veredictos endurecidos, scripts de navegador con `sys.exit(t.done())`, ejecutor común, rechazo de 0 pruebas.
- **A.4** regresión de zoom/altura → corregida por su causa (`.hmi-gbar` altura integral).
- **A.5** identificador de versión sincronizado (§3).

## 2. Cambios por bloque
- **B** El PLC controla; la HMI es un cliente web. Política de pérdida de comunicación: `docs/Politica_STOP_modulos_Modbus_E10.md`.
- **C** `/` selector (HMI — Operación / Ingeniería); `/hmi` kiosco; `/config` Ingeniería con navegación y puerta de autenticación. `/index.html` sigue siendo el Inicio de Ingeniería.
- **D** Autenticación real en firmware (`plc_auth.*`, `plc_auth_http.*`): PBKDF2-HMAC-SHA256 (2000 iteraciones, sal de 16 B) en `/auth.json` transaccional; sesiones (4 ranuras, 15 min de inactividad, 8 h absolutas, token de 128 bits, cookie `plc_sid` HttpOnly SameSite=Strict o cabecera `X-PLC-Session`); bloqueo tras 5 fallos (30 s, se duplica hasta ×8); cambiar la contraseña invalida las demás sesiones; todo endpoint que modifica exige sesión y `X-PLC-Action: 1` (19 endpoints verificados con y sin token falso); archivos privados no se sirven estáticamente. Contraseña de desarrollo `123456` (configurable, no apta para instalaciones definitivas; distinta del PIN del SCADA). Sin contraseñas, sesiones ni claves en proyectos exportados.
- **E** El proyecto SCADA guardado en el PLC es la fuente de verdad; `/hmi` lo carga al iniciar, al cambiar la versión y al recuperar el enlace. Asistente de vinculación con nombres claros.
- **F** PWM: el valor mostrado es el duty aplicado (no velocidad medida); dirección + duty se representan con dos señales; sin driver de puente H.
- **G** WiFi AP / STA / AP+STA (`plc_wifi.*`): máquina de estados no bloqueante; solo `loopTask` toca WiFi/WebServer (verificado por `check_ap_single_task.py`, 27/0); el AP vuelve de inmediato si cae la red; la clave de la red no se devuelve ni se exporta.
- **H** HMI probada a 800×480, 1024×600, 1280×720 y 1440×900, táctil emulado, indicación permanente de pérdida de enlace.
- **I** El simulador mantiene un único runtime (`SimState` compartido), sin contraseña, solo virtual; acceso a la HMI desde Inicio y desde la barra.
- **J** Manual ampliado (HMI vs Ingeniería, seguridad, WiFi, PWM/STOP, creación del SCADA, Raspberry/kiosco, limitaciones); los cinco ejemplos integrales se conservan sin cambios. **No se agregó el sexto ejemplo PWM opcional** (era optativo; el PWM queda cubierto por `t_e10_pwm` y `t_stop_pwm`).
- **K** Compatibilidad: formatos de proyecto/IR/API sin cambios de versión; compiladores FBD/Ladder, conversión, semántica de timer/counter/flip-flop y orden determinista intactos.
- **No implementado, por instrucción**: Ethernet, HMI por Modbus RS485, LVGL, Nextion, firmware HMI independiente, módulos nuevos, dependencia de Internet, servidores externos.

## 3. Versión
`6.10.0-rc.1 — E10` en `VERSION`, `scada_api.cpp` (`info.fw`), simulador (`info.ver`), `js/ui/version.js` (Inicio, Acerca de, Manual, portal), `build_info.json`, README, SECURITY, THIRD_PARTY_NOTICES, CHANGELOG. `.nojekyll` en la raíz del paquete. Prueba: `t_e10_s2_version`.

## 4. Archivos protegidos modificados (manifiesto E8)
| Archivo | Hash anterior (S1) | Hash nuevo | Motivo / funciones | Pruebas |
|---|---|---|---|---|
| `firmware/plc_io.cpp` | `155e262e…ab8ad` | `c3f35eaf…ccf0` | `outInhibit` atómico, `plcOutputsInhibit/ForceOff/Enable/Inhibited`, duty aplicado a 0 en `plcIOInit`; sin cambio de pines, frecuencia ni resolución | `t_stop_pwm` 126/0, `t_e10_pwm` 92/0, TSan A/B/D |
| `firmware/plc_io.h` | `b1d2baa3…4e2d` | `e2c4499c…4750` | declaraciones de lo anterior | ídem |
`plc_control.cpp` no figuraba en el manifiesto (cambió: `plcStop/plcRun/plcReload`). El manifiesto se actualizó solo para estas dos líneas, con la nota en el propio archivo.
**Hallazgo corregido en esta sesión:** la primera versión de `plcStop()` escribía los GPIO desde el hilo web mientras un scan podía estar escribiendo (carrera de datos que ThreadSanitizer detectó en los escenarios B y D). Ahora el STOP solo marca la inhibición (atómica) y los pines se apagan con el scan terminado (o vencidos 50 ms); TSan A/B/D quedan sin carreras.

## 5. Pruebas (resumen; el detalle está en los logs entregados)
- `tests/run_all.sh`: 93 baterías (Node + navegador real) + 23 de hostino. Entre ellas `t_e10_pwm` 92/0, `t_e10_meta` 15/0, `t_e10_s2_version` 17/0.
- Pruebas heredadas que hubo que actualizar por diseño E10 (no se debilitó ninguna comprobación): contador de TAGs 35→39 (`DL`), `/` ahora es el portal, rutas limpias `/hmi` y `/config`, rutas del firmware repartidas en `plc_auth_http.cpp`, barra del simulador de 9 páginas, `collectHeaders` en `radioHook`, presupuesto SPIFFS (§6). `t_e9_3_sup` B2 esperaba el repintado del resumen de alarmas con una pausa fija de 200 ms: se espera ahora el siguiente ciclo de la página (hasta 5 s) y se verifica lo mismo.
- Hostino (firmware real en host): 23 baterías, 0 fallidas — `t_auth` 104/0, `t_wifi` 50/0, `t_stop_pwm` 126/0, `t_http` 34/0, `t_gzip` 75/0, `t_proj` 89/0, `t_proj_sec` 39/0, `t_conc` 213/0, `t_persist_fault` 44/0, OOM 33/0, hilos TSan A/B/D sin carreras, hilos C (STOP con scan en curso: 0 re-energizaciones).
- Navegador (Chromium real): `t_e10_s2_fw` (firmware real vía proxy) 42/0; `t_e10_s2_sim_hmi` 10/0; `t_e10_console` 29/0; `t_e10_wizard` 18/0; auditoría de UI 6/0 y el resto de las baterías E9.
- Pruebas de STOP/PWM: duty 3000 → 0 en STOP → 3000 al volver a RUN, verificado en simulador, en host y en navegador contra el firmware.
- Seguridad: matriz de 19 endpoints protegidos (sin sesión y con token falsificado → 401), endpoints públicos, bloqueo, caducidad, cambio de contraseña, archivos privados no servidos.
- Capturas reales de Chromium: portal, error de inicio de sesión, `/config`, HMI 800×480/1024×600/1280×720/1440×900, HMI en STOP, HMI «SIN ENLACE», WiFi y seguridad, sesión cerrada, y simulador (Inicio y HMI).

## 6. Almacenamiento
`firmware/data`: 57 archivos, 499 697 B distribuidos (fuentes 1 510 620 B; 56 en gzip, −66,9 %); estimación SPIFFS 545 280 B = 23,8 % de la partición E9 (2 240 KiB). Presupuesto: libre tras reservas 53 248 B. Para que el presupuesto cierre se redujo la reserva «gráficos propios» de 256 a 192 KiB (el firmware no tiene endpoint de carga de gráficos). **Es una estimación**, no una medición en equipo; medir con `SPIFFS.usedBytes()`. Salida en `almacenamiento_y_memoria.txt`.

## 7. Compilación ESP32 (pendiente) — procedimiento reproducible
Requisitos: núcleo `esp32` 2.0.17, ArduinoJson 6.21.x, `firmware/partitions.csv`. `arduino-cli compile --fqbn esp32:esp32:esp32 firmware` (o IDE 1.8.19 renombrando la carpeta a `PLC_CORE_MDE`). Riesgos conocidos sin verificar: las firmas de la API WiFi STA (`WiFi.begin/status/localIP/RSSI/mode/disconnect`) no se pudieron contrastar con los encabezados reales (no están vendorizados), `esp_system.h` (`esp_random`), uso de pila de `plc_auth` (PBKDF2 en el hilo `loopTask`, ~2000 iteraciones: medir tiempo de login real en el ESP32), y tamaño del binario frente a la partición de 1728 KiB.

## 8. Límites y advertencias
HTTP sin TLS: credenciales y sesión no están protegidas criptográficamente en tránsito (solo LAN controlada, nunca expuesto a Internet). STOP no es una parada de emergencia certificada; el producto no se declara apto para instalaciones industriales certificadas. Las salidas de módulos Modbus remotos no las gobierna el programa y STOP no afirma nada sobre ellas. La clave WiFi de la red se guarda en claro en `/wifi.json` (necesaria para asociarse) y nunca se devuelve ni exporta. Alarmas y tendencias de la HMI viven en el navegador. El motor de simulación de procesos no está en el firmware.

## 9. Reproducir
`ARDUINOJSON=<ruta>/ArduinoJson/src sh tests/run_all.sh` (Node + hostino + navegador; ver cabecera del script). Reconstruir la web: `node tools/build_web.js` y `--check`.

## 10. Excepciones y pendientes honestos
Sexto ejemplo PWM (optativo) no incluido; compilación ESP32 y validación física pendientes; personalización operativa limitada de la HMI no implementada (la HMI solo opera lo diseñado en Ingeniería); WiFi STA no probado con radio real.
