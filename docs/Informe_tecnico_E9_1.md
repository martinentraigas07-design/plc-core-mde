# Informe técnico E9.1-B — Auditoría de entrega, consolidación y cierre de infraestructura

Versión `6.4.0-e9.1b`. Base: E9.1 (`6.4.0-e9.1`, ZIP `PLC-CORE-MDE_E9_SCADA_PROFESSIONAL.zip`, **no se modifica ni se sobrescribe**). Línea base E8: commit `b11a80f` (`6.3.0-rc.1`).

Clases de evidencia: **[V]** verificado por prueba ejecutada · **[P]** parcial · **[E]** estimado / por lectura de código · **[X]** no verificado.

> PLC-CORE-MDE no es un PLC de seguridad. **No hay ninguna validación en hardware.** El firmware se compiló y ejecutó **solo en el host (g++)**; la compilación del host **no sustituye** la compilación para ESP32.

## 1. Alcance de esta etapa

Consolidación y cierre de infraestructura. **No** se inició E9.2 (editor HMI profesional). Se entrega el proyecto completo en `PLC-CORE-MDE_E9_1B_CONSOLIDATED.zip` y se detiene para auditoría.

## 2. Resumen de resultados

| Requisito | Resultado | Evidencia |
|---|---|---|
| 1. `plc_tags.cpp` robusto, con pruebas C++ reales | Hecho: escritura transaccional con respaldo, validación, salida en trozos; pruebas con ASan en host | [V host] `t_e9_tags` (82) |
| 2. Documentar VCMD (16) y VSET | `Especificacion_VCMD_VSET.md` | [V] `t_e9_vcmd` (32) |
| 3. Consignas numéricas VSET0..7 de punta a punta | FBD/Ladder → compilador → firmware real (host) y simulador → API → SCADA | [V] `t_e9_vset` (50), `t_e9_core` (98), `t_e9_fw` (41), `t_e9_page` (15) |
| 4. Runtime único del simulador, probado de verdad | Contenedor + Web Locks (+ BroadcastChannel de respaldo) | [V] 55 comprobaciones en Chromium real, 7 capturas |
| 5. Contrato del motor de procesos | `Arquitectura_motor_procesos_E9.md` (diseño) | [E] |
| 6. Seguridad de comandos | `Seguridad_comandos_E9_1.md`; `/plc/*` ya no es GET; operación remota deshabilitada de fábrica | [V] `t_e9_security` (18); firmware `.ino` [X] sin compilar |
| 7. Infraestructura de pruebas reproducible | `tests/run_all.sh`, `tests/lib/*`, `t_e9_meta` (19 pruebas que demuestran que el arnés detecta defectos) | [V] |
| 8. Particiones | Tabla propia sin OTA, SPIFFS; verificador | [V] verificador; **tamaño real del firmware [X]** |
| 9. Arduino CLI | **No ejecutado** (ver §6) | [X] |
| 10. Navegador real | Playwright + Chromium del sistema | [V] |

Totales de la última corrida completa (`resultados_pruebas_E9_1.log`): **43 baterías Node + 55 comprobaciones de navegador real, 0 fallos**. Línea base E8 corrida en su clon: **34 baterías, 0 fallos** (`baseline_E8_corregida.log`).

## 3. Cambios principales

- **VCMD 8 → 16** (V0..V15; nodos `vcmd1..16`). Compatible hacia atrás con V0..V7.
- **VSET0..7** (`vset1..8`, fuente numérica `VS0..VS7` en Ladder CMP/SCALE/PWM), `POST /api/v1/set`, límites impuestos por el firmware.
- **Operación remota deshabilitada de fábrica** en firmware (`SCADA_COMMANDS_ENABLED 0`) y en el simulador (casilla explícita). PIN `0000` solo de prueba.
- **Endpoints heredados** `/plc/run|stop|reload`: `GET` → 405; solo `POST` + `X-PLC-Action: 1` (cierra el vector CSRF; no es autenticación).
- **Runtime único** del simulador (contenedor `simulador.html`, `sim_single.js`).
- **plc_tags.cpp**: guardado transaccional (`.tmp` → verificación de tamaño → `.bak` → rename, con restauración), carga con recuperación, salida en trozos sin buffer de 4 KB, JSON siempre escapado.
- **Infraestructura de pruebas**: sin rutas de máquinas ajenas (`/tmp/jsd`, `/tmp/e7_base_copy`); `tests/package.json` + lockfile; `tests/lib/jsdom.js`, `run_battery.js`; `tests/baseline/E8_protegidos_sha256.txt`; corpus determinista.
- Versión del firmware informada: `6.4.0-e9.1b`.

## 4. Pruebas que cambiaron y por qué (cada una justificada)

Ningún control semántico se eliminó ni se debilitó. Los cambios son de dos tipos: (a) **la especificación cambió** (más nodos/bits), o (b) **el control era vacío o frágil** y se sustituyó por uno real.

| Prueba | Antes | Ahora | Motivo |
|---|---|---|---|
| `t_e7_portable` A6 | `names.size >= 32` (24 + 8 vcmd) | `>= 48` (24 + 16 vcmd + 8 vset) | Especificación: 16 VCMD y 8 VSET. El umbral **sube**, es más estricto. |
| `t_e7_portable` C0.1 | `names.length === 32` | `=== 48`, creados por los botones reales del editor (`addVcmd` ×16, `addVset` ×8) | Ídem; sigue exigiendo unicidad y que la lista blanca no rechace ninguno. |
| `t_e7_portable` B12 | Se **omitía** (INFO) si no había `/tmp/c_*.json`: pasaba en vacío | Genera el corpus él mismo ejecutando `tests/manual/*`; **FALLA** si no se produce; exige ≥30 programas FBD y ≥30 Ladder, 100 % sin falsos rechazos (75/75 y 69/69) | Control vacío → control real. `t_e9_meta` comprueba que falla sin corpus. |
| `t_e8_theme` A10 | Comparaba contra `/tmp/e7_base_copy` (casi nunca existía: pasaba en vacío); además E9 modifica legítimamente compiladores/editor | Verifica el **SHA-256** de ≥15 archivos de la línea base E8 que E9 no debe tocar (pines/E-S, estado, storage, Modbus, servidor web, ejemplos `.plc`, hardware, Drawflow) | Control vacío → control real, con manifiesto generado desde el commit `b11a80f`. Detecta cambios (probado en `t_e9_meta`). |
| `t_e8_theme` C6b | Ejemplos `.plc` iguales a `/tmp/e7_base_copy` (si existía) | Los ejemplos figuran en el manifiesto protegido y A10 verifica su SHA-256 | Ídem (E8 es la base real; E7 no se conserva). |
| `t_e9_vcmd` | Rechazo de `V8`; `idx=8` inválido | Rechazo de `V16`; `idx=16` inválido; **nuevo**: `V15` compila | Límite pasa de 8 a 16; se añadió el caso de borde de aceptación. |
| `t_e9_fw` | `io.vc === 8`; `vc.length === 8`; `idx: 9` inválido | `vc:16`, `vs:8`, `vc.length === 16`; `idx: 16` inválido | Especificación; el inválido sigue siendo inválido. |
| `t_e9_fw` | Simulador habilitado por defecto | Habilita `COMMANDS_ENABLED` explícitamente al arrancar el caso | El simulador ahora arranca deshabilitado (requisito 6). |
| `t_e9_page` | 15 TAGs (2+4+1+8) | 31 TAGs (2+4+1+16+8) | Especificación. **Nuevas** comprobaciones: deshabilitado por defecto y habilitación explícita. |
| `t_e9_core` | — | **+ sección 5b** (16 comprobaciones de `VS:n`, `toRaw`, `setpoint`, UNCONFIRMED/REJECTED) | Cobertura nueva de VSET. |
| `t_persist`, `t_persist_gen`, `t_persist_sizes` | Rutas fijas `/tmp/sz`, `/tmp/tpl.json`; `t_persist` pasaba sin corpus | Directorio temporal del sistema; `t_persist` **falla** si falta el corpus | Reproducibilidad. Mismos asertos semánticos. |
| `t_e7_web`, `t_ui`, `ui_boot`, `portable_lib` | jsdom desde `/tmp/jsd` | `require('./lib/jsdom')` (una sola resolución, falla con mensaje claro) | Reproducibilidad. |
| `esp_mock.js` | `GET /plc/*` aceptado | Solo `POST` + cabecera; si no, 405 y contador `legacyRejected` | Refleja el firmware nuevo. |
| `t_e6_audit` | — | (sin cambio de asertos) pasa con `lib/jsdom.js` sin `return` de nivel superior | La auditoría de sintaxis detectó un `return` ilegal en mi propio helper; se corrigió el helper, no el control. |

Conteos de baterías: 39 (E9.1) + 4 nuevas = **43** (`t_e9_vset`, `t_e9_tags`, `t_e9_security`, `t_e9_meta`). Comprobaciones por batería: ver `resultados_pruebas_E9_1.log`.

## 5. Particiones y tamaño [P]/[X]

- Tabla `firmware/partitions.csv`: nvs 0x9000/0x5000 · app0 0x10000/0x1B0000 (1 728 KiB) · spiffs 0x1C0000/0x230000 (2 240 KiB) · coredump 0x3F0000/0x10000. **Sin OTA.** Sistema de archivos **SPIFFS** (no se migra a LittleFS).
- `tools/check_partitions.js` valida alineación, solapes y que la web quepa: **[V]**.
- `firmware/data`: 27 archivos, 759 590 B; ocupación SPIFFS **estimada** 791 296 B (con la partición por defecto de 1 441 792 B: 55 %; con la de E9: 34 %) **[E]**, no medida.
- **Tamaño real del firmware [X].** No hubo compilación para ESP32 con Arduino IDE 1.8.19 / Arduino-ESP32 2.0.17. **No se afirma que el firmware entre en la partición app0 de 1 728 KiB.**
- Compatibilidad con IDE 1.8.19: la tabla `partitions.csv` junto al `.ino` se usa automáticamente en ese IDE **[E]**; no verificado en el IDE. Si el equipo no tiene 4 MB, la tabla es una **hipótesis** y debe confirmarse con `esptool flash_id`.
- No-OTA documentado: la actualización es por USB.

## 6. Arduino CLI — pendiente, decisión del usuario [X]

Se intentó descargar/ejecutar Arduino CLI como validación adicional (compilar para ESP32). **El entorno automático lo denegó**, y no se evadió la denegación. Por tanto **no existe ninguna compilación real**. Opciones para el usuario: (a) compilar en su propio equipo con Arduino IDE 1.8.19 y enviar el resultado de `Sketch → Verify` (tamaño de programa/memoria); (b) autorizar explícitamente la descarga de Arduino CLI + core esp32 2.0.17 en este entorno; (c) aceptar la entrega sin compilación real, dejando el `.ino` y el glue `/api/v1` como **no verificados**.

## 7. Qué NO está verificado (resumen)

Compilación para ESP32 (`.ino`, glue HTTP de `/api/v1`, `server.collectHeaders`, `HTTP_ANY` con lambdas) [X] · ejecución en hardware [X] · tamaño del firmware y ocupación real de SPIFFS [X] · heap/RAM reales [X] · tiempos reales del scan [X] · rendimiento del servidor con varios clientes [X] · Safari/iOS y otros navegadores [X] · prueba de Web Locks en un origen no seguro de red local [X] (denegada por el entorno; se probó el respaldo BroadcastChannel quitando `navigator.locks`) [P] · cortes de energía reales durante `/save` [X].

## 8. Reproducir

```
cd tests && npm ci             # jsdom (lockfile incluido)
export ARDUINOJSON=/ruta/a/ArduinoJson/src      # 6.x (se usó 6.21.5)
sh tests/run_all.sh            # 43 baterías Node + navegador real (si hay Chromium/Playwright)
node tools/build_web.js && node tools/build_web.js --check && node tools/check_partitions.js
```

`tests/verify_clean.sh` extrae el ZIP en un directorio limpio y ejecuta lo anterior.
