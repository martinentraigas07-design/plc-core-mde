# Checklist E9.5 — Persistencia, portabilidad integral y simulación de procesos

**Estado: completa en host; firmware PENDIENTE DE COMPILACIÓN Y VALIDACIÓN EN ESP32 FÍSICO.** Evidencia: [V] verificado en host · [P] por diseño/inspección · [E] medido en hardware (**ninguno**) · [X] no aplicable.

| # | Requisito | Dónde se verifica | Estado |
|---|---|---|---|
| 1 | §2 Tokens de propiedad (fencing) en IndexedDB; pestaña dormida no escribe | `t_e9_5_fence` (28), navegador `t_e9_5_fence` (14, IndexedDB real) | [V] |
| 2 | A: persistencia HMI/SCADA en ESP32 (activa + anterior, CRC-32, recuperación, restauración como versión nueva) | hostino `t_proj` (89, WebServer real, ASan), `t_e9_5_proj` (31) | [V] |
| 3 | Guardar proyecto NO ejecuta comandos de planta; no toca salidas/VS/VC/RUN-STOP | `t_proj` (sin efectos), `t_e9_5_proj_ui` | [V] |
| 4 | Permisos explícitos de edición/escritura; `X-PLC-Action` y PIN 0000 no son seguridad (documentado); comandos remotos NO se habilitan solos (`SCADA_COMMANDS_ENABLED 0`) | `t_proj`, `Arquitectura_persistencia_SCADA_E9.md` §4 | [V]/[P] |
| 5 | Transferencia por fragmentos acotados, sin cargar el proyecto en RAM; límites; reserva de espacio | `t_proj`, hostino memoria | [V] |
| 6 | Concurrencia optimista (409 con versión actual); confirmación antes de sobrescribir/restaurar | `t_proj`, `t_e9_5_proj_ui` | [V] |
| 7 | UI del navegador: local vs PLC vs exportado, confirmación en línea, mensajes en español | `t_e9_5_proj_ui` (24) + capturas | [V] |
| 8 | B: formato integral documentado **antes** de implementar | `Formato_proyecto_integral_E9.md` (anterior al código) | [P] |
| 9 | Importador: excluye contraseñas/PIN/tokens/estado de comandos/runtime/historiales | `t_e9_5_integral` I4–I5, `t_e9_5_examples` E1c | [V] |
| 10 | Importador: valida, migra, vista previa, saneado de imágenes/SVG, sin eval, transaccional, sin guardado automático al PLC | `t_e9_5_integral` (58), `t_e9_5_integral_ui` (17) | [V] |
| 11 | Import/guardado no modifican salidas ni consignas | `t_e9_5_integral_ui` (sin POST), `t_e9_5_process_ui` P23 | [V] |
| 12 | Importación hostil (JSON inválido, versión futura, `__proto__`, anidamiento, > 1 MiB, integridad) | `t_e9_5_integral` H, `t_e9_5_integral_ui` B9–B11 | [V] |
| 13 | C: motor de simulación **solo** en el simulador web; ausente de firmware y de `firmware/data` | `t_e9_5_stress` S1–S4, `build_web.js --check` | [V] |
| 14 | Un solo runtime; orden leer entradas→scan→salidas→modelo→sensores→próximo scan→TAGs/HMI/alarmas/tendencias/diagnóstico | `t_e9_5_process` C, `t_e9_5_stress` S9 | [V] |
| 15 | Determinista (paso fijo 10 ms); independiente de la frecuencia de repintado; velocidad N× equivalente | `t_e9_5_process`, `t_e9_5_examples` E7, navegador P11 | [V] |
| 16 | Primitivas (integrador, lag, rampa, retardo, calc, histéresis, ruido con semilla) | `t_e9_5_process` | [V] |
| 17 | Editor de modelos sin JS, evaluador seguro reutilizado (HmiExpr), límites | `t_e9_5_process` V (hostil), `t_e9_5_stress` Z (600 mutantes), navegador P15–P16 | [V] |
| 18 | Iniciar/pausar/reanudar/reiniciar/paso/velocidad/restablecer | navegador P7–P11 | [V] |
| 19 | Propiedad de entradas y origen visual; panel manual bloqueado | `t_e9_5_process`, navegador P2b, P4, P5, P17 | [V] |
| 20 | Fallas simuladas distinguidas de las reales (aviso y etiqueta) | navegador P12–P14, capturas | [V] |
| 21 | El motor nunca escribe salidas del PLC | `t_e9_5_process`, `t_e9_5_stress` S8, `t_e9_5_examples` E7b, navegador P3 | [V] |
| 22 | Errores numéricos: se conserva el valor y el motor se detiene a los 3 pasos | `t_e9_5_stress` T5, `t_e9_5_process` | [V] |
| 23 | D: cinco ejemplos integrales (tanque, portón, cinta, semáforo, máquina personalizada) con PLC+HMI+alarmas+tendencias+diagnóstico+modelo | `t_e9_5_examples` (87) | [V] |
| 24 | Diagnóstico desde señales observadas únicamente; caso portón con motor bloqueado | `t_e9_5_examples` E3g–E3j, E6b–E6d | [V] |
| 25 | Ejemplos reproducibles byte a byte | `tools/build_integral_examples.js --check` | [V] |
| 26 | Almacenamiento: particiones/SPIFFS sin cambios, sin LittleFS, GZIP, presupuesto cuantificado | `Informe_memoria_almacenamiento_E9_5.md`, `check_partitions.js`, `storage_budget.js` | [V]/[P] |
| 27 | Páginas SCADA: sin `innerHTML =`, sin `/plc/run|stop|reload`, sin fuentes externas, nombres SPIFFS planos ≤ 30 | `t_e9_5_stress` S5, `t_e9_security`, `t_e9_part` | [V] |
| 28 | Pruebas anteriores conservadas y en verde (63+ baterías Node, hostino, navegador) | `resultados_E9_5.log` | [V] |
| 29 | hostino repetido por los cambios de firmware | `resultados_E9_5.log` (hostino) | [V] |
| 30 | `verify_clean.sh` desde extracción limpia | `resultados_E9_5.log` | [V] |
| 31 | Capturas reales (Chromium) de la UI nueva | `docs/capturas_E9_5/` (13 PNG) | [V] |
| 32 | Compilación Arduino IDE 1.8.19 y prueba en ESP32 físico | — | **[E] PENDIENTE** |
| 33 | NO publicado en GitHub | — | [X] |
