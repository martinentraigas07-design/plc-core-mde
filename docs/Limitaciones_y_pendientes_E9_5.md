# Limitaciones y pendientes — E9.5

**El firmware continúa PENDIENTE DE COMPILACIÓN Y VALIDACIÓN EN ESP32 FÍSICO.** Todo lo verificado es de host (Node, Chromium real, hostino con las fuentes reales de Arduino-ESP32 2.0.17 y shims). Un resultado de host no equivale a una compilación del Arduino IDE 1.8.19 ni a una prueba en el chip.

## Seguridad (no es un sistema de seguridad)
1. **No es un PLC de seguridad** ni cumple IEC 61508/62061. Los ejemplos son didácticos; ninguna lógica de «paro» de los ejemplos debe usarse para proteger personas.
2. `X-PLC-Action` y el PIN `0000` son **frenos contra errores, no autenticación**. Cualquier dispositivo de la red del PLC puede hacer una petición bien formada. Tratar la red como de confianza o aislarla.
3. El CRC-32 del proyecto y del archivo integral detecta daño **accidental**; no es firma ni evita edición maliciosa.
4. Los comandos remotos siguen deshabilitados por defecto (`SCADA_COMMANDS_ENABLED 0`); guardar/importar un proyecto nunca los habilita.

## Persistencia en el ESP32 (A)
5. Límites provisionales (`PROJ_MAX_BYTES` 192 KiB, fragmento 4 KiB, reserva 32 KiB, sesión 30 s, edición 120 s): **a medir** en hardware.
6. No se midió el desgaste de flash ni los tiempos de escritura de SPIFFS con proyectos grandes; tampoco la RAM libre mínima durante un guardado con varios clientes.
7. Solo una versión anterior. Sin historial largo, sin fusión de cambios (si dos personas editan, gana la última con confirmación).
8. Recuperación: si ambas versiones están dañadas el firmware informa «sin proyecto válido» (no inventa uno).
9. Las operaciones de control van **en la ruta** (sin cuerpo) y los fragmentos se rellenan a múltiplos de 1436 B por una particularidad del `WebServer` 2.0.17; si se actualiza el core hay que revalidar.

## Proyecto integral (B)
10. Desde la página SCADA **no se aplica** la sección `plc` (el programa se guarda solo con «Guardar en PLC» del editor) y el export de `scada.html` no incluye `plc`. Se puede transportar en el archivo (los ejemplos lo traen) y abrir su `.plc` en el editor.
11. La sección `sim` solo se aplica dentro del simulador web; en el firmware se ignora con aviso.
12. Alarmas y tendencias se refieren al **id del TAG por orden de lista**: reordenar `hmi.tags` a mano rompe esas referencias (el importador avisa).
13. Máximo 1 MiB por archivo; no hay compresión del archivo integral ni cifrado.
14. Solo existe la versión 1 del formato: las migraciones están previstas pero no ejercitadas con una v2 real.

## Motor de simulación de procesos (C)
15. Modelos de **orden bajo** (integradores, primer orden, rampas, retardos, histéresis): no simula dinámica de fluidos, electrónica ni mecánica compleja. Paso fijo 10 ms (no hay pasos adaptativos).
16. Un modelo por simulador; los sensores solo escriben X1, X2 y AI0 (el PLC simulado tiene 2 entradas digitales y 1 analógica).
17. El motor corre en la pestaña propietaria del PLC simulado; si esa pestaña se suspende (segundo plano), el scan —y el modelo— se detienen o se ralentizan según el navegador.
18. La «verdad del modelo» es solo informativa y **no es un TAG**: por diseño el diagnóstico no la ve. Un docente que quiera graficarla debe agregar un sensor a una entrada.
19. Probado en Chromium (Linux, headless). **No** probado en Safari/Firefox ni en tabletas.
20. Hallazgo corregido: el snapshot SCADA del simulador reportaba Y2–Y4 como Y1. Otros usos del simulador anteriores a esta versión pudieron verse afectados en TAGs/HMI de salidas distintas de Y1.

## Diagnóstico
21. Los tiempos de las reglas (p. ej. 15 s del portón) usan reloj de simulación a 1×; a velocidades altas la hora del navegador no coincide con la del modelo (las pruebas usan reloj virtual).
22. Las reglas de los ejemplos son ilustrativas; en una planta real hay que ajustar tiempos y umbrales.

## Pendientes (para la auditoría y las próximas etapas; **no iniciadas**)
* Compilar con Arduino IDE 1.8.19 y medir en ESP32 físico: tamaño del binario, RAM libre, tiempos de guardado/lectura, comportamiento de SPIFFS cerca de lleno, reconexión Wi-Fi durante una transferencia.
* Decidir si el límite de proyecto debe bajar/subir según esas mediciones.
* Auditoría de E9.5 por el usuario **antes de iniciar E9.6**.
