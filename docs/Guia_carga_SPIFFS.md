# Guía de carga de SPIFFS — PLC-CORE-MDE E9

`firmware/data/` contiene la web ya generada (27 archivos, sin directorios, nombres ≤ 31 caracteres). **No se necesita Node.js.**

## Método A — Arduino IDE 1.8.19 (plugin ESP32FS)
1. Cerrar el Monitor Serie.
2. Herramientas → **ESP32 Sketch Data Upload**.
3. En la salida, **comprobar** que use la partición de E9: offset `0x1C0000` y tamaño `0x230000` (2.293.760). Si muestra `0x290000`/`0x160000`, el plugin está ignorando `partitions.csv` → usar el Método B.

## Método B — mkspiffs + esptool (siempre válido)
```
mkspiffs -c firmware/data -b 4096 -p 256 -s 0x230000 spiffs.bin
esptool.py --chip esp32 --port <PUERTO> --baud 921600 write_flash 0x1C0000 spiffs.bin
```
(Valores de `firmware/partitions.csv`: fila `spiffs`. Si se usa otra tabla, tomar offset y tamaño de su fila `spiffs`.)

## Importante
- Cargar SPIFFS **borra el programa guardado** (`/program.json`) y los TAGs. Respaldar antes: en el editor, *Exportar proyecto* (`.plc`).
- Después de cualquier cambio en la web del repositorio: `node tools/build_web.js` y luego `node tools/build_web.js --check` (solo para quien modifica el código; el ZIP ya viene generado).
- Verificación: abrir `http://192.168.4.1/` y `http://192.168.4.1/scada.html`; `http://192.168.4.1/api/v1/info` debe devolver JSON con `"api":1`.
- Tras cargar, medir el uso real: el firmware puede informar `SPIFFS.usedBytes()`; comparar con la estimación (777.728 B) y enviar el dato.
