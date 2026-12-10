# Informe de seguridad del firmware — E9.1-C
**No es un PLC de seguridad. El PIN `0000` no es seguridad. La operación remota está DESHABILITADA de fábrica (`SCADA_COMMANDS_ENABLED 0`).** `X-PLC-Action` **no es autenticación**: solo impide que una navegación o imagen accione `/plc/*` por GET.

Probado ejecutando los **handlers reales** con peticiones HTTP crudas (`t_http`), con comandos deshabilitados y habilitados [V]:
- Métodos: `POST` a `snapshot` y `GET` a `arm` no responden 200; `/plc/*`: GET → 405, POST sin cabecera → 405 y el PLC sigue en RUN; POST + `X-PLC-Action: 1` → 200 (cambia el modo).
- Deshabilitado: `arm` → 403 `disabled`; ni siquiera cuenta intentos de PIN.
- Habilitado: PIN, token, TTL (100–10 000 ms), idx 0..15 / 0..7, límites VSET, ids duplicados (anillo de 8), cuerpo >240 B → 400, JSON inválido → 400, tipos erróneos → 400, mutex ocupado → 503, STOP → sesión cerrada.
- **Ninguna ruta SCADA escribe salidas físicas**: solo bits VCMD y registros VSET que el programa del usuario puede o no usar; las lecturas SCADA no producen escrituras de pines [V].
- Clientes E9: el cambio GET→POST de `/plc/*` está cubierto por `t_e9_security` y la API del simulador/`plc_api.js`.
**Riesgos documentados (no bloquean el uso educativo, no se cambió la configuración):** denegación de armado con PIN falsos (bloqueo 30 s); `arm` reemplaza la sesión vigente; comparación de PIN no constante; sin TLS ni autenticación de usuario; endpoints legacy (`/save`, `/load`, `/tags/save`) sin autenticación (como en E8); `/save` no atómico.
Recomendación para uso con comandos habilitados: cambiar `SCADA_PIN`, red WiFi aislada, no exponer a Internet.
