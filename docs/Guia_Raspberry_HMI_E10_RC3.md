# HMI táctil con Raspberry Pi — PLC-CORE-MDE 6.10.0-rc.3 — E10 RC3

La HMI sigue siendo **solo web**: el PLC (ESP32) sirve `/hmi` y la Raspberry Pi con pantalla táctil y WiFi abre esa dirección en un navegador en modo kiosco. No hay firmware de HMI independiente en un ESP32, no hay Ethernet agregada al PLC, no hay HMI por RS485 en RC3 y **no se necesita Internet**.

> **Estado de validación**: la página `/hmi` se probó en Chromium de escritorio con viewports (800×480, 1024×600, 1280×720, 1366×768, 1920×1080 y móvil) y toque emulado. **No se probó en una Raspberry Pi física** ni con una pantalla táctil real; este documento no garantiza funcionamiento sin esa prueba (ver `docs/Protocolo_validacion_fisica_RC3.md`).

## 1. Conexión directa al AP del PLC
1. En el Pi, conecte al WiFi `PLC_CORE_MDE` (clave de ejemplo `12345678`; cámbiela en Ingeniería → WiFi y seguridad).
2. Dirección de la HMI: `http://192.168.4.1/hmi`. No hace falta router ni Internet.

## 2. Conexión a una red WiFi local
1. Desde un computador: Ingeniería (contraseña) → WiFi y seguridad → modo *AP + red* (recomendado) o *solo red*; ingrese SSID y clave.
2. Conecte el Pi a la misma red y use `http://<IP del PLC>/hmi` (la IP figura en el panel WiFi). Conviene reservar la IP en el router.
3. Si la red no está disponible el PLC recupera su AP y sigue accesible en `192.168.4.1`.

## 3. Abrir /hmi directamente (modo kiosco)
`/hmi` entra directo en **Operación** y nunca abre el editor. En el kiosco no existe el simulador ni su consola: son exclusivos del simulador web. El botón de pantalla completa de la barra superior es opcional cuando se usa `--kiosk`.

Navegador compatible (Chromium/Chrome recientes): no se usa ningún mecanismo propio de GitHub Pages ni de una consola externa; el kiosco funciona con la dirección del PLC.

```
chromium-browser --kiosk --noerrdialogs --disable-infobars \
  --disable-session-crashed-bubble --check-for-update-interval=31536000 \
  http://192.168.4.1/hmi
```
(En versiones recientes de Raspberry Pi OS el ejecutable puede llamarse `chromium`.)

## 4. Arranque automático
```
# ~/.config/autostart/plc-hmi.desktop
[Desktop Entry]
Type=Application
Name=HMI PLC-CORE-MDE
Exec=chromium-browser --kiosk --noerrdialogs --disable-infobars --disable-session-crashed-bubble http://192.168.4.1/hmi
```
En otros entornos use el autostart equivalente (p. ej. `/etc/xdg/lxsession/LXDE-pi/autostart`). Desactive el apagado de pantalla (Preferencias → Pantalla → Blanking desactivado) y oculte el cursor si la pantalla es táctil (`unclutter`).

## 5. Resolución y táctil
- La HMI se adapta al tamaño: el lienzo del proyecto se centra y escala proporcionalmente (coordenadas del proyecto intactas) y vuelve a ajustarse si cambia la resolución. Resoluciones de diseño prioritarias: 800×480, 1024×600, 1280×720, 1366×768 y 1920×1080.
- Para pantallas oficiales de 800×480 no hace falta cambiar nada. Si la pantalla táctil aparece desfasada, calibre con la herramienta del fabricante (`xinput_calibrator`) o rote la pantalla en `config.txt` según el fabricante.
- Los controles táctiles tienen un tamaño mínimo cómodo; las ventanas informativas se abren tocando el objeto (motor, portón, tanque, cinta, semáforo, horno).

## 6. Recuperación tras pérdida de comunicación
Si se pierde el enlace la HMI muestra **SIN ENLACE** y atenúa los valores (nunca presenta datos viejos como actuales); se recupera sola al volver. Si el Pi arranca antes que el PLC, recargue (F5) o reinicie el navegador. La pérdida del WiFi **no** detiene el programa ni cambia las salidas del PLC.

## 7. Acceso protegido a Ingeniería
El botón de Ingeniería (`/config`) pide la contraseña de Ingeniería. El firmware devuelve 401 a toda operación que modifica el PLC sin sesión. El operador ve datos y emite las órdenes concedidas (PIN armado); no puede cargar programas, RUN/STOP/RELOAD, editar TAGs, cambiar WiFi ni contraseñas. STOP no es una orden de operación de la HMI.

## 8. Pruebas físicas pendientes
Arranque del kiosco, reconexión tras reinicio del PLC, toque real, apagado de pantalla, consumo de CPU del navegador y retardo por WiFi: ver `docs/Protocolo_validacion_fisica_RC3.md`.
