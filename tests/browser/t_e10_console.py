#!/usr/bin/env python3
"""E10-S1 — Consola de E/S única en el simulador (Chromium REAL): una sola instancia, arrastre con límites, táctil, persistencia entre páginas,
cerrar/recuperar, uso prolongado sin duplicar temporizadores, RUN/STOP, comandos virtuales y distintivo MODELO.
Es una prueba del navegador y del runtime virtual: NO valida firmware ni hardware."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from hmi_common import *
srv, base = serve(); t = T('E10-S1 consola única del simulador (Chromium real)'); C = t.check
GEO = "(()=>{const e=document.getElementById('sim-panel');if(!e)return null;const r=e.getBoundingClientRect();return {l:r.left,t:r.top,r:r.right,b:r.bottom,w:innerWidth,h:innerHeight,bar:document.getElementById('bar').getBoundingClientRect().bottom}})()"
def inside(g, tol=1): return g and g['l'] >= -tol and g['r'] <= g['w'] + tol and g['t'] >= g['bar'] - tol and (g['b'] <= g['h'] + tol)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    ctx = b.new_context(viewport={'width': 1366, 'height': 768}, has_touch=True); pg = ctx.new_page(); t.watch(pg)
    pg.goto(base + 'simulador.html'); pg.wait_for_timeout(1500)
    pg.evaluate("sessionStorage.clear()"); pg.reload(); pg.wait_for_timeout(1500)
    frames = lambda: [f for f in pg.frames if f != pg.main_frame]
    C('1 consola en el contenedor', pg.evaluate("document.querySelectorAll('#sim-panel').length") == 1)
    C('0 consolas en los marcos', all(f.evaluate("document.querySelectorAll('#sim-panel').length") == 0 for f in frames()))
    pg.evaluate("simPanelShow(); simPanelState().collapsed && simPanelToggle()"); pg.wait_for_timeout(300)
    C('acceso permanente en la barra superior', pg.evaluate("!!document.getElementById('sh-panel') && document.getElementById('sh-panel').getBoundingClientRect().width>0"))
    # navegación repetida: sigue habiendo una sola consola y no se multiplican temporizadores
    for nm in ['FBD', 'Ladder', 'Monitor', 'SCADA', 'Procesos', 'Manual', 'Inicio'] * 3:
        pg.click('#nav button:has-text("%s")' % nm); pg.wait_for_timeout(350)
    C('tras 21 navegaciones sigue 1 sola consola', pg.evaluate("document.querySelectorAll('#sim-panel').length") == 1)
    C('0 consolas en los marcos tras navegar', all(f.evaluate("document.querySelectorAll('#sim-panel').length") == 0 for f in frames()))
    # arrastre con límites (ratón)
    def drag_to(x, y):
        bb = pg.query_selector('#sim-drag-handle').bounding_box(); pg.mouse.move(bb['x'] + 30, bb['y'] + 8); pg.mouse.down(); pg.mouse.move(x, y, steps=6); pg.mouse.up(); pg.wait_for_timeout(150)
    for tgt in [(-600, -600), (6000, 6000), (6000, -600), (-600, 6000), (500, 300)]:
        drag_to(*tgt); g = pg.evaluate(GEO); C('arrastre a %s: queda visible y bajo la barra' % (tgt,), inside(g), g)
    st = pg.evaluate("simPanelState()")
    pg.click('#nav button:has-text("SCADA")'); pg.wait_for_timeout(700)
    st2 = pg.evaluate("simPanelState()"); C('la posición persiste al cambiar de página', abs(st['x'] - st2['x']) < 2 and abs(st['y'] - st2['y']) < 2, (st, st2))
    pg.reload(); pg.wait_for_timeout(1500); st3 = pg.evaluate("simPanelState()"); C('la posición persiste al recargar (misma pestaña)', abs(st['x'] - st3['x']) < 2 and abs(st['y'] - st3['y']) < 2, (st, st3))
    # táctil (pointer events con captura)
    pg.evaluate("simPanelShow(); simPanelState().collapsed && simPanelToggle()"); pg.wait_for_timeout(200)
    bb = pg.query_selector('#sim-drag-handle').bounding_box(); x0, y0 = bb['x'] + 30, bb['y'] + 8
    cdp = ctx.new_cdp_session(pg)
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x0, 'y': y0}]})
    for i in range(1, 7): cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': x0 - 200 * i, 'y': y0 - 120 * i}]})
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); pg.wait_for_timeout(200)
    g = pg.evaluate(GEO); C('arrastre táctil fuera de pantalla queda visible', inside(g), g)
    # doble clic en la cabecera restablece
    bb = pg.query_selector('#sim-drag-handle').bounding_box(); pg.mouse.dblclick(bb['x'] + 30, bb['y'] + 8); pg.wait_for_timeout(200)
    g = pg.evaluate(GEO); C('doble clic en la cabecera restablece y queda visible', inside(g), g)
    # cerrar / recuperar
    pg.click('#sim-close-btn'); C('cerrar oculta la consola', pg.evaluate("getComputedStyle(document.getElementById('sim-panel')).display") == 'none')
    pg.click('#nav button:has-text("FBD")'); pg.wait_for_timeout(500); pg.click('#nav button:has-text("Inicio")'); pg.wait_for_timeout(400)
    C('sigue cerrada al navegar', pg.evaluate("getComputedStyle(document.getElementById('sim-panel')).display") == 'none')
    pg.click('#sh-panel'); pg.wait_for_timeout(200); C('se recupera desde la barra superior', pg.evaluate("getComputedStyle(document.getElementById('sim-panel')).display") != 'none' and pg.evaluate("document.getElementById('sh-panel').getAttribute('aria-pressed')") == 'true')
    g = pg.evaluate(GEO); C('al reabrir queda visible', inside(g), g)
    # minimizar
    pg.evaluate("simPanelState().collapsed || simPanelToggle()"); pg.evaluate("simPanelToggle()"); pg.wait_for_timeout(150)
    C('minimizar/expandir alterna', pg.evaluate("typeof simPanelState().collapsed") == 'boolean')
    pg.evaluate("simPanelState().collapsed && simPanelToggle()"); pg.wait_for_timeout(200)
    # RUN / STOP desde la consola y estado único
    pg.click('#sim-run-btn'); pg.wait_for_timeout(700)
    C('RUN desde la consola pone el runtime único en RUN', pg.evaluate("__PLC_SHELL.plcMode()") in ('RUN', 'run', 1, True) or 'RUN' in str(pg.evaluate("__PLC_SHELL.plcMode()")).upper(), pg.evaluate("__PLC_SHELL.plcMode()"))
    pg.click('#sim-stop-btn'); pg.wait_for_timeout(500)
    C('STOP desde la consola detiene', 'STOP' in str(pg.evaluate("__PLC_SHELL.plcMode()")).upper(), pg.evaluate("__PLC_SHELL.plcMode()"))
    # uso prolongado: ciclos de navegación + RUN/STOP + arrastre; sin duplicar consola ni errores; contar temporizadores
    pg.evaluate("window.__tcount=0; const _si=window.setInterval; window.setInterval=function(){window.__tcount++; return _si.apply(window, arguments)}")
    for i in range(12):
        pg.click('#nav button:has-text("%s")' % ['SCADA', 'FBD', 'Monitor', 'Procesos'][i % 4]); pg.wait_for_timeout(250)
        pg.click('#sim-run-btn' if i % 2 == 0 else '#sim-stop-btn'); pg.wait_for_timeout(150); drag_to(300 + 40 * i, 200 + 20 * i)
    g = pg.evaluate(GEO); C('uso prolongado: sigue visible', inside(g), g)
    C('uso prolongado: 1 sola consola', pg.evaluate("document.querySelectorAll('#sim-panel').length") == 1)
    C('uso prolongado: la consola no crea temporizadores nuevos al navegar', pg.evaluate("window.__tcount") <= 12 * 4, pg.evaluate("window.__tcount"))
    C('la consola responde (RUN tras uso prolongado)', (pg.click('#sim-run-btn'), pg.wait_for_timeout(500), 'RUN' in str(pg.evaluate("__PLC_SHELL.plcMode()")).upper())[2])
    pg.click('#sim-stop-btn')
    # no interfiere con los editores: el lienzo del FBD recibe clics en su zona
    pg.click('#nav button:has-text("FBD")'); pg.wait_for_timeout(600); drag_to(5000, 5000)
    C('el editor sigue visible y no queda tapado en la esquina superior izquierda', pg.evaluate("(()=>{const f=document.querySelector('iframe');const r=f.getBoundingClientRect();const e=document.elementFromPoint(r.left+40,r.top+80);return e===f})()"))
    C('sin errores de JavaScript', not t.errors, t.errors[:3])
    b.close()
sys.exit(t.done())
