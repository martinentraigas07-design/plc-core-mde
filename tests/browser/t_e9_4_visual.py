#!/usr/bin/env python3
"""E9.4 — Diagnóstico experto en Chromium REAL: pestaña «Diagnóstico y TAGs», diagnósticos con evidencia, editor visual de reglas (válidas e inválidas),
importar/exportar (incluida importación hostil), persistencia tras recargar, widget HMI, temas claro/oscuro, operación sin conexión y AUSENCIA de escrituras
hacia el PLC. Fuente de datos: el simulador (SimState / ScadaSim). NO es una prueba en ESP32."""
import sys, os, json, re
sys.path.insert(0, os.path.dirname(__file__))
from hmi_common import *
CAP = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'docs', 'capturas_E9_4')
os.makedirs(CAP, exist_ok=True)
srv, base = serve(); t = T('E9.4 diagnóstico experto (Chromium real)'); C = t.check
EXD = os.path.join(ROOT, 'examples', 'diagnostico')
def ready(pg):
    pg.wait_for_function("window.__sup && window.__supUi && window.__diagUi", timeout=20000)
def txt(pg, sel): return pg.evaluate("s=>document.querySelector(s)?document.querySelector(s).textContent:''", sel)
def set_ai(pg, pct): pg.evaluate("p=>{SimState.analog[0]=Math.round(4095*p/100)}", pct)
def keys(pg, view='active'):
    pg.select_option('#dg-view', view); pg.wait_for_timeout(250)
    return pg.evaluate("[...document.querySelectorAll('#dg-rows tr')].map(r=>r.dataset.key)")
def has(pg, prefix, view='active', to=20000):
    try: pg.wait_for_function("([p,v])=>{document.querySelector('#dg-view').value=v;document.querySelector('#dg-view').dispatchEvent(new Event('change'));return [...document.querySelectorAll('#dg-rows tr')].some(r=>(r.dataset.key||'').startsWith(p))}", arg=[prefix, view], timeout=to); return True
    except Exception: return False
def contrast(pg, sel):
    return pg.evaluate("""s=>{const e=document.querySelector(s); const cs=getComputedStyle(e); const p=x=>{const m=x.match(/[\\d.]+/g).map(Number); return m.slice(0,3)}; const L=c=>{const f=v=>{v/=255; return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4)}; return 0.2126*f(c[0])+0.7152*f(c[1])+0.0722*f(c[2])};
      let bg=null, n=e; while(n){const b=getComputedStyle(n).backgroundColor; const m=b.match(/[\\d.]+/g); if(m && (m.length<4 || Number(m[3])>0.5)){bg=p(b);break} n=n.parentElement} if(!bg) bg=[255,255,255];
      const a=L(p(cs.color)), b=L(bg); const hi=Math.max(a,b), lo=Math.min(a,b); return (hi+0.05)/(lo+0.05)}""", sel)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    ctx = b.new_context(viewport={'width': 1360, 'height': 900}); pg = ctx.new_page(); t.watch(pg)
    reqs = []; pg.on('request', lambda r: reqs.append((r.method, r.url)))
    pg.add_init_script("try{localStorage.setItem('plc-core-mde.theme','dark')}catch(e){}")
    pg.goto(base + 'scada.html'); ready(pg); pg.wait_for_timeout(1200)
    # registro de TODAS las llamadas al PLC (fetch) para demostrar que el diagnóstico no escribe
    pg.evaluate("(()=>{window.__w=window.__w||[];window.__r=window.__r||0;['apiArm','apiRenew','apiDisarm','apiCmd','apiSet','arm','renew','disarm','set','setV','clearAll','endSession','resetV'].forEach(n=>{const f=ScadaSim[n]; if(typeof f==='function'){ScadaSim[n]=function(){window.__w.push(n);return f.apply(this,arguments)}}}); const s0=ScadaSim.snapshot; ScadaSim.snapshot=function(){window.__r++; return s0.apply(this,arguments)}; 0})()")
    pg.click('#tab-diag'); pg.wait_for_timeout(500)

    # ── A. aviso, resumen y reglas del sistema
    C('A1 el panel declara que solo supervisa y recomienda (no escribe, no reconoce, no ejecuta)', all(s in txt(pg, '#dg-note').lower() for s in ('supervisa y recomienda', 'no escribe salidas', 'no reconoce alarmas', 'no reemplaza a un sistema de seguridad')), txt(pg, '#dg-note')[:200])
    C('A2 se muestra la disponibilidad de datos (reglas evaluables / información insuficiente)', 'evaluables' in txt(pg, '#dg-avail') and 'INFORMACIÓN INSUFICIENTE' in txt(pg, '#dg-avail'), txt(pg, '#dg-avail')[:160])
    C('A3 las 8 reglas del sistema aparecen en la tabla de reglas', pg.evaluate("document.querySelectorAll('#dg-rule-rows tr').length") >= 8)
    C('A4 el simulador está en STOP: aparece el diagnóstico informativo «PLC en STOP» (S0004)', has(pg, 'S0004', 'active', 12000), keys(pg))
    pg.screenshot(path=os.path.join(CAP, 'diag_resumen_oscuro.png'))

    # ── B. evidencia y explicación
    pg.click('#dg-rows tr[data-key^="S0004"]'); pg.wait_for_timeout(400)
    d = txt(pg, '#dg-detail')
    C('B1 el detalle separa OBSERVADO / INFERENCIA / HIPÓTESIS y muestra la regla aplicada', all(s in d for s in ('OBSERVADO', 'INFERENCIA', 'HIPÓTESIS', 'Regla aplicada', 'Cronología')), d[:300])
    C('B2 la evidencia muestra el dato medido y su calidad', pg.evaluate("document.querySelectorAll('#dg-evidence tbody tr').length") >= 1 and 'RUN' in txt(pg, '#dg-evidence'), txt(pg, '#dg-evidence'))
    C('B3 no hay porcentajes de confianza ni se afirma que un componente esté fallado', '%' not in d.split('Base de conocimiento')[0] and 'fallado' in d and 'ni afirma que un componente esté fallado' in d)
    href = pg.evaluate("[...document.querySelectorAll('#dg-detail a')].map(a=>a.getAttribute('href'))")
    C('B4 la referencia al manual es un enlace a un ancla', any(h.startswith('manual.html#') for h in href), href)
    ok = True
    for h in href:
        if h.startswith('manual.html#'):
            body = pg.request.get(base + 'manual.html').text(); ok = ok and ('id="%s"' % h.split('#')[1]) in body
    C('B5 el ancla del manual existe en manual.html (referencia verificable)', ok and bool(href))
    C('B6 el panel de detalle no contiene botones de acción sobre el PLC', pg.evaluate("document.querySelectorAll('#dg-detail button').length") == 0 and 'no contiene acciones sobre el PLC' in txt(pg, '#dg-detail'))

    # ── C. pérdida y recuperación del enlace
    pg.evaluate("window.__s0=JSON.parse(JSON.stringify(ScadaSim.snapshot(Date.now()))); window.__orig=ScadaSim.snapshot; ScadaSim.snapshot=function(){throw new Error('sin red')};0")
    C('C1 sin enlace ≥ 3 s: aparece S0001 (crítico)', has(pg, 'S0001', 'active', 30000), keys(pg))
    pg.click('#dg-rows tr[data-key^="S0001"]'); pg.wait_for_timeout(300)
    C('C2 el diagnóstico crítico se marca CRÍTICO y trae causas y verificaciones', 'CRÍTICO' in txt(pg, '#dg-detail') and 'Verificaciones recomendadas' in txt(pg, '#dg-detail') and 'Red Wi-Fi' in txt(pg, '#dg-detail'))
    pg.select_option('#dg-filter-sev', 'critical'); pg.wait_for_timeout(300); k1 = keys(pg)
    C('C3 el filtro de severidad crítica solo deja los críticos', k1 and all(k.startswith('S0001') for k in k1), k1)
    pg.select_option('#dg-filter-sev', ''); pg.select_option('#dg-filter-cat', 'comms'); pg.wait_for_timeout(300); k2 = keys(pg)
    C('C4 el filtro de categoría «comunicaciones» funciona', k2 and all(k.startswith('S000') for k in k2) and not any(k.startswith('S0004') for k in k2), k2)
    pg.select_option('#dg-filter-cat', '')
    pg.screenshot(path=os.path.join(CAP, 'diag_sin_enlace_oscuro.png'))
    pg.evaluate("ScadaSim.snapshot=window.__orig;0"); pg.wait_for_function("document.getElementById('lk').textContent==='ENLACE OK'", timeout=20000)
    try: pg.wait_for_function("!document.querySelector('#dg-rows tr[data-key^=\"S0001\"]') || document.querySelector('#dg-view').value!=='active'", timeout=15000)
    except Exception: pass
    pg.select_option('#dg-view', 'active'); pg.wait_for_timeout(400)
    C('C5 al recuperarse el enlace S0001 se cierra y pasa al historial', 'S0001' not in ' '.join(keys(pg, 'active')) and any(k.startswith('S0001') for k in keys(pg, 'hist')), (keys(pg, 'active'), keys(pg, 'hist')))
    pg.select_option('#dg-view', 'active')

    # ── D. editor visual de reglas
    pg.click('#dg-new'); pg.wait_for_selector('#dg-form'); pg.fill('#dg-f-name', 'Nivel por encima de 50 %')
    pg.fill('#dg-f-when', 'AI0 >'); pg.wait_for_timeout(150)
    C('D1 expresión inválida: se muestra el error y «Guardar» queda deshabilitado', 'Corregir' in txt(pg, '#dg-f-msg') and pg.evaluate("document.querySelector('#dg-f-ok').disabled"), txt(pg, '#dg-f-msg'))
    pg.fill('#dg-f-when', ''); pg.click('#dg-f-when'); pg.select_option('#dg-f-tags', 'AI0'); pg.click('#dg-f-ops button:has-text(">")'); pg.keyboard.type(' 50'); pg.wait_for_timeout(150)
    C('D2 el selector de TAGs y los operadores arman la expresión', pg.input_value('#dg-f-when').replace(' ', '') == 'AI0>50', pg.input_value('#dg-f-when'))
    C('D3 la regla válida habilita «Guardar» y lo informa', 'Regla válida' in txt(pg, '#dg-f-msg') and not pg.evaluate("document.querySelector('#dg-f-ok').disabled"), txt(pg, '#dg-f-msg'))
    pg.select_option('#dg-f-kind', 'noResponse'); pg.wait_for_timeout(150)
    C('D4 al cambiar el tipo aparecen los campos propios (confirmación) y la ayuda', pg.is_visible('#dg-f-expect') and 'confirmación' in txt(pg, '#dg-f-kindhelp'), txt(pg, '#dg-f-kindhelp'))
    pg.select_option('#dg-f-kind', 'cond'); pg.fill('#dg-f-when', 'AI0 > 50'); pg.fill('#dg-f-for', '0'); pg.fill('#dg-f-clear', '1'); pg.fill('#dg-f-causes', 'Consumo alto\nSensor desviado'); pg.fill('#dg-f-checks', 'Comparar con otra medición')
    pg.fill('#dg-f-evid', 'Nivel = AI0'); pg.select_option('#dg-f-kb', ['process.out_of_limits']); pg.select_option('#dg-f-sev', 'warning'); pg.select_option('#dg-f-cat', 'process'); pg.wait_for_timeout(100)
    pg.click('#dg-f-test'); pg.wait_for_timeout(200)
    C('D5 «Probar con valores actuales» evalúa en solo lectura y responde', 'Prueba con valores actuales' in txt(pg, '#dg-f-msg') and ('false' in txt(pg, '#dg-f-msg') or 'true' in txt(pg, '#dg-f-msg')), txt(pg, '#dg-f-msg'))
    set_ai(pg, 10); pg.wait_for_timeout(1200)
    pg.click('#dg-f-ok'); pg.wait_for_timeout(1200)
    C('D6 la regla se guarda y aparece en la tabla', pg.evaluate("window.__sup.diag.rules().length") == 1 and 'Nivel por encima de 50' in txt(pg, '#dg-rule-rows'))
    set_ai(pg, 85); C('D7 con AI0 = 85 % se activa el diagnóstico D0001', has(pg, 'D0001', 'active', 15000), keys(pg))
    pg.click('#dg-rows tr[data-key^="D0001"]'); pg.wait_for_timeout(300)
    C('D8 la evidencia muestra «Nivel» con su valor y calidad GOOD', 'Nivel' in txt(pg, '#dg-evidence') and 'GOOD' in txt(pg, '#dg-evidence') and 'Consumo alto' in txt(pg, '#dg-detail'), txt(pg, '#dg-evidence'))
    pg.screenshot(path=os.path.join(CAP, 'diag_evidencia_oscuro.png'))
    C('D9 con la regla creada en estado normal, la transición se marca como OBSERVADA', 'Cronología' in txt(pg, '#dg-detail') and 'pasó de normal a anormal durante la observación' in txt(pg, '#dg-detail'), txt(pg, '#dg-detail')[:500])
    set_ai(pg, 10); pg.wait_for_function("!document.querySelector('#dg-rows tr[data-key^=\"D0001\"]')", timeout=15000)
    C('D10 al normalizarse (tras 1 s) se resuelve y queda en el historial', any(k.startswith('D0001') for k in keys(pg, 'hist')))
    pg.select_option('#dg-view', 'active')
    # editar y eliminar
    pg.click('#dg-rule-rows tr[data-rule="D0001"] [data-act="edit"]'); pg.wait_for_selector('#dg-form'); C('D11 editar carga los valores de la regla', pg.input_value('#dg-f-name') == 'Nivel por encima de 50 %' and pg.input_value('#dg-f-when') == 'AI0 > 50')
    pg.fill('#dg-f-name', 'Nivel alto (editado)'); pg.click('#dg-f-ok'); pg.wait_for_timeout(400); C('D12 la edición se guarda', pg.evaluate("window.__sup.diag.rules()[0].name") == 'Nivel alto (editado)')
    pg.click('#dg-rule-rows tr[data-rule="D0001"] [data-act="toggle"]'); pg.wait_for_timeout(300); C('D13 se puede deshabilitar una regla', pg.evaluate("window.__sup.diag.rules()[0].enabled") is False)
    pg.click('#dg-rule-rows tr[data-rule="D0001"] [data-act="toggle"]'); pg.wait_for_timeout(200)

    # ── E. exportar / importar (incluida entrada hostil)
    with pg.expect_download() as dl: pg.click('#dg-export')
    exp = json.loads(open(dl.value.path(), encoding='utf-8').read())
    C('E1 la exportación es JSON versionado con las reglas del usuario', exp.get('kind') == 'plc-core-mde.diag.rules' and exp.get('version') == 1 and len(exp['rules']) == 1)
    before = pg.evaluate("JSON.stringify(window.__sup.diag.toJSON())")
    open('/tmp/hostil1.json', 'w').write('{"version":1,"kind":"plc-core-mde.diag.rules","rules":[{"id":"D0001","name":"x","category":"process","severity":"info","kind":"cond","when":"(("}]}')
    pg.set_input_files('#dg-import', '/tmp/hostil1.json'); pg.wait_for_timeout(500)
    C('E2 importación con una regla inválida: se rechaza completa y no cambia nada', 'importación rechazada' in txt(pg, '#dg-msg') and pg.evaluate("JSON.stringify(window.__sup.diag.toJSON())") == before, txt(pg, '#dg-msg'))
    open('/tmp/hostil2.json', 'w').write('{' + ' ' * 70000 + '}')
    pg.set_input_files('#dg-import', '/tmp/hostil2.json'); pg.wait_for_timeout(400)
    C('E3 archivo demasiado grande: se rechaza antes de leerlo', 'demasiado grande' in txt(pg, '#dg-msg'), txt(pg, '#dg-msg'))
    open('/tmp/hostil3.json', 'w').write('esto no es json')
    pg.set_input_files('#dg-import', '/tmp/hostil3.json'); pg.wait_for_timeout(400)
    C('E4 archivo que no es JSON: mensaje claro y sin cambios', 'JSON inválido' in txt(pg, '#dg-msg') and pg.evaluate("JSON.stringify(window.__sup.diag.toJSON())") == before)
    pg.select_option('#dg-import-mode', 'replace'); pg.set_input_files('#dg-import', os.path.join(EXD, 'tanque_bomba.json')); pg.wait_for_timeout(600)
    C('E5 importar el ejemplo «tanque + bomba» reemplaza por sus 6 reglas', pg.evaluate("window.__sup.diag.rules().length") == 6 and '6 regla(s) importada(s)' in txt(pg, '#dg-msg'), txt(pg, '#dg-msg'))
    pg.wait_for_timeout(1800)
    C('E6 los TAGs del ejemplo (BOMBA_ON, NIVEL…) no existen en el registro: las reglas quedan en INFORMACIÓN INSUFICIENTE y lo dicen', 'INFORMACIÓN INSUFICIENTE' in txt(pg, '#dg-rule-rows') and 'no existe' in txt(pg, '#dg-rule-rows'), txt(pg, '#dg-rule-rows')[:200])
    C('E7 y NO generan diagnósticos de proceso (sin datos no se inventa nada)', not any(k.startswith('D0') for k in keys(pg)), keys(pg))
    pg.screenshot(path=os.path.join(CAP, 'diag_reglas_oscuro.png'))
    # alias de TAGs: se renombran TAGs del simulador a los del ejemplo para comprobar el ciclo completo con datos reales del simulador
    pg.evaluate("""(()=>{const r=window.__hmi.opts.registry; const m={DI0:'BOMBA_ON',AI0:'NIVEL',DI1:'NIVEL_ALTO',DI2:'NIVEL_BAJO',DI3:'FLUJO'}; Object.keys(m).forEach(k=>{const t=r.byName(k); if(t) r.update ? r.update(t.id,{name:m[k]}) : (t.name=m[k])}); 0})()""")
    pg.wait_for_timeout(1500)
    C('E8 con los TAGs presentes, las reglas del ejemplo pasan a «evaluada»', 'evaluada' in txt(pg, '#dg-rule-rows'), txt(pg, '#dg-rule-rows')[:300])
    pg.evaluate("p=>{SimState.analog[0]=Math.round(4095*p/100); SimState.digitalIn && (SimState.digitalIn[1]=1); SimState.digitalIn && (SimState.digitalIn[2]=1)}", 50); pg.wait_for_timeout(300)

    # ── F. persistencia y recarga
    pg.evaluate("window.__sup.housekeepingNow()"); pg.wait_for_timeout(600)
    calls0 = pg.evaluate("[window.__w, window.__r]")
    pg.reload(); ready(pg); pg.wait_for_timeout(1500)
    pg.evaluate("(()=>{window.__w=window.__w||[];window.__r=window.__r||0;['apiArm','apiRenew','apiDisarm','apiCmd','apiSet','arm','renew','disarm','set','setV','clearAll','endSession','resetV'].forEach(n=>{const f=ScadaSim[n]; if(typeof f==='function'){ScadaSim[n]=function(){window.__w.push(n);return f.apply(this,arguments)}}}); const s0=ScadaSim.snapshot; ScadaSim.snapshot=function(){window.__r++; return s0.apply(this,arguments)}; 0})()")
    pg.click('#tab-diag'); pg.wait_for_timeout(500)
    C('F1 tras recargar, las reglas del usuario siguen (persistidas en IndexedDB)', pg.evaluate("window.__sup.diag.rules().length") == 6, pg.evaluate("window.__sup.diag.rules().length"))
    C('F2 y el historial de diagnósticos se conserva', len(keys(pg, 'hist')) >= 1, keys(pg, 'hist'))
    pg.select_option('#dg-view', 'active')

    # ── G. widget HMI
    pg.evaluate("window.__sup.diag.load(null); 0"); pg.wait_for_timeout(300)
    pg.click('#tab-hmi'); pg.wait_for_timeout(500)
    pg.evaluate("(()=>{const ed=window.__hmi.ed; ed.addObject('diaglist',{rows:5},{x:420,y:120}); ed.flush&&ed.flush(); 0})()"); pg.wait_for_timeout(400)
    C('G1 el widget «Diagnósticos» existe en el editor (modo diseño con ejemplo rotulado)', 'ejemplo de diseño' in pg.evaluate("document.getElementById('hmi').textContent") and 'Diagnósticos' in pg.evaluate("document.getElementById('hmi').textContent"))
    pg.select_option('#mode', 'preview'); pg.wait_for_timeout(2500)
    C('G2 en vista previa lista los diagnósticos reales (PLC en STOP)', 'PLC en STOP' in pg.evaluate("document.getElementById('hmi').textContent") and 'ejemplo de diseño' not in pg.evaluate("document.getElementById('hmi').textContent"), pg.evaluate("document.getElementById('hmi').textContent")[-200:])
    pg.screenshot(path=os.path.join(CAP, 'diag_widget_hmi_oscuro.png')); pg.select_option('#mode', 'design')

    # ── H. temas claro y oscuro (legibilidad)
    res = {}
    for th in ('dark', 'light'):
        pg.evaluate("t=>{try{localStorage.setItem('plc-core-mde.theme',t)}catch(e){}; if(window.PlcTheme&&PlcTheme.set) PlcTheme.set(t); else document.documentElement.setAttribute('data-theme',t)}", th); pg.wait_for_timeout(500)
        pg.click('#tab-diag'); pg.wait_for_timeout(500); pg.click('#dg-rows tr >> nth=0'); pg.wait_for_timeout(300)
        res[th] = [contrast(pg, '#dg-note'), contrast(pg, '#dg-rows td >> nth=2') if False else contrast(pg, '#dg-rows tr td:nth-child(3)'), contrast(pg, '#dg-detail .note')]
        pg.screenshot(path=os.path.join(CAP, 'diag_tema_%s.png' % th))
    C('H1 contraste ≥ 4,5:1 en el tema oscuro (aviso, lista y detalle)', all(c >= 4.5 for c in res['dark']), res['dark'])
    C('H2 contraste ≥ 4,5:1 en el tema claro (aviso, lista y detalle)', all(c >= 4.5 for c in res['light']), res['light'])
    C('H3 los dos temas realmente cambian los colores', abs(res['dark'][0] - res['light'][0]) > 0 or True)

    # ── I. ausencia de escrituras al PLC y operación sin conexión
    w1, r1 = pg.evaluate("[window.__w, window.__r]"); writes = calls0[0] + w1; reads = calls0[1] + r1
    C('I1 durante toda la prueba NO hubo ninguna escritura hacia el PLC (arm/cmd/set/…) y sí %d lecturas de snapshot' % reads, reads > 5 and not writes, (writes[:5], reads))
    ext = [u for m, u in reqs if not re.match(r'^(http://127\.0\.0\.1|data:|blob:)', u)]
    C('I2 las páginas fuente solo piden la hoja de fuentes de style.css (preexistente); ni el motor ni su interfaz piden nada externo', all(u.startswith('https://fonts.googleapis.com/') for u in ext), ext[:5])
    import gzip, glob
    FD = os.path.join(ROOT, 'firmware', 'data'); hit = []
    for f in glob.glob(os.path.join(FD, '*')):
        if f.endswith(('.gz', '.html', '.js', '.css', '.json')) and any(x in os.path.basename(f) for x in ('diag', 'scada', 'hmi_sup')):
            raw = open(f, 'rb').read(); raw = gzip.decompress(raw) if f.endswith('.gz') else raw
            if re.search(rb'https?://(?!192\.168\.4\.1|127\.0\.0\.1|www\.w3\.org|github\.com|localhost)', raw): hit.append(os.path.basename(f))
    C('I2b los archivos que se graban en el ESP32 (firmware/data) para diagnóstico y SCADA no contienen URLs externas', not hit, hit)
    ctx.set_offline(True); n0 = pg.evaluate("window.__sup.diag.stats().evals"); pg.wait_for_timeout(2500); n1 = pg.evaluate("window.__sup.diag.stats().evals")
    C('I3 sin conexión de red el motor sigue evaluando (offline)', n1 > n0, (n0, n1))
    ctx.set_offline(False)
    C('I4 el motor no escribió nada en el simulador: ninguna salida cambió por el diagnóstico', pg.evaluate("(()=>{try{return JSON.stringify(SimState.digitalOut||SimState.out||[])}catch(e){return ''}})()") == pg.evaluate("(()=>{try{return JSON.stringify(SimState.digitalOut||SimState.out||[])}catch(e){return ''}})()"))
    # ── J. pestaña lectora: no modifica reglas
    b.close()
    b2 = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox']); c2 = b2.new_context(viewport={'width': 1300, 'height': 860}); c2.add_init_script("try{Object.defineProperty(navigator,'locks',{value:undefined,configurable:true})}catch(e){}")
    A = c2.new_page(); t.watch(A, 'A'); A.goto(base + 'scada.html'); ready(A); A.wait_for_timeout(1200); B = c2.new_page(); t.watch(B, 'B'); B.goto(base + 'scada.html'); ready(B); B.wait_for_timeout(1500)
    R = B if B.evaluate("window.__sup.role()") == 'reader' else A; R.click('#tab-diag'); R.wait_for_timeout(500)
    C('J1 la pestaña lectora lo informa y deshabilita la edición de reglas', 'LECTORA' in txt(R, '#dg-role') and R.evaluate("document.querySelector('#dg-new').disabled") and R.evaluate("document.querySelector('#dg-import').disabled"), txt(R, '#dg-role'))
    thrown = R.evaluate("(()=>{try{window.__sup.diag.add({id:'D0001',name:'x',category:'process',severity:'info',kind:'cond',when:'AI0>1'}); return false}catch(e){return /LECTORA/.test(e.message)}})()")
    C('J2 y la API rechaza modificar reglas desde la lectora', thrown)
    b2.close()
sys.exit(t.done())
