# Seguridad de los comandos — E9.1-B

Clases de evidencia: **[V]** verificado (prueba ejecutada), **[P]** parcial, **[E]** estimado/por lectura de código, **[X]** no verificado.

> PLC-CORE-MDE **no es un PLC de seguridad**. Nada de lo descrito aquí sustituye una parada de emergencia física ni un circuito de seguridad independiente. No hay validación en hardware real [X].

## 1. Postura por defecto

| Aspecto | Estado por defecto | Cómo cambiarlo |
|---|---|---|
| Operación remota (`arm`, `cmd`, `set`) en el firmware | **Deshabilitada** (`SCADA_COMMANDS_ENABLED 0`) [V en host; .ino sin compilar → X] | Editar `firmware/scada_config.h`, poner 1, **cambiar `SCADA_PIN`** y recompilar. Con 1 el compilador emite un `#warning`. |
| Operación remota en el simulador | **Deshabilitada** (`CFG.COMMANDS_ENABLED=false`) [V] | Casilla explícita en `scada.html`. |
| Lectura (`/api/v1/snapshot`, `/info`) | Siempre disponible [V] | — |
| PIN | `0000`: PIN de **prueba**, público en el código fuente y en este documento | Cambiarlo antes de habilitar. |

**El PIN `0000` no es una medida de seguridad.** Viaja en claro (HTTP, sin TLS) dentro de la red WiFi del PLC, que solo está protegida por la clave WPA2 del punto de acceso. Sirve para evitar comandos accidentales, no para impedir un ataque. Un PIN vacío ("") permitiría armar sin clave y es solo para pruebas.

Con la operación remota deshabilitada, `arm` responde `disabled` (HTTP 403) **sin contar intentos de PIN** [V].

## 2. Modelo de comandos (lease)

1. `POST /api/v1/arm {pin}` → si el PIN es correcto y el PLC está en RUN, devuelve un token aleatorio de 32 bits (`esp_random()` en el ESP32) y abre una **concesión (lease) de 10 s**. Armar de nuevo genera un token nuevo, limpia todos los bits y vacía el anillo de ids [V host].
2. `POST /api/v1/renew {tok}` extiende el lease (el cliente lo hace cada ~3 s).
3. `POST /api/v1/cmd {tok,id,idx,val,ttl}` pone un bit VCMD (V0..V15). `POST /api/v1/set {tok,id,idx,val}` escribe una consigna VSET0..VSET7.
4. `POST /api/v1/disarm {tok}` cierra la sesión y pone todos los bits en 0.

### 2.1 Qué dura cuánto

| Elemento | Duración | Al vencer |
|---|---|---|
| Lease | 10 s sin `renew` | Se desarma: **todos los bits V0..V15 vuelven a 0**; las consignas VSET **se conservan** |
| Bit momentáneo (`ttl` 100..10000 ms) | El `ttl` pedido | El bit vuelve a 0 aunque el navegador no "suelte" |
| Bit enclavado (`ttl` 0 u omitido, `val` 1) | Hasta `val` 0, STOP, reload o fin del lease | Cae a 0 con el lease |
| Consigna VSET | Mantenida, no expira | Se sustituye solo por una nueva escritura, `reload` o reinicio |

Un `ttl` distinto de 0 y fuera de 100..10000 ms se **rechaza** (`bad_args`, 400); no se acota. La duración del bit **no** es la del lease: el lease habilita enviar y el `ttl` limita cuánto vive cada bit momentáneo. Un `cmd`/`set` aceptado también renueva el lease (`scada_cmd.cpp`). Un `val` distinto de 0/1 en `cmd` se rechaza.

### 2.2 STOP, reload, reinicio y pérdida de comunicación

| Evento | Bits VCMD | Consignas VSET | Sesión (token) |
|---|---|---|---|
| PLC → STOP (`plcStop`) | todos a 0 | se conservan | **se conserva**, pero `cmd`/`set` devuelven `plc_stopped` (409) |
| STOP → RUN | permanecen en 0 | se conservan | sigue vigente si no venció el lease |
| `plcReload` (programa nuevo) | todos a 0 | **vuelven al valor por defecto (0)** | se conserva; el cliente debe volver a enviar lo que quiera |
| Reinicio del equipo | 0 | 0 | sin sesión |
| Pérdida de WiFi / navegador cerrado | 0 a los ≤10 s (vence el lease) | **se conservan** | vence |

La conservación de VSET ante pérdida de comunicación es una decisión documentada: la lógica del PLC decide qué hacer con una consigna "vieja". Si el proceso necesita un valor seguro ante pérdida de enlace, el programa debe usar un bit VCMD de **latido** (que cae a 0 por el lease) y condicionar la consigna a él. Ver `Especificacion_VCMD_VSET.md` §6.

### 2.3 Reintentos, duplicados y orden

- Cada `cmd`/`set` lleva un `id` de 32 bits. El firmware guarda los **8 últimos ids** (anillo); repetir uno devuelve `duplicate` (HTTP 200, `ok:1`) **sin reaplicar** [V].
- Un reintento tras una respuesta perdida es por tanto seguro mientras el id siga entre los 8 últimos. Con más de 8 comandos intermedios el id sale del anillo y **se reaplicaría** (limitación aceptada; el cliente usa ids crecientes y reintenta de inmediato) [E].
- El snapshot lleva `seq`, pero el cliente no reordena por él (ver contrato). No hay orden global garantizado: HTTP/1.1 sobre el servidor de un solo hilo procesa en orden de llegada; el firmware no reordena. Dos escrituras de la misma consigna con ids distintos se aplican en el orden recibido; la última gana [E].
- Una consigna rechazada por `out_of_range` **no consume** el id (puede reintentarse con el mismo id y otro valor); un rechazo por estado (`plc_stopped`, `not_armed`, `bad_token`) tampoco.
- El anillo es de **ids**, no de valores: un id repetido con otro valor se descarta (idempotencia por id).

### 2.4 Bloqueo por PIN erróneo

5 intentos erróneos (`SCADA_PIN_MAX_FAILS`) bloquean `arm` 30 s (`SCADA_PIN_LOCK_MS`) con HTTP 429 `locked` [V host]. No es protección contra fuerza bruta distribuida ni contra quien capture el tráfico.

## 3. Endpoints heredados `/plc/run`, `/plc/stop`, `/plc/reload` (revisión E9.1-B)

**Hallazgo.** Hasta E9.1 eran `GET` sin ninguna comprobación. Esto permitía parar el PLC con un `<img src="http://192.168.4.1/plc/stop">` en cualquier página abierta por un dispositivo conectado al AP, con un enlace, o con un prefetch del navegador; además se saltaban por completo el lease y el PIN de `/api/v1` (que están pensados justamente para que un STOP o un cambio de estado no ocurra por accidente).

**Cambio.**
- Firmware y simulador: **solo `POST` con la cabecera `X-PLC-Action: 1`**; cualquier otra cosa devuelve 405 (`Allow: POST`) y **no cambia el modo** [V en simulador; .ino verificado por inspección de texto en `t_e9_security.js`, sin compilar → X].
- Se llama `server.collectHeaders("X-PLC-Action")` antes de `server.begin()`; sin eso `header()` devolvería vacío y todo se rechazaría.
- Una cabecera propia fuerza un *preflight* CORS desde otra página web; el servidor del ESP32 no responde a `OPTIONS`, por lo que una página ajena no puede emitirla. Esto cierra el vector "página web maliciosa / imagen / enlace" **(CSRF)**.
- `plc_api.js`, `index.html`, `program.html` y el mock de pruebas usan POST+cabecera. El SCADA (`scada_*.js`, `scada.html`) **nunca** llama a `/plc/*` [V, S9].

**Lo que NO cambia (limitación explícita).** No es autenticación. Quien esté en la red WiFi del PLC puede enviar un POST con la cabecera (con `curl`, por ejemplo) y parar o recargar el PLC. Los endpoints `/save`, `/tags/save`, `/wifi/toggle` y `/modbus/discover` tampoco tienen autenticación. Son el canal del **ingeniero/instructor** y se protegen por el acceso a la red WiFi, igual que antes.

**Decisión pendiente para el usuario [X].** Si se quiere que `/plc/*`, `/save` y `/tags/save` queden también tras PIN o tras un interruptor físico (jumper en un GPIO), es una funcionalidad nueva que requiere definirse; no se hizo en E9.1-B para no ampliar el alcance.

## 4. Límites del servidor HTTP embebido

El servidor es `WebServer` de Arduino-ESP32 2.0.17: **un solo hilo**, atiende una petición completa a la vez, sin TLS, sin autenticación incorporada, sin límite de tasa. Consecuencias:

- Una conexión lenta o colgada puede retrasar el resto (incluido el SCADA); el lease de 10 s lo cubre (el PLC sigue escaneando en el core 1 y los bits caen a 0 por vencimiento, no por petición).
- Cuerpos POST de `/api/v1/*` acotados a 240 B; el JSON se analiza con `StaticJsonDocument<256>`; mayores → `bad_json` (400) [V host].
- Snapshot en buffer estático de 2560 B; se informa `trunc` si no cabe todo.
- No se declara ninguna cifra de peticiones por segundo ni de clientes simultáneos: **no medido** [X].
- Sin TLS, el PIN, el token y los comandos son legibles y reproducibles por quien capture el tráfico. Un token capturado vale hasta que venza el lease (10 s) o se arme otra sesión.

## 5. `/save` no es atómico

`handleSave` escribe `/program.tmp`, verifica y después hace `remove(/program.json)` + `rename(.tmp → .json)`. Entre ambos pasos hay una ventana sin `/program.json`; un corte de energía allí deja solo `/program.tmp`, que `storage.cpp` **recupera al arrancar** (`rename(.tmp → .json)`). La ventana es de milisegundos; la recuperación se probó en el host con el SPIFFS simulado [P]; no se probó con cortes de energía reales [X]. `plc_tags.cpp` usa un esquema más robusto (respaldo `.bak` y restauración).

## 6. Resumen de pruebas

`tests/t_e9_security.js` (18 comprobaciones, todas [V] salvo lo indicado): GET→405 y modo sin cambios; POST sin cabecera o con valor ≠ "1" → 405; POST correcto → 200; ninguna página usa GET; el .ino no registra `HTTP_GET` para `/plc/*` y recoge la cabecera (inspección de texto); la API SCADA no usa `/plc/*`; `arm` con PIN 0000 rechazado `disabled` por defecto; lectura sigue disponible.
`t_e9_core.js`, `t_e9_fw.js` y `t_e9_vset.js` cubren lease, TTL, duplicados, STOP, reload, límites y bloqueo contra el firmware C++ real compilado en host [V host; **no** sustituye la compilación para ESP32].

## 7. Recomendaciones antes de usar con alumnos

1. Mantener la operación remota **deshabilitada** salvo que la actividad lo requiera.
2. Si se habilita: cambiar `SCADA_PIN`, cambiar `AP_PASS`, no exponer el AP a Internet.
3. Mantener una parada de emergencia física independiente.
4. No conectar el SCADA a cargas peligrosas.
