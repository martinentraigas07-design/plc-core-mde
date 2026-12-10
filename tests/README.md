# Pruebas del PLC-CORE-MDE (host)

Todo lo de esta carpeta corre en una PC (Linux + Node + g++). **No son pruebas del ESP32.**

- `hostfw/` compila el `firmware/plc_runtime.cpp` real con shims de Arduino y lo ejecuta programa por programa.
- `harness.js` corre el mismo programa Drawflow en ese firmware compilado y en `simulator/*.js`, y compara las salidas.
- `t_*.js`: motor determinista, puertos, SCALE, interlocks, compiladores FBD/Ladder, conversión, persistencia.
- `manual/`: ejemplos del manual v2 traducidos a programas ejecutables (`ch01_03.js` … `ch11_5box.js`); cada hallazgo queda escrito en el propio test y en `manual/resultados/`.

Requisitos: Node.js, g++ (C++17), ArduinoJson 6.x y jsdom (`cd tests && npm install`; se busca en `tests/node_modules/jsdom` o en la variable `JSDOM_PATH`).

Ejecutar todo: `ARDUINOJSON=/ruta/a/ArduinoJson/src ./tests/run_all.sh` (ArduinoJson 6.x, la misma versión que usa el firmware).

Pendiente de verificar en hardware (no cubierto aquí): ADC, PWM LEDC, RS-485/Modbus, SPIFFS (guardado transaccional, recuperación, streamFile), heap real y tamaño real de slot, tiempos reales.

- `t_e6_audit.js`: auditoría estática (referencias, sintaxis, endpoints vs. rutas del firmware, includes, ruta única de compilación/envío).
- `t_e7_web.js` (+ `esp_mock.js`): interfaz embebida (`firmware/data/`) contra un ESP32 simulado a nivel HTTP; no prueba el ESP32 físico.
- `t_e7_portable.js` (+ `portable_lib.js`): proyectos `.plc` — exportar/importar FBD y Ladder entre simulador y servidor embebido, validación/rechazos, protección del programa anterior; ejecuta lo importado en el firmware compilado en el host. No prueba el ESP32 físico.

## E9.1-B — infraestructura reproducible
- `sh tests/run_all.sh`: 43 baterías Node + navegador real (`tests/browser/t_e9_runtime_unico.py`, Playwright + Chromium). Sale con código ≠ 0 si una batería falla, no ejecuta pruebas, o el navegador real no corrió (salvo `SKIP_BROWSER=1`, que se informa como OMITIDO).
- Requisitos: `cd tests && npm ci` (jsdom, lockfile incluido), `ARDUINOJSON=/ruta/ArduinoJson/src` (6.x), g++ C++17, y para el navegador: python3 + playwright + Chromium.
- `tests/verify_clean.sh ZIP`: extrae el ZIP en un directorio vacío y repite build, comprobación de particiones y todas las baterías.
- `t_e9_meta.js`: prueba que el propio arnés **detecta** defectos (corpus ausente, jsdom ausente, línea base modificada, etc.).
- `t_e9_security.js`: endpoints de control heredados (POST + `X-PLC-Action`), operación remota deshabilitada de fábrica.
- `tests/baseline/E8_protegidos_sha256.txt`: huellas de los archivos de la línea base E8 que E9 no debe tocar (`tools/make_baseline_manifest.sh` lo regenera desde un clon del commit `b11a80f`).
- Una compilación de host con g++ **no sustituye** la compilación para ESP32.

## E9.1-C — `tests/hostino/` (firmware en host contra las fuentes REALES de Arduino-ESP32 2.0.17)
**No es una compilación para ESP32.** Compila el `.ino` completo (con prototipos generados como el IDE y también sin ellos) y los `.cpp` contra las fuentes reales vendorizadas
(`vendor/arduino-esp32-2.0.17`, LGPL, ver `SOURCE.txt`) con shims estrictos (`include/`, `src/`).
- `sh tests/hostino/run_hostino.sh` (lo invoca `run_all.sh`; `SKIP_HOSTINO=1` lo omite y se informa como OMITIDA): firmas de shims, handlers HTTP reales, fuzz con oráculo (≥100 000 scans por semilla, semillas impresas), cruce del envolvimiento de `millis()`, persistencia con cortes de energía, concurrencia determinista, STOP con scan en curso, TSan con hilos reales, memoria/OOM.
- `MUTATION=1` (o `mutation*.sh`): pruebas de mutación sobre copias temporales. `STATIC=1` (o `static_analysis.sh`): gcc/clang/clang-tidy/`-fanalyzer`.
- Requiere `ARDUINOJSON=/ruta/ArduinoJson/src` (6.x), g++, python3; clang/clang-tidy solo para el análisis estático. cppcheck no está disponible en el entorno de desarrollo.

## E9.2 — editor HMI
- Node (se ejecutan dentro de `run_all.sh`): `t_e9_2_expr.js` (evaluador), `t_e9_2_model.js` (modelo + carga de los ejemplos), `t_e9_2_bind.js` (enlaces y calidad).
- Navegador real (Playwright + Chromium, simulador real; `run_all.sh` los ejecuta tras el runtime único): `browser/t_e9_2_editor.py` (mecánica del editor), `browser/t_e9_2_runtime.py` (enlaces, Vista previa, Operación, componentes, TAGs de usuario), `browser/t_e9_2_visual.py` (claro/oscuro, contraste, responsividad, táctil; escribe las capturas en el directorio dado o en `docs/capturas_E9_2/`).
- `sh tests/mutation_e9_2.sh`: 8 mutantes del evaluador/enlaces/modelo (deben morir todos; restaura los archivos). No forma parte de `run_all.sh` (se invoca a mano).
- `python3 tests/browser/build_examples.py`: reconstruye con el editor los 4 ejemplos (`examples/hmi/`) y regenera `js/hmi/hmi_examples.js`; después ejecutar `node tools/build_web.js`.
- Limitación: son pruebas de **host/navegador de escritorio**; nada de esto se ejecutó en un ESP32.
