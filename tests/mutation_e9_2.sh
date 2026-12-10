#!/bin/sh
# E9.2 — mutación sencilla del evaluador, los enlaces y el modelo: cada mutante DEBE hacer fallar su batería (si sobrevive, la batería es débil).
# Uso: sh tests/mutation_e9_2.sh      (restaura siempre los archivos originales)
cd "$(dirname "$0")/.." || exit 2
LIVE=0; N=0
run() { # $1 archivo  $2 sed-expr  $3 batería  $4 nombre
  cp "$1" "$1.orig" || exit 2; sed -i "$2" "$1"
  if cmp -s "$1" "$1.orig"; then echo "MUTANTE $4: sin efecto (patrón no encontrado) -> REVISAR"; mv "$1.orig" "$1"; LIVE=$((LIVE+1)); N=$((N+1)); return; fi
  node "$3" >/dev/null 2>&1; rc=$?; mv "$1.orig" "$1"; N=$((N+1))
  if [ $rc -eq 0 ]; then echo "MUTANTE $4: SOBREVIVIÓ (la batería no lo detecta)"; LIVE=$((LIVE+1)); else echo "MUTANTE $4: muerto"; fi
}
run js/hmi/hmi_bind.js "s/if (v === null) { res.invalid = true; res.badProps\[b.prop\] = 1; return; }/if (v === null) { v = 0; }/" tests/t_e9_2_bind.js "M1 dato inválido se aplica como 0"
run js/hmi/hmi_bind.js "s/if (q === 'STALE' || q === 'UNCERTAIN') res.stale = true;//" tests/t_e9_2_bind.js "M2 STALE no se marca"
run js/hmi/hmi_bind.js "s/f = f < 0 ? 0 : f > 1 ? 1 : f;//" tests/t_e9_2_bind.js "M3 lineal sin saturación"
# M4 (lineal con i0==i1 sin guarda explícita) es un mutante EQUIVALENTE: limitNum() convierte el NaN resultante en «inválido». Se documenta, no se cuenta.
run js/hmi/hmi_bind.js "s/? Math.min(d\[2\], Math.max(d\[1\], v)) : v;/? v : v;/" tests/t_e9_2_bind.js "M5 sin acotar propiedades"
run js/hmi/hmi_model.js "s/@\[a-z\]\[a-z0-9\]{1,9}/@[a-z]{2,10}/" tests/t_e9_2_model.js "M6 token @panel2 rechazado"
run js/hmi/hmi_model.js "s/BAD_KEY\[d.name\] || //" tests/t_e9_2_model.js "M7 TAG llamado __proto__ aceptado"
run js/hmi/hmi_expr.js "s/name === '__proto__' || name === 'constructor' || name === 'prototype'/false/" tests/t_e9_2_expr.js "M8 identificadores peligrosos permitidos"
run js/hmi/hmi_expr.js "s/MAX_LEN = 240/MAX_LEN = 24000/" tests/t_e9_2_expr.js "M9 límite de longitud"
echo "mutantes: $N, sobrevivientes/sin efecto: $LIVE"
[ "$LIVE" -eq 0 ]
