# Avisos de terceros — PLC-CORE-MDE 6.10.0-rc.3.1 — E10 RC3.1

Este proyecto usa o puede usar componentes de terceros. Cada uno conserva su propia licencia. **Antes de publicar el repositorio, confirmar el texto original de cada licencia** (este archivo es un inventario, no reemplaza esos textos).

| Componente | Dónde se usa | Licencia declarada por su autor | Se distribuye en este paquete |
|---|---|---|---|
| Drawflow (`drawflow.min.js`, `drawflow.min.css`) | Editor FBD (web) | MIT | Sí (archivo minificado, raíz) |
| ArduinoJson 6.x | Firmware (lo instala el usuario con el Gestor de librerías) y pruebas de host (`tests/deps/ArduinoJson`) | MIT | Solo copia para pruebas de host; el firmware **no** la incluye |
| Arduino-ESP32 (core de Espressif 2.0.17) | Compilación del firmware | LGPL-2.1 (y otras, según componente) | No (lo instala el Gestor de tarjetas; las pruebas de host usan sus fuentes si están disponibles) |
| Chromium / Playwright | Solo pruebas de interfaz de desarrollo | BSD / Apache-2.0 | No |

La licencia del propio proyecto está en `LICENSE` / `LICENSE.txt` (PLC-CORE-MDE Community License v1.0). Uso educativo y personal permitido; uso comercial con autorización.
