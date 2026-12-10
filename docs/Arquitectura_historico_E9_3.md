# Arquitectura del historial local — E9.3

## Decisión: IndexedDB del navegador, no SPIFFS
| Opción | Veredicto | Motivo |
|---|---|---|
| **IndexedDB (navegador)** | **elegida** | Cuota de cientos de MB, transaccional, indexada por clave, sin desgaste de la flash del ESP32 |
| SPIFFS del ESP32 | descartada para escritura continua | Flash con vida limitada (~10⁵ ciclos/bloque), SPIFFS sin wear-leveling fuerte ni escritura atómica, GC lento con poco espacio libre, 2 MB compartidos con web/programas; escrituras continuas podrían bloquear el servidor |
| localStorage | solo respaldo mínimo de configuración | ~5 MB síncronos; no apto para series |
| Memoria | modo degradado | Se pierde al cerrar; se avisa en pantalla |

## Adquisición: del navegador, no del PLC
`ScadaSup.tick()` toma las muestras del registro de TAGs cada 500 ms **mientras la página está abierta**. No existe adquisición autónoma en el PLC. Al reabrir se inserta un marcador **GAP** (q = 5) que la tendencia sombrea y el CSV exporta con valor vacío. Una pestaña suspendida/ocultada con timers frenados genera el mismo hueco.

## Esquema (`plc-core-mde-hist`, versión 1)
- `samples`: keyPath `['tag','t']` → muestra `{tag,t,v,q}`; las podas son por rango de clave.
- `events`: autoIncrement → eventos del sistema/alarmas.
- `meta`: keyPath `k` → `cfg` (configuración) y `alarmState` (estado de alarmas para continuidad).
Registros con forma inválida se **omiten** al cargar (no rompen la carga).

## Compresión y escritura
Por serie: intervalo mínimo (≥ 500 ms), **banda muerta** y **latido** (guarda aunque no cambie). Cambios de calidad siempre se guardan. Escritura **agrupada** (cada `flushMs` o `flushN` muestras); búfer de escritura acotado (6000); al cerrar, `pagehide` fuerza el volcado.

## Límites y retención (valores por defecto → máximos)
Series 16 · intervalo 0,5 s–1 h · edad 24 h → 30 d · por serie 20 000 → 100 000 · total 150 000 → 400 000 · eventos 5 000 → 20 000. Estimación de uso ≈ 48 B/muestra (≈ 7 MB al total por defecto) [E]. La poda aplica los mismos límites a **IndexedDB y a la memoria**. Por **QuotaExceededError**: se reduce la retención por serie (×0,75), se poda y se muestra el aviso; el búfer se reintenta sin perder el orden.

## Recuperación
- Recarga: se relee configuración, estado de alarmas, series y eventos; una alarma activa al cerrar vuelve **ACTIVA sin reconocer** (no se duplica ni se pierde). Si volvió a normal mientras estaba cerrada: RETORNÓ sin reconocer con motivo explícito (instante desconocido).
- Corrupción: registros inválidos se omiten; «Borrar historial…» elimina la base.
- Bloqueada por otra pestaña: se informa y se usa memoria.

## Varias pestañas
Un **Web Lock** (`plc-core-mde-historian-writer`) elige una pestaña escritora (reintenta ~1,2 s tras recargar para tomar el relevo de la página anterior; nunca bloquea el arranque, tope 3 s). Las demás son **lectoras**: releen periódicamente y lo muestran. Sin Web Locks: la pestaña escribe (se documenta como degradación).

## Pruebas
`t_e9_3_hist` (44), `t_e9_3_stress` (retención/cuota/estrés), `browser/t_e9_3_sup` (IndexedDB real, recarga, huecos, poda, corrupción, 2 pestañas, sin IndexedDB). **No** se probó en un navegador de producción del usuario, en Safari/Firefox ni con cuota real agotada [X].
