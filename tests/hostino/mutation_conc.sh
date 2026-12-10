#!/bin/sh
# E9.1-C — Mutantes de concurrencia/orden (copias temporales): sin mutex en el handler POST; STOP sin esperar el scan; scan sin guarda en FASE 4.
HERE=$(cd "$(dirname "$0")" && pwd); FW=${FW_DIR:-$HERE/../../firmware}; W=${MUT_DIR:-$(mktemp -d /tmp/plc-mutc.XXXXXX)}; mkdir -p "$W"; k=0; s=0; t=0
m() { name=$1; file=$2; test=$3; py=$4; d="$W/$name"; rm -rf "$d"; mkdir -p "$d"; cp "$FW"/*.* "$d"/ 2>/dev/null; cp "$d/$file" "$d/o"
  python3 - "$d/$file" "$py" <<'PY'
import sys; p=sys.argv[1]; s=open(p).read(); a,b=sys.argv[2].split('=>',1); a=a.encode().decode('unicode_escape'); b=b.encode().decode('unicode_escape')
sys.exit(0 if a in s and not open(p,'w').write(s.replace(a,b,1)) is None else 3)
PY
  if [ $? -ne 0 ] || cmp -s "$d/$file" "$d/o"; then echo "$name: NO APLICADO"; s=$((s+1)); t=$((t+1)); return; fi; rm "$d/o"; t=$((t+1))
  SCADA_EN=1 FW_DIR="$d" BUILD_DIR="$W/b" "$HERE/build.sh" asan "$HERE/$test.cpp" -I"$HERE/src" >"$W/$name.b" 2>&1 || { echo "$name: NO COMPILA"; s=$((s+1)); return; }
  if "$W/b/asan$(basename "$d")/$test" >"$W/$name.r" 2>&1; then echo "$name: SOBREVIVE <-- no detectado"; s=$((s+1)); else echo "$name: MUERTO ($test)"; k=$((k+1)); fi; }
m C01_post_sin_mutex      PLC_CORE_MDE.ino t_conc       'if (xSemaphoreTake(plcMutex, pdMS_TO_TICKS(50)) != pdTRUE) { scadaSend(503, "{\\"ok\\":0,\\"res\\":\\"busy\\"}"); return; }\n    int code = fn(=>int code = fn('
m C02_stop_sin_guarda_fase4 plc_runtime.cpp t_stop_race 'if (plcModeGet() == PLC_RUN)\n    for (int i = 0; i < nodeCount; i++)\n    {\n        if (nodes[i].type == NT_OUTPUT)=>for (int i = 0; i < nodeCount; i++)\n    {\n        if (nodes[i].type == NT_OUTPUT)'
echo "TOTAL=$t MUERTOS=$k SOBREVIVEN/INVÁLIDOS=$s"
