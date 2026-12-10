# Arquitectura propuesta — persistencia de proyectos HMI en el ESP32 (para E9.5)

**Esto es una PROPUESTA técnica. No está implementada** en E9.2-B. No se modificó el runtime del PLC. Todo lo descrito es [P] diseño, sin validación en ESP32 físico.

## 1. Alcance y diferencias de almacenamiento

| Nivel | Dónde | Cuándo | Para qué |
|---|---|---|---|
| **Autosave local** | `localStorage` del navegador (`plc-core-mde.hmi.project`) | al editar | no perder trabajo; no toca el PLC |
| **Exportar / importar** | archivo `.hmi.json` en el equipo del usuario | a pedido | respaldo, copia entre equipos (se conserva tal cual) |
| **Guardar en PLC** | SPIFFS del ESP32 | **solo por acción explícita** | publicar el HMI para que lo abran otros navegadores |

Reglas: el autosave **nunca** escribe en la flash del ESP32; no hay escrituras periódicas a SPIFFS. Guardar en el PLC es siempre un gesto deliberado (botón + confirmación), con el mismo criterio que el programa PLC.

## 2. Un archivo de 700.000 caracteres no cabe en RAM

El límite del editor (700.000 caracteres de JSON) **no** debe suponerse cargable en la RAM del ESP32 (~300 KB libres tras WiFi y runtime, heap fragmentado). Por eso:

- El ESP32 **nunca construye un documento ArduinoJson del proyecto completo**.
- El navegador envía el proyecto por **trozos** (p. ej. 4 KiB) a `POST /api/v1/hmi/chunk`.
- El ESP32 escribe cada trozo directamente al archivo temporal, calculando CRC-32/SHA en streaming con un buffer fijo (≤ 1 KiB de pila/estático). No hay `String` crecientes ni `malloc` proporcional al tamaño.
- Validación **acotada**, también en streaming: tamaño máximo declarado (propuesta 192 KiB almacenados, tras gzip si se decide), profundidad de llaves/corchetes máxima, cabecera `{"format":"plc-hmi","version":N}` en los primeros bytes, número de trozos y orden, y hash final declarado por el cliente. La validación **semántica** completa (tags, expresiones, límites de objetos) ocurre en el navegador antes de enviar y otra vez al cargar; el ESP32 solo garantiza integridad y forma.
- Un proyecto que excede el límite de almacenamiento se **rechaza antes de escribir** (tamaño declarado en el primer mensaje) y el editor propone reducirlo o exportarlo a archivo.

## 3. Protocolo de guardado atómico

1. `POST /api/v1/hmi/begin` `{name, bytes, sha256, version}` → el ESP32 verifica espacio (`totalBytes - usedBytes` ≥ bytes + reserva), permiso de escritura y que no haya otra transferencia; abre `/hmi.tmp`.
2. `POST /api/v1/hmi/chunk` `{seq, data}` (repetible, idempotente por `seq`) → escribe, actualiza hash.
3. `POST /api/v1/hmi/commit` → cierra, compara tamaño y hash; si falla: borra `.tmp` y responde error. Si coincide:
   - `hmi.json` → `hmi.prev.json` (renombrar; el anterior se conserva);
   - `hmi.tmp` → `hmi.json`;
   - se escribe un pequeño `hmi.meta` `{version, bytes, sha256, ts}`.
4. Arranque: si existe `.tmp` sin `commit`, se borra; si `hmi.json` no coincide con `hmi.meta`, se restaura `hmi.prev.json` (**rollback**) y se informa.

Esto evita escrituras parciales visibles: el archivo activo solo cambia por un `rename`. Un corte de energía durante la transferencia deja el proyecto anterior intacto. La atomicidad del `rename` en SPIFFS debe **confirmarse en el equipo**; si no fuera suficiente, `hmi.meta` + `prev` permiten la recuperación descrita.

## 4. Versionado e integridad
- Campo `format` + `schemaVersion` dentro del archivo; el navegador migra versiones antiguas al cargar (el ESP32 no interpreta el contenido).
- `sha256` y `bytes` en `hmi.meta`; `GET /api/v1/hmi` responde con cabecera `ETag` = hash y se sirve en streaming (sin cargar en RAM), igual que los recursos web.
- Una versión anterior: `hmi.prev.json` (una sola; no se acumulan historiales para no consumir SPIFFS).

## 5. Permisos de escritura
- Reutiliza el mecanismo de acciones del PLC: cabecera `X-PLC-Action` **no es autenticación**, solo evita disparos accidentales. El PIN 0000 tampoco es seguridad.
- La escritura requiere estar **armado** el modo de edición del dispositivo (como el guardado del programa) y que `SCADA_COMMANDS_ENABLED` no sea determinante para esto: guardar un HMI no ejecuta comandos de planta.
- El PLC **no es un PLC de seguridad**; el HMI guardado no altera lógica ni salidas.

## 6. Convivencia en SPIFFS
Un directorio plano; nombres cortos con prefijo: `prog.json` (+`.tmp`), `hmi.json`, `hmi.prev.json`, `hmi.meta`, `cfg*.json`, `gfx_*` (recursos gráficos propios). El presupuesto (`docs/Presupuesto_almacenamiento_E9.md`) reserva 3 × 192 KiB para HMI (actual + previa + tmp), 2 × 80 KiB para programas, 256 KiB para gráficos y 25 % de margen. La web comprimida (≈ 400 KB) no compite con ellos.
Ninguna escritura de HMI debe bloquear el scan del PLC: se procesa un trozo por iteración de `loop()` fuera de la tarea de scan y con tamaño acotado.

## 7. Lo que queda por decidir/validar en E9.5
- Medir en ESP32 real: tiempo de escritura por trozo, GC de SPIFFS con 70–90 % de ocupación, atomicidad de `rename`.
- Tamaño real razonable de un HMI complejo (gzip en el navegador, `CompressionStream`, o guardar sin comprimir).
- Si se sirve el HMI guardado ya comprimido (`Content-Encoding: gzip`) reutilizando el servicio de E9.2-B.
- Estrategia de borrado y de desfragmentación si SPIFFS lo exige.
