# Inventario de cambios del firmware E8 → E9.1-C

Base E8: commit `b11a80f71d3d098a3dc0126c921fe80fe37c9ac0` (repo público `martinentraigas07-design/plc-core-mde`). Comparación archivo a archivo con `diff` sobre `firmware/`.

## Archivos
| Archivo | Estado vs E8 | Resumen |
|---|---|---|
| `PLC_CORE_MDE.ino` | MODIFICADO (+94/−12 en E9.1-B; más cambios E9.1-C) | rutas `/api/v1/*`, `scadaPost`, `typedef ScadaPostFn` movido al inicio (H2), rutas legacy `/plc/*` con `HTTP_ANY` + POST + `X-PLC-Action`, `collectHeaders`, `/tags/get` por trozos, `/tags/save` con códigos 413/503/400/500, comentario Core |
| `plc_control.cpp` | MODIFICADO | `plcStop()`/`plcReload()` cierran la sesión SCADA; E9.1-C: `plcStop` espera el scan bajo `plcMutex` y apaga salidas (H3); `plcReload` limpia tras esperar |
| `plc_runtime.cpp/.h` | MODIFICADO | nodos `NT_VCMD`(16)/`NT_VSET`(8), `plcScanCount`, `scadaCmdTick` en el scan; E9.1-C: guarda de modo en FASE 4 y lectura volátil de `plcMode` |
| `plc_tags.cpp/.h` | MODIFICADO (reescrito en E9.1-B) | JSON transaccional, `tagsStream`, `/tags.tmp`→`/tags.json` con respaldo `/tags.bak`, recuperación al arrancar; E9.1-C: `HEX`→`kHexDigits` (H1) |
| `scada_cmd.cpp/.h`, `scada_api.cpp/.h`, `scada_config.h` | NUEVOS | máquina de sesión/lease/token, VCMD(16), VSET(8), API JSON; E9.1-C: tiempo de 32 bits explícito (H4), `scadaCmdEndSession` (H5), versión `6.4.0-e9.1c` |
| `partitions.csv` | NUEVO | particiones propias (SPIFFS 2240 KiB, sin OTA) |
| `plc_io.*`, `plc_modbus.*`, `plc_state.*`, `storage.*`, `web_server.*` | **IGUALES a E8** | `plc_state.*` se mantiene intacto (línea base protegida) |
| `data/` | GENERADO | 27 archivos (E8: 23), producido por `tools/build_web.js` |

## Endpoints (`server.on`)
E8 (15): `/status`, `/wifi/status`, `/wifi/toggle`, `/nodes`, `/save`, `/load`, `/modbus/status`, `/modbus/discover`, `/manual`, `/plc/run|stop|reload` (**GET**), `/tags/get`, `/tags/save`, `/io/map`.
E9.1-C (22): los anteriores, con `/plc/*` ahora **`HTTP_ANY` pero exigen POST + cabecera `X-PLC-Action: 1`** (405 si no; **no es autenticación**), más 7 nuevos:
`GET /api/v1/snapshot`, `GET /api/v1/info`, `POST /api/v1/arm|renew|disarm|cmd|set`. Ninguna ruta SCADA escribe salidas físicas: solo bits VCMD/consignas VSET que el scan lee en la FASE 1 [V, `t_http`].

## Globales, estructuras y persistencia
Nuevas: `s_bits[16]`, `s_expiry[16]`, `s_vset[8]`, `s_armed`, `s_armUntil`, `s_token`, anillo de 8 ids, contadores de PIN (`scada_cmd.cpp`); `plcScanCount`; búfer estático de snapshot 2560 B.
Persistencia: `/tags.json|.tmp|.bak|.bad` (nuevo); `/program.json|.tmp` sin cambios. RAM: sin medición real [X].

## Funciones indirectamente afectadas (pre-existentes)
`plcScan` (FASES 1 y 4), `plcStop`, `plcReload`, `parseProgram` (nombres vcmd/vset), `loop()` (cabeceras recogidas), `apStart/apStop` (`collectHeaders`).

## Tabla por cambio: propósito → riesgo → prueba → resultado
| Cambio | Riesgo | Pruebas existentes | Pruebas añadidas E9.1-C | Resultado |
|---|---|---|---|---|
| API `/api/v1` | seguridad, memoria | `t_e9_security`, FW↔SIM | `t_http` (handlers reales), fuzz con oráculo | OK |
| VCMD 16 / VSET 8 | índices, rangos | `t_e9_vcmd/vset` | `t_fuzz`, `t_e9_1c_equiv`, mutación | OK |
| tags transaccionales | persistencia, RAM | `t_e9_tags` (ASan) | `t_persist_fault` (barrido de cortes), `t_oom` | H1, H7 |
| POST+cabecera legacy | clientes E9 | `t_e9_security` | `t_http` (405 sin cabecera) | OK |
| STOP/reload | sesión, salidas | – | `t_stop_race`, `t_threads`, mutación | H3, H5 |

## E9.2-B
- `firmware/PLC_CORE_MDE.ino`: `handleFile()` sirve gzip (Content-Encoding/Vary/ETag/304/406/404); `collectHeaders` con `X-PLC-Action`, `Accept-Encoding`, `If-None-Match`.
- `firmware/scada_api.cpp`: `fw` = `6.5.1-e9.2b`. Runtime PLC sin cambios. PENDIENTE DE COMPILACIÓN Y VALIDACIÓN EN ESP32 FÍSICO.

## E9.3
- `firmware/PLC_CORE_MDE.ino`: `qParse()` y `codingAllowed()` (RFC 9110) para `Accept-Encoding`; `collectHeaders` sigue con 3 cabeceras.
- `firmware/scada_api.cpp`: `fw` = `6.7.0-e9.4` (E9.4 no cambió nada más del firmware; antes `6.6.0-e9.3`). Runtime PLC y API sin cambios. El historial/alarmas **no** están en el firmware (navegador). PENDIENTE DE COMPILACIÓN Y VALIDACIÓN EN ESP32 FÍSICO.
