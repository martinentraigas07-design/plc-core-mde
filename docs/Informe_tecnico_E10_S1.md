# PLC-CORE-MDE — Informe técnico E10 · Sesión 1 (versión intermedia, sobre 6.9.0-rc.1)

**El firmware continúa PENDIENTE DE COMPILACIÓN Y VALIDACIÓN EN ESP32 FÍSICO.** No se publicó nada en GitHub.

## Estado de validación (categorías separadas)
| Categoría | Estado |
|---|---|
| Compilación ESP32 | **No ejecutada** (sin toolchain; descargas bloqueadas) |
| Compilación de host con mocks (hostino/fwhost) | Aprobada (20 baterías, 0 fallas) — NO es compilación para ESP32 |
| Pruebas de navegador (Chromium) | Aprobadas (todas las baterías de navegador; ver «Pruebas») |
| Pruebas de runtime virtual (Node, FW real en host == simulador) | Aprobadas (69 baterías Node, 0 fallas) |
| Validación física (ESP32, PWM, salidas) | **Pendiente** |

## Causas corregidas
1. **PWM invisible/ambiguo**: el snapshot solo traía `out[]` digital → ahora `pwm[4]` + `pm` + TAGs `PW0–PW3` (aditivo, API v1). Firmware y simulador devuelven lo mismo (87 comprobaciones: 4 canales × mín/medio/máx, simultáneos, STOP).
2. **SCADA «no reacciona»**: en el simulador había que habilitar, poner PIN y armar a mano. Ahora Operación simulada está armada automáticamente (solo entorno virtual; el PLC físico conserva PIN/habilitación), sin auto-RUN y sin quitar confirmaciones de carga. En Diseño un banner avisa que se ven valores de demostración y ofrece «Ver en vivo».
3. **Consola duplicada/inestable**: había una consola por página embebida. Ahora hay una única en el contenedor: arrastre por pointer events (ratón/táctil) con captura, límites visibles, posición persistente, cerrar/recuperar desde la barra («Consola E/S»), sin temporizadores duplicados. El «congelamiento» NO se reprodujo; se cubrió con prueba de uso prolongado (navegación, RUN/STOP, arrastre).
4. **Comandos de consola borrados al armar SCADA** (defecto hallado y corregido): en el simulador, armar/renovar/vencer la sesión ya no borra los comandos enclavados; solo STOP.
5. **Ejemplos**: botones/interruptores enlazados a TAGs del proyecto; cada ejemplo trae «Cómo probarlo / resultado esperado / falla».
6. **Primeros pasos** movido al Manual (sección nueva); Inicio queda con un acceso de una línea.
7. **Vinculación**: asistente «Vincular con el PLC…» (objeto, etiqueta, recurso del registro real, representación digital/proporcional, ver en vivo) sobre el mismo registro de TAGs; las opciones avanzadas siguen igual. Entradas físicas no ofrecen interruptor/botón.

## Archivos modificados (principales)
`firmware/plc_io.h/.cpp` (accesores PWM de solo lectura), `firmware/scada_api.cpp` (pwm/pm/io.pw), `simulator/plc_sim_scada.js`, `simulator/sim_panel.js`, `simulator/sim_firstuse.js`, `simulador.html`, `scada.html`, `js/scada/scada_core.js`, `js/scada/scada_proj_ui.js`, `js/hmi/hmi_app.js`, `css/hmi.css`, `manual.html`, `tools/build_integral_examples.js` y ejemplos regenerados, `firmware/data/*` (web regenerada), `docs/Contrato_API_SCADA_E9_1.md`, `CHANGELOG.md`; pruebas: `tests/t_e10_pwm.js`, `tests/browser/t_e10_console.py`, `t_e10_wizard.py`, adaptaciones de `t_e9_runtime_unico`, `t_e9_6_ui_audit`, `t_e9_6_examples_ui`, `t_e9_5_process_ui`, `t_e9_page`, `hostfw/driver.cpp`, `harness.js`, línea base `baseline/E8_protegidos_sha256.txt` (plc_io actualizado con nota). **Sin cambios** en pines, particiones, hardware, políticas de arranque/STOP/watchdog, compiladores, IR, Modbus, persistencia ni formatos de proyecto.

## Decisiones que requieren su autorización
- **PWM en STOP**: el firmware conserva el último duty al pasar a STOP (`plcStop` no lo pone a 0; `plcWriteOutput` ignora pines PWM). Documentado y reflejado fielmente en el snapshot; **no se modificó la política de estado seguro**. Recomendado revisarlo antes de operar cargas reales.

## Pruebas
- Node: 69 baterías, 0 fallas (incluye `t_e10_pwm` 87 PASS). hostino: 20, 0 fallas.
- Navegador: `t_e10_console` 28/28, `t_e10_wizard` 17/17, `t_e9_6_examples_ui` 49/49 (cinco ejemplos: abrir desde galería, cargar en STOP, RUN, comandos, falla simulada, diagnóstico, recuperación, velocidades), `t_e9_runtime_unico` 56/56, `t_e9_6_ui_audit` 6/6, y el resto de la suite. Observación: `t_e9_4_visual` G2 falló una vez bajo carga concurrente y pasa 51/51 en solitario.
## Limitaciones y pendientes
Sin validación en ESP32; el «congelamiento» de la consola no se reprodujo; el modelo físico no valida el proceso real; no es PLC de seguridad. PWM no es velocidad medida.

## Resumen para continuar en Sesión 2
Alcance sin iniciar: WiFi (AP por defecto + STA configurable en Ingeniería, credenciales persistentes, mostrar IP, retorno a AP si falla STA, funcionamiento sin Internet, HMI solo web; referencia Raspberry Pi táctil + kiosk) y autenticación real de Ingeniería en servidor (sesiones, logout, límite de intentos, auditoría de endpoints; distinguir Operación / comandos HMI autorizados / personalización visual / Ingeniería; contraseña de desarrollo «123456» configurable; sin credenciales en proyectos exportados; no confundir con el PIN de comandos SCADA). Preparar instrucciones de compilación/carga para el ESP32.
