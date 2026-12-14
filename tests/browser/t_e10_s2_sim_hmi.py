#!/usr/bin/env python3
"""E10-S2 (I) — En el SIMULADOR: acceso a la HMI desde Inicio y desde la barra, un único runtime, sin contraseña (solo virtual).
Chromium REAL. Uso: python3 tests/browser/t_e10_s2_sim_hmi.py [dir_capturas]"""
import os, sys, threading, http.server, socketserver, functools, time
try:
    from playwright.sync_api import sync_playwright
except Exception as e:
    print('SIN PLAYWRIGHT: ' + str(e)); sys.exit(2)
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'docs', 'capturas_E10_S2'))
CHROME = os.environ.get('CHROME_PATH', '/usr/bin/google-chrome')
if not os.path.exists(CHROME): print('SIN CHROME en ' + CHROME); sys.exit(2)
os.makedirs(OUT, exist_ok=True)
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = socketserver.ThreadingTCPServer(('127.0.0.1', 0), functools.partial(Q, directory=ROOT)); srv.daemon_threads = True
BASE = f'http://127.0.0.1:{srv.server_address[1]}/'; threading.Thread(target=srv.serve_forever, daemon=True).start()
npass = nfail = 0; errors = []
def check(n, c, d=''):
    global npass, nfail
    if c: npass += 1; print('PASS ' + n)
    else: nfail += 1; print('FAIL ' + n + ('  -> ' + str(d) if d != '' else ''))
def sub(pg, name):
    for f in pg.frames:
        if f.url.split('?')[0].endswith('/' + name): return f
def wait_sub(pg, name, ms=8000):
    t = time.time()
    while time.time() - t < ms / 1000:
        f = sub(pg, name)
        if f:
            try:
                if f.evaluate('document.readyState') == 'complete': return f
            except Exception: pass
        pg.wait_for_timeout(100)
with sync_playwright() as pw:
    br = pw.chromium.launch(executable_path=CHROME, headless=True, args=['--no-sandbox'])
    ctx = br.new_context(viewport={'width': 1280, 'height': 800}); ctx.add_init_script("window.confirm = () => true; window.alert = () => {};")
    P = ctx.new_page()
    P.on('pageerror', lambda e: errors.append('pageerror ' + str(e)[:160]))
    P.on('console', lambda m: m.type == 'error' and 'fonts.g' not in m.text and 'favicon' not in m.text and 'Failed to load resource' not in m.text and errors.append('console ' + m.text[:160]))
    P.goto(BASE + 'simulador.html'); P.wait_for_timeout(1200)
    ix = wait_sub(P, 'index.html'); check('1 Inicio carga en el simulador', ix is not None)
    check('2 Inicio muestra el identificador de versión', ix.evaluate("[...document.querySelectorAll('[data-plc-version]')].some(e => e.textContent.indexOf('6.10.0-rc.3') >= 0)"))
    check('3 tarjeta «HMI — Operación» presente en Inicio', ix.evaluate("!!document.getElementById('menu-hmi')"))
    check('4 la barra del simulador ofrece HMI', P.locator('#nav button:has-text("HMI")').count() >= 1)
    P.screenshot(path=os.path.join(OUT, 'sim_01_inicio.png'))
    ix.evaluate("document.getElementById('menu-hmi').click()")
    h = wait_sub(P, 'hmi.html'); check('5 la tarjeta abre la HMI dentro del simulador (misma ventana, un solo runtime)', h is not None)
    P.wait_for_timeout(1500)
    check('6 la HMI comparte el SimState del contenedor', bool(h and h.evaluate('SimState === parent.__PLC_SHELL.SimState')))
    check('7 sin ventana de inicio de sesión en el simulador', bool(h and h.evaluate("!document.getElementById('plc-auth-overlay') || document.getElementById('plc-auth-overlay').style.display === 'none'")))
    check('8 la HMI no tiene editor FBD/Ladder ni diseño', bool(h and h.evaluate("!document.querySelector('#modeSel option[value=design]') || document.getElementById('modeSel').style.display === 'none'")))
    P.screenshot(path=os.path.join(OUT, 'sim_02_hmi.png'))
    # RC3.1: en la HMI la barra del contenedor está oculta (barra única); se vuelve a Inicio con el menú ☰ de la HMI
    hf = [f for f in P.frames if f.url.endswith('hmi.html') or 'hmi.html' in f.url][0]; hf.locator('#k-menu').click(); hf.locator('#k-menupop button', has_text='Inicio').first.click(); ix2 = wait_sub(P, 'index.html'); check('9 se vuelve a Inicio sin recargar el contenedor', ix2 is not None)
    check('10 sin errores de JavaScript', not errors, ' | '.join(errors[:3]))
print(f'\nNavegador real (Chromium): PASS {npass} FAIL {nfail}'); sys.exit(1 if nfail else 0)
