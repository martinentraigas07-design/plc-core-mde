#!/usr/bin/env python3
"""E9.1-B — Runtime único del simulador, probado en Chromium REAL (Playwright). jsdom NO sustituye esta prueba.
Uso: python3 tests/browser/t_e9_runtime_unico.py [directorio_capturas]
Sirve la raíz por HTTP en 127.0.0.1 (contexto seguro: Web Locks disponible, igual que GitHub Pages por https).
Requiere playwright (pip) y Chrome/Chromium (/usr/bin/google-chrome o $CHROME_PATH). Sin ellos: sale con código 2 (NO es un "pasa")."""
import os, sys, json, threading, http.server, socketserver, functools, time
try:
    from playwright.sync_api import sync_playwright
except Exception as e:
    print('SIN PLAYWRIGHT: ' + str(e)); sys.exit(2)
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'docs', 'capturas_E9_1B'))
CHROME = os.environ.get('CHROME_PATH', '/usr/bin/google-chrome')
if not os.path.exists(CHROME): print('SIN CHROME en ' + CHROME); sys.exit(2)
os.makedirs(OUT, exist_ok=True)
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = socketserver.ThreadingTCPServer(('127.0.0.1', 0), functools.partial(Q, directory=ROOT)); srv.daemon_threads = True
PORT = srv.server_address[1]; threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = f'http://127.0.0.1:{PORT}/'
LAD = open(os.path.join(ROOT, 'examples/Control_Tanque_Ladder.plc'), encoding='utf-8').read()
npass = nfail = 0; errors = []
def check(name, cond, detail=''):
    global npass, nfail
    if cond: npass += 1; print('PASS ' + name)
    else: nfail += 1; print('FAIL ' + name + ('  -> ' + str(detail) if detail != '' else ''))
def wait(pg, ms): pg.wait_for_timeout(ms)
def watch(pg, tag):
    pg.on('pageerror', lambda e: errors.append(f'{tag}: pageerror {str(e)[:160]}'))
    pg.on('console', lambda m: m.type == 'error' and 'fonts.g' not in m.text and 'favicon' not in m.text and 'Failed to load resource' not in m.text and errors.append(f'{tag}: console.error {m.text[:160]}'))
def sub(pg, name):
    for f in pg.frames:
        if f.url.split('?')[0].endswith('/' + name): return f
    return None
def wait_sub(pg, name, ms=8000):
    t = time.time()
    while time.time() - t < ms / 1000:
        f = sub(pg, name)
        if f:
            try:
                if f.evaluate('document.readyState') == 'complete': return f
            except Exception: pass
        pg.wait_for_timeout(100)
    return None
def go(pg, label, name):
    pg.click(f'#nav button:has-text("{label}")'); return wait_sub(pg, name)
SC = lambda pg: pg.evaluate('SimState.scanCount')
TON = lambda pg: pg.evaluate("(() => { const n = SimState.nodes.find(n => n.name === 'ton'); return n && n.timerRunning ? Math.round(performance.now() - n.timerStart) : 0; })()")
TST = lambda pg: pg.evaluate("(SimState.nodes.find(n=>n.name==='ton')||{}).timerStart")
CTR = lambda pg: pg.evaluate("(SimState.nodes.find(n=>n.name==='ctu')||{}).intValue")
def rate(pg, ms=1000):
    a = SC(pg); wait(pg, ms); b = SC(pg); return (b - a) * 1000.0 / ms
def shot(pg, name): pg.screenshot(path=os.path.join(OUT, name + '.png'))

with sync_playwright() as pw:
    br = pw.chromium.launch(executable_path=CHROME, headless=True, args=['--no-sandbox'])
    ctx = br.new_context(viewport={'width': 1366, 'height': 860}); ctx.add_init_script("window.confirm = () => true; window.alert = m => { (window.__alerts = window.__alerts || []).push(String(m)); };")
    P = ctx.new_page(); watch(P, 'tab1')
    # ── 0. Arranque: un solo runtime en el contenedor ──
    P.goto(BASE + 'simulador.html'); wait(P, 1200)
    check('0.1 contexto seguro y Web Locks disponibles (mecanismo real, no el de reserva)', P.evaluate('isSecureContext && !!navigator.locks'))
    check('0.2 el contenedor es owner por Web Locks', P.evaluate('SimSingle.role') == 'owner' and P.evaluate('SimSingle.mechanism') == 'weblocks', P.evaluate('SimSingle.role'))
    fr = wait_sub(P, 'index.html'); check('0.3 Inicio cargada dentro del contenedor y marcada en la barra', fr is not None and P.get_attribute('#nav button[data-page="index.html"]', 'aria-current') == 'page')
    check('0.4 la página embebida comparte el SimState del contenedor (mismo objeto)', fr.evaluate('SimSingle.embedded && SimState === parent.__PLC_SHELL.SimState'))
    check('0.5 la página embebida NO ejecuta runtime propio (sin scan en el marco)', fr.evaluate('typeof _scanInterval !== "undefined" && _scanInterval === null'))
    P.evaluate('window.__marker = "vivo"; window.__sid = (SimState.__sid = Math.random())')
    check('0.6 sin programa guardado el PLC simulado no ejecuta scan (igual que E8)', rate(P, 500) == 0)
    # ── 1-3. Crear programa en el editor FBD, guardar y ejecutar ──
    fb = go(P, 'FBD', 'program.html'); check('1.0 FBD cargada dentro del contenedor', fb is not None)
    fb.evaluate("""() => { addInput1(); addTON(); addOutput1(); addCTU(); addOutput2();
      const e = editor; e.addConnection(1, 2, 'output_1', 'input_1'); e.addConnection(2, 3, 'output_1', 'input_1');
      e.addConnection(1, 4, 'output_1', 'input_1'); e.addConnection(4, 5, 'output_1', 'input_1');
      e.updateNodeDataFromId(2, { time: 60000 }); e.updateNodeDataFromId(4, { value: 10 }); }""")
    fb.evaluate('saveProgram()'); wait(P, 700)
    check('2.1 «Guardar en PLC» cargó el programa en el runtime ÚNICO del contenedor (5 nodos, RUN)', P.evaluate('SimState.nodes.length') == 5 and P.evaluate('SimState.plcMode') == 'RUN', P.evaluate('SimState.nodes.length'))
    check('2.2 el programa guardado queda en localStorage (persistencia de programa, no del runtime)', P.evaluate('!!localStorage.getItem("plc_program")'))
    fb.evaluate('PlcApi.plcRun()'); wait(P, 300); r = rate(P, 800); check('3.1 RUN desde el editor y scan a ≈100 Hz (un solo runtime, no el doble)', P.evaluate('SimState.plcMode') == 'RUN' and 70 <= r <= 130, round(r, 1))
    # ── 4-5. Activar entradas, arrancar temporizador y contador ──
    P.evaluate('SimState.inputs[0] = true'); wait(P, 120); P.evaluate('SimState.inputs[0] = false'); wait(P, 120)
    P.evaluate('SimState.inputs[0] = true'); wait(P, 120); P.evaluate('SimState.inputs[0] = false'); wait(P, 120)
    P.evaluate('SimState.inputs[0] = true'); wait(P, 1500)
    t1, c1, s1, ts1 = TON(P), CTR(P), SC(P), TST(P)
    check('4.1 el contador contó 3 flancos', c1 == 3, c1); check('4.2 el temporizador corre (>1 s transcurrido, aún sin llegar al preset de 60 s)', 1000 < t1 < 60000, t1)
    # ── 6-8. Navegar a SCADA sin reiniciar; volver; continuidad ──
    sd = go(P, 'SCADA', 'scada.html'); check('6.1 SCADA dentro del contenedor', sd is not None)
    wait(P, 1500)
    t2, c2, s2 = TON(P), CTR(P), SC(P)
    OPEN = "try{ if(typeof simPanelIsOpen==='function' && !simPanelIsOpen()) simPanelToggle(); }catch(e){}; 0"
    for _c in (P, sd):      # E10: la consola es UNA y vive en el contenedor; el marco solo delega
        try: _c.evaluate(OPEN)
        except Exception: pass
    wait(P, 400)
    pt = P.evaluate("document.querySelector('#sim-panel') ? document.querySelector('#sim-panel').innerText : ''")
    check('6.1a E10: una sola consola (en el contenedor) y ninguna en el marco', P.evaluate("document.querySelectorAll('#sim-panel').length") == 1 and sd.evaluate("document.querySelectorAll('#sim-panel').length") == 0)
    import re as _re
    m = _re.search(r'TON\[0\][\s\S]*?(-?\d+)ms/60000ms', pt)
    check('6.1b el temporizador de la consola (en el contenedor) usa el reloj del contenedor: valor positivo y coherente', m is not None and 1000 < int(m.group(1)) < 60000, m and m.group(1))
    check('6.1c una sola barra de tema en pantalla (el interruptor del contenedor; el del marco no se monta)', P.evaluate("document.querySelectorAll('#theme-toggle').length") == 1 and sd.evaluate("document.querySelectorAll('#theme-toggle').length") == 0)
    check('6.2 contador intacto tras navegar a SCADA', c2 == c1, [c1, c2]); check('6.3 temporizador continuó (mismo instante de arranque, transcurrido creciente)', TST(P) == ts1 and t2 >= t1 + 1000, [t1, t2, ts1, TST(P)])
    check('6.4 scanCount siguió creciendo (no se reinició)', s2 > s1 + 100, [s1, s2])
    check('6.5 el contenedor no se recargó (marcador y SimState idénticos)', P.evaluate('window.__marker') == 'vivo' and P.evaluate('SimState.__sid === window.__sid'))
    check('6.6 SCADA lee el mismo runtime: DI0 ON, enlace OK, calidad GOOD', sd.evaluate("document.getElementById('lk').textContent") == 'ENLACE OK' and sd.evaluate("[...document.querySelectorAll('#tags tr')].find(r=>r.cells[0].textContent==='DI0').textContent").find('ON') >= 0 and 'GOOD' in sd.evaluate("[...document.querySelectorAll('#tags tr')].find(r=>r.cells[0].textContent==='DI0').cells[3].textContent"))
    check('6.7 tabla de TAGs completa (2 DI + 4 DO + 1 AI + 16 VC + 8 VS + 4 PW + 4 DL + 4 PD + 8 MV (RC3; MV solo si el PLC informa mv_slots, como el simulador) = 51)', sd.evaluate("document.querySelectorAll('#tags tr').length") == 51)
    # temas
    P.evaluate("PlcTheme.set('dark')"); wait(P, 400); shot(P, 'scada_oscuro'); dk = sd.evaluate("getComputedStyle(document.body).backgroundColor")
    P.evaluate("PlcTheme.set('light')"); wait(P, 400); shot(P, 'scada_claro'); lt = sd.evaluate("getComputedStyle(document.body).backgroundColor")
    check('6.8 temas claro y oscuro distintos en SCADA y data-theme aplicado', dk != lt and sd.evaluate("document.documentElement.dataset.theme") == 'light', [dk, lt])
    # operación remota: deshabilitada por defecto; habilitar explícitamente
    # E10: en el SIMULADOR la operación está armada automáticamente (entorno virtual): sin PIN ni habilitación manual; no auto-RUN.
    check('6.9 E10: simulador sin PIN ni habilitación manual (controles de armado ocultos)', sd.evaluate("(()=>{const e=document.getElementById('endis');const a=document.getElementById('arm');return (!e||e.hidden||e.offsetParent===null)&&(!a||a.offsetParent===null||a.hidden)})()"), sd.evaluate("document.getElementById('sess').textContent"))
    sd.evaluate("(()=>{ const m=document.getElementById('mode'); m.value='operate'; m.dispatchEvent(new Event('change')); })()"); wait(P, 1500)
    check('6.10 E10: concesión armada automáticamente con el PLC en RUN', 'ACTIVA' in sd.evaluate("document.getElementById('sess').textContent") or sd.evaluate("document.getElementById('sess').textContent") == 'ARMADO', sd.evaluate("document.getElementById('sess').textContent"))
    sd.evaluate("[...document.querySelectorAll('#tags tr')].find(r=>r.cells[0].textContent==='V3').querySelector('button').click()"); wait(P, 1200)
    check('7.1 comando virtual V3 ON: bit leído de vuelta en el runtime único y CONFIRMED en el log', P.evaluate('ScadaSim.bits()[3]') == 1 and 'CONFIRMED' in sd.evaluate("document.getElementById('log').textContent"))
    sd.evaluate("(()=>{ const r=[...document.querySelectorAll('#tags tr')].find(r=>r.cells[0].textContent==='VS0'); const i=r.querySelector('input'); i.value='123'; r.querySelector('button').click(); })()"); wait(P, 1200)
    check('7.2 setpoint VS0=123 escrito y confirmado por lectura', P.evaluate('ScadaSim.readV(0)') == 123 and 'VS0 = 123 → CONFIRMED' in sd.evaluate("document.getElementById('log').textContent"), sd.evaluate("document.getElementById('log').textContent")[:200])
    sd.evaluate("(()=>{ const r=[...document.querySelectorAll('#tags tr')].find(r=>r.cells[0].textContent==='VS0'); const i=r.querySelector('input'); i.value='99999'; r.querySelector('button').click(); })()"); wait(P, 600)
    check('7.3 setpoint fuera de rango rechazado sin tocar el valor', P.evaluate('ScadaSim.readV(0)') == 123 and 'out_of_range' in sd.evaluate("document.getElementById('log').textContent"))
    # desconexión y reconexión del enlace
    shot(P, 'scada_comandos')
    P.evaluate("() => { window.__fetchOk = window.__PLC_SHELL.fetch; window.__PLC_SHELL.fetch = () => Promise.reject(new Error('sin enlace')); window.__PLC_SHELL.linkUp = false; }"); wait(P, 4500)
    lk = sd.evaluate("document.getElementById('lk').textContent")
    di0q = sd.evaluate("[...document.querySelectorAll('#tags tr')].find(r=>r.cells[0].textContent==='DI0').cells[3].textContent")
    check('8.1 enlace cortado: la página lo informa (DATOS VIEJOS o SIN ENLACE)', lk in ('DATOS VIEJOS', 'SIN ENLACE'), lk)
    check('8.2 calidad degradada (STALE/UNAVAILABLE), nunca GOOD ni cero inventado', di0q in ('STALE', 'UNAVAILABLE'), di0q)
    shot(P, 'scada_enlace_perdido')
    P.evaluate("() => { window.__PLC_SHELL.fetch = window.__fetchOk; window.__PLC_SHELL.linkUp = true; }"); wait(P, 3500)
    check('8.3 reconexión: ENLACE OK y calidad GOOD de nuevo', sd.evaluate("document.getElementById('lk').textContent") == 'ENLACE OK' and 'GOOD' in sd.evaluate("[...document.querySelectorAll('#tags tr')].find(r=>r.cells[0].textContent==='DI0').cells[3].textContent"))
    check('8.4 el runtime no se vio afectado por el corte del enlace (contador intacto, mismo arranque del temporizador)', CTR(P) == c1 and TST(P) == ts1)
    # volver al editor
    fb2 = go(P, 'FBD', 'program.html'); wait(P, 800)
    t3, c3 = TON(P), CTR(P)
    check('9.1 al volver al editor FBD el estado continúa (contador y temporizador)', c3 == c1 and TST(P) == ts1 and t3 > t2, [c1, c3, t2, t3])
    check('9.2 el editor FBD recupera el programa guardado (5 nodos)', fb2.evaluate('Object.keys(editor.export().drawflow.Home.data).length') == 5, fb2.evaluate('Object.keys(editor.export().drawflow.Home.data).length'))
    mo = go(P, 'Monitor', 'monitor.html'); wait(P, 1200); check('9.3 Monitor lee los nodos del mismo runtime (muestra TON y CTU)', mo is not None and all(k in mo.evaluate('document.body.innerText').upper() for k in ('TON', 'CTU')))
    ini = go(P, 'Inicio', 'index.html'); wait(P, 800); shot(P, 'inicio_en_contenedor')
    check('9.4 Inicio: la entrada X0 del panel refleja el runtime (activa) y se puede cambiar desde el panel', ini.evaluate('SimState.inputs[0]') is True)
    ini.evaluate('simToggleInput(0)'); wait(P, 200); check('9.5 el panel de Inicio actúa sobre el runtime único', P.evaluate('SimState.inputs[0]') is False)
    P.evaluate('SimState.inputs[0] = true'); wait(P, 300)   # nuevo flanco provocado por la prueba: el contador pasa a c1+1
    check('9.6 tras 5 navegaciones internas: un solo runtime, scan ≈100 Hz y contador = 3 + 1 flanco provocado', 70 <= rate(P) <= 130 and CTR(P) == c1 + 1, CTR(P))
    # ── 10. Otra pestaña: nunca dos ejecuciones ──
    P2 = ctx.new_page(); watch(P2, 'tab2'); P2.goto(BASE + 'simulador.html'); wait(P2, 2500)
    check('10.1 la 2.ª pestaña queda follower y muestra aviso con «Tomar el control»', P2.evaluate('SimSingle.role') == 'follower' and P2.locator('#sim-follower-banner').count() == 1)
    shot(P2, 'segunda_pestana_follower')
    check('10.2 la 2.ª pestaña NO ejecuta scan ni tiene marco con interfaz', P2.evaluate('_scanInterval') is None and P2.evaluate('SimState.scanCount') == 0 and P2.evaluate("document.getElementById('frame').hidden"))
    P3 = ctx.new_page(); watch(P3, 'tab3'); P3.goto(BASE + 'program.html'); wait(P3, 2800)
    check('10.3 una página suelta (sin contenedor) en otra pestaña también queda follower', P3.evaluate('SimSingle.role') == 'follower' and P3.evaluate('_scanInterval') is None)
    r1 = rate(P, 1500); sc2, sc3 = P2.evaluate('SimState.scanCount'), P3.evaluate('SimState.scanCount')
    check('10.4 con 3 pestañas abiertas el scan total sigue ≈100 Hz (ejecución única, sin contradicciones)', 70 <= r1 <= 130 and sc2 == 0 and sc3 == 0, [round(r1, 1), sc2, sc3])
    r3 = P3.evaluate("fetch('/save', {method:'POST', body: '{}'}).then(r => r.status)")
    check('10.5 un follower no puede modificar el runtime (/save → 409 runtime_elsewhere)', r3 == 409 and P.evaluate('SimState.nodes.length') == 5, r3)
    # takeover explícito
    P2.click('#sim-follower-banner button'); wait(P2, 1500)
    check('10.6 «Tomar el control»: la 2.ª pestaña pasa a owner y arranca', P2.evaluate('SimSingle.role') == 'owner' and rate(P2, 800) > 50)
    wait(P, 500); check('10.7 la 1.ª pestaña pasa a follower y se DETIENE (sin doble ejecución)', P.evaluate('SimSingle.role') == 'follower' and P.evaluate('_scanInterval') is None)
    ra, rb = rate(P, 1000), rate(P2, 1000)
    check('10.8 tras el traspaso corre un solo runtime: tab1≈0 Hz, tab2≈100 Hz', ra < 5 and 70 <= rb <= 130, [ra, rb])
    shot(P, 'primera_pestana_tras_takeover')
    # ── 11. Recarga explícita y cierre de todas las pestañas ──
    P3.close(); P.close()
    P2.reload(); wait(P2, 2200)
    check('11.1 recarga explícita del contenedor: el runtime se reinicia (scanCount baja, estado perdido) pero conserva el programa guardado', P2.evaluate('SimState.scanCount') < 400 and P2.evaluate('SimState.nodes.length') == 5 and CTR(P2) == 0, [P2.evaluate('SimState.scanCount'), CTR(P2)])
    P2.close(); P4 = ctx.new_page(); watch(P4, 'tab4'); P4.goto(BASE + 'simulador.html'); wait(P4, 2000)
    check('11.2 cerrar todas las pestañas libera el control: una nueva queda owner (runtime nuevo, no sobrevive)', P4.evaluate('SimSingle.role') == 'owner' and P4.evaluate('SimState.scanCount') < 400)
    # ── 12. Compatibilidad Ladder y FBD con el contenedor ──
    ld = go(P4, 'Ladder', 'ladder.html'); check('12.1 Ladder cargada dentro del contenedor', ld is not None)
    ld.evaluate("t => importProjectText(t, 'Control_Tanque_Ladder.plc')", LAD); wait(P4, 400); ld.evaluate('compileAndSend()'); wait(P4, 1200)
    P4.evaluate('SimState.inputs[0] = true'); wait(P4, 400)
    check('12.2 programa Ladder guardado desde la interfaz Ladder corre en el runtime único: X0 activa Y0', P4.evaluate('SimState.plcMode') == 'RUN' and P4.evaluate('SimState.outputs[0]') is True)
    sc_a = SC(P4); go(P4, 'SCADA', 'scada.html'); wait(P4, 1200)
    check('12.3 Ladder → SCADA sin reiniciar y salida Y0 sigue activa', SC(P4) > sc_a + 80 and P4.evaluate('SimState.outputs[0]') is True)
    P4.close()
    # ── 14. Sin Web Locks (se elimina navigator.locks antes de cargar la página): acuerdo por BroadcastChannel ──
    # Ejercita en un Chromium real la ruta de reserva. NO prueba un contexto http no seguro real (p. ej. IP de la red): ver Limitaciones.
    ctx2 = br.new_context(viewport={'width': 1200, 'height': 800})
    ctx2.add_init_script("Object.defineProperty(Navigator.prototype, 'locks', { get() { return undefined; }, configurable: true });")
    Q1 = ctx2.new_page(); watch(Q1, 'bc1'); Q1.goto(BASE + 'simulador.html'); wait(Q1, 1500)
    check('14.1 sin Web Locks (navigator.locks eliminado) en Chromium real', Q1.evaluate('!navigator.locks'))
    check('14.2 reserva por BroadcastChannel: la 1.ª pestaña es owner', Q1.evaluate('SimSingle.role') == 'owner' and Q1.evaluate('SimSingle.mechanism') == 'broadcast')
    Q2 = ctx2.new_page(); watch(Q2, 'bc2'); Q2.goto(BASE + 'simulador.html'); wait(Q2, 1800)
    check('14.3 la 2.ª pestaña detecta al dueño y queda follower (sin scan)', Q2.evaluate('SimSingle.role') == 'follower' and Q2.evaluate('_scanInterval') is None)
    Q2.click('#sim-follower-banner button'); wait(Q2, 1200)
    check('14.4 takeover por BroadcastChannel: Q2 owner, Q1 follower y detenida', Q2.evaluate('SimSingle.role') == 'owner' and Q1.evaluate('SimSingle.role') == 'follower' and Q1.evaluate('_scanInterval') is None)
    Q1.close(); Q2.close(); ctx2.close()
    ctx.close(); br.close()

# Ninguna página debe haber lanzado errores de JS
check('13.1 sin errores de JavaScript en ninguna página durante toda la sesión', len(errors) == 0, ' | '.join(errors[:4]))
print(f'\nNavegador real (Chromium): PASS {npass} FAIL {nfail}')
sys.exit(1 if nfail else 0)
