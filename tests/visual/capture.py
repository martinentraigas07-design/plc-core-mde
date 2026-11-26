#!/usr/bin/env python3
"""Capturas comparativas de ambos temas con un navegador REAL (Chrome vía Playwright).
Uso: python3 tests/visual/capture.py [directorio_salida]
Sirve la raíz del proyecto por HTTP local (simulador de la raíz, sin Internet) y guarda PNG en escritorio y móvil.
Requiere: playwright (pip) y un Chrome/Chromium (por defecto /usr/bin/google-chrome o $CHROME_PATH)."""
import os, sys, json, threading, http.server, socketserver, functools
from playwright.sync_api import sync_playwright
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'docs', 'capturas_E8'))
CHROME = os.environ.get('CHROME_PATH', '/usr/bin/google-chrome')
os.makedirs(OUT, exist_ok=True)
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
Handler = functools.partial(Q, directory=ROOT)
srv = socketserver.TCPServer(('127.0.0.1', 0), Handler); PORT = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = f'http://127.0.0.1:{PORT}/'
FBD = open(os.path.join(ROOT, 'examples/Control_Tanque_FBD.plc'), encoding='utf-8').read()
LAD = open(os.path.join(ROOT, 'examples/Control_Tanque_Ladder.plc'), encoding='utf-8').read()
VIEWS = {'desktop': {'width': 1366, 'height': 800}, 'movil': {'width': 390, 'height': 844}}
errors = []

def settle(pg, ms=700): pg.wait_for_timeout(ms)
def set_theme(pg, theme):
    pg.evaluate("t => PlcTheme.set(t)", theme); pg.wait_for_timeout(250)
def click_in(pg, label_text):   # entradas del panel del simulador
    pg.evaluate("""t => { const b=[...document.querySelectorAll('#sim-panel *')].find(e=>e.children.length<4 && e.textContent.trim().startsWith(t)); if(b) b.click(); }""", label_text)

def run_scene(pg, scene):
    if scene == 'inicio':
        pg.goto(BASE + 'index.html'); settle(pg, 1800)
    elif scene == 'fbd':
        pg.goto(BASE + 'program.html'); settle(pg)
        pg.evaluate("window.confirm=()=>true"); pg.evaluate("t => importProjectText(t,'x.plc')", FBD); settle(pg, 400)
        # El ejemplo E7 trae todos los nodos en (100,100): solo para la captura se los distribuye (no se toca ningún archivo)
        pg.evaluate("""() => { const pos={1:[60,60],2:[60,200],3:[330,110],4:[600,60],5:[600,230],6:[860,230]};
          for (const id in pos) { const d=editor.drawflow.drawflow.Home.data[id]; if(!d) continue; d.pos_x=pos[id][0]; d.pos_y=pos[id][1];
            const el=document.getElementById('node-'+id); el.style.left=pos[id][0]+'px'; el.style.top=pos[id][1]+'px'; editor.updateConnectionNodes('node-'+id); } }""")
        pg.evaluate("async()=>{ saveProgram(); }"); settle(pg, 600); pg.evaluate("PlcApi.plcRun()"); settle(pg, 400)
        pg.evaluate("document.getElementById('proj-msg').style.display='none'")
        pg.evaluate("if(typeof toggleMemPanel==='function' && !window._memOpen) toggleMemPanel()"); settle(pg, 900)
    elif scene == 'ladder':
        pg.goto(BASE + 'ladder.html'); settle(pg)
        pg.evaluate("window.confirm=()=>true"); pg.evaluate("t => importProjectText(t,'x.plc')", LAD); settle(pg, 400)
        pg.evaluate("compileAndSend()"); settle(pg, 600); pg.evaluate("PlcApi.plcRun()"); settle(pg, 900)
    elif scene == 'monitor':
        pg.goto(BASE + 'program.html'); settle(pg)
        pg.evaluate("window.confirm=()=>true"); pg.evaluate("t => importProjectText(t,'x.plc')", FBD); pg.evaluate("saveProgram()"); settle(pg, 600)
        pg.evaluate("PlcApi.plcRun()"); settle(pg, 300)
        pg.goto(BASE + 'monitor.html'); settle(pg, 1500)
    elif scene in ('manual', 'about'):
        pg.goto(BASE + scene + '.html'); settle(pg, 900)

def sim_inputs_on(pg):
    # activa DI0 desde el panel flotante del simulador (varias entradas pueden estar activas a la vez)
    pg.evaluate("""() => { const cells=[...document.querySelectorAll('#sim-panel .sim-di, #sim-panel [class*="di"]')]; const c=cells.find(e=>/DI0/.test(e.textContent)); if(c){ c.dispatchEvent(new MouseEvent('mousedown',{bubbles:true})); c.dispatchEvent(new MouseEvent('mouseup',{bubbles:true})); c.click(); } }""")

SCENES = ['inicio', 'fbd', 'ladder', 'monitor', 'manual', 'about']
with sync_playwright() as p:
    br = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    for vname, vp in VIEWS.items():
        for theme in ('dark', 'light'):
            ctx = br.new_context(viewport=vp, device_scale_factor=1, is_mobile=(vname == 'movil'), has_touch=(vname == 'movil'))
            ctx.add_init_script(f"try{{localStorage.setItem('plc-core-mde.theme','{theme}')}}catch(e){{}}")
            ctx.route('**/*', lambda r: r.continue_() if r.request.url.startswith('http://127.0.0.1') or r.request.url.startswith('data:') else r.abort())
            pg = ctx.new_page(); pg.on('pageerror', lambda e: errors.append(str(e)[:160]))
            pg.on('console', lambda m: errors.append(m.text[:160]) if m.type == 'error' and 'ERR_FAILED' not in m.text and 'Failed to load resource' not in m.text else None)
            for sc in SCENES:
                run_scene(pg, sc)
                assert pg.evaluate("document.documentElement.getAttribute('data-theme')") == theme
                pg.screenshot(path=os.path.join(OUT, f'{sc}_{theme}_{vname}.png'))
                if sc in ('fbd', 'ladder', 'monitor'):
                    # panel del simulador con una entrada activa y panel de memoria
                    sim_inputs_on(pg); settle(pg, 500)
                    el = pg.query_selector('#sim-panel')
                    if el and vname == 'desktop': el.screenshot(path=os.path.join(OUT, f'panel_simulador_{sc}_{theme}_{vname}.png'))
                    if sc == 'fbd': 
                        sb = pg.query_selector('.mem-sidebar')
                        if sb and vname == 'desktop': sb.screenshot(path=os.path.join(OUT, f'panel_memoria_{theme}_{vname}.png'))
            ctx.close()
    br.close()
print('capturas en', OUT, '| errores JS:', len(errors)); [print(' -', e) for e in sorted(set(errors))[:10]]
