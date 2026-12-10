# Informe técnico — E9.2 (editor HMI profesional) · versión 6.5.0-e9.2

> Estado: **PENDIENTE DE COMPILACIÓN Y VALIDACIÓN EN ESP32 FÍSICO.** E9.2 **no modifica el firmware** (`firmware/*.cpp|.h|.ino` idénticos a E9.1-D); cambia solo la parte web (`js/hmi/`, `hmi.css`, `scada.html`) y, por construcción, `firmware/data/` regenerado con `node tools/build_web.js`. Evidencia: [V] verificado (en host o en Chromium real), [P] parcial, [E] estimado, [X] no verificado. Un resultado de host o de navegador de escritorio **no** equivale a una compilación ni a una ejecución en ESP32.
> Punto de recuperación previo: `PLC-CORE-MDE_E9_1D_INFRASTRUCTURE_FINAL.zip` (SHA-256 `f38376a4…2505ee`), sin modificar. No se publicó nada en GitHub (el repositorio público E8, commit `b11a80f`, queda intacto).

## 1. Qué es
Una herramienta **universal** de diseño de pantallas HMI/SCADA: primitivas gráficas, widgets, componentes con parámetros, capas, varias pantallas, enlaces propiedad⇄expresión sobre TAGs, tres modos (Diseño / Vista previa / Operación), claro/oscuro, táctil, sin Internet. **No contiene lógica de ninguna máquina concreta**: las pantallas de `examples/hmi/` están hechas con el propio editor y usan solo TAGs genéricos.

## 2. Arquitectura (todo en `js/hmi/`, módulos UMD sin dependencias, sin `innerHTML`, sin `eval`/`Function`)
| Módulo | Responsabilidad |
|---|---|
| `hmi_expr.js` | léxico + analizador Pratt propio; lógica de 3 valores; límites (240 car., 120 nodos, prof. 24, 600 pasos); identificadores y miembros en lista blanca |
| `hmi_model.js` | esquema del proyecto, **saneado hostil** (`sanitizeProject`: nunca lanza; descarta y notifica), límites, operaciones puras (agrupar, alinear, distribuir, componentes, instancias) |
| `hmi_bind.js` | enlaces: `direct/linear/bool/steps/enum`; calidad (inválido ⇒ no se aplica; STALE ⇒ se aplica y se atenúa); parámetros de componente; acotado de propiedades |
| `hmi_render.js` | renderizador SVG (tokens de color por tema, patrón de rayado para «inválido», ⏱ para STALE, animaciones por reloj: giro, flujo, parpadeo) |
| `hmi_editor.js` | lienzo, selección, tiradores (con giro), imán/guías, zoom/paneo/pellizco, undo/redo con transacciones, capas, pantallas, componentes |
| `hmi_ui.js` / `hmi_insp.js` | paleta, paneles, popovers/diálogos accesibles, inspector, asistente de enlaces, selector de TAGs, pestaña Datos |
| `hmi_app.js` | orquestación, modos y **comandante** (misma ruta que el resto del SCADA), persistencia, exportar/importar/SVG |
| `hmi_examples.js` | **generado** por `tests/browser/build_examples.py` a partir de `examples/hmi/*.hmi.json` |

**Integración**: un solo runtime (el del simulador/ESP32 vía `ScadaLink`/`ScadaCore`); el editor no abre otro. VCMD/VSET se envían únicamente en modo Operación a través del comandante (concesión armada, confirmación por lectura de vuelta, rechazos con motivo). `scada.html` no contiene `innerHTML =` ni referencias a `/plc/run|stop|reload` (pruebas previas de E9.1 intactas).

**Preparación para el motor de simulación de procesos** (`docs/Arquitectura_motor_procesos_E9.md`): el editor consume TAGs a través de un registro abstracto (`registry`/`getSnap`); los valores de prueba de la pestaña Datos ya inyectan datos con la misma forma `{v, q}` que usará un motor de procesos. **El motor no existe todavía** (solo su contrato de diseño).

## 3. Pruebas (todas conservadas; se agregaron las de E9.2)
| Batería | Qué cubre | Resultado [V] |
|---|---|---|
| `t_e9_2_expr.js` | precedencia, lógica de 3 valores, funciones, hostilidad (`constructor`, `__proto__`, `eval`, `` ` ``, `A[0]`…), límites, `renameRef`, fuzz determinista de 6 000 expresiones (0 excepciones, 0 > 250 ms) | PASS 58 / FAIL 0 |
| `t_e9_2_model.js` | saneado de entradas hostiles, contaminación de prototipos, colores/imágenes, límites, TAGs de usuario, grupos/ungrupos con giro, alinear/distribuir, componentes (parámetros automáticos, instancias), ida y vuelta, **carga íntegra de los 4 ejemplos** y que solo usen TAGs existentes | todas PASS |
| `t_e9_2_bind.js` | modos, saturación, calidad BAD/STALE/UNCERTAIN, sin ceros inventados, `$param` anidados, determinismo | todas PASS |
| `mutation_e9_2.sh` | 8 mutantes (dato inválido→0, STALE sin marca, sin saturar, sin acotar, `@panel2` rechazado, TAG `__proto__`, identificadores peligrosos, límite de longitud) | **8/8 muertos**; 1 mutante equivalente documentado (lineal degenerada: `limitNum` lo cubre) |
| `browser/t_e9_2_editor.py` | 71 comprobaciones con ratón/teclado reales en Chromium: dibujo, selección, marco, flechas, guías, tiradores (también rotado), deshacer/rehacer, grupos, alinear, capas, zoom/paneo, texto en el lugar, pantallas, persistencia/exportar/importar/archivo inválido | PASS 71 / FAIL 0 |
| `browser/t_e9_2_runtime.py` | enlaces con asistente, validación en vivo, simulación local, Vista previa con datos reales del simulador, nivel/rangos/giro/flujo/parpadeo, calidad STALE al detener el enlace, **Operación** (concesión, interruptor, deslizador, entrada, rango, mantener, vset, goto, bloqueos), componentes (crear/instanciar/editar/propagar/borrado bloqueado), TAGs de usuario (alta, duplicado, referencia inválida, recarga) | PASS 48 / FAIL 0 |
| `browser/t_e9_2_visual.py` | claro y oscuro: contraste de texto ≥ 4,5:1, ejemplos cargados y renderizados sin objetos inválidos, **sin desborde horizontal** a 1440/1280/1024/768/390, táctil por CDP (toque, arrastre, pellizco, pulsación larga), pestañas sin recorte, objetivos de toque; genera las capturas | PASS 33 / FAIL 0 |
| `browser/build_examples.py` | construye los ejemplos con el editor y los exporta | PASS |
| Previas | E8/E9/E9.1-B/C/D (Node, hostino, runtime único en Chromium: 55/55) | **todas PASS salvo 4 baterías por presupuesto de tamaño** (ver «Hallazgo abierto») — registro en `docs/resultados_E9_2_run_all.txt` |

### HALLAZGO ABIERTO — presupuesto de tamaño de la web (requiere decisión)
El editor añade ≈ 300 KB (`js/hmi/` ≈ 280 KB + `hmi.css` 21 KB + ejemplos 16 KB): `firmware/data` pasa a **1 055 302 B** (37 archivos), SPIFFS estimada 1 099 264 B. Por eso **fallan 4 baterías previas, que NO se relajaron**: `t_e7_web` A11 (≤ 1 MB y ≤ 70 % de la partición por defecto), `t_e7_portable` A5, `t_e8_theme` A4 (mismo criterio) y `t_e9_part` (3 comprobaciones: web ≤ 40 % de la SPIFFS E9 → hay 47,9 %; ≥ 768 KiB libres al 75 % → hay 606 KiB). Con la partición propia de E9 (2240 KiB) la web ocupa 47,9 % [E]; con la partición por defecto de 1 408 KiB ocupa ≈ 76 % [E]. Salidas posibles (ninguna aplicada, a decidir en la auditoría): (a) minificar el JS en `build_web.js` (se intentó instalar `terser` desde npm y el entorno lo denegó; no se reintentó ni se escribió un minificador propio por riesgo); (b) servir `.gz` desde el firmware (cambio de firmware: obliga a repetir validación de host); (c) cargar el editor solo bajo demanda (separar páginas); (d) reajustar explícitamente los presupuestos con su aprobación. **No es una medición en ESP32**: las cifras son estimaciones de host.

### Defectos encontrados POR las pruebas nuevas y corregidos
1. **`@panel2` rechazado por el saneado** (regex `@[a-z]{2,10}` no admitía dígitos): al cargar un proyecto, los rellenos con el token `@panel2` —el valor por defecto del propio editor— se descartaban en silencio. Corregido (`@[a-z][a-z0-9]{1,9}`); la prueba de ejemplos y el mutante M6 lo vigilan.
2. **Enlace lineal con rango degenerado (`i0 == i1`)** producía `NaN` aplicado a la propiedad; ahora se marca inválido.
3. **Propiedades sin acotar** (opacidad 7 por un enlace): ahora se acotan al rango de la propiedad.
4. **TAGs de usuario sin validar en el modelo** (nombre `__proto__`, `1mal`, duplicados, referencia o tipo inválidos): ahora se descartan al cargar (y ScadaCore los vuelve a validar al registrarlos).
5. **Pestañas recortadas** a 1024 px; **posición de objetos en ejemplos** (el editor coloca por el centro) y **TAGs inexistentes** (DI2/AI1) en una primera versión de los ejemplos: el motor los marcó correctamente como inválidos (rayado) — comportamiento deseado; los ejemplos se rehicieron con TAGs reales.

## 4. Capturas reales (`docs/capturas_E9_2/`, Chromium + simulador real)
Editor vacío, los 4 ejemplos en Diseño y (dos de ellos) Vista previa, Operación, pestañas Enlaces / Datos / Componentes, responsivo 768 y 390, táctil 1024 — **cada una en tema claro y oscuro** (`*_light.png`, `*_dark.png`). Más: `editor_mecanica.png`, `preview_nivel.png`, `preview_stale.png`, `operacion.png`, `componentes.png`.

## 5. Límites y lo NO verificado (ver `Limitaciones_y_pendientes_E9_2.md`)
- **[X] ESP32**: ni compilación, ni ejecución, ni SPIFFS real, ni heap real, ni tamaño de firmware. La web de E9.2 pesa 1 030 KiB en `firmware/data` (37 archivos); la ocupación de SPIFFS (≈ 76 % de la partición por defecto) es **estimación [E]**, no medición.
- **[X]** cppcheck, `-m32`/multilib y Arduino CLI siguen sin poder ejecutarse en este entorno.
- Solo se probó **Chromium** de escritorio (y táctil emulado); no Safari/iOS, Firefox ni pantallas táctiles reales.
- El proyecto HMI se guarda en el **navegador** y en archivos exportados; el **firmware no lo almacena** (sin endpoint, por decisión: E9.2 no toca el firmware).
- **No es un PLC de seguridad**; el PIN 0000 no es seguridad; operación remota desactivada de fábrica (`SCADA_COMMANDS_ENABLED 0`).

> Addendum E9.2-B: el hallazgo de presupuesto de tamaño quedó resuelto sin eliminar controles; ver `Informe_optimizacion_GZIP_E9.md` y `Presupuesto_almacenamiento_E9.md`.
