# Limitaciones y pendientes — E9.6 (6.9.0-rc.1)

**El firmware continúa PENDIENTE DE COMPILACIÓN Y VALIDACIÓN EN ESP32 FÍSICO.** Todo lo verificado es de host (Node, Chromium real y hostino con las fuentes de Arduino-ESP32 2.0.17 y shims). Esta lista reemplaza a `Limitaciones_y_pendientes_E9_5.md` en lo que cambió; lo no mencionado aquí **sigue vigente**.

## Alcance y seguridad
1. **No es un PLC de seguridad** ni declara cumplimiento de IEC 61508/62061/ISO 13849 ni de ninguna norma. Los ejemplos son didácticos; su lógica de «paro» no protege personas.
2. Red de confianza, sin HTTPS. PIN (`0000`), contraseña WiFi de ejemplo y CRC-32 **no son autenticación**. Comandos remotos deshabilitados por defecto.
3. Endurecimiento E9.6 (PIN en tiempo constante, bloqueo 30–240 s, revocación tras 10 tokens inválidos seguidos, sesión de 120 s): **probado solo en host** (`t_proj_sec`, 39 pruebas); sin validar en ESP32, sin pruebas de intrusión.

## Hardware y compilación
4. **No se compiló con Arduino IDE 1.8.19 ni con Arduino CLI** (la descarga de herramientas no estaba permitida en el entorno). Solo hay compilación de host y la comprobación estática `tools/check_arduino_package.js`.
5. La carpeta `firmware/` debe **renombrarse a `PLC_CORE_MDE/`** antes de abrirla en el IDE 1.8.19 (ver la guía de instalación).
6. Sin medir en ESP32: tamaño del binario, RAM libre, tiempos y desgaste de SPIFFS, comportamiento con varios clientes, reconexión WiFi.

## Almacenamiento
7. Libre sin asignar en SPIFFS: **23 808 B** (era 40 192 B en E9.5). Positivo, pero **cualquier etapa que agregue web al firmware lo agotaría**. Particiones y reservas **sin modificar** (decisión de no tocarlas sin autorización).

## Simulador
8. Rendimiento medido **solo en una computadora de desarrollo** (2 núcleos); no es predicción del ESP32. Con CPU limitada artificialmente la velocidad efectiva baja y el simulador la informa (ver `Informe_rendimiento_E9_6.md`).
9. El motor corre en la pestaña propietaria del PLC simulado; en segundo plano el navegador puede ralentizarla.
10. Probado solo en Chromium (Linux). **No** en Safari, Firefox, tabletas ni pantallas táctiles reales.
11. Modelos físicos de orden bajo; un modelo por simulador; sensores solo a X1, X2 y AI0. El editor visual y los modelos **no entran al firmware**.
12. Un proyecto cargado en el simulador parte con entradas/salidas manuales en reposo (corrección E9.6: antes heredaba forzados del proyecto anterior).
13. Los ejemplos validan la **mecánica** de falla → detección → recuperación; sus reglas y umbrales son ilustrativos. La alarma «Térmico disparado» de la cinta oscila porque el térmico dispara y rearma; es el comportamiento del modelo.

## Menores / cosméticos conocidos
14. En la página Procesos puede quedar el mensaje «Modelo INVÁLIDO: no se cargó nada.» al pie después de corregir un modelo (no afecta a la carga).
15. La memoria JS del navegador crece durante sesiones largas (de ≈ 9 a ≈ 19 MB tras 60 min virtuales a 100×); no se demostró fuga, pero no se hizo una corrida de horas.

## Pendientes (NO iniciados; requieren auditoría y autorización)
* Compilar y validar en ESP32 físico; medir lo anterior; decidir límites de proyecto con datos.
* Publicación en GitHub (preparada, **no publicada**: `docs/Preparacion_GitHub_E9_6.md`).
* **E10 no se inició.**
