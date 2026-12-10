# Checklist E9.4

**Estado: completa en host; firmware PENDIENTE DE COMPILACIÓN Y VALIDACIÓN EN ESP32 FÍSICO.**

| # | Requisito | Dónde se verifica | Estado |
|---|---|---|---|
| 1 | Pruebas que reproducen los problemas previos antes de corregir | `evidencia_E9_4_antes.log` (4/16) | [V] |
| 2 | Historiador sin Web Locks | `t_e9_4_prev`, `t_e9_4_coord` | [V] |
| 3 | Reloj monotónico vs civil | `t_e9_4_prev`, `t_e9_4_diag` K | [V] |
| 4 | Retención | `t_e9_4_prev` | [V] |
| 5 | Alarmas restauradas | `t_e9_4_prev`, `t_e9_4_coord` | [V] |
| 6 | No se reconstruyó el supervisor | revisión del diff / baterías E9.3 verdes | [V] |
| 7 | Motor offline, determinista, sin modelos/APIs/Internet | `t_e9_4_diag` W, visual I | [V] |
| 8 | Integra TAGs, enlace, calidad, IR, alarmas, historial | `t_e9_4_diag`, `t_e9_4_visual` | [V] |
| 9 | No duplica runtime ni historiador | inspección de `scada_sup.js` | [P] |
| 10 | Diagnósticos de sistema/comunicaciones, lógica y proceso | `t_e9_4_diag` S, G, F | [V] |
| 11 | Campos: id, título, categoría, severidad, estado, regla, TAGs, evidencia, tiempos, esperado/detectado, causas, verificaciones, manual | `t_e9_4_diag` D, UI | [V] |
| 12 | Observado/inferencia/hipótesis/insuficiente; sin % de confianza; sin culpar componentes | `t_e9_4_visual` A/B | [V] |
| 13 | Editor visual sin JS/eval, valida tamaño/profundidad/complejidad | `t_e9_4_diag` V, `t_e9_4_visual` | [V] |
| 14 | Importar/exportar, habilitar/deshabilitar | `t_e9_4_diag` H, browser E | [V] |
| 15 | Importación hostil (proto, tamaño, duplicados) | `t_e9_4_diag` H | [V] |
| 16 | Base de conocimiento versionada con referencias verificables | `t_e9_4_kb` 9/9 | [V] |
| 17 | UI en «Diagnóstico y TAGs», temas claro/oscuro, contraste ≥ 4,5 | `t_e9_4_visual` | [V] |
| 18 | Widget HMI | `t_e9_4_hmi` 10/10 | [V] |
| 19 | Cero escrituras al PLC; sin run/stop/reload | `t_e9_4_visual` I1, `t_e9_security` | [V] |
| 20 | Ejemplos: tanque+bomba, portón, cinta, semáforo, comunicaciones | `t_e9_4_diag` F | [V] |
| 21 | Límites acotados y documentados | `t_e9_4_diag` E | [V] |
| 22 | Retardos, relojes, falsos positivos, recuperación, persistencia | `t_e9_4_diag` T, K, F, P | [V] |
| 23 | Estrés y mutación | `t_e9_4_diag` E, M | [V] |
| 24 | Navegador real, offline, pestaña lectora | `t_e9_4_visual` | [V] |
| 25 | Baterías anteriores conservadas; `verify_clean.sh` | `resultados_E9_4.log` | [V] (ver log) |
| 26 | Sin cambios de particiones; SPIFFS | `check_partitions.js` | [V] |
| 27 | Documentación en español (7 docs + log + SHA-256 + capturas) | este ZIP | [V] |
| 28 | Compilación/validación en ESP32 físico | — | [X] pendiente |
| 29 | No publicado en GitHub; detenerse antes de E9.5 | — | cumplido |
