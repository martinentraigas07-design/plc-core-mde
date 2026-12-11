#!/usr/bin/env python3
"""E9.6-E — Editor visual de modelos físicos en Chromium REAL: se construye un proceso DESDE CERO usando solo formularios (sin escribir ni pegar JSON),
con validación inmediata, vista previa de señales, fallas/perturbaciones SIMULADAS, refactor de nombres, carga en el simulador y funcionamiento con el PLC simulado.
El JSON queda como modo avanzado (desplegable cerrado por defecto). NO es una prueba en ESP32."""
import sys, os, json
sys.path.insert(0, os.path.dirname(__file__))
from hmi_common import *
CAP = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'docs', 'capturas_E9_6')
os.makedirs(CAP, exist_ok=True)
srv, base = serve(); t = T('E9.6-E editor visual de modelos (Chromium real)'); C = t.check
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox']); ctx = b.new_context(viewport={'width': 1360, 'height': 1000}); pg = ctx.new_page(); t.watch(pg, 'P')
    reqs = []; pg.on('request', lambda r: reqs.append((r.method, r.url))); dialogs = []; pg.on('dialog', lambda d: (dialogs.append(d.message), d.accept()))
    pg.goto(base + 'simulador.html?p=procesos.html'); pg.wait_for_function("window.__simProcessEngine && document.getElementById('frame') && !document.getElementById('frame').hidden", timeout=15000); pg.wait_for_timeout(1200)
    fr = [f for f in pg.frames if f.url.split('?')[0].endswith('/procesos.html')][0]; fr.wait_for_selector('#ed-name', timeout=8000)
    def top(js): return pg.evaluate(js)
    def status(): return fr.inner_text('#ed-status')
    C('E1 el editor visual aparece primero y el JSON está en «modo avanzado» CERRADO', fr.query_selector('#pr-editor') is not None and fr.evaluate("document.getElementById('pr-adv').open") is False and fr.query_selector('#pr-json').is_visible() is False)
    C('E2 las seis secciones del formulario existen (general, parámetros, entradas, estados, sensores, fallas) y la vista previa', all(fr.query_selector(s) for s in ('#ed-general', '#ed-params', '#ed-inputs', '#ed-states', '#ed-sensors', '#ed-faults', '#ed-pv')))
    fr.click('#ed-new'); fr.wait_for_timeout(300)
    C('E3 «Proceso nuevo» deja el formulario vacío y avisa qué falta (sin estados)', 'Corrija' in status() and 'estados' in status(), status())
    # ── construir el tanque SOLO con formularios ──
    fr.fill('#ed-name', 'Tanque desde cero'); fr.fill('#ed-desc', 'Nivel de un tanque con bomba y fuga simulada')
    fr.click('#ed-add-param'); fr.click('#ed-add-param')
    rows = fr.query_selector_all('[data-param]'); C('E4 se agregaron dos parámetros', len(rows) == 2)
    def setp(i, name, val, unit):
        r = fr.query_selector_all('[data-param]')[i]; idf = r.query_selector('.ed-id'); idf.fill(name); idf.dispatch_event('change'); fr.wait_for_timeout(120)
        r = fr.query_selector_all('[data-param]')[i]; r.query_selector('.ed-pv').fill(str(val)); r.query_selector('input[placeholder="unidad"]').fill(unit)
    setp(0, 'qin', 8, 'L/s'); setp(1, 'qout', 3, 'L/s')
    fr.click('#ed-add-input'); r = fr.query_selector('[data-input]'); r.query_selector('.ed-id').fill('bomba'); r.query_selector('.ed-id').dispatch_event('change'); fr.wait_for_timeout(120)
    fr.click('#ed-add-state'); fr.wait_for_timeout(100); card = fr.query_selector('[data-state]'); card.query_selector('.ed-id').fill('nivel'); card.query_selector('.ed-id').dispatch_event('change'); fr.wait_for_timeout(120)
    card = fr.query_selector('[data-state]'); card.query_selector('.ed-init').fill('20'); fr.select_option('#ed-t-0', 'integrator'); fr.wait_for_timeout(150)
    fr.fill('.ed-fx[data-key="rate"]', 'bomba*qin - qout'); fr.wait_for_timeout(150)
    C('E5 el estado «nivel» quedó con elemento Integrador y su fórmula se valida al escribir (✓)', fr.inner_text('.ed-fb') .strip().startswith('✓'), fr.inner_text('.ed-fb'))
    fr.click('#ed-add-sensor'); fr.fill('[data-sensor] .ed-fx[data-key="expr"]', 'nivel*40.95'); fr.wait_for_timeout(250)
    C('E6 el modelo construido es VÁLIDO (mensaje de estado) sin haber escrito JSON', 'Modelo válido' in status() and '1 estados' in status() and '1 sensores' in status(), status())
    C('E7 NUNCA se abrió ni se usó el modo avanzado', fr.evaluate("document.getElementById('pr-adv').open") is False)
    # vista previa
    fr.wait_for_selector('#ed-chart polyline', timeout=4000); fr.check('#ed-pi-bomba'); fr.wait_for_timeout(500)
    pv = fr.evaluate("(()=>{const e=window.__procUi.editor; return e.lastPreview ? e.lastPreview : null})()")
    C('E8 la vista previa dibuja las señales y, con la bomba ON, el nivel SUBE (modelo sin cargar al simulador)', pv and pv['series']['nivel'][-1] > pv['series']['nivel'][0] + 50 and fr.query_selector('#ed-chart polyline[data-series="nivel"]') is not None, pv and pv['series']['nivel'][-3:])
    C('E9 la vista previa NO modificó el PLC simulado ni cargó el motor real', top("__simProcessEngine.status().loaded") is False and top("JSON.stringify(SimState.outputs)") == '[false,false,false,false]')
    fr.uncheck('#ed-pi-bomba'); fr.wait_for_timeout(500); pv2 = fr.evaluate("window.__procUi.editor.lastPreview"); C('E10 con la bomba OFF el nivel baja', pv2['series']['nivel'][-1] < pv2['series']['nivel'][0], pv2['series']['nivel'][-1])
    # falla / perturbación
    fr.click('#ed-add-fault'); fr.wait_for_timeout(150)
    fc = fr.query_selector('[data-fault]'); fc.query_selector('input[type=text]').fill('Fuga en el tanque'); fr.wait_for_timeout(100)
    fr.evaluate("(()=>{const c=document.querySelector('[data-fault]'); const sels=c.querySelectorAll('select'); sels[0].value='param'; sels[0].dispatchEvent(new Event('change',{bubbles:true}));})()"); fr.wait_for_timeout(250)
    fr.evaluate("(()=>{const c=document.querySelector('[data-fault]'); const sels=c.querySelectorAll('select'); sels[1].value='qout'; sels[1].dispatchEvent(new Event('change',{bubbles:true})); const n=c.querySelector('input[type=number]'); n.value='9'; n.dispatchEvent(new Event('input',{bubbles:true}));})()"); fr.wait_for_timeout(300)
    C('E11 la perturbación de parámetro es válida y se rotula SIMULADA en el editor', 'Modelo válido' in status() and 'SIMULADAS' in fr.inner_text('#ed-faults'), status())
    # refactor de nombres y usos
    r0 = fr.query_selector_all('[data-param]')[0]; r0.query_selector('.ed-id').fill('caudal_in'); r0.query_selector('.ed-id').dispatch_event('change'); fr.wait_for_timeout(250)
    C('E12 renombrar un parámetro REFACTORIZA la fórmula (qin → caudal_in) y el modelo sigue válido', fr.input_value('.ed-fx[data-key="rate"]') == 'bomba*caudal_in - qout' and 'Modelo válido' in status(), [fr.input_value('.ed-fx[data-key="rate"]'), status()])
    r0 = fr.query_selector_all('[data-param]')[0]; r0.query_selector('.ed-id').fill('bomba'); r0.query_selector('.ed-id').dispatch_event('change'); fr.wait_for_timeout(200)
    C('E13 un nombre ya usado se rechaza con mensaje claro y no cambia nada', 'en uso' in status() and fr.query_selector_all('[data-param]')[0].query_selector('.ed-id').input_value() == 'caudal_in', status())
    # validación inmediata de errores
    fr.fill('.ed-fx[data-key="rate"]', 'zeta*2'); fr.wait_for_timeout(250)
    C('E14 fórmula con variable no declarada: marca ✗ con el nombre y el estado global pide corregir', '✗' in fr.inner_text('.ed-fb') and 'zeta' in fr.inner_text('.ed-fb') and 'Corrija' in status(), fr.inner_text('.ed-fb'))
    fr.fill('.ed-fx[data-key="rate"]', 'constructor.constructor(1)()'); fr.wait_for_timeout(250)
    C('E15 un intento de inyección en una fórmula se rechaza al escribir', '✗' in fr.inner_text('.ed-fb') and 'Corrija' in status())
    fr.fill('.ed-fx[data-key="rate"]', 'bomba*caudal_in - qout'); fr.wait_for_timeout(250); C('E16 al corregir vuelve a ser válido', 'Modelo válido' in status())
    n_d = len(dialogs); fr.evaluate("(()=>{const r=document.querySelectorAll('[data-param]')[1]; r.querySelector('.ed-del').click();})()"); fr.wait_for_timeout(250)
    C('E17 eliminar un parámetro EN USO pide confirmación y dice dónde se usa', len(dialogs) == n_d + 1 and 'fórmula' in dialogs[-1] and 'qout' in dialogs[-1], dialogs[-1:])
    C('E18 tras eliminarlo el modelo queda con error legible (no se rompe nada en silencio)', 'Corrija' in status(), status())
    fr.click('#ed-add-param'); fr.wait_for_timeout(150); r = fr.query_selector_all('[data-param]')[1]; r.query_selector('.ed-id').fill('qout'); r.query_selector('.ed-id').dispatch_event('change'); fr.wait_for_timeout(200)
    r = fr.query_selector_all('[data-param]')[1]; r.query_selector('.ed-pv').fill('3'); fr.wait_for_timeout(300)
    C('E19 al volver a declarar «qout» el modelo es válido otra vez', 'Modelo válido' in status(), status())
    # el editor también alimenta el JSON (modo avanzado) y viceversa
    fr.evaluate("document.getElementById('pr-adv').open = true"); js = json.loads(fr.input_value('#pr-json'))
    C('E20 el JSON (modo avanzado) refleja el formulario: nombre, parámetros con unidades, entradas, fallas', js['name'] == 'Tanque desde cero' and js['params']['caudal_in'] == 8 and js['units']['caudal_in'] == 'L/s' and js['inputs'] == {'bomba': 'Y1'} and js['faults'][0]['kind'] == 'param' and 'function' not in fr.input_value('#pr-json'), json.dumps(js)[:200])
    js['params']['caudal_in'] = 10; fr.fill('#pr-json', json.dumps(js)); fr.click('#pr-json-apply'); fr.wait_for_timeout(300)
    C('E21 editar el JSON y «Aplicar al editor visual» actualiza el formulario', fr.query_selector_all('[data-param]')[0].query_selector('.ed-pv').input_value() == '10')
    fr.fill('#pr-json', '{"kind":"plc-core-mde.sim.model","version":1,"__proto__":{"x":1}}'); fr.click('#pr-json-apply'); fr.wait_for_timeout(200)
    C('E22 un JSON hostil no se aplica al editor (que conserva el modelo anterior)', fr.query_selector_all('[data-param]')[0].query_selector('.ed-pv').input_value() == '10')
    fr.evaluate("document.getElementById('pr-adv').open = false")
    pg.screenshot(path=os.path.join(CAP, 'editor_modelo_claro.png'), full_page=False)
    # cargar en el simulador y correr con el PLC simulado
    fr.click('#ed-load'); fr.wait_for_function("document.getElementById('pr-info').textContent.includes('Tanque desde cero')", timeout=5000)
    C('E23 «Cargar el modelo en el simulador» lo deja cargado y DETENIDO (no gobierna entradas hasta «Iniciar»)', top("__simProcessEngine.status().loaded") is True and top("__simProcessEngine.status().run") == 'stopped')
    PRG = {"drawflow": {"Home": {"data": {"1": {"id": 1, "name": "input1", "data": {}, "class": "input1", "html": "", "typenode": False, "inputs": {}, "outputs": {"output_1": {"connections": [{"node": "2", "output": "input_1"}]}}, "pos_x": 0, "pos_y": 0}, "2": {"id": 2, "name": "output1", "data": {}, "class": "output1", "html": "", "typenode": False, "inputs": {"input_1": {"connections": [{"node": "1", "input": "output_1"}]}}, "outputs": {}, "pos_x": 0, "pos_y": 0}}}}}
    top("parseProgram(%s); simStart(); SimState.inputs[0] = true; 0" % json.dumps(json.dumps(PRG))); fr.click('#pr-start'); pg.wait_for_timeout(2500); n1 = top("__simProcessEngine.truth().nivel"); ai1 = top("SimState.analog[0]")
    C('E24 con la salida Y1 del PLC activa el nivel sube y el sensor escribe AI0 (el PLC lo observa)', n1 > 20 and abs(ai1 - round(n1 * 40.95)) <= 41, [n1, ai1])
    top("__simProcessEngine.setFault('falla1', true); 0"); fr.wait_for_timeout(300)
    C('E25 la falla/perturbación activa se muestra como SIMULADA en la pantalla de procesos', 'FALLA SIMULADA' in fr.inner_text('#pr-fault-banner') or 'SIMULADA' in fr.inner_text('#pr-faults'))
    top("__simProcessEngine.stop(); simStop(); SimState.inputs[0] = false; 0")
    # abrir un ejemplo existente en el editor (E9.5) y verlo
    fr.select_option('#pr-ex', 'tanque'); fr.click('#pr-ld'); fr.wait_for_timeout(500)
    C('E26 «Cargar en el editor» abre un ejemplo existente en los formularios (estados, sensores, fallas)', len(fr.query_selector_all('[data-state]')) >= 1 and len(fr.query_selector_all('[data-sensor]')) >= 1 and 'Modelo válido' in status(), status())
    # temas y anchos
    for w, h_, nm in [(1366, 800, 'editor_1366'), (768, 900, 'editor_768'), (390, 900, 'editor_390')]:
        pg.set_viewport_size({'width': w, 'height': h_}); pg.wait_for_timeout(300)
        ov = fr.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth"); pg.screenshot(path=os.path.join(CAP, nm + '.png'))
        C('E27 sin desborde horizontal de la página en %d px (diferencia %d)' % (w, ov), ov <= 4, ov)
    pg.set_viewport_size({'width': 1360, 'height': 1000})
    top("localStorage.setItem('plc-core-mde.theme','dark'); document.documentElement.dataset.theme='dark'; 0"); fr.evaluate("document.documentElement.dataset.theme='dark'; document.documentElement.setAttribute('data-theme','dark')"); pg.wait_for_timeout(300); pg.screenshot(path=os.path.join(CAP, 'editor_modelo_oscuro.png'))
    C('E28 ninguna petición externa ni escritura: todo el editor funciona sin red', not [r for r in reqs if r[0] != 'GET' or not ('127.0.0.1' in r[1] or 'localhost' in r[1] or 'fonts.g' in r[1])], [r for r in reqs if r[0] != 'GET'][:3])
    b.close()
sys.exit(t.done())
