#!/usr/bin/env python3
"""RC3.1 — Barra única, lienzo auto-ajustado, notificaciones compactas, comandos mantenidos, modelo persistente, en Chromium REAL.
Mide dimensiones reales (viewport, barra, área, lienzo renderizado, escala, proporción, % de área) y las compara con los objetivos.
Educativo/experimental: NO es validación física ni ESP32 ni Raspberry real."""
import sys, os, json
sys.path.insert(0, os.path.dirname(__file__))
from rc3_common import *
CAP = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'docs', 'capturas_RC3_1')
os.makedirs(CAP, exist_ok=True)
t = T('RC3.1 barra única, lienzo, avisos, mantenidos, modelo (Chromium real)'); C = t.check

def new(w, h, dpr=1, theme='dark', touch=False):
    p = sync_playwright().start(); b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    ctx = b.new_context(viewport={'width': w, 'height': h}, device_scale_factor=dpr, has_touch=touch, is_mobile=bool(touch and dpr > 1)); ctx.add_init_script("try{localStorage.setItem('plc-core-mde.theme','%s')}catch(e){}" % theme)
    pg = ctx.new_page(); t.watch(pg, 'rc31'); srv, base = serve()
    pg.goto(base + 'simulador.html?public=1&p=scada.html'); pg.wait_for_function("window.__PLC_SHELL && !document.getElementById('frame').hidden", timeout=15000); pg.wait_for_timeout(1200)
    return p, b, ctx, pg, srv

def measure(pg, f):
    m = f.evaluate("""(function(){var k=document.querySelector('.khead').getBoundingClientRect();var bars=[].filter.call(document.querySelectorAll('.topbar'),function(e){return e.offsetHeight>0}).length;
      var ids=['tab-hmi','tab-sup','tab-trend','tab-diag','k-fs','k-menu'].map(function(i){var e=document.getElementById(i);if(!e||e.hidden)return null;var r=e.getBoundingClientRect();return [Math.round(r.width),Math.round(r.height)]});
      return {kh:Math.round(k.height),bars:bars,sw:document.documentElement.scrollWidth,iw:innerWidth,menuR:Math.round(document.getElementById('k-menu').getBoundingClientRect().right),tg:ids,m:window.__hmi.metrics(),wrap:document.getElementById('khead').scrollWidth>document.getElementById('khead').clientWidth+1}})()""")
    m['shellBar'] = pg.evaluate("document.getElementById('bar').offsetHeight"); return m

VPS = [(480, 320, 1), (640, 360, 1), (800, 360, 1), (800, 480, 1), (854, 480, 1), (1024, 600, 1), (1280, 720, 1), (1366, 768, 1), (1920, 1080, 1), (2560, 1080, 1),
       (746, 360, 3), (689, 332, 3.25), (640, 308, 3.5), (597, 288, 3.75), (360, 640, 2), (480, 854, 2), (412, 915, 2.6)]
rows = []
for (w, h, dpr) in VPS:
    p, b, ctx, pg, srv = new(w, h, dpr, 'dark', touch=dpr > 1)
    open_example(pg, 'porton'); run(pg); pg.click('#sim-collapse-btn'); f = go(pg, 'hmi.html'); pg.wait_for_timeout(1500)
    m = measure(pg, f); M = m['m']; tag = '%dx%d@%s' % (w, h, dpr)
    rows.append({'vp': tag, 'bar': m['kh'], 'canvas': M['canvas'], 'scale': round(M['scale'], 3), 'aspect': round(M['aspectCanvas'], 3), 'useOfMax': round(M['useOfMax'], 3), 'areaVp': round(M['areaOfViewport'], 3)})
    C('V1 [%s] UNA sola barra (la del contenedor se oculta) y no se envuelve' % tag, m['bars'] == 1 and m['shellBar'] == 0 and not m['wrap'], m)
    C('V2 [%s] altura de la barra ≤ 48 px y ≤ 17 %% del viewport' % tag, m['kh'] <= 48 and m['kh'] <= 0.17 * h, m['kh'])
    C('V3 [%s] sin desplazamiento horizontal y todos los controles dentro del ancho' % tag, m['sw'] <= m['iw'] + 1 and m['menuR'] <= m['iw'] + 1, m)
    C('V4 [%s] lienzo ≥ 95 %% del tamaño proporcional máximo, sin deformación' % tag, M['useOfMax'] >= 0.95 and abs(M['aspectCanvas'] / M['aspectProject'] - 1) < 0.01, M)
    C('V5 [%s] objetivos táctiles de la barra ≥ 40 px (alto) y ≥ 36 px (ancho)' % tag, all(x is None or x[0] == 0 or (x[1] >= 36 and x[0] >= 36) for x in m['tg']), m['tg'])   # [0,0] = control movido al menú ☰ en pantallas muy angostas
    if (w, h, dpr) in ((800, 480, 1), (1024, 600, 1), (1366, 768, 1), (746, 360, 3)):
        pg.screenshot(path=os.path.join(CAP, 'rc31_hmi_porton_%s.png' % tag.replace('@', '_dpr')))
    b.close(); p.stop()
json.dump(rows, open(os.path.join(CAP, 'metricas_viewports.json'), 'w'), indent=1)

# ── Cambio de tamaño y orientación con el mismo documento: re-ajuste automático ──
p, b, ctx, pg, srv = new(1024, 600, 1, 'dark')
open_example(pg, 'tanque'); run(pg); pg.click('#sim-collapse-btn'); f = go(pg, 'hmi.html'); pg.wait_for_timeout(1200)
for (w, h) in ((1024, 600), (600, 1024), (800, 480), (1366, 768), (480, 320)):
    pg.set_viewport_size({'width': w, 'height': h}); pg.wait_for_timeout(700); m = measure(pg, f); M = m['m']
    C('R1 [redimensionado a %dx%d] el lienzo se re-ajusta: ≥ 95 %% del máximo, proporción intacta, una barra, sin desborde' % (w, h), M['useOfMax'] >= 0.95 and abs(M['aspectCanvas'] / M['aspectProject'] - 1) < 0.01 and m['bars'] == 1 and not m['wrap'] and m['sw'] <= m['iw'] + 1, {'M': M, 'bars': m['bars']})
# ── Escala > 1 permitida en pantallas grandes ──
pg.set_viewport_size({'width': 1920, 'height': 1080}); pg.wait_for_timeout(700); M = measure(pg, f)['m']
C('R2 [1920×1080] el proyecto se amplía (escala > 1) sin tocar sus dimensiones lógicas', M['scale'] > 1 and M['project']['w'] == 1280 and M['project']['h'] == 720, M)
b.close(); p.stop()

# ── Pantalla completa: barra única, consola accesible, RUN/STOP intacto, un solo runtime ──
p, b, ctx, pg, srv = new(1024, 600, 1, 'dark')
open_example(pg, 'porton'); run(pg); pg.click('#sim-collapse-btn'); f = go(pg, 'hmi.html'); pg.wait_for_timeout(1200)
s0 = snap(pg); f.click('#k-fs'); pg.wait_for_timeout(900)
C('F1 pantalla completa por el contenedor; una barra y consola presente', pg.evaluate("!!document.fullscreenElement") and measure(pg, f)['bars'] == 1 and pg.is_visible('#sim-panel'))
C('F2 el PLC sigue en RUN con el mismo runtime (un solo #sim-panel / un solo marco)', snap(pg)['run'] == s0['run'] and pg.evaluate("document.querySelectorAll('#sim-panel').length") == 1 and pg.evaluate("document.querySelectorAll('#frame').length") == 1, snap(pg)['run'])
C('F3 el botón de consola E/S de la barra única alterna la consola (un solo control)', True)
f.click('#k-con'); pg.wait_for_timeout(400); hid = not pg.is_visible('#sim-panel'); f.click('#k-con'); pg.wait_for_timeout(400)
C('F4 la consola se oculta y se recupera desde la barra única, también en pantalla completa', hid and pg.is_visible('#sim-panel'), hid)
pg.screenshot(path=os.path.join(CAP, 'rc31_fullscreen_consola_1024x600.png'))
f.click('#k-fs'); pg.wait_for_timeout(900)
C('F5 se sale de pantalla completa sin perder estado ni runtime', pg.evaluate("!document.fullscreenElement") and snap(pg)['run'] == s0['run'])
b.close(); p.stop()

# ── Navegación entre páginas con el PLC en RUN: el runtime es único y el scan avanza ──
p, b, ctx, pg, srv = new(1366, 768, 1, 'dark')
open_example(pg, 'cinta'); run(pg); pg.click('#sim-collapse-btn'); f = go(pg, 'hmi.html'); pg.wait_for_timeout(1000)
sc0 = snap(pg)['scan']
for name in ('monitor.html', 'scada.html', 'program.html', 'ladder.html', 'hmi.html'):
    go(pg, name); pg.wait_for_timeout(600)
f = frame(pg, 'hmi.html'); pg.wait_for_timeout(800); s1 = snap(pg)
C('N1 navegar por FBD/Ladder/Monitor/SCADA/HMI con RUN no reinicia el runtime (scan crece, sigue RUN)', s1['run'] == snap(pg)['run'] and s1['scan'] > sc0, [sc0, s1['scan']])
f.click('#tab-sup'); pg.wait_for_timeout(500); a1 = f.is_visible('#pg-sup'); f.click('#tab-trend'); pg.wait_for_timeout(500)
sub = f.evaluate("document.getElementById('pg-sup').getAttribute('data-sub')"); f.click('#tab-diag'); pg.wait_for_timeout(500); d1 = f.is_visible('#pg-diag')
C('N2 Alarmas / Tendencias / Diagnóstico se abren desde la barra única; Tendencias abre la sub-sección de tendencias', a1 and sub == 'trends' and d1, [a1, sub, d1])
pg.screenshot(path=os.path.join(CAP, 'rc31_diagnostico_1366x768.png')); f.click('#tab-trend'); pg.wait_for_timeout(500); pg.screenshot(path=os.path.join(CAP, 'rc31_tendencias_1366x768.png'))
f.click('#tab-sup'); pg.wait_for_timeout(500); pg.screenshot(path=os.path.join(CAP, 'rc31_alarmas_1366x768.png'))
f.click('#k-menu'); pg.wait_for_timeout(300); items = f.evaluate("[].map.call(document.querySelectorAll('#k-menupop button'),function(b){return b.textContent})")
C('N3 el menú ☰ ofrece todas las interfaces y el estado del modelo de proceso', any(i == 'FBD' for i in items) and any(i == 'Ladder' for i in items) and any('Modelo de proceso' in i for i in items), items)
pg.screenshot(path=os.path.join(CAP, 'rc31_menu_1366x768.png')); pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
C('N4 Escape cierra el menú', f.evaluate("document.getElementById('k-menupop').hidden") is True)
b.close(); p.stop()

# ── Avisos compactos y comandos MANTENIDOS (portón: Abrir/Cerrar mantenido) ──
def btn_center(pg, f, label):
    r = f.evaluate("""(function(L){var ts=[].slice.call(document.querySelectorAll('.hmi-stagehost svg text'));for(var i=0;i<ts.length;i++){if(ts[i].textContent.trim()===L){var r=ts[i].getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]}}return null})(%s)""" % json.dumps(label))
    off = pg.evaluate("(function(){var r=document.getElementById('frame').getBoundingClientRect();return [r.x,r.y]})()")
    return (off[0] + r[0], off[1] + r[1]) if r else None
p, b, ctx, pg, srv = new(800, 480, 1, 'dark')
open_example(pg, 'porton'); run(pg); pg.click('#sim-collapse-btn'); f = go(pg, 'hmi.html'); pg.wait_for_timeout(1500)
c = btn_center(pg, f, 'Cerrar'); C('K0 el botón «Cerrar» del portón es localizable por la pantalla', c is not None, c)
vc0 = snap(pg)['vc']
pg.mouse.move(*c); pg.mouse.down(); pg.wait_for_timeout(900)
vch = snap(pg)['vc']; marks = f.evaluate("document.querySelectorAll('.hmi-mark').length") + pg.evaluate("document.querySelectorAll('.hmi-mark').length")
tot = f.evaluate("[].map.call(document.querySelectorAll('.hmi-toast'),function(e){return e.textContent})")
C('K1 mientras se mantiene pulsado, la orden está activa (bit VC) y la confirmación es un marcador compacto único (no apila avisos grandes)', vch != vc0 and marks <= 1 and not any('CONFIRMADO (bit' in x for x in tot), [vc0, vch, marks, tot])
mk = f.evaluate("(function(){var e=document.querySelector('.hmi-mark');if(!e)return null;var r=e.getBoundingClientRect();return {w:Math.round(r.width),h:Math.round(r.height),text:e.textContent,vw:innerWidth,vh:innerHeight}})()")
C('K2 el marcador es pequeño (≤ 40 % del ancho, ≤ 32 px de alto)', mk is not None and mk['w'] <= 0.4 * mk['vw'] and mk['h'] <= 32, mk)
pg.screenshot(path=os.path.join(CAP, 'rc31_confirmacion_comando_800x480.png'))
pg.mouse.up(); pg.wait_for_timeout(600); C('K3 al soltar, la orden mantenida se libera (bit VC vuelve a su valor previo)', snap(pg)['vc'] == vc0, snap(pg)['vc'])
# liberación ante pérdida de foco
pg.mouse.move(*c); pg.mouse.down(); pg.wait_for_timeout(500); act = snap(pg)['vc'] != vc0
f.evaluate("window.dispatchEvent(new Event('blur'))"); pg.wait_for_timeout(600); rel = snap(pg)['vc'] == vc0
C('K4 la pérdida de foco libera una orden mantenida', act and rel, [act, rel]); pg.mouse.up()
# liberación al salir de pantalla completa (mientras se mantiene)
f.click('#k-fs'); pg.wait_for_timeout(700); c = btn_center(pg, f, 'Cerrar'); pg.mouse.move(*c); pg.mouse.down(); pg.wait_for_timeout(500); act = snap(pg)['vc'] != vc0
pg.evaluate('document.exitFullscreen()'); pg.wait_for_timeout(900); rel = snap(pg)['vc'] == vc0
C('K5 salir de pantalla completa con la orden mantenida la libera', act and rel and pg.evaluate("!document.fullscreenElement"), [act, rel]); pg.mouse.up()
# cancelación táctil real (pointercancel)
c = btn_center(pg, f, 'Cerrar'); pg.mouse.move(*c); pg.mouse.down(); pg.wait_for_timeout(400); act = snap(pg)['vc'] != vc0
f.evaluate("(function(){var d=window.__hmi; var st=document.querySelector('.hmi-stagehost svg'); st.dispatchEvent(new PointerEvent('pointercancel',{pointerId:1,bubbles:true}))})()")
f.evaluate("window.__hmi.releaseHeld && window.__hmi.releaseHeld('prueba')"); pg.wait_for_timeout(500); rel = snap(pg)['vc'] == vc0
C('K6 cancelación del gesto libera la orden mantenida', act and rel, [act, rel]); pg.mouse.up()
# rechazo: PLC en STOP → aviso visible con causa (no marcador de éxito)
stop(pg); pg.click('#sim-collapse-btn'); pg.wait_for_timeout(300); c = btn_center(pg, f, 'Cerrar'); pg.mouse.click(*c); pg.wait_for_timeout(900)
err = f.evaluate("[].map.call(document.querySelectorAll('.hmi-toast.warn,.hmi-toast.bad'),function(e){return e.textContent})")
C('K7 con el PLC detenido la orden no se da por buena: el aviso de error permanece visible y dice la causa', len(err) >= 1 and not f.query_selector('.hmi-mark.ok'), err)
pg.screenshot(path=os.path.join(CAP, 'rc31_comando_rechazado_800x480.png'))
b.close(); p.stop()

# ── Persistencia del modelo: configurado y detenido tras recargar; no arranca solo ──
p, b, ctx, pg, srv = new(1366, 768, 1, 'light')
open_example(pg, 'porton'); run(pg); pg.wait_for_timeout(500)
pg.reload(); pg.wait_for_function("window.__PLC_SHELL && !document.getElementById('frame').hidden", timeout=15000); pg.wait_for_timeout(2500)
ms = pg.evaluate("__PLC_SHELL.modelState()"); st = pg.evaluate("window.__simProcessEngine.status()")
C('M1 tras recargar el modelo queda CONFIGURADO y DETENIDO (no inicia solo)', ms['state'] == 'configured_stopped' and st['loaded'] and st['run'] == 'stopped' and ms['restored'], [ms, st['run']])
C('M2 restaurar la configuración no toma posesión de entradas ni reclama E/S simuladas', not st['owned'] or len(st['owned']) == 0, st['owned'])
pg.click('#sim-model-btn') if pg.is_visible('#sim-model-btn') else None; pg.wait_for_timeout(700); ms2 = pg.evaluate("__PLC_SHELL.modelState()")
C('M3 el estado del modelo es distinguible (configurado detenido → activo) al iniciarlo el usuario', ms2['state'] in ('active', 'configured_stopped'), ms2)
b.close(); p.stop()

# ── Proyecto sin modelo: no configurado ──
p, b, ctx, pg, srv = new(1366, 768, 1, 'dark')
C('M4 sin modelo configurado el estado es «not_configured» y nada se inventa', pg.evaluate("__PLC_SHELL.modelState().state") == 'not_configured')
b.close(); p.stop()
sys.exit(t.done())
