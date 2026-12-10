# Informe de análisis estático — E9.1-C
Script: `tests/hostino/static_analysis.sh` (solo código propio; cabeceras de Arduino-ESP32/ArduinoJson como `-isystem`). Herramientas: g++ 13 (`-Wall -Wextra -Wpedantic -Wconversion -Wsign-conversion -Wshadow -Wformat=2 -Warray-bounds -Wformat-overflow -Wformat-truncation -Wuninitialized -Wcast-qual -Wnull-dereference`, y `-fanalyzer`), clang++ (mismos avisos y `--analyze`), clang-tidy (`bugprone-*`, `clang-analyzer-*`, `cert-*`).
**cppcheck: NO disponible [X]** (la instalación fue denegada por el sistema de permisos; no se reintentó). **Compilación `-m32`: imposible [X]** (multilib denegado): el ancho de 32 bits se verificó haciendo la aritmética de tiempo `uint32_t` explícita.

| Herramienta | Avisos |
|---|---|
| g++ estricto | 65 |
| clang++ estricto | 43 |
| g++ `-fanalyzer` | 39 |
| clang `--analyze` | 1 |
| clang-tidy | 41 |

## Clasificación (sin silenciar indiscriminadamente; ningún aviso se suprimió con pragmas)
| Aviso | Cantidad | Clase | Nota |
|---|---|---|---|
| `-Wconversion` int→uint8_t (`plc_modbus.cpp`, `plc_io.cpp`) | 33 | pre-existente, riesgo bajo | archivos **idénticos a E8**; valores acotados por construcción |
| `-Wsign-conversion` (`plc_modbus.cpp`) | 13 | pre-existente | idem |
| `#warning SCADA_COMMANDS_ENABLED=1` | 5 | **intencional** | recuerda cambiar el PIN |
| `-Wformat` `%lu` con `uint32_t` (`plc_modbus.cpp:325`) | 2 | pre-existente, riesgo bajo | mismo ancho en Xtensa |
| `-Wformat-nonliteral` (`plc_tags.cpp`, `setMsg`) | 2 | falso positivo justificado | formato siempre literal en los llamadores |
| `-Wnull-dereference` `plc_tags.cpp:119` (`typeInfo(def[k])`) | 1 | falso positivo | `def[]` son tipos constantes válidos |
| `s_rndState` sin uso / `now` sin uso (`scada_cmd.cpp`) | 2 | justificado | rama no-ESP32 (`#ifdef ARDUINO_ARCH_ESP32` usa `esp_random`) |
| `-Wshadow` `json` (.ino) | 1 | BAJO, sin riesgo | |
| `-fanalyzer` "uso de valor no inicializado `<unknown>`" (`.ino` 30, `storage.cpp` 2) | 32 | **falso positivo conocido** de `-fanalyzer` en C++ con `String`/constructores | no reproducible con ASan/UBSan/MSan-like (0 hallazgos) |
| clang `core.uninitialized.Assign` `plc_modbus.cpp:118` | 1 | falso positivo | el bucle previo pone `req[7..7+byCnt)`=0; límite `qty≤120` no validado (H12) |
| `cert-err33-c` (retorno de `snprintf/memcpy` ignorado) | 31 | estilo, pre-existente en parte | sin riesgo |
| `clang-analyzer-optin.core.EnumCastOutOfRange` `HTTP_ANY` | 3 | upstream (H14) | valor del WebServer real |
| `bugprone-narrowing-conversions`, `cert-err34-c atoi`, `memcpy sin NUL`, padding de `struct Item` | 4 | BAJO | sin impacto funcional |

**Defectos confirmados por el análisis estático: ninguno.** (H1/H2 salieron de la compilación contra las cabeceras reales, no de estos analizadores.)
`-fstack-usage` (x86-64, `-Os`): `parseProgram` 2624 B, lambda de `/tags/save` 1056 B, `tagsFromJSONEx` ≤ 656 B, `scadaApi*` ≤ 560 B, `scadaPost` 272 B. **No equivale a la pila del ESP32** (loopTask 8192 B): [E].
