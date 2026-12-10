# Migración E8 → E9

## Qué cambia
1. **Tabla de particiones** nueva (`firmware/partitions.csv`): SPIFFS pasa de `0x290000` a `0x1C0000`. Por eso **el contenido SPIFFS de E8 no se conserva**: hay que volver a cargar la web.
2. **Sin OTA** (ver `Configuracion_particiones_ESP32.md` §4).
3. Nodos nuevos `vcmd1..vcmd8` (bits de comando SCADA V0..V7) en FBD, Ladder, `.plc` y firmware. **Los proyectos `.plc` de E8 siguen abriendo sin cambios** (los nodos nuevos son opcionales).
4. Rutas nuevas `/api/v1/*` y página `scada.html`. Las rutas de E8 (`/status`, `/nodes`, `/plc/*`, `/save`, `/load`…) **no cambian**.

## Procedimiento seguro
1. **Respaldo** (con el equipo E8 aún funcionando): en el editor FBD/Ladder, *Exportar proyecto* (`.plc`). Alternativa: abrir `http://192.168.4.1/load` y guardar el JSON. Los TAGs: `http://192.168.4.1/tags/get`.
2. Confirmar flash 4 MB (`esptool.py flash_id`).
3. Cambiar `SCADA_PIN` en `firmware/scada_config.h`.
4. Grabar el sketch con **borrado total de flash** (guía de instalación, paso 4).
5. Cargar SPIFFS (`Guia_carga_SPIFFS.md`).
6. Importar el `.plc` respaldado y ejecutar.
7. Revertir a E8 (si hiciera falta): volver a grabar el sketch E8 con su esquema *Default 4MB with spiffs* **y borrado total**, y recargar su web. No hay reversión parcial.

## Qué se pierde sin respaldo
Programa guardado (`/program.json`), TAGs y cualquier archivo en SPIFFS. Los datos de WiFi del AP son constantes del firmware, no se pierden.

## No verificado
Procedimiento no ejecutado en hardware.
