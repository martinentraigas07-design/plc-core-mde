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


## E10 · Sesión 1 — salidas PWM (compatible con API v1)
- `GET /api/v1/snapshot` añade **dos campos aditivos** tras `out`: `"pwm":[4 enteros 0–4095]` (salida **efectiva** de cada canal: duty aplicado si el canal está en modo PWM; si no, `4095` cuando el programa está en RUN y el canal digital está activo, `0` en caso contrario) y `"pm":N` (máscara de bits de los canales que están en modo PWM). `out[]` **no cambia** (sigue siendo el estado digital calculado por el programa).
- `GET /api/v1/info` añade `io.pw` (= 4). Un cliente anterior que ignora campos desconocidos sigue funcionando; un cliente nuevo ante un PLC sin `pwm` informa «no disponible» (nunca un cero inventado).
- TAGs de sistema nuevos `PW0…PW3` (`ref` `PW:n`, solo lectura, raw 0–4095, ingeniería 0–100 %): **duty PWM efectivo, no velocidad medida**. Los ids de los TAGs existentes (T0001–T0031) no cambian.
- Diferencia calculado / comandado / efectivo: `out[]` = calculado por la lógica; `pwm[]` = efectivo en el pin.
- **Hallazgo documentado (sin modificar la política):** al pasar a STOP el firmware pone en bajo las salidas digitales pero **el duty PWM conserva su último valor**; el snapshot lo informa tal cual. Cambiarlo requiere autorización expresa (política de estado seguro).
- Equivalencia firmware ↔ simulador verificada con `tests/t_e10_pwm.js` (firmware C++ real compilado en host).

## Adenda E10 (6.10.0-rc.1 — E10)
- `GET /api/v1/snapshot` agrega `"pm"` (modo PWM por canal / duty aplicado) y `"ef"` (estado **efectivo** de las salidas locales: lo que está en el pin; en STOP es 0). `out` sigue siendo el estado lógico del programa. TAGs: `DO` = efectivo, `DL` = lógico (diagnóstico), `PW` = duty aplicado (%). `info.fw` = `6.10.0-rc.1 — E10`.
- Sin cambio de la versión de API (v1) ni del formato de proyecto.
- Autenticación de Ingeniería (`/api/auth/*`) es independiente del PIN/concesión de `/api/v1/arm|cmd|set|renew|disarm`. Los GET públicos (`snapshot`, `info`, `proj/info|get|getprev|verify`) no cambian. Ver `docs/Politica_STOP_modulos_Modbus_E10.md`.

## Adenda E10-RC2 (6.10.0-rc.2 — E10)
- `GET /api/v1/snapshot` agrega `"os"` (estado de las salidas locales): `0` = RUN; `1` = **STOP confirmado** (las 4 salidas físicas y el duty PWM se pusieron a cero y se confirmó bajo el mutex de E/S); `2` = **STOP pendiente** (STOP solicitado, pero el firmware aún no pudo confirmar la puesta a cero, p. ej. mutex ocupado; se reintenta cada vuelta de `loop()`). Con `os = 2` el cliente **no** debe presentar las salidas como desenergizadas.
- `DO:n`, `pwm[]` y `ef` reflejan lo **efectivamente aplicado** a los pines/LEDC (no lo calculado por el programa). `DL:n` conserva el valor lógico.
- `GET /api/auth/status` agrega `"damaged"` (`1` = configuración de autenticación dañada: Ingeniería bloqueada, la HMI sigue). `POST /api/auth/login` responde `423 auth_damaged` en ese estado.
- Los endpoints que modifican el PLC exigen **POST** (además de sesión y `X-PLC-Action: 1`); otros métodos ⇒ `405` sin efecto.

## Adenda RC3 (6.10.0-rc.3)
TAG `PD:n` (duty PWM efectivo) y `MV:n` (variables de modelo, solo simulador): ver `docs/Adenda_contrato_PWM_RC3.md`. `PW:n` y el snapshot del firmware no cambian.
