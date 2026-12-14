# CHANGELOG — PLC-CORE-MDE

Versión propuesta: **6.10.0-rc.3.1 — E10 RC3.1** (actualización DIRIGIDA sobre E10 RC3 FINAL: HMI táctil, pantalla completa, notificaciones, persistencia del modelo y recorrido E2E de proyectos nuevos; NO es E11). Anterior: 6.10.0-rc.3 — E10 RC3. **PRUEBAS EN HOST Y NAVEGADOR (Chromium con runtime virtual y emulación táctil) REALIZADAS; COMPILACIÓN REAL PARA ESP32, VALIDACIÓN FÍSICA Y VALIDACIÓN EN RASPBERRY REAL NO REALIZADAS.** No se creó ningún tag ni release; no se publicó nada en GitHub.

## [E10 RC3.1 — 6.10.0-rc.3.1 — E10 RC3.1]
- **Barra única de la HMI** (≈42–46 px, una sola fila, sin envoltura): en la HMI del simulador la barra del contenedor se oculta y la barra de la HMI aloja Operación / Alarmas / Tendencias / Diagnóstico, estado de ejecución, escenario, alarmas (ícono + texto compacto «sin configurar» sin ocultar alarmas reales), consola, pantalla completa, tema y un menú ☰. La compactación es **medida** (clases c1–c9 hasta que no desborda), no por dispositivo; los controles que no caben pasan al menú. Objetivos táctiles ≥ 40–44 px.
- **Lienzo auto-ajustado** `min(w/W, h/H)` con ResizeObserver, sin deformación, escala > 1 permitida; `__hmi.metrics()` expone la medición (uso del máximo ≥ 95 % en 14 viewports medidos, de 480×320 a 1920×1080 y DPR 1–3).
- **Notificaciones no invasivas**: marca breve junto al control para comandos confirmados; avisos (toast) con causa para rechazos/errores, sin duplicados (máx. 3, los errores persisten ~6,5 s y se descartan al tocar). Los comandos mantenidos se **sueltan** al soltar, cancelar el toque, perder foco, ocultar la página o salir de pantalla completa.
- **Persistencia de la configuración del modelo de proceso** (clave `plc-core-mde.sim.model`): al recargar se restaura *cargado y detenido*; nunca se inicia solo ni toma entradas por su cuenta. Estados visibles: no configurado / configurado detenido / activo / en pausa / error. Causa del «SIN DATO» del portón: el modelo no se restauraba tras recargar.
- **Defecto real corregido** en `simulator/plc_sim_scan.js`: la respuesta simulada de `/load` devolvía siempre `{}` en `json()`, por lo que el export integral decía «no hay programa» para programas creados en los editores.
- **Editores**: los bloques FBD nuevos y los objetos SCADA nuevos ya no se apilan en la misma posición; la lista de TAGs de tendencias del HMI ya es alcanzable (ajuste por líneas con desplazamiento); al guardar un programa desde FBD/Ladder deja de quedar un programa viejo del espacio de trabajo como fuente del proyecto integral.
- **Pruebas**: `t_e10_rc3_s2_ui` (H1 corregida con medición real + negativas), `t_e10_rc3_1_ui` (matriz de viewports, pantalla completa + consola, comandos mantenidos, persistencia) y `t_e10_rc3_1_e2e_new_project` (tres proyectos nuevos creados solo con la interfaz desde el portal limpio, recuperación, modificación, FBD→Ladder, biblioteca SCADA, táctil en 4 viewports, negativas). Algunas pruebas heredadas se adaptaron porque la barra del contenedor ya no está visible en la HMI (sin debilitar los criterios).
- Sin cambios en runtime, compiladores, IR, GPIO, Modbus, particiones, contrato PWM, autenticación, persistencia en el PLC, seguridad de STOP ni formatos de proyecto.

## [E10 RC3 · Sesión 2 — 6.10.0-rc.3 — E10 RC3 (FINAL de desarrollo)]
- **Identidad MDE unificada**: `js/ui/brand.js` (logo MDE pequeño en toda barra superior), resplandor del logo restaurado en tema claro, portal rediseñado (dos entradas iguales: HMI y Configuración/Ingeniería; el simulador público sin contraseña de Ingeniería).
- **Bloque «¿Primera vez?» eliminado** de forma permanente (`simulator/sim_firstuse.js` borrado); el acceso «Primeros pasos» queda uniforme dentro del Manual.
- **Barra superior del simulador** en una sola fila, uniforme con el servidor físico, adaptada a pantallas pequeñas y sin barras duplicadas; un único runtime.
- **HMI táctil**: encabezado compacto único, lienzo centrado y proporcional que se reajusta al cambiar la resolución (coordenadas del proyecto intactas), Operación / Alarmas y tendencias / Diagnóstico rediseñados para 800×480 (`js/hmi/hmi_touch.js`: sub-pestañas, detalle de alarma en ventana, resumen de diagnóstico NORMAL/ADVERTENCIA/FALLA/PÉRDIDA DE COMUNICACIÓN).
- **Ventanas informativas por toque** (acción nueva `info`: solo lectura, valores rotulados medido/calculado/simulado). Formato aditivo: una versión anterior descarta la acción `info` con advertencia.
- **Pantalla completa con consola**: la pantalla completa la gestiona el contenedor (`__PLC_SHELL.setFullscreen`), por lo que la Consola E/S flotante permanece accesible (hipótesis iframe/padre verificada).
- **Biblioteca gráfica** ampliada: tanque con bomba/tuberías animadas, cinta transportadora, semáforo y horno (se suman a motor y portón); los ejemplos tanque, cinta, semáforo, horno y motor los usan. Los **programas .plc de tanque, cinta, semáforo y horno no cambian** (SHA-256 idéntico a E10_FINAL); solo cambia su dibujo HMI (prueba M21 reducida al programa + M22 para el HMI, sin debilitarla).
- **Manual**: ejemplos básicos paso a paso con Ladder equivalente **generado y verificado automáticamente** (`tools/build_basic_examples.js`), clasificación A/B/C de los seis ejemplos y diferencias SCADA / HMI / consola / modelos / Monitor.
- **Guía Raspberry Pi** actualizada (`Guia_Raspberry_HMI_E10_RC3.md`), protocolo de validación física y procedimiento de compilación ESP32.
- Firmware: sin cambios en S2 (hardware, pines, particiones, Modbus, seguridad). **No ejecutado**: compilación ESP32 y validación física.

## [E10 RC3 · Sesión 1 — 6.10.0-rc.3 — E10 RC3 (intermedia)]
- **Integración GitHub post-RC2** (commit 6ea1629): entrada pública del simulador (`simulator/sim_public_entry.js`), modo público de `simulador.html`, ajustes de portal/index/hmi, `tests/browser/t_e10_public_entry.py`. Separación GitHub Pages ↔ ESP32 físico intacta (el firmware no incluye `sim_public_entry`).
- **Contrato PWM (aditivo, compatible)**: nuevos TAG `PD:n` (duty PWM **efectivo**, solo si el canal está en modo PWM; un canal digital NO se presenta como «PWM 100 %») y `MV:n` (variables publicadas por el modelo físico; solo simulador, `info.mv_slots`). `PW:n` no cambia. La consola del simulador usa el snapshot efectivo (`ef`, `pm`, `pwm`) → muestra «DIG ON/DIG» para canales digitales. El duty *solicitado* no se expone (requeriría firmware; no justificado).
- **Motor PWM rediseñado**: AI0 = consigna manual (el modelo NO la posee), X1/X2 físicas para marcha/parada, PWM1 gobernado por el programa y puente Y2; el modelo calcula una velocidad simulada (`MV:0`) con aceleración/desaceleración configurables (`tauUp`, `tauDown`); sin slider de consigna ni botones duplicados en el HMI (único mando: PARADA OPERATIVA integrada en el programa). Componente gráfico «Motor industrial» con rotor de giro continuo.
- **Portón**: objeto gráfico reutilizable «Portón corredizo» (hoja desplazable, FC, motor, sentido), tiempo de viaje configurable (`tViaje`, 12 s), posición simulada publicada (`MV:0`), FC generados por el modelo.
- **Propiedad de entradas**: cargar un modelo ya no toma posesión de ninguna entrada; se reclaman al **Iniciar** y se liberan al detener/reiniciar (modos manual, automático y mixto).
- **Biblioteca gráfica**: `js/hmi/hmi_symbols.js` (componentes motor y portón, agregables desde el editor SCADA por TAG).
- **Consola flotante**: altura limitada al viewport con desplazamiento interno.
- Firmware: solo el identificador de versión (`scada_api.cpp`); sin cambios de hardware, pines, particiones, Modbus ni seguridad.
- **No ejecutado**: compilación ESP32 y validación física. Sesión 2 pendiente (topbar, identidad visual, HMI a pantalla completa con consola, manuales, Raspberry, regresión final).

## [E10 · Auditoría independiente y cierre — 6.10.0-rc.2 — E10]
- **Defecto crítico 1 (STOP vs. escritura PWM/digital)**: la comprobación de inhibición y la escritura física (`ledcWrite`/`digitalWrite`) ahora son una sección crítica única bajo un mutex corto `outLock` (`plc_io.cpp`); cada escritor re-comprueba tras escribir y pone a cero lo suyo; `plcStop()` toma el mismo mutex (≤ 20 ms) y confirma explícitamente. Estado tri-valente `os` en el snapshot (0 RUN · 1 STOP confirmado · 2 STOP pendiente); si no se puede confirmar se reintenta desde `loop()` y **no** se declara desenergizado. `DO`/`ef` del SCADA reflejan lo **efectivamente aplicado**. Reproducido primero sobre RC1 (46 fallas) y corregido (84 comprobaciones; ThreadSanitizer limpio con STOP/RUN/recarga concurrentes). Sin cambios de pines, 5 kHz ni 12 bits.
- **Defecto alto 2 (persistencia de la contraseña)**: nuevo `plc_store` (registros activo/respaldo/temporal con longitud + CRC32; nunca se borra la última configuración válida antes de confirmar la nueva; relectura de verificación; recuperación del respaldo). Estados PLC nuevo / configurado / **dañado**: un archivo ausente o corrupto en un PLC ya configurado **no** vuelve a habilitar `123456`. Recuperación local con SW1 ≥ 10 s (solo si está dañado; sin vía remota). Cambio exitoso invalida sesiones; fallido conserva la anterior. La configuración WiFi usa el mismo almacén (AP de recuperación si todo falla).
- **Método HTTP**: las operaciones que modifican el PLC exigen sesión + `X-PLC-Action: 1` + **POST** (GET/PUT/DELETE ⇒ 405 sin efecto); `/wifi/toggle` pasó a POST en el Monitor.
- **Sexto ejemplo integral** «Motor con velocidad proporcional (PWM)» (didáctico; solo bloques/compiladores existentes). Los cinco originales no cambiaron (SHA-256 verificados). El simulador satura el PWM a 0…4095 igual que el firmware.
- **Documentación**: Raspberry Pi/kiosco ampliada, recuperación local de credenciales, STOP no es parada de emergencia certificada.
- Pendiente: compilación ESP32 y validación física (ver informe).

## [E10 · Sesión 2 y cierre — 6.10.0-rc.1 — E10]
- **A (correcciones de la auditoría)**: STOP deja en cero las 4 salidas locales (digitales y duty PWM) y bloquea la re-energización por un scan en curso; estado efectivo (`DO`, `ef`) separado del lógico (`DL`); infraestructura de pruebas sin falsos aprobados (veredictos endurecidos, `sys.exit(t.done())`); regresión de zoom/altura corregida por su causa (`.hmi-gbar`); identificador de versión único (`js/ui/version.js`, `VERSION`, `build_info.json`, firmware, simulador, Inicio, Acerca de, Manual, README); `.nojekyll` incluido.
- **C**: `/` es un selector con dos accesos: **HMI — Operación** (`/hmi`, pantalla de kiosco sin herramientas de ingeniería) e **Ingeniería** (`/config`, con navegación propia). `/index.html` sigue siendo el Inicio de Ingeniería.
- **D (autenticación real en el firmware)**: verificador PBKDF2-HMAC-SHA256 con sal en `/auth.json` (escritura transaccional); sesiones por cookie `plc_sid` (HttpOnly, SameSite=Strict) o cabecera `X-PLC-Session`; vencimiento por inactividad (15 min) y absoluto (8 h); bloqueo progresivo tras 5 fallos; cambio de contraseña invalida las demás sesiones; los endpoints que modifican exigen sesión y `X-PLC-Action: 1`; los archivos privados (`/auth.json`, `/wifi.json`, programa y proyectos) no se sirven estáticamente. Contraseña inicial de desarrollo `123456` (configurable; no apta para instalaciones definitivas). El PIN/concesión de comandos del SCADA no cambia y es independiente. **HTTP sin TLS**: credenciales y sesión no están protegidas criptográficamente en tránsito.
- **E**: el proyecto SCADA guardado en el PLC es la fuente de verdad; `/hmi` lo carga al iniciar, cuando cambia la versión y al recuperar el enlace; asistente de vinculación con nombres claros.
- **G (WiFi AP/STA/AP+STA)**: máquina de estados no bloqueante (`plc_wifi.*`), tiempo de conexión 20 s, reintentos 30 s→300 s, el AP vuelve de inmediato si se pierde la red, la clave nunca se devuelve ni se exporta; solo `loopTask` toca WiFi/WebServer.
- **H**: HMI para 800×480, 1024×600, 1280×720 y escritorio, táctil, indicación permanente de pérdida de enlace.
- **I/J**: el simulador mantiene un único runtime; acceso a la HMI desde Inicio y barra; Manual ampliado (HMI vs Ingeniería, seguridad, WiFi, PWM/STOP, SCADA, Raspberry/kiosco, limitaciones).
- **Política de salidas Modbus remotas**: el programa actual no escribe `rdo[]`/`rao[]` (se envían en 0 por la tabla propia de `plc_modbus.cpp`); STOP no afirma nada sobre módulos externos (verificado por prueba estática).
- **Pruebas nuevas**: `t_auth` (104), `t_wifi` (50), `t_stop_pwm`, `t_e10_pwm`, `t_e10_meta`, `t_e10_s2_version`, `t_e10_s2_fw` (Chromium real contra el firmware real, 41).
- **Archivos protegidos modificados** (E8): ver `docs/Informe_tecnico_E10_FINAL.md`, sección de hashes.

Base de comparación: la versión original recibida al iniciar la auditoría (firmware `.ino` "v5").

## [E10 · Sesión 1 — intermedia, sobre 6.9.0-rc.1] — Programar una vez, simular y operar como un único sistema (ver `docs/Informe_tecnico_E10_S1.md`)
### Agregado
- **PWM en el contrato**: `pwm[4]`, `pm`, `info.io.pw` y TAGs `PW0–PW3` (aditivo, API v1 compatible); firmware y simulador idénticos (87 comprobaciones).
- **Consola de E/S única** en `simulador.html` (RUN/STOP, MODELO FÍSICO, comandos virtuales HMI, PWM en %, distintivo MODELO en entradas gobernadas por el modelo), arrastre con límites (ratón y táctil, captura de puntero), posición persistente, cerrar/recuperar desde la barra superior.
- **Operación simulada sin PIN** en SCADA (solo entorno virtual; el PLC físico conserva PIN y habilitación). No hay auto-RUN ni se quitan confirmaciones de carga.
- **Banner de Diseño** con «Ver en vivo» y **asistente «Vincular con el PLC…»** (objeto, etiqueta, recurso del registro, representación digital/proporcional, ver en vivo) sobre el mismo registro de TAGs.
- Instrucciones de uso y resultado esperado en cada uno de los cinco ejemplos integrales; botones/interruptores de los ejemplos enlazados a TAGs del proyecto.
- «Primeros pasos» pasa al Manual; Inicio conserva un acceso visible de una línea.
- Pruebas: `t_e10_pwm` (Node), `t_e10_console`, `t_e10_wizard` (Chromium).
### Corregido
- La consola se duplicaba por página embebida; ahora hay una sola en el contenedor.
- Armar/renovar la sesión de SCADA borraba los comandos enclavados de la consola (solo STOP los borra en el simulador).
### Limitaciones
- **El firmware continúa PENDIENTE DE COMPILACIÓN Y VALIDACIÓN EN ESP32 FÍSICO.** Sesión 2 (WiFi STA/AP, autenticación de Ingeniería) no iniciada.

## [6.9.0-rc.1] — Etapa E9.6: consolidación integral y versión candidata final (ver `docs/Informe_tecnico_E9_6.md`)
### Agregado
- **Gestor central de proyecto** (`js/project/plc_manager.js`, pestaña SCADA → Proyecto): abrir/nuevo/exportar proyecto integral; acciones **separadas** (abrir, abrir en el editor, cargar en el simulador sin ejecutar, ejecutar, guardar); detección de cambios sin guardar; apertura transaccional.
- **Reloj virtual** (`simulator/sim_clock.js`): pausa, paso de 10 ms, 0,1×–100×, velocidad efectiva informada; el motor de procesos y el diagnóstico usan el tiempo virtual.
- **Ids persistentes de TAGs** (`T1001…`, `js/scada/scada_tagref.js`) y formato integral v2 con migración v1→v2.
- **Seguridad de persistencia** (`firmware/scada_proj.*`): PIN en tiempo constante, bloqueo creciente 30–240 s, revocación tras 10 tokens inválidos, revocación al rearmar, sesión 120 s. Solo probado en host.
- **Editor visual de modelos físicos** (solo simulador: `simulator/sim_model_editor.js`).
- **Interfaz**: 8 páginas en un marco único, panel flotante colapsable, sin desbordes a 1440/1366/1024/768/390 px, tema claro/oscuro; **guía de primer uso** (9 pasos) y **galería de 5 ejemplos** (`simulator/sim_firstuse.js`, `sim_examples_integral.js`).
- **Manual integral** de 28 temas (web y PDF, `docs/manual_integral/`), informes de rendimiento y almacenamiento, `THIRD_PARTY_NOTICES.md`, `SECURITY.md`, `.gitignore`, `tools/check_arduino_package.js`, `tools/measure_performance.py`.
- Pruebas nuevas: `t_e9_6_clock` (38), `t_e9_6_tags` (26), `t_e9_6_manager` (50), `t_e9_6_model_editor` (42), hostino `t_proj_sec` (39), navegador `t_e9_6_manager_ui` (33), `t_e9_6_model_editor_ui` (31), `t_e9_6_ui_audit`, `t_e9_6_examples_ui` (48).
### Corregido
- Cargar un proyecto en el simulador **heredaba entradas/salidas forzadas** del proyecto anterior (podía dejar a la cinta bloqueada con un diagnóstico falso). Ahora parte en reposo (`simLoadNoRun`).
- El observador de SCADA inyectaba datos aunque el enlace estuviera cortado (`linkUp`).
- Desbordes de la página Manual a 390 px.
### Cambiado
- Panel flotante colapsado por defecto (la prueba `t_e9_runtime_unico` lo expande antes de leerlo).
- Web: 51 archivos, 470 559 B distribuidos (SPIFFS estimado 533 248 B = 23,2 %); libre sin asignar 23 808 B. **Particiones y reservas sin modificar.**
### Limitaciones
- **PENDIENTE DE COMPILACIÓN Y VALIDACIÓN EN ESP32 FÍSICO.** No es PLC de seguridad. Ver `docs/Limitaciones_y_pendientes_E9_6.md`.

## [6.8.0-e9.5] — Etapa E9.5: persistencia en el ESP32, proyecto integral portable y simulación de procesos (ver `docs/Informe_tecnico_E9_5.md`)
### Agregado
- **§2 Exclusión de escritura por tokens de propiedad (fencing)** en IndexedDB (`scada_hist.js`, `scada_sup.js`): una pestaña dormida no puede pisar datos de otra (`docs/Arquitectura_persistencia_SCADA_E9.md` §6).
- **E9.5-A Persistencia HMI/SCADA en el ESP32** (`firmware/scada_proj.*`, `scada_proj_http.cpp`, `/api/v1/proj/…`): versión activa + anterior, CRC-32, transferencia por fragmentos con relleno a 1436 B, recuperación de la versión válida más alta, restauración como versión nueva, concurrencia optimista (409), permisos explícitos. Cliente `scada_proj.js` / `scada_proj_ui.js` (pestaña «Proyecto»).
- **E9.5-B Proyecto integral portable** `plc-core-mde.project` v1 (`js/project/plc_integral.js`, `docs/Formato_proyecto_integral_E9.md`): exportar/importar con vista previa, sin secretos ni estado, validación, migración, saneado de SVG, aplicación transaccional con reversión, sin eval, sin guardado automático al PLC.
- **E9.5-C Motor de simulación de procesos** (solo simulador web: `simulator/sim_process.js`, `sim_process_ui.js`, `procesos.html`): modelos JSON declarativos, determinista (paso fijo de 10 ms), primitivas, fallas simuladas rotuladas, propiedad de entradas, nunca escribe salidas (`docs/Arquitectura_motor_procesos_E9.md`, `docs/Formato_modelos_fisicos_E9.md`, `docs/Guia_usuario_simulacion_E9.md`).
- **E9.5-D Cinco ejemplos integrales** (`examples/integrales/`: tanque, portón, cinta, semáforo, horno), generados por `tools/build_integral_examples.js`.
- Pruebas: `t_e9_5_fence`, `t_e9_5_proj` (31), `t_e9_5_integral` (58), `t_e9_5_process` (76), `t_e9_5_examples` (87), `t_e9_5_stress` (22), hostino `t_proj` (89), navegador `t_e9_5_fence` (14), `t_e9_5_proj_ui` (24), `t_e9_5_integral_ui` (17), `t_e9_5_process_ui` (31).
### Corregido
- **Simulador:** `plc_sim_scada.js::snapshot()` reportaba las salidas Y2–Y4 como Y1 (usaba `outIdx`); ahora usa el número del nodo. Hallado al construir los ejemplos; prueba de regresión E8.
- `plc_integral.js`: las alarmas/tendencias se contrastan por **id de TAG en el orden del registro** (antes solo por nombre).
### Cambiado
- Web: 49 archivos, 456.936 B distribuidos (SPIFFS estimado 516.864 B = 22,5 % de la partición E9); libre sin asignar 40.192 B. Particiones sin modificar; sin LittleFS; GZIP se mantiene. `fw` = `6.8.0-e9.5`.
### Limitaciones
- Nada de esto está compilado ni probado en ESP32 físico (**PENDIENTE DE COMPILACIÓN Y VALIDACIÓN EN ESP32 FÍSICO**); ver `docs/Limitaciones_y_pendientes_E9_5.md`.

## [6.7.0-e9.4] — Etapa E9.4: motor experto de diagnóstico offline (ver `docs/Informe_tecnico_E9_4.md`)
### Corregido (§2, con pruebas previas en `docs/evidencia_E9_4_antes.log`: 4 PASS / 16 FAIL antes)
- Historiador sin Web Locks (coordinación por arrendamiento); reloj monotónico vs civil; retención; política de alarmas restauradas.
### Agregado
- `scada_diag.js` (reglas cond/noResponse/noChange/recurrence/sequence, lógica de 3 valores, 8 reglas de sistema, análisis estático del IR), `scada_diag_kb.js` (23 entradas con referencias verificadas), `scada_diag_ui.js` (editor visual, importar/exportar, temas claro/oscuro), widget HMI `diaglist`, ejemplos en `examples/diagnostico/`.
- Pruebas: `t_e9_4_prev` (25), `t_e9_4_diag` (186, con 18 mutantes), `t_e9_4_kb` (9), `t_e9_4_hmi` (10), `browser/t_e9_4_coord` (13), `browser/t_e9_4_visual` (51).
### Cambiado
- Solo supervisa y recomienda: cero escrituras al PLC. Firmware: solo `fw` = `6.7.0-e9.4`. Particiones sin modificar; libre sin asignar 63 744 B.

## [6.6.0-e9.3] — Etapa E9.3: supervisión SCADA (alarmas, eventos, tendencias, historial) (ver `docs/Informe_tecnico_E9_3.md`, `docs/Guia_supervision_E9_3.md`)
### Corregido (auditoría E9.2-B)
- `build_web.js --check` distingue metadatos de entorno (zlib) de diferencias de contenido, sin debilitar controles. `Accept-Encoding` con analizador RFC 9110 (tokens exactos, `*`, `q`, sin coincidencias parciales). Interfaz con tres indicadores separados: ENLACE / PLC·SCAN / DATOS.
### Agregado
- Motor de alarmas ISA-18.2 (HH/H/L/LL/ON/OFF/BADQ, histéresis, retardos, prioridades, reconocimiento, silenciado, fuera de servicio, chattering), registro de eventos, historiador en IndexedDB con calidad y huecos, tendencias multivariable, CSV, indicador global de alarmas y widgets HMI (indicador, lista, tendencia). Ejemplo en `examples/supervision/`.
- Pruebas: `t_e9_3_build` (11), `t_e9_3_alarm` (78), `t_e9_3_hist` (44), `t_e9_3_stress` (6), `t_e9_3_model` (9), `browser/t_e9_3_sup` (63), `browser/t_e9_3_visual` (11), `hostino/t_gzip` (75 ×2).
### Cambiado
- Web: 43 archivos, 401.983 B distribuidos (≈19,8 % de la partición E9 [E]). `fw` = `6.6.0-e9.3`.
### Limitaciones
- Adquisición solo del navegador con la página abierta; reconocimientos locales; hora del navegador; no probado en ESP32 físico ni en Safari/Firefox. **PENDIENTE DE COMPILACIÓN Y VALIDACIÓN EN ESP32 FÍSICO.**

## [6.5.1-e9.2b] — Etapa E9.2-B: optimización del servidor web y consolidación del editor HMI (ver `docs/Informe_optimizacion_GZIP_E9.md`)
### Agregado
- `tools/build_web.js`/`webdist.js`: distribución gzip reproducible de `firmware/data` (−67,0 %: 1.104.142 → 363.883 B) con manifiesto y `--check`; `tools/storage_budget.js`; `handleFile()` sirve `.gz` (Content-Encoding, Vary, ETag/304, 406, 404). Firmware: solo el servidor de archivos y la cadena `fw`; runtime PLC sin cambios.
- Pruebas: hostino `t_gzip` (56 ×2, WebServer real 2.0.17), `t_e9_2b_gzip`, `t_e9_2b_examples`, `browser/t_e9_2b_editor` (57), `t_e9_2b_ejemplos_visual` (77).
- Editor: edición dentro de grupos, cambio de tamaño de selección múltiple girada, imán de tuberías (solo geométrico), alinear/distribuir, aviso de etiquetas ilegibles, paneles para pantallas pequeñas, Operación a pantalla completa, indicador de calidad (sin dato / desconectado).
- Ejemplos: tanque+bomba+válvulas, portón automático, cinta, semáforo (con las herramientas del editor; animaciones ilustrativas, **no** simulación física). Propuesta de persistencia HMI (E9.5): `docs/Arquitectura_persistencia_HMI_E9.md` (sin implementar).
### Cambiado
- Criterios de las 4 baterías de tamaño re-basados sin eliminar controles (`docs/Presupuesto_almacenamiento_E9.md`). Test S3 actualizado a 3 cabeceras recolectadas.
### Limitaciones
- Editar dentro de un grupo descarta la rotación propia del grupo; escalado uniforme a 45°; el imán de tuberías no valida conexión hidráulica. **PENDIENTE DE COMPILACIÓN Y VALIDACIÓN EN ESP32 FÍSICO.** No se publicó en GitHub.

## [6.5.0-e9.2] — Etapa E9.2: editor HMI profesional (ver `docs/Informe_tecnico_E9_2.md`, `docs/Guia_editor_HMI_E9_2.md`)
### Agregado
- **Editor HMI universal** en `scada.html` (pestaña «Editor HMI»): `js/hmi/` (evaluador de expresiones propio sin `eval`, modelo con saneado hostil, enlaces con calidad de dato, renderizador SVG, editor, UI, inspector, aplicación) y `hmi.css`. Primitivas, widgets, capas, grupos, alinear/distribuir, rotar/redimensionar, zoom/paneo/pellizco, imán y guías, deshacer/rehacer, varias pantallas, componentes con parámetros y biblioteca, TAGs de usuario, modos Diseño / Vista previa / Operación, tema claro/oscuro, táctil, exportar/importar `.hmi.json` y SVG.
- `examples/hmi/*.hmi.json` (4 pantallas **construidas con el propio editor**) y `js/hmi/hmi_examples.js` generado.
- Pruebas: `t_e9_2_expr.js`, `t_e9_2_model.js`, `t_e9_2_bind.js`, `mutation_e9_2.sh` (8/8 mutantes muertos), `browser/t_e9_2_editor.py` (71), `t_e9_2_runtime.py` (48), `t_e9_2_visual.py` (33), `browser/build_examples.py`; capturas reales claro/oscuro en `docs/capturas_E9_2/`.
### Corregido (hallazgos de las pruebas nuevas)
- El saneado rechazaba el token de color `@panel2` (valor por defecto del editor); enlaces lineales con `i0 == i1` producían `NaN`; propiedades animadas sin acotar (opacidad > 1); TAGs de usuario sin validar en el modelo (nombres `__proto__`, duplicados, referencias/tipos inválidos).
### Sin cambios
- Firmware (`firmware/*.cpp|.h|.ino`) y todas las pruebas previas. `scada.html` conserva los ids de E9.1 (`lk`, `mode`, `pin`, `arm`, …). **PENDIENTE DE COMPILACIÓN Y VALIDACIÓN EN ESP32 FÍSICO.** No se publicó en GitHub.

## [6.4.1-e9.1d] — Revisión focalizada previa a E9.2 (ver `docs/Revision_focalizada_E9_1D.md`)
### Corregido
- **H7 (RAM)** `plc_tags.cpp`: `tagsFromJSONEx` lee registro por registro (3 pasadas, `StaticJsonDocument<1280>`); desaparece el bloque contiguo de ≈ 92 KB. Mayor petición de heap en el análisis: 0 B (host). Registros > 1024 B se rechazan (`TAGS_ERR_CAP`); JSON estricto.
- **H8 (concurrencia)** `PLC_CORE_MDE.ino`: `apStart()/apStop()` solo se ejecutan desde `loop()` vía `wifiSync()`; `ledTask` solo registra la intención (`wifiToggle()` atómico). `/wifi/toggle` responde antes de que el AP cambie.
- **H9 (`plcMode`)** nuevo `plc_mode.h`: `plcModeGet()/plcModeSet()` atómicos acquire/release (`plc_state.*` sin cambios). TSan escenario B: 0 carreras.
### Agregado (pruebas)
- `t_oom`: cotas de memoria del análisis, 22 pruebas de semántica del lector progresivo, archivo de 2 MiB (mata P05). `t_persist_fault`: escritura corta silenciosa (shim `fsf.silentTruncateAt`; mata P02). `t_threads` escenario D y `check_ap_single_task.py`. `run_hostino.sh`: TSan B exige 0 carreras.
- Mutación de persistencia 7/7 (antes 5/7); C02 actualizado al nuevo accesor.
### Sin cambios
- Todas las pruebas de E9.1-C se conservan. Sigue **PENDIENTE DE COMPILACIÓN Y VALIDACIÓN EN ESP32 FÍSICO**.

## [6.4.0-e9.1c] — Etapa E9.1-C (validación exhaustiva del firmware)
### Corregido (hallazgos de la auditoría; ver `docs/Informe_auditoria_firmware_E9_1C.md`)
- **ALTO — `plc_tags.cpp`**: el identificador local `HEX` colisiona con la macro `HEX` (=16) de `Print.h`; el `.cpp` incluye `SPIFFS.h`/`Arduino.h` y **no habría compilado en el IDE**. Renombrado a `kHexDigits`.
- **ALTO — `PLC_CORE_MDE.ino`**: `typedef ... ScadaPostFn` estaba después de la primera función; el generador de prototipos del IDE 1.8.19 inserta `scadaPost(ScadaPostFn)` antes y falla. Movido al principio del sketch.
- **MEDIO — `scada_cmd.cpp`**: aritmética de tiempo de ancho explícito (`uint32_t`/`int32_t`); antes dependía del ancho de `unsigned long` (correcta en ESP32, no verificable en un host de 64 bits).
- **MEDIO — `plc_control.cpp`/`scada_cmd.cpp`**: STOP y recarga cierran la **sesión** SCADA (`scadaCmdEndSession()`), no solo los bits: en STOP el scan no corre, el lease no vencía y tras ~24,8 días un token viejo habría vuelto a ser vigente. El simulador JS hace lo mismo (equivalencia).
### Agregado
- `tests/hostino/`: compilación de host del `.ino` COMPLETO contra las fuentes REALES de Arduino-ESP32 2.0.17 (WebServer, FS/VFS, WString…) con shims estrictos; pruebas de handlers HTTP reales, fuzz con oráculo, persistencia con inyección de fallos, concurrencia determinista, memoria/OOM, mutación, análisis estático.
- `tests/t_e9_1c_equiv.js`: equivalencia firmware C++ == simulador JS (comparadores con límites, VSET vs VSET, secuencias aleatorias con semilla).

## [6.4.0-e9.1b] — Etapa E9.1-B (auditoría de entrega, consolidación y cierre de infraestructura)
### Agregado
- **VCMD 8 → 16** (V0..V15, nodos `vcmd1..16`) y **consignas numéricas VSET0..7** (nodos `vset1..8`, fuente `VS0..VS7` en Ladder CMP/SCALE/PWM, `POST /api/v1/set`, límites impuestos por el firmware).
- **Runtime único del simulador**: contenedor `simulador.html` + `simulator/sim_single.js` (Web Locks, respaldo BroadcastChannel); una pestaña no dueña no ejecuta ni modifica el PLC (409 `runtime_elsewhere`).
- `plc_tags.cpp`: guardado transaccional con respaldo y restauración; salida en trozos; pruebas C++ reales con ASan en host.
- Pruebas: `t_e9_vset`, `t_e9_tags`, `t_e9_security`, `t_e9_meta` (demuestra que el arnés detecta defectos), navegador real (`tests/browser/t_e9_runtime_unico.py`, 55 comprobaciones, 7 capturas), `tests/verify_clean.sh`, `tests/package-lock.json`.
- Documentos: `Informe_tecnico_E9_1`, `Contrato_API_SCADA_E9_1`, `Arquitectura_runtime_simulador_E9`, `Especificacion_VCMD_VSET`, `Arquitectura_motor_procesos_E9`, `Seguridad_comandos_E9_1`, `Checklist_E9_1`, `Limitaciones_y_pendientes_E9_1`, `baseline_E8_corregida.log`, `resultados_pruebas_E9_1.log`.
### Cambiado (seguridad)
- **Operación remota deshabilitada de fábrica** en el firmware (`SCADA_COMMANDS_ENABLED 0`) y en el simulador (casilla explícita). Nuevo resultado `disabled`. El PIN `0000` es de prueba, no seguridad.
- **`GET /plc/run|stop|reload` eliminado**: ahora `POST` con cabecera `X-PLC-Action: 1` (405 en otro caso). Frena CSRF; no es autenticación.
### Corregido (infraestructura de pruebas)
- Se eliminaron las rutas de máquinas ajenas (`/tmp/jsd`, `/tmp/e7_base_copy`, `/tmp/sz`); `lib/jsdom.js` único.
- `t_e8_theme` A10/C6b y `t_e7_portable` B12 pasaban en vacío: sustituidos por controles reales (SHA-256 de la línea base E8; corpus generado y exigido).
- `run_all.sh` falla si una batería no ejecuta pruebas o si el navegador real no corrió sin `SKIP_BROWSER=1`.
### Limitaciones
- **Sin compilación para ESP32** (el `.ino` y el glue `/api/v1` no están compilados), **sin hardware**, tamaño de firmware y ocupación real de SPIFFS **no medidos**, Arduino CLI **no ejecutado** (bloqueado por el entorno). Ver `docs/Limitaciones_y_pendientes_E9_1.md`.

## [6.4.0-e9.1] — Etapa E9.1 (infraestructura SCADA y TAGs)
### Agregado
- **Bits de comando SCADA `V0..V7`** (nodos `vcmd1..vcmd8`): nueva fuente de señal aditiva en FBD, Ladder (contacto `V0..V7`), IR, decompilador, `.plc`, simulador y firmware. Los proyectos E8 no cambian.
- **Contrato `/api/v1`** (`snapshot`, `info`, `arm`, `renew`, `disarm`, `cmd`), idéntico en simulador y ESP32. Concesión de 10 s con token y PIN, comandos enclavados o momentáneos con TTL, bloqueo por 5 PIN erróneos (30 s), idempotencia por id, rechazo en STOP. Los bits se borran al detener/recargar o al perder la concesión.
- `js/scada/`: registro de TAGs con id estable y escalado configurable, **calidad** (GOOD/UNCERTAIN/BAD/STALE/UNAVAILABLE; nunca 0 para lo desconocido), enlace por polling con timeout/backoff/STALE/scan congelado y ciclo de comandos sin estado optimista (CONFIRMED = bit leído de vuelta).
- `scada.html`: página mínima de supervisión (TAGs automáticos desde `/info`, calidad, comandos). El editor HMI llega en E9.2.
- `firmware/partitions.csv` (4 MB, sin OTA, SPIFFS 2,19 MiB), `tools/check_partitions.js` y documentación de particiones, instalación, SPIFFS, almacenamiento y migración.
- Pruebas: `t_e9_vcmd` (FW real ≡ simulador), `t_e9_fw`, `t_e9_core`, `t_e9_page`, `t_e9_part`.
### Corregido
- La partición SPIFFS *default* de Arduino-ESP32 2.0.17 es `0x160000` (1.441.792 B), no `0x170000` como suponía E8 (verificado contra `default.csv`).
- `tests/run_all.sh` ya no informa éxito si una batería ejecuta 0 pruebas (p. ej. falta jsdom).
### Limitaciones
- Las rutas HTTP del `.ino` **no fueron compiladas con Arduino-ESP32**; la lógica `scada_*.cpp` sí se compiló y probó en host.
- Sin pruebas en hardware. El PIN no es seguridad fuerte. El SCADA no reemplaza una parada de emergencia física; PLC-CORE-MDE no es un PLC de seguridad.

## [6.3.0-rc.1] — Etapa E8 (tema claro y oscuro)
### Agregado
- **Selector de tema** (sol/luna) en la barra superior de Inicio, FBD, Ladder, Monitor, Manual y Acerca de. Inmediato, accesible (`aria-label`, `aria-pressed`, tooltip, foco visible), sin recargar ni tocar el programa, la ejecución ni el PLC.
- `js/ui/theme.js`: aplica el tema antes de pintar (sin parpadeo), lo guarda en `localStorage` (`plc-core-mde.theme`) y sigue funcionando si el almacenamiento no está disponible. Expone `PlcTheme` (`get/set/toggle/onChange/persistent`). Oscuro por defecto.
- `style.css`: bloque `:root[data-theme="light"]` con la paleta clara y variables de canal RGB (`--*-rgb`) para tintes; el oscuro conserva exactamente los valores originales.
- Las páginas, `simulator/sim_panel.js` y `js/ui/memory_panel.js` reemplazan colores `rgba(...)` fijos por variables (en oscuro el resultado es idéntico).
- `tests/t_e8_theme.js` (66 comprobaciones), `tests/visual/visual_check.py` (Chrome real, contraste sobre estilos resueltos) y `tests/visual/capture.py` (capturas comparativas en `docs/capturas_E8/`).
- Docs: `docs/Uso_selector_tema.md`, `docs/Informe_tecnico_E8.md`, `docs/Checklist_pruebas_visuales_E8.md`, `docs/resultados_E8_run_all.txt`.
- `tools/build_web.js` incluye `theme.js` automáticamente (23 archivos; +10.173 B respecto de E7; SPIFFS estimado 49 %).
### Sin cambios
- Firmware C++, pines, motor de ejecución, compiladores, decompiladores, IR, Modbus, API del PLC, formato interno y formato `.plc`, algoritmos de timers/contadores, lógica del simulador y licencia. El HTML que serializa Drawflow no se modificó (los textos `#aaa` se corrigen en claro por CSS).
### Notas
- `TOOL_VERSION` dentro de `plc_project.js` (campo `generator` del `.plc`) se dejó en `6.2.0-rc.1` a propósito para no tocar el módulo del formato.

## [6.2.0-rc.1] — Etapa E7 FINAL (proyectos portables ".plc")
### Agregado
- **Formato de proyecto `.plc`** (`plc_project`, versión 1): JSON versionado y portable con el diagrama editable (FBD o Ladder), el IR compilado como caché informativa, metadatos de compatibilidad y suma de verificación CRC-32. Es un contenedor **externo**: el formato interno del firmware (`/save`, envelope `plc_program`) no cambia. No es PLCopen XML ni IEC 61131-10. Especificación: `docs/Formato_proyecto_PLC.md`.
- `js/project/plc_project.js`: construcción, serialización y validación estricta (límites de tamaño/nodos/renglones, lista blanca de tipos y del HTML de nodos FBD, claves peligrosas, suma de verificación). No usa `eval`, `Function` ni `innerHTML`.
- Editores FBD y Ladder: **Guardar en PLC** (compilar, validar y enviar), **Exportar proyecto** (descarga `.plc`, sin tocar el PLC) e **Importar proyecto** (leer → validar → confirmar → reconstruir el editor). Importar nunca guarda en el PLC: el primer «Guardar en PLC» posterior pide confirmación explícita. En el simulador los mensajes y el botón aclaran que es un PLC **simulado**, no hardware.
- `ladder.html`: `buildLadderEnvelope()` separa la compilación/validación (sin efectos) del envío; `compileAndSend()` conserva el mismo comportamiento. `program.html`: `buildFbdEnvelope()` equivalente para FBD.
- Importación de formatos anteriores: JSON Ladder (`ladder-pro`) y envelopes `plc_program` guardados en el PLC entran por «Importar proyecto» (con advertencia). El export/import JSON Ladder anterior sigue funcionando.
- `examples/Control_Tanque_FBD.plc`, `examples/Control_Tanque_Ladder.plc` (+ `examples/README.md`) y `tools/make_examples.js` (los regenera/verifica con los editores reales).
- `tests/t_e7_portable.js` (+ `tests/portable_lib.js`): ida y vuelta FBD y Ladder entre simulador y servidor embebido (4 combinaciones), compilación equivalente, rechazo de archivos corruptos/incompatibles/enormes/hostiles, protección del programa anterior, sin sobrescritura automática, JSON Ladder anterior, ejecución de lo importado en el firmware real y en el simulador, sincronización de `firmware/data/`.
- `tools/build_web.js` incluye automáticamente `plc_project.js` (22 archivos; +37,9 KB; SPIFFS estimado 48 %).
### Sin cambios
- Firmware (`.ino`, runtime, pines, Modbus), motor de ejecución, diseño eléctrico, manual v3, licencia.

## [6.1.0-rc.1] — Etapa E7 (servidor web embebido completo)
### Agregado
- `tools/build_web.js`: construcción reproducible de `firmware/data/` desde la raíz (sin simulador; rutas aplanadas para SPIFFS; sin Google Fonts; solo recursos referenciados; `--check` para CI). `firmware/data/build_info.json` con tamaños y hashes.
- `js/api/plc_api_esp.js`: adaptador que arma el objeto `/api/memory` desde `/status` + `/nodes` (el firmware no implementa `/api/memory`); mismo mapeo que el simulador.
- `firmware/data/` ahora incluye FBD, **Ladder v4**, monitor, manual, compiladores/decompilador e `ir_check` (≈0,66 MB, 21 archivos). La interfaz anterior se conserva en `web_legacy_E6/`.
- `monitor.html`: badge/botón WiFi (`/wifi/toggle`) de la interfaz embebida anterior (función que no existía en la versión de la raíz).
- `tests/t_e7_web.js` + `tests/esp_mock.js` (ESP32 simulado con las respuestas del firmware): recursos, dependencias, rutas, sin Internet, guardado/carga FBD y Ladder, ejecución del programa guardado en el firmware real compilado en el host.
- `docs/Instrucciones_carga_ESP32.md`, `docs/Checklist_servidor_embebido.md`, `docs/Informe_tecnico_E7.md`.
### Corregido
- `js/compiler/symbol_table.js` (`validate`): comparaba `in1/in2` (índices) con `node.id` y bloqueaba el guardado FBD con un `SELF_LOOP` falso (p. ej. un RS de id 3 alimentado por un NOT creado después, de id 4). Ahora compara con el índice; la autorreferencia real se sigue detectando.
### Sin cambios
- Firmware (`.ino`, runtime, pines, Modbus), diseño eléctrico, manual v3, licencia.

## [6.0.0-rc.1] — Etapa E6 (preparación de entrega)

### Agregado
- `tests/t_e6_audit.js`: auditoría estática (referencias locales de las páginas, sintaxis JS y scripts inline, endpoints usados vs. rutas del firmware, includes del firmware, ruta única de compilación/envío).
- `README.md` reescrito con tabla "implementado vs. previsto" y estado de validación; `CHANGELOG.md`, `VERSION`.
- `manual.html` y `firmware/data/manual.html` (manual en línea): se corrigió la regla falsa "R_TRIG antes del CTU" y el esquema del ciclo de scan (solo texto).
- `docs/`: Manual didáctico v3 (PDF), informe E5, informe técnico E6, checklist de pruebas físicas.

## Etapa E5 — Manual didáctico v3
- Nuevo `docs/Manual_PLC_CORE_MDE_COMPLETO_v3.pdf` (el v2 no se modificó); scripts de reconstrucción en `docs/build_manual/`.
- Corregido el modelo de evaluación descrito (el "snapshot IEC 61131-3" era falso) y la regla "siempre R_TRIG antes del CTU" (CTU/CTD cuentan solo flancos).
- Ejemplos de marcha/paro con paro NC reescritos con `RS(S=arranque, R=NOT paro)`; SCALE con truncamiento hacia cero; PWM 5 kHz/12 bit; CTD con CV=0 al arrancar.
- Capítulos 7 y 8 rotulados como ejercicios didácticos (no seguridad certificada); Capítulo 9 y nodos RDI/RDO/RAI/RAO marcados como conceptuales (no existen en el editor).
- Nuevos Apéndices B (limitaciones y ejercicios no convertibles) y C (registro de cambios). Prueba: `tests/t_e5_manual.js`.

## Etapas E1–E4c — Ladder, conversión, compiladores
- **Compilador (`js/compiler/compiler.js`):** orden de ejecución determinista (igual al del firmware); conexiones resueltas por puerto; variables numéricas Ladder v4; idioma SR(S=X, R=NOT X) tratado como RS (corrección E4b).
- **Verificador IR (`js/compiler/ir_check.js`, nuevo):** oráculo diferencial, validado contra firmware (host) y simulador.
- **Ladder (`ladder_program.js`, `ladder_ast.js`, `ladder_decompiler.js`):** soporte de flancos [P]/[N], CMP, BLINK, AI1/SCALE/PWM, reset de CTU, carga de CTD, bloques reutilizables y XOR expandido; migración de programas de versiones anteriores; validación de renglones; rechazo explícito (con motivo) de lo no convertible: lazos combinacionales, lazos con 2 o más memorias (dependen de los ID internos), entradas sin conectar, etc. Lazos con una sola memoria se admiten y se revalidan.
- **`ladder.html`:** única ruta de compilación (`compileLadder`; se eliminó la caída a `compileLadderAST`, que daba resultados distintos en casos límite); un archivo dañado o una conversión rechazada no sobrescriben el programa abierto, el borrador ni el persistido.
- **Conversión FBD → Ladder → FBD:** probada de forma diferencial (firmware compilado en el host vs. simulador, más el oráculo IR) sobre los programas del manual, un corpus por característica y programas aleatorios. No es una prueba formal de equivalencia.

## Corrección del motor y firmware (Etapas 1–2)
- **`firmware/plc_runtime.cpp` (runtime v6):** cada nodo se evalúa una vez por scan en orden de dependencias (Kahn, desempate por menor ID); los lazos se cortan en el bloque con memoria de menor ID; puertos de entrada por conexión (ya no dependen del orden de los ID); AI1 y SCALE propagan valor entero; SCALE con aritmética entera truncando hacia cero; carga transaccional del programa y capacidades de documento JSON escalonadas.
- **Persistencia (`web_server.cpp`, `storage.cpp`, `plc_control.cpp`):** guardado transaccional (`/program.tmp` + renombrado), recuperación si se cortó la energía entre el borrado y el renombrado, `/load` por `streamFile` (sin copiar el programa a RAM), el programa anterior permanece si el nuevo es inválido o no entra en memoria; el log de arranque ya no vuelca el JSON completo.
- **Simulador (`simulator/plc_sim_runtime.js` v3):** espejo del runtime v6 (mismo orden, puertos, SCALE entero, corte de lazos, carga transaccional).
- **No se modificaron** pines, hardware, comunicación Modbus ni licencia.

## Conocido / sin cambios
- El maestro Modbus existe a nivel de driver; no hay nodos Modbus en editor/compilador/runtime.
- Sin validación en hardware ESP32 (ver `docs/Checklist_pruebas_fisicas.md`).
