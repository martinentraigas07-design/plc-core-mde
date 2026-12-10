# Seguridad de la persistencia y la edición remota del proyecto SCADA/HMI (E9.6)

Estado: **implementado y probado en host** (WebServer real de Arduino-ESP32 2.0.17 + `scada_proj.cpp` real, con ASan/UBSan). **No probado en ESP32 físico.**
El firmware continúa PENDIENTE DE COMPILACIÓN Y VALIDACIÓN EN ESP32 FÍSICO.

## 1. Qué se protege y qué NO

| Elemento | Qué puede hacer un cliente de la red | Efecto físico |
|---|---|---|
| `GET /api/v1/proj/get|getprev|info|verify` | Leer el proyecto guardado (pantallas HMI, TAGs, alarmas, diagnóstico). **Sin autenticación.** | Ninguno |
| `POST /api/v1/proj/edit…` y siguientes | Reemplazar o restaurar el proyecto guardado, **solo** con la edición habilitada (PIN, si lo hay) y un token vigente. | **Ninguno**: el proyecto es *datos de interfaz*. No contiene el programa del PLC, no arma comandos, no escribe salidas. Prueba `C1–C4` de `t_proj.cpp`. |
| Comandos remotos al PLC (VCMD/VSET) | Siguen **deshabilitados por defecto** (`SCADA_COMMANDS_ENABLED=0`). E9.6 no cambia esto. | — |

Consecuencia: el peor caso de un acceso no autorizado a la edición del proyecto es **alterar o borrar la presentación guardada** (disponibilidad/integridad de la HMI), no mover una salida. Aun así, una pantalla alterada puede **engañar al operador**; por eso el modelo exige red de confianza (sección 5).

## 2. Valores por defecto y justificación

* `SCADA_PROJ_WRITE_ENABLED = 1`: la persistencia remota queda **disponible**, porque su finalidad (guardar la HMI en el ESP32) es una función central del aula y no actúa sobre el proceso. Para entregar un equipo **solo lectura** se compila con `-DSCADA_PROJ_WRITE_ENABLED=0` (todas las escrituras responden 403 `disabled`; `info` lo indica).
* `SCADA_PROJ_PIN = ""` (vacío): **sin PIN**. Es coherente con el uso en un aula con red propia, y **se informa**: `GET /api/v1/proj/info` devuelve `"pin":0` y la interfaz lo muestra. Un PIN vacío significa que **cualquiera en la red puede habilitar la edición**. Para equipos expuestos a más usuarios: definir `SCADA_PROJ_PIN` (hasta 16 caracteres `[A-Za-z0-9_.-]`) antes de compilar.
* Edición habilitada = una **concesión** con vencimiento (120 s sin uso) y un token aleatorio de 32 bits (`esp_random()` en ESP32).

## 3. Controles implementados (E9.6)

| Control | Comportamiento | Prueba |
|---|---|---|
| PIN en tiempo constante | La comparación recorre siempre la longitud mayor; no corta en el primer byte distinto. | `A1–A4` |
| Bloqueo con retroceso | 5 PIN erróneos → 30 s; un segundo bloqueo seguido → 60 s; 120 s; tope 240 s. Un acierto lo reinicia. Antes: siempre 30 s (se podía reintentar indefinidamente con 5 intentos cada 30 s). | `A6–A10` |
| Revocación al habilitar de nuevo | Habilitar entrega un token nuevo y **anula el anterior**. | `B1–B2` |
| Token 0 nunca válido; bloquear lo invalida | Un token usado para bloquear no se puede reutilizar (anti-repetición dentro de la concesión). | `B3–B4` |
| Vencimiento | 120 s sin uso (renovable solo con token válido); también con `millis()` cerca del desbordamiento de 32 bits. | `B5–B10` |
| **Límite de tokens inválidos** (nuevo) | 10 tokens inválidos **seguidos** revocan la concesión y bloquean el habilitar (con retroceso). Evita probar los 2³² tokens contra una concesión viva. Un acierto reinicia la cuenta. | `C1–C5` |
| Sin eco de secretos | El PIN y el token **no** aparecen en `info`, en mensajes de error ni en cabeceras de respuesta. Respuestas con `Cache-Control: no-store`. | `H1–H7` |
| Entradas hostiles | Rutas con números negativos o desbordados, segmentos de más, `..`, `%00`, 5000 caracteres, nombres con `/`, `"`… nunca devuelven 200 ni dañan la memoria (ASan/UBSan). | `X1–X5`, `X1` de `t_proj.cpp` |
| Transferencias excesivas | `len > 192 KiB` → 413 sin crear temporal; fragmento > 4 KiB → 413; `len = 0` → 400; una sola transferencia a la vez (409). | `X3–X4`, `P2`, `P10` |
| Transferencias interrumpidas | La sesión inactiva vence a los 30 s y borra el temporal; el commit es transaccional (ver `Arquitectura_persistencia_SCADA_E9.md`). | `P13–P15`, barridos de corte de energía |

## 4. Lo que NO es autenticación (y no se presenta como tal)

* **CRC-32**: detecta corrupción accidental; no firma nada.
* **Cabecera `X-PLC-Action: 1`**: evita disparos accidentales (p. ej. un GET desde un enlace). Un script en la red la añade sin esfuerzo. Los navegadores la tratan como cabecera no simple (exige verificación previa), lo que dificulta el CSRF desde otras páginas web, pero **no** protege de un cliente que no es un navegador.
* **PIN**: es un secreto compartido de bajo entropía que viaja **en claro** (HTTP, no HTTPS) como segmento de la URL `/edit/<pin>`. Un observador de la red lo ve. Se eligió segmento de ruta porque el WebServer crudo del ESP32 no lee cuerpos pequeños de forma fiable (ver comentario en `scada_proj_http.cpp`). El firmware **no registra** URLs ni PIN en el puerto serie (verificado por búsqueda en el código); los registros del **navegador** y de cualquier proxy sí pueden guardarlos.
* **Token**: tiene 32 bits; circula en claro por la URL de cada operación de la concesión.
* **HTTPS no se activó**: el costo en RAM/flash/CPU del TLS en un ESP32 que además ejecuta el scan no está justificado para este alcance, y los certificados autofirmados deterioran el uso en el aula. Alternativas si se necesita: red aislada/VLAN, punto de acceso propio con WPA2 y contraseña, o proxy inverso externo.

## 5. Modelo de red de confianza (condición de uso)

1. El PLC y las estaciones de trabajo están en una **red local cerrada** (punto de acceso propio o red del laboratorio), sin reenvío de puertos ni exposición a Internet.
2. Quien tiene acceso a la red puede **leer** el proyecto guardado y, si conoce el PIN (o no hay PIN), **reemplazarlo**.
3. No hay cuentas, roles ni auditoría de usuarios. Para un registro de quién guardó qué, usar el proyecto integral exportado (archivo) y su control de versiones.
4. La edición remota del proyecto **no** habilita comandos remotos al PLC; esos siguen deshabilitados por defecto y se rigen por `Seguridad_comandos_E9_1.md`.
5. Esto **no** es un sistema de seguridad funcional ni de ciberseguridad industrial certificado.

## 6. Bloqueo del servidor HTTP y efecto sobre el scan

* El ciclo de escaneo corre en su propia tarea FreeRTOS (`PLC_SCAN`, prioridad 2, núcleo 1) y el servidor HTTP en `loop()` (prioridad 1). Una transferencia de proyecto ocupa **el servidor** (un fragmento ≤ 4 KiB: copia a RAM + escritura SPIFFS; y el **commit**: relectura completa para el CRC, hasta 192 KiB), pero la tarea de scan, de mayor prioridad, **expropia** a `loop()`; el scan no toca SPIFFS durante la ejecución. Por diseño, una operación lenta de proyecto retrasa **otras solicitudes HTTP**, no el scan.
* Riesgo residual: operaciones SPIFFS largas (recolección de basura) pueden mantener bloqueados recursos compartidos del sistema de archivos; el scan no los usa, pero otros accesos (p. ej. guardar el programa, `/load`) esperarían.
* **No medido en ESP32 físico**: el tiempo de escritura SPIFFS y de relectura depende de la ocupación y de la recolección de basura. Las pruebas de host verifican la **lógica** (el scan sigue avanzando entre solicitudes y no hay carreras: TSan, `t_threads`, `t_stop_race`), no la latencia real.
* Mitigaciones existentes: fragmentos pequeños, una sola transferencia a la vez, vencimiento por inactividad, límite de 192 KiB, reserva libre de 32 KiB. Pendiente: **medir en ESP32** la mayor pausa de `loop()` durante un commit de 192 KiB y comparar con el período de scan configurado.

## 7. Alternativas evaluadas y descartadas

| Alternativa | Motivo |
|---|---|
| Deshabilitar la persistencia remota por defecto | Rompe la función central del aula y no reduce el riesgo físico (la persistencia no actúa sobre el proceso). Se mantiene **opcional** con `SCADA_PROJ_WRITE_ENABLED=0`. |
| PIN obligatorio por defecto | Un PIN publicado en el repositorio no aporta seguridad; se prefiere un valor **vacío y declarado** antes que un PIN falso. |
| Presencia física (botón BOOT) para habilitar | Es la mejora más sólida sin TLS, pero depende del hardware de cada placa y **no puede verificarse aquí**. Queda como mejora para una etapa con ESP32 físico. |
| HTTPS en el ESP32 | Ver sección 4. |
| Rechazar volver a habilitar con una concesión activa y sin PIN | Con PIN vacío no impide nada (el atacante espera el vencimiento) y rompe el flujo legítimo de recargar la página. Se optó por **revocar** el token anterior, de modo que el editor legítimo ve `bad_token`. |

## 8. Cómo desplegar con más cautela

1. Definir `SCADA_PROJ_PIN` de 8+ caracteres antes de compilar y **no** subirlo al repositorio.
2. O compilar con `-DSCADA_PROJ_WRITE_ENABLED=0` y cargar el proyecto con un cliente de confianza durante la puesta en marcha.
3. Mantener la red del PLC aislada de Internet.
4. Hacer una copia del proyecto integral (`.mdeproj.json`) antes de cada sesión de clase.
