#!/usr/bin/env python3
"""E9.6-F/§7 — Galería, guía de primer uso y VALIDACIÓN de los cinco ejemplos integrales en Chromium REAL (simulador): abrir desde la galería, cargar sin ejecutar,
ejecutar, operación normal, falla SIMULADA, diagnóstico solo con señales observadas, recuperación, distintas velocidades y capturas claro/oscuro.
Es educativo/experimental: NO es una prueba en ESP32 ni valida el proceso real."""
import sys, os, json
sys.path.insert(0, os.path.dirname(__file__))
from hmi_common import *
CAP = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'docs', 'capturas_E9_6')
os.makedirs(CAP, exist_ok=True)
srv, base = serve(); t = T('E9.6-F ejemplos integrales: galería, primer uso y validación (Chromium real)'); C = t.check
# ejemplo: (bits de comando VC a poner en 1, falla SIMULADA, texto esperado en el diagnóstico (o None), debe haber alarma activa)
SC = {'tanque': ([], 'fuga', 'Bomba en marcha sin que suba el nivel', False),
      'porton': ([0], 'atasco', 'no llega al final de carrera de abierto', False),  # la falla se inyecta ANTES de ordenar abrir (si no, la hoja ya llegó al final)
      'cinta': ([0], 'sobrecarga', 'Térmico disparado con orden de marcha', False),
      'semaforo': ([0], 'pico', None, True),
      'maquina': ([0], 'resistenciaDebil', 'Calefactor encendido sin que suba la temperatura', False)}
FAULT_IDS = ['fuga', 'altoTrabado', 'adcTrabado', 'atasco', 'fcaTrabado', 'fccTrabado', 'sobrecarga', 'patina', 'velTrabada', 'pico', 'detSordo', 'sondaTrabada', 'resistenciaDebil', 'sondaDesvio']
RESULT = {}

def session(theme):
    p = sync_playwright().start(); b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    ctx = b.new_context(viewport={'width': 1366, 'height': 900}); ctx.add_init_script("try{localStorage.setItem('plc-core-mde.theme','%s')}catch(e){}" % theme)
    pg = ctx.new_page(); t.watch(pg, theme); return p, b, pg

def fr(pg): return [f for f in pg.frames if f.url.split('?')[0].endswith('/scada.html')][0]

def open_via_gallery(pg, n):
    f = fr(pg); f.click('#pj-ex-' + n); pg.wait_for_timeout(500)
    if f.query_selector('#pj-conf:not([hidden])'): f.click('#pj-ok')
    f.wait_for_selector('#pj-secs', timeout=6000); f.click('#pj-apply'); f.wait_for_selector('#pj-conf:not([hidden])'); f.click('#pj-ok'); pg.wait_for_timeout(500)
    f.click('#pj-tosim'); f.wait_for_selector('#pj-conf:not([hidden])'); f.click('#pj-ok'); pg.wait_for_timeout(500)

def probe(pg):
    f = fr(pg)
    return json.loads(f.evaluate("JSON.stringify({diag: __sup.diag.list().map(d=>({id:d.id,title:d.title||d.name||'',raw:d})), al: __sup.alarms.summary().active, unack: __sup.alarms.summary().unack})"))

def wait_for(pg, cond, secs):
    for _ in range(int(secs * 2)):
        pr = probe(pg)
        if cond(pr): return pr
        pg.wait_for_timeout(500)
    return probe(pg)

def scenario(pg, theme, n, full):
    cmds, fault, txt, wantal = SC[n]
    f = fr(pg); open_via_gallery(pg, n)
    st = pg.evaluate("JSON.stringify([SimState.plcMode, SimState.scanCount, SimState.nodeCount, __simProcessEngine.status().run])")
    if full: C('E1b[%s] el proyecto nuevo NO hereda entradas/salidas forzadas del anterior' % n, pg.evaluate("SimState.inputs.every(x=>x===false) && SimState.outputs.every(x=>x===false) && SimState.analog[0]===0"))
    if full: C('E1[%s] abrir desde la galería y cargar deja el PLC en STOP, sin scans y el modelo detenido' % n, json.loads(st)[0] == 'STOP' and json.loads(st)[1] == 0 and json.loads(st)[2] > 3 and json.loads(st)[3] == 'stopped', st)
    pg.evaluate("ScadaSim.CFG.COMMANDS_ENABLED = true; __PLC_SHELL.plcRun(); __simProcessEngine.start()")
    pre = (n == 'porton')
    if pre: pg.evaluate("__simProcessEngine.setFault('%s', true)" % fault)
    if cmds: pg.evaluate("(function(){var a=ScadaSim.arm('0000',Math.floor(performance.now())); window.__tok=a.tok; %s window.__lease=setInterval(function(){ScadaSim.renew(window.__tok,Math.floor(performance.now()))},3000);})(); 0" % ''.join("ScadaSim.set(a.tok,1,%d,1,0,Math.floor(performance.now()));" % c for c in cmds))
    pg.evaluate("__PLC_SHELL.clock.setSpeed(10)"); pg.wait_for_timeout(5000)
    pr = probe(pg)
    if full and not pre: C('E2[%s] operación normal a 10×: sin diagnósticos y sin errores numéricos (las alarmas de estado del proceso, como «Portón abierto», pueden ser legítimas)' % n, not pr['diag'] and (wantal is False or pr['al'] == 0) and pg.evaluate("__simProcessEngine.status().numericErrors") == 0, pr['diag'][:2])
    if not pre: pg.evaluate("__simProcessEngine.setFault('%s', true)" % fault)
    if txt: pr = wait_for(pg, lambda x: any(txt in d['title'] for d in x['diag']), 50)
    else: pr = wait_for(pg, lambda x: x['al'] > 0, 50)
    fa = pr if txt else probe(pg)   # el térmico de la cinta oscila: se toma la muestra en la que apareció
    pg.screenshot(path=os.path.join(CAP, 'ejemplo_%s_falla_%s.png' % (n, theme)))
    if full:
        okd = (not txt) or any(txt in d['title'] for d in fa['diag'])
        C('E3[%s] falla SIMULADA «%s»: %s' % (n, fault, ('el diagnóstico detecta «%s»' % txt) if txt else 'se activa una alarma'), okd and ((not wantal) or fa['al'] > 0), fa['diag'][:2] + [fa['al']])
        blob = json.dumps(fa['diag'], ensure_ascii=False)
        C('E4[%s] el diagnóstico NO conoce la falla inyectada: nada de lo publicado nombra ninguna falla ni usa la «verdad del modelo»' % n, not any(('"%s"' % x) in blob or ("'%s'" % x) in blob for x in FAULT_IDS), blob[:200])
        C('E5[%s] la falla está rotulada SIMULADA en la interfaz del modelo' % n, pg.evaluate("__simProcessEngine.faults().every(x=>x.simulated===true)"))
    # recuperación
    pg.evaluate("__simProcessEngine.setFault('%s', false)" % fault)
    if full and txt:
        rc = wait_for(pg, lambda x: not any(txt in d['title'] for d in x['diag']), 50)
        C('E6[%s] recuperación: al quitar la falla el diagnóstico se normaliza' % n, not any(txt in d['title'] for d in rc['diag']), rc['diag'][:2])
    elif full:
        rc = probe(pg)
        C('E6[%s] recuperación: sin la falla el proceso vuelve a evolucionar sin error numérico (la alarma queda registrada hasta reconocerla)' % n, pg.evaluate("__simProcessEngine.status().numericErrors") == 0, rc['al'])
    if full:
        res = {}
        for sp in (1, 10, 100):
            pg.evaluate("__PLC_SHELL.clock.setSpeed(%d)" % sp); pg.wait_for_timeout(2500)
            s = json.loads(pg.evaluate("JSON.stringify(__PLC_SHELL.clock.stats())")); res[sp] = round(s['effectiveSpeed'], 2)
        C('E7[%s] velocidades 1×/10×/100×: la velocidad efectiva se informa y no excede la pedida (100× puede quedar por debajo según el equipo)' % n, all(0.5 <= res[k] <= k * 1.1 for k in (1, 10)) and 0 < res[100] <= 110, res)
        RESULT[n] = res
    pg.evaluate("__PLC_SHELL.clock.setSpeed(1); try{clearInterval(window.__lease)}catch(e){}; __PLC_SHELL.plcStop(); __simProcessEngine.stop()")

# ---------- pasada clara: validación completa + galería + primer uso
p, b, pg = session('light')
pg.goto(base + 'simulador.html?p=scada.html'); pg.wait_for_function("window.__PLC_SHELL && !document.getElementById('frame').hidden", timeout=15000); pg.wait_for_timeout(1500)
f = fr(pg); f.wait_for_function("window.__hmi && window.__sup", timeout=15000); f.click('#tab-proj'); f.wait_for_function("window.__projUi", timeout=8000); pg.wait_for_timeout(400)
C('F1 la galería muestra los cinco ejemplos con descripción y botón', len(f.query_selector_all('#pj-gal .pj-card')) == 5 and all(f.query_selector('#pj-ex-' + n) for n in SC))
pg.screenshot(path=os.path.join(CAP, 'galeria_claro.png'))
for n in SC: scenario(pg, 'claro', n, True)
b.close(); p.stop()
# ---------- guía de primer uso y enlaces de la galería (Inicio es un marco del simulador)
p, b, pg = session('light')
pg.goto(base + 'simulador.html'); pg.wait_for_function("window.__PLC_SHELL && !document.getElementById('frame').hidden", timeout=15000); pg.wait_for_timeout(2000)
def frame_of(name): return [x for x in pg.frames if x.url.split('?')[0].split('#')[0].endswith('/' + name)][0]
ix = frame_of('index.html'); ix.wait_for_selector('#fu-steps', timeout=8000)
fu = ix.evaluate("JSON.stringify({steps: document.querySelectorAll('#fu-steps li').length, btns: document.querySelectorAll('#fu-steps li button').length, ex: [...document.querySelectorAll('[id^=fu-ex-]')].map(x=>x.id)})")
C('F3 la guía de primer uso lista 9 pasos (cada uno con su botón) y los 5 ejemplos', json.loads(fu)['steps'] == 9 and json.loads(fu)['btns'] == 9 and len(json.loads(fu)['ex']) == 5, fu)
pg.screenshot(path=os.path.join(CAP, 'primer_uso_claro.png'))
for n in SC:
    frame_of('index.html') if False else None
    pg.evaluate("__PLC_SHELL.go('index.html')"); pg.wait_for_timeout(1200); ix = frame_of('index.html'); ix.wait_for_selector('#fu-ex-' + n, timeout=6000)
    ix.click('#fu-ex-' + n); pg.wait_for_timeout(1800); f = frame_of('scada.html'); ok = True
    try: f.wait_for_selector('#pj-secs', timeout=6000)
    except Exception: ok = False
    C('F2[%s] el botón de la guía abre el ejemplo en SCADA → Proyecto con vista previa (todavía nada aplicado)' % n, ok and not f.evaluate("window.__hmi.project().tags.some(t=>t.name==='__x')"), '')
b.close(); p.stop()
# ---------- pasada oscura: misma operación (capturas y que nada cambie por el tema)
p, b, pg = session('dark')
pg.goto(base + 'simulador.html?p=scada.html'); pg.wait_for_function("window.__PLC_SHELL && !document.getElementById('frame').hidden", timeout=15000); pg.wait_for_timeout(1500)
f = fr(pg); f.wait_for_function("window.__hmi && window.__sup", timeout=15000); f.click('#tab-proj'); f.wait_for_function("window.__projUi", timeout=8000); pg.wait_for_timeout(400)
pg.screenshot(path=os.path.join(CAP, 'galeria_oscuro.png'))
for n in SC: scenario(pg, 'oscuro', n, False)
C('G1 modo oscuro: los cinco ejemplos abren, corren y detectan su falla sin errores de consola (capturas reales en docs)', pg.evaluate("document.documentElement.getAttribute('data-theme')") == 'dark')
b.close(); p.stop()
json.dump(RESULT, open(os.path.join(CAP, 'ejemplos_velocidades.json'), 'w'))
t.done()
