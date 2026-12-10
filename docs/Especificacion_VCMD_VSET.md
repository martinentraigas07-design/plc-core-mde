# Especificación VCMD (bits de comando) y VSET (consignas numéricas) — E9.1-B

Evidencia: **[V]** verificado por prueba (host/jsdom/Chromium), **[P]** parcial, **[E]** por lectura de código, **[X]** no verificado (en particular: nada se compiló para ESP32 ni se probó en hardware).

## 1. Qué son

El SCADA **nunca escribe salidas físicas**. Solo escribe en dos áreas de memoria del PLC que la lógica del usuario lee:

| Área | Qué es | Cantidad | Tipo | Nodo FBD | Ladder | Persistencia |
|---|---|---|---|---|---|---|
| **VCMD** `V` | bits de comando | 16 (V0..V15) | bit | `vcmd1..vcmd16` | contacto `V0..V15` | momentáneos (TTL) o enclavados; caen a 0 con lease/STOP/reload |
| **VSET** `VS` | consignas | 8 (VS0..VS7) | entero con signo de 32 bits | `vset1..vset8` | fuente numérica `VS0..VS7` | mantenidas (no expiran) |

El flujo es siempre: operador → HTTP `/api/v1` → área VCMD/VSET (validada) → lógica del programa → salida.

## 2. Por qué VCMD pasó de 8 a 16

E9.1 tenía 8 bits (V0..V7). Un panel con arranque/paro/modo/reset para dos o tres equipos ya agota 8. Ampliar a 16 cuesta 8 bytes de RAM y una máscara de 16 bits en el snapshot. **Compatibilidad:** `vcmd1..vcmd8` / `V0..V7` conservan nombre, índice y semántica; un `.plc` o programa de E9.1 se compila igual [V: `t_e9_vcmd.js`, 32 comprobaciones]. No se pasó a 32 para no inflar el snapshot (buffer estático de 2560 B) ni los nodos del editor sin necesidad.

## 3. Mapeo de ids

- VCMD: bit `n` ↔ nodo `vcmd(n+1)` ↔ TAG `Vn` ↔ índice `n` en `cmd` (0..15).
- VSET: registro `n` ↔ nodo `vset(n+1)` ↔ TAG `VSn` ↔ índice `n` en `set` (0..7).
- Los nodos son **fuentes de solo lectura** para la lógica del PLC (no hay nodo que escriba V/VS desde el programa) [V].
- `MAX_NODES` = 64 sigue siendo el límite total de nodos del programa. Los nodos de VCMD/VSET cuentan como nodos normales.

## 4. Tipos y límites

- VCMD: 0/1. Otro valor → `bad_args` (400).
- VSET: entero de 32 bits con signo en la API (`-2147483647..2147483647`; otro → `bad_args`). El **firmware** impone además límites por registro `SCADA_VSET_LIMITS` (por defecto −32768..32767); fuera de rango → `out_of_range` (400), sin consumir el id. Los límites se informan en `/api/v1/info` (`vs_lim`) y **no se pueden ensanchar por red**: cambiarlos exige recompilar [V host].
- El SCADA puede imponer límites **más estrechos** por TAG (nunca más anchos); el firmware sigue siendo la barrera final.
- Consignas en la lógica: se usan como fuente numérica en `CMP`, `SCALE` y `PWM` de Ladder (`VS0..VS7`) y como nodo `vsetN` en FBD. Rango práctico de entrada en `SCALE`/`PWM`: los de cada bloque; el compilador no amplía rangos [V: `t_e9_vset.js`, 50 comprobaciones, FW real vs simulador].

## 5. Contrato de la API (resumen; detalle en `Contrato_API_SCADA_E9_1.md`)

`POST /api/v1/cmd {tok,id,idx,val,ttl}` y `POST /api/v1/set {tok,id,idx,val}`. Resultados: `accepted`, `duplicate`, `bad_args`, `not_armed`, `bad_token`, `bad_pin`, `plc_stopped`, `locked`, `out_of_range`, `disabled`. Snapshot: `vc` (16 bits) y `vs` (8 valores).

## 6. Semántica ante eventos

| Evento | VCMD | VSET |
|---|---|---|
| RUN normal | según comandos | según escrituras |
| PLC → STOP | todos a 0; `cmd`/`set` → `plc_stopped` | **se conservan** (en RAM) |
| STOP → RUN | permanecen en 0 | se conservan |
| `plcReload` (programa nuevo) | 0 | **valor por defecto (0)**: cada programa define el significado de sus VSET |
| Reinicio del equipo | 0 | 0 |
| Pérdida del lease / de comunicación | 0 (≤10 s) | **se conservan** |
| Operación remota deshabilitada | no se aceptan escrituras (`disabled`) | ídem; los valores actuales se siguen leyendo |

**Patrón recomendado para consignas seguras ante pérdida de enlace:** un bit VCMD de latido (p. ej. V15 "SCADA vivo", enclavado por el cliente y por tanto caído con el lease) y, en el programa, `consigna efectiva = SCADA vivo ? VSn : valor seguro`. Es lógica del usuario; el firmware no impone un valor seguro por su cuenta.

## 7. Extensibilidad

- Ampliar VCMD/VSET exige cambiar `SCADA_VCMD_COUNT` / `SCADA_VSET_COUNT`, la tabla de nodos del compilador, la máscara/array del snapshot y las pruebas de conteo; no hay un mecanismo dinámico. Cada TAG nuevo del SCADA se genera desde `/api/v1/info`, por lo que la UI se adapta sola a las cantidades que informa el equipo [V].
- Tipos futuros (real de 32 bits, bits de estado hacia el SCADA, escritura de varios registros) no están implementados.

## 8. Compatibilidad FBD / Ladder / `.plc`

- FBD: los 24 nodos de E8 más `vcmd9..16` y `vset1..8` (tabla de tipos del compilador, `isSourceNode`).
- Ladder: `V0..V15` como contactos y `VS0..VS7` como fuentes numéricas; el decompilador IR→Ladder los reconoce (conversión FBD→IR→Ladder probada en `t_e9_vset.js`, `t_e9_vcmd.js`) [V].
- `.plc`: exporta/importa sin cambio de formato; un `.plc` con `vset`/`vcmd9+` abierto en E9.1 o anterior **no** compilaría esos nodos (nodo desconocido) [E].
- Mapeo de pines/E-S de E8: sin cambios (huellas SHA-256 en `tests/baseline/E8_protegidos_sha256.txt`, comprobadas por `t_e8_theme.js`; regenerables con `tools/make_baseline_manifest.sh`).
