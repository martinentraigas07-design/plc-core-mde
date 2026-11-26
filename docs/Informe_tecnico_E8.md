# Informe técnico — E8: tema claro y oscuro (PLC-CORE-MDE 6.3.0-rc.1)

Base: E7 FINAL (6.2.0-rc.1). No se publicó nada en GitHub. No se compiló firmware ni se probó hardware ESP32.

## 1. Archivos modificados
**Nuevos:** `js/ui/theme.js`, `tests/t_e8_theme.js`, `tests/visual/visual_check.py`, `tests/visual/capture.py`, `docs/Uso_selector_tema.md`, `docs/Checklist_pruebas_visuales_E8.md`, `docs/Informe_tecnico_E8.md`, `docs/resultados_E8_run_all.txt`, `docs/capturas_E8/` (32 PNG).
**Editados:** `style.css` (variables, bloque claro, botón), `index.html`, `program.html`, `ladder.html`, `monitor.html`, `manual.html`, `about.html` (script `theme.js` en `<head>`; `rgba(...)` fijos → variables), `simulator/sim_panel.js` y `js/ui/memory_panel.js` (colores/sombras → variables), `tests/run_all.sh` (+ `t_e8_theme`), `README.md`, `CHANGELOG.md`, `VERSION` (6.3.0-rc.1), `firmware/data/` (regenerado con `tools/build_web.js`).
**Sin tocar** (verificado por diff contra E7 y por `t_e8_theme` A10): `editor.js`, `js/compiler/*`, `js/ladder/*`, `js/project/*` (formato `.plc`), firmware C++, pines, motor, IR, Modbus, API, ejemplos `.plc`, licencia.

## 2. Decisiones de diseño
- **Variables CSS centralizadas.** `:root` conserva los valores oscuros originales; `:root[data-theme="light"]` los sobrescribe (mayor especificidad, también vence al `:root` local de `index.html`). Los tintes usan canales (`--green-rgb` → `rgba(var(--green-rgb),.15)`), de modo que cada tinte se re-tematiza sin duplicar hojas.
- **Sin parpadeo:** `theme.js` es un script bloqueante en `<head>` que fija `data-theme` antes de pintar.
- **Persistencia** en `localStorage` (`plc-core-mde.theme`) con `try/catch`; valores inválidos se ignoran; sin almacenamiento sigue funcionando en la pestaña.
- **Botón:** segmentado sol/luna, en la `.topbar` si existe; flotante arriba a la derecha en Inicio y Acerca de (no tienen barra).
- **Drawflow intacto:** el HTML de nodo con `#aaa` lo generan `editor.js`/`compiler.js` y se serializa en el `.plc` con lista blanca; no se cambió. En claro se corrige por selector de atributo (`[style*="#aaa"]`) en CSS. Por eso los proyectos de ambos temas son byte a byte iguales (probado).
- **Claro:** fondos #eef1f5/#ffffff, texto #16202e, azul industrial #0b57b0 para lo interactivo, verde #0a7236 activo, rojo #c01530 error, ámbar #9a5200/#7a5500 advertencia/salidas. Cables FBD más gruesos (3 px, opacidad 1) y grilla más visible. El logo (JPEG con fondo negro) va en un recuadro oscuro redondeado.
- **Estados sin depender solo del color:** se conservaron los indicadores existentes (texto 0/1, RUN/STOP, bordes, símbolos de contactos/bobinas); el tema no los elimina. No se agregaron funciones nuevas.
- **Texto auxiliar con colores de borde** (`color:var(--border2)` inline en la tira de estado de Ladder) → en claro se remapea a `--text-dim` por CSS.

## 3. Contraste calculado (referencia WCAG 2.2 AA; no se declara cumplimiento formal)
Tema claro, ratio sobre blanco / panel2 / bg / bg2:
| Color | Valor | Ratios |
|---|---|---|
| texto | #16202e | 16.40 / 14.87 / 14.48 / 13.32 |
| texto medio | #374a5e | 9.12 / 8.26 / 8.05 / 7.40 |
| texto tenue | #56677a | 5.81 / 5.26 / 5.12 / 4.72 |
| ámbar (accent) | #9a5200 | 5.86 / 5.32 / 5.18 / 4.76 |
| azul (accent2) | #0b57b0 | 6.99 / 6.34 / 6.17 / 5.68 |
| verde | #0a7236 | 6.05 / 5.48 / 5.34 / 4.91 |
| rojo | #c01530 | 6.19 / 5.61 / 5.47 / 5.03 |
| amarillo oscuro | #7a5500 | 6.72 / 6.09 / 5.93 / 5.45 |
| violeta/púrpura/cian | #5b3fd0 / #7a3aa8 / #075f86 | ≥ 5.56 |
| borde de componente | #7d8da0 | **3.39** / 3.08 / 2.99 / 2.76 |

El borde de componente cumple 3:1 solo sobre blanco; sobre los fondos grisáceos queda entre 2.76 y 3.08 (**no alcanza 3:1**). Es una limitación declarada. Además `visual_check.py` mide en Chrome real el contraste de todo texto visible resuelto (combinaciones únicas por página) y exige ≥ 4.5:1 en las 6 páginas. No se midió el tema oscuro (se conserva el original) ni el contraste de gráficos/iconos uno por uno.

## 4. Resultados reales de pruebas
- **34 baterías** (`docs/resultados_E8_run_all.txt`, ejecutadas en una copia limpia del proyecto, firmware de host recompilado): **todas PASS, 0 FAIL**. Son las 33 previas + `t_e8_theme` (66 comprobaciones).
- `t_e8_theme` cubre los 15 puntos: oscuro por defecto; pasar a claro y volver; persistencia (6 páginas); navegación; FBD abierto; Ladder abierto; cambio durante RUN (no se envían run/stop/save/program); preservación de estado/parámetros (Drawflow y renglones idénticos, nada guardado en el PLC); export/import `.plc` desde ambos temas (idénticos salvo `generator`); compatibilidad con ejemplos E7 (byte a byte); sin errores JS; sin Internet (firmware/data sin CDN ni fuentes externas); sincronización `build_web --check`; `localStorage` bloqueado y valor hostil.
- **Navegador real** (Chrome + Playwright, `visual_check.py`, 30 comprobaciones, TODO OK): fondo oscuro original exacto, botón accesible y de tamaño usable, clic/F5/persistencia, contraste resuelto ≥ 4.5:1 en 6 páginas, cambio de tema en RUN sin alterar nodos/conexiones/programa guardado/modo, `localStorage` bloqueado, sin peticiones externas nuevas, sin errores JS.
- **Capturas comparativas** (32 PNG, escritorio 1366×800 y móvil 390×844, claro y oscuro): Inicio, FBD con programa, Ladder con programa, Monitor, Manual, Acerca de, panel del simulador (FBD/Ladder/Monitor) y panel de memoria. Revisadas por mí visualmente; **no** sustituyen una inspección humana final.
- Hallazgos corregidos durante la etapa: campo de nombre de proyecto del FBD que quedaba oscuro (usaba `--bg3`, no definida), enlace de licencia con azul por defecto, texto `#888` del pie de Acerca de, texto de la tira de estado de Ladder con color de borde.

## 5. Almacenamiento (`firmware/data`)
E7: 22 archivos, 697.890 B, SPIFFS estimado 725.248 B (48 %). E8: **23 archivos, 708.063 B (+10.173 B), SPIFFS estimado 736.768 B (49 %)**. Por archivo: `style.css` +4.866 B, `theme.js` +3.986 B (nuevo; nombre plano de 8 caracteres), `ladder.html` +396, `monitor.html` +300, `program.html` +212, `memory_panel.js` +122, resto < 115 B cada uno. Sin fuentes, CDN ni librerías nuevas.

## 6. Limitaciones y cosas NO realizadas
- **No se probó en ESP32 físico** ni por WiFi AP real; solo el servidor embebido simulado (mock) y el firmware compilado en el host. No se compiló el firmware C++ (sin toolchain aquí).
- Solo Chrome (Playwright) como navegador real; no Firefox/Safari ni tablet/teléfono físicos (el móvil se emula por viewport). `color-scheme` y fuentes pueden variar.
- No se inspeccionaron visualmente todos los modales/diálogos, TAGs, configuración del sistema ni Modbus RS485 en ambos temas (se rigen por las mismas variables, pero **falta revisión humana**; ver checklist). La batería automática solo verifica contraste de texto.
- Con el simulador en la barra angosta (≈1366 px o menos) la barra del FBD ya desbordaba en E7 (se corta «Exportar»); el botón de tema queda fuera de vista hasta desplazar. Problema **preexistente**, no corregido (fuera del alcance); en Ladder móvil la barra se envuelve y el botón es visible.
- Los ejemplos `examples/*.plc` de E7 traen **todos los nodos FBD en (100,100)** (apilados). Es preexistente y no se corrigió; las capturas reacomodan los nodos solo en memoria.
- El borde de componente en claro no alcanza 3:1 sobre los fondos grisáceos (§3). El panel flotante del simulador tapa contenido en móvil (preexistente).
- `TOOL_VERSION` del formato `.plc` sigue en 6.2.0-rc.1 (no se tocó el módulo del formato).
- El logo es un JPEG con fondo negro; en claro se muestra en recuadro oscuro (decisión de diseño, no se recreó el logo).
- La raíz (simulador) conserva su enlace a Google Fonts de etapas previas (sin Internet usa fuente local); `firmware/data` no lo incluye.

## 7. Riesgos de regresión
- Cambios en `rgba(...)`→variables: en oscuro los valores son idénticos (comprobado el fondo original y las capturas), pero un error de variable no definida solo se vería como color fallback; revisar visualmente tras cualquier edición.
- Reglas de atributo `[style*=...]` en claro dependen de las cadenas inline actuales (`#aaa`, `#888`, `color:var(--border2)`); si cambian, se perdería la corrección (solo estética).
- `theme.js` debe seguir siendo el primer script de `<head>` (lo verifica A1) y `build_web.js` debe regenerarse tras tocar páginas (lo verifica A2).
- Nuevos estilos con colores fijos en una hoja futura se verían mal en el otro tema.

## 8. Reproducir
`ARDUINOJSON=/ruta/ArduinoJson/src sh tests/run_all.sh`; capturas: `python3 tests/visual/capture.py [dir]` (requiere `pip install playwright` y Chrome/Chromium, `CHROME_PATH` opcional); `node tools/build_web.js --check`.
