# Contrato de la API SCADA `/api/v1` — E9.1-B (versión de API 1)

Mismo contrato en el firmware (`firmware/scada_api.cpp`, `scada_cmd.cpp`) y en el simulador (`js/scada/scada_core.js` + `simulator/plc_sim_scada.js`). El firmware se verifica compilado **en el host** (g++, no es el ESP32); el glue HTTP del `.ino` no está compilado [X].

Sin TLS, sin autenticación más allá del PIN de `arm`. Ver `Seguridad_comandos_E9_1.md`.

## Lectura

| Método y ruta | Respuesta |
|---|---|
| `GET /api/v1/snapshot` | `{"v":1,"seq":N,"up":ms,"run":0/1,"scan":N,"in":[..],"ai":[..],"out":[..],"vc":[16 bits],"vs":[8 enteros],"arm":0/1,"lease":ms,"n":[[id,estado,valor],..],"trunc":0/1}` |
| `GET /api/v1/info` | `{"api":1,"fw":"6.4.0-e9.1b","embedded":1,"cmd_enabled":0/1,"io":{"in":2,"ai":1,"out":4,"vc":16,"vs":8},"lease_ms":..,"ttl_min":..,"ttl_max":..,"max_nodes":64,"vs_lim":[[lo,hi]×8]}` |

- `seq` crece en cada snapshot y es **informativo**: el cliente (`scada_link.js`) no reordena por `seq`; detecta datos viejos por `scan` congelado (`frozenPolls`) y por tiempo sin respuesta, y degrada la calidad a STALE/UNAVAILABLE.
- `n` lista a lo sumo `MAX_NODES` (64) nodos; `trunc:1` avisa de que no cupieron todos (buffer estático de 2560 B).
- `cmd_enabled` indica si la operación remota está habilitada. **De fábrica vale 0.**
- La UI genera sus TAGs desde `info.io` (2 DI + 4 DO + 1 AI + 16 V + 8 VS = 31 en E9.1-B).

## Escritura (todas `POST`, cuerpo JSON ≤ 240 B)

| Ruta | Cuerpo | Éxito |
|---|---|---|
| `/api/v1/arm` | `{"pin":"…"}` | `{"ok":1,"res":"armed","tok":N,"lease":10000}` |
| `/api/v1/renew` | `{"tok":N}` | `{"ok":1,"res":"renewed","lease":ms}` |
| `/api/v1/disarm` | `{"tok":N}` | `{"ok":1,"res":"disarmed"}` |
| `/api/v1/cmd` | `{"tok":N,"id":N,"idx":0..15,"val":0/1,"ttl":0\|100..10000}` | `{"ok":1,"res":"accepted"\|"duplicate","id":N,"idx":N}` |
| `/api/v1/set` | `{"tok":N,"id":N,"idx":0..7,"val":entero32}` | `{"ok":1,"res":"accepted"\|"duplicate","id":N,"idx":N,"val":N}` |

## Resultados y códigos HTTP

| `res` | HTTP | Significado |
|---|---|---|
| `accepted` | 200 | Aplicado |
| `duplicate` | 200 (`ok:1`) | `id` repetido entre los 8 últimos; **no** se reaplica |
| `bad_json` / `bad_args` | 400 | Cuerpo ausente, >240 B, mal formado; `idx`/`val`/`ttl`/`id` inválidos |
| `out_of_range` | 400 | Consigna fuera de los límites del firmware (`vs_lim`); no consume el id |
| `bad_pin` | 403 | PIN incorrecto (cuenta intentos) |
| `bad_token` | 403 | Token ausente, 0 o distinto del vigente |
| `disabled` | 403 | Operación remota deshabilitada (`SCADA_COMMANDS_ENABLED 0` / casilla del simulador); no cuenta intentos de PIN |
| `locked` | 429 | 5 PIN erróneos: `arm` bloqueado 30 s |
| `not_armed` | 409 | Lease vencido o nunca armado |
| `plc_stopped` | 409 | El PLC no está en RUN |
| `method_not_allowed` | 405 | (simulador) método incorrecto en `/api/v1/*`. En el firmware una ruta con otro método no coincide con ningún manejador y el `WebServer` responde 404 [E, sin compilar] |

Orden de validación en `cmd`/`set`: argumentos → habilitado → armado → token → RUN → duplicado → rango.

## Parámetros fijos (`scada_config.h`)

Lease 10 000 ms · TTL 100–10 000 ms · 5 intentos de PIN / bloqueo 30 000 ms · anillo de 8 ids · 16 VCMD · 8 VSET · API v1.

## Endpoints de ingeniería (fuera de `/api/v1`)

`POST /plc/run|stop|reload` con cabecera `X-PLC-Action: 1`; `GET` → 405. Ver `Seguridad_comandos_E9_1.md` §3. **No** forman parte del contrato SCADA y el SCADA no los usa.

## Cambios respecto de E9.1

- `vc` pasa de 8 a 16 bits (los 8 primeros son idénticos).
- Nuevos `vs` (snapshot), `info.io.vs`, `info.vs_lim` y `POST /api/v1/set`.
- Nuevo resultado `disabled` y campo `cmd_enabled`; operación remota deshabilitada de fábrica.
- Nuevo resultado `out_of_range`.
- `GET /plc/*` → 405.
