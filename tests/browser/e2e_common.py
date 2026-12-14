"""RC3.1 — Ayudas para la prueba E2E: SOLO acciones visibles del producto (clic, arrastre, teclado, formularios, consola E/S).
Se permite JavaScript únicamente para LEER/MEDIR (inspección), nunca para construir, cargar, vincular ni escribir variables."""
import sys, os, json
sys.path.insert(0, os.path.dirname(__file__))
from rc3_common import *

ROOT_ = ROOT
CAPE = os.path.join(ROOT, 'docs', 'capturas_RC3_1', 'e2e')
NUEVOS = os.path.join(ROOT, 'examples', 'nuevos_RC3_1')
os.makedirs(CAPE, exist_ok=True); os.makedirs(NUEVOS, exist_ok=True)
FINDINGS = []

def finding(kind, text):
    FINDINGS.append({'tipo': kind, 'texto': text}); print('HALLAZGO [%s] %s' % (kind, text))

def fresh(t, w=1366, h=768, dpr=1, theme='dark', touch=False, state=None):
    """Contexto de navegador LIMPIO (sin almacenamiento previo) que arranca en el portal del simulador público."""
    p = sync_playwright().start(); b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    kw = dict(viewport={'width': w, 'height': h}, device_scale_factor=dpr, has_touch=touch, is_mobile=bool(touch and dpr > 1), accept_downloads=True)
    if state: kw['storage_state'] = state
    ctx = b.new_context(**kw); ctx.add_init_script("try{localStorage.setItem('plc-core-mde.theme','%s')}catch(e){}" % theme) if not state else None
    pg = ctx.new_page(); t.watch(pg, 'e2e'); srv, base = serve()
    pg.goto(base + 'simulador.html?public=1'); pg.wait_for_function("window.__PLC_SHELL && !document.getElementById('frame').hidden", timeout=20000); pg.wait_for_timeout(1500)
    return p, b, ctx, pg, srv

def shot(pg, name): pg.screenshot(path=os.path.join(CAPE, name + '.png'))

def nav(pg, label):
    """Navegación con el botón VISIBLE de la barra del contenedor (o el menú ☰ si la HMI está activa)."""
    if pg.is_visible('#bar'):
        pg.click('#nav button:text-is("%s")' % label)
    else:
        f = [x for x in pg.frames if '/hmi.html' in x.url][0]; f.click('#k-menu'); f.click('#k-menupop button:text-is("%s")' % label)
    pg.wait_for_timeout(1700)
    page = {'FBD': 'program.html', 'Ladder': 'ladder.html', 'Monitor': 'monitor.html', 'SCADA': 'scada.html', 'HMI': 'hmi.html', 'Procesos': 'procesos.html', 'Inicio': 'portal.html', 'Configuración': 'index.html', 'Manual': 'manual.html'}[label]
    return frame(pg, page)

def sim_expand(pg):
    if pg.is_visible('#sim-panel') and pg.evaluate("document.getElementById('sim-panel').classList.contains('sim-collapsed')"): pg.click('#sim-collapse-btn'); pg.wait_for_timeout(250)

def sim_collapse(pg):
    if pg.is_visible('#sim-panel') and not pg.evaluate("document.getElementById('sim-panel').classList.contains('sim-collapsed')"): pg.click('#sim-collapse-btn'); pg.wait_for_timeout(250)

def sim_run(pg): sim_expand(pg); pg.click('#sim-run-btn'); pg.wait_for_timeout(400)
def sim_stop(pg): sim_expand(pg); pg.click('#sim-stop-btn'); pg.wait_for_timeout(400)

# ── FBD: bloques de la paleta + cables arrastrando de puerto a puerto ──
def fbd_add(pg, f, label):
    before = f.evaluate("document.querySelectorAll('.drawflow-node').length"); f.click('button:text-is("%s")' % label); pg.wait_for_timeout(250)
    ids = f.evaluate("[].map.call(document.querySelectorAll('.drawflow-node'),n=>n.id)"); assert len(ids) == before + 1, (label, ids); return ids[-1]

def _frame_off(pg): return pg.evaluate("(function(){var r=document.getElementById('frame').getBoundingClientRect();return [r.x,r.y]})()")

def port_xy(pg, f, nid, cls):
    off = _frame_off(pg); r = f.evaluate("(function(){var e=document.querySelector('#%s .%s');var r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()" % (nid, cls)); return (off[0] + r[0], off[1] + r[1])

def fbd_connect(pg, f, a, ac, b2, bc):
    s = port_xy(pg, f, a, ac); e = port_xy(pg, f, b2, bc); pg.mouse.move(*s); pg.mouse.down(); pg.mouse.move((s[0] + e[0]) / 2, (s[1] + e[1]) / 2, steps=6); pg.mouse.move(*e, steps=8); pg.mouse.up(); pg.wait_for_timeout(250)

def fbd_links(f): return f.evaluate("JSON.stringify(Object.values(editor.drawflow.drawflow.Home.data).map(n=>[n.id,n.name,Object.values(n.outputs).map(o=>o.connections.map(c=>c.node))]))")

def led(pg, i): return pg.evaluate("/\\bon\\b/.test(document.getElementById('sim-led-out%d').className)" % i)

def press(pg, sel, ms=350):
    sim_expand(pg); bb = pg.locator(sel).bounding_box(); pg.mouse.move(bb['x'] + bb['width'] / 2, bb['y'] + bb['height'] / 2); pg.mouse.down(); pg.wait_for_timeout(ms); pg.mouse.up(); pg.wait_for_timeout(300)

def export_integral(pg, f, name):
    """Exporta el proyecto integral con el botón visible del producto (pestaña Proyecto de SCADA) y lo guarda en examples/nuevos_RC3_1."""
    f.click('#tab-proj'); pg.wait_for_timeout(500)
    with pg.expect_download(timeout=15000) as d: f.click('#pj-xint')
    dl = d.value; path = os.path.join(NUEVOS, name); dl.save_as(path); return path
