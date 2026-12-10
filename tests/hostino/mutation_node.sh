#!/bin/sh
# E9.1-C — Mutantes que se detectan con baterías Node (equivalencia FW↔SIM y TAGs). Copia temporal COMPLETA del proyecto; el original no se toca.
# uso: ARDUINOJSON=... sh mutation_node.sh   (SKIP_BROWSER implícito: solo baterías Node concretas)
HERE=$(cd "$(dirname "$0")" && pwd); ROOT=$(cd "$HERE/../.." && pwd); W=${MUT_DIR:-$(mktemp -d /tmp/plc-mutn.XXXXXX)}; k=0; s=0; t=0
mut() { name=$1; file=$2; expr=$3; bat=$4; d="$W/$name"; rm -rf "$d"; mkdir -p "$d"; (cd "$ROOT" && tar --exclude=node_modules --exclude=.git -cf - .) | (cd "$d" && tar xf -); ln -s "$ROOT/tests/node_modules" "$d/tests/node_modules"
  rm -f "$d/tests/hostfw/fwhost" "$d/tests/hostfw/fwhost_dis" "$d/tests/hostfw/fwhost_smallcap" "$d/tests/hostfw/tags_test"
  cp "$d/$file" "$d/o"; sed -i "$expr" "$d/$file"; if cmp -s "$d/$file" "$d/o"; then echo "$name: NO APLICADO"; s=$((s+1)); t=$((t+1)); return; fi; rm "$d/o"; t=$((t+1))
  (cd "$d/tests" && sh hostfw/build.sh fwhost && SCADA_EN=0 sh hostfw/build.sh fwhost_dis && sh hostfw/build_tags.sh) >"$W/$name.build.log" 2>&1 || { echo "$name: NO COMPILA (no cuenta como muerto)"; s=$((s+1)); return; }
  # las baterías imprimen "FAIL ..." y su veredicto; run_all.sh las interpreta. Aquí: muerto si sale != 0 o imprime alguna línea FAIL.
  if (cd "$d/tests" && REPO="$d" PLC_TEST_TMP="$W/tmp_$name" sh -c "mkdir -p $W/tmp_$name; node $bat" >"$W/$name.log" 2>&1) && ! grep -q "^FAIL" "$W/$name.log"; then echo "$name: SOBREVIVE <-- no detectado ($bat)"; s=$((s+1)); else echo "$name: MUERTO ($bat)"; k=$((k+1)); fi; }
mut N01_cmp_mayor_a_mayor_igual firmware/plc_runtime.cpp 's/if      (op == ">")  n.state = (val1 >  val2);/if      (op == ">")  n.state = (val1 >= val2);/' t_e9_1c_equiv.js
mut N02_cmp_menor_invertido     firmware/plc_runtime.cpp 's/else if (op == "<")  n.state = (val1 <  val2);/else if (op == "<")  n.state = (val1 >  val2);/' t_e9_1c_equiv.js
mut N03_json_sin_escape_nl      firmware/plc_tags.cpp "s/else if (c == '\\\\n') jwRaw(w, \"\\\\\\\\n\");/else if (0) {}/" t_e9_tags.js
mut N04_json_sin_escape_comilla firmware/plc_tags.cpp "s/if (c == '\"') jwRaw(w, \"\\\\\\\\\\\\\"\");/if (0) {}/" t_e9_tags.js
mut N05_vcmd_indice_runtime     firmware/plc_runtime.cpp 's/\*phys = v - 1; return NT_VCMD;/*phys = v; return NT_VCMD;/' t_e9_vcmd.js
mut N06_cmp_igualdad_invertida   firmware/plc_runtime.cpp 's/else if (op == "==") n.state = (val1 == val2);/else if (op == "==") n.state = (val1 != val2);/' t_e9_1c_equiv.js
mut N07_sim_endSession_no_cierra simulator/plc_sim_scada.js 's/function endSession() { armed = false; token = 0; recent = \[\]; clearAll(); }/function endSession() { clearAll(); }/' t_e9_1c_equiv.js
echo "TOTAL=$t MUERTOS=$k SOBREVIVEN/INVÁLIDOS=$s"
