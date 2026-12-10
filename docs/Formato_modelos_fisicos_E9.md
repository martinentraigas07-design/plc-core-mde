# Formato de modelos físicos — `plc-core-mde.sim.model`, versión 1 (E9.5-C)

Un modelo físico es un objeto JSON **declarativo**: no contiene código. Lo valida `SimProcess.validate()` antes de cargarlo y se guarda como `sections.sim` de un proyecto integral. **Solo lo usa el simulador web**; el firmware no lo interpreta ni lo almacena.

## 1. Estructura

```json
{
  "kind": "plc-core-mde.sim.model", "version": 1,
  "name": "Tanque con bomba de llenado", "description": "texto libre ≤ 200",
  "params":  { "caudal": 6, "consumo": 2 },
  "inputs":  { "bomba": "Y1" },
  "states":  [ { "id": "nivel", "init": 50, "min": 0, "max": 100, "unit": "%" } ],
  "elements":[ { "type": "integrator", "state": "nivel", "rate": "bomba * caudal - consumo" } ],
  "sensors": [ { "id": "bajo", "to": "X1", "expr": "nivel <= 20" },
               { "id": "nivelAdc", "to": "AI0", "expr": "nivel * 40.95" } ],
  "faults":  [ { "id": "fuga", "label": "Fuga: el consumo iguala al caudal", "kind": "param", "param": "consumo", "value": 6 } ]
}
```

| Campo | Significado | Reglas |
|---|---|---|
| `params` | números ajustables desde la página Procesos | finitos; ≤ 32 |
| `inputs` | alias → **salida del PLC que el modelo LEE**: `Y1`…`Y4` (0/1) o `PWM1`…`PWM4` (0…1) | cualquier otro origen (X1, AI0, TAGs…) se **rechaza** |
| `states` | variables de la planta | `init` dentro de `[min,max]` (si no, se ajusta y se avisa); ≤ 32 |
| `elements` | cómo evoluciona cada estado | **un elemento por estado**; ≤ 48; tipos en §2 |
| `sensors` | qué ve el PLC | `to` ∈ `X1`, `X2`, `AI0` (**nunca** una salida); uno por entrada; ≤ 8 |
| `faults` | fallas SIMULADAS | tipos en §3; ≤ 16 |

Los nombres (`params`, alias, estados, sensores, fallas) cumplen `^[A-Za-z_][A-Za-z0-9_]{0,23}$`, sin repetirse entre sí, y no pueden ser `time`, `dt`, `t`, `PI` ni empezar con `SYS_`.

## 2. Elementos

| `type` | campos | efecto |
|---|---|---|
| `integrator` | `state`, `rate` | `x' = rate` (unidades por segundo) |
| `lag` | `state`, `target`, `tau` | primer orden hacia `target` con constante `tau` (s, > 0) |
| `ramp` | `state`, `target`, `rate` | rampa hacia `target`, a lo sumo `rate` por segundo (≥ 0) |
| `delay` | `state`, `source`, `time` | retardo puro de `time` s (máx. 60 s) |
| `calc` | `state`, `expr` | valor algebraico |
| `hysteresis` | `state`, `source`, `on`, `off`, `invert?` | 0/1 con histéresis (`on`/`off` son **números**) |
| `noise` | `state`, `amp`, `seed?` | ruido uniforme ±`amp`, **semilla** entera (determinista) |

`rate`, `target`, `tau`, `time`, `expr`, `amp`, `source` aceptan un número o una expresión.

## 3. Fallas simuladas

| `kind` | campos | efecto |
|---|---|---|
| `stuck` | `target` (id de sensor), `value` | el sensor entrega siempre `value` |
| `offset` | `target`, `value` | suma `value` a la lectura del sensor |
| `param` | `param`, `value` | reemplaza ese parámetro mientras la falla esté activa |
| `inputForce` | `input` (alias), `value` | el modelo lee esa salida como `value` (no cambia la salida real del PLC) |

Cada una lleva `id`, `label` (≤ 60) y se muestra **siempre** como «[SIMULADA]».

## 4. Expresiones (evaluador seguro)

Mismo lenguaje que el editor HMI: números, `+ - * / % **`, comparaciones (`<= >= == != < >`, resultado 0/1), `&& || !`, `if(c,a,b)`, y una lista **cerrada** de funciones (`abs`, `min`, `max`, `clamp`, `round`, `floor`, `ceil`, `sqrt`, `pow`, `sin`, `cos`, `sign`, `map`, `between`, `ok`, `bit`, `fmt`, `if`). No hay asignación, bucles, acceso a objetos ni funciones del navegador. Una expresión que use un nombre no declarado, una función no permitida o supere 240 caracteres hace que **todo el modelo se rechace** (con el mensaje de qué elemento falló). Ejemplos hostiles probados: `process.exit(1)`, `constructor.constructor("x")()`, `while(1){}`.

## 5. Límites y validación

Modelo ≤ 64 KiB · profundidad ≤ 12 · 4000 nodos de expresión en total · claves `__proto__`/`constructor`/`prototype` rechazadas en cualquier nivel · `kind` y `version` exactos (una versión futura se rechaza). La validación **no tiene efectos**: cargar es transaccional (si falla, el modelo anterior sigue cargado).

## 6. Qué NO puede hacer un modelo

Escribir salidas Y1…Y4 o PWM; escribir TAGs, comandos (VC) o consignas (VS); cambiar el modo RUN/STOP; usar la red, el DOM o el almacenamiento; ejecutar código. Lo garantiza el **esquema** (no existe un campo para ello) y se comprueba con pruebas hostiles (`t_e9_5_process.js`, `t_e9_5_examples.js` E1d y E7b).

## 7. Migración

`version: 1` es la única. El validador rechaza versiones futuras con mensaje claro; las migraciones se agregarían en `PlcIntegral.migrations` cuando exista una v2.
