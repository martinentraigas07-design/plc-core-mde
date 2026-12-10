#!/bin/sh
# Compila plc_tags.cpp REAL + tags_test.cpp con ASan+UBSan.   ARDUINOJSON=<ruta ArduinoJson/src> (6.x)
HERE=$(cd "$(dirname "$0")" && pwd); FW="$HERE/../../firmware"
AJ=${ARDUINOJSON:-"$HERE/../../../deps/ArduinoJson/src"}
OUT=${1:-tags_test}
g++ -std=c++17 -g -O1 -fsanitize=address,undefined -fno-sanitize-recover=undefined -DARDUINOJSON_ENABLE_ARDUINO_STRING=1 \
  -I "$HERE/shim" -I "$FW" -I "$AJ" "$HERE/tags_test.cpp" "$FW/plc_tags.cpp" -o "$HERE/$OUT"
