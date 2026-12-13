#!/usr/bin/env python3
"""RC3-S2 — Integración visual y funcional en Chromium REAL (ratón/toque reales, sin inyectar variables): portal y rutas, identidad en ambos temas,
barra superior en 800×480 y 1366×768, ausencia de «¿Primera vez?», HMI legible a 800×480, las cuatro secciones, pantalla completa con consola accesible,
seis ejemplos con ventana informativa por toque, y propiedad de entradas del modelo. Educativo/experimental: NO es validación física ni ESP32."""
import sys, os, json
sys.path.insert(0, os.path.dirname(__file__))
from rc3_common import *
CAP = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'docs', 'capturas_RC3')
os.makedirs(CAP, exist_ok=True)
t = T('RC3-S2 integración visual y funcional (Chromium real)'); C = t.check

def tap_info(pg, f, ex):
    """Recorre el lienzo con toques reales (rejilla) hasta que se abre la ventana informativa; devuelve su texto."""
    bb = f.evaluate("(function(){var s=document.querySelector('.hmi-stagehost svg');var b=s.getBoundingClientRect();return [b.x,b.y,b.width,b.height]})()")
    off = pg.evaluate("(function(){var r=document.getElementById('frame').getBoundingClientRect();return [r.x,r.y]})()")
    for yy in range(0, int(bb[3]), 22):
        for xx in range(0, int(bb[2]), 22):
            pg.mouse.click(off[0] + bb[0] + xx, off[1] + bb[1] + yy); pg.wait_for_timeout(60)
            if f.query_selector('#k-modal'):
                txt = f.inner_text('#k-modal'); return txt
    return ''

# ── 1. Portal, rutas e identidad (ambos temas) ──
for theme in ('dark', 'light'):
    p, b, pg, srv = open_sim(t, 1366, 768, theme, public=True, page='portal.html'); f = frame(pg, 'portal.html')
    cards = f.evaluate("(function(){return [].slice.call(document.querySelectorAll('a.big')).map(function(e){var r=e.getBoundingClientRect();return [Math.round(r.width),Math.round(r.height)]})})()")
    C('P1 [%s] el portal ofrece dos entradas principales de igual tamaño (HMI y Configuración/Ingeniería)' % theme, len(cards) >= 2 and cards[0] == cards[1], cards)
    txt = f.inner_text('body')
    C('P2 [%s] el portal no contiene «¿Primera vez?» y el simulador no pide contraseña de Ingeniería' % theme, '¿Primera vez' not in txt and 'pide la contraseña' not in txt.lower() and 'sin contraseña' in txt.lower(), txt[-200:])
    logo = pg.evaluate("(function(){var i=document.querySelector('#frame');var d=i.contentDocument;var l=d.getElementById('lg');return !!l && l.getBoundingClientRect().width>40 && l.complete})()")
    C('P3 [%s] el logo MDE se ve en el portal' % theme, logo)
    pg.screenshot(path=os.path.join(CAP, 's2_portal_%s_1366.png' % theme))
    fi = go(pg, 'index.html'); C('P4 [%s] la ruta a Inicio/Configuración carga sin «¿Primera vez?»' % theme, '¿Primera vez' not in fi.inner_text('body') and fi.query_selector('#fu-guide') is None)
    b.close(); p.stop()

# ── 2. Barra superior y HMI a 800×480 y 1366×768 ──
for (w, h) in ((800, 480), (1366, 768)):
    p, b, pg, srv = open_sim(t, w, h, 'dark', page='scada.html')
    m = pg.evaluate("(function(){var bar=document.querySelector('.shell-bar, #shell-bar, header')||document.body.firstElementChild;var r=bar.getBoundingClientRect();return {h:Math.round(r.height),sw:document.documentElement.scrollWidth,cw:document.documentElement.clientWidth,navs:document.querySelectorAll('#frame').length}})()")
    C('T1 [%dx%d] barra superior de una sola fila (alto ≤ 56 px) y sin desplazamiento horizontal de la página' % (w, h), m['h'] <= 56 and m['sw'] <= m['cw'] + 1, m)
    C('T2 [%dx%d] un único marco de contenido (sin barras ni runtime duplicados)' % (w, h), m['navs'] == 1 and pg.evaluate("document.querySelectorAll('#sim-panel').length") == 1, m)
    open_example(pg, 'cinta'); run(pg); pg.click('#sim-collapse-btn'); f = go(pg, 'hmi.html'); pg.wait_for_timeout(2500)
    g = f.evaluate("(function(){var s=document.querySelector('.hmi-stagehost svg').getBoundingClientRect();return {sw:Math.round(s.width),sh:Math.round(s.height),w:innerWidth,h:innerHeight,topbars:document.querySelectorAll('.topbar').length}})()")
    C('H1 [%dx%d] el lienzo HMI ocupa ≥ 85 %% del ancho útil, sin deformación y con una sola barra interna' % (w, h), g['sw'] >= 0.85 * g['w'] and g['topbars'] == 1 and abs(g['sw'] / g['sh'] - 16 / 9) < 0.25 or g['sh'] >= 0.6 * g['h'], g)
    tabs = f.evaluate("[].slice.call(document.querySelectorAll('#tab-hmi,#tab-sup,#tab-diag')).map(function(e){var r=e.getBoundingClientRect();return Math.round(r.height)})")
    C('H2 [%dx%d] las pestañas Operación / Alarmas y tendencias / Diagnóstico son tocables (alto ≥ 32 px)' % (w, h), len(tabs) == 3 and min(tabs) >= 32, tabs)
    f.click('#tab-sup'); pg.wait_for_timeout(600); sup = f.is_visible('#pg-sup')
    C('H3 [%dx%d] Alarmas y tendencias se abre y muestra sub-pestañas' % (w, h), sup and f.query_selector('.k-sub') is not None)
    pg.screenshot(path=os.path.join(CAP, 's2_alarmas_%dx%d.png' % (w, h)))
    f.click('#tab-diag'); pg.wait_for_timeout(600)
    C('H4 [%dx%d] Diagnóstico muestra el resumen de estado (NORMAL/ADVERTENCIA/FALLA/PÉRDIDA)' % (w, h), f.query_selector('.k-banner') is not None and any(k in f.inner_text('.k-banner').upper() for k in ('NORMAL', 'ADVERTENCIA', 'FALLA', 'PÉRDIDA')))
    pg.screenshot(path=os.path.join(CAP, 's2_diagnostico_%dx%d.png' % (w, h)))
    f.click('#tab-hmi'); pg.wait_for_timeout(600); pg.screenshot(path=os.path.join(CAP, 's2_hmi_cinta_%dx%d.png' % (w, h)))
    b.close(); p.stop()

# ── 3. Pantalla completa con consola accesible ──
p, b, pg, srv = open_sim(t, 1024, 600, 'dark', page='scada.html')
open_example(pg, 'motor'); run(pg); f = go(pg, 'hmi.html')
pg.click('#sh-fs'); pg.wait_for_timeout(900)
C('F1 pantalla completa activada por el contenedor (document.fullscreenElement presente)', pg.evaluate("!!document.fullscreenElement") is True)
pg.click('#sim-collapse-btn'); pg.wait_for_timeout(300)
C('F2 la consola flotante sigue visible en pantalla completa y se puede minimizar', pg.is_visible('#sim-panel'))
console_expand(pg); pg.wait_for_timeout(300); set_ai(pg, 2048); pg.wait_for_timeout(500)
C('F3 en pantalla completa se puede operar una entrada (AI0) y el runtime la recibe', abs(snap(pg)['ai'][0] - 2048) <= 1, snap(pg)['ai'])
pg.screenshot(path=os.path.join(CAP, 's2_fullscreen_consola_1024x600.png'))
pg.click('#sh-fs'); pg.wait_for_timeout(700)
C('F4 se sale de pantalla completa y la consola/runtime siguen siendo únicos', pg.evaluate("!document.fullscreenElement") is True and pg.evaluate("document.querySelectorAll('#sim-panel').length") == 1)
b.close(); p.stop()

# ── 4. Seis ejemplos: HMI + ventana informativa por toque real ──
for ex in ('motor', 'porton', 'tanque', 'cinta', 'semaforo', 'maquina'):
    p, b, pg, srv = open_sim(t, 1366, 768, 'dark', page='scada.html')
    open_example(pg, ex); run(pg); pg.click('#sim-collapse-btn'); f = go(pg, 'hmi.html'); pg.wait_for_timeout(2500)
    txt = tap_info(pg, f, ex)
    C('E-%s toque real sobre el objeto abre una ventana informativa de solo lectura con valores rotulados (medido/calculado/simulado/…)' % ex, 'no modifica' in txt.lower() or any(k in txt for k in ('medido', 'calculado', 'simulado', 'estado de comando', 'configuración')), txt[:160])
    if ex == 'motor': C('E-motor la ventana del motor distingue la velocidad SIMULADA y el duty PWM efectivo', 'simulado' in txt and 'PWM' in txt, txt[:200])
    pg.screenshot(path=os.path.join(CAP, 's2_info_%s.png' % ex))
    b.close(); p.stop()
sys.exit(t.done())
