# Guía de instalación — PLC-CORE-MDE 6.10.0-rc.2 — E10

> El firmware **no fue compilado ni probado en un ESP32 físico** en este entorno. Esta guía es el procedimiento a ejecutar por el usuario.

## 1. Simulador web (sin hardware)
1. Descomprima el ZIP. Abra `simulador.html` con un servidor HTTP local (`python3 -m http.server 8080` en la carpeta) y entre a `http://127.0.0.1:8080/simulador.html` (los Web Locks requieren contexto seguro; `127.0.0.1` lo es).
2. Inicio → «Abrir un ejemplo» (cinco ejemplos integrales). El botón **HMI** abre la pantalla de operación. El simulador no pide contraseña.

## 2. Compilar el firmware (Arduino IDE 2.x; para el IDE 1.8.19 vea `docs/Guia_instalacion_Arduino_IDE_1_8_19.md`: la carpeta debe llamarse `PLC_CORE_MDE`)
- Placa: `ESP32 Dev Module` con núcleo **arduino-esp32 2.0.17** (WebServer 2.0.17). Biblioteca: **ArduinoJson 6.21.x**.
- Esquema de particiones: use el `firmware/partitions.csv` incluido (SPIFFS de 0x230000 B = 2 240 KiB, sin OTA).
- Abra `firmware/PLC_CORE_MDE.ino`, compile y cargue por USB.
- Alternativa: `arduino-cli compile --fqbn esp32:esp32:esp32 --build-property build.partitions=partitions firmware` (con el `partitions.csv` en la carpeta del sketch).
- Si falla, copie el primer error completo; la compilación de host (`tests/hostino`) no garantiza la del ESP32.

## 3. Cargar la interfaz web (SPIFFS)
1. En la raíz: `node tools/build_web.js` (regenera `firmware/data`; `--check` verifica sincronía).
2. Cargue `firmware/data` a SPIFFS con la herramienta «ESP32 Sketch Data Upload» (2.0.x) o `mkspiffs` + `esptool`. Tamaño ~500 KB, 23,8 % de la partición.
3. Vuelva a cargar `data` siempre que cambie la versión.

## 4. Primer acceso
1. Conéctese al WiFi `PLC_CORE_MDE` (clave `12345678`); abra `http://192.168.4.1/`.
2. Elija **Ingeniería** → contraseña `123456` (de desarrollo) → **WiFi y seguridad** → cambie la contraseña.
3. Programe en FBD/Ladder, guarde el programa y pulse RUN. Cree el SCADA y use «Guardar en el PLC».
4. **HMI — Operación** (`/hmi`) carga el proyecto guardado en el PLC.

## 5. WiFi AP + red local
- Ingeniería → WiFi y seguridad → modo «AP + red», SSID y clave de la red. La IP asignada se muestra en el portal.

## 6. Raspberry Pi (kiosco)
- Ver el detalle completo (AP directo, red existente, modo operación, pantalla completa, autoarranque, reconexión, acceso protegido a Ingeniería y restricciones) en `docs/Guia_Raspberry_HMI_E10_RC2.md` y en el Manual.
- Comando base: `chromium-browser --kiosk --noerrdialogs --disable-infobars http://192.168.4.1/hmi`. **No validado en Raspberry físico.**

## 7. GitHub Pages (preparación; NO se publicó nada)
- El paquete incluye `.nojekyll`. Pages sirve solo el simulador (sin PLC): las rutas `/hmi` y `/config` existen en el firmware; en Pages use `hmi.html` y `config.html`.

## 8. Verificación reproducible
`ARDUINOJSON=<ruta>/ArduinoJson/src sh tests/run_all.sh` (Node + hostino + navegador). `SKIP_BROWSER=1` omite el navegador y se informa como OMITIDO.
