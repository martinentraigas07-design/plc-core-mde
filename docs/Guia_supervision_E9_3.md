# Guía de supervisión SCADA — alarmas, eventos y tendencias (E9.3)

> **Alcance honesto.** Todo lo de esta guía corre **en el navegador**. El PLC (ESP32) **no evalúa alarmas ni guarda historiales**. Si cierra la página, **no hay adquisición**: la tendencia mostrará ese tramo sombreado como «sin adquisición». Los reconocimientos son **locales a este navegador**. No es un PLC de seguridad ni sustituye una alarma cableada. El firmware sigue **PENDIENTE DE COMPILACIÓN Y VALIDACIÓN EN ESP32 FÍSICO**.

## 1. Los tres indicadores del encabezado (no se mezclan)
| Indicador | Responde a | Valores |
|---|---|---|
| **ENLACE** | ¿Llega el navegador al PLC? | ENLACE OK · latencia / SIN ENLACE / reconectando |
| **PLC · SCAN** | ¿Qué hace el PLC? | RUN o STOP; SCAN ACTIVO / DETENIDO / CONGELADO |
| **DATOS** | ¿Son confiables los valores? | `DATOS GOOD n/N`, o «dudosos / malos / sin dato» |
Un enlace OK con scan congelado da datos *dudosos*: las alarmas **no se evalúan** (ver §3). El botón **ALARMAS** (global) muestra cuántas hay activas, cuántas sin reconocer y la prioridad máxima; abre la pestaña.

## 2. Alarmas
Tipos: **HH, H, L, LL** (límite con **histéresis/banda muerta**), **ON / OFF** (TAG digital), **BADQ** (calidad mala). Prioridades: CRÍTICA, ALTA, MEDIA, BAJA. **Retardos** de activación y de retorno (0–1 h). Máximo 64 alarmas.

Ciclo de vida (estilo ISA-18.2): `NORMAL → ACTIVA sin reconocer → ACTIVA reconocida → NORMAL`, o `ACTIVA sin reconocer → RETORNÓ sin reconocer → NORMAL`. Superposiciones: **SILENCIADA** (shelve: exige motivo, 1 s–8 h, al vencer se re-evalúa y re-anuncia sin reconocer) y **FUERA DE SERVICIO** (exige motivo). Toda acción queda en el registro de eventos con usuario («operador»), motivo y hora del navegador.

## 3. Calidad de datos
Solo un valor **GOOD** se evalúa. Con UNCERTAIN/STALE/BAD/UNAVAILABLE la alarma conserva su estado y se marca **«sin dato»** (evento `ALM_NODATA` una vez; `ALM_DATAOK` al volver). Un dato sin calidad jamás se interpreta como 0. En historial, un valor no GOOD se guarda como `v = null` con su código de calidad (0 GOOD, 1 UNCERTAIN, 2 STALE, 3 BAD, 4 UNAVAILABLE, 5 GAP).

## 4. Registro de eventos
Hasta 2000 eventos en memoria (5000 por defecto persistidos, máx. 20 000): activación, retorno, reconocimiento, silenciado, fuera de servicio, cambios de configuración, enlace, sin dato, **chattering** (≥ 5 activaciones en 60 s) y reinicio de la supervisión. **Exportar CSV** (RFC 4180, CRLF, UTF-8 con BOM opcional, hora ISO UTC con ms + `epoch_ms`).

## 5. Tendencias
Elija hasta 8 TAGs; ventana de 1 min a 24 h; escala **normalizada** (cada serie 0–100 %) o común. Color + trazo distintos por serie (paleta Okabe-Ito, legible por daltónicos). Líneas **cortadas** donde el dato no es GOOD; tramos **sombreados** = sin adquisición; marcas de alarma; cursor con valor por serie; pausa. **CSV largo** (una fila por muestra) o **ancho** (columnas por serie, mantener-último hasta 1 s). Los valores desconocidos son **celdas vacías**, nunca 0.

## 6. Historial local (IndexedDB)
Detalles en `docs/Arquitectura_historico_E9_3.md`. Resumen: se guarda en **IndexedDB de este navegador** (no en SPIFFS), con compresión por banda muerta + latido, retención por edad / por serie / total, poda automática, recuperación tras recarga y marcas de hueco. Si IndexedDB no está disponible, el sistema sigue **solo en memoria** y lo avisa en pantalla. Con varias pestañas, **una sola escribe**; las otras leen y lo indican.
Respaldo/traspaso: **Exportar / Importar configuración (JSON)** (alarmas + series); el historial se exporta por CSV.

## 7. Widgets del editor HMI
Paleta «Supervisión»: **Indicador de alarmas**, **Lista de alarmas** (con «Reconocer» / «Reconocer todas» solo en Vista previa/Operación) y **Tendencia** (TAGs separados por coma en el inspector). En **Diseño** muestran un *ejemplo de diseño* rotulado; en Vista previa muestran datos reales. Ejemplo listo: `examples/supervision/` (ver su README).

## 8. Lo que NO hace
Sin adquisición autónoma con el navegador cerrado · sin reconocimiento compartido entre equipos · sin hora del PLC (usa el reloj del navegador, origen «browser») · sin garantía de que IndexedDB conserve datos (el navegador puede borrarlos bajo presión de almacenamiento o por el usuario).
