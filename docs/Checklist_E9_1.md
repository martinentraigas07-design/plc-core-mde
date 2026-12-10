# Checklist E9.1-B

Evidencia: [V] verificado · [P] parcial · [E] estimado · [X] no verificado. Marcado `[x]` = cumplido con la evidencia indicada; `[ ]` = pendiente.

## Directiva E9.1-B
- [x] 1. `plc_tags.cpp` robusto con pruebas C++ reales (ASan en host) — [V host] `t_e9_tags` 82
- [x] 2. VCMD (16) y VSET documentados — `Especificacion_VCMD_VSET.md`
- [x] 3. Consignas VSET0..7 de punta a punta — [V] `t_e9_vset` 50, `t_e9_core` 98, `t_e9_fw` 41
- [x] 4. Un solo runtime del simulador, probado en navegador real — [V] 55 comprobaciones, 7 capturas
- [x] 5. `Arquitectura_motor_procesos_E9.md` — [E] diseño, sin código
- [x] 6. Seguridad de comandos: lease, reintentos, duplicados, STOP, reload, límites del servidor — `Seguridad_comandos_E9_1.md`
  - [x] Operación remota deshabilitada hasta habilitación explícita (firmware y simulador) — [V sim] [E/X firmware compilado]
  - [x] PIN `0000` no presentado como seguridad
  - [x] `GET /plc/run|stop|reload` ya no existe: POST + `X-PLC-Action` — [V sim] `t_e9_security` 18; `.ino` [X] sin compilar
  - [ ] Autenticación real de `/plc/*`, `/save`, `/tags/save` — **no hecho, decisión del usuario**
- [x] 7. Infraestructura reproducible — `run_all.sh`, `lib/`, `package-lock.json`, `verify_clean.sh`, `t_e9_meta` 19
  - [x] Se mantienen las 39 baterías previas y se añaden 4 (43); cambios justificados uno a uno (Informe §4)
  - [x] Ninguna comprobación semántica eliminada o debilitada (A10/C6b y B12 sustituidos por controles reales y más estrictos)
- [~] 8. Particiones
  - [x] Tabla sin OTA, SPIFFS — [V] `check_partitions.js`
  - [x] Documentado: sin OTA, SPIFFS (no LittleFS)
  - [ ] **Tamaño real del firmware / ocupación real de SPIFFS — [X]** (no hay compilación real)
  - [ ] Compatibilidad verificada con IDE 1.8.19 — [X]
- [ ] 9. Arduino CLI — **[X] no ejecutado** (bloqueado por el entorno; no se evadió). Decide el usuario.
- [x] 10. Pruebas de navegador real con capturas — [V]
- [x] 11. Documentos (10) incluidos en el ZIP
- [x] 12. `build_web.js`, `--check`, `check_partitions.js` ejecutados — [V]
- [x] ZIP verificado por extracción limpia; SHA-256 informado
- [x] No se publicó en GitHub; no se sobrescribió la entrega E9.1; no se inició E9.2

## Antes de usar con equipo real (a cargo del usuario)
- [ ] Compilar con Arduino IDE 1.8.19 + Arduino-ESP32 2.0.17 y registrar tamaño de programa y de memoria dinámica
- [ ] Confirmar la memoria flash con `esptool flash_id` (la tabla asume 4 MB)
- [ ] Cargar SPIFFS (`firmware/data`) y verificar la web en el equipo
- [ ] Si se habilita la operación remota: cambiar `SCADA_PIN` y `AP_PASS`
- [ ] Probar RUN/STOP/reload y un comando VCMD con una salida inofensiva
- [ ] Mantener una parada de emergencia física independiente
