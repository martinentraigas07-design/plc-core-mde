#!/bin/sh
# E9.1-C — Análisis estático del firmware (solo NUESTRO código; las cabeceras de Arduino-ESP32/ArduinoJson van como -isystem).
# Herramientas: g++ (-Wall -Wextra -Wpedantic -Wconversion -Wsign-conversion -Wshadow -Wformat=2 -Warray-bounds -Wformat-overflow -Wformat-truncation -Wuninitialized, -fanalyzer),
#               clang++ (mismos avisos + --analyze), clang-tidy (bugprone-*, clang-analyzer-*, cert-*). cppcheck: NO disponible [X] (instalación denegada).
# uso: static_analysis.sh SALIDA_DIR
HERE=$(cd "$(dirname "$0")" && pwd); FW=${FW_DIR:-$HERE/../../firmware}; AJ=${ARDUINOJSON:?}; VEN=$HERE/vendor/arduino-esp32-2.0.17; O=${1:-/tmp/sa}; mkdir -p "$O"
B=${BUILD_DIR:-/tmp/hostino_build}/plain$(basename "$FW"); python3 "$HERE/make_ino_cpp.py" "$FW/PLC_CORE_MDE.ino" "$O/PLC_CORE_MDE.ino.cpp" >/dev/null
SYS="-isystem $HERE/include -isystem $HERE/src -isystem $VEN/cores/esp32 -isystem $VEN/libraries/FS/src -isystem $VEN/libraries/WebServer/src -isystem $VEN/libraries/WiFi/src -isystem $AJ"
DEFS="-DESP32 -DARDUINO=10819 -DARDUINO_ARCH_ESP32 -DARDUINO_RUNNING_CORE=1 -DARDUINOJSON_ENABLE_ARDUINO_STRING=1 -DSCADA_COMMANDS_ENABLED=${SCADA_EN:-1}"
STD="-std=gnu++11 -fexceptions -fno-rtti"
W="-Wall -Wextra -Wpedantic -Wconversion -Wsign-conversion -Wshadow -Wformat=2 -Warray-bounds -Wformat-overflow -Wformat-truncation -Wuninitialized -Wcast-qual -Wnull-dereference"
FILES="$(ls $FW/*.cpp) $O/PLC_CORE_MDE.ino.cpp"
for f in $FILES; do n=$(basename $f); g++ -c -O2 $STD $W $SYS -I$FW $DEFS $f -o /dev/null 2>>"$O/gcc.log"; done
for f in $FILES; do clang++ -c -O2 $STD $W -Wno-gnu-zero-variadic-macro-arguments $SYS -I$FW $DEFS $f -o /dev/null 2>>"$O/clang.log"; done
for f in $FILES; do g++ -c -O2 $STD -fanalyzer $SYS -I$FW $DEFS $f -o /dev/null 2>>"$O/analyzer.log"; done
for f in $FILES; do clang++ --analyze -Xclang -analyzer-output=text $STD $SYS -I$FW $DEFS $f -o /dev/null 2>>"$O/clang_analyze.log"; done
for f in $FILES; do clang-tidy -quiet -checks='-*,bugprone-*,-bugprone-easily-swappable-parameters,clang-analyzer-*,cert-*,-cert-err58-cpp' $f -- $STD $SYS -I$FW $DEFS 2>>"$O/tidy.err" >>"$O/tidy.log"; done
for l in gcc clang analyzer clang_analyze tidy; do printf "%s: %s avisos\n" $l "$(grep -c 'warning:' $O/$l.log 2>/dev/null)"; done
