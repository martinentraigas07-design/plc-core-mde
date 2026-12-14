#!/bin/sh
# PLC-CORE-MDE — todas las pruebas de host (no son pruebas del ESP32). Reproducible desde una extracción limpia.
#
#   sh tests/run_all.sh                 # prepara dependencias, compila, ejecuta todo
#   ARDUINOJSON=/ruta/ArduinoJson/src   # usar una copia propia (6.x); si se define y no existe: error (no se descarga otra)
#   PLC_TEST_OFFLINE=1                  # no descargar nada (ArduinoJson/jsdom deben existir)
#   SKIP_BROWSER=1                      # omitir la batería de navegador real (se informa como OMITIDA, no como OK)
#   KEEP_TMP=1                          # conservar el directorio temporal (corpus, programas generados)
#
# Códigos de salida:  0 = todo OK  ·  1 = hubo pruebas fallidas  ·  2 = entorno incompleto (falta una herramienta, una dependencia
# o una batería no ejecutó ninguna prueba)  ·  3 = baterías de navegador no ejecutables y SKIP_BROWSER no definido.
# Orden fijo: preparación -> compilación -> corpus (t_persist_gen/sizes) -> baterías en el orden de BATTERIES.
# La batería t_e7_portable (B12) necesita el corpus que escriben t_e4_conv y manual/*: por eso va después y PLC_REQUIRE_CORPUS=1.
cd "$(dirname "$0")" || exit 2
HERE=$(pwd)
ROOT=$(cd .. && pwd)

die_env() { echo "ENTORNO: $*" >&2; exit 2; }

# ── 1. Herramientas ──
for tool in node g++ git; do command -v "$tool" >/dev/null 2>&1 || die_env "falta '$tool' en el PATH"; done
NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]')
[ "$NODE_MAJOR" -ge 18 ] 2>/dev/null || die_env "se requiere Node >= 18 (hay $(node -v))"

# ── 2. Directorio temporal propio (nada de /tmp fijo): lo usan harness.js, os.tmpdir() y los corpus ──
if [ -z "$PLC_TEST_TMP" ]; then PLC_TEST_TMP=$(mktemp -d "${TMPDIR:-/tmp}/plc-core-mde-tests.XXXXXX") || die_env "no se pudo crear un directorio temporal"; OWN_TMP=1; fi
mkdir -p "$PLC_TEST_TMP" || die_env "directorio temporal inválido: $PLC_TEST_TMP"
export PLC_TEST_TMP TMPDIR="$PLC_TEST_TMP" PLC_REQUIRE_CORPUS=1
cleanup() { [ -n "$OWN_TMP" ] && [ "$KEEP_TMP" != "1" ] && rm -rf "$PLC_TEST_TMP"; }
trap cleanup EXIT INT TERM

# ── 3. ArduinoJson 6.x ──
AJ_TAG=v6.21.5
if [ -n "$ARDUINOJSON" ]; then
  [ -f "$ARDUINOJSON/ArduinoJson.h" ] || die_env "ARDUINOJSON=$ARDUINOJSON no contiene ArduinoJson.h"
  AJ=$ARDUINOJSON
elif [ -f "$HERE/deps/ArduinoJson/src/ArduinoJson.h" ]; then AJ="$HERE/deps/ArduinoJson/src"
else
  [ "$PLC_TEST_OFFLINE" = "1" ] && die_env "falta ArduinoJson 6.x (defina ARDUINOJSON o quite PLC_TEST_OFFLINE)"
  echo "Descargando ArduinoJson $AJ_TAG (una vez) en tests/deps ..."
  git clone --quiet --depth 1 --branch "$AJ_TAG" https://github.com/bblanchon/ArduinoJson.git "$HERE/deps/ArduinoJson" 2>&1 | tail -2
  [ -f "$HERE/deps/ArduinoJson/src/ArduinoJson.h" ] || die_env "no se pudo obtener ArduinoJson $AJ_TAG"
  AJ="$HERE/deps/ArduinoJson/src"
fi
case "$(grep -h 'define ARDUINOJSON_VERSION ' "$AJ/ArduinoJson/version.hpp" 2>/dev/null)" in *'"6.'*) ;; *) die_env "ArduinoJson en $AJ no es 6.x (el firmware usa 6.x)";; esac
export ARDUINOJSON="$AJ"

# ── 4. jsdom ──
if [ ! -d "$HERE/node_modules/jsdom" ]; then
  [ "$PLC_TEST_OFFLINE" = "1" ] && die_env "falta jsdom (cd tests && npm install)"
  echo "Instalando jsdom (npm ci) ..."
  (cd "$HERE" && { npm ci --no-audit --no-fund >"$PLC_TEST_TMP/npm.log" 2>&1 || npm install --no-audit --no-fund >>"$PLC_TEST_TMP/npm.log" 2>&1; })
  [ -d "$HERE/node_modules/jsdom" ] || { tail -5 "$PLC_TEST_TMP/npm.log" >&2; die_env "no se pudo instalar jsdom"; }
fi

[ "$1" = "--prep-only" ] && { echo "preparación OK (AJ=$AJ, TMP=$PLC_TEST_TMP)"; exit 0; }

# ── 5. Compilación de host (firmware real) ──
BUILD_FAIL=0
sh ./hostfw/build.sh fwhost || BUILD_FAIL=1

sh ./hostfw/build.sh fwhost_smallcap -DPLC_JSON_CAP_1=2048 -DPLC_JSON_CAP_2=6000 -DPLC_JSON_CAP_3=9000 || BUILD_FAIL=1
SCADA_EN=0 sh ./hostfw/build.sh fwhost_dis || BUILD_FAIL=1
g++ -std=c++17 -I "$AJ" size/measure.cpp -o size/measure || BUILD_FAIL=1
sh ./hostfw/build_tags.sh || BUILD_FAIL=1
[ "$BUILD_FAIL" = "0" ] || die_env "falló la compilación de host (g++)"

# ── 6. Corpus ──
node t_persist_gen.js >/dev/null 2>&1 || die_env "t_persist_gen.js falló"
node t_persist_sizes.js >/dev/null 2>&1 || die_env "t_persist_sizes.js falló"

# ── 7. Baterías (orden fijo) ──
BATTERIES="t_diag1 t_diag2 t_stage1 t_order t_ladder t_ladder2 t_ladder3 t_rt t_persist t_e1 t_irchk t_e2 t_ui t_e4_conv t_e4_route t_e4_compat t_e4_protect t_e4b_feedback t_e4c_feedback t_e4b_sr t_e4b_pwm t_e5_manual t_e6_audit t_e7_web manual/ch01_03 manual/ch04 manual/ch05 manual/ch06 manual/ch07 manual/ch08 manual/ch10 manual/ch11_5box t_e7_portable t_e8_theme t_e9_vcmd t_e9_vset t_e9_fw t_e9_core t_e9_page t_e9_part t_e9_tags t_e9_security t_e9_1c_equiv t_e9_meta t_e9_2_expr t_e9_2_model t_e9_2_bind t_e9_2b_gzip t_e9_2b_examples t_e9_3_build t_e9_3_alarm t_e9_3_hist t_e9_3_stress t_e9_3_model t_e9_4_prev t_e9_4_diag t_e9_4_kb t_e9_4_hmi t_e9_5_fence t_e9_5_proj t_e9_5_integral t_e9_5_process t_e9_5_examples t_e9_5_stress t_e9_6_clock t_e9_6_tags t_e9_6_manager t_e9_6_model_editor t_e10_pwm t_e10_meta t_e10_s2_version t_e10_rc3_motor t_e10_rc3_porton_inputs"
FAIL=0; ENVERR=0; N=0; TP=0
for t in $BATTERIES; do
  node lib/run_battery.js "$t"; rc=$?
  N=$((N+1))
  [ $rc -eq 1 ] && FAIL=1
  [ $rc -eq 2 ] && ENVERR=1
done

# ── 7b. Firmware en host contra las fuentes REALES de Arduino-ESP32 2.0.17 (E9.1-C). NO es una compilación para ESP32. ──
#     SKIP_HOSTINO=1 la omite (se informa como OMITIDA, nunca como OK). MUTATION=1 / STATIC=1 añaden mutación / análisis estático (lentos).
HOSTINO=0
if [ "$SKIP_HOSTINO" = "1" ]; then echo "hostino  OMITIDA (SKIP_HOSTINO=1): NO se compiló el .ino completo en host"; HOSTINO=skip
else
  sh hostino/run_hostino.sh; rc=$?
  case $rc in 0) ;; 2) ENVERR=1;; *) FAIL=1;; esac
fi

# ── 8. Navegador real (Chromium + Playwright): runtime único (E9.1) + editor HMI (E9.2: mecánica, enlaces/runtime, visual/táctil) ──
BROWSER=0
BROWSER_TESTS="t_e9_runtime_unico t_e9_2_editor t_e9_2_runtime t_e9_2_visual t_e9_2b_editor t_e9_2b_ejemplos_visual t_e9_3_sup t_e9_3_visual t_e9_4_coord t_e9_4_visual t_e9_5_fence t_e9_5_proj_ui t_e9_5_integral_ui t_e9_5_process_ui t_e9_6_manager_ui t_e9_6_model_editor_ui t_e9_6_ui_audit t_e9_6_examples_ui t_e10_console t_e10_wizard t_e10_s2_fw t_e10_s2_sim_hmi t_e10_public_entry t_e10_rc3_motor_ui t_e10_rc3_s2_ui t_e10_rc3_1_ui t_e10_rc3_1_e2e_new_project t_e10_rc3_console_fit"
if [ "$SKIP_BROWSER" = "1" ]; then echo "navegador real  OMITIDO (SKIP_BROWSER=1): NO se verificaron runtime único ni editor HMI en un navegador real"; BROWSER=skip
elif command -v python3 >/dev/null 2>&1; then
  # E10-S2: t_e10_s2_fw prueba Chromium REAL contra el FIRMWARE REAL compilado en host (fwserver). Se compila aquí; si no se puede, la batería falla (no se omite).
  FWB="$PLC_TEST_TMP/fwsrv"; mkdir -p "$FWB"
  ( cd hostino && BUILD_DIR="$FWB" SCADA_EN=1 LDEXTRA=-lz ARDUINOJSON="$AJ" ./build.sh plain fwserver.cpp -I./src ) >"$FWB/build.log" 2>&1
  FWSERVER_BIN=$(find "$FWB" -name fwserver -type f | head -1); export FWSERVER_BIN
  [ -n "$FWSERVER_BIN" ] || { echo "fwserver NO compiló (ver $FWB/build.log)"; tail -5 "$FWB/build.log"; FAIL=1; }
  for bt in $BROWSER_TESTS; do
    # E10-S2: las baterías de navegador se clasifican con el MISMO ejecutor que las de Node (lib/run_battery.js): cuenta PASS/FAIL del texto,
    # exige resumen, rechaza 0 pruebas, tiempo máximo (bloqueo = FAIL) y NO confía solo en el código de salida del script.
    case $bt in t_e9_2*|t_e9_3*|t_e9_4*) line=$(node lib/run_battery.js "browser/$bt.py" "$PLC_TEST_TMP/caps_$bt"); rc=$?;; *) line=$(node lib/run_battery.js "browser/$bt.py"); rc=$?;; esac
    echo "$line"; N=$((N+1))
    case $rc in
      0) ;;
      2) BROWSER=missing; echo "$bt  NO EJECUTADA (entorno): $line";;
      *) FAIL=1;;
    esac
  done
else BROWSER=missing; echo "navegador real  NO EJECUTADO: falta python3"; fi

echo "------------------------------------------------------------"
echo "baterías Node: $N"
if [ "$ENVERR" = "1" ]; then echo "ENTORNO INCOMPLETO: alguna batería no ejecutó pruebas (código 2)"; exit 2; fi
if [ "$FAIL" = "1" ]; then echo "HAY FALLOS"; exit 1; fi
if [ "$BROWSER" = "missing" ]; then echo "NODE OK, pero las pruebas de navegador real NO se ejecutaron (definir SKIP_BROWSER=1 para aceptarlo explícitamente)"; exit 3; fi
if [ "$HOSTINO" = "skip" ]; then echo "OJO: la compilación de host del .ino (hostino) fue OMITIDA"; fi
if [ "$BROWSER" = "skip" ]; then echo "TODAS LAS BATERÍAS NODE OK (navegador real OMITIDO por SKIP_BROWSER=1)"; exit 0; fi
echo "TODAS LAS BATERÍAS OK (incluye navegador real)"
exit 0
