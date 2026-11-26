# Selector de tema claro / oscuro (E8)

**Dónde está:** en la barra superior de cada página (FBD, Ladder, Monitor, Manual). En Inicio y Acerca de, que no tienen barra, es un botón flotante arriba a la derecha.

**Cómo se usa:** un clic alterna entre **claro** (sol) y **oscuro** (luna). El segmento resaltado indica el modo activo; el tooltip y el `aria-label` lo repiten con palabras. Se opera con mouse, toque o teclado (Tab + Enter/Espacio).

**Qué hace y qué no:**
- Cambia solo la apariencia; no recarga, no recompila, no guarda, no toca RUN/STOP, entradas/salidas, timers, contadores, TAGs ni el programa abierto.
- Sin preferencia guardada, el tema es **oscuro**.
- La preferencia vive en `localStorage` del navegador (clave `plc-core-mde.theme`, valores `light` / `dark`). No viaja al PLC ni al archivo `.plc`; un proyecto exportado en un tema es idéntico al exportado en el otro.
- Si el navegador bloquea `localStorage` (modo privado, política), el botón sigue funcionando en esa pestaña pero no se recuerda al recargar.
- Varias pestañas abiertas se sincronizan por el evento `storage`.
- El simulador (GitHub Pages) y el servidor del ESP32 guardan la preferencia por separado porque son orígenes distintos.

**Para desarrolladores:** `PlcTheme.get()`, `.set('light'|'dark')`, `.toggle()`, `.onChange(fn)`, `.persistent()`. Los colores salen de variables CSS en `style.css`; no uses colores fijos en estilos nuevos.
