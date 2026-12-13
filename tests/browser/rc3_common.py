"""RC3 — ayudas de navegador REAL (Chromium): el usuario opera con el ratón/teclado sobre la consola E/S y el HMI; no se inyectan variables."""
import sys, os, json
sys.path.insert(0, os.path.dirname(__file__))
from hmi_common import *

def open_sim(t, w=1366, h=768, theme='dark', public=True, page='scada.html'):
    p = sync_playwright().start(); b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    ctx = b.new_context(viewport={'width': w, 'height': h}); ctx.add_init_script("try{localStorage.setItem('plc-core-mde.theme','%s')}catch(e){}" % theme)
    pg = ctx.new_page(); t.watch(pg, 'rc3')
    srv, base = serve()
    pg.goto(base + 'simulador.html?' + ('public=1&' if public else '') + 'p=' + page); pg.wait_for_function("window.__PLC_SHELL && !document.getElementById('frame').hidden", timeout=15000); pg.wait_for_timeout(1500)
    return p, b, pg, srv

def frame(pg, name):
    for _ in range(40):
        for f in pg.frames:
            if '/' + name in f.url: return f
        pg.wait_for_timeout(250)
    raise Exception('sin frame ' + name)

def go(pg, name, hash=None):
    pg.evaluate("__PLC_SHELL.go(%s%s)" % (json.dumps(name), (',' + json.dumps(hash)) if hash else '')); pg.wait_for_timeout(1800); return frame(pg, name)

def open_example(pg, n):
    f = go(pg, 'scada.html', 'proj=' + n)
    f.wait_for_selector('#pj-ex-' + n, state='visible', timeout=8000); f.click('#pj-ex-' + n); pg.wait_for_timeout(500)
    if f.query_selector('#pj-conf:not([hidden])'): f.click('#pj-ok')
    f.wait_for_selector('#pj-secs', timeout=6000); f.click('#pj-apply'); f.wait_for_selector('#pj-conf:not([hidden])'); f.click('#pj-ok'); pg.wait_for_timeout(500)
    f.click('#pj-tosim'); f.wait_for_selector('#pj-conf:not([hidden])'); f.click('#pj-ok'); pg.wait_for_timeout(500)

def console_expand(pg):
    if pg.evaluate("document.getElementById('sim-panel').classList.contains('sim-collapsed')"): pg.click('#sim-collapse-btn'); pg.wait_for_timeout(300)

def run(pg): console_expand(pg); pg.click('#sim-run-btn'); pg.wait_for_timeout(300)
def stop(pg): console_expand(pg); pg.click('#sim-stop-btn'); pg.wait_for_timeout(300)
def model_toggle(pg): console_expand(pg); pg.click('#sim-model-btn'); pg.wait_for_timeout(500)
def set_ai(pg, raw): console_expand(pg); pg.fill('#sim-ai-0', str(raw)); pg.wait_for_timeout(300)
def click_di(pg, i): console_expand(pg); pg.click('#sim-in-%d' % i); pg.wait_for_timeout(300)
def hold_di(pg, i, ms):
    console_expand(pg); bb = pg.locator('#sim-in-%d' % i).bounding_box(); pg.mouse.move(bb['x'] + bb['width'] / 2, bb['y'] + bb['height'] / 2); pg.mouse.down(); pg.wait_for_timeout(ms); pg.mouse.up(); pg.wait_for_timeout(200)

def speed(pg, x): pg.evaluate("__PLC_SHELL.clock.setSpeed(%s)" % x)   # acelera el RELOJ VIRTUAL (no el modelo ni el repintado)

def snap(pg):
    return json.loads(pg.evaluate("""JSON.stringify((function(){ var s = __PLC_SHELL.ScadaSim.snapshot(); var e = window.__simProcessEngine;
      return { run: s.run, scan: s.scan, in: s['in'], ai: s.ai, out: s.out, pwm: s.pwm, pm: s.pm, ef: s.ef, mv: s.mv, vc: s.vc, owned: e ? e.status().owned : null, modelRun: e ? e.status().run : null,
      panelPwm: [0,1,2,3].map(function (i) { return document.getElementById('sim-pwm-val-' + i).textContent; }),
      leds: [0,1,2,3].map(function (i) { return /\\bon\\b/.test(document.getElementById('sim-led-out' + i).className); }) }; })())"""))
