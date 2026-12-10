# Informe técnico E9.4 — Motor experto de diagnóstico inteligente offline

**Estado:** E9.4 completa en host. **Firmware PENDIENTE DE COMPILACIÓN Y VALIDACIÓN EN ESP32 FÍSICO.** No publicado en GitHub. Versión `6.7.0-e9.4`. E9.3 (`6.6.0-e9.3`) se conserva intacta. Se detiene aquí para auditoría antes de E9.5.
Clases de evidencia: [V] verificado en host · [P] por inspección · [E] estimado · [X] no verificado.

## 1. Correcciones previas (§2): hallazgo → prueba → corrección
Las pruebas se escribieron **antes** de corregir y se ejecutaron contra el código E9.3: 4 PASS / 16 FAIL (`docs/evidencia_E9_4_antes.log`). Tras las correcciones: 25/25 (`tests/t_e9_4_prev.js`) y 13/13 en navegador (`tests/browser/t_e9_4_coord.py`) [V]. No se reconstruyó el motor de supervisión.

| Hallazgo | Prueba (antes FAIL) | Corrección |
|---|---|---|
| Historiador dependía de Web Locks para la concurrencia entre pestañas | R1, R2, B5–B7 | Coordinación por arrendamiento (lease) con adopción y reparto explícito; sin Web Locks |
| Reloj: retardos mezclaban tiempo civil y monotónico (saltos del reloj alteraban retardos) | K1, K3, K4, K6 | Separación monotónico (retardos) / civil (marcas); contador de saltos; mono no retrocede |
| Retención del historial | L1, S1 | Retención por tiempo/cantidad aplicada de forma acotada; estadísticas verificables |
| Alarmas restauradas tras recarga se reconocían o reactivaban de forma engañosa | A1–A4, A6 | Política explícita: no se restauran como activas; se adopta el reconocimiento (`adoptAck`) y se marca origen desconocido |

## 2. Qué se construyó
- **Motor** `scada_diag.js` (reglas `cond`, `noResponse`, `noChange`, `recurrence`, `sequence`; lógica de 3 valores; 8 reglas de sistema; análisis estático del IR con 6 detectores).
- **Base de conocimiento** `scada_diag_kb.js` (23 entradas, referencias verificadas contra el manual y los documentos).
- **Interfaz** `scada_diag_ui.js` en «Diagnóstico y TAGs» (temas claro/oscuro) y **widget HMI** `diaglist`.
- **Integración** en `scada_sup.js`; cinco **ejemplos** en `examples/diagnostico/`.
Arquitectura: `Arquitectura_motor_diagnostico_E9.md`. Formato: `Formato_reglas_diagnostico_E9.md`. KB: `Base_conocimiento_diagnostico_E9.md`. Uso: `Guia_usuario_diagnostico_E9.md`.

## 3. Cumplimiento de restricciones
- **Offline y determinista**: sin Ollama, modelos, APIs, nube ni Internet; sin `eval`/`Function` (reutiliza `HmiExpr`) [V W-block, I2].
- **Solo supervisión**: en la prueba de navegador se instrumentaron `ScadaSim`: **0 escrituras** y 0 lecturas fuera de las permitidas durante toda la sesión [V `t_e9_4_visual`].
- **Sin porcentajes de confianza**; separación observado/inferencia/hipótesis/insuficiente; nunca se afirma un componente defectuoso [V].
- Sin `innerHTML =` ni referencias a `/plc/run|stop|reload` en scada.html y js/scada [V `t_e9_security`].

## 4. Resultados de pruebas
| Batería | Resultado |
|---|---|
| `t_e9_4_prev` | 25/25 |
| `t_e9_4_diag` (V, Q, D/K, T, S, F, P, H, G, W, E, M) | 186/186 |
| `t_e9_4_kb` | 9/9 |
| `t_e9_4_hmi` | 10/10 |
| `browser/t_e9_4_coord` | 13/13 |
| `browser/t_e9_4_visual` (offline, temas, lectora, sin escrituras) | 51/51 |
| Mutación | 18 mutantes: todos detectados (M0 = original pasa) |
Baterías anteriores (E1–E9.3) sin regresión; ver `resultados_E9_4.log` y el resultado de `verify_clean.sh` desde una extracción limpia. Pruebas de mutación: tres mutantes inicialmente no detectados (M4, M11, M17) motivaron pruebas adicionales.

Errores propios corregidos durante el desarrollo (en las pruebas, no debilitadas): duración insuficiente en una prueba de secuencia, primera observación no es flanco, ritmo del simulador que producía un falso positivo, truncamiento que ocultaba un hallazgo importante (se añadió priorización), pulso de salto de reloj perdido por el limitador de frecuencia.

## 5. Mediciones y almacenamiento
- Evaluación: ≈ 0,2 ms medio, 4–6 ms máximo (48 reglas complejas × 200 TAGs) [V host]. Estado persistido ≈ 21 kB; reglas ≈ 26 kB.
- Archivos nuevos: scada_diag.js 48 962 B; scada_diag_kb.js 8 559 B; scada_diag_ui.js 30 372 B.
- Distribuido en `firmware/data`: 46 archivos, 436 912 B; estimación SPIFFS 473 856 B = 20,7 % de la partición E9. Libre sin asignar: 63 744 B (antes 102 400 B). **Particiones sin modificar** (`check_partitions.js` OK) [V].

## 6. Pendiente
Ver `Limitaciones_y_pendientes_E9_4.md` y `Checklist_E9_4.md`.
