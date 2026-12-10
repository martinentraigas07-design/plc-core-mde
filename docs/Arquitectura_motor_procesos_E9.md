# Arquitectura del motor de simulación de procesos — E9.5-C

**Estado:** implementado y verificado **en host** (Node + Chromium real). **Solo existe en el simulador web.** No hay una línea de este motor en el firmware ni en `firmware/data/`. El firmware sigue **PENDIENTE DE COMPILACIÓN Y VALIDACIÓN EN ESP32 FÍSICO**.

Este documento reemplaza el borrador de diseño de E9.1-B (que fijaba el contrato «SCADA solo lee/ordena/consigna»). Ese contrato **sigue vigente**: el motor de procesos no lo cambia, lo usa.

## 1. Qué es y qué no es

Un modelo físico **declarativo** (JSON, sin código) que, en cada ciclo de scan del PLC simulado, **lee las salidas del PLC** (Y1…Y4, PWM1…PWM4), avanza el estado de una «planta» matemática y **escribe sensores en las entradas físicas del simulador** (X1, X2, AI0). Con eso el programa FBD/Ladder real puede probarse contra un proceso que responde, sin hardware.

No es: hardware, ni una planta real, ni un lenguaje de programación, ni un segundo runtime, ni un camino para ordenar salidas.

## 2. Un solo runtime, un solo lazo

```
scan N:   leer entradas (las que dejó el modelo) → ejecutar el programa (runtime ÚNICO) → SALIDAS del PLC
          → motor: leer Y/PWM → paso(s) del modelo → SENSORES → X1/X2/AI0 (para el scan N+1)
luego:    TAGs → HMI / alarmas / tendencias / diagnóstico leen las señales OBSERVABLES (entradas, salidas, analógica), como siempre.
```

* El scan es `setInterval(10 ms)` de `plc_sim_scan.js`; tras cada `plcScan()` llama a `window.__simProcessEngine.afterScan()` (con `try/catch`: un fallo del motor nunca detiene el PLC).
* **No se tocó el runtime del PLC** (`plc_sim_runtime.js`). Único cambio en el simulador relacionado: el gancho de una línea en el scan y la propiedad de entradas (`SimState.inputOwner`).
* **Hallazgo corregido durante E9.5-D:** `plc_sim_scada.js::snapshot()` calculaba el índice de salida con `outIdx` (que vale 0 en los nodos `output1..4`), por lo que Y2…Y4 aparecían como Y1 en TAGs/HMI/diagnóstico del simulador. Ahora usa el número del nombre del nodo. Hay prueba de regresión (`t_e9_5_examples.js`, E8) y los ejemplos con varias salidas dependen de ello. El firmware no tenía ese defecto (no usa ese código).

## 3. Determinismo

* **Paso fijo de 10 ms** (`DT = 0.01 s`), reloj **virtual** (`tiempo simulado = pasos × DT`). El resultado **no depende** de la frecuencia de repintado de la pantalla ni de la hora real.
* Velocidad N× = N pasos por scan; velocidad < 1 = un paso cada 1/N scans (acumulador). Velocidades: 0,1× … 100× (máx. 200 subpasos por scan).
* Ruido: PRNG `mulberry32` con **semilla** declarada en el modelo → misma secuencia en cada ejecución.
* Pruebas: dos ejecuciones idénticas dan la misma «verdad» y las mismas salidas (`t_e9_5_process.js`, `t_e9_5_examples.js` E7); la velocidad 10× recorre exactamente lo mismo que 1× (P11 en navegador).

## 4. Orden de evaluación dentro de un paso

1. **Fase A — algebraicos, en orden de declaración:** `calc`, `hysteresis`, `noise`. Ven el estado previo de los dinámicos y lo ya calculado antes.
2. **Fase B — dinámicos, simultáneos:** `integrator`, `lag`, `ramp`, `delay`. Todos leen el mismo instante y el resultado **no depende del orden** de declaración.
3. **Sensores:** se evalúan con el estado nuevo y se escriben **solo** en X1, X2 y AI0 (AI0 se redondea y acota a 0…4095; las entradas digitales valen 1 si la expresión ≥ 0,5).

Cada estado lo calcula **un solo** elemento (validado). Los estados se acotan a `[min, max]`.

## 5. Primitivas

| Elemento | Campos | Ecuación por paso (dt = 0,01 s) |
|---|---|---|
| `integrator` | `rate` | `x ← x + rate·dt` |
| `lag` | `target`, `tau` | `x ← x + (target − x)·min(1, dt/tau)` (primer orden; `tau > 0`) |
| `ramp` | `target`, `rate` | avanza hacia `target` a lo sumo `rate·dt` (`rate ≥ 0`) |
| `delay` | `source`, `time` | `x ← source` de hace `time` s (hasta 6000 pasos = 60 s) |
| `calc` | `expr` | `x ← expr` (algebraico) |
| `hysteresis` | `source`, `on`, `off`, `invert` | conmuta a 1 cuando `source ≥ on` y a 0 cuando `source ≤ off` (invertible) |
| `noise` | `amp`, `seed` | `x ← (rnd·2 − 1)·amp` |

Los campos de fórmula aceptan número o expresión del **evaluador seguro** `HmiExpr` (el mismo del editor HMI): lista cerrada de funciones, límite de nodos, **sin `eval`/`new Function`**, sin acceso a DOM/red/almacenamiento. Variables visibles: parámetros, alias de entradas, estados, `time`/`t`, `dt`, `PI`.

## 6. Propiedad de entradas y origen visual

Al cargar un modelo, el motor **reclama** solo las entradas que sus sensores escriben (`SimState.inputOwner[X1|X2|AI0] = 'model'`). Mientras sea del modelo:

* el panel manual **no puede** forzar esa entrada (`simToggleInput/simPressInput/simSetAnalog` lo rechazan), y su botón muestra «Controlada por el modelo (origen: MODELO)»;
* `data-origin="modelo"` en el panel y «(origen: MODELO)» en la lista de señales; las libres muestran «manual».

Se liberan al **Detener** o **descargar** el modelo. Una entrada que ningún sensor del modelo escribe sigue siendo del panel (p. ej. el paro de emergencia de la cinta, el pulsador de peatón).

## 7. Fallas simuladas (siempre rotuladas)

Cuatro tipos: `stuck` (sensor trabado en un valor), `offset` (desvío del sensor), `param` (cambia un parámetro del modelo), `inputForce` (fuerza la lectura que el modelo hace de una salida). Se activan desde la página Procesos; mientras haya alguna activa se muestra «**FALLA SIMULADA activa: … — no es una falla real del PLC ni de la planta**» y cada una lleva la etiqueta **[SIMULADA]**.

El motor de diagnóstico **no recibe** las fallas simuladas ni la «verdad» del modelo: solo ve TAGs (entradas/salidas/analógica del PLC). Por eso una falla simulada «se descubre» (o no) exactamente como en una planta real. La «verdad del modelo» se muestra en la página Procesos rotulada «solo simulador; NO es un TAG».

## 8. Errores numéricos

Si una expresión da un valor no finito/indefinido: se **conserva el último valor**, se cuenta y se informa; tras **3 pasos consecutivos** el motor pasa a estado `error` y **se detiene** con mensaje (hay que «Reiniciar»). Nunca se propaga NaN/∞ a un sensor.

## 9. Controles

Iniciar · Pausar · Reanudar · **Paso (10 ms)** (solo en pausa o detenido) · Reiniciar (estado inicial, tiempo 0) · Restablecer (parámetros y fallas por defecto) · Detener y liberar entradas · Velocidad · edición de parámetros · fallas simuladas · probador de fórmulas.

## 10. Límites (validados antes de cargar)

32 parámetros · 32 estados · 48 elementos · 8 sensores · 16 fallas · fórmula ≤ 240 caracteres · modelo ≤ 64 KiB · 4000 nodos de expresión en total · profundidad JSON ≤ 12 · claves `__proto__`/`constructor`/`prototype` rechazadas · nombres `^[A-Za-z_][A-Za-z0-9_]{0,23}$` (no `SYS_*`, `time`, `dt`, `t`, `PI`).

## 11. Separación del firmware (verificada)

`simulator/sim_process.js`, `sim_process_ui.js`, `sim_process_examples.js`, `procesos.html` **no** están en `tools/build_web.js` y **no** aparecen en `firmware/data/`. `scada_proj_ui.js` (que sí viaja al ESP32) solo usa el motor si la página está embebida en el simulador (`window.parent.__PLC_SHELL.processEngine`); en el firmware la sección `sim` de un proyecto integral se **ignora con aviso**.

## 12. Cómo se usa con el diagnóstico (E9.4)

El PLC simulado publica su estado por el mismo contrato `/api/v1/snapshot` del simulador. El registro de TAGs lo evalúa y el motor de diagnóstico recibe **solo** esos TAGs. Caso de referencia (portón atascado): ABRIR=1, `MOTOR_ON`=1, `FC_ABIERTO`=0 durante > 15 s ⇒ regla `D0001` (*noResponse ABRIR → FC_ABIERTO*) se levanta con evidencia, causas y verificaciones; el incidente **no menciona** la falla simulada (prueba E3g–E3j).
