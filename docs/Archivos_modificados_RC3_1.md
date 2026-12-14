# Archivos modificados respecto a E10 RC3 FINAL (6.10.0-rc.3 → 6.10.0-rc.3.1)

**Código de producto:** `simulador.html`, `hmi.html`, `hmi.css`, `js/hmi/hmi_app.js`, `js/hmi/hmi_editor.js`, `js/hmi/hmi_ui.js`, `editor.js`, `program.html`, `ladder.html`, `simulator/plc_sim_scan.js`, `simulator/plc_sim_scada.js` (versión), `js/ui/version.js`, `firmware/scada_api.cpp` (solo cadena de versión), `tools/build_integral_examples.js` (conserva posiciones de los ejemplos publicados).
**Generados:** `firmware/data/*.gz` de las páginas anteriores y `build_info.json` (por `tools/build_web.js`).
**Documentación:** `CHANGELOG.md`, `README.md`, `SECURITY.md`, `THIRD_PARTY_NOTICES.md`, `VERSION`, `about.html`, `index.html`, `portal.html`, `manual.html`, `docs/Guia_Raspberry_HMI_E10_RC3.md`, nuevos `docs/Guia_recorrido_proyecto_nuevo_RC3_1.md`, `docs/Informe_tecnico_E10_RC3_1_FINAL.md`, este archivo.
**Pruebas:** nuevos `tests/browser/t_e10_rc3_1_ui.py`, `t_e10_rc3_1_e2e_new_project.py`, `e2e_common.py`; modificados `t_e10_rc3_s2_ui.py` (H1 corregida), `t_e10_public_entry.py` (la barra del contenedor ya no está en la HMI), `tests/run_all.sh`, `tests/t_e10_s2_version.js`.
**Evidencia/ejemplos nuevos:** `docs/capturas_RC3_1/`, `examples/nuevos_RC3_1/`.
**Sin cambios:** runtime, compiladores, IR, GPIO, Modbus, particiones, PWM, autenticación, persistencia, STOP, formatos, ejemplos publicados (integrales y básicos).
**Añadidos tras la regresión:** `tools/make_examples.js` (desactiva la cascada para reproducir ejemplos), `simulador.html` (`openModel`), `tests/browser/t_e9_2_runtime.py` y `tests/browser/t_e10_s2_sim_hmi.py` (adaptados a la barra única / marca de confirmación).
