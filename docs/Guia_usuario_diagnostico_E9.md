# Guía de usuario — Diagnóstico experto (E9.4)

El motor **observa y recomienda**. No escribe salidas, no cambia el programa ni las consignas, no reconoce alarmas y no pasa el PLC a RUN/STOP. No es un sistema de seguridad. Funciona sin Internet.

## 1. Dónde está
Pestaña **«Diagnóstico y TAGs»** de `scada.html`, en la parte superior. Muestra: resumen (activos / críticos / avisos / información insuficiente), filtros por categoría y severidad, lista de diagnósticos, panel de detalle, tabla de reglas, editor, importar/exportar y cargador de programa `.plc`.

## 2. Leer un diagnóstico
Cada diagnóstico muestra: id (`D0001#2` = regla D0001, ocurrencia 2), título, categoría, severidad, estado (ACTIVO / RESUELTO / CERRADO), regla, TAGs, evidencia congelada (valor y calidad), instantes, **esperado vs. detectado**, causas posibles y verificaciones recomendadas, y referencias al manual.

El texto distingue siempre:
- **Observado**: lo que midió el sistema (valores, calidad, tiempos).
- **Inferencia**: lo que se deduce de lo observado según la regla.
- **Hipótesis**: causas posibles a verificar. **Nunca** es una afirmación de que un componente esté fallado.
- **Información insuficiente**: faltan datos (TAG inexistente o con mala calidad, enlace caído). No se dispara ni se resuelve nada con datos faltantes, y ese tiempo no cuenta para los retardos.

Si dice «se desconoce desde cuándo», la condición ya se cumplía al abrir la página o tras una pérdida de datos. No se muestran porcentajes de «confianza».

## 3. Crear una regla (editor visual)
1. **Nueva regla** → elija nombre, categoría, severidad y tipo.
2. Escriba la condición eligiendo TAGs y operadores de las listas (también puede teclear la expresión). La validación es en vivo: los errores aparecen junto al campo.
3. Complete retardos, ventana y, si corresponde, evidencias, causas y verificaciones.
4. **Probar con valores actuales** evalúa la regla con los datos en vivo (verdadero / falso / insuficiente) sin guardarla.
5. **Guardar**. Las reglas pueden habilitarse/deshabilitarse sin borrarlas.

Tipos: `cond` (condición sostenida), `noResponse` (orden sin respuesta), `noChange` (no evoluciona), `recurrence` (repeticiones en una ventana), `sequence` (pasos en orden). Detalle en `Formato_reglas_diagnostico_E9.md`. No se ejecuta JavaScript: solo expresiones validadas.

## 4. Importar y exportar
**Exportar** descarga un JSON. **Importar** acepta hasta 64 KiB, en modo *reemplazar* o *agregar*; si algo es inválido no entra **nada** y se explica el motivo. Los ejemplos están en `examples/diagnostico/` (tanque y bomba, portón, cinta, semáforo, comunicaciones); cree antes los TAGs que indica cada `*.tags.json`.

## 5. Análisis del programa (opcional)
**Cargar programa .plc** lee el archivo del proyecto (≤ 1 MB) y busca problemas estáticos: salida escrita por varios bloques, referencias inválidas, bloques sin conectar, contradicciones evidentes, lazos, temporizadores/contadores sospechosos. Es heurístico: un hallazgo es un **aviso para revisar**, no un error probado. El programa cargado **no se guarda**; al recargar la página hay que volver a cargarlo.

## 6. Widget HMI «Diagnósticos»
En el editor HMI, paleta → «Diagnósticos». Lista los diagnósticos activos (solo lectura; en modo diseño muestra un ejemplo rotulado). Configure cantidad de filas y severidad mínima.

## 7. Varias pestañas
Solo la pestaña escritora modifica y guarda reglas. Las pestañas lectoras ven los diagnósticos y reciben un aviso: sus intentos de editar se rechazan.

## 8. Qué hacer ante un diagnóstico
1. Lea la evidencia y compruebe que los datos sean buenos (calidad GOOD).
2. Siga las verificaciones recomendadas, empezando por las del manual (sección de solución de problemas).
3. Un diagnóstico es una pista, no un veredicto. Ante riesgo para personas o equipos, actúe con los medios de seguridad propios de la instalación, no con esta pantalla.

## 9. Límites en uso
Máximo 48 reglas propias; evaluación cada ≥ 500 ms; historial de 200 diagnósticos; los diagnósticos activos al cerrar la página quedan como CERRADOS en el historial y se reevalúan al volver a abrirla. Consulte `Limitaciones_y_pendientes_E9_4.md`.
