# Ejemplos integrales (E9.5)

Cada ejemplo trae: `<nombre>.mdeproj.json` (proyecto integral con **PLC, HMI, TAGs, alarmas, tendencias, diagnóstico y modelo físico**) y `<nombre>.plc` (solo el programa FBD, importable en el editor).

| Ejemplo | Entradas del PLC | Salidas | Modelo | Fallas simuladas |
|---|---|---|---|---|
| `tanque` | X1 nivel bajo, X2 nivel alto, AI0 nivel | Y1 bomba, Y2 aviso | llenado/consumo | fuga, sensor alto trabado, analógico trabado |
| `porton` | X1 final abierto, X2 final cerrado; V0 abrir, V1 cerrar | Y1 abre, Y2 cierra, Y3 movimiento | posición 0–100 % | atasco, final abierto roto, final cerrado pegado |
| `cinta` | X1 paro emergencia (manual), X2 térmico, AI0 velocidad; V0 marcha | Y1 motor, Y2 velocidad normal | velocidad y temperatura | sobrecarga, patina, sensor de velocidad trabado |
| `semaforo` | X1 presencia, X2 peatón (manual), AI0 cola; V0 habilitar | Y1 rojo, Y2 amarillo, Y3 verde | cola de vehículos | hora pico, detector sordo |
| `maquina` (horno) | AI0 temperatura; V0 marcha | Y1 calefactor, Y2 sobretemperatura, Y3 marcha | térmico de 1.er orden | sonda trabada, resistencia degradada, desvío de sonda |

Regenerar/verificar: `node tools/build_integral_examples.js [--check]` (determinista). Guía: `docs/Guia_usuario_simulacion_E9.md`. **Ejemplos didácticos: no son un sistema de seguridad.** El modelo físico solo funciona en el simulador web.
