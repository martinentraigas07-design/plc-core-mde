# Procedimiento de compilación para ESP32 — E10 RC3 (NO ejecutado en este entorno)

El desarrollo no dispone del toolchain de ESP32: la compilación para el chip **no se realizó**. Lo que sí se hizo: compilación del firmware en el **host** (`tests/hostfw`, `tests/hostino`) con ArduinoJson para ejercitar la lógica.

Pasos para el usuario:
1. Instalar Arduino IDE 1.8.19 y el core ESP32 indicado en `docs/Guia_instalacion_Arduino_IDE_1_8_19.md`, más ArduinoJson (versión de la guía).
2. Abrir `PLC-CORE-MDE.ino`, placa ESP32 con el esquema de particiones de `docs/Configuracion_particiones_ESP32.md`.
3. Compilar y registrar: tamaño de sketch, RAM global. Resolver cualquier advertencia/error y comunicarlo antes de validar.
4. Cargar los datos con la herramienta SPIFFS (`docs/Guia_carga_SPIFFS.md`): `firmware/data` debe ser exactamente el resultado de `node tools/build_web.js` (`--check` lo comprueba). Presupuesto estimado RC3-S2: 60 archivos, ~516 KB distribuidos, ~24,6 % de la partición E9.
5. Verificar `6.10.0-rc.3 — E10 RC3` en las páginas y seguir `docs/Protocolo_validacion_fisica_RC3.md`.
