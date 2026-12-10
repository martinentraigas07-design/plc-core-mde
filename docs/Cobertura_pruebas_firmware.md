# Cobertura de las pruebas del firmware — E9.1-C
Cobertura de **líneas** medida con gcov sobre `t_http` + `t_fuzz` + `t_persist_fault` + `t_conc` (solo estas pruebas de host; las baterías FW↔SIM sobre `plc_runtime.cpp` usan otro binario y **no** están sumadas):
| Archivo | Líneas ejecutadas |
|---|---|
| `scada_cmd.cpp` | 96,7 % de 91 |
| `scada_api.cpp` | 98,9 % de 87 |
| `plc_control.cpp` | 100 % de 19 |
| `plc_tags.cpp` | 77,9 % de 267 |
| `storage.cpp` | 69,2 % de 13 |
| `plc_runtime.cpp` | 46,8 % de 470 (con estas pruebas; el resto lo cubren las 44 baterías Node con `hostfw`) |
Sin cobertura (a propósito): Modbus, PWM/LEDC detallado, WiFi real, `ledTask`, botón WiFi, ramas de formateo de errores de `web_server.cpp` (idéntico a E8).
La cobertura de línea **no** es un criterio de calidad; el criterio aplicado es la mutación (26/28) y los defectos hallados.
