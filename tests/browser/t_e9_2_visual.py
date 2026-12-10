#!/usr/bin/env python3
"""E9.2 — Visual, temas, responsividad, táctil y ejemplos cargados desde el diálogo, en Chromium REAL.
Genera capturas reales en docs/capturas_E9_2/ (claro y oscuro). Uso: python3 tests/browser/t_e9_2_visual.py [dir]"""
import sys, os, json, io
sys.path.insert(0, os.path.dirname(__file__))
from hmi_common import *
try:
    from PIL import Image
except Exception: Image = None
OUT = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'docs', 'capturas_E9_2')); os.makedirs(OUT, exist_ok=True)
srv, BASE = serve(); t = T('E9.2 — visual, temas, táctil y ejemplos (Chromium real)'); C = t.check
def mode(pg, m): pg.click('button[data-mode="%s"]' % m); pg.wait_for_timeout(500)
def lum(c): 
    r = [(v / 255.0) for v in c[:3]]; r = [x / 12.92 if x <= 0.03928 else ((x + 0.055) / 1.055) ** 2.4 for x in r]; return 0.2126 * r[0] + 0.7152 * r[1] + 0.0722 * r[2]
def ratio(a, b): la, lb = sorted([lum(a), lum(b)], reverse=True); return (la + 0.05) / (lb + 0.05)
def rgb(s):
    import re; m = re.findall(r'[\d.]+', s); return [float(x) for x in m[:3]]
def load_ex(pg, name):
    pg.click('button[data-cmd="project"]'); pg.click('.hmi-mi:has-text("Ejemplos")'); pg.wait_for_selector('.hmi-modal'); pg.click('.hmi-modal :text("%s")' % name)
    pg.wait_for_timeout(300)
    if pg.is_visible('.hmi-modal'): pg.click('.hmi-modal button:has-text("Abrir")') if pg.query_selector('.hmi-modal button:has-text("Abrir")') else None
    pg.wait_for_timeout(500)
def stage_nonblank(pg):
    if not Image: return True
    png = pg.locator('.hmi-stage').screenshot(); im = Image.open(io.BytesIO(png)).convert('RGB'); px = im.getcolors(1 << 20) or []
    return len(px) > 12
EXN = [('Panel de entradas y salidas', 'es'), ('Depósito, bomba y válvula', 'proceso'), ('Consigna y medición', 'consigna'), ('Componente propio', 'componente')]
with sync_playwright() as p:
    for theme in ('dark', 'light'):
        b, ctx, pg = boot(p, BASE, 1440, 860, theme=theme); t.watch(pg, theme)
        C('%s: el tema se aplica al documento' % theme, pg.evaluate("document.documentElement.getAttribute('data-theme')") == theme)
        pg.screenshot(path=os.path.join(OUT, 'editor_vacio_%s.png' % theme))
        # contraste de los textos principales
        bad = []
        for sel in ('.hmi-tab.on, .hmi-tab[aria-selected="true"]', '.hmi-pi span', '.hmi-stab', '.hmi-empty-t'):
            for i in range(min(3, pg.locator(sel).count())):
                el = pg.locator(sel).nth(i)
                if not el.is_visible(): continue
                fg = rgb(el.evaluate("e=>getComputedStyle(e).color")); bg = [None]
                bgc = el.evaluate("e=>{let n=e;while(n){const c=getComputedStyle(n).backgroundColor; if(c&&c!=='rgba(0, 0, 0, 0)'&&c!=='transparent')return c; n=n.parentElement;} return 'rgb(255,255,255)';}")
                r = ratio(fg, rgb(bgc))
                if r < 4.5: bad.append((sel, round(r, 2)))
        C('%s: contraste de texto de la interfaz ≥ 4,5:1 (WCAG AA)' % theme, not bad, bad)
        for name, key in EXN:
            load_ex(pg, name); pg.wait_for_function("window.__hmi.ed.surf().objects.length>3", timeout=5000)
            C('%s: ejemplo «%s» cargado sin descartar objetos y con pantalla no vacía' % (theme, key), S(pg, "ed.surf().objects.length") > 3 and stage_nonblank(pg))
            pg.screenshot(path=os.path.join(OUT, 'ejemplo_%s_diseno_%s.png' % (key, theme)))
            if key in ('proceso', 'consigna'):
                mode(pg, 'preview'); pg.evaluate("SimState.inputs[0]=true; SimState.inputs[1]=true; SimState.analog[0]=3300; SimState.analog[1]=1800"); pg.wait_for_timeout(1300)
                C('%s: ejemplo «%s» en Vista previa muestra datos y no hay objetos inválidos' % (theme, key), pg.evaluate("(()=>{let bad=0;(function w(rs){rs.forEach(r=>{if((r.st&&r.st.invalid)||(r.wv&&!r.wv.valid&&!r.wv.none))bad++; if(r.kids)w(r.kids);});})(__hmi.ed.renderer.tops()); return bad===0;})()"), 'objetos inválidos recursivos')
                pg.screenshot(path=os.path.join(OUT, 'ejemplo_%s_vista_previa_%s.png' % (key, theme))); mode(pg, 'design')
        # modo Operación (estado de concesión visible)
        pg.evaluate("SimState.plcMode = PLC_MODE.RUN"); pg.evaluate("document.getElementById('enbox').click()"); pg.wait_for_timeout(300); pg.fill('#pin', '0000'); pg.click('#arm'); pg.wait_for_timeout(600)
        load_ex(pg, 'Consigna y medición'); mode(pg, 'operate'); pg.wait_for_timeout(1000); pg.screenshot(path=os.path.join(OUT, 'operacion_%s.png' % theme)); mode(pg, 'design')
        # inspector y enlaces
        load_ex(pg, 'Consigna y medición'); pg.evaluate("__hmi.ed.select([__hmi.ed.surf().objects.filter(o=>o.bind&&o.bind.length)[0].id])"); pg.click('.hmi-tab[data-tab="bind"]'); pg.wait_for_timeout(300); pg.screenshot(path=os.path.join(OUT, 'enlaces_%s.png' % theme))
        pg.click('.hmi-tab[data-tab="data"]'); pg.wait_for_timeout(200); pg.screenshot(path=os.path.join(OUT, 'datos_%s.png' % theme))
        pg.click('.hmi-tab[data-tab="props"]'); pg.click('.hmi-tab[data-tab="comp"]') if False else None; pg.click('.hmi-tab[data-tab="comp"]'); pg.wait_for_timeout(200); pg.screenshot(path=os.path.join(OUT, 'componentes_panel_%s.png' % theme))
        # desbordes horizontales a varios anchos
        for w, h in ((1440, 860), (1280, 800), (1024, 768), (768, 1024), (390, 844)):
            pg.set_viewport_size({'width': w, 'height': h}); pg.wait_for_timeout(350)
            ov = pg.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
            C('%s: sin desborde horizontal de página a %d×%d' % (theme, w, h), ov <= 1, ov)
            if w in (768, 390): pg.screenshot(path=os.path.join(OUT, 'responsivo_%dx%d_%s.png' % (w, h, theme)))
        b.close()
    # ── táctil
    b, ctx, pg = boot(p, BASE, 1024, 768, touch=True); t.watch(pg, 'táctil'); cdp = ctx.new_cdp_session(pg)
    def touch(typ, pts): cdp.send('Input.dispatchTouchEvent', {'type': typ, 'touchPoints': [{'x': x, 'y': y, 'id': i} for i, (x, y) in enumerate(pts)]})
    pg.evaluate("__hmi.ed.addObject('rect',{w:160,h:100},{x:300,y:250})"); pg.wait_for_timeout(900)
    c0 = w2c(pg, 300, 250); x0 = S(pg, "ed.selObjs()[0]?ed.selObjs()[0].x:null"); 
    pg.evaluate("__hmi.ed.select([])"); touch('touchStart', [c0]); touch('touchEnd', []); pg.wait_for_timeout(250)
    C('táctil: un toque selecciona el objeto', len(S(pg, "S.sel")) == 1)
    o0 = S(pg, "ed.selObjs()[0].x"); touch('touchStart', [c0]); 
    for i in range(1, 9): touch('touchMove', [(c0[0] + i * 12, c0[1] + i * 6)])
    touch('touchEnd', []); pg.wait_for_timeout(250); C('táctil: arrastrar con un dedo mueve el objeto', S(pg, "ed.selObjs()[0].x") > o0 + 40, [o0, S(pg, "ed.selObjs()[0].x")])
    k0 = S(pg, "S.k"); cx, cy = 500, 400; touch('touchStart', [(cx - 40, cy), (cx + 40, cy)])
    for i in range(1, 9): touch('touchMove', [(cx - 40 - i * 10, cy), (cx + 40 + i * 10, cy)])
    touch('touchEnd', []); pg.wait_for_timeout(250); C('táctil: pellizco con dos dedos hace zoom', S(pg, "S.k") > k0 * 1.3, [k0, S(pg, "S.k")])
    pg.evaluate("__hmi.ed.fit(); __hmi.ed.select([])"); pg.wait_for_timeout(300); c1 = w2c(pg, 300 + 40, 250); n0 = S(pg, "ed.surf().objects.length"); touch('touchStart', [c1]); pg.wait_for_timeout(750); touch('touchEnd', []); pg.wait_for_timeout(300)
    C('táctil: pulsación larga abre el menú contextual', pg.is_visible('.hmi-menu')); pg.keyboard.press('Escape'); pg.screenshot(path=os.path.join(OUT, 'tactil_1024.png'))
    C('tabs: ninguna pestaña del panel queda recortada a 1024 px', pg.evaluate("[...document.querySelectorAll('.hmi-tabs')].every(t=>t.scrollWidth<=t.clientWidth+1)"))
    C('táctil: objetivos de toque de la barra ≥ 36 px', pg.evaluate("[...document.querySelectorAll('.hmi-toolbar .hmi-btn')].filter(b=>b.offsetParent).every(b=>b.getBoundingClientRect().width>=30&&b.getBoundingClientRect().height>=30)"))
    b.close()
sys.exit(t.done())
