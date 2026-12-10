#!/usr/bin/env python3
"""E9.5-B — Exportar/importar PROYECTO INTEGRAL en Chromium REAL: descarga real, vista previa, selección de secciones, aplicación, rechazo de archivos hostiles,
integridad, reversión ante fallo y AUSENCIA de escrituras al PLC. NO es una prueba en ESP32."""
import sys, os, json, tempfile
sys.path.insert(0, os.path.dirname(__file__))
from hmi_common import *
CAP = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'docs', 'capturas_E9_5')
os.makedirs(CAP, exist_ok=True)
srv, base = serve(); t = T('E9.5-B proyecto integral (Chromium real)'); C = t.check
tmp = tempfile.mkdtemp(prefix='integral_')
def wf(name, text): p = os.path.join(tmp, name); open(p, 'w', encoding='utf-8').write(text); return p
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox']); ctx = b.new_context(viewport={'width': 1360, 'height': 900}, accept_downloads=True); pg = ctx.new_page(); t.watch(pg, 'P')
    sent = []; pg.on('request', lambda r: sent.append((r.method, r.url)))
    pg.goto(base + 'scada.html'); pg.wait_for_function("window.__hmi && window.__sup", timeout=15000); pg.wait_for_timeout(800)
    pg.evaluate("window.__sup.alarms.add({name:'Nivel alto',tag:window.__hmi.opts.registry.byName('AI0').id,kind:'H',limit:80,deadband:5,priority:1})")
    pg.evaluate("window.__hmi.project().name = 'Mi proyecto integral'")
    pg.click('#tab-proj'); pg.wait_for_function("window.__projUi", timeout=8000); pg.wait_for_timeout(400)
    with pg.expect_download() as dl: pg.click('#pj-xint')
    path = os.path.join(tmp, 'out.mdeproj.json'); dl.value.save_as(path); txt = open(path, encoding='utf-8').read(); j = json.loads(txt)
    C('B1 la exportación descarga un archivo .mdeproj.json real', dl.value.suggested_filename.endswith('.mdeproj.json') and j['format'] == 'plc-core-mde.project' and j['formatVersion'] == 2, dl.value.suggested_filename)
    C('B2 trae hmi, alarmas, tendencias y diagnóstico con suma de integridad', all(k in j['sections'] for k in ('hmi', 'alarms', 'trends', 'diag')) and j['integrity']['algorithm'] == 'crc32')
    C('B3 NO contiene contraseñas, PIN, tokens ni historiales', not any(x in txt.lower() for x in ('"password"', '"pin"', '"token"', '"history"', '"events"')))
    # cambiar estado y reimportar
    pg.evaluate("window.__hmi.project().name = 'CAMBIADO'; window.__sup.alarms.list().forEach(a=>window.__sup.alarms.remove(a.id))")
    C('B4 precondición: alarma eliminada', pg.evaluate("window.__sup.alarms.list().length") == 0)
    pg.set_input_files('#pj-file', path); pg.wait_for_selector('#pj-secs', timeout=6000)
    C('B5 al elegir el archivo se muestra la VISTA PREVIA y todavía NO se cambió nada', 'Vista previa' in pg.inner_text('#pj-int') and pg.evaluate("window.__sup.alarms.list().length") == 0 and pg.evaluate("window.__hmi.project().name") == 'CAMBIADO', pg.inner_text('#pj-int')[:200])
    C('B6 la vista previa dice qué NO se importa y que no toca el PLC', 'NO guarda el programa en el PLC' in pg.inner_text('#pj-int') and 'contraseñas' in pg.inner_text('#pj-int'))
    pg.screenshot(path=os.path.join(CAP, 'proyecto_integral_vista_previa.png'))
    pg.click('#pj-apply'); pg.wait_for_selector('#pj-conf:not([hidden])'); C('B7 aplicar pide CONFIRMACIÓN explícita', 'REEMPLAZARÁN' in pg.inner_text('#pj-conf'))
    pg.screenshot(path=os.path.join(CAP, 'proyecto_integral_confirmar.png'))
    pg.click('#pj-ok'); pg.wait_for_timeout(700)
    C('B8 aplicado: el HMI y la alarma vuelven al estado exportado', pg.evaluate("window.__hmi.project().name") == 'Mi proyecto integral' and pg.evaluate("window.__sup.alarms.list().length") == 1, pg.evaluate("[window.__hmi.project().name, window.__sup.alarms.list().length]"))
    # hostiles
    for nm, body, rx in [('no JSON', '{no json', 'JSON'), ('versión futura', json.dumps({**j, 'formatVersion': 9}), 'más nueva'), ('__proto__', '{"format":"plc-core-mde.project","formatVersion":1,"sections":{"hmi":{"__proto__":{"a":1}}}}', 'no permitida')]:
        pg.set_input_files('#pj-file', wf('h.json', body)); pg.wait_for_timeout(500)
        C('B9 archivo hostil «%s»: RECHAZADO sin cambios' % nm, 'RECHAZADA' in pg.inner_text('#pj-msg') and rx in pg.inner_text('#pj-msg') and pg.evaluate("window.__hmi.project().name") == 'Mi proyecto integral', pg.inner_text('#pj-msg'))
    big = wf('big.json', '{"x":"' + 'a' * 1100000 + '"}'); pg.set_input_files('#pj-file', big); pg.wait_for_timeout(400)
    C('B10 archivo > 1 MiB: se rechaza ANTES de leerlo', 'supera el máximo' in pg.inner_text('#pj-msg'))
    # integridad
    j2 = json.loads(txt); j2['sections']['hmi']['name'] = 'editado a mano'; pg.set_input_files('#pj-file', wf('i.json', json.dumps(j2))); pg.wait_for_selector('#pj-conf:not([hidden])', timeout=5000)
    C('B11 integridad distinta: se RECHAZA y se pregunta si importar de todos modos', 'integridad' in pg.inner_text('#pj-conf') and pg.evaluate("window.__hmi.project().name") == 'Mi proyecto integral')
    pg.screenshot(path=os.path.join(CAP, 'proyecto_integral_integridad.png'))
    pg.click('#pj-cancel')
    # secretos
    j3 = json.loads(txt); j3['sections']['hmi']['settings'] = {'password': 'sec', 'pin': '1234'}
    from subprocess import run
    crc = run(['node', '-e', "const I=require('./js/project/plc_integral.js');const j=JSON.parse(require('fs').readFileSync(0,'utf8'));console.log(I.crc32(I.canonSections(j.sections)))"], input=json.dumps(j3), capture_output=True, text=True, cwd=ROOT).stdout.strip()
    j3['integrity']['value'] = crc; pg.set_input_files('#pj-file', wf('s.json', json.dumps(j3))); pg.wait_for_selector('#pj-secs', timeout=5000)
    C('B12 secretos en el archivo: IGNORADOS y avisados', 'Ignorado' in pg.inner_text('#pj-int') and 'password' in pg.inner_text('#pj-int'), pg.inner_text('#pj-int')[:300])
    # reversión ante fallo: se rompe la aplicación de diag
    pg.evaluate("window.__sup.diag.__orig = window.__sup.diag.load; window.__sup.diag.load = function(){ throw new Error('fallo simulado') }; 0")
    before = pg.evaluate("[window.__hmi.project().name, window.__sup.alarms.list().length]"); pg.evaluate("window.__hmi.project().name = 'estado previo'")
    pg.click('#pj-apply'); pg.wait_for_selector('#pj-conf:not([hidden])'); pg.click('#pj-ok'); pg.wait_for_timeout(700)
    C('B13 si una sección falla al aplicar: mensaje claro y TODO revertido', 'Se revirtió todo' in pg.inner_text('#pj-msg') and pg.evaluate("window.__hmi.project().name") == 'estado previo', [pg.inner_text('#pj-msg'), pg.evaluate("window.__hmi.project().name")])
    pg.evaluate("window.__sup.diag.load = window.__sup.diag.__orig; 0")
    plc = [u for (m, u) in sent if m != 'GET' or '/plc/' in u or '/api/v1/cmd' in u or '/api/v1/write' in u or '/save' in u]   # solo la consulta de LECTURA GET /api/v1/proj/info está permitida
    C('B14 durante TODA la prueba no se envió nada al PLC (solo lecturas GET; ningún POST, /plc/*, comando ni /save)', not plc, plc[:3])
    b.close()
sys.exit(t.done())
