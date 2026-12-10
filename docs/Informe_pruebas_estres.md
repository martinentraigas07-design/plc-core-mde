# Informe de pruebas de estrés / fuzz — E9.1-C
Los resultados y las semillas se imprimen en cada ejecución (`resultados_E9_1C.log`). Todo [V] en host, firmware REAL (runtime, scada_cmd, scada_api, handlers).

## Fuzz con oráculo independiente (`t_fuzz.cpp`)
Operaciones aleatorias con semilla: armar (PIN bueno/malo, bloqueo 5×/30 s), cmd (índices −2..17, val −1..2, TTL 0..20000, ids repetidos, token erróneo), set (idx −1..9, valores ±40000), renew, disarm, STOP/RUN, recarga, avances de reloj normales y saltos de hasta 15 s, snapshot.
El **oráculo** usa tiempo absoluto de 64 bits y su propia especificación; tras cada scan se comparan los 16 VCMD, los 8 VSET, el estado armado y la salida física.
| Corrida | Scans | Operaciones | Aceptadas / rechazadas | Divergencias |
|---|---|---|---|---|
| semillas 1–6 (reloj desde 1000 ms) | 6 × 110 000 | ≈424 000 | ≈26 200 / ≈264 000 | 0 |
| semillas 11–13 (**cruzan el envolvimiento 2³²**, inicio 4 294 667 296 ms) | 3 × 110 000 | ≈212 000 | ≈13 500 / ≈132 000 | 0 |
Total de la campaña (repetida con el firmware FINAL): **990 000 scans, 636 243 operaciones, 0 divergencias, 0 hallazgos de ASan/UBSan/LSan** (`resultados_E9_1C.log`). `run_all.sh` ejecuta por defecto semillas 1, 2 y la de envolvimiento 11 (330 000 scans, ≥100 000 por semilla); `FUZZ_SEEDS`/`WRAP_SEEDS` amplían.

## Otras campañas
- Handlers HTTP reales (`t_http`): 18 comprobaciones con comandos deshabilitados y 34 habilitados (métodos, cabeceras, PIN, token, ids duplicados, tipos erróneos, cuerpo >240 B, JSON roto, límites VSET, STOP/RUN, legacy 405).
- Persistencia: barrido de **corte de energía tras cada una de las 45 operaciones** de un guardado (47 puntos): siempre queda la versión A o la B, nunca vacío/defaults.
- Equivalencia FW C++ == SIM JS (`t_e9_1c_equiv`): 6 operadores × 9 valores límite, VSET vs VSET (7 pares), 6 secuencias aleatorias con semilla (101–106): 2 654 pasos, 2 227 scans, 30 comprobaciones.
- TAGs: JSON peor caso; barrido OOM (§ memoria).

## Pruebas de mutación (copias temporales; los mutantes nunca se publican)
28 mutantes: **26 muertos, 2 sobreviven** (`P02` verificación de tamaño tras escribir y `P05` tope de 48 KiB al leer son **defensas redundantes**: hay otra comprobación equivalente aguas abajo / el modelo de SPIFFS no simula escrituras silenciosamente truncas). Lista y resultado en `resultados_E9_1C.log`.
Incluye: quitar rango de índice, desactivar expiración TTL, desplazar índice VCMD/VSET, omitir token, quitar rango VSET, **reloj sin envolvimiento**, lease que nunca vence, STOP que conserva sesión, ids duplicados no detectados, PIN siempre válido, TTL sin límites, quitar mutex del handler, quitar la guarda de FASE 4, romper el escape JSON (2), cambiar comparadores (3), índice VCMD del runtime, y errores de persistencia (7).
La mutación reveló una laguna real (H6), ya cerrada.
