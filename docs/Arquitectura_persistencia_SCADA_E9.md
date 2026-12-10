# Arquitectura de persistencia HMI/SCADA en el ESP32 y exclusión de escritura — E9.5-A y E9.5 §2

**Estado:** implementado y verificado **en host** (hostino con las fuentes reales de Arduino-ESP32 2.0.17 + shims, ASan; Node; Chromium real). **No** está compilado ni probado en ESP32 físico: *el firmware continúa PENDIENTE DE COMPILACIÓN Y VALIDACIÓN EN ESP32 FÍSICO*. Evidencia clase [V] (host) y [P] (diseño); nada es [E] (hardware).

## 1. Qué se guarda y qué no

El ESP32 guarda **un proyecto** (el archivo integral `plc-core-mde.project`, ver `Formato_proyecto_integral_E9.md`, o el HMI solo) como **bytes opacos**: nunca lo interpreta, nunca arma un documento ArduinoJson con él, nunca lo carga entero en RAM. Eso mantiene el consumo de RAM del firmware acotado y la superficie de ataque mínima.

**Guardar un proyecto NO ejecuta nada de planta:** no toca salidas, consignas (VS), bits de comando (VC), ni el modo RUN/STOP. Es un archivo; punto. El programa PLC se sigue guardando solo con «Guardar en PLC» del editor (`/save`), que es otro camino.

## 2. Archivos y versiones

SPIFFS plano, nombres ≤ 15 caracteres (SPIFFS no tiene directorios):

| Archivo | Rol |
|---|---|
| `/proj.json` | versión **activa** |
| `/proj.prev` | versión **anterior** (una) |
| `/proj.tmp` | transferencia en curso (se borra al terminar o vencer) |

Cada archivo es **autocontenido**: primera línea = encabezado JSON `{f,fv,ver,len,crc,ts,name}`, luego `len` bytes de cuerpo. No hay archivo de metadatos aparte que pueda quedar inconsistente: versión e integridad viajan con los bytes.

* **Integridad:** CRC-32 (IEEE, igual que zlib/PNG), calculado en streaming. Detecta corrupción **accidental**; **no** es firma ni autenticación.
* **Atomicidad:** se escribe en `/proj.tmp`, se verifica el CRC y la longitud, y recién entonces se rota (`activa → prev`, `tmp → activa`). Un corte de energía deja siempre una versión válida.
* **Recuperación al arrancar:** se elige la versión **válida de mayor número**; si una está dañada se **informa** (no se borra en silencio) y se usa la otra.
* **Restaurar** la versión anterior crea una **versión nueva** (número mayor) con esos bytes, nunca «retrocede» un número.
* **Simultaneidad optimista:** el cliente envía `base` (la versión que vio). Si cambió, la respuesta es `409 conflict` con `cur`, y el cliente decide (`force` para sobrescribir, con confirmación).
* **Límites provisionales:** cuerpo ≤ 192 KiB, fragmento ≤ 4 KiB, reserva libre de 32 KiB tras la transferencia, sesión inactiva vence a los 30 s. Son valores a **medir en el equipo físico**.

## 3. Protocolo HTTP (`/api/v1/proj/…`)

Todas las operaciones que cambian algo son `POST` y exigen la cabecera `X-PLC-Action: 1` (protección básica contra peticiones cruzadas desde una página ajena; **no es autenticación**). Lectura: `GET`.

| Operación | Ruta |
|---|---|
| estado / lectura | `GET info`, `get`, `getprev`, `verify` |
| habilitar edición | `POST edit` o `edit/<pin>` → token de edición con arrendamiento (120 s), `renew/<tok>`, `lock/<tok>` |
| guardar | `begin/<tok>/<len>/<crc>/<base>/<force>/<ts>/<name>` → `chunk/<tok>/<sid>/<seq>/<crc>/<len>` (×N) → `commit/<tok>/<sid>` o `cancel/<tok>/<sid>` |
| restaurar anterior | `restore/<tok>/<base>/<force>` |

**Decisión de diseño — sin cuerpo en las operaciones de control.** El `WebServer` de Arduino-ESP32 lee el cuerpo crudo de una carga en trozos fijos de 1436 bytes; con menos bytes disponibles `Stream::readBytes` espera al *timeout*. Para no depender de eso: los parámetros viajan **en la ruta** (solo `[A-Za-z0-9_.-]` y decimales) y los fragmentos de datos se **rellenan con ceros** hasta un múltiplo de 1436, con la longitud útil indicada en la ruta; el firmware valida `Content-Length` y descarta el relleno. El manejador es un `RequestHandler` propio, **asignado en el heap** (el destructor de `WebServer` lo libera).

## 4. Permisos explícitos

* `SCADA_PROJ_WRITE_ENABLED` (compilación): `0` ⇒ el firmware rechaza toda escritura (solo lectura).
* La edición exige un **token de edición** (arrendamiento corto, renovable) y, si se compila con `SCADA_PROJ_PIN`, ese PIN (5 fallos ⇒ bloqueo de 30 s).
* **El PIN `0000` y `X-PLC-Action` no son seguridad.** Son un freno contra errores y peticiones accidentales. La red del PLC debe tratarse como una red de confianza (ver `Informe_auditoria_firmware_E9_1C.md`).
* **No se habilitan comandos remotos por esta vía**: `SCADA_COMMANDS_ENABLED` sigue en `0` por defecto y guardar/importar un proyecto jamás lo cambia.

## 5. Cliente (navegador)

`js/scada/scada_proj.js` (protocolo: crc32, fragmentación, reintentos por fragmento ante red/CRC/E-S, cancelación al fallar, mensajes en español) y `js/scada/scada_proj_ui.js` (pestaña **Proyecto** de `scada.html`). El navegador sigue guardando su copia local (autoguardado) **separada** de la del PLC; la pestaña muestra «local modificado / PLC / exportado» y **pide confirmación en línea** antes de reemplazar o restaurar. Estado de sincronización en `localStorage` (`plc-core-mde.proj.sync.v1`) — solo una ayuda de interfaz, no una fuente de verdad.

## 6. Exclusión de escritura entre pestañas (fencing tokens) — E9.5 §2

Problema: dos pestañas del navegador con la misma base IndexedDB (historial/alarmas) no deben escribir a la vez; un candado «de buen comportamiento» no basta si una pestaña se queda dormida y despierta después de que otra tomó el control.

Solución (`scada_hist.js`, `scada_sup.js`):
* Una **generación (`gen`) monótona** y un **dueño (`owner`)** viven en un almacén `fence` dentro de la **misma base** (lectura–compara–cambia atómica por transacción).
* Toda **escritura** abre su transacción incluyendo el almacén `fence` y **aborta** si el token (`gen`,`owner`) ya no es el vigente (`FenceLostError`), notificando con `onFenceLost`.
* Tomar el control (`fenceAcquire(owner, expect)`) es compara-y-cambia sobre el estado esperado; renovar y liberar también verifican el token.
* La pestaña que pierde el token **deja de escribir** y lo informa; una pestaña «dormida» que despierta **no puede** pisar datos nuevos.
* Pruebas: `t_e9_5_fence.js` (respaldo en memoria con la misma semántica) y `tests/browser/t_e9_5_fence.py` (IndexedDB **real** en Chromium con varias pestañas).

## 7. Qué NO cubre

No hay cifrado ni autenticación fuerte; no hay sincronización multiusuario; no se mide aún el desgaste de flash (cada guardado reescribe 2 archivos pequeños); la capacidad real de SPIFFS y los tiempos de transferencia se medirán en hardware (ver `Informe_memoria_almacenamiento_E9_5.md` y `Limitaciones_y_pendientes_E9_5.md`).
