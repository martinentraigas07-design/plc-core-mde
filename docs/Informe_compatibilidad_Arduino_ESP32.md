# Compatibilidad con Arduino-ESP32 2.0.17 / IDE 1.8.19

## Qué se compiló realmente (y qué no)
- **Compilado en host (g++ 13, `-std=gnu++11 -fno-rtti -fexceptions`, como `platform.txt` 2.0.17)**: el `.ino` COMPLETO (con prototipos generados emulando el IDE y también sin ellos) y los 12 `.cpp` del firmware, enlazados con
  las **fuentes reales** de Arduino-ESP32 2.0.17: `WebServer.cpp`, `Parsing.cpp`, `FS.cpp`, `vfs_api.cpp`, `WString`, `Print`, `Stream`, `IPAddress`, `MD5Builder`, `base64`, `libb64`, `stdlib_noniso`, `mimetable`.
- **Shims estrictos** (no aceptan "cualquier cosa"): GPIO/ADC/LEDC, FreeRTOS (mutex no recursivo con timeout), WiFi/WiFiClient, SPIFFS (sobre el VFS real), `esp_random`, MD5 ROM. `check_shim_signatures.py` comprueba que las 15 funciones HAL usadas
  tienen **la misma firma que las cabeceras reales** (control negativo incluido). FreeRTOS/WiFi/SPIFFS/`esp_random`: cabeceras ESP-IDF no vendorizadas → revisión manual [P].
- **NO compilado**: nada con el toolchain Xtensa (gcc 8.4), ni enlace, ni tamaño de binario, ni partición. Arduino CLI: descarga/ejecución **denegada** por el sistema de permisos; no se reintentó ni se evadió [X].

## Hallazgos de compatibilidad
- **H1** `HEX` (macro de `Print.h`) ≠ identificador local → no compilaba. Corregido.
- **H2** orden typedef/prototipos del IDE. Corregido.
- Sin funciones de Arduino-ESP32 3.x; sin cambios de dependencias; ArduinoJson 6.x (`StaticJsonDocument<256>`, `is<long>`).
- `server.arg("plain")` para cuerpos POST (2.0.17), `collectHeaders` en `apStart`, modo chunked cuando `_contentLength == CONTENT_LENGTH_UNKNOWN`: verificados contra el código real del WebServer ejecutando los handlers [V].
- `HTTP_ANY` (255) del WebServer real: aviso de `-fsanitize=enum` upstream (H14).
- Avisos `-Wformat` en `plc_modbus.cpp` (`%lu` con `uint32_t`): pre-existente, mismo tamaño en Xtensa.
- Diferencias host↔ESP32 que **no** se pueden descartar: gcc 8.4 vs 13, newlib/xtensa vs glibc (`snprintf("%ld")`, `itoa`), tamaños de pila, `-Os -fstack-protector -fno-jump-tables`, allocator del heap.

## Veredicto
Compatible con 2.0.17 **según el código real de las bibliotecas y las flags del `platform.txt`**; hay dos defectos de compilación corregidos. La compilación real en el IDE sigue **pendiente**.
