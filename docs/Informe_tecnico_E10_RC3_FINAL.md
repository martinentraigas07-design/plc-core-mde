# Informe técnico — PLC-CORE-MDE 6.10.0-rc.3 — E10 RC3 (FINAL de desarrollo, Sesión 2)

Versión: `6.10.0-rc.3 — E10 RC3`. Paquete: `PLC-CORE-MDE_E10_RC3_FINAL.zip`. No se publicó nada en GitHub y no se inició E11.

## 0. Qué está hecho y qué NO (separación obligatoria)
| Ámbito | Estado |
|---|---|
| Desarrollo de las 16 secciones de la Sesión 2 | **Completado** (detalle en §1–§8) |
| Pruebas automáticas Node/host (99 baterías Node + 26 baterías de firmware compilado en HOST) | **Ejecutadas** (ver §9) |
| Pruebas de navegador real (Chromium con ratón/teclado/clic real) | **Ejecutadas** (ver §9); toque táctil real **no**: se usan clics del ratón y viewports táctiles emulados |
| Compilación del firmware en el **host** (mocks de Arduino/ESP32) | **Ejecutada**; NO equivale a compilar para el ESP32 |
| Compilación para **ESP32** | **NO realizada** (no hay toolchain). Procedimiento: `docs/Procedimiento_compilacion_ESP32_RC3.md` |
| Validación **física** (hardware, Raspberry Pi, pantalla táctil, instrumentos) | **NO realizada**. Protocolo: `docs/Protocolo_validacion_fisica_RC3.md` |

El firmware (.cpp) no cambió en la Sesión 2 (solo la versión ya cambiada en S1): sin cambios de hardware, GPIO, particiones ni arquitectura Modbus.

## 1. Identidad visual MDE unificada (secciones 5)
- `js/ui/brand.js` agrega el logo MDE pequeño (fondo CSS, sin `<img>`, reutilizando el recurso del logo original) a toda barra superior; `html.in-shell` evita duplicados dentro del simulador.
- Resplandor del logo restaurado en tema claro (`--logo-glow` + `filter: drop-shadow`; la animación ya no se anula).
- Fuentes, paleta, tarjetas y botones salen de `style.css` y los temas claro/oscuro existentes.
## 2. Portal y rutas (sección 6)
- Dos entradas iguales (HMI y Configuración/Ingeniería). En el simulador público, «Ingeniería sin contraseña»; el servidor físico conserva la autenticación (sin cambios de firmware).
- Eliminado de forma permanente el bloque «¿Primera vez?» (`simulator/sim_firstuse.js`); «Primeros pasos» queda en el Manual (`#primeros-pasos`).
## 3. Barra superior (sección 7)
- Una sola fila de 46 px (42 px compacta), logo, navegación por perfil, botón de pantalla completa, consola y estado; adaptación a ≤1500/1100/900/700 px; desplazamiento interno de la barra (nunca de la página). Un único runtime y una única consola.
## 4. HMI táctil (secciones 8, 9, 10)
- Lienzo centrado y proporcional, reajuste ante cambios de resolución, sin tocar las coordenadas guardadas. A 800×480 el lienzo pasó de 242 px a ~397 px de alto.
- `js/hmi/hmi_touch.js`: Alarmas (detalle por alarma en ventana), Tendencias (área máxima), Diagnóstico (resumen NORMAL / ADVERTENCIA / FALLA / PÉRDIDA DE COMUNICACIÓN con detalle desplegable). Se reutilizan los motores existentes; no se eliminó ninguna función avanzada.
- Ventanas informativas por toque (acción `info`, solo lectura, valores rotulados medido/calculado/simulado). Ver `docs/Componentes_graficos_y_ventanas_informativas_RC3.md`.
## 5. Pantalla completa y consola (sección 11)
- Hipótesis verificada: pedir pantalla completa desde el iframe dejaba fuera la consola del documento padre. Solución: el contenedor gestiona la pantalla completa (`__PLC_SHELL.setFullscreen`) y la HMI delega en él. La consola flotante queda accesible, se puede minimizar y recuperar; no hay segunda consola ni consola en el PLC físico; el modo kiosco (`/hmi`) funciona sin mecanismos de GitHub Pages.
## 6. Ejemplos, gráficos y clasificación A/B/C (secciones 2–4)
- Nuevos componentes: tanque con bomba y válvula, cinta, semáforo y horno (se suman a motor y portón), con animaciones ligadas a TAGs y sin dependencias.
- Clasificación A/B/C de los seis ejemplos en el Manual («Los seis ejemplos integrales»). Los comandos VC que permanecen (ABRIR/CERRAR, PARADA_HMI, MOTOR_CMD, HABILITAR, MARCHA) son órdenes operativas que **entran al programa**; ningún objeto HMI activa salidas ni simula sensores.
- Los programas `.plc` de tanque, cinta, semáforo y horno son **byte a byte idénticos** a E10_FINAL; cambió solo su dibujo HMI.
- Propiedad de entradas y tiempos: sin cambios respecto de S1 (verificado por pruebas).
## 7. Manual y guías (secciones 12 y 13)
- Manual: ejemplos básicos B1–B8 (salida por entrada, AND, OR, NOT, marcha/paro RS, TON, CTU, PWM por analógica) con TAGs, FBD, **Ladder generado por el conversor del editor y verificado automáticamente** (recompilación + `ir_check` + tabla de verdad en el simulador), procedimiento de SCADA paso a paso; sección de los seis ejemplos; diferencias SCADA / HMI / consola / modelos / Monitor. Todo reproducible con `node tools/build_basic_examples.js [--check]`. Las capturas de pantalla del Manual no se insertaron como imagen: los diagramas se dan en texto fiel al conversor (ver Limitaciones).
- Guía Raspberry Pi actualizada: `docs/Guia_Raspberry_HMI_E10_RC3.md`.
## 8. Seguridad y compatibilidad (sección 14)
- Sin cambios en firmware: STOP/PWM, inhibición de salidas, autenticación, persistencia de contraseña, recuperación de archivos dañados, WiFi, protección de endpoints y contrato API aditivo se conservan (baterías `hostino_*` OK). `PW:n`, `PD:n`, `MV:n` sin cambios. Los recursos solo-simulador (MV) no se presentan como medición física.
- Formato de proyectos: aditivo. Un firmware/editor anterior descarta la acción `info` con advertencia; proyectos anteriores cargan sin cambios (baterías de compatibilidad OK).
## 9. Pruebas
Ejecución completa `sh tests/run_all.sh` en el árbol de trabajo: **124 baterías OK, 5002 comprobaciones OK**, con una única batería fallida (`t_e10_public_entry`, por un criterio heredado, ver §10), que se corrigió y volvió a pasar (7/7). La verificación limpia sobre el ZIP FINAL extraído en un directorio vacío está en `Verificacion_limpia_RC3_FINAL.md` (entregado junto al ZIP; se genera después de empaquetar y por eso no puede ir dentro de él).
Pruebas nuevas: `tests/browser/t_e10_rc3_s2_ui.py` (33 comprobaciones: portal y rutas en ambos temas, ausencia de «¿Primera vez?», barra a 800×480 y 1366×768, HMI legible, cuatro secciones, pantalla completa con consola operable, ventana informativa por toque real en los seis ejemplos) y M22 en `t_e10_rc3_motor.js`. Siguen vigentes: Motor PWM 0/25/50/61/75/100 % (16/16), portón progresivo, propiedad de entradas, firmware real contra Chromium (`t_e10_s2_fw`).
Capturas en `docs/capturas_RC3/` (claro/oscuro, 800×480 y 1366×768; HMI, Alarmas, Diagnóstico, pantalla completa con consola, ventanas informativas, portal y páginas en modo servidor).
## 10. Pruebas heredadas modificadas (con motivo; no se debilitan)
| Prueba | Cambio | Motivo |
|---|---|---|
| `t_e10_rc3_motor.js` M21 | Compara los `.plc` (hash) de tanque, cinta, semáforo y horno; el `.mdeproj.json` deja de compararse byte a byte. Nueva M22. | La sesión 2 cambió a propósito el dibujo HMI de esos ejemplos; el programa sigue idéntico (hash) y M22 comprueba el componente, la ventana informativa y que no se agregan comandos VC. |
| `t_e9_6_examples_ui.py` F3/F3b | Ahora exigen la AUSENCIA de «¿Primera vez?» y que «Primeros pasos» esté en el Manual | El bloque se eliminó por requisito. |
| `t_e10_public_entry.py` | `#fu-gallery` → ausencia de `#fu-guide` y galería en la barra global; el retorno al portal se prueba con el botón «Inicio» del contenedor y se exige que `#k-home` esté oculto dentro del contenedor | Requisitos: sin bloque «¿Primera vez?» y sin barras de navegación duplicadas. |
| `t_e9_6_ui_audit.py` U2 | Hasta 1099 px las 9 páginas deben ser alcanzables (visibles al desplazar la barra); desde 1100 px todas visibles a la vez | La barra única compacta del simulador se desplaza internamente en pantallas muy angostas (sin desbordar la página). Se mantiene U1 (sin desborde horizontal). |
| `t_e7_portable` C6.3 | **Sin cambio**: falló al inyectar un `<img>` el logo; se corrigió el producto (logo como fondo CSS). | La prueba era correcta. |
## 11. Presupuesto de almacenamiento ESP32
`node tools/build_web.js`: 60 archivos, 520 310 B distribuidos (fuentes 1 581 442 B, 59 en gzip), SPIFFS estimado 568 320 B = 24,8 % de la partición E9 (39 % de la partición por defecto). Estimación del generador; **no medida en el ESP32**.
## 12. Limitaciones conocidas
- El Manual no incluye capturas bitmap de los editores: los programas se describen en texto y el Ladder en notación de texto generada por el conversor.
- No hay prueba con pantalla táctil real; el toque se emula con clics y viewports.
- La HMI nunca fue probada en Raspberry Pi ni en navegador de kiosco real.
- El detalle de «Tendencias» usa el motor existente; no se agregaron funciones nuevas de consulta histórica.
## 13. Contenido del paquete
Ver `docs/Lista_archivos_modificados_RC3_S2.md`, `CHANGELOG.md` (entrada «E10 RC3 · Sesión 2»), `docs/Guia_Raspberry_HMI_E10_RC3.md`, `docs/Procedimiento_compilacion_ESP32_RC3.md`, `docs/Protocolo_validacion_fisica_RC3.md`, `docs/Ejemplos_basicos_RC3.md`.
