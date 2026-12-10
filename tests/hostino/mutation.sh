#!/bin/sh
# E9.1-C — Pruebas de mutación SOBRE COPIAS TEMPORALES del firmware (nunca se tocan las fuentes ni se publican los mutantes).
# Para cada mutante: se aplica un cambio, se compila el fuzz con oráculo y se exige que FALLE (el mutante "muere").
# uso: sh mutation.sh   (env: ARDUINOJSON, FW_DIR)
HERE=$(cd "$(dirname "$0")" && pwd); FW=${FW_DIR:-$HERE/../../firmware}; W=${MUT_DIR:-$(mktemp -d /tmp/plc-mut.XXXXXX)}
mkdir -p "$W"; killed=0; survived=0; total=0; : > "$W/summary.txt"
run_mutant() { # nombre archivo sed-expr [arranque-reloj]
  name=$1; file=$2; expr=$3; clk=$4; d="$W/$name"; rm -rf "$d"; mkdir -p "$d"; cp "$FW"/* "$d"/ 2>/dev/null
  cp "$d/$file" "$d/$file.orig"; sed -i "$expr" "$d/$file"
  if cmp -s "$d/$file" "$d/$file.orig"; then echo "$name: NO APLICADO (el patrón no existe) <- error de la prueba" | tee -a "$W/summary.txt"; survived=$((survived+1)); total=$((total+1)); return; fi
  rm -f "$d/$file.orig"; total=$((total+1))
  if ! SCADA_EN=1 FW_DIR="$d" BUILD_DIR="$W/b" "$HERE/build.sh" asan "$HERE/t_fuzz.cpp" -I"$HERE/src" >"$W/$name.build.log" 2>&1; then echo "$name: NO COMPILA (no cuenta como muerto)" | tee -a "$W/summary.txt"; survived=$((survived+1)); return; fi
  bin="$W/b/asan$(basename "$d")/t_fuzz"
  if "$bin" 7 60000 $clk >"$W/$name.run.log" 2>&1; then echo "$name: SOBREVIVE  <-- las pruebas NO lo detectan" | tee -a "$W/summary.txt"; survived=$((survived+1));
  else echo "$name: MUERTO ($(grep -c DIVERGENCIA "$W/$name.run.log") divergencias / sanitizer)" | tee -a "$W/summary.txt"; killed=$((killed+1)); fi
}
run_mutant M01_sin_rango_idx_cmd   scada_cmd.cpp 's/if (idx < 0 || idx >= SCADA_VCMD_COUNT || (val != 0 \&\& val != 1)) return SC_BAD_ARGS;/if (val != 0 \&\& val != 1) return SC_BAD_ARGS;/'
run_mutant M02_sin_expiracion_ttl  scada_cmd.cpp 's/if (s_bits\[i\] \&\& s_expiry\[i\] != 0 \&\& timeReached(now, s_expiry\[i\]))/if (0)/'
run_mutant M03_indice_vcmd_desplazado scada_cmd.cpp 's/s_bits\[idx\] = (uint8_t)val;/s_bits[(idx + 1) % SCADA_VCMD_COUNT] = (uint8_t)val;/'
run_mutant M04_sin_token_en_cmd    scada_cmd.cpp '0,/if (token == 0 || token != s_token) return SC_BAD_TOKEN;/! s/if (token == 0 || token != s_token) return SC_BAD_TOKEN;/;/'
run_mutant M05_sin_rango_vset      scada_cmd.cpp 's/if (val < s_vlim\[idx\]\[0\] || val > s_vlim\[idx\]\[1\]) return SC_RANGE;/;/'
run_mutant M06_reloj_64bit_sin_wrap scada_cmd.cpp 's/static bool timeReached(uint32_t now, uint32_t t) { return (int32_t)(now - t) >= 0; }/static bool timeReached(uint32_t now, uint32_t t) { return now >= t; }/' 4294667296
run_mutant M07_lease_nunca_vence   scada_cmd.cpp 's/if (s_armed \&\& timeReached(now, s_armUntil))/if (0)/'
run_mutant M08_vset_indice_desplazado scada_cmd.cpp 's/s_vset\[idx\] = val;/s_vset[(idx + 1) % SCADA_VSET_COUNT] = val;/'
run_mutant M09_stop_conserva_sesion plc_control.cpp '0,/scadaCmdEndSession();/s//scadaCmdClearAll();/'
run_mutant M10_dup_no_detectado    scada_cmd.cpp 's/if (s_recent\[k\] == cmdId) return SC_DUP;/if (0) return SC_DUP;/'
run_mutant M11_pin_siempre_valido  scada_cmd.cpp 's/if (strcmp(pin, want) != 0) {/if (0) {/'
run_mutant M12_ttl_sin_limites     scada_cmd.cpp 's/if (ttlMs != 0 \&\& (ttlMs < SCADA_TTL_MIN_MS || ttlMs > SCADA_TTL_MAX_MS)) return SC_BAD_ARGS;/;/'
echo "TOTAL=$total MUERTOS=$killed SOBREVIVEN/INVÁLIDOS=$survived" | tee -a "$W/summary.txt"; echo "resumen en $W/summary.txt"
