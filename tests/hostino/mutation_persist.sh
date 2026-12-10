#!/bin/sh
# E9.1-C — Mutantes de persistencia y JSON (copias temporales). Cada mutante debe FALLAR en t_persist_fault.
HERE=$(cd "$(dirname "$0")" && pwd); FW=${FW_DIR:-$HERE/../../firmware}; W=${MUT_DIR:-$(mktemp -d /tmp/plc-mutp.XXXXXX)}; mkdir -p "$W"; k=0; s=0; t=0
m() { name=$1; file=$2; expr=$3; tst=${4:-t_persist_fault}; xf=$5; d="$W/$name"; rm -rf "$d"; mkdir -p "$d"; cp "$FW"/* "$d"/ 2>/dev/null; cp "$d/$file" "$d/o"; sed -i "$expr" "$d/$file"
  if cmp -s "$d/$file" "$d/o"; then echo "$name: NO APLICADO"; s=$((s+1)); t=$((t+1)); return; fi; rm "$d/o"; t=$((t+1))
  SCADA_EN=0 FW_DIR="$d" BUILD_DIR="$W/b" "$HERE/build.sh" asan "$HERE/$tst.cpp" -I"$HERE/src" $xf >"$W/$name.b" 2>&1 || { echo "$name: NO COMPILA"; s=$((s+1)); return; }
  if "$W/b/asan$(basename "$d")/$tst" >"$W/$name.r" 2>&1; then echo "$name: SOBREVIVE <-- no detectado"; s=$((s+1)); else echo "$name: MUERTO"; k=$((k+1)); fi; }
m P01_sin_respaldo_bak       plc_tags.cpp 's/if (!SPIFFS.rename(F_JSON, F_BAK))/SPIFFS.remove(F_JSON); if (0)/'
m P02_sin_verificar_tamano   plc_tags.cpp 's/if (sz != fs.total)/if (0)/'
m P03_no_borra_tmp_si_error  plc_tags.cpp 's/if (!ok || fs.fail) { SPIFFS.remove(F_TMP);/if (!ok || fs.fail) {/'
m P04_carga_sin_bak          plc_tags.cpp 's/if (tryApply(F_BAK))/if (0)/'
m P05_sin_tope_48k           plc_tags.cpp 's/if (sz > TAGS_JSON_MAX_IN)/if (0)/' t_oom "-Wl,--wrap=malloc,--wrap=calloc,--wrap=realloc"   # E9.1-D: lo mata la medición de la mayor asignación (t_oom)
m P06_sin_chequeo_NUL        plc_tags.cpp 's/if (strlen(b) != sz)/if (0)/'
m P07_sin_restaurar_en_rename_fallido plc_tags.cpp 's/if (SPIFFS.exists(F_BAK)) SPIFFS.rename(F_BAK, F_JSON);/;/'
echo "TOTAL=$t MUERTOS=$k SOBREVIVEN/INVÁLIDOS=$s"
