#!/bin/sh
# Compila el firmware COMPLETO (todos los .cpp + el .ino preprocesado) contra:
#   · las fuentes REALES de Arduino-ESP32 2.0.17 (WebServer, FS/VFS, WString, Print, Stream, IPAddress, WiFiClient.h, WiFiServer.h…)
#   · shims estrictos (include/ y src/) para lo que depende del SoC (GPIO/ADC/LEDC, FreeRTOS, WiFi, SPIFFS físico).
# NO es una compilación para ESP32 (otro compilador, otra arquitectura, otro libc, otros tamaños). Es una compilación de host con mocks.
# uso: build.sh VARIANTE TEST.cpp [flags extra]      VARIANTE: plain | asan | tsan | cov | strict
# env: ARDUINOJSON (ruta a ArduinoJson/src 6.x), FW_DIR (por defecto ../../firmware), NOPROTOS=1 (compila el .ino sin prototipos generados)
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
V=${1:-plain}; T=$2; shift; shift
FW=${FW_DIR:-"$HERE/../../firmware"}
AJ=${ARDUINOJSON:-"$HERE/../../../deps/ArduinoJson/src"}
[ -d "$AJ" ] || { echo "falta ARDUINOJSON (ArduinoJson 6.x /src)"; exit 2; }
VEN="$HERE/vendor/arduino-esp32-2.0.17"
B=${BUILD_DIR:-/tmp/hostino_build}/$V$(basename "$FW"); mkdir -p "$B"
# flags de la plataforma real (platform.txt 2.0.17): -std=gnu++11 -fexceptions -fno-rtti -Os (aquí -O1 para depurar con sanitizadores)
CXXSTD="-std=gnu++11 -fexceptions -fno-rtti"
OPT="-O1 -g"; SAN=""
case "$V" in
  asan)   SAN="-fsanitize=address,undefined -fno-sanitize=enum -fno-sanitize-recover=undefined -fno-omit-frame-pointer";;   # -fno-sanitize=enum: HTTP_ANY=(HTTPMethod)255 es de WebServer real (upstream, RequestHandlersImpl.h); no es un defecto del firmware. Resto de UBSan activo.
  tsan)   SAN="-fsanitize=thread"; OPT="-O1 -g";;
  strict) OPT="-O2 -g";;
  cov)    SAN="--coverage"; OPT="-O0 -g";;
esac
INC="-I $HERE/include -I $HERE/src -I $VEN/cores/esp32 -I $VEN/libraries/FS/src -I $VEN/libraries/WebServer/src -I $VEN/libraries/WiFi/src -I $FW -I $AJ -I $B"
DEFS="-DESP32 -DARDUINO=10819 -DARDUINO_ARCH_ESP32 -DARDUINO_RUNNING_CORE=${LOOP_CORE:-1} -DARDUINOJSON_ENABLE_ARDUINO_STRING=1 -DSCADA_COMMANDS_ENABLED=${SCADA_EN:-0}"
WARN=${WARN:--Wall -Wextra -Wno-unused-parameter -Wno-sign-compare}
CXX=${CXX:-g++}
$CXX --version >/dev/null
# .ino -> .cpp (como el arduino-builder)
python3 "$HERE/make_ino_cpp.py" "$FW/PLC_CORE_MDE.ino" "$B/PLC_CORE_MDE.ino.cpp" ${NOPROTOS:+--no-protos} >/dev/null
OBJS=""
cc1() { # archivo fuente, objeto, flags
  src=$1; obj=$2; shift; shift
  if [ ! -f "$obj" ] || [ "$src" -nt "$obj" ] || [ -n "$FORCE" ]; then
    case "$src" in
      *.c) gcc -c $OPT $SAN $INC $DEFS -w "$@" "$src" -o "$obj";;
      *)   $CXX -c $CXXSTD $OPT $SAN $INC $DEFS "$@" "$src" -o "$obj";;
    esac
  fi
}
# 1) fuentes REALES de Arduino-ESP32 (sin avisos: no son nuestro código)
for f in cores/esp32/WString.cpp cores/esp32/Print.cpp cores/esp32/Stream.cpp cores/esp32/IPAddress.cpp cores/esp32/MD5Builder.cpp cores/esp32/base64.cpp cores/esp32/stdlib_noniso.c cores/esp32/libb64/cencode.c cores/esp32/libb64/cdecode.c libraries/FS/src/FS.cpp libraries/FS/src/vfs_api.cpp libraries/WebServer/src/WebServer.cpp libraries/WebServer/src/Parsing.cpp libraries/WebServer/src/detail/mimetable.cpp; do
  [ -f "$VEN/$f" ] || continue; o="$B/v_$(echo $f | tr '/' '_').o"; cc1 "$VEN/$f" "$o" -w -fpermissive; OBJS="$OBJS $o"
done
# 2) shims de host
for f in "$HERE"/src/*.cpp; do o="$B/s_$(basename $f).o"; cc1 "$f" "$o" -w; OBJS="$OBJS $o"; done
# 3) firmware (AVISOS de nuestro código visibles)
for f in "$FW"/*.cpp; do o="$B/f_$(basename $f).o"; cc1 "$f" "$o" $WARN; OBJS="$OBJS $o"; done
# 4) prueba (incluye el .ino ya preprocesado para acceder a sus funciones static) + enlazado con --wrap de libc para inyección de fallos en SPIFFS
WRAP="-Wl,--wrap=fopen,--wrap=fwrite,--wrap=fflush,--wrap=fclose,--wrap=rename,--wrap=unlink"
OUT=${OUT:-"$B/$(basename "$T" .cpp)"}
$CXX $CXXSTD $OPT $SAN $INC $DEFS $WARN "$@" -I "$HERE" "$T" $OBJS $WRAP -lpthread $LDEXTRA -o "$OUT"
echo "$OUT"
