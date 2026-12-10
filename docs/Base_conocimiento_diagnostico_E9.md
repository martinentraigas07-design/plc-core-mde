# Base de conocimiento del diagnóstico — E9.4

`js/scada/scada_diag_kb.js` · **versión 1** · 23 entradas (límite 40) · texto ≤ 320 caracteres por entrada.

## Qué contiene y qué no
Cada entrada resume en pocas líneas, con redacción propia, un tema de diagnóstico y **apunta a secciones reales** del manual (`manual.html#ancla`) o de los documentos del proyecto (`docs/….md › encabezado`). **No duplica el manual** y no contiene contenido inventado: `tests/t_e9_4_kb.js` verifica que cada ancla exista en `manual.html`, que cada encabezado exista y que ningún texto copie 12 palabras seguidas del manual [V, 9/9].

## Entradas
| Clave | Tema | Referencias |
|---|---|---|
| `comms.link_lost` | Pérdida o retraso del enlace | manual #troubleshooting «El programa se guarda pero el PLC no responde»; Guía supervisión «3. Calidad de datos» |
| `sys.scan_frozen` | Scan sin avanzar | manual #scan «Ciclo de scan del PLC»; #troubleshooting |
| `sys.plc_stop` | PLC en STOP | #troubleshooting; Seguridad_comandos «2.2 STOP, reload, reinicio y pérdida de comunicación» |
| `sys.clock` | Reloj del equipo y marcas de tiempo | Arquitectura_historico «Adquisición: del navegador, no del PLC» |
| `data.tag_invalid` | TAG sin dato con enlace sano | Guía supervisión «3. Calidad de datos» |
| `data.cfg_orphans` | Alarmas/series con TAGs borrados | Guía supervisión «2. Alarmas» |
| `data.hist_error` | Errores del historial | Arquitectura_historico «Recuperación», «Varias pestañas» |
| `logic.multi_writer` | Varios bloques escriben una salida | #troubleshooting «La salida OUT no responde»; #scan |
| `logic.bad_ref` | Referencia a bloque inexistente | Formato_proyecto_PLC «Estructura» |
| `logic.unconnected` | Bloques sin conectar | #troubleshooting «La salida OUT no responde» |
| `logic.contradiction` | Condiciones contradictorias | manual #ejemplos «Tags a configurar» |
| `logic.feedback` | Realimentación | #scan |
| `logic.timer_pt` | Temporizadores | #troubleshooting «Un temporizador se activa instantáneamente» |
| `logic.counter` | Contadores | #troubleshooting «El contador no cuenta o cuenta de más» |
| `process.no_response` | Orden sin confirmación | #troubleshooting «La salida OUT no responde»; Especificacion_VCMD_VSET «6. Semántica ante eventos» |
| `process.limit_switch` | No llega al final de carrera | Guía supervisión «5. Tendencias» |
| `process.sensor_conflict` | Sensores contradictorios | Guía supervisión «3. Calidad de datos» |
| `process.out_of_limits` | Valor fuera de límites | Guía supervisión «2. Alarmas» |
| `process.level_stuck` | Magnitud que no evoluciona | Guía supervisión «5. Tendencias» |
| `process.recurring` | Condición recurrente | Guía supervisión «2. Alarmas» |
| `process.sequence` | Secuencia incompleta | manual #ejemplos |
| `process.runtime` | Tiempo de operación excesivo | Guía supervisión «5. Tendencias» |

## Mantenimiento
1. Agregue la entrada en `ENTRIES` con `key` (`dominio.tema`), `title`, `text` (≤ 320) y al menos una referencia `M(ancla, encabezado)` o `D(archivo, encabezado)`.
2. Use la clave en una regla (`"kb": ["…"]`).
3. Ejecute `node tests/t_e9_4_kb.js`: falla si una referencia no existe, si la entrada queda sin usar o si el texto copia el manual.
4. Si cambia el manual o un documento y desaparece un encabezado, la prueba lo detecta (la base está atada al contenido real).
5. Incremente `VERSION` si cambia el formato de entrada.

## Limitaciones
Las referencias a documentos del proyecto (`docs/*.md`) no son enlaces navegables desde el PLC (esos archivos no se graban en SPIFFS); se muestran como texto. Solo las del manual son enlaces. La base cubre los temas de diagnóstico de este proyecto, no electrónica ni procesos en general [P].
