#!/bin/sh
# Verificación de reproducibilidad desde cero: extrae el ZIP en un directorio vacío y ejecuta las comprobaciones.
# uso:  ARDUINOJSON=/ruta/ArduinoJson/src sh tests/verify_clean.sh /ruta/PLC-CORE-MDE_E9_1C_FIRMWARE_VALIDATED.zip [directorio_destino_vacío]
# Requisitos: unzip, node (>=18) + npm, g++ (C++17), ArduinoJson 6.x; para el navegador real: python3 + playwright + Chromium
# (si no hay, defina SKIP_BROWSER=1 y el resultado dirá explícitamente que el navegador real se OMITIÓ).
set -e
ZIP="$1"; DST="${2:-$(mktemp -d)}"
[ -f "$ZIP" ] || { echo "uso: $0 archivo.zip [directorio_vacío]"; exit 2; }
[ -n "$ARDUINOJSON" ] || { echo "Defina ARDUINOJSON=/ruta/a/ArduinoJson/src (6.x)"; exit 2; }
[ -z "$(ls -A "$DST" 2>/dev/null)" ] || { echo "El destino debe estar vacío: $DST"; exit 2; }
unzip -q "$ZIP" -d "$DST"
R=$(find "$DST" -maxdepth 2 -name VERSION -exec dirname {} \; | head -1)
cd "$R"
echo "== proyecto: $R ($(cat VERSION))"
node tools/build_web.js >/dev/null
node tools/build_web.js --check
node tools/check_partitions.js
( cd tests && npm ci --no-audit --no-fund >/dev/null )
sh tests/run_all.sh
