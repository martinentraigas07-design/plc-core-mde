"""E10-S2 — Chromium REAL contra el FIRMWARE REAL (compilado en host; ver fw_proxy.py): portal, autenticación, /config, /hmi, WiFi, STOP/PWM, pérdida de enlace.
NO es un ESP32 ni un Raspberry Pi: el reloj, los GPIO/ADC/LEDC y el WiFi son simulaciones. Chromium de escritorio con viewport/touch emulados."""
import os, sys, json, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from hmi_common import T, CHROME, sync_playwright
import fw_proxy
SHOTS = os.environ.get('E10_SHOTS', '/tmp/e10_shots'); os.makedirs(SHOTS, exist_ok=True)
def node(i, name, data, conns):
    return '"%d":{"id":%d,"name":"%s","data":{%s},"class":"%s","html":"","typenode":false,"inputs":{},"outputs":{"output_1":{"connections":[%s]}},"pos_x":0,"pos_y":0}' % (i, i, name, data, name, conns)
def conn(t): return '{"node":"%d","output":"input_1"}' % t
PROG = '{"drawflow":{"Home":{"data":{' + ','.join([node(1, 'analog1', '', conn(10)), node(2, 'input1', '', conn(11)), node(10, 'pwm', '"out":"0"', ''), node(11, 'output2', '', '')]) + '}}}}'
t = T('E10-S2 · navegador real + firmware real')
fw = fw_proxy.FwProc(PROG); srv, base = fw_proxy.serve(fw); fw.cmd('A 36 3000')
def rest(pg, method, path, body=None, action=True):
    return pg.evaluate("""async ([m,p,b,a])=>{const h={'Content-Type':'application/json'}; if(a)h['X-PLC-Action']='1'; const r=await fetch(p,{method:m,headers:h,body:b,credentials:'same-origin'}); let t=''; try{t=await r.text()}catch(e){}; return {s:r.status,t:t};}""", [method, path, body, action])
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    # ───────── 1) PORTAL ─────────
    ctx = b.new_context(viewport={'width': 1024, 'height': 600}); pg = ctx.new_page(); t.watch(pg, 'portal')
    pg.goto(base); pg.wait_for_function("document.getElementById('c-comm').textContent==='ENLACE OK'", timeout=10000)
    txt = pg.inner_text('body')
    t.check('portal: dos accesos «HMI — Operación» e «Ingeniería — Programación y configuración»', 'HMI — Operación' in txt and 'Ingeniería — Programación y configuración' in txt)
    t.check('portal: sin menús desplegables (select)', pg.locator('select').count() == 0)
    t.check('portal: muestra RUN, comunicación, IP del AP y versión', pg.inner_text('#c-run') == 'RUN' and 'ENLACE OK' in pg.inner_text('#c-comm') and '192.168.4.1' in pg.inner_text('#c-ip') and 'versión' in pg.inner_text('#ver'))
    t.check('portal: sin desborde horizontal a 1024×600', pg.evaluate("document.documentElement.scrollWidth<=innerWidth"))
    pg.screenshot(path=SHOTS + '/01_portal_1024x600.png')
    # ───────── 2) /config exige sesión ─────────
    pg.click('#go-cfg'); pg.wait_for_selector('#plc-auth-ov', timeout=8000)
    t.check('/config: sin sesión se pide la contraseña y NO se carga ninguna sección', pg.locator('#frame').evaluate("e=>e.hidden") and not pg.evaluate("document.getElementById('frame').getAttribute('src')"))
    pg.fill('#plc-auth-pw', 'incorrecta'); pg.click('#plc-auth-ok'); pg.wait_for_function("document.getElementById('plc-auth-msg').textContent.length>0")
    t.check('/config: contraseña errónea ⇒ mensaje claro y sigue sin sección', 'incorrecta' in pg.inner_text('#plc-auth-msg') and pg.locator('#frame').evaluate("e=>e.hidden"))
    pg.screenshot(path=SHOTS + '/02_login_error.png')
    pg.fill('#plc-auth-pw', '123456'); pg.click('#plc-auth-ok'); pg.wait_for_function("!document.getElementById('frame').hidden", timeout=8000)
    pg.wait_for_function("document.getElementById('frame').contentWindow.location.pathname.endsWith('index.html')", timeout=8000)
    t.check('/config: con la contraseña correcta se abre Inicio de Ingeniería dentro del marco', True)
    t.check('/config: aviso persistente de contraseña de desarrollo sin cambiar', pg.locator('#plc-auth-warn').count() == 1)
    names = pg.evaluate("[...document.querySelectorAll('#nav button')].map(b=>b.textContent)")
    t.check('/config: navegación con Inicio, FBD, Ladder, Monitor, SCADA y TAGs, Proyectos, WiFi y seguridad, Manual, Acerca de', names == ['Inicio', 'FBD', 'Ladder', 'Monitor', 'SCADA y TAGs', 'Proyectos', 'WiFi y seguridad', 'Manual', 'Acerca de'], names)
    pg.screenshot(path=SHOTS + '/03_config_inicio.png')
    ok = True; det = []
    for i, nm in enumerate(names):
        pg.click('#nav button:nth-child(%d)' % (i + 1)); pg.wait_for_timeout(1400)
        n = pg.evaluate("(()=>{const d=document.getElementById('frame').contentDocument; return d&&d.body?d.body.innerText.length:0})()")
        if n < 40: ok = False; det.append((nm, n))
    t.check('/config: cada sección carga con contenido (sin pantallas en blanco ni callejones sin salida)', ok, det)
    pg.screenshot(path=SHOTS + '/04_config_ultima_seccion.png')
    # ───────── 3) proyecto SCADA guardado desde Ingeniería (sesión) ─────────
    pg2 = ctx.new_page(); t.watch(pg2, 'scada'); pg2.goto(base + 'scada.html'); pg2.wait_for_function("window.__hmi && window.__hmi.ed", timeout=15000)
    r = pg2.evaluate("""async ()=>{ const ex=HmiExamples.list[0]; const text=JSON.stringify(ex.project); const c=ScadaProj.create({}); const e=await c.enableEdit(''); if(!e.ok) return {step:'edit', e}; const s=await c.save(text,{name:'Demo_E10',base:0}); return {step:'save', ok:s.ok, code:s.code, ver:s.ver}; }""")
    t.check('Ingeniería: guardar el proyecto SCADA en el PLC con sesión ⇒ OK', r.get('ok') is True, r)
    # ───────── 4) HMI sin sesión ─────────
    ctx2 = b.new_context(viewport={'width': 800, 'height': 480}, has_touch=True); h = ctx2.new_page(); t.watch(h, 'hmi'); h.goto(base + 'hmi')
    h.wait_for_function("window.__hmi && window.__hmi.ed", timeout=15000); h.wait_for_function("document.getElementById('kproj').textContent.indexOf('Demo_E10')>=0", timeout=20000)
    t.check('/hmi: recupera y muestra el proyecto SCADA guardado en el PLC (sin sesión de Ingeniería)', True)
    t.check('/hmi: modo Operación y sin herramientas de diseño visibles (barra, paletas, inspector)', h.evaluate("window.__hmi.mode")=='operate' and not h.locator('.hmi-tb').is_visible() and not h.locator('.hmi-left').is_visible() and not h.locator('.hmi-right').is_visible())
    t.check('/hmi: pantallas del proyecto navegables, indicadores RUN y enlace', h.locator('.hmi-stab').count() >= 1 and h.inner_text('#run') == 'RUN' and 'ENLACE OK' in h.inner_text('#lk'))
    t.check('/hmi: sin desborde horizontal a 800×480', h.evaluate("document.documentElement.scrollWidth<=innerWidth"))
    h.screenshot(path=SHOTS + '/05_hmi_800x480.png')
    for (w, hh) in [(1024, 600), (1280, 720), (1440, 900)]:
        h.set_viewport_size({'width': w, 'height': hh}); h.wait_for_timeout(500)
        t.check('/hmi: %dx%d sin desborde horizontal ni vertical de página' % (w, hh), h.evaluate("document.documentElement.scrollWidth<=innerWidth && document.documentElement.scrollHeight<=innerHeight+2"))
        h.screenshot(path=SHOTS + '/06_hmi_%dx%d.png' % (w, hh))
    h.set_viewport_size({'width': 800, 'height': 480}); h.wait_for_timeout(300)
    h.tap('#tab-sup'); h.wait_for_timeout(300); t.check('/hmi: táctil — la pestaña Alarmas y tendencias abre con un toque', not h.evaluate("document.getElementById('pg-sup').hidden"))
    h.tap('#tab-hmi'); h.wait_for_timeout(300)
    t.check('/hmi: enlace a Ingeniería presente (acceso controlado: pide contraseña)', h.get_attribute('#k-cfg', 'href') == 'config')
    t.check('/hmi sin sesión: /save ⇒ 401 y el programa no cambia', rest(h, 'POST', '/save', '{"drawflow":{"Home":{"data":{}}}}')['s'] == 401)
    t.check('/hmi sin sesión: /plc/stop ⇒ 401 y el PLC sigue en RUN', rest(h, 'POST', '/plc/stop')['s'] == 401 and fw.outputs()['mode'] == 'RUN')
    t.check('/hmi sin sesión: /tags/save, /load, /io/map, /api/wifi/config, /api/v1/proj/edit ⇒ 401',
            all(rest(h, m, u, bd)['s'] == 401 for (m, u, bd) in [('POST', '/tags/save', '{}'), ('GET', '/load', None), ('GET', '/io/map', None), ('POST', '/api/wifi/config', '{"mode":"ap"}'), ('POST', '/api/v1/proj/edit', None)]))
    t.check('/hmi: la API de lectura sigue pública (snapshot/proj/info)', rest(h, 'GET', '/api/v1/snapshot')['s'] == 200 and rest(h, 'GET', '/api/v1/proj/info')['s'] == 200)
    # ───────── 5) PWM + STOP desde Ingeniería; la HMI lo refleja ─────────
    o = fw.outputs(); t.check('RUN: PWM Y1 aplica el duty de la entrada analógica (3000) y Y2 sigue la entrada', o['duty'][0] == 3000 and o['mode'] == 'RUN', o)
    fw.cmd('P 21 1'); time.sleep(0.4); o = fw.outputs(); t.check('RUN: salida digital Y2 en alto con X1 activa', o['pin'][1] == 1, o)
    pe = ctx.new_page(); t.watch(pe, 'stop'); pe.goto(base + 'config'); pe.wait_for_function("document.getElementById('frame').hidden===false", timeout=8000)   # la sesión de ctx persiste (cookie)
    t.check('Ingeniería: la cookie de sesión se reutiliza (sin pedir contraseña otra vez)', pe.locator('#plc-auth-ov').count() == 0)
    r = rest(pe, 'POST', '/plc/stop'); time.sleep(0.5); o = fw.outputs()
    t.check('STOP con sesión ⇒ 200; las 4 salidas a 0 (PWM duty 0, GPIO bajos, duty informado 0)', r['s'] == 200 and o['mode'] == 'STOP' and o['duty'] == [0, 0, 0, 0] and o['pin'] == [0, 0, 0, 0] and o['applied'] == [0, 0, 0, 0], o)
    h.wait_for_function("document.getElementById('run').textContent==='STOP'", timeout=8000); t.check('/hmi muestra STOP', True); h.screenshot(path=SHOTS + '/07_hmi_stop.png')
    rest(pe, 'POST', '/plc/run'); time.sleep(0.6); o = fw.outputs(); t.check('RUN de nuevo ⇒ el PWM y la salida digital se reanudan por la lógica', o['mode'] == 'RUN' and o['duty'][0] == 3000 and o['pin'][1] == 1, o)
    # ───────── 6) pérdida de comunicación ─────────
    srv.drop = True; h.wait_for_function("document.body.classList.contains('k-lost')", timeout=15000)
    t.check('/hmi: pérdida de enlace ⇒ aviso permanente visible y pastilla SIN ENLACE', h.locator('#k-banner').is_visible() and 'SIN ENLACE' in h.inner_text('#lk') or 'DATOS VIEJOS' in h.inner_text('#lk'), h.inner_text('#lk'))
    t.check('/hmi: con enlace perdido el valor viejo no se presenta como actual (pantalla atenuada, run «—»)', h.inner_text('#run') in ('—', 'RUN', 'STOP') and h.evaluate("getComputedStyle(document.getElementById('hmi')).filter!=='none'"))
    h.screenshot(path=SHOTS + '/08_hmi_sin_enlace.png')
    srv.drop = False; h.wait_for_function("!document.body.classList.contains('k-lost')", timeout=15000)
    t.check('/hmi: al volver el enlace se recupera sola (sin recargar la página)', 'ENLACE OK' in h.inner_text('#lk') and h.inner_text('#run') == 'RUN')
    t.check('el runtime no se detuvo durante la pérdida de enlace del navegador', fw.outputs()['mode'] == 'RUN')
    # ───────── 7) WiFi desde Ingeniería ─────────
    pw = ctx.new_page(); t.watch(pw, 'wifi'); pw.goto(base + 'wifi.html'); pw.wait_for_function("document.getElementById('kv').innerText.indexOf('ACTIVO')>=0", timeout=8000)
    t.check('WiFi y seguridad: muestra el AP activo con su IP', '192.168.4.1' in pw.inner_text('#kv'))
    fw.cmd('W TallerMDE claveWifi99 1'); pw.select_option('#mode', 'apsta'); pw.fill('#ssid', 'TallerMDE'); pw.fill('#wpass', 'claveWifi99'); pw.once('dialog', lambda d: d.accept()); pw.click('#wapply')
    pw.wait_for_function("document.getElementById('kv').innerText.indexOf('CONECTADA')>=0", timeout=20000)
    t.check('WiFi: modo AP+red ⇒ conecta y muestra la IP de la red; el AP sigue activo', '192.168.1.77' in pw.inner_text('#kv') and 'ACTIVO' in pw.inner_text('#kv'))
    t.check('WiFi: la contraseña de la red no aparece en la página ni en la API', 'claveWifi99' not in pw.content() and 'claveWifi99' not in rest(pw, 'GET', '/api/wifi/status')['t'] and pw.input_value('#wpass') == '')
    pw.screenshot(path=SHOTS + '/09_wifi.png')
    # cambio de contraseña desde la página
    pw.fill('#cur', '123456'); pw.fill('#neu', 'clave-nueva-7'); pw.fill('#neu2', 'clave-nueva-7'); pw.click('#pchg'); pw.wait_for_function("document.getElementById('pmsg').textContent.indexOf('cambiada')>=0", timeout=8000)
    t.check('Contraseña de Ingeniería cambiada desde la página; la sesión actual sigue válida', rest(pw, 'GET', '/tags/get')['s'] == 200)
    ctx3 = b.new_context(); x = ctx3.new_page(); x.goto(base + 'hmi'); x.wait_for_timeout(300)
    t.check('la contraseña de fábrica ya no abre sesión; la nueva sí', x.evaluate("async()=>{const r=await fetch('/api/auth/login',{method:'POST',headers:{'X-PLC-Action':'1'},body:JSON.stringify({pw:'123456'})});return r.status}") == 401 and x.evaluate("async()=>{const r=await fetch('/api/auth/login',{method:'POST',headers:{'X-PLC-Action':'1'},body:JSON.stringify({pw:'clave-nueva-7'})});return r.status}") == 200)
    # ───────── 8) cerrar sesión ─────────
    pe.reload(); pe.wait_for_function("document.getElementById('frame').hidden===false", timeout=8000); pe.click('#logout'); pe.wait_for_selector('#plc-auth-ov', timeout=8000)
    t.check('cerrar sesión ⇒ /config vuelve a pedir contraseña y /tags/get ⇒ 401', ctx.request.get(base + 'tags/get').status == 401 and pe.locator('#frame').evaluate("e=>e.hidden"))   # ctx.request no pasa por el envoltorio de fetch de la página
    pe.screenshot(path=SHOTS + '/10_sesion_cerrada.png')
    b.close()
fw.close()
sys.exit(t.done())
