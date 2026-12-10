# Informe técnico E9.3 — Supervisión SCADA (versión 6.6.0-e9.3)

**Estado:** desarrollado y probado en host (Node, Chromium real con simulador, WebServer real de Arduino-ESP32 2.0.17 en host). **El firmware sigue PENDIENTE DE COMPILACIÓN Y VALIDACIÓN EN ESP32 FÍSICO.** No se publicó en GitHub. Clases de evidencia: [V] verificado en host · [P] por inspección · [E] estimado · [X] no verificado.

## 1. Correcciones de la auditoría E9.2-B
| # | Hallazgo | Corrección | Prueba |
|---|---|---|---|
| a | `build_web.js --check` fallaba al cambiar `zlib` en `build_info.json` | `infoEnvDiff()`: si solo difieren campos dependientes del entorno (`zlib`, `bytes`/`storedSha256` de los `.gz`, totales derivados) imprime AVISO y pasa; cualquier otra diferencia **falla**. El contenido de los `.gz` se sigue verificando estricto y `build_info` debe describir los `.gz` reales en disco | `t_e9_3_build` 11/11 [V] |
| b | `Accept-Encoding` por coincidencia de texto | Analizador RFC 9110 (`qParse`/`codingAllowed`): token exacto, alias `x-gzip`, comodín `*`, un coding explícito prevalece sobre `*`, `q=0` rechaza, `q` mal formado ignora el elemento, sin coincidencias parciales (`gzip2`, `xgzip`, `notgzip`) | `hostino/t_gzip` 75 ×2 con el `WebServer` real [V] |
| c | Conectividad, scan y calidad mezclados | Tres indicadores separados: **ENLACE** · **PLC/SCAN** · **DATOS** (+ botón global de alarmas) | `t_e9_3_sup` A1–A2 [V] |

## 2. Entregables E9.3
1. **Motor de alarmas** `js/scada/scada_alarm.js` (HH/H/L/LL/ON/OFF/BADQ, histéresis, retardos, prioridades, 64 alarmas).
2. **Ciclo de vida ISA-18.2** con reconocimiento, silenciado (motivo, 1 s–8 h, vencimiento), fuera de servicio, chattering.
3. **Registro de eventos** acotado, con descartes contados; CSV.
4. **Historiador** `scada_hist.js` (banda muerta + latido, calidad, GAP, retención por edad/serie/total, cuota, búfer acotado) sobre **IndexedDB**, con respaldo en memoria.
5. **Supervisor** `scada_sup.js` (estado de enlace/scan/datos, persistencia de configuración y estado, Web Locks, reintento de relevo tras recarga, relectura en pestañas lectoras).
6. **Tendencias** `scada_trend.js` (multivariable, Okabe-Ito + trazos, cortes por calidad, huecos, marcas de alarma, cursor) y **CSV** largo/ancho (RFC 4180, neutralización de fórmulas).
7. **Interfaz** `scada_sup_ui.js` (pestaña «Alarmas y tendencias») y **widgets HMI** `hmi_sup.js` (indicador, lista, tendencia).
8. Ejemplo `examples/supervision/`, capturas `docs/capturas_E9_3/` (claro/oscuro).

## 3. Defectos hallados por las propias pruebas y corregidos
- El límite **total** del historial no recortaba la memoria del navegador (solo el almacenamiento) → detectado por `t_e9_3_stress` S4.
- Tras recargar con un Web Lock aún retenido el arranque podía quedar esperando → reintento acotado + tope de 3 s.
- `toFixed` sobre valores booleanos/no numéricos en formateadores de UI/widgets → formateo robusto.
- Lista de alarmas: columnas «Valor/Desde» y «Reconocer todas» se pisaban → zona de acciones fija.
- Pestañas lectoras no releían el historial → relectura cada 5 s (`I3`).

## 4. Pruebas (todas de host; no son pruebas del ESP32)
`t_e9_3_build` 11 · `t_e9_3_alarm` 78 · `t_e9_3_hist` 44 · `t_e9_3_stress` 6 · `t_e9_3_model` 9 · `browser/t_e9_3_sup` 63 (Chromium + IndexedDB real) · `browser/t_e9_3_visual` 11 · `hostino/t_gzip` 75×2. Más la regresión completa (`tests/run_all.sh`); el resultado final figura en `resultados_E9_3.log` [V].

## 5. Distribución web y presupuesto
43 archivos, 401 983 B distribuidos (−67 % sobre fuentes), ≈19,8 % de la partición E9 [E]; ver `docs/Presupuesto_almacenamiento_E9.md`. GZIP, ETag, 406 y `Vary` sin cambios. `firmware/data` generado solo por `node tools/build_web.js`.

## 6. Cambios de firmware
Solo la cadena `fw` = `6.6.0-e9.3` en `scada_api.cpp` y el analizador `Accept-Encoding`/`collectHeaders` ya descrito (E9.3-b). El runtime PLC y la API no cambian. **PENDIENTE DE COMPILACIÓN Y VALIDACIÓN EN ESP32 FÍSICO.**

## 7. Limitaciones y riesgos honestos (ver también `Limitaciones_y_pendientes_E9_3.md`)
- La adquisición es **solo del navegador y con la página abierta**; no existe adquisición autónoma del PLC [diseño].
- Reconocimientos, silenciados y registro de eventos son **locales a cada navegador**; dos operadores en equipos distintos tendrán estados independientes.
- Marcas de tiempo del reloj del navegador (puede estar mal ajustado); el PLC no aporta hora [diseño].
- IndexedDB puede ser purgada por el navegador/usuario; no es registro regulatorio ni a prueba de manipulación.
- Probado con un solo motor (Chromium) y con el simulador; no en Safari/Firefox, no en un ESP32, no con cuota real agotada ni con sesiones de días [X].
- Rendimiento de la interfaz con 64 alarmas y 8 series verificado en host; en un teléfono real no medido [X].
- No es un sistema de alarmas de seguridad ni cumple IEC 62682 en sentido de certificación; sigue conceptos de ISA-18.2.
