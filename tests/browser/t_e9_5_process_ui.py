#!/usr/bin/env python3
"""E9.5-C/D — Simulación de procesos en Chromium REAL (simulador completo: runtime único + motor + página Procesos): ejemplo → carga → iniciar/pausar/paso/velocidad/reiniciar,
propiedad de entradas y origen visual, panel manual bloqueado, fallas SIMULADAS rotuladas, el motor no escribe salidas, SIN red, y el proyecto integral con su modelo.
NO es una prueba en ESP32."""
import sys, os, json
sys.path.insert(0, os.path.dirname(__file__))
from hmi_common import *
CAP = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'docs', 'capturas_E9_5')
os.makedirs(CAP, exist_ok=True)
srv, base = serve(); t = T('E9.5-C/D simulación de procesos (Chromium real)'); C = t.check
def prog(name): return json.load(open(os.path.join(ROOT, 'examples', 'integrales', name + '.plc'), encoding='utf-8'))['diagram']['fbd']
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox']); ctx = b.new_context(viewport={'width': 1360, 'height': 960}); pg = ctx.new_page(); t.watch(pg, 'P')
    reqs = []; pg.on('request', lambda r: reqs.append((r.method, r.url)))
    pg.goto(base + 'simulador.html?p=procesos.html'); pg.wait_for_function("window.__simProcessEngine && document.getElementById('frame') && !document.getElementById('frame').hidden", timeout=15000); pg.wait_for_timeout(1200)
    fr = [f for f in pg.frames if f.url.split('?')[0].endswith('/procesos.html')][0]; fr.wait_for_selector('#pr-ex', timeout=8000); fr.evaluate("document.getElementById('pr-adv').open = true")   # E9.6: el JSON pasó a «modo avanzado» (desplegable)
    def top(js): return pg.evaluate(js)
    C('P1 la página Procesos carga dentro del simulador, con el aviso «PROCESO SIMULADO» y los controles', 'PROCESO SIMULADO' in fr.inner_text('#pr-warn') and all(fr.query_selector(s) for s in ('#pr-start', '#pr-pause', '#pr-resume', '#pr-step', '#pr-restart', '#pr-reset', '#pr-spd', '#pr-json')))
    C('P1b hay seis ejemplos en el selector (5 originales + motor PWM)', fr.evaluate("document.querySelectorAll('#pr-ex option').length") == 6, fr.evaluate("[...document.querySelectorAll('#pr-ex option')].map(o=>o.value)"))
    # PLC: se carga el programa FBD del ejemplo en el ÚNICO runtime (como lo haría el editor al guardar) y se pone en RUN
    top("parseProgram(%s); simStart(); ScadaSim.CFG.COMMANDS_ENABLED = true; 0" % json.dumps(json.dumps(prog('porton'))))
    fr.select_option('#pr-ex', 'porton'); fr.click('#pr-ld'); fr.click('#pr-load'); fr.wait_for_function("document.getElementById('pr-info').textContent.includes('Portón corredizo')", timeout=5000)
    C('P2 «Cargar modelo»: queda CARGADO Y DETENIDO; todavía no gobierna las entradas', 'detenido' in fr.inner_text('#pr-info').lower() and top("(SimState.inputOwner||{}).X1 || 'none'") == 'none')   # RC3: cargar NO toma posesión
    own = top("JSON.stringify(SimState.inputOwner || {})")
    C('P2b (RC3) al cargar, el modelo NO reclama ninguna entrada (siguen manuales hasta «Iniciar»)', json.loads(own) == {}, own)
    C('P2c el JSON mostrado es el modelo declarativo (sin código ejecutable)', 'plc-core-mde.sim.model' in fr.input_value('#pr-json') and 'function' not in fr.input_value('#pr-json'))
    fr.click('#pr-start'); pg.wait_for_timeout(300)
    own = top("JSON.stringify(SimState.inputOwner || {})")
    C('P2d al iniciar, el modelo reclama X1 y X2 (sus sensores) y NO reclama AI0 ni las salidas', json.loads(own).get('X1') == 'model' and json.loads(own).get('X2') == 'model' and 'AI0' not in json.loads(own), own)
    out0 = top("JSON.stringify(SimState.outputs)")
    C('P3 iniciado, sin ninguna orden: las SALIDAS del PLC siguen apagadas (el motor no las escribe) y la hoja no se mueve', json.loads(out0) == [False, False, False, False] and top("__simProcessEngine.truth().pos") == 0, out0)
    # ownership visual: el panel manual de la página principal marca X1/X2 como del modelo
    pg.click('button[data-page="index.html"]'); pg.wait_for_timeout(1200)
    ff = pg   # E10: la consola de E/S única vive en el contenedor (no en el marco de la página)
    own_dom = ff.evaluate("[...document.querySelectorAll('[data-origin]')].map(e=>e.getAttribute('data-origin')+':'+(e.id||e.className)).join('|')+' // '+[...document.querySelectorAll('.sim-input-btn')].map(e=>e.title).join('|')")
    C('P4 el panel del simulador marca visualmente el ORIGEN «modelo» en las entradas gobernadas (X1, X2) y «manual» en las libres', 'modelo' in own_dom.lower() and 'Controlada por el modelo' in own_dom, own_dom[:300])
    pg.screenshot(path=os.path.join(CAP, 'procesos_panel_origen.png'))
    pg.click('button[data-page="procesos.html"]'); pg.wait_for_timeout(1000)
    fr = [f for f in pg.frames if f.url.split('?')[0].endswith('/procesos.html')][0]
    before = top("SimState.inputs[0]"); top("typeof simToggleInput === 'function' && simToggleInput(0); 0")
    C('P5 el panel manual NO puede forzar una entrada gobernada por el modelo', top("SimState.inputs[0]") == before)
    pg.screenshot(path=os.path.join(CAP, 'procesos_modelo_cargado.png'))
    # orden ABRIR (bit de comando) → el PLC energiza Y1 → el modelo mueve la hoja → X2 se libera
    top("(function(){var a=ScadaSim.arm('0000',Math.floor(performance.now())); window.__tok=a.tok; ScadaSim.set(a.tok,1,0,1,0,Math.floor(performance.now())); window.__lease=setInterval(function(){ScadaSim.renew(window.__tok,Math.floor(performance.now()))},3000);})(); 0")
    pg.wait_for_timeout(2500)
    pos1 = top("__simProcessEngine.truth().pos"); out1 = top("JSON.stringify(SimState.outputs)")
    C('P6 con ABRIR el PLC energiza Y1 y la hoja avanza (lazo cerrado en tiempo real)', json.loads(out1)[0] is True and 15 < pos1 < 95, [out1, pos1])
    C('P6b la lista de señales muestra «observadas» separadas de la «verdad del modelo»', 'bserv' in fr.inner_text('#pr-live') and 'verdad' in fr.inner_text('#pr-live').lower(), fr.inner_text('#pr-live')[:200])
    fr.click('#pr-pause'); pg.wait_for_timeout(200); a = top("__simProcessEngine.truth().pos"); pg.wait_for_timeout(600); bb = top("__simProcessEngine.truth().pos")
    C('P7 PAUSAR congela el modelo (el PLC sigue ciclando)', a == bb, [a, bb])
    s0 = top("__simProcessEngine.status().steps"); fr.click('#pr-step'); fr.click('#pr-step'); fr.click('#pr-step'); s1 = top("__simProcessEngine.status().steps")
    C('P8 «Paso (10 ms)» avanza exactamente un paso del modelo por clic', s1 - s0 == 3, [s0, s1])
    fr.click('#pr-resume'); pg.wait_for_timeout(10500)   # RC3: viaje de 12 s
    C('P9 REANUDAR continúa; la hoja llega al final de carrera y el PLC detiene el motor solo', top("__simProcessEngine.truth().pos") == 100 and top("SimState.outputs[0]") is False and top("SimState.inputs[0]") is True, top("JSON.stringify([__simProcessEngine.truth(), SimState.outputs, SimState.inputs])"))
    pg.screenshot(path=os.path.join(CAP, 'procesos_porton_abierto.png'))
    top("clearInterval(window.__lease); ScadaSim.set(window.__tok,2,0,0,0,Math.floor(performance.now())); 0")
    fr.click('#pr-restart'); pg.wait_for_timeout(300)
    C('P10 REINICIAR devuelve el modelo al estado inicial (hoja cerrada) y el tiempo simulado a 0', top("__simProcessEngine.truth().pos") < 2 and top("__simProcessEngine.status().simTime") < 1, top("JSON.stringify([__simProcessEngine.truth(), __simProcessEngine.status().simTime])"))
    # velocidad: 10× reproduce en 1/10 del tiempo real el mismo recorrido (determinista)
    fr.click('#pr-reset'); fr.select_option('#pr-spd', '10'); top("ScadaSim.set(window.__tok,3,0,1,0,Math.floor(performance.now())); window.__lease=setInterval(function(){ScadaSim.renew(window.__tok,Math.floor(performance.now()))},3000); 0"); fr.click('#pr-start'); pg.wait_for_timeout(1700)
    C('P11 velocidad 10×: en menos de 2 s reales la hoja ya completó los 12 s de recorrido (RC3)', top("__simProcessEngine.truth().pos") == 100 and top("__simProcessEngine.status().simTime") > 11.5, top("JSON.stringify([__simProcessEngine.truth(), __simProcessEngine.status()])")[:240])
    # falla simulada
    top("clearInterval(window.__lease); ScadaSim.set(window.__tok,4,0,0,0,Math.floor(performance.now())); 0"); fr.select_option('#pr-spd', '1'); fr.click('#pr-restart'); pg.wait_for_timeout(200)
    fr.check('#pr-f-atasco'); pg.wait_for_timeout(300)
    C('P12 activar una falla SIMULADA muestra un aviso que dice SIMULADA (no es una falla real)', fr.is_visible('#pr-fault-banner') and 'SIMULADA' in fr.inner_text('#pr-fault-banner') and 'no es una falla real' in fr.inner_text('#pr-fault-banner'), fr.inner_text('#pr-fault-banner'))
    top("ScadaSim.set(window.__tok,5,0,1,0,Math.floor(performance.now())); window.__lease=setInterval(function(){ScadaSim.renew(window.__tok,Math.floor(performance.now()))},3000); 0"); pg.wait_for_timeout(3000)
    C('P13 portón atascado: el motor (Y1) está energizado pero la hoja NO se mueve ni llega al final de carrera', top("SimState.outputs[0]") is True and top("__simProcessEngine.truth().pos") == 0 and top("SimState.inputs[0]") is False, top("JSON.stringify([SimState.outputs, __simProcessEngine.truth()])"))
    pg.screenshot(path=os.path.join(CAP, 'procesos_falla_simulada.png'))
    fr.uncheck('#pr-f-atasco'); pg.wait_for_timeout(300); C('P14 desactivar la falla oculta el aviso', not fr.is_visible('#pr-fault-banner'))
    # modelo hostil pegado en el editor
    fr.evaluate("document.getElementById('pr-adv').open = true"); fr.fill('#pr-json', '{"kind":"plc-core-mde.sim.model","version":1,"name":"x","states":[{"id":"a"}],"elements":[{"type":"calc","state":"a","expr":"constructor.constructor(1)()"}],"sensors":[]}'); fr.click('#pr-val')
    C('P15 un modelo con fórmula peligrosa se rechaza al validar y no se carga', fr.evaluate("document.querySelectorAll('#pr-errs .bad').length") >= 1, fr.inner_text('#pr-errs'))
    fr.fill('#pr-json', '{"kind":"plc-core-mde.sim.model","version":1,"__proto__":{"x":1}}'); fr.click('#pr-load'); pg.wait_for_timeout(200)
    C('P16 modelo con «__proto__» rechazado y el modelo anterior sigue cargado', top("__simProcessEngine.model().name") == 'Portón corredizo', top("__simProcessEngine.model() && __simProcessEngine.model().name"))
    # liberar entradas
    fr.click('#pr-stop'); pg.wait_for_timeout(200)
    C('P17 «Detener y liberar entradas» devuelve X1/X2 al panel manual', top("JSON.stringify(SimState.inputOwner || {})") == '{}', top("JSON.stringify(SimState.inputOwner || {})"))
    top("clearInterval(window.__lease); 0")
    # los otros cuatro ejemplos cargan y arrancan sin error
    for k in ('tanque', 'cinta', 'semaforo', 'maquina'):
        top("parseProgram(%s); simStart(); 0" % json.dumps(json.dumps(prog(k)))); fr.select_option('#pr-ex', k); fr.click('#pr-ld'); fr.click('#pr-load'); fr.click('#pr-start'); pg.wait_for_timeout(700)
        s = json.loads(top("JSON.stringify(__simProcessEngine.status())"))
        C('P18 ejemplo «%s»: carga, inicia y corre sin errores numéricos' % k, s['run'] == 'running' and s['numericErrors'] == 0 and s['simTime'] > 0.3, s)
        fr.click('#pr-stop')
    # proyecto integral con modelo, dentro del simulador: SCADA → Proyecto → importar
    pg.goto(base + 'simulador.html?p=scada.html'); pg.wait_for_function("document.getElementById('frame') && !document.getElementById('frame').hidden", timeout=15000); pg.wait_for_timeout(1500)
    sf = [f for f in pg.frames if f.url.split('?')[0].endswith('/scada.html')][0]; sf.wait_for_function("window.__hmi && window.__sup", timeout=15000); sf.click('#tab-proj'); sf.wait_for_function("window.__projUi", timeout=8000)
    sf.set_input_files('#pj-file', os.path.join(ROOT, 'examples', 'integrales', 'maquina.mdeproj.json')); sf.wait_for_selector('#pj-secs', timeout=6000)
    C('P19 importar un proyecto integral dentro del simulador: la sección «Modelo de simulación» se puede aplicar (checkbox habilitado)', sf.evaluate("(function(){var c=document.getElementById('pj-sec-sim');return !!c && !c.disabled && c.checked})()"), sf.inner_text('#pj-secs')[:300])
    pg.screenshot(path=os.path.join(CAP, 'procesos_proyecto_integral_vista_previa.png'))
    sf.click('#pj-apply'); sf.wait_for_selector('#pj-conf:not([hidden])'); sf.click('#pj-ok'); pg.wait_for_timeout(800)
    C('P20 aplicado: el modelo del horno queda cargado y DETENIDO (no arranca solo) y el HMI/alarmas/diagnóstico del proyecto se cargaron', pg.evaluate("__simProcessEngine.model() && __simProcessEngine.model().name") == 'Horno con termostato' and pg.evaluate("__simProcessEngine.status().run") == 'stopped' and sf.evaluate("window.__sup.alarms.list().length") == 2 and sf.evaluate("window.__sup.diag.toJSON().rules.length") == 3, sf.evaluate("window.__sup.alarms.list().length"))
    with pg.expect_download() as dl: sf.click('#pj-xint')
    pth = os.path.join('/tmp', 'sim_export.mdeproj.json'); dl.value.save_as(pth); jx = json.load(open(pth, encoding='utf-8'))
    C('P21 al exportar desde el simulador el proyecto incluye la sección «sim» (solo el modelo declarativo)', 'sim' in jx['sections'] and jx['sections']['sim']['kind'] == 'plc-core-mde.sim.model' and 'truth' not in json.dumps(jx['sections']['sim']))
    # sin red: ninguna petición salió de 127.0.0.1 y ninguna escritura al PLC (/plc/run|stop|reload, /save…)
    ext = [u for m, u in reqs if not u.startswith(base) and not u.startswith('data:') and not u.startswith('blob:') and 'fonts.googleapis.com' not in u and 'fonts.gstatic.com' not in u]   # style.css (anterior a E9.5) importa Google Fonts: sin red cae a la fuente del sistema; las páginas SCADA no lo usan
    wr = [(m, u) for m, u in reqs if m != 'GET']
    C('P22 ninguna petición fuera del origen local (salvo la hoja de estilos heredada con Google Fonts, que sin red usa la fuente del sistema)', not ext, ext[:3])
    C('P23 ninguna petición POST/PUT (la simulación y la importación no escriben al PLC)', not wr, wr[:3])
    sf_rt = pg.evaluate("[...document.scripts].map(s=>s.src).filter(Boolean).length")
    b.close()
srv.shutdown(); sys.exit(t.done())
