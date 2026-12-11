# Persistencia recuperable de credenciales y WiFi — 6.10.0-rc.2 — E10

**Defecto auditado (RC1):** `plc_auth.cpp` y `plc_wifi.cpp` guardaban escribiendo un temporal, **borrando el archivo vigente** y luego renombrando. Si el renombrado fallaba, el archivo vigente se perdía y, tras reiniciar, el PLC volvía a aceptar la contraseña de fábrica `123456` (auditoría: `rename_failure=4 persisted=0 default_after_restart=1`).

## Diseño (`firmware/plc_store.*`)
Para cada «raíz» (`/auth`, `/wifi`): `<raíz>.json` (activo), `<raíz>.bak` (último válido anterior), `<raíz>.tmp` (escritura en curso). Formato del registro: `PLCR1 <crc32 hex8> <longitud>\n<carga>`.

**Guardar**: (1) escribir el temporal y **releerlo/verificarlo** (longitud + CRC); (2) rotar: el activo válido pasa a `.bak` (rename, sin borrarlo; un activo corrupto se descarta conservando el respaldo); (3) `rename(tmp → activo)`; si falla, se restaura `bak → activo`. En ningún punto se elimina el último registro válido antes de que el nuevo esté confirmado.

**Cargar**: activo íntegro → úsalo; si no, respaldo íntegro → se promueve; si existen archivos activo/respaldo pero ninguno es íntegro → **DAÑADO**; si no hay ninguno → **NUEVO**. Un temporal solitario **nunca** se adopta (puede ser un guardado interrumpido).

## Autenticación
| Estado | Cuándo | `123456` | Ingeniería |
|---|---|---|---|
| NUEVO | no hay archivos | solo para la configuración inicial | sí |
| CONFIGURADO | registro íntegro | **no** | sí (contraseña propia) |
| DAÑADO | existen archivos pero ninguno íntegro | **no** | bloqueada (`423 auth_damaged`); HMI/Monitor siguen |

Cambio exitoso: persiste, invalida todas las sesiones y abre una nueva. Cambio fallido: conserva la contraseña anterior (en memoria y en disco) y las sesiones.

**Recuperación local (sin puerta trasera remota):** con el PLC encendido, mantener pulsado **SW1 (GPIO 18) 10 s**. Solo si el estado es DAÑADO, `loop()` borra los archivos de credenciales y el PLC vuelve a NUEVO (hay que fijar una contraseña propia). No existe ruta HTTP para esto. La pulsación conmuta la WiFi al empezar y la restablece a los 10 s. Contraseña olvidada con configuración sana: recarga de SPIFFS (borra datos; exportar antes).

## WiFi
Mismo almacén. Registro dañado ⇒ AP por defecto (el acceso nunca se pierde); respaldo recuperado ⇒ `"store":1`; dañado ⇒ `"store":2` en `/api/wifi/status`.

## Pruebas (`tests/hostino/t_auth_persist.cpp`, 81 comprobaciones)
Falla de apertura (8 posiciones), escritura parcial y silenciosa (8 + 8 cortes), fallo de rename/remove/close, sin espacio, **corte de energía tras cada una de las 41 operaciones** del cambio y 21 del primer guardado, archivo vacío/basura/truncado/CRC alterado/borrado/con basura final con y sin respaldo, recuperación local con SW1 real (`ledTask`), invalidación de sesiones, matriz endpoint×método, y las mismas fallas para WiFi. **Mutación**: reinsertando «borrar antes de renombrar» la prueba falla (10 fallas; `mutacion_remove_antes_de_rename.log`). Modelo de SPIFFS de host (no el SPIFFS real del ESP32).
