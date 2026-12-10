# Checklist de aceptación E9.3
| # | Requisito | Dónde se verifica | Estado |
|---|---|---|---|
| 0a | `--check` distingue metadatos de entorno de contenido | `t_e9_3_build` | [V] |
| 0b | `Accept-Encoding` completo (comodín, q, sin parciales) | `hostino/t_gzip` | [V] |
| 0c | Enlace / scan / datos separados | `t_e9_3_sup` A | [V] |
| 1–3 | Motor, ciclo de vida, prioridades, límites, histéresis, retardos | `t_e9_3_alarm` | [V] |
| 4 | Registro de eventos | `t_e9_3_alarm`, `t_e9_3_sup` D | [V] |
| 5 | Tendencias multivariable | `t_e9_3_sup` E, `t_e9_3_visual` | [V] |
| 6–7 | Históricos con marcas temporales y calidad | `t_e9_3_hist`, `t_e9_3_sup` F | [V] |
| 8 | CSV (RFC 4180, fórmulas neutralizadas, vacíos ≠ 0) | `t_e9_3_hist` X, `t_e9_3_sup` | [V] |
| 9 | Integración con editor HMI | `t_e9_3_model`, `t_e9_3_sup` K | [V] |
| 10 | Almacenamiento acotado (IndexedDB, retención, cuota) | `t_e9_3_stress`, `t_e9_3_sup` G/H | [V] |
| 11 | Indicador global de alarmas | `t_e9_3_sup` A/K, `t_e9_3_visual` | [V] |
| 12 | Pruebas funcionales, visuales, estrés, regresión | `tests/run_all.sh` | [V] host |
| – | Adquisición del navegador ≠ del PLC (rotulado en UI y docs) | UI `#sup-acq`, guías | [V]/[P] |
| – | Sin SPIFFS para escrituras continuas | arquitectura | [P] |
| – | Presupuesto y GZIP mantenidos | `t_e9_2b_gzip`, `storage_budget` | [V]/[E] |
| – | Compilación y prueba en ESP32 físico | — | **PENDIENTE** |
