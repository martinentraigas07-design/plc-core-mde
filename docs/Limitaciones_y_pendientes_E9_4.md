# Limitaciones y pendientes — E9.4

## Estado
**Firmware: PENDIENTE DE COMPILACIÓN Y VALIDACIÓN EN ESP32 FÍSICO.** E9.4 solo cambia la cadena de versión del firmware (`6.7.0-e9.4`); todo lo nuevo es JavaScript del navegador. No se publicó en GitHub. SPIFFS se mantiene (sin LittleFS), particiones sin modificar.

## Limitaciones [verificado salvo indicación]
1. **Solo Chromium** probado (Playwright/Chromium headless). Firefox, Safari y móviles: [X].
2. **Adquisición solo en el navegador**: sin pestaña abierta no hay evaluación ni diagnóstico. Mismo modelo que E9.3.
3. **Rendimiento medido en host** (Node 22); en equipos lentos o móviles [X]. Medido: ≈ 0,2 ms medio / ≈ 5 ms máx por evaluación con 48 reglas × 200 TAGs.
4. **El programa cargado desde `.plc` no se persiste**: hay que recargarlo tras reabrir la página. Los hallazgos estáticos no se guardan.
5. **Análisis estático heurístico**: puede dar falsos positivos (p. ej. lazos intencionales) y no detecta errores de lógica de proceso. No es verificación formal.
6. **Archivos auxiliares `*.tags.json`** en los ejemplos: son una ayuda para crear los TAGs; el importador de reglas no los usa.
7. **Los diagnósticos activos no se restauran** tras recargar: se cierran con motivo y se reevalúan. Un diagnóstico que ya era verdadero al reabrir se marca «se desconoce desde cuándo».
8. **Sin simulación física del proceso**: las reglas razonan sobre datos observados; el modelo físico de tanque/motor/portón corresponde a E9.5.
9. **Pestañas lectoras**: no pueden editar reglas (por diseño); las reglas se evalúan igualmente en cada pestaña.
10. **Reloj civil del navegador**: las marcas de tiempo dependen del reloj del equipo; los retardos usan reloj monotónico y no se afectan por saltos [V].
11. **Base de conocimiento acotada** (23 entradas): cubre temas del proyecto; las referencias a `docs/*.md` son texto, no enlaces (esos archivos no están en SPIFFS).
12. **Fuentes externas**: las páginas históricas de la raíz del repositorio conservan un `@import` de Google Fonts; `firmware/data/` y las páginas SCADA no usan recursos externos [V `I2`]. 
13. **Presupuesto**: 63 744 B libres sin asignar en el esquema E9 (eran 102 400 B); espacio suficiente pero menor margen para E9.5.
14. **No es sistema de seguridad**; PIN 0000 no es seguridad; `SCADA_COMMANDS_ENABLED 0`.
15. **Sin sincronización entre equipos**: reglas e historial viven en el navegador local.

## Pendientes
- Compilar y validar en ESP32 físico (Arduino IDE 1.8.19).
- Probar Firefox/Safari y dispositivos móviles.
- E9.5 (tras su auditoría): simulación física de procesos.
- Persistir opcionalmente el IR cargado.
- Ampliar la base de conocimiento con casos reales de campo.
