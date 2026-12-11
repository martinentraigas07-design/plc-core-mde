#!/usr/bin/env python3
"""E9.6-A — Gestor de proyecto integral en Chromium REAL, dentro del simulador: abrir UN archivo (programa + HMI + TAGs + alarmas + tendencias + diagnóstico + modelo),
cargar el programa en el simulador SIN ejecutar, ejecutar como acción aparte, exportar de nuevo, cambios sin guardar, proyecto nuevo con confirmación, banner del editor,
y AUSENCIA de órdenes al PLC al abrir. NO es una prueba en ESP32."""
import sys, os, json, tempfile
sys.path.insert(0, os.path.dirname(__file__))
from hmi_common import *
CAP = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'docs', 'capturas_E9_6')
os.makedirs(CAP, exist_ok=True)
srv, base = serve(); t = T('E9.6-A gestor de proyecto (Chromium real)'); C = t.check
EX = ['tanque', 'porton', 'cinta', 'semaforo', 'maquina']
SUB = """(a)=>{ const o=a[0], r=a[1]; const bad=[]; (function d(x,y,path){ if(y===null||typeof y!=='object'){ if(x!==y) bad.push(path); return; } if(Array.isArray(y)){ if(!Array.isArray(x)||x.length!==y.length){ bad.push(path+'#len'); return; } y.forEach((v,i)=>d(x[i],v,path+'['+i+']')); return; } if(!x||typeof x!=='object'){ bad.push(path); return; } Object.keys(y).forEach(k=>{ if(k==='demoTags') return; d(x[k],y[k],path+'/'+k); }); })(o,r,''); return bad.slice(0,5); }"""
tmp = tempfile.mkdtemp(prefix='mgr_')
def exfile(n): return os.path.join(ROOT, 'examples', 'integrales', n + '.mdeproj.json')
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox']); ctx = b.new_context(viewport={'width': 1360, 'height': 960}, accept_downloads=True); pg = ctx.new_page(); t.watch(pg, 'P')
    reqs = []; pg.on('request', lambda r: reqs.append((r.method, r.url)))
    pg.goto(base + 'simulador.html?p=scada.html'); pg.wait_for_function("window.__PLC_SHELL && document.getElementById('frame') && !document.getElementById('frame').hidden", timeout=15000); pg.wait_for_timeout(1500)
    def fr():
        return [f for f in pg.frames if f.url.split('?')[0].endswith('/scada.html')][0]
    f = fr(); f.wait_for_function("window.__hmi && window.__sup", timeout=15000); f.click('#tab-proj'); f.wait_for_function("window.__projUi", timeout=8000); pg.wait_for_timeout(400)
    def top(js): return pg.evaluate(js)
    def sim_state(): return json.loads(top("JSON.stringify({mode: SimState.plcMode, nodes: SimState.nodeCount, scan: SimState.scanCount, out: SimState.outputs.map(x=>!!x)})"))
    def open_example(n, check_ui=True):
        f = fr(); f.set_input_files('#pj-file', exfile(n)); f.wait_for_selector('#pj-secs', timeout=6000)
        f.click('#pj-apply'); f.wait_for_selector('#pj-conf:not([hidden])'); txt = f.inner_text('#pj-conf'); f.click('#pj-ok'); pg.wait_for_timeout(700); return txt
    C('G1 la sección Proyecto muestra Nuevo / Abrir / Exportar completo y la explicación de las acciones separadas', all(f.query_selector(s) for s in ('#pj-new', '#pj-open', '#pj-xall', '#pj-ed', '#pj-tosim')) and 'Ejecutar» es una acción aparte' in f.inner_text('#pj-actions'))
    before = sim_state(); n0 = len(reqs)
    f.set_input_files('#pj-file', exfile('tanque')); f.wait_for_selector('#pj-secs', timeout=6000)
    C('G2 la vista previa ofrece el PROGRAMA PLC como sección aplicable (antes estaba deshabilitada)', f.evaluate("!document.getElementById('pj-sec-plc').disabled") and 'ESPACIO DE TRABAJO' in f.inner_text('#pj-int'), f.inner_text('#pj-int')[:300])
    pg.screenshot(path=os.path.join(CAP, 'gestor_vista_previa.png'))
    f.click('#pj-apply'); f.wait_for_selector('#pj-conf:not([hidden])'); ctext = f.inner_text('#pj-conf')
    C('G3 abrir pide confirmación explícita y aclara que no se envía nada ni se ejecuta', 'No se envía nada al PLC' in ctext and 'no se ejecuta nada' in ctext, ctext)
    f.click('#pj-ok'); pg.wait_for_timeout(900)
    after = sim_state()
    C('G4 ABRIR el proyecto no cambió el PLC simulado: mismo modo, mismos nodos, mismas salidas, mismo programa', after['mode'] == before['mode'] and after['nodes'] == before['nodes'] and after['out'] == before['out'], [before, after])
    C('G5 el programa FBD quedó en el ESPACIO DE TRABAJO (no en el PLC) y el estado lo dice', f.evaluate("window.__projUi.manager().workspace() && window.__projUi.manager().workspace().section.editor") == 'fbd' and 'ESPACIO DE TRABAJO' in f.inner_text('#pj-box') and 'todavía NO está en ningún PLC' in f.inner_text('#pj-box'))
    C('G6 se recuperaron TAGs, pantallas, alarmas, tendencias, diagnóstico y el modelo físico', f.evaluate("window.__hmi.project().tags.length") == 5 and f.evaluate("window.__sup.alarms.list().length") == 2 and f.evaluate("window.__sup.hist.config().series.length") == 2 and f.evaluate("window.__sup.diag.toJSON().rules.length") >= 5 and top("__simProcessEngine.status().loaded") is True)
    bad = [r for r in reqs[n0:] if r[0] != 'GET' or '/save' in r[1] or '/plc/' in r[1]]
    C('G7 abrir no envió NINGUNA petición de escritura ni orden al PLC (/save, /plc/*, POST)', not bad, bad)
    C('G8 no hay cambios sin guardar justo después de abrir', 'cambios sin guardar: no' in f.inner_text('#pj-box'), f.inner_text('#pj-box')[:300])
    # cargar en simulador SIN ejecutar
    f.click('#pj-tosim'); f.wait_for_selector('#pj-conf:not([hidden])'); c2 = f.inner_text('#pj-conf')
    C('G9 «Cargar en el simulador» pide confirmación y dice que queda DETENIDO', 'DETENIDO' in c2 and 'RUN' in c2, c2)
    f.click('#pj-ok'); pg.wait_for_timeout(900); st = sim_state()
    C('G10 el programa está cargado en el PLC simulado y el PLC está en STOP (no se ejecutó)', st['nodes'] > 5 and st['mode'] == 'STOP' and st['out'] == [False] * 4 and st['scan'] == 0, st)
    C('G11 el mensaje indica que «Ejecutar» es una acción aparte', 'RUN' in f.inner_text('#pj-msg') and 'DETENIDO' in f.inner_text('#pj-msg'))
    # ejecutar = acción aparte del simulador
    top("__PLC_SHELL.plcRun()"); pg.wait_for_timeout(600); st2 = sim_state()
    C('G12 «Ejecutar» (acción propia del simulador) pone el PLC en RUN y recién ahí corre el scan', st2['mode'] == 'RUN' and st2['scan'] > 20, st2)
    top("__PLC_SHELL.plcStop()")
    # exportar de nuevo
    with pg.expect_download() as dl: f.click('#pj-xall')
    path = os.path.join(tmp, 'tanque_out.mdeproj.json'); dl.value.save_as(path); out = json.load(open(path, encoding='utf-8')); orig = json.load(open(exfile('tanque'), encoding='utf-8'))
    C('G13 el proyecto reexportado trae LAS SEIS secciones (programa, HMI/TAGs, alarmas, tendencias, diagnóstico, modelo)', sorted(out['sections'].keys()) == sorted(['plc', 'hmi', 'alarms', 'trends', 'diag', 'sim']) and out['formatVersion'] == 2, list(out['sections'].keys()))
    badk = {k: f.evaluate(SUB, [out['sections'][k], orig['sections'][k]]) for k in ('hmi', 'alarms', 'trends', 'diag', 'sim')}
    C('G14 todo lo del archivo original (HMI, TAGs, alarmas, tendencias, diagnóstico, modelo) se conserva igual al reexportar (el reexportado solo agrega valores por defecto y los valores de demostración del HMI)', not any(badk.values()), badk)
    C('G15 el programa PLC reexportado es el mismo (misma IR: mismo programa compilado)', f.evaluate("(a)=>PlcProject.irKey(a[0].sections.plc.ir)===PlcProject.irKey(a[1].sections.plc.ir)", [out, orig]))
    C('G16 la exportación no contiene PIN, tokens, contraseñas ni historiales', not any(x in json.dumps(out).lower() for x in ('"password"', '"pin"', '"token"', '"history"', '"events"')))
    C('G17 tras exportar queda sin cambios sin guardar', 'cambios sin guardar: no' in f.inner_text('#pj-box'))
    # cambios sin guardar
    f.evaluate("window.__hmi.project().name = 'Editado'; window.__hmi.ed.emit && window.__hmi.ed.emit('tags')"); f.evaluate("window.__sup.alarms.list().length && window.__sup.alarms.remove(window.__sup.alarms.list()[0].id)")
    f.evaluate("window.__projUi.manager().refreshProgram()"); pg.wait_for_timeout(300); f.evaluate("window.__projUi.markClean && 0"); f.click('#tab-proj'); pg.wait_for_timeout(300)
    f.evaluate("document.querySelector('#pj-refresh') && 0")
    dirty = f.evaluate("window.__projUi.manager().isDirty()")
    C('G18 al modificar el proyecto se detectan CAMBIOS SIN GUARDAR', dirty is True)
    f.evaluate("(()=>{const u=window.__projUi; u.markClean(); })()"); f.evaluate("window.__sup.alarms.list().length")  # repinta
    f.evaluate("window.__sup.alarms.add({name:'X',tag:window.__hmi.opts.registry.byName('AI0').id,kind:'H',limit:50,deadband:1,priority:2})"); pg.wait_for_timeout(100)
    C('G19 también al agregar una alarma', f.evaluate("window.__projUi.manager().isDirty()") is True)
    # proyecto nuevo con confirmación
    f.click('#pj-new'); f.wait_for_selector('#pj-conf:not([hidden])'); c3 = f.inner_text('#pj-conf'); pg.screenshot(path=os.path.join(CAP, 'gestor_nuevo_confirmar.png'))
    C('G20 «Nuevo proyecto» con cambios sin guardar ADVIERTE y pide confirmar; aclara que no toca el PLC', 'HAY CAMBIOS SIN GUARDAR' in c3 and 'No se toca el programa del PLC' in c3, c3)
    f.click('#pj-cancel'); C('G21 cancelar no cambia nada', f.evaluate("window.__sup.alarms.list().length") >= 1 and f.evaluate("window.__hmi.project().tags.length") == 5)
    nodes_before = sim_state()['nodes']
    f.click('#pj-new'); f.wait_for_selector('#pj-conf:not([hidden])'); f.click('#pj-ok'); pg.wait_for_timeout(700)
    C('G22 proyecto nuevo: HMI, TAGs, alarmas, tendencias, diagnóstico, modelo y espacio de trabajo quedan vacíos', f.evaluate("window.__hmi.project().tags.length") == 0 and f.evaluate("window.__sup.alarms.list().length") == 0 and f.evaluate("window.__sup.hist.config().series.length") == 0 and top("__simProcessEngine.status().loaded") is False and f.evaluate("window.__projUi.manager().workspace()") is None)
    C('G23 …y el programa del PLC simulado NO se tocó', sim_state()['nodes'] == nodes_before)
    # los 5 ejemplos: abrir → exportar → comparar
    for n in EX:
        open_example(n); orig = json.load(open(exfile(n), encoding='utf-8'))
        with pg.expect_download() as dl2: f.click('#pj-xall')
        pth = os.path.join(tmp, n + '_o.json'); dl2.value.save_as(pth); o2 = json.load(open(pth, encoding='utf-8'))
        srt = lambda x: json.loads(json.dumps(x)) if True else x
        for _o in (o2, orig): _o['sections']['trends']['series'].sort(key=lambda z: z['tag'])
        bad2 = {k: f.evaluate(SUB, [o2['sections'][k], orig['sections'][k]]) for k in ('plc', 'hmi', 'alarms', 'trends', 'diag', 'sim')}
        C('G24 «%s»: abrir el archivo y volver a exportar conserva el proyecto COMPLETO (6 secciones)' % n, not any(bad2.values()), [bad2, o2['sections']['trends']['series'][:2], orig['sections']['trends']['series'][:2], [t['id'] for t in o2['sections']['hmi']['tags']]])
    # banner en el editor
    pg.click('button[data-page="program.html"]'); pg.wait_for_timeout(1500)
    ed = [fr_ for fr_ in pg.frames if fr_.url.split('?')[0].endswith('/program.html')][0]
    ws_ed = json.loads(top("localStorage.getItem('plc-core-mde.workspace.program')"))['section']['editor']
    C('G25 el editor FBD ofrece abrir el programa del proyecto (banner), sin guardarlo ni ejecutarlo', (ed.query_selector('#ws-banner') is not None) == (ws_ed == 'fbd'), ws_ed)
    if ws_ed == 'fbd':
        pg.screenshot(path=os.path.join(CAP, 'gestor_banner_editor.png'))
        n1 = len(reqs); ed.click('#ws-open'); pg.wait_for_timeout(1200)
        C('G26 abrir el programa en el editor lo muestra como IMPORTADO (todavía no guardado) y no envía nada al PLC', not [r for r in reqs[n1:] if r[0] != 'GET' or '/save' in r[1]] and ed.query_selector('#ws-banner') is None)
    C('G27 ninguna petición a hosts externos ni escrituras (solo recursos locales; la hoja de estilos heredada con Google Fonts puede fallar sin red)', all(('127.0.0.1' in r[1] or 'localhost' in r[1] or 'fonts.g' in r[1]) for r in reqs), [r for r in reqs if not ('127.0.0.1' in r[1] or 'localhost' in r[1] or 'fonts.g' in r[1])][:3])
    C('G28 ningún POST/PUT al abrir/exportar (los POST del simulador son internos, sin red)', not [r for r in reqs if r[0] in ('POST', 'PUT', 'DELETE')], [r for r in reqs if r[0] in ('POST', 'PUT', 'DELETE')][:3])
    b.close()
sys.exit(t.done())
