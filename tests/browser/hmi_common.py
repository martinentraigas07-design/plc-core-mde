"""Utilidades comunes de las pruebas del editor HMI (E9.2) en Chromium REAL. Sirve la raíz del repo por HTTP en 127.0.0.1."""
import os, sys, threading, http.server, socketserver, functools, time, json
try:
    from playwright.sync_api import sync_playwright
except Exception as e:
    print('SIN PLAYWRIGHT: ' + str(e)); sys.exit(2)
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
CHROME = os.environ.get('CHROME_PATH', '/usr/bin/google-chrome')
if not os.path.exists(CHROME): print('SIN CHROME en ' + CHROME); sys.exit(2)
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
def serve():
    srv = socketserver.ThreadingTCPServer(('127.0.0.1', 0), functools.partial(Q, directory=ROOT)); srv.daemon_threads = True
    threading.Thread(target=srv.serve_forever, daemon=True).start(); return srv, 'http://127.0.0.1:%d/' % srv.server_address[1]
class T:
    def __init__(self, title):
        self.n = 0; self.f = 0; self.errors = []; print(title)
    def check(self, name, cond, detail=''):
        if cond: self.n += 1; print('PASS ' + name)
        else: self.f += 1; print('FAIL ' + name + ('  -> ' + str(detail)[:300] if detail != '' else ''))
    def watch(self, pg, tag='pág'):
        pg.on('pageerror', lambda e: self.errors.append('%s: pageerror %s' % (tag, str(e)[:200])))
        pg.on('console', lambda m: m.type == 'error' and not any(x in m.text for x in ('fonts.g', 'favicon', 'Failed to load resource', 'ERR_TUNNEL')) and self.errors.append('%s: console.error %s' % (tag, m.text[:200])))
    def done(self):
        self.check('sin errores de JavaScript en consola/página', not self.errors, self.errors[:3])
        print('-' * 60); print('PASS %d FAIL %d' % (self.n, self.f)); return 1 if self.f else 0
def boot(p, base, w=1440, h=860, fresh=True, theme='dark', touch=False, scale=1, page='scada.html'):
    b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    ctx = b.new_context(viewport={'width': w, 'height': h}, has_touch=touch, is_mobile=False, device_scale_factor=scale)
    pg = ctx.new_page()
    if fresh: pg.add_init_script("try{if(!sessionStorage.getItem('__hmi_fresh')){localStorage.removeItem('plc-core-mde.hmi.project');sessionStorage.setItem('__hmi_fresh','1')}}catch(e){}")
    pg.add_init_script("try{localStorage.setItem('plc-core-mde.theme','%s')}catch(e){}" % theme)
    pg.goto(base + page); pg.wait_for_function("window.__hmi && window.__hmi.ed", timeout=15000); pg.wait_for_timeout(600)
    # el panel del simulador (solo en la página suelta) se pliega para no tapar el inspector
    pg.evaluate("(()=>{const b=document.getElementById('sim-collapse-btn'); if(b&&b.textContent==='▲') b.click();})()")
    return b, ctx, pg
JS_W2C = "([x,y])=>{const e=window.__hmi.ed, r=e.svg.getBoundingClientRect(), v=e.view(); return [r.left+v.tx+x*v.k, r.top+v.ty+y*v.k];}"
def w2c(pg, x, y): return pg.evaluate(JS_W2C, [x, y])
def drag(pg, a, b, steps=8, mod=None):
    pg.mouse.move(a[0], a[1])
    if mod: pg.keyboard.down(mod)
    pg.mouse.down(); pg.mouse.move(b[0], b[1], steps=steps); pg.mouse.up()
    if mod: pg.keyboard.up(mod)
def S(pg, expr): return pg.evaluate("(()=>{const ed=window.__hmi.ed, S=ed.S, P=S.project; return (%s)})()" % expr)
def objs(pg): return S(pg, "ed.surf().objects.map(o=>({id:o.id,type:o.type,x:o.x,y:o.y,w:o.w,h:o.h,rot:o.rot||0,name:o.name||''}))")
def shot(pg, path, clip=None): pg.screenshot(path=path)
