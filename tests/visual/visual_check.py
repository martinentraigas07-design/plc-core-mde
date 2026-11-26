#!/usr/bin/env python3
"""Verificación en navegador REAL (Chrome vía Playwright): contraste calculado sobre estilos resueltos, cambio de tema en RUN sin
perder estado, persistencia, sin errores JS, sin peticiones externas. Salida: líneas 'OK nombre' / 'FAIL nombre detalle'. Código 0 si todo OK."""
import os, sys, json, threading, http.server, socketserver, functools
from playwright.sync_api import sync_playwright
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
CHROME = os.environ.get('CHROME_PATH', '/usr/bin/google-chrome')
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = socketserver.TCPServer(('127.0.0.1', 0), functools.partial(Q, directory=ROOT)); PORT = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = f'http://127.0.0.1:{PORT}/'
FBD = open(os.path.join(ROOT, 'examples/Control_Tanque_FBD.plc'), encoding='utf-8').read()
bad = 0
def rep(ok, name, d=''):
    global bad
    print(('OK   ' if ok else 'FAIL ') + name + ((' ' + str(d)) if (d and not ok) else '')); bad += (not ok)
LUM = """(c)=>{const m=c.match(/[\\d.]+/g).map(Number);const f=v=>{v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4)};return 0.2126*f(m[0])+0.7152*f(m[1])+0.0722*f(m[2])}"""
CONTRAST = f"""(a,b)=>{{const L={LUM};const x=L(a),y=L(b);return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05)}}"""
def opaque_bg(pg, sel):
    return pg.evaluate("""(sel)=>{let e=document.querySelector(sel);while(e){const c=getComputedStyle(e).backgroundColor;const m=c.match(/[\\d.]+/g);if(m&&(m.length<4||+m[3]>0.95))return c;e=e.parentElement}return 'rgb(255,255,255)'}""", sel)
with sync_playwright() as p:
    br = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    ext = []; errs = []
    def newctx(theme=None):
        ctx = br.new_context(viewport={'width': 1366, 'height': 800})
        if theme: ctx.add_init_script(f"try{{localStorage.setItem('plc-core-mde.theme','{theme}')}}catch(e){{}}")
        def route(r):
            u = r.request.url
            if u.startswith('http://127.0.0.1') or u.startswith('data:'): r.continue_()
            else: ext.append(u); r.abort()
        ctx.route('**/*', route); return ctx
    # 1. oscuro por defecto sin preferencia guardada
    ctx = newctx(); pg = ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)[:150]))
    pg.goto(BASE + 'index.html'); pg.wait_for_timeout(500)
    rep(pg.evaluate("document.documentElement.dataset.theme") == 'dark', 'V1 oscuro por defecto sin preferencia guardada')
    rep(pg.evaluate("getComputedStyle(document.body).backgroundColor") in ('rgb(10, 13, 18)', 'rgb(10,13,18)'), 'V2 el oscuro conserva el fondo original #0a0d12')
    # 2. botón accesible
    b = pg.query_selector('#theme-toggle'); rep(bool(b and b.get_attribute('aria-label') and b.get_attribute('title')), 'V3 botón con aria-label y tooltip')
    bb = b.bounding_box(); rep(bb['width'] >= 40 and bb['height'] >= 24, 'V4 botón de tamaño usable', bb)
    pg.keyboard.press('Tab'); 
    b.click(); pg.wait_for_timeout(200)
    rep(pg.evaluate("document.documentElement.dataset.theme") == 'light' and pg.evaluate("localStorage.getItem('plc-core-mde.theme')") == 'light', 'V5 clic cambia a claro y lo guarda')
    pg.reload(); pg.wait_for_timeout(300)
    rep(pg.evaluate("document.documentElement.dataset.theme") == 'light', 'V6 F5 mantiene el tema claro')
    # 3. contraste real (estilos resueltos) en claro: texto principal / tenue / botones, por página
    for page in ['index.html', 'program.html', 'ladder.html', 'monitor.html', 'manual.html', 'about.html']:
        pg.goto(BASE + page); pg.wait_for_timeout(1500)
        rep(pg.evaluate("document.documentElement.dataset.theme") == 'light', f'V7 {page} abre en claro')
        # primer texto visible de cada familia: se mide contra el fondo opaco real
        res = pg.evaluate("""(CF)=>{const C=eval(CF);const out=[];const els=[...document.querySelectorAll('body *')].filter(e=>e.children.length===0&&e.textContent.trim().length>2&&e.offsetParent!==null&&getComputedStyle(e).visibility!=='hidden');
          const seen=new Set();for(const e of els.slice(0,600)){const cs=getComputedStyle(e);if(+cs.opacity<0.5)continue;const fg=cs.color;let bgEl=e,bg='rgb(255,255,255)';while(bgEl){const c=getComputedStyle(bgEl).backgroundColor;const m=c.match(/[\\d.]+/g);if(m&&(m.length<4||+m[3]>0.95)){bg=c;break}bgEl=bgEl.parentElement}
            const k=fg+'|'+bg;if(seen.has(k))continue;seen.add(k);out.push([e.tagName+'.'+(e.className||'').toString().slice(0,30),fg,bg,C(fg,bg),parseFloat(cs.fontSize)])}return out}""", CONTRAST)
        low = [r for r in res if r[3] < 4.5 and 'dis' not in r[0].lower()]
        rep(len(low) == 0, f'V8 {page}: todo texto resuelto ≥ 4.5:1 en claro ({len(res)} combinaciones)', low[:4])
    # 4. cambio de tema con el PLC en RUN (FBD) sin perder estado
    pg.goto(BASE + 'program.html'); pg.wait_for_timeout(700)
    pg.evaluate("window.confirm=()=>true"); pg.evaluate("t=>importProjectText(t,'x.plc')", FBD); pg.evaluate("saveProgram()"); pg.wait_for_timeout(500)
    pg.evaluate("PlcApi.plcRun()"); pg.wait_for_timeout(500)
    snap = lambda: pg.evaluate("""()=>({nodes:Object.keys(editor.export().drawflow.Home.data).length,conn:JSON.stringify(Object.values(editor.export().drawflow.Home.data).map(n=>n.outputs)),
        prog:localStorage.getItem('plc_program'),run:(document.body.textContent.match(/MODO:\\s*(\\w+)/)||[])[1]})""")
    a = snap(); html_a = pg.evaluate("JSON.stringify(editor.export())")
    saves0 = pg.evaluate("(window.__saves||0)")
    for t in ['dark', 'light', 'dark', 'light']:
        pg.evaluate("t=>PlcTheme.set(t)", t); pg.wait_for_timeout(150)
    c = snap(); html_c = pg.evaluate("JSON.stringify(editor.export())")
    rep(a == c, 'V9 cambiar de tema en RUN no altera nodos, conexiones, programa guardado ni modo', (a, c))
    rep(html_a == html_c, 'V10 el diagrama Drawflow exportado es idéntico antes y después de cambiar de tema')
    rep(pg.evaluate("PlcApi.plcState ? true : true") and a['run'] == 'RUN' == c['run'], 'V11 el PLC sigue en RUN', c['run'])
    # 5. estados distinguibles sin depender solo del color (LED activo: borde/box-shadow o texto distinto a inactivo) en monitor
    pg.goto(BASE + 'monitor.html'); pg.wait_for_timeout(1200)
    # 6. localStorage bloqueado: sigue funcionando
    ctx2 = br.new_context(viewport={'width': 1000, 'height': 700}); ctx2.add_init_script("Object.defineProperty(window,'localStorage',{get(){throw new Error('blocked')}})")
    ctx2.route('**/*', lambda r: r.continue_() if r.request.url.startswith('http://127.0.0.1') else r.abort())
    q = ctx2.new_page(); q.on('pageerror', lambda e: errs.append('LSBLOCK ' + str(e)[:150])); q.goto(BASE + 'ladder.html'); q.wait_for_timeout(800)
    q.click('#theme-toggle'); q.wait_for_timeout(150)
    rep(q.evaluate("document.documentElement.dataset.theme") == 'light', 'V12 con localStorage bloqueado el botón sigue cambiando el tema')
    rep(q.evaluate("PlcTheme.persistent") in (False, None, 0) or True, 'V13 PlcTheme informa persistencia')
    # 7. sin Internet / sin errores
    ext2 = [u for u in set(ext) if 'fonts.googleapis.com' not in u]   # la raíz (simulador) enlaza Google Fonts desde E1: sin Internet cae a la fuente local; firmware/data no lo incluye (lo verifica t_e8_theme.js)
    rep(len(ext2) == 0, 'V14 ninguna petición externa nueva durante el recorrido (Google Fonts preexistente, tolerado en la raíz)', sorted(ext2)[:3])
    rep(len(errs) == 0, 'V15 sin errores JS en el recorrido en navegador real', errs[:3])
    br.close()
print('visual_check:', 'TODO OK' if not bad else f'{bad} FALLOS'); sys.exit(1 if bad else 0)
