# Arquitectura del motor de diagnóstico experto — E9.4

Clases de evidencia: [V] verificado en host · [P] por inspección · [E] estimado · [X] no verificado.

## Qué es (y qué no)
Un **sistema experto determinista, explicable y offline** que corre en el navegador, junto al supervisor SCADA (E9.3). No es un modelo generativo: no usa Ollama, modelos externos, APIs de IA, nube ni Internet [V: `t_e9_4_diag` W1–W17 inspeccionan el código y comprueban que la única dependencia es `hmi_expr.js`]. **Solo supervisa y recomienda**: no escribe salidas, no modifica el programa ni consignas, no reconoce alarmas, no ejecuta comandos, no pasa el PLC a RUN/STOP ni lo reinicia [V: `t_e9_4_diag` W18–W19 y `t_e9_4_visual` I1: cero escrituras en toda la sesión]. No es un sistema de seguridad.

## Componentes
| Archivo | Función | Tamaño (gzip) |
|---|---|---|
| `js/scada/scada_diag.js` | Motor: validación de reglas, evaluación de 3 valores, retardos, ciclo de vida de diagnósticos, historial, importación/exportación, análisis estático del IR | 48 962 B (14 959 B) |
| `js/scada/scada_diag_kb.js` | Base de conocimiento versionada con referencias verificables | 8 559 B (3 383 B) |
| `js/scada/scada_diag_ui.js` | Interfaz (pestaña «Diagnóstico y TAGs»), editor visual de reglas | 30 372 B (9 917 B) |
| `js/scada/scada_sup.js` | Integración: `sup.diag` (guardado en modo lectora), persistencia, `tick()` | +~3 kB |
| `js/hmi/hmi_sup.js` (+model/ui/editor/insp) | Widget HMI «Diagnósticos» (`diaglist`) | +~2 kB |

No se duplican el runtime del PLC ni el historiador: el motor consume la **misma evaluación de TAGs** (`registry.evaluate`) que alarmas e historial, y las estadísticas del historiador (errores, saltos de reloj).

## Flujo por ciclo
`sup.tick()` → (reloj: `t` civil, `m` monotónico) → `registry.evaluate(snap, link)` → `alarms.step` · `hist.sample` · **`diag.step(ev, t, m, info)`**, con `info = {link, snap, hist, cfg}`. El motor limita su frecuencia a una evaluación cada **500 ms** (mínimo; si se pasa un valor menor se ignora) [V `D6`].

Cada regla se evalúa así:
1. **Variables derivadas** (hasta 6, encadenadas) con `HmiExpr`.
2. **Habilitación** (`enable`): falsa → la regla «no aplica» (se cierra su diagnóstico con motivo); desconocida → información insuficiente.
3. **Condición según el tipo** (`cond`, `noResponse`, `noChange`, `recurrence`, `sequence`) → verdadero / falso / **desconocido**.
4. **Retardos** (`forMs` para activar, `clearForMs` para resolver) sobre tiempo monotónico.
5. Ciclo de vida: ACTIVE → CLEARED (o CLOSED con motivo). Un diagnóstico por regla activo a la vez; cada reaparición es una nueva ocurrencia (`D0001#2`).

### Lógica de tres valores y calidad de datos
Todo dato con calidad ≠ GOOD entrega `null` como valor (la calidad sigue accesible con `.q`, `.ok`, `.stale`). `HmiExpr` propaga `null`: *falso Y desconocido = falso*, *verdadero Y desconocido = desconocido*. Una regla cuya condición resulta desconocida queda en **INFORMACIÓN INSUFICIENTE**: no dispara, **no limpia** un diagnóstico activo (se marca «sin dato actual»), y **el tiempo sin dato no cuenta** para los retardos (los temporizadores se desplazan) [V `Q1`–`Q12`]. Un TAG inexistente se informa como «no existe» [V `Q5`].

### Tiempo
Retardos y ventanas usan el reloj **monotónico** (`m`). Las marcas visibles son civiles (`t`, reloj del navegador). Sin `m`, el motor lo deriva de incrementos civiles positivos: un retroceso no inventa ni borra tiempo [V `K1`–`K5`]. Además `m` nunca retrocede (mutante M4 lo detecta) [V].

### Inicio observado vs. desconocido
Un diagnóstico cuya condición **ya era verdadera** al iniciar la observación, o tras una pérdida de datos, se marca `sinceObserved:false` con la nota «se desconoce desde cuándo»; una transición vista de normal a anormal es `sinceObserved:true` [V `Q12`–`Q14`, browser `D9`]. Es la misma política que adoptó el motor de alarmas en E9.4 (§2).

### Persistencia
- **Reglas de usuario** y reglas incorporadas deshabilitadas: en `cfg.diag` junto con alarmas e historial (IndexedDB; `localStorage` como respaldo), solo las guarda la pestaña escritora.
- **Historial de diagnósticos** (≤ 200 entradas): meta `diagState`. Los diagnósticos que estaban **activos al cerrar** se guardan como `CLOSED` con el motivo «la observación terminó con el diagnóstico activo (instante de normalización desconocido)»; **no** se restauran como activos: al reabrir se reevalúan en vivo [V `P1`–`P4`].
- Las pestañas lectoras adoptan lo persistido y **no pueden modificar** reglas (error explícito) [V browser `J1`–`J2`].

## Reglas incorporadas (sistema)
`S0001` enlace perdido (crítico) · `S0002` datos desactualizados · `S0003` scan congelado con RUN (crítico) · `S0004` PLC en STOP (informativo) · `S0005` TAGs sin dato con enlace sano · `S0006` alarmas/series con TAGs inexistentes · `S0007` error del historial · `S0008` saltos repetidos del reloj. Se pueden deshabilitar, no borrar. Usan las variables virtuales `SYS_*` (ver `Formato_reglas_diagnostico_E9.md`).

## Análisis estático del programa (opcional)
`analyzeProgram(ir)` lee el IR (`ir.program.nodes`) de un archivo `.plc` que el usuario carga; no se consulta ni modifica el PLC. Hallazgos: `L0001` salida escrita por varios bloques · `L0002` referencia inválida · `L0003` bloques sin conectar / sin consumidores · `L0004` condiciones contradictorias evidentes (x∧¬x, x∨¬x, x⊕x) · `L0005` lazos (Tarjan iterativo; con memoria = informativo, sin memoria = aviso) · `L0006` temporizadores/contadores sospechosos (preset 0, > 1 h, contador sin reset). Se ordenan por gravedad y se acotan a 40; programas > 2000 bloques se omiten con aviso. Los programas de ejemplo FBD y Ladder no producen avisos [V `G1`–`G13`].

## Límites (todos verificados con pruebas)
| Parámetro | Límite |
|---|---|
| Reglas de usuario | 48 |
| Variables derivadas por regla | 6 |
| Evidencias por regla | 8 |
| Causas / verificaciones por regla | 6 / 6 |
| Pasos de una secuencia | 2 a 6 |
| Expresión | 240 caracteres, 120 nodos, profundidad 24, 600 pasos (de `HmiExpr`) |
| Complejidad por regla / por conjunto | 600 / 9 000 nodos |
| Retardo / ventana | 1 h / 6 h |
| Importación | 65 536 caracteres |
| Historial de diagnósticos | 200 |
| Diagnósticos activos | 96 (+40 hallazgos del programa) |
| Frecuencia de evaluación | ≥ 500 ms |
| Memoria por regla (recurrence) | 32 marcas |

## Mediciones (Node 22, host) [V]
48 reglas de complejidad alta × 200 TAGs, 1 200 evaluaciones: costo medio ≈ 0,2 ms, máximo ≈ 5 ms por evaluación (`t_e9_4_diag` E2–E3). Estado persistido con 200 entradas ≈ 21 kB; las 48 reglas ocupan ≈ 26 kB serializadas. 20 000 activaciones/cierres: historial acotado a 200 y crecimiento de heap < 80 MB (E5). En un teléfono o en el navegador de un equipo lento no se midió [X].

## Qué no hace
No diagnostica el hardware (no afirma que un componente esté fallado: separa *observado*, *inferencia* e *hipótesis*); no reemplaza las alarmas; no corre cuando la página está cerrada; no ve variables que no sean TAGs; no simula físicamente el proceso (eso es E9.5).
