# Checklist de aceptación — E9.2 (marque tras la auditoría)

Requisito → dónde se verifica.
- [ ] Editor profesional: lienzo, zoom, paneo, rejilla, imán, guías, deshacer/rehacer → `t_e9_2_editor.py`
- [ ] Primitivas, widgets, capas, grupos, alinear/distribuir, rotar/redimensionar → `t_e9_2_editor.py`, `t_e9_2_model.js`
- [ ] Motor **universal** (sin lógica de máquinas) y ejemplos genéricos hechos con el editor → `examples/hmi/`, `build_examples.py`
- [ ] Componentes personalizados con parámetros, biblioteca, edición propagada → `t_e9_2_runtime.py` (D.*), `t_e9_2_model.js`
- [ ] Enlaces propiedad⇄expresión, evaluador seguro, calidad (sin ceros inventados) → `t_e9_2_expr.js`, `t_e9_2_bind.js`, `mutation_e9_2.sh`, `t_e9_2_runtime.py`
- [ ] Varias pantallas; modos Diseño / Vista previa / Operación; VCMD/VSET solo en Operación vía comandante → `t_e9_2_runtime.py` (C.*)
- [ ] TAGs de usuario validados, persistidos y re-registrados → `t_e9_2_runtime.py` (E.*)
- [ ] Táctil (toque, arrastre, pellizco, pulsación larga) → `t_e9_2_visual.py`
- [ ] Tema claro/oscuro, contraste ≥ 4,5:1, sin desborde horizontal 390–1440 → `t_e9_2_visual.py`; capturas en `docs/capturas_E9_2/`
- [ ] Sin Internet / sin fuentes externas / sin `innerHTML` en `scada.html` → pruebas E9.1 conservadas + revisión
- [ ] Un solo runtime; PIN 0000 ≠ seguridad; operación remota desactivada de fábrica; no es PLC de seguridad → `t_e9_page.js`, `t_e9_security.js`, textos
- [ ] Proyecto listo para GitHub / Arduino IDE 1.8.19, `firmware/data` generado (`node tools/build_web.js --check`) → `tests/verify_clean.sh`
- [ ] **No publicado en GitHub** (a la espera de esta auditoría)
- [ ] Limitaciones declaradas: ESP32 no compilado/validado; cppcheck, `-m32`, Arduino CLI [X]
- [ ] **Decidir** qué hacer con el presupuesto de tamaño de la web (4 baterías previas fallan; ver `Informe_tecnico_E9_2.md`)
