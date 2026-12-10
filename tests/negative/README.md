# Pruebas NEGATIVAS de la infraestructura de pruebas (E9.1-B)

Una prueba que nunca puede fallar no prueba nada. Aquí hay material para demostrar que la infraestructura **sí detecta** defectos conocidos:

- `E9_1_original/`: el `plc_tags.cpp`/`.h` entregados en E9.1 (con el desborde de `snprintf` en `tagsToJSON`) y el *probe* que lo dispara.
  `t_e9_meta.js` lo compila con ASan y exige que ASan lo detecte. **No forma parte del firmware**: es evidencia congelada.
- Mutantes: `t_e9_meta.js` copia `firmware/` y `simulator/` a un directorio temporal, les introduce un defecto semántico y exige que la
  comparación firmware (C++ real) == simulador (JS real) lo detecte. Los originales nunca se modifican.
- Baterías sintéticas (vacía, caída tras PASS, con FAIL y salida 0, colgada) para `lib/run_battery.js`.
- Entorno: `run_all.sh --prep-only` debe devolver 2 si `ARDUINOJSON` apunta a un lugar inválido; falta de corpus debe fallar, no omitirse.
