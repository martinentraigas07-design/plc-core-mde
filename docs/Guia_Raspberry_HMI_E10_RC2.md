# HMI táctil con Raspberry Pi — PLC-CORE-MDE 6.10.0-rc.2 — E10

La HMI sigue siendo **solo web**: el PLC (ESP32) sirve `/hmi` y la Raspberry Pi con pantalla táctil y WiFi abre esa dirección en Chromium en modo kiosco. No hay firmware de HMI independiente, ni RS485/Ethernet para la HMI (RS485 queda como interfaz Modbus de expansión del PLC).

> **Estado de validación**: la página `/hmi` se probó en Chromium de escritorio con viewports y toque emulados. **No se probó en una Raspberry Pi física**; este documento no garantiza funcionamiento físico sin pruebas en el equipo real.

## 1. Conexión directa al AP del PLC
1. En el Pi: conectar al WiFi `PLC_CORE_MDE` (clave de ejemplo `12345678`; cámbiela en Ingeniería → WiFi y seguridad).
2. Dirección de la HMI: `http://192.168.4.1/hmi`. No hace falta router ni Internet.

## 2. Conexión a una red WiFi existente
1. En un computador: Ingeniería (contraseña) → WiFi y seguridad → modo *AP + red* (recomendado) o *solo red*; ingresar SSID y clave.
2. Conectar el Pi a la misma red. Usar `http://<IP del PLC>/hmi` (la IP aparece en el panel WiFi).
3. Si la red no está disponible, el PLC recupera su AP y sigue accesible en `192.168.4.1`.

## 3. Modo operación y pantalla completa
`/hmi` entra directamente en **Operación** (nunca abre el editor). El botón **Pantalla completa** de la barra superior ocupa toda la pantalla; con `--kiosk` ya está a pantalla completa. Para enviar órdenes: **Armar comandos** con el PIN de operación.

## 4. Arranque automático del navegador
```
# ~/.config/autostart/plc-hmi.desktop
[Desktop Entry]
Type=Application
Name=HMI PLC-CORE-MDE
Exec=chromium-browser --kiosk --noerrdialogs --disable-infobars --disable-session-crashed-bubble http://192.168.4.1/hmi
```
Desactivar el apagado de pantalla (Preferencias → Pantalla → Blanking desactivado). En otros entornos use el autostart equivalente (p. ej. `/etc/xdg/lxsession/LXDE-pi/autostart`).

## 5. Reconexión
Si se pierde el enlace la HMI muestra **SIN ENLACE** y atenúa los valores (nunca presenta datos viejos como actuales); se recupera sola al volver. Si el Pi arranca antes que el PLC, recargue (F5) o reinicie el navegador.

## 6. Acceso protegido a Ingeniería
El botón «Ingeniería» (`/config`) pide la contraseña de Ingeniería. El firmware devuelve 401 a toda operación que modifica el PLC sin sesión, y exige además `X-PLC-Action: 1` y el método POST. En un puesto desatendido no deje la sesión de Ingeniería abierta y fije una contraseña propia (`123456` es solo para la configuración inicial).

## 7. Restricciones del modo operador
El operador ve datos y emite las órdenes permitidas por la concesión armada (PIN). **No** puede: cargar/guardar programas, RUN/STOP/RELOAD, editar TAGs, cambiar WiFi ni contraseñas. STOP no es una parada de emergencia certificada.

## 8. Pruebas físicas pendientes
Verificar en el equipo real: arranque del kiosco, reconexión tras reinicio del PLC, comportamiento táctil, apagado de pantalla, consumo de CPU del navegador y retardo de actualización por WiFi.
