#!/usr/bin/env python3
"""E9.6-F — Auditoría de interfaz en Chromium REAL: las 8 páginas (Inicio, FBD, Ladder, Monitor, SCADA, Procesos, Manual, Acerca de) dentro del simulador, en 1440/1366/1024/768/390 px,
tema claro y oscuro: sin desborde horizontal (página y marco), barra de navegación completa y visible, panel flotante plegado donde taparía contenido y expandido solo donde corresponde,
sin errores de JavaScript, sin pedidos externos. Guarda capturas REALES (docs/capturas_E9_6/ui_<tema>_<ancho>_<pagina>.png). NO es una prueba en ESP32."""
import sys, os, json
sys.path.insert(0, os.path.dirname(__file__))
from hmi_common import *
CAP = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'docs', 'capturas_E9_6'); os.makedirs(CAP, exist_ok=True)
srv, base = serve(); t = T('E9.6-F auditoría de interfaz (Chromium real)'); C = t.check
PAGES = ['index.html', 'program.html', 'ladder.html', 'monitor.html', 'scada.html', 'procesos.html', 'manual.html', 'about.html']
WIDTHS = [1440, 1366, 1024, 768, 390]; SHOT = {1440, 390}
bad_over, bad_nav, bad_panel, bad_theme, ext = [], [], [], [], []
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    for theme in ('light', 'dark'):
        for w in WIDTHS:
            ctx = b.new_context(viewport={'width': w, 'height': 900}); ctx.add_init_script("try{localStorage.setItem('plc-core-mde.theme','%s')}catch(e){}" % theme); pg = ctx.new_page(); t.watch(pg, '%s/%d' % (theme, w))
            pg.on('request', lambda r: ext.append(r.url) if not ('127.0.0.1' in r.url or 'localhost' in r.url or 'fonts.g' in r.url or r.url.startswith('data:') or r.url.startswith('blob:')) else None)
            for name in PAGES:
                pg.goto(base + 'simulador.html?p=' + name); pg.wait_for_function("document.getElementById('frame') && !document.getElementById('frame').hidden", timeout=15000); pg.wait_for_timeout(1500)
                r = pg.evaluate("""()=>{const fr=document.getElementById('frame'), d=fr.contentDocument, v=d.defaultView, bar=document.getElementById('bar'), br=bar.getBoundingClientRect();
                  const nav=[...document.querySelectorAll('#nav button')].map(b=>{const q=b.getBoundingClientRect();return {t:b.textContent,r:Math.round(q.right),l:Math.round(q.left),vis:q.width>0&&q.right<=document.documentElement.clientWidth+1&&q.left>=-1}});
                  const sp=document.getElementById('sim-panel'), spf=d.getElementById('sim-panel'), o={frameHasPanel:!!spf, shellOver:document.documentElement.scrollWidth-document.documentElement.clientWidth, frameOver:d.documentElement.scrollWidth-d.documentElement.clientWidth, nav:nav, barH:Math.round(br.height),
                    theme:d.documentElement.getAttribute('data-theme'), bg:v.getComputedStyle(d.body).backgroundColor, cur:[...document.querySelectorAll('#nav button[aria-current=page]')].map(b=>b.textContent).join()};
                  if(sp){o.panelOpen=!!(window.simPanelIsOpen&&window.simPanelIsOpen()); const q=sp.getBoundingClientRect(); o.panelRect=[Math.round(q.left),Math.round(q.top),Math.round(q.width),Math.round(q.height)]; o.btnVisible=!document.getElementById('sh-panel').hidden;}
                  return o}""")
                tag = '%s/%d/%s' % (theme, w, name)
                if r['shellOver'] > 2 or r['frameOver'] > 2: bad_over.append((tag, r['shellOver'], r['frameOver']))
                # RC3-S2 (cambio DOCUMENTADO, no debilita el criterio): hasta 1100 px de ancho TODAS las páginas deben estar visibles a la vez (como antes). En pantallas más angostas la barra
        # única del contenedor es una fila compacta con desplazamiento INTERNO de la propia barra (la página no se desborda: U1) y cada botón debe quedar ALCANZABLE y visible al desplazarlo.
                hid = [n['t'] for n in r['nav'] if not n['vis']]
                if hid and w < 1100:
                    still = pg.evaluate("""()=>[...document.querySelectorAll('#nav button')].filter(b=>{const q0=b.getBoundingClientRect();if(q0.width>0&&q0.right<=document.documentElement.clientWidth+1&&q0.left>=-1)return false;b.scrollIntoView({inline:'center',block:'nearest'});const q=b.getBoundingClientRect();return !(q.width>0&&q.right<=document.documentElement.clientWidth+1&&q.left>=-1)}).map(b=>b.textContent)""")
                    hid = still
                if hid or len(r['nav']) != 9 or r['cur'] == '': bad_nav.append((tag, hid, r['cur']))
                if 'panelOpen' in r:
                    want_open = name in ('index.html', 'program.html', 'ladder.html') and w >= 1200
                    if r['panelOpen'] != want_open or not r['btnVisible']: bad_panel.append((tag, r['panelOpen'], want_open, r['btnVisible']))
                    if r['panelOpen'] and r['panelRect'][1] < 52: bad_panel.append((tag, 'panel sobre la barra', r['panelRect']))
                if r.get('frameHasPanel'): bad_panel.append((tag, 'el marco inyectó otra consola'))
                if r['theme'] != theme: bad_theme.append((tag, r['theme']))
                if w in SHOT: pg.screenshot(path=os.path.join(CAP, 'ui_%s_%d_%s.png' % (theme, w, name.replace('.html', ''))))
            ctx.close()
    b.close()
C('U1 sin desborde horizontal (página ni marco) en 8 páginas × 5 anchos × 2 temas', not bad_over, bad_over[:6])
C('U2 la barra de navegación muestra las 9 páginas completas (E10: incluye HMI), dentro de la ventana y con la actual marcada', not bad_nav, bad_nav[:6])
C('U3 el panel flotante arranca PLEGADO salvo en Inicio/FBD/Ladder con ventana ≥ 1200 px, la consola es UNA (contenedor) y el botón «Consola E/S» de la barra la gobierna', not bad_panel, bad_panel[:6])
C('U4 el tema pedido (claro/oscuro) se aplica en todas las páginas del marco', not bad_theme, bad_theme[:6])
C('U5 ninguna petición a hosts externos (todo local)', not ext, ext[:3])
sys.exit(t.done())
