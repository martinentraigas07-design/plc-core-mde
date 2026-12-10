# Configuración de particiones — PLC-CORE-MDE E9

Estado: **tabla verificada por script (alineación, solapes, límites); NO probada en hardware** (no hay ESP32 en este entorno).

## 1. Hipótesis y cómo comprobarla
Se asume un ESP32 DevKit V1 con **4 MB de flash**. Comprobarlo antes de grabar:

```
esptool.py --port <PUERTO> flash_id
```
Debe informar `Detected flash size: 4MB`. Si informa otro tamaño, **no usar** `firmware/partitions.csv` tal cual: avisar para recalcularla (`node tools/check_partitions.js firmware/partitions.csv <bytes>` valida cualquier variante).

## 2. Esquemas analizados (Arduino-ESP32 2.0.17, `tools/partitions/*.csv`, leídos del repositorio oficial)
| Esquema | App | OTA | SPIFFS | ¿Sirve a E9? |
|---|---|---|---|---|
| `default` (por defecto del IDE) | 2 × 1.280 KiB | sí | **0x160000 = 1.440 KiB** (E8 suponía 0x170000: era incorrecto) | Funciona (web ≈ 54 %), poca reserva para proyectos/trends |
| `no_ota` | 2.048 KiB | no | 0x1E0000 = 1.920 KiB | Mejor, pero deja la app más grande de lo necesario |
| `min_spiffs` | 2 × 1.920 KiB | sí | 0x20000 = 128 KiB | **No sirve**: la web no entra |
| **`firmware/partitions.csv` (E9)** | **1.728 KiB** | no | **0x230000 = 2.240 KiB** | **Elegida** |

## 3. Tabla E9 (`firmware/partitions.csv`)
```
nvs       data  nvs       0x009000  0x005000   (20 KiB)
app0      app   factory   0x010000  0x1B0000   (1.728 KiB)
spiffs    data  spiffs    0x1C0000  0x230000   (2.240 KiB = 2.293.760 B)
coredump  data  coredump  0x3F0000  0x010000   (64 KiB)
```
- Contigua, sin solapes, termina exactamente en 4 MB (0x400000). `node tools/check_partitions.js` la valida; `tests/t_e9_part.js` la verifica en cada corrida.
- Sistema de archivos: **SPIFFS** (no se cambió a LittleFS; requeriría autorización).
- El Arduino IDE usa `partitions.csv` si está en la carpeta del sketch (junto a `PLC_CORE_MDE.ino`); el esquema del menú *Herramientas → Partition Scheme* queda ignorado.

## 4. Consecuencias de quitar OTA (documentadas)
- **Se pierde** la actualización inalámbrica (OTA). E8 no la usaba: el equipo se programa por USB. No hay `otadata` ni `app1`.
- **Se pierde** el respaldo de firmware: si una grabación falla a medias, hay que volver a grabar por USB (no existe "volver a la versión anterior").
- **Se gana** espacio: la app puede crecer hasta 1.728 KiB (hoy no medido, ver §6) y SPIFFS pasa de 1.440 KiB a 2.240 KiB (+55 %).
- Volver a OTA más adelante implica rehacer la tabla (y volver a grabar todo).

## 5. Presupuesto de almacenamiento (estimación; ver `Informe_almacenamiento_E9.md`)
- Web embebida E9.1: 27 archivos, 746.242 B; huella SPIFFS estimada 777.728 B (**33,9 %** de la partición E9; 54 % de la *default*).
- Uso recomendado de SPIFFS ≤ 75 % (más lleno se vuelve lento por la recolección de basura). Reserva utilizable para proyectos `.plc`, TAGs y trends: ≈ 942.592 B (≈ 920 KiB), aún sin contar el crecimiento de la web en E9.2–E9.6.
- 300 KB de web es una **meta de diseño, no un límite**: hoy la web es mucho mayor porque incluye manual, editores y el editor de temas.

## 6. Lo que NO está verificado
- Tamaño real del firmware (no se compiló con Arduino-ESP32 en este entorno): hay 1.728 KiB disponibles; un sketch con WiFi + WebServer + SPIFFS + ArduinoJson suele ocupar bastante menos, pero **se debe anotar** "El Sketch usa X bytes" al compilar.
- Que el plugin *ESP32 Sketch Data Upload* (IDE 1.8.19) tome offset/tamaño desde el `partitions.csv` del sketch: **verificar** en la salida del plugin que use `0x1C0000` y `0x230000`. Si no, usar el método `mkspiffs + esptool` de `Guia_carga_SPIFFS.md`.
- Comportamiento de SPIFFS bajo desgaste/llenado real.

## 7. Compatibilidad
Arduino IDE 1.8.19 + Arduino-ESP32 2.0.17: formato CSV estándar (nvs/app/data), sin campos nuevos; alineación de la app a 64 KB (0x10000) y de datos a 4 KB cumplida.
