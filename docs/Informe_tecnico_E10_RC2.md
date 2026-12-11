# PLC-CORE-MDE — Informe técnico 6.10.0-rc.2 — E10
## Auditoría independiente y cierre técnico definitivo

Candidato: **6.10.0-rc.2 — E10**, construido exclusivamente a partir de `PLC-CORE-MDE_E10_FINAL.zip` (SHA-256 `9180982a2e8c70d38269c76a56ab837ec7c4335437a0e5f9f5d3293f0026bdf1`, 6.10.0-rc.1).
No se publicó nada en GitHub, no se modificó ningún repositorio remoto, no se inició E11, no se agregaron dependencias.

> **Estado, por categorías (no se mezclan):**
> | Categoría | Estado |
> |---|---|
> | Desarrollo | **Completado** (2 defectos corregidos, ejemplo 6, documentación) |
> | Pruebas en host (Node, hostino con fuentes reales + Arduino-ESP32 2.0.17 + ThreadSanitizer/ASan/UBSan) | **Aprobadas** |
> | Pruebas de navegador (Chromium real) | **Aprobadas** |
> | Compilación para ESP32 (Arduino-ESP32 2.0.17 + ArduinoJson 6.21.x) | **NO REALIZADA**: no hay toolchain Xtensa/arduino-cli/PlatformIO en el entorno y las descargas están bloqueadas. La compilación de host con shims **no equivale** a compilar para ESP32. |
> | Validación física (ESP32, cargas, osciloscopio, Raspberry) | **PENDIENTE** (lista en §9) |
>
> Candidato a publicación cuando las pruebas de software pasan; **no se declara «validado para PLC físico»** hasta compilar y probar en hardware.

---

## 1. Defecto 1 (crítico) — STOP vs. escritura PWM / digital

### 1.1 Causa
`plcWritePWM()` y `plcWriteOutput()` (`plc_io.cpp`) leían la bandera de inhibición y *después* escribían el pin/LEDC. `plcStop()` (en otra tarea) podía intercalarse entre la comprobación y la escritura: STOP ponía a cero y la escritura ya decidida lo reponía. Una bandera atómica no cierra esa ventana (comprobar-y-luego-escribir no es atómico).

### 1.2 Reproducción previa (sobre el código RC1)
`tests/hostino/t_stop_atomic.cpp` con `-DREPRO_OLD` intercepta `ledcWrite`/`digitalWrite` (`schedHook`) y dispara el STOP exactamente entre la comprobación y la escritura. Resultado sobre RC1: **46 fallas** (`evidencia/repro_defecto_STOP_PWM_sobre_RC1.log`), incluida la reportada por el auditor: tras STOP el hardware simulado vuelve a duty 2048 mientras el estado dice «inhibido».

### 1.3 Corrección
- **Mutex corto `outLock`** (`xSemaphoreCreateMutex`, creado una sola vez en `plcIOInit`): «comprobar inhibición + `ledcWrite`/`digitalWrite`» es una sola sección crítica. No depende solo de una bandera atómica.
- **Tiempo acotado**: los escritores esperan ≤ 5 ms y, si no obtienen el mutex, **omiten** esa escritura (el siguiente scan la repite); `plcStop()` espera ≤ 20 ms. Nunca hay bloqueo indefinido; el scan de 10 ms no espera a nadie.
- **Auto-corrección**: tras escribir, cada escritor re-comprueba la inhibición (dentro de la misma sección crítica) y pone a cero lo suyo.
- **Estado explícito `os`** (`plcOutputsState()`): `0` RUN · `1` STOP **confirmado** (ceros aplicados bajo el mutex) · `2` STOP **pendiente** (no se pudo confirmar: se reintenta en `loop()` con `plcOutputsServicePending()` y **no** se declara desenergizado). Va en el snapshot SCADA (`"os"`); el simulador devuelve `0/1`.
- **DO/pwm/ef efectivos**: el snapshot toma de lo *aplicado* (`plcDigitalApplied`, `plcPwmApplied`), no de lo calculado; `DL` conserva lo lógico.
- RUN y RELOAD reabren las salidas solo después de confirmar (`plcOutputsEnable`); RELOAD: inhibir → forzar a cero → STOP → esperar al scan → recargar → reabrir → RUN.
- Sin cambios de pines, PWM 5 kHz / 12 bits, orden determinista ni semántica FBD/Ladder.

### 1.4 Pruebas obligatorias (todas con el **hardware simulado**, no solo variables internas)
| Escenario exigido | Prueba |
|---|---|
| STOP con escritura PWM pendiente | `t_stop_atomic` (ledcWrite interceptado) |
| STOP con escritura digital pendiente | `t_stop_atomic` (digitalWrite interceptado) |
| Mutex ocupado > 50 ms | `t_stop_atomic`: STOP queda *pendiente* (`os=2`), nada se declara apagado; al liberar se confirma |
| 4 canales PWM | `t_stop_atomic`, `t_stop_pwm`, `t_threads E` |
| Digital + PWM mezclados | `t_stop_atomic` |
| RUN después de STOP / STOP repetido | `t_stop_atomic`, `t_stop_pwm` |
| Recarga con PWM activo | `t_stop_atomic` (STOP en escritura + recarga), `t_threads E` (20 recargas concurrentes) |
| ThreadSanitizer | `t_threads` A, B, C, D, **E** (800 ciclos STOP/RUN/recarga concurrentes: 800 confirmados, 0 pendientes, **0 escrituras físicas tras STOP confirmado, 0 hardware≠0**), sin advertencias TSan |
| SCADA estado efectivo | `t_stop_atomic`, `t_e10_pwm`, `t_e9_fw` (snapshot FW == SIM, `os`) |

Resultado: `t_stop_atomic` PASS 84 / FAIL 0 (asan+ubsan); `t_stop_pwm` 135; TSan limpio.
**STOP no es una parada de emergencia certificada** (documentado en `docs/Politica_STOP_modulos_Modbus_E10.md`, Manual y SECURITY.md).

## 2. Defecto 2 (alto) — Persistencia de la contraseña

### 2.1 Causa y reproducción
`persist()` escribía `/auth.tmp`, **borraba `/auth.json`** y luego renombraba. Si el rename fallaba, el archivo vigente se perdía y, tras reiniciar, volvía a valer `123456`. Reproducido sobre el código RC1 extraído de E10_FINAL (`evidencia/repro_defecto_AUTH_sobre_RC1.log`):
```
primer cambio=0  segundo cambio con fallo de rename=4 (AUTH_IO)
tras reiniciar: 123456 valida=1  clave-uno-1 valida=0  archivos: auth.json=0
DEFECTO REPRODUCIDO
```
`plc_wifi.cpp` tenía el mismo patrón.

### 2.2 Corrección (`firmware/plc_store.{h,cpp}`, usado por auth y WiFi)
Archivos `<raíz>.json` (activo), `.bak` (último válido), `.tmp`; registro `PLCR1 <crc32> <longitud>\n<carga>`.
Guardar = escribir tmp → **releer y verificar** → rotar activo válido a `.bak` (rename, nunca borrar el último válido) → `rename(tmp→activo)`; si falla, restaurar `bak→activo`. Cargar = activo íntegro → respaldo íntegro (se promueve) → **DAÑADO** (existen archivos activo/respaldo pero ninguno íntegro) → **NUEVO** (ninguno). Un `.tmp` solitario nunca se adopta.

Estados de autenticación: **NUEVO** (`123456` solo para la configuración inicial), **CONFIGURADO**, **DAÑADO** (`123456` **no** vale; login ⇒ `423 auth_damaged`; HMI y Monitor de operación siguen funcionando; Ingeniería bloqueada). Cambio exitoso: invalida todas las sesiones; fallido: conserva la contraseña y las sesiones anteriores.

**Procedimiento local de recuperación** (sin ninguna vía remota): SW1 (GPIO 18) sostenido 10 s; `ledTask` solo *marca* la petición y `loop()` la ejecuta **únicamente si el estado es DAÑADO** (borra los registros dañados → NUEVO). Con configuración sana no hace nada. La pulsación conmuta la WiFi al comenzar y la deja como estaba a los 10 s. Contraseña olvidada con configuración sana: recarga de SPIFFS (borra datos).

**Método HTTP**: `authRequire(…, true)` y `login/logout/passwd` exigen sesión + `X-PLC-Action: 1` **+ POST**; GET/PUT/DELETE ⇒ 405 sin efecto (`/wifi/toggle` del Monitor pasó a POST). Ya no depende solo de la cabecera.

**WiFi**: mismo almacén; registro dañado ⇒ AP por defecto (el acceso nunca se pierde; `"store":2`), respaldo recuperado ⇒ `"store":1`; AP/STA/AP+STA, reconexión no bloqueante y retorno al AP sin cambios.

### 2.3 Pruebas (`t_auth_persist.cpp`, 81 comprobaciones; `t_auth` 104; `t_wifi` 51)
Fallo de apertura (8 posiciones), escritura parcial (8 cortes) y **silenciosa** (8), fallo de rename/remove/close, sin espacio, **corte de energía tras cada una de las 41 operaciones** de un cambio y 21 del primer guardado, archivo vacío / basura / truncado / CRC alterado / borrado / basura final con y sin respaldo, recuperación local con SW1 real (`ledTask`), invalidación de sesiones, 36 combinaciones endpoint×método con sesión válida, y las mismas fallas para WiFi; reinicio (`fsPowerCycle`+`setup`) tras cada una. **Mutación**: reinsertando «borrar antes de renombrar» la prueba falla (10 fallas, `evidencia/mutacion_remove_antes_de_rename.log`), por lo que no puede aprobar en falso. Limitación: el SPIFFS es un modelo de host (rename sin sobrescritura, 31 caracteres), no el del ESP32.

## 3. Sexto ejemplo — «Motor con velocidad proporcional (PWM)»
Implementable **sin tocar** bloques, compiladores, IR ni runtime: `vset1 → pwm`, `vcmd1 → rs.S`, `vcmd2 → rs.R`, `rs → output2`. Consigna virtual VS0 (0–100 %), Y1 = PWM1, Y2 = habilitación del puente (PARAR domina), SCADA con deslizador, aguja/valor en %, barra PWM, lámpara, motor gráfico (rotor con giro proporcional), alarma, tendencia y regla de diagnóstico; modelo de primer orden; fallas «carga excesiva» y «tacómetro trabado»; resultado esperado y RUN/STOP en pantalla; **no se presenta como conexión directa a un motor** (requiere etapa de potencia). Ladder: conversión verificada por el oráculo (FBD ≡ Ladder ≡ FBD) y FW == SIM (`t_e10_rc2_motor` 32 comprobaciones; Chromium real: galería, apertura, operación normal, falla, recuperación, velocidades). Los **cinco ejemplos originales no cambiaron** (SHA-256 de los 10 archivos, `tests/baseline/E10_ejemplos_integrales_sha256.json`). Nota de numeración: el Ladder numera salidas desde 0 (bobina «Y1» = salida 2).
Hallazgo menor corregido: el modelo físico podía leer un PWM > 4095; ahora satura como el firmware (`sim_process.js`; el snapshot ya saturaba).

## 4. Raspberry Pi — HMI
Arquitectura sin cambios (solo web). Documentado en el Manual y en `docs/Guia_Raspberry_HMI_E10_RC2.md`: AP directo, red existente, kiosco, modo operación, pantalla completa, autoarranque, reconexión, acceso protegido a Ingeniería, restricciones del operador. No validado en Raspberry físico.

## 5. Archivos modificados (con justificación)
| Archivo | Motivo |
|---|---|
| `firmware/plc_io.cpp/.h` (**E8-protegidos**) | Defecto 1: `outLock`, estado tri-valente, accesores aplicados. Hash anterior RC1: `.cpp c3f35eaf910297c7d53a609497b8797013dd225d74a06ad76d2eb3ae5307ccf0`, `.h e2c4499c119dccc314b887caa69850a1def1a129924a2777521cc5f7ab214750`. Hash nuevo: `.cpp a7c6384d6629ad19def836d0b8db8ec3e2a40c910314702289db79d49721a3b3`, `.h 359d4ac9970ffa811e2528ed5ab2762efb620fe879f055356f2a7a2c862ec4f5`. Funciones: `plcWritePWM`, `plcWriteOutput`, `plcOutputsInhibit/ForceOff/Enable/ServicePending/State`, `plcDigitalApplied`, `plcRegisterPWM`, `plcResetAllPWM`, `plcIOInit`. Pruebas: `t_stop_atomic`, `t_threads`, `t_stop_pwm`, `t_e10_pwm`. Manifiesto actualizado con nota (no regenerado). |
| `firmware/plc_control.cpp` | `plcStop/plcReload/plcRun` con el nuevo protocolo de confirmación. |
| `firmware/scada_api.cpp`, `simulator/plc_sim_scada.js` | Snapshot con `os`; DO/pwm/ef efectivos. |
| `firmware/plc_store.h/.cpp` (nuevos) | Almacén recuperable. |
| `firmware/plc_auth.cpp/.h`, `plc_auth_http.cpp` | Defecto 2 + POST obligatorio + `423 auth_damaged` + `damaged`. |
| `firmware/plc_wifi.cpp` | Persistencia recuperable de WiFi. |
| `firmware/PLC_CORE_MDE.ino` | `plcOutputsServicePending()` y `authRecoveryService()` en `loop()`; SW1 largo en `ledTask`; `/wifi.bak` privado. |
| `monitor.html`, `tests/t_e7_web.js` | `/wifi/toggle` por POST. |
| `simulator/sim_process.js` | Saturación del PWM leído por el modelo. |
| `tools/build_integral_examples.js`, `examples/integrales/motor.*`, `simulator/sim_examples_integral.js`, `sim_process_examples.js`, READMEs | Ejemplo 6 (generación determinista). |
| `manual.html`, `SECURITY.md`, `README.md`, `CHANGELOG.md`, `docs/*` | Documentación (§4, persistencia, STOP, contrato API, ejemplo). |
| Versión: `VERSION`, `js/ui/version.js`, `firmware/scada_api.cpp`, `simulator/plc_sim_scada.js`, `firmware/data/build_info.json`, páginas, `THIRD_PARTY_NOTICES.md`, `tests/t_e10_s2_version.js` | 6.10.0-rc.2 — E10. |
| `firmware/data/*.gz` | Regenerados por `tools/build_web.js` (`--check` sincronizado, 57 archivos). |
| Pruebas: `tests/hostino/{t_stop_atomic,t_auth_persist}.cpp` (nuevas), `t_threads`, `t_auth`, `t_wifi`, `src/host_core.cpp`, `src/hostino.h`, `run_hostino.sh`, `tests/hostfw/driver.cpp`, `t_e10_rc2_motor.js`, `t_e4b_pwm.js` (guarda de `plcWriteOutput` ahora junto con la inhibición), `t_e9_5_process_ui.py`, `t_e9_6_examples_ui.py`, `run_all.sh` | Cobertura nueva y actualización de expectativas heredadas (ninguna comprobación se eliminó ni se debilitó; `t_auth` cambió de «archivo corrupto ⇒ 123456» a «⇒ 423», que es el comportamiento corregido). |

## 6. Resultados de las pruebas
- Node: **94 baterías** (incluye `t_e10_rc2_motor`) · hostino: **26 baterías**, 0 fallidas (ASan/UBSan + TSan) · Chromium real: todas las baterías de navegador, incluidas `t_e10_s2_fw`, `t_e10_s2_sim_hmi`, `t_e9_6_examples_ui` (con el ejemplo 6) y `t_e9_5_process_ui`.
- Una corrida intermedia mostró 2 fallas legítimas de expectativas heredadas (`t_e4b_pwm` PWM.4 por el cambio de la guarda; `t_e9_5_process_ui` P1b «cinco ejemplos»), corregidas y reejecutadas. Una tercera (`t_stage1` fuzz) apareció por un cambio mío al simulador que **se revirtió** (el snapshot ya saturaba) — no se debilitó ninguna prueba.
- Verificación limpia del ZIP final (extracción nueva): ver `evidencia/verify_clean_RC2.log` y el apartado final de este informe.
- Almacenamiento: `tools/storage_budget.js` — libre 51 968 B (antes 53 248 B); `tools/check_partitions.js` OK; web 500 989 B distribuidos (gzip).

## 7. Reproducción (compilar y cargar)
1. Arduino IDE 1.8.19 (o 2.x), paquete **esp32 2.0.17**, ArduinoJson **6.21.x**; partición con SPIFFS de ≥ 2240 KiB (`docs/Configuracion_particiones_ESP32.md`). Abrir `firmware/PLC_CORE_MDE.ino`.
2. Subir el sistema de archivos (`firmware/data`, ya generado y sincronizado: `node tools/build_web.js --check`) y luego el firmware (`docs/Guia_carga_SPIFFS.md`, `docs/Instrucciones_carga_ESP32.md`).
3. Conectarse a `PLC_CORE_MDE`, abrir `http://192.168.4.1/`; Ingeniería con `123456` (solo configuración inicial) y cambiar la contraseña.
4. Pruebas de host: `sh tests/run_all.sh` (Node ≥ 18, g++, jsdom, Chromium+Playwright; `ARDUINOJSON=/ruta/ArduinoJson/src`); solo hostino: `sh tests/hostino/run_hostino.sh`; verificación limpia: `tests/verify_clean.sh <zip> <dir_vacío>`.

## 8. Limitaciones declaradas con precisión
- **No se compiló para ESP32** ni se midió el binario real: la comprobación de compatibilidad es por fuentes reales de Arduino-ESP32 2.0.17 con shims de host.
- El SPIFFS, LEDC, GPIO, WiFi y FreeRTOS son **modelos de host**; el tiempo real de STOP, la latencia de PBKDF2 (2000 iteraciones) en el ESP32 y la conmutación del mutex no se midieron.
- Los tiempos de espera del mutex (5/20 ms) se eligieron por diseño y deben verificarse en hardware.
- HTTP sin TLS; la contraseña viaja sin cifrar por el WiFi.
- STOP no es parada de emergencia certificada; el producto no se declara apto para instalaciones industriales certificadas.
- El Manual integral PDF/HTML (E9.6) sigue describiendo cinco ejemplos; el sexto está en `docs/Ejemplo_motor_PWM_E10_RC2.md`, el Manual (`manual.html`), el README de ejemplos y la galería.

## 9. Pruebas físicas pendientes
1. Compilar con Arduino-ESP32 2.0.17 + ArduinoJson 6.21.x; verificar tamaño del binario y partición.
2. Cargar SPIFFS y firmware; arranque, AP, `/`, `/hmi`, `/config`.
3. **STOP con carga PWM real** (osciloscopio en Y1…Y4): ninguna escritura tras STOP; tiempo de confirmación; estado `os`; STOP repetido; RELOAD con PWM activo.
4. Latencia de login (PBKDF2) y cambio de contraseña; **corte de energía real durante el cambio** de contraseña/WiFi; recuperación SW1 10 s con archivos dañados deliberadamente.
5. WiFi STA/AP+STA con router real; caída de red y retorno al AP.
6. Motor de ejemplo con **etapa de potencia real** (opcional) y verificación de frecuencia/duty.
7. Raspberry Pi física: kiosco, autoarranque, reconexión, táctil, consumo.
8. Medición real de memoria (heap libre) y estabilidad prolongada.
