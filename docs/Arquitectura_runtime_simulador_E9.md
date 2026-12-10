# Arquitectura del runtime del simulador — E9.1-B

Evidencia: **[V]** verificado (jsdom o Chromium real con Playwright), **[P]** parcial, **[E]** por razonamiento/lectura de código, **[X]** no verificado.

## 1. Problema

El simulador (ejecutado desde GitHub Pages, sin servidor) corre el PLC simulado en JavaScript: un ciclo de scan cada 10 ms, entradas/salidas, temporizadores, VCMD/VSET. Hasta E9.1 **cada página** (programa, Ladder, monitor, SCADA…) cargaba su propio runtime. Abrir el SCADA en otra pestaña producía **dos PLC simulados independientes** con memorias distintas: el SCADA "veía" un PLC que no era el que estaba editando el usuario. Un simulador que muestra dos verdades contradictorias no sirve para enseñar.

**Requisito:** un único runtime vivo por origen, el mismo que ven todas las vistas.

## 2. Alternativas evaluadas

| Alternativa | Idea | Valoración |
|---|---|---|
| **SharedWorker** | El runtime vive en un worker compartido por todas las pestañas | Compartiría el estado de verdad, pero el runtime actual depende de `window`/DOM (paneles, `localStorage`, `fetch` interceptado); habría que reescribir el simulador entero en un worker sin DOM. Además Safari/iOS no lo soportó durante años [E]. **Descartada** por coste y alcance (no se avanzó a E9.2). |
| **Web Locks API** | Un candado exclusivo `plc-core-mde:sim-runtime` elige **qué pestaña es dueña** del runtime | Simple, soportada en Chrome/Edge/Firefox/Safari modernos; el candado se libera solo si la pestaña muere. Solo existe en **contextos seguros** (HTTPS o `localhost`). **Elegida** como mecanismo de elección. |
| **BroadcastChannel** | Mensajes entre pestañas del mismo origen | No da exclusión mutua por sí solo; sirve como **respaldo de elección** (anuncio + espera de 1,5 s) cuando `navigator.locks` no existe. **Usada solo como respaldo.** |
| **Contenedor persistente** | Una página-marco `simulador.html` que posee el runtime y muestra las vistas en un `<iframe>` | Elimina la duplicación en el caso normal: las vistas comparten el `SimState` del contenedor. **Elegida** como diseño principal. |
| **Navegación interna** | Cambiar de vista dentro del contenedor sin recargar | Conserva el estado entre vistas. **Elegida** (es lo que hace el contenedor). |

## 3. Diseño adoptado

1. `simulador.html` es el **contenedor**. Carga el runtime una sola vez y expone `window.__PLC_SHELL = {version, SimState, PLC_MODE, ScadaSim, now, fetch}`.
2. Las páginas dentro del `<iframe>` detectan el contenedor (`SimSingle.embedded`) y **no arrancan runtime propio**: usan el `SimState` del contenedor y delegan todos los `fetch` a `/status`, `/save`, `/plc/*`, `/api/v1/*`… en el `fetch` del contenedor. Un único scan, una única memoria.
3. `sim_single.js` (nuevo) elige el **dueño** con Web Locks (`plc-core-mde:sim-runtime`, modo exclusivo). Si el candado no está, usa BroadcastChannel con espera de 1,5 s.
4. Una pestaña que **no** es dueña es *follower*: no ejecuta el scan; muestra un aviso; `/save`, `/plc/*` y los endpoints de estado devuelven **409 `runtime_elsewhere`** para no modificar nada. Puede **tomar el control explícitamente** (takeover) y entonces la anterior pasa a follower.
5. `performance.now()` tiene un origen distinto por marco; el tiempo compartido es `SimSingle.now()`, de modo que los timeouts del lease del SCADA y los TTL usan la misma referencia.
6. Los controles de ingeniería `/plc/run|stop|reload` aplican la misma regla que el firmware (POST + `X-PLC-Action: 1`); ver `Seguridad_comandos_E9_1.md` §3.

## 4. Qué se conserva y qué se pierde (comportamiento real)

| Acción | Resultado |
|---|---|
| Navegar entre vistas **dentro** del contenedor | El estado (modo RUN/STOP, memoria, VCMD/VSET, temporizadores) **se conserva** [V] |
| Recargar la página (F5) o cerrar todas las pestañas | El runtime **se reinicia**; solo persiste el programa guardado (`localStorage` `plc_program`) [V] |
| Segunda pestaña con el contenedor | Pasa a *follower* con aviso; sin takeover no ejecuta nada [V] |
| Takeover | La nueva pestaña pasa a dueña y arranca; la anterior queda *follower* y **se detiene** [V]. El estado en memoria de la anterior **no se transfiere** [E] |
| Abrir una página suelta antigua (`program.html` sin contenedor) | Sigue corriendo **su propio** runtime (modo heredado) si es la única; si ya hay dueño, espera 1,5 s y pasa a follower [V para el caso follower; la ejecución en solitario es el comportamiento E8, cubierto por jsdom] |
| Cerrar el contenedor mientras otras pestañas siguen | El candado se libera; una pestaña puede ser elegida dueña (el estado **no** se transfiere: se reinicia) [X: no probado en navegador real] |

Es decir: **no hay persistencia del estado del PLC simulado entre recargas**, por diseño; sería una funcionalidad nueva.

## 5. Límites reales de los navegadores

- **Temporizadores en segundo plano:** Chrome (y otros) limitan `setInterval`/`setTimeout` en pestañas ocultas (hasta ~1 s, y más con ahorro de energía). Una pestaña dueña oculta **no mantiene el scan de 10 ms** y los TON/TOF simulados avanzan con la hora real pero con ciclos más espaciados. Esto es una limitación del navegador, no del código; se documenta y **no se trata de eludir** [E; el comportamiento exacto no se midió].
- **Contexto seguro:** `navigator.locks` solo existe en HTTPS/`localhost`. Servir el simulador por HTTP en una IP de la LAN (p. ej. `http://192.168.x.x`) deja solo el respaldo BroadcastChannel. Ese respaldo se probó en Chromium real quitando `navigator.locks` (elección, follower y takeover: comprobaciones 14.1–14.4) [P]; **no** se probó en un origen real no seguro (el intento de servir la página por una IP de red fue denegado por el entorno de pruebas y no se repitió) [X].
- **GitHub Pages** es HTTPS: se usa el camino de Web Locks [E; probado en `localhost` con Chromium real: 55 comprobaciones, 7 capturas en `docs/capturas_E9_1B/`].
- **Safari/iOS** y navegadores antiguos: no probados [X].

## 6. Pruebas

- `tests/browser/t_e9_runtime_unico.py` (Playwright + Chromium del sistema, servidor local en `127.0.0.1`): 55 comprobaciones (numeradas 0.x–14.x) — dueño único, follower, takeover, conservación del estado en navegación interna, reinicio con recarga, 409 en follower, SCADA dentro del contenedor, tema claro/oscuro, enlace perdido. [V]
- `t_e9_core.js`, `t_e9_page.js` (jsdom): `ScadaSim`, `scada.html` de punta a punta. [V]
- Capturas: `docs/capturas_E9_1B/*.png` (7).
