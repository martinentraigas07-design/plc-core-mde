# Informe de memoria y concurrencia — E9.1-C

## 1. Memoria (host; no es el heap del ESP32)
`tests/hostino/t_oom.cpp` (ASan/UBSan, `ld --wrap` de malloc/calloc/realloc):
- Peor caso real: **232 TAGs** con nombre y comentario de longitud máxima y 100 % de caracteres escapados → JSON de **46 070 B** (tope de lectura 49 152 B) [V].
- Analizar ese JSON (`tagsFromJSONEx`) hace **una asignación de ≈92 248 B** (documento ArduinoJson) [V]. Con el búfer de lectura del archivo (≈46 KB, `readAll`) o el `String` del POST (≤ tope), el pico simultáneo es ≈138 KB. **[Actualización E9.1-D: H7 resuelto en lo esencial — el análisis ya no asigna (lectura progresiva); queda el búfer de lectura ≤ 48 KiB; ver `Revision_focalizada_E9_1D.md`.]** Descripción original, H7 (MEDIO): el heap contiguo real del ESP32 con WiFi AP activo no se midió [X]; si no alcanza, la operación falla de forma controlada.
- Barrido de fallos de asignación: cada punto de fallo en `tagsFromJSONEx` devuelve `TAGS_ERR_NOMEM` y **deja los TAGs sin cambios** (transaccional) [V]; OOM durante `tagsLoadEx` no deja TAG nulo ni cae [V].
- Búferes fijos: snapshot 2560 B estático; respuesta de `scadaPost` 160 B en pila; cuerpo ≤ 240 B; `StaticJsonDocument<256>` por petición.
- Peticiones consecutivas: 200 ciclos de 8 peticiones sin fugas (ASan/LSan sin hallazgos) [V].

## 2. Concurrencia
Modelo de tareas (código): `plcTask` (prio 2, **Core 1**, scan cada 10 ms bajo `plcMutex` con timeout 0), `ledTask` (prio 1, Core 0), `loopTask` (prio 1, `ARDUINO_RUNNING_CORE`, por defecto **Core 1**: el mismo núcleo que el PLC). Los handlers toman el mutex con 20/50 ms y responden 503 si no lo logran.

**Pruebas (host; no reproducen el planificador de FreeRTOS)**
| Prueba | Qué verifica | Resultado |
|---|---|---|
| `t_conc` (determinista, 180 200 puntos de planificación, 1001 preempciones con mutex tomado) | el scan nunca avanza dentro de una sección crítica de un handler; con el mutex ocupado `snapshot/nodes/cmd/set/arm` → 503 sin bloquear; mutex libre tras toda ruta (éxito, JSON roto, cuerpo grande) | 213/213 |
| `t_stop_race` | STOP durante un scan en curso deja **todas** las salidas apagadas (H3) | 5/5 (antes 3/5) |
| `t_threads A` (hilos reales + TSan) | handlers vs scan sin carreras | limpio |
| `t_threads B` (TSan) | `plcStop/plcRun` sin mutex desde el hilo de loop | E9.1-D: **0 carreras** (`plcMode` atómico, H9 cerrado); antes solo la de `plcMode`; la de SCADA y salidas desapareció tras la corrección |
| `t_threads C` (hilos reales) | STOP con scan activo: 600 ciclos, salida energizada tras STOP = 0 | OK |
- Orden de bloqueo: un solo mutex (`plcMutex`), sin anidamiento; `plcStop` lo toma y lo libera en todas las rutas; no hay esperas con `portMAX_DELAY` [V, revisión].
- Pendiente [X]: carga real en 2 núcleos, inversión de prioridades, watchdog, (H8 cerrado en E9.1-D: `apStart/apStop` solo en loopTask; escenario TSan D).
