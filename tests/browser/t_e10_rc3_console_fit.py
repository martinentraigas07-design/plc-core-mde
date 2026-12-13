#!/usr/bin/env python3
"""RC3-S1 — consola flotante: con un ejemplo cargado cabe en 1024×600 y 800×480 (altura limitada, desplazamiento interno), se puede arrastrar y minimizar, y refresca valores."""
import sys, os, json
sys.path.insert(0, os.path.dirname(__file__))
from rc3_common import *
t = T('RC3-S1 consola flotante: tamaño, scroll, arrastre y refresco'); C = t.check
for (w, h) in ((1024, 600), (800, 480)):
    p, b, pg, srv = open_sim(t, w, h, 'dark'); open_example(pg, 'motor'); run(pg); console_expand(pg); pg.wait_for_timeout(500)
    r = json.loads(pg.evaluate("JSON.stringify((function(){ var e = document.getElementById('sim-panel'), q = e.getBoundingClientRect(), bd = document.getElementById('sim-panel-body'); return {t: q.top, b: q.bottom, l: q.left, r: q.right, sh: bd.scrollHeight, ch: bd.clientHeight, vh: innerHeight, vw: innerWidth}; })())"))
    C('K1[%dx%d] el panel queda dentro de la ventana (arriba ≥ 0, abajo ≤ alto, derecha ≤ ancho)' % (w, h), r['t'] >= -1 and r['b'] <= r['vh'] + 1 and r['r'] <= r['vw'] + 1, r)
    C('K2[%dx%d] si el contenido no entra, el cuerpo se desplaza internamente (no recorta controles)' % (w, h), r['sh'] <= r['ch'] + 1 or pg.evaluate("getComputedStyle(document.getElementById('sim-panel-body')).overflowY") in ('auto', 'scroll'), r)
    # arrastre con ratón por la barra
    hd = pg.locator('#sim-drag-handle')
    bb = hd.bounding_box() if hd.count() else None
    if bb:
        x0 = pg.evaluate("document.getElementById('sim-panel').getBoundingClientRect().left"); pg.mouse.move(bb['x'] + 30, bb['y'] + bb['height'] / 2); pg.mouse.down(); pg.mouse.move(bb['x'] - 30, bb['y'] + bb['height'] / 2 + 20, steps=6); pg.mouse.up(); pg.wait_for_timeout(200)
        x1 = pg.evaluate("document.getElementById('sim-panel').getBoundingClientRect().left"); C('K3[%dx%d] la consola se arrastra y sigue dentro de la ventana' % (w, h), x1 != x0 and pg.evaluate("document.getElementById('sim-panel').getBoundingClientRect().left") >= -1, [x0, x1])
    else: C('K3[%dx%d] barra de arrastre localizada' % (w, h), False)
    set_ai(pg, 2048); pg.wait_for_timeout(500)
    C('K4[%dx%d] el valor de AI0 se refleja en la consola y en el snapshot' % (w, h), snap(pg)['ai'][0] == 2048 and pg.input_value('#sim-ai-0') == '2048')
    pg.click('#sim-collapse-btn'); pg.wait_for_timeout(300)
    C('K5[%dx%d] minimizar/expandir conserva la única consola y el único runtime' % (w, h), pg.evaluate("document.querySelectorAll('#sim-panel').length") == 1 and snap(pg)['run'] in (1, True, 'RUN'), snap(pg)['run'])
    pg.screenshot(path=os.path.join(ROOT, 'docs', 'capturas_RC3', 'consola_%dx%d.png' % (w, h)) if os.path.isdir(os.path.join(ROOT, 'docs', 'capturas_RC3')) else '/tmp/consola_%dx%d.png' % (w, h))
    b.close(); p.stop()
sys.exit(t.done())
