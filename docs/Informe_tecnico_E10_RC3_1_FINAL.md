# Informe técnico — PLC-CORE-MDE E10 RC3.1 FINAL (6.10.0-rc.3.1 — E10 RC3.1)

Actualización **dirigida** sobre E10 RC3 FINAL (no es E11). Paquete: `PLC-CORE-MDE_E10_RC3_1_FINAL.zip`. Base conservada intacta: `PLC-CORE-MDE_E10_RC3_FINAL.zip` (SHA-256 `ad2a4a7b…fd51`, sin modificar). **No se publicó nada en GitHub.**

## 1. Qué se probó y qué NO (separación obligatoria)

| Nivel | Estado |
|---|---|
| Pruebas Node (lógica, compiladores, formatos) | Ejecutadas (`tests/run_all.sh`, ver §7) |
| Firmware compilado en host (`tests/hostfw`) | Ejecutado |
| Pruebas de navegador (Chromium con runtime virtual del simulador) | Ejecutadas, incluidas las nuevas RC3.1 |
| Emulación táctil de Chromium (toques/`has_touch`, DPR 1–3,75) | Ejecutada — **no** es un dispositivo táctil físico |
| Compilación real del firmware para ESP32 | **NO realizada** (sin toolchain; solo se cambió la cadena de versión en `scada_api.cpp`) |
| Validación física en ESP32 | **NO realizada** |
| Validación en Raspberry real (kiosco, pantalla táctil real) | **NO realizada** |
| Pantalla Android real | **NO disponible**: se usó el equivalente medido 746×360 @ DPR 3 (y 689×332@3,25, 640×308@3,5, 597×288@3,75) |

## 2. Diagnóstico de los problemas reportados (capturas Android del portón)

1. **Barras enormes**: el contenedor del simulador y la HMI mostraban dos barras; a 746×360@3 sumaban ≈ 39 % del alto. Ahora la del contenedor se oculta en la HMI y la barra de la HMI mide 42–46 px (≈ 12 % a 746×360).
2. **Lienzo pequeño**: el área sobrante la ocupaban barras y avisos; ahora `min(w/W, h/H)` con ResizeObserver (≥ 95 % del máximo proporcional en 17 viewports, §3).
3. **Avisos grandes**: toast sin deduplicar ni límite; ahora marca breve junto al control para éxitos y aviso con causa para errores (máx. 3, persistencia 6,5 s, tocar para descartar).
4. **«SIN DATO» del portón**: causa raíz — la configuración del modelo de proceso no se restauraba al recargar el simulador (las variables `MV` quedaban sin fuente). Corregido con persistencia (`plc-core-mde.sim.model`) que restaura **cargado y detenido**, sin arrancar solo ni tomar entradas. Un valor «0 %» con el modelo detenido es el estado inicial del modelo, **no** una medición; nunca se sustituye un dato desconocido por 0 inventado.

## 3. Matriz de viewports medida (portón, Chromium)

| Viewport | Barra | Lienzo | Escala | Uso del máximo | Área del viewport |
|---|---|---|---|---|---|
| 480x320@1 | 42 px | 472x266 | 0.369 | 0.983 | 82 % |
| 640x360@1 | 42 px | 551x310 | 0.431 | 0.975 | 74 % |
| 800x360@1 | 42 px | 551x310 | 0.431 | 0.975 | 59 % |
| 800x480@1 | 46 px | 757x426 | 0.592 | 0.982 | 84 % |
| 854x480@1 | 46 px | 757x426 | 0.592 | 0.982 | 79 % |
| 1024x600@1 | 46 px | 971x546 | 0.758 | 0.986 | 86 % |
| 1280x720@1 | 46 px | 1184x666 | 0.925 | 0.988 | 86 % |
| 1366x768@1 | 46 px | 1269x714 | 0.992 | 0.989 | 86 % |
| 1920x1080@1 | 46 px | 1824x1026 | 1.425 | 0.992 | 90 % |
| 2560x1080@1 | 46 px | 1824x1026 | 1.425 | 0.992 | 68 % |
| 746x360@3 | 42 px | 551x310 | 0.431 | 0.975 | 64 % |
| 689x332@3.25 | 42 px | 501x282 | 0.392 | 0.972 | 62 % |
| 640x308@3.5 | 42 px | 459x258 | 0.358 | 0.97 | 60 % |
| 597x288@3.75 | 42 px | 423x238 | 0.331 | 0.967 | 59 % |
| 360x640@2 | 46 px | 352x198 | 0.275 | 0.978 | 30 % |
| 480x854@2 | 46 px | 472x266 | 0.369 | 0.983 | 31 % |
| 412x915@2.6 | 46 px | 404x227 | 0.316 | 0.981 | 24 % |

Detalle: `capturas_RC3_1/metricas_viewports.json`. Antes/después: `capturas_RC3_1/antes_despues/`.

## 4. Cambios por área
(Ver CHANGELOG 6.10.0-rc.3.1.) Barra única con compactación medida c1–c9; `__hmi.metrics()`; notificaciones `U.mark`/`U.toast`; liberación de comandos mantenidos (blur, pagehide, visibilitychange, fullscreenchange, lostpointercapture, touchcancel); API del contenedor (`pages/current/panelVisible/togglePanel/modelState`); persistencia del modelo; ubicación escalonada de bloques FBD y objetos SCADA nuevos; lista de TAGs de tendencias accesible.

## 5. Defectos reales hallados y corregidos
- `simulator/plc_sim_scan.js`: `_fakeResponse().json()` siempre devolvía `{}` para cuerpos de texto → `/load` sin programa → el export integral decía «no hay programa».
- Programa viejo del espacio de trabajo prevalecía sobre el guardado desde FBD/Ladder en el export integral (corregido al guardar: se limpia `plc-core-mde.workspace.program`).
- Bloques FBD y objetos SCADA nuevos apilados; selector de TAGs de tendencias inalcanzable en pantallas bajas.
- Prueba H1 de RC3 (verificaba el área de forma indirecta): reescrita con medición real + pruebas negativas (si el ajuste se rompe, falla).

## 6. Prueba E2E con proyectos nuevos (`t_e10_rc3_1_e2e_new_project.py`)
Navegador limpio, desde el portal público, **solo con la interfaz visible** (JS únicamente para leer/medir): A motor marcha/paro (FBD), B llenado con Ladder + alarma, C control proporcional con PWM + tendencia; exportación, recuperación en contexto limpio (importación → aplicar → cargar sin ejecutar → RUN), ciclo de modificación, FBD→Ladder con equivalencia funcional, 12 objetos de la biblioteca SCADA agregables y vinculables, validación táctil de A, B, C en 800×480, 1024×600, 1366×768 y 746×360@3, negativas (TAG inexistente, proyecto dañado, STOP). Proyectos exportados: `examples/nuevos_RC3_1/`. Evidencia: `docs/capturas_RC3_1/e2e/`. Hallazgos de usabilidad: `hallazgos_e2e.json` y la guía `Guia_recorrido_proyecto_nuevo_RC3_1.md`.

## 7. Resultado de la regresión
`tests/run_all.sh` completo sobre el árbol RC3.1: **101 baterías Node, 26 baterías de firmware compilado en host (con mocks; NO es compilación ESP32) y todas las baterías de navegador: 127 baterías con veredicto OK, 0 fallidas** (la última pasada completa tuvo una fallida, `t_e10_s2_sim_hmi`, cuyo criterio no cambió; solo se adaptó el camino de vuelta a Inicio al menú ☰ porque la barra del contenedor ya no existe en la HMI, y se repitió sola: 10/10). Nuevas: `t_e10_rc3_1_ui` 114/114, `t_e10_rc3_1_e2e_new_project` 99/99 (A, B, C, R, N, M, F, L, V).
Ajustes de pruebas heredadas, sin debilitar criterios: `t_e10_rc3_s2_ui` (H1), `t_e10_public_entry` y `t_e10_s2_sim_hmi` (barra única), `t_e9_2_runtime` (la confirmación es ahora una marca `.hmi-mark` de 2,2 s; se sigue exigiendo el texto «confirmado» y la lectura de vuelta del bit).
Defectos que la regresión reveló y se corrigieron en el producto: los ejemplos publicados cambiaban de posición de nodos por la cascada FBD (ahora los constructores la desactivan: ejemplos byte-idénticos, `--check` OK) y `hmi.html` nombraba una página solo-simulador (el firmware no debe referenciarla; ahora la abre `__PLC_SHELL.openModel()`).

## 8. Limitaciones conocidas
- Sin compilación ESP32 ni validación física/Raspberry (ver §1).
- Los textos explicativos largos del ejemplo portón (parte inferior de su HMI) pueden recortarse en anchos muy pequeños; pendiente de moverlos al Manual/ventana informativa (fuera del alcance dirigido).
- Con el modelo detenido sus variables muestran el valor inicial (p. ej. 0 %).
- Hallazgos UX no corregidos: FBD declara «compilado y validado» con entradas sin conectar; pestaña Proyecto dice «ninguno en el espacio de trabajo» con programa en el PLC simulado; «cambios sin guardar» se reinicia al cambiar de página; Ladder exige repetir el NC de paro en cada rama; el selector de TAGs lista `MV` (solo simulador) también para proyectos físicos. Se proponen para la siguiente etapa, no se ampliaron sin autorización.
- Comunicación perdida: no hay medio en la interfaz para simularla, por eso no se probó en el E2E (sí en pruebas heredadas).

## 9. Lo que NO se tocó
Runtime, compiladores FBD/Ladder, convertidores, IR, GPIO, hardware, Modbus RS485, particiones, contrato PWM, autenticación, persistencia en el PLC, seguridad de STOP y formatos de proyecto. En firmware solo cambia la cadena de versión de `scada_api.cpp`.

## 10. Verificación limpia del ZIP
Extraído en un directorio vacío y ejecutado `verify_clean.sh`: todas las baterías OK salvo `t_e9_6_examples_ui` (59/60) en esa pasada; repetida dos veces de forma aislada en el mismo árbol limpio dio 59/59 y 59/59, y pasó en la regresión del árbol de trabajo. Se considera una intermitencia de temporización bajo carga (no reproducible); queda anotada, no oculta. Hashes de los cinco ZIP anteriores: sin cambios.
