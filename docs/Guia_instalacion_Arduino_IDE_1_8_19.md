# Guía de instalación — Arduino IDE 1.8.19 (PLC-CORE-MDE E9)

No hace falta Node.js para programar el equipo: `firmware/data/` ya viene generado en el ZIP.

## 1. Requisitos
| Componente | Versión |
|---|---|
| Arduino IDE | **1.8.19** |
| Paquete de placas | **esp32 by Espressif Systems 2.0.17** (Gestor de tarjetas) |
| Librería | **ArduinoJson 6.x** (no 7.x) — Gestor de librerías |
| Plugin de datos | *ESP32 Sketch Data Upload* (ESP32FS) para IDE 1.x, copiado en `Documentos/Arduino/tools/ESP32FS/tool/esp32fs.jar` |
| Placa | ESP32 DevKit V1 (flash 4 MB — ver `Configuracion_particiones_ESP32.md`) |

## 2. Pasos
1. Descomprimir el ZIP de entrega en una carpeta **sin acentos ni espacios** si es posible.
2. **Renombrar la carpeta `firmware` a `PLC_CORE_MDE`** (el IDE 1.8.19 exige que la carpeta del sketch se llame igual que el `.ino`; si no, ofrece «moverlo» y **solo mueve el `.ino`, dejando afuera los `.cpp/.h`** y la compilación falla). Luego abrir `PLC_CORE_MDE/PLC_CORE_MDE.ino`: el IDE carga todos los `.cpp/.h` de esa carpeta (27 fuentes, incluye `scada_*.cpp`) y respeta `partitions.csv` y la carpeta `data/`.
3. Herramientas → Placa → **ESP32 Dev Module**. Dejar CPU 240 MHz, Flash 80 MHz, **Flash Size 4MB**, Core Debug Level None. (*Partition Scheme* se ignora: manda `partitions.csv`.)
4. Primera instalación de E9 sobre un equipo con E8: borrar la flash completa (menú **Erase All Flash Before Sketch Upload → Enabled** si existe en tu versión; si no, `esptool.py --port <PUERTO> erase_flash`) porque cambia la tabla de particiones; ver `Migracion_E8_a_E9.md`). Después se puede volver a *Disabled*.
5. Verificar/Compilar. **Anotar** "El Sketch usa X bytes" y "Las variables globales usan Z bytes" y enviarlos (es el dato que falta).
6. Subir. Luego cargar la web (`Guia_carga_SPIFFS.md`).
7. Cambiar el PIN de comandos SCADA en `firmware/scada_config.h` (`SCADA_PIN`, por defecto `"0000"`) **antes** de usar el equipo con alumnos.

## 3. Si algo falla
- *`ArduinoJson.h` no encontrado* → instalar ArduinoJson 6.x.
- *Error de particiones / "doesn't fit"* → la tabla está en `firmware/partitions.csv`; revisar que esté junto al `.ino` y validar con `node tools/check_partitions.js` (opcional).
- *Monitor serie vacío* → 115200 baudios.
- Errores de compilación en `PLC_CORE_MDE.ino` en las rutas `/api/v1/*`: **esa parte no fue compilada con Arduino-ESP32** en el entorno de desarrollo (solo la lógica `scada_*.cpp` se compiló en host). Enviar el mensaje de error completo.


## 4. Comprobación previa (opcional, solo para quien tenga Node.js)
`node tools/check_arduino_package.js` verifica de forma **estática** que cada `#include "…"` local exista, que haya un único `.ino`, que `partitions.csv` y `data/` estén junto a él y qué cabeceras externas se necesitan. **No compila.** Para programar el equipo no hace falta Node.js.

## 5. Estado de la compilación
En el entorno de desarrollo **no se pudo compilar con Arduino IDE ni con Arduino CLI** (la descarga de las herramientas estaba bloqueada). Lo verificado: compilación de las fuentes de lógica en computadora contra las fuentes de Arduino-ESP32 2.0.17 con shims (`tests/hostino/`) y la comprobación estática anterior. **El firmware continúa PENDIENTE DE COMPILACIÓN Y VALIDACIÓN EN ESP32 FÍSICO.** Al compilar por primera vez anote «El Sketch usa X bytes» y «Las variables globales usan Z bytes» y los mensajes de error, si los hay.
