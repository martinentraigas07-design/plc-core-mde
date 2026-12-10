#!/bin/sh
# Regenera tests/baseline/E8_protegidos_sha256.txt desde un clon del repositorio E8 (commit b11a80f).
# uso: tools/make_baseline_manifest.sh /ruta/al/clon > tests/baseline/E8_protegidos_sha256.txt
cd "$1" || exit 2
echo "# SHA-256 de archivos de la línea base E8 (commit b11a80f, 6.3.0-rc.1) que E9 NO debe modificar:"
echo "# mapeo de pines/E/S, estado, almacenamiento, Modbus, servidor web, ejemplos .plc, hardware, Drawflow."
echo "# Se regenera con tools/make_baseline_manifest.sh"
{ for f in firmware/plc_io.cpp firmware/plc_io.h firmware/plc_state.cpp firmware/plc_state.h firmware/storage.cpp firmware/storage.h firmware/plc_modbus.cpp firmware/plc_modbus.h firmware/web_server.cpp firmware/web_server.h firmware/plc_control.h examples/Control_Tanque_FBD.plc examples/Control_Tanque_Ladder.plc drawflow.min.js drawflow.min.css; do echo "$f"; done
  git ls-tree -r --name-only b11a80f hardware; } | while IFS= read -r f; do
  printf '%s  %s\n' "$(git show "b11a80f:$f" | sha256sum | cut -d' ' -f1)" "$f"
done
