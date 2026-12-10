# Formato de reglas de diagnóstico — E9.4

Archivo JSON (extensión sugerida `.json`), tipo `plc-core-mde.diag.rules`, versión 1. Se exporta/importa desde la pestaña «Diagnóstico y TAGs» o con `sup.diag.exportText()` / `importText()`.

```json
{ "version": 1, "kind": "plc-core-mde.diag.rules", "builtinDisabled": [], "rules": [ { ... } ] }
```

## Campos de una regla
| Campo | Tipo | Obligatorio | Descripción |
|---|---|---|---|
| `id` | `D0001`… | sí | Único; `S…` y `L…` están reservados a las reglas incorporadas |
| `name` | texto ≤ 60 | sí | Título del diagnóstico |
| `category` | `comms` \| `system` \| `logic` \| `process` \| `data` | sí | |
| `severity` | `info` \| `warning` \| `critical` | sí | |
| `kind` | `cond` \| `noResponse` \| `noChange` \| `recurrence` \| `sequence` | sí | Ver abajo |
| `enabled` | booleano | no (true) | |
| `when` | expresión | según tipo | Condición principal (o la **orden** en `noResponse`) |
| `expect` | expresión | `noResponse`, `noChange` | Confirmación esperada / valor observado |
| `steps` | lista de expresiones (2–6) | `sequence` | Pasos en orden |
| `enable` | expresión | no | La regla solo se evalúa si es verdadera |
| `forMs` / `clearForMs` | 0–3 600 000 | no (0) | Sostener para activar / normal para resolver |
| `withinMs` | ms | según tipo | Ventana (`noResponse` 100 ms–1 h, `noChange`/`recurrence` 1 s–6 h, `sequence` 100 ms–1 h) |
| `minDelta` | número ≥ 0 | `noChange` | Cambio mínimo que cuenta como evolución |
| `count` | 2–20 | `recurrence` | Repeticiones (flancos subida) dentro de la ventana |
| `vars` | `[{name, expr}]` ≤ 6 | no | Variables derivadas (nombre `[A-Za-z_]…`, no `SYS_`) |
| `evidence` | `[{label, expr}]` ≤ 8 | no | Datos a congelar al detectar |
| `expected`, `detected`, `msg` | texto ≤ 200 | no | Condición esperada / detectada |
| `causes`, `checks` | listas ≤ 6 de texto ≤ 140 | no | **Hipótesis** y verificaciones recomendadas |
| `kb` | claves ≤ 4 | no | Entradas de la base de conocimiento (`Base_conocimiento_diagnostico_E9.md`) |

Los campos desconocidos se **ignoran** (no se conservan); los textos se limpian de caracteres de control y la interfaz los muestra siempre con `textContent` (nunca como HTML).

## Tipos de regla
- **`cond`**: se dispara cuando `when` es verdadera durante `forMs`.
- **`noResponse`** (orden sin confirmación; actuador sin respuesta; movimiento que no llega a su final de carrera): `when` es la orden; si `expect` no se vuelve verdadera en `withinMs` desde que la orden pasó a verdadera, se dispara. Si la confirmación llega, la regla queda satisfecha mientras dure la orden.
- **`noChange`** (nivel que no evoluciona): mientras `when` sea verdadera, `expect` (valor numérico) debe cambiar al menos `minDelta` dentro de `withinMs`.
- **`recurrence`** (alarmas o eventos recurrentes): `when` pasa de falsa a verdadera `count` veces o más en `withinMs`. Un nivel sostenido **no** cuenta; la primera lectura tras el inicio o tras perder datos tampoco (no es una transición observada).
- **`sequence`** (secuencia incompleta, tiempo excesivo por etapa): el paso 0 inicia; cada paso siguiente debe cumplirse en orden dentro de `withinMs` desde el anterior; si el paso 0 vuelve a falso, la secuencia se aborta sin diagnóstico.

## Expresiones
Son las de **HmiExpr** (E9.2): operadores `&& || ! == != < > <= >= + - * / % ?? ?:`, funciones de lista blanca (`abs min max clamp round floor ceil sqrt pow between ok bit if map…`), miembros `.v .q .ok .stale .raw .text`. **No hay JavaScript ni `eval`**: lo que no es válido se rechaza al guardar o importar. Los TAGs se nombran por su nombre (o su id `T0001`).

### Variables del sistema (virtuales; de solo lectura)
`SYS_LINK` (`init|ok|stale|lost`), `SYS_LINK_OK`, `SYS_AGE_MS`, `SYS_RUN` (1/0), `SYS_SCAN`, `SYS_SCAN_FROZEN`, `SYS_TAGS_BAD`, `SYS_TAGS_UNAVAIL`, `SYS_TAGS_TOTAL`, `SYS_CFG_ERR`, `SYS_HIST_ERR`, `SYS_CLOCK_JUMPS`, `SYS_CLOCK_JUMP_NEW`. Sin información del enlace valen «desconocido».

## Validación e importación
- `validateRule(raw, hasName)` devuelve `{rule, errors, refs, nodes, missing}`; nunca lanza. Un TAG inexistente es **aviso**, no error (la regla queda en información insuficiente).
- Importación **transaccional**: o entran todas o ninguna. Se rechaza: JSON inválido, tipo/versión ajenos, > 48 reglas, > 65 536 caracteres, claves `__proto__`/`constructor`/`prototype`, ids repetidos, colisión con ids de sistema, expresiones inválidas, complejidad total > 9 000 nodos [V `H1`–`H16`, browser `E2`–`E4`].
- Modos: `replace` (reemplaza las reglas de usuario y restaura las reglas de sistema deshabilitadas listadas) y `merge` (agrega; los ids repetidos reciben un id nuevo).

## Ejemplos (`examples/diagnostico/`)
`tanque_bomba`, `porton`, `cinta`, `semaforo`, `comunicaciones` (+ `*.tags.json` con los nombres de TAG que cada ejemplo espera). Ver su `README.md`. Son **ilustrativos**: usan nombres de TAG explícitos que el usuario debe crear/renombrar; no suponen el significado de IN1/OUT1 [V `F18`–`F22`].
