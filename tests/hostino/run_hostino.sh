#!/bin/sh
# E9.1-C — Baterías de firmware en host (compilación del .ino COMPLETO con fuentes REALES de Arduino-ESP32 2.0.17 + shims estrictos).
# NO es compilación para ESP32. Salida: una línea por batería "NOMBRE PASS n FAIL m ... VERDICT OK|FALLA". Código: 0 OK, 1 fallas, 2 entorno.
#   ARDUINOJSON=/ruta/ArduinoJson/src   (obligatorio, 6.x)       FW_DIR=/ruta/firmware (por defecto ../../firmware)
#   FUZZ_SEEDS="1 2"  FUZZ_SCANS=110000   WRAP_SEEDS="11"         (≥100 000 scans por semilla; las semillas se imprimen)
#   MUTATION=1  ejecuta además las pruebas de mutación (lento)       STATIC=1 ejecuta además el análisis estático (lento)
HERE=$(cd "$(dirname "$0")" && pwd); FW=${FW_DIR:-$HERE/../../firmware}; [ -n "$ARDUINOJSON" ] && [ -d "$ARDUINOJSON" ] || { echo "ENTORNO: falta ARDUINOJSON"; exit 2; }
command -v g++ >/dev/null && command -v python3 >/dev/null || { echo "ENTORNO: faltan g++/python3"; exit 2; }
export ARDUINOJSON FW_DIR=$FW; B=${PLC_TEST_TMP:-/tmp}/hostino_run.$$; export BUILD_DIR=$B; mkdir -p "$B"; trap 'rm -rf "$B"' EXIT
# Los arneses llaman a setup() varias veces por proceso (cada llamada crea un mutex que nunca se libera: no existe en el firmware real, que llama setup() una vez).
# LeakSanitizer lo marcaría como fuga del ARNÉS; las fugas del firmware se miden con los contadores de t_oom/t_proj. UBSan y el resto de ASan siguen activos.
export ASAN_OPTIONS=${ASAN_OPTIONS:-detect_leaks=0}
FUZZ_SEEDS=${FUZZ_SEEDS:-"1 2"}; FUZZ_SCANS=${FUZZ_SCANS:-110000}; WRAP_SEEDS=${WRAP_SEEDS:-"11"}; bad=0; n=0
verdict() { # nombre estado salida
  n=$((n+1)); if [ "$2" = 0 ] && echo "$3" | grep -qE "FALLA:|FAIL=[1-9]|FAIL [1-9]"; then echo "$1 VERDICT FALLA (el proceso salió con 0 pero imprimió fallas)"; echo "$3" | grep -E "FALLA:|FAIL" | head -5; bad=$((bad+1)); return; fi
  if [ "$2" = 0 ]; then echo "$1 $(echo "$3" | grep -E 'PASS=|divergencias=' | tail -1 | sed 's/PASS=\([0-9]*\) FAIL=\([0-9]*\)/PASS \1 FAIL \2/') VERDICT OK"; else echo "$1 VERDICT FALLA"; echo "$3" | tail -15; bad=$((bad+1)); fi; }
bld() { # variante test extra...   (un directorio de objetos POR valor de SCADA_EN: los .o dependen de -DSCADA_COMMANDS_ENABLED)
  v=$1; t=$2; shift; shift; BUILD_DIR="$B/en${SCADA_EN:-1}"; export BUILD_DIR; SCADA_EN=${SCADA_EN:-1} "$HERE/build.sh" "$v" "$HERE/$t.cpp" -I"$HERE/src" "$@" >"$B/$t.$v.build" 2>&1 && return 0; echo "$t: NO COMPILA"; grep -E " error|undefined" "$B/$t.$v.build" | head -5; return 1; }
out=$(python3 "$HERE/check_shim_signatures.py" 2>&1); verdict "hostino_firmas_shim" $? "$out"
out=$(python3 "$HERE/check_ap_single_task.py" 2>&1); verdict "hostino_ap_solo_en_loopTask" $? "$out"
for en in 0 1; do SCADA_EN=$en; export SCADA_EN; if bld asan t_http; then out=$(timeout 300 "$B/en${SCADA_EN:-1}/asan$(basename "$FW")/t_http" 2>&1); st=$?; else out="no compila"; st=1; fi; verdict "hostino_http_real_EN$en" $st "$out"; done
# E9.2-B — recursos web comprimidos servidos por los handlers REALES (archivos reales de firmware/data)
for en in 0 1; do SCADA_EN=$en; export SCADA_EN; if LDEXTRA=-lz bld asan t_gzip; then out=$(DATA_DIR="$FW/data" timeout 300 "$B/en${SCADA_EN:-1}/asan$(basename "$FW")/t_gzip" 2>&1); st=$?; else out="no compila"; st=1; fi; verdict "hostino_gzip_real_EN$en" $st "$out"; done
SCADA_EN=1; export SCADA_EN
if bld asan t_fuzz; then for s in $FUZZ_SEEDS; do out=$(timeout 900 "$B/en${SCADA_EN:-1}/asan$(basename "$FW")/t_fuzz" $s $FUZZ_SCANS 2>&1); verdict "hostino_fuzz_seed$s" $? "$out"; echo "   $(echo "$out" | tail -1)"; done
  for s in $WRAP_SEEDS; do out=$(timeout 900 "$B/en${SCADA_EN:-1}/asan$(basename "$FW")/t_fuzz" $s $FUZZ_SCANS 4294667296 2>&1); verdict "hostino_fuzz_wrap32_seed$s" $? "$out"; echo "   $(echo "$out" | tail -1)"; done
else verdict "hostino_fuzz" 1 "no compila"; fi
SCADA_EN=0; export SCADA_EN; if bld asan t_persist_fault; then out=$(timeout 300 "$B/en${SCADA_EN:-1}/asan$(basename "$FW")/t_persist_fault" 2>&1); verdict "hostino_persistencia_fallos" $? "$out"; else verdict "hostino_persistencia_fallos" 1 "no compila"; fi
# E9.5-A — persistencia de proyectos HMI/SCADA: HTTP real (WebServer 2.0.17, vía cruda), fallos de FS, cortes de energía, recuperación, memoria
SCADA_EN=0; export SCADA_EN; if bld asan t_proj -Wl,--wrap=malloc,--wrap=calloc,--wrap=realloc,--wrap=free; then out=$(timeout 600 "$B/en0/asan$(basename "$FW")/t_proj" 2>&1); verdict "hostino_persistencia_proyecto_E9_5" $? "$out"; else verdict "hostino_persistencia_proyecto_E9_5" 1 "no compila"; fi
# E9.6-D — seguridad de la persistencia/edición con PIN no vacío (objetos propios: el PIN es una macro de compilación; CXX lleva -DSCADA_PROJ_PIN)
SCADA_EN=0; export SCADA_EN; if CXX='g++ -DSCADA_PROJ_PIN="4321"' BUILD_DIR="$B/pin" "$HERE/build.sh" asan "$HERE/t_proj_sec.cpp" -I"$HERE/src" >"$B/t_proj_sec.build" 2>&1; then out=$(timeout 300 "$B/pin/asan$(basename "$FW")/t_proj_sec" 2>&1); verdict "hostino_seguridad_persistencia_PIN" $? "$out"; else verdict "hostino_seguridad_persistencia_PIN" 1 "no compila: $(grep -m3 error "$B/t_proj_sec.build")"; fi
SCADA_EN=1; export SCADA_EN; if bld asan t_conc; then out=$(timeout 300 "$B/en${SCADA_EN:-1}/asan$(basename "$FW")/t_conc" 2>&1); verdict "hostino_concurrencia" $? "$out"; else verdict "hostino_concurrencia" 1 "no compila"; fi
SCADA_EN=0; export SCADA_EN; if bld asan t_oom -Wl,--wrap=malloc,--wrap=calloc,--wrap=realloc; then out=$(timeout 300 "$B/en${SCADA_EN:-1}/asan$(basename "$FW")/t_oom" 2>&1); verdict "hostino_memoria_oom" $? "$out"; echo "$out" | grep -E "peor caso|pico" | sed 's/^/   /'; else verdict "hostino_memoria_oom" 1 "no compila"; fi
SCADA_EN=1; export SCADA_EN; if bld asan t_stop_race; then out=$(timeout 300 "$B/en1/asan$(basename "$FW")/t_stop_race" 2>&1); verdict "hostino_stop_con_scan_en_curso" $? "$out"; else verdict "hostino_stop_con_scan_en_curso" 1 "no compila"; fi
# E10-S2 (A.1) — STOP apaga las 4 salidas locales (digitales y PWM) con GPIO/LEDC simulados
SCADA_EN=1; export SCADA_EN; if bld asan t_stop_pwm; then out=$(timeout 300 "$B/en1/asan$(basename "$FW")/t_stop_pwm" 2>&1); verdict "hostino_stop_pwm_E10" $? "$out"; else verdict "hostino_stop_pwm_E10" 1 "no compila"; fi
# E10-S2 (D) — autenticación de Ingeniería: vectores SHA/HMAC/PBKDF2, login/logout/caducidad/bloqueo/cambio de clave y matriz de acceso directo a cada endpoint
SCADA_EN=1; export SCADA_EN; if bld asan t_auth; then out=$(timeout 300 "$B/en1/asan$(basename "$FW")/t_auth" 2>&1); verdict "hostino_auth_E10" $? "$out"; else verdict "hostino_auth_E10" 1 "no compila"; fi
# E10-S2 (G) — WiFi AP / STA / AP+STA: configuración protegida, persistencia, conexión, credenciales erróneas, red perdida, retorno al AP, reintentos acotados
SCADA_EN=1; export SCADA_EN; if bld asan t_stop_atomic; then out=$(timeout 600 "$B/en1/asan$(basename "$FW")/t_stop_atomic" 2>&1); verdict "hostino_stop_atomico_inyeccion_RC2" $? "$out"; else verdict "hostino_stop_atomico_inyeccion_RC2" 1 "no compila"; fi
SCADA_EN=1; export SCADA_EN; if bld asan t_wifi; then out=$(timeout 600 "$B/en1/asan$(basename "$FW")/t_wifi" 2>&1); verdict "hostino_wifi_E10" $? "$out"; else verdict "hostino_wifi_E10" 1 "no compila"; fi
SCADA_EN=1; export SCADA_EN; if bld asan t_auth_persist; then out=$(timeout 600 "$B/en1/asan$(basename "$FW")/t_auth_persist" 2>&1); verdict "hostino_persistencia_recuperable_auth_wifi_RC2" $? "$out"; else verdict "hostino_persistencia_recuperable_auth_wifi_RC2" 1 "no compila"; fi
# ThreadSanitizer con HILOS REALES de host (detecta carreras de datos; no reproduce el planificador de FreeRTOS)
if bld tsan t_threads; then T="$B/en1/tsan$(basename "$FW")/t_threads"
  out=$(timeout 300 "$T" A 600 2>&1); verdict "hostino_tsan_hilos_A_handlers_vs_scan" $? "$out"
  outB=$(timeout 300 "$T" B 600 2>&1); nB=$(echo "$outB" | grep -c 'WARNING: ThreadSanitizer')   # E9.1-D R3: plcMode ahora es atómico (plc_mode.h): TSan debe informar 0 carreras en todo el escenario
  verdict "hostino_tsan_hilos_B_stop_run_sin_mutex" $([ "$nB" = 0 ] && echo 0 || echo 1) "carreras TSan: $nB (esperado 0; incluye plcMode)"; echo "   (carreras TSan en escenario B: $nB)"
  outD=$(timeout 300 "$T" D 600 2>&1); verdict "hostino_tsan_hilos_D_ap_centralizado" $? "$outD"; echo "   $(echo "$outD" | grep -E 'escenario D' | tail -1)"
  outE=$(timeout 300 "$T" E 800 2>&1); nE=$(echo "$outE" | grep -c 'WARNING: ThreadSanitizer'); verdict "hostino_tsan_hilos_E_stop_pwm_concurrente_RC2" $([ "$nE" = 0 ] && echo 0 || echo 1) "$outE"; echo "   $(echo "$outE" | grep -E 'escenario E' | tail -1)"
else verdict "hostino_tsan_hilos" 1 "no compila"; fi
if bld asan t_threads; then out=$(timeout 300 "$B/en1/asan$(basename "$FW")/t_threads" C 600 2>&1); verdict "hostino_hilos_C_stop_deja_salidas_apagadas" $? "$out"; echo "   $(echo "$out" | tail -1)"; else verdict "hostino_hilos_C" 1 "no compila"; fi
# el .ino SIN prototipos generados también debe compilar (diagnóstico de orden de declaraciones)
SCADA_EN=1; export SCADA_EN; NOPROTOS=1 BUILD_DIR="$B/np" "$HERE/build.sh" plain "$HERE/t_http.cpp" -I"$HERE/src" >"$B/np.log" 2>&1; verdict "hostino_ino_sin_prototipos_compila" $? "$(tail -3 "$B/np.log")"
if [ "$MUTATION" = 1 ]; then out=$(sh "$HERE/mutation.sh" 2>&1); echo "$out" | tail -14; echo "$out" | grep -q "SOBREVIVEN/INVÁLIDOS=0" || bad=$((bad+1)); fi
[ "$STATIC" = 1 ] && sh "$HERE/static_analysis.sh" "${PLC_TEST_TMP:-/tmp}/sa" 2>&1 | tail -6
echo "------------------------------------------------------------"; echo "baterías hostino: $n  fallidas: $bad  (compilación de HOST con mocks; NO es una compilación para ESP32)"
[ $bad = 0 ] && exit 0 || exit 1
