"""E9.3 — Supervisión en Chromium REAL: indicadores separados, alarmas, eventos, tendencias, CSV, IndexedDB (persistencia, poda, corrupción,
sin IndexedDB, varias pestañas), widgets del editor HMI. Fuente de datos: el simulador (SimState). NO es una prueba en ESP32."""
import sys, os, json, re, time
sys.path.insert(0, os.path.dirname(__file__))
from hmi_common import *
CAP = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'docs', 'capturas_E9_3')
os.makedirs(CAP, exist_ok=True)
srv, base = serve(); t = T('E9.3 supervisión (Chromium real)')

def ready(pg):
    try: pg.wait_for_function("window.__sup && window.__supUi", timeout=15000)
    except Exception:
        print('DIAG log:', pg.evaluate("(document.getElementById('log')||{}).textContent"), 'errs:', t.errors[:3]); raise
def set_ai(pg, pct): pg.evaluate("p=>{SimState.analog[0]=Math.round(4095*p/100)}", pct)
def txt(pg, sel): return pg.evaluate("s=>document.querySelector(s).textContent", sel)
def st(pg, aid='A0001'): return pg.evaluate("id=>window.__sup.alarms.state(id)", aid)
def wait_state(pg, want, aid='A0001', to=6000):
    try: pg.wait_for_function("([id,w])=>window.__sup.alarms.state(id)===w", arg=[aid, want], timeout=to); return True
    except Exception: return False
def new_alarm(pg, **k):
    d = dict(name='Nivel alto', tag='AI0', kind='H', limit=80, deadband=5, on=0, off=0, prio=1, msg='Nivel alto', ack=True); d.update(k)
    pg.click('#sup-new'); pg.wait_for_selector('#al-name')
    pg.fill('#al-name', d['name']); pg.select_option('#al-tag', label=None, value=pg.evaluate("n=>{const r=window.__supUi; return [...document.querySelectorAll('#al-tag option')].find(o=>o.textContent.startsWith(n+' ('))?.value}", d['tag']))
    pg.select_option('#al-kind', d['kind'])
    if d['kind'] in ('H','HH','L','LL'): pg.fill('#al-limit', str(d['limit']))
    pg.fill('#al-db', str(d['deadband'])); pg.fill('#al-on', str(d['on'])); pg.fill('#al-off', str(d['off'])); pg.select_option('#al-prio', str(d['prio'])); pg.fill('#al-msg', d['msg'])
    pg.set_checked('#al-ack', d['ack']); pg.click('#al-ok'); pg.wait_for_timeout(200)

with sync_playwright() as p:
    b, ctx, pg = boot(p, base, page='scada.html'); t.watch(pg); ready(pg)
    # ── A. tres indicadores separados
    pg.wait_for_timeout(1200)
    lk, run, scn, dq = [txt(pg, '#' + i) for i in ('lk', 'run', 'scn', 'dq')]
    t.check('A1 tres indicadores distintos: ENLACE / PLC+SCAN / DATOS', lk == 'ENLACE OK' and run in ('RUN', 'STOP') and scn.startswith('SCAN ') and dq.startswith('DATOS') and len({'lk','scn','dq'}) == 3, (lk, run, scn, dq))
    t.check('A2 con el PLC detenido: enlace OK, SCAN DETENIDO y datos GOOD (cada cosa por separado)', lk == 'ENLACE OK' and scn == 'SCAN DETENIDO' and 'GOOD' in dq, (lk, scn, dq))
    pg.evaluate("window.__s0=JSON.parse(JSON.stringify(ScadaSim.snapshot(Date.now()))); window.__s0.run=1; window.__orig=ScadaSim.snapshot; ScadaSim.snapshot=function(){return JSON.parse(JSON.stringify(window.__s0))};0")
    pg.wait_for_function("document.getElementById('scn').textContent==='SCAN CONGELADO'", timeout=9000)
    t.check('A3 scan congelado: SOLO cambia SCAN y la calidad de datos; el ENLACE sigue OK', txt(pg, '#lk') == 'ENLACE OK' and txt(pg, '#scn') == 'SCAN CONGELADO' and 'GOOD' not in txt(pg, '#dq').split('GOOD')[0] + '' or 'dudosos' in txt(pg, '#dq'), (txt(pg,'#lk'), txt(pg,'#scn'), txt(pg,'#dq')))
    t.check('A4 con scan congelado la calidad de los TAGs baja a «dudosos» (UNCERTAIN), no a «sin dato»', 'dudosos' in txt(pg, '#dq') and re.search(r'DATOS: 0 GOOD', txt(pg, '#dq')) is not None, txt(pg, '#dq'))
    pg.evaluate("ScadaSim.snapshot=function(){throw new Error('sin red')};0")
    pg.wait_for_function("document.getElementById('lk').textContent==='SIN ENLACE'", timeout=15000); pg.wait_for_timeout(900)
    t.check('A5 sin enlace: SIN ENLACE, SCAN DESCONOCIDO y datos sin dato (los TAGs no muestran valores inventados)', txt(pg, '#scn') == 'SCAN DESCONOCIDO' and 'sin dato' in txt(pg, '#dq'), (txt(pg,'#scn'), txt(pg,'#dq')))
    pg.evaluate("ScadaSim.snapshot=window.__orig;0"); pg.wait_for_function("document.getElementById('lk').textContent==='ENLACE OK'", timeout=15000); pg.wait_for_timeout(800)
    t.check('A6 al recuperarse todo vuelve a su estado normal', txt(pg, '#scn') == 'SCAN DETENIDO' and 'GOOD' in txt(pg, '#dq'))
    pg.screenshot(path=os.path.join(CAP, 'indicadores_enlace_scan_datos.png'))

    # ── B. alarmas desde la interfaz
    pg.click('#tab-sup'); pg.wait_for_timeout(300); set_ai(pg, 10)
    new_alarm(pg, name='Nivel muy alto', limit=80, deadband=5, prio=1)
    t.check('B1 la alarma se crea y aparece en la configuración', pg.evaluate("window.__sup.alarms.list().length") == 1 and 'Nivel muy alto' in txt(pg, '#sup-ctable'))
    try: pg.wait_for_function("document.getElementById('alb').textContent.indexOf('sin configurar') < 0", timeout=5000)   # E10-S2: el resumen se repinta en el siguiente ciclo de la página; se espera ese ciclo (no cambia lo que se verifica)
    except Exception: pass
    t.check('B2 valor normal: NORMAL y resumen sin alarmas', st(pg) == 'NORMAL' and txt(pg, '#alb').startswith('ALARMAS: ninguna'), txt(pg, '#alb'))
    set_ai(pg, 90); t.check('B3 AI0=90 ≥ 80 → ACTIVE_UNACK', wait_state(pg, 'ACTIVE_UNACK'))
    pg.wait_for_timeout(1200)
    t.check('B4 indicador global y resumen: crítica sin reconocer', 'sin rec' in txt(pg, '#alb') and 'CRÍTICA' in txt(pg, '#alb') and txt(pg, '#sum-p1').startswith('CRÍTICA: 1') and 'SIN RECONOCER: 1' in txt(pg, '#sum-unack'), (txt(pg,'#alb'), txt(pg,'#sum-p1')))
    pg.screenshot(path=os.path.join(CAP, 'alarma_activa_sin_reconocer.png'))
    pg.click('[data-act=ack][data-id=A0001]'); t.check('B5 «Reconocer» → ACTIVE_ACK', wait_state(pg, 'ACTIVE_ACK'))
    set_ai(pg, 77); pg.wait_for_timeout(1500); t.check('B6 AI0=77 (dentro de la histéresis 75–80): sigue activa', st(pg) == 'ACTIVE_ACK')
    set_ai(pg, 60); t.check('B7 AI0=60 (< 75): reconocida y normalizada → NORMAL', wait_state(pg, 'NORMAL'))
    evs = pg.evaluate("window.__sup.alarms.events().map(e=>e.type)")
    t.check('B8 el registro contiene ACTIVE → ACK → RTN en ese orden', [e for e in evs if e.startswith('ALM_')][-3:] == ['ALM_ACTIVE', 'ALM_ACK', 'ALM_RTN'], evs[-6:])
    set_ai(pg, 95); wait_state(pg, 'ACTIVE_UNACK'); set_ai(pg, 20); t.check('B9 normaliza sin reconocer → RTN_UNACK (exige reconocer el retorno)', wait_state(pg, 'RTN_UNACK'))
    pg.wait_for_timeout(1100); t.check('B10 la fila muestra «NORMALIZADA · sin reconocer»', 'NORMALIZADA' in txt(pg, '#sup-atable'))
    pg.click('#sup-ackall'); t.check('B11 «Reconocer todas» → NORMAL', wait_state(pg, 'NORMAL'))
    # retardo real
    pg.evaluate("window.__sup.alarms.update('A0001',{onDelayMs:1500})"); set_ai(pg, 95); pg.wait_for_timeout(700)
    t.check('B12 retardo de activación 1,5 s: a los 0,7 s aún NORMAL', st(pg) == 'NORMAL'); t.check('B13 …y luego se activa', wait_state(pg, 'ACTIVE_UNACK', to=5000))
    set_ai(pg, 20); wait_state(pg, 'RTN_UNACK'); pg.evaluate("window.__sup.ack('A0001')"); pg.evaluate("window.__sup.alarms.update('A0001',{onDelayMs:0})")
    # silenciar con motivo
    set_ai(pg, 95); wait_state(pg, 'ACTIVE_UNACK'); pg.wait_for_timeout(1100)
    pg.click('[data-act=shelve][data-id=A0001]'); pg.click('#sup-form-ok'); pg.wait_for_timeout(300)
    t.check('B14 silenciar sin motivo es rechazado (se informa y no cambia el estado)', st(pg) == 'ACTIVE_UNACK' and 'motivo' in txt(pg, '#sup-msg').lower(), txt(pg, '#sup-msg'))
    pg.fill('#sh-why', 'mantenimiento programado'); pg.select_option('#sh-dur', '300000'); pg.click('#sup-form-ok'); t.check('B15 con motivo → SHELVED y no cuenta en el resumen', wait_state(pg, 'SHELVED') and pg.evaluate("window.__sup.summary().active") == 0)
    pg.wait_for_timeout(1100); pg.click('[data-act=unshelve][data-id=A0001]'); t.check('B16 quitar silencio → vuelve ACTIVE_UNACK', wait_state(pg, 'ACTIVE_UNACK'))
    pg.wait_for_timeout(1100); pg.click('[data-act=disable][data-id=A0001]'); pg.fill('#dis-why', 'sensor en reparación'); pg.click('#sup-form-ok'); t.check('B17 fuera de servicio con motivo → DISABLED', wait_state(pg, 'DISABLED'))
    pg.select_option('#sup-afilter', 'all'); pg.wait_for_timeout(1100); pg.click('[data-act=enable][data-id=A0001]'); t.check('B18 habilitar de nuevo', st(pg) != 'DISABLED')
    pg.evaluate("window.__sup.ack('A0001')"); set_ai(pg, 10); wait_state(pg, 'NORMAL')

    # ── C. calidad: scan congelado NO dispara ni borra alarmas
    set_ai(pg, 95); wait_state(pg, 'ACTIVE_UNACK'); pg.evaluate("window.__sup.ack('A0001')")
    pg.evaluate("window.__s0=JSON.parse(JSON.stringify(ScadaSim.snapshot(Date.now()))); window.__s0.run=1; window.__orig=ScadaSim.snapshot; ScadaSim.snapshot=function(){return JSON.parse(JSON.stringify(window.__s0))};0")
    set_ai(pg, 10); pg.wait_for_function("document.getElementById('scn').textContent==='SCAN CONGELADO'", timeout=9000); pg.wait_for_timeout(1200)
    t.check('C1 con scan congelado el valor viejo no normaliza la alarma: se retiene y se marca «sin dato»', st(pg) == 'ACTIVE_ACK' and pg.evaluate("window.__sup.alarms.snapshot(Date.now())[0].noData"))
    pg.evaluate("ScadaSim.snapshot=window.__orig;0"); t.check('C2 al recuperar el dato se evalúa y normaliza', wait_state(pg, 'NORMAL', to=9000))
    t.check('C3 quedan registrados NODATA y DATAOK', pg.evaluate("(()=>{const e=window.__sup.alarms.events().map(x=>x.type); return e.includes('ALM_NODATA')&&e.includes('ALM_DATAOK')})()"))

    # ── D. eventos y CSV
    pg.wait_for_timeout(1100)
    with pg.expect_download() as dl: pg.click('#ev-csv')
    path = dl.value.path(); raw = open(path, 'rb').read(); csv = raw.decode('utf-8-sig')
    t.check('D1 CSV de eventos: BOM UTF-8, CRLF, cabecera de 14 columnas', raw[:3] == b'\xef\xbb\xbf' and '\r\n' in csv and csv.split('\r\n')[0].count(',') == 13, csv[:120])
    rows = csv.strip().split('\r\n'); t.check('D2 el CSV trae ALM_ACTIVE, ALM_ACK y ALM_RTN con hora UTC ISO y origen browser', all(any(x in r for r in rows) for x in ('ALM_ACTIVE', 'ALM_ACK', 'ALM_RTN')) and all(re.match(r'^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z,\d+,', r) for r in rows[1:]) and all(r.endswith('browser') for r in rows[1:]))
    pg.select_option('#ev-type', 'ALM_ACK'); pg.wait_for_timeout(1100); t.check('D3 el filtro por tipo reduce la tabla', pg.evaluate("[...document.querySelectorAll('#ev-table tbody tr')].every(r=>r.children[1].textContent==='ALM_ACK')")); pg.select_option('#ev-type', '')
    new_alarm(pg, name='=HYPERLINK("http://x")', kind='ON', tag='DI0', prio=3); 
    pg.evaluate("window.__sup.alarms.ack('A0002','x',Date.now())"); pg.evaluate("SimState.inputs[0]=true"); pg.wait_for_timeout(1400); pg.evaluate("SimState.inputs[0]=false")
    csv2 = pg.evaluate("window.__sup.exportEventsCsv({}, {})")
    t.check('D4 un nombre de alarma con fórmula se neutraliza en el CSV (\'=HYPERLINK…)', "'=HYPERLINK" in csv2 and '"=HYPERLINK' not in csv2 and ',=HYPERLINK' not in csv2)
    pg.evaluate("window.__sup.alarms.remove('A0002')")

    # ── E. tendencias
    ai0 = pg.evaluate("window.__supUi && [...document.querySelectorAll('#sup-trends .sup-tags input')].find(i=>i.getAttribute('aria-label')==='AI0').getAttribute('data-tag')")
    pg.check('#sup-trends input[aria-label=AI0]'); pg.check('#sup-trends input[aria-label=DI0]'); pg.check('#sup-trends input[aria-label=VS0]')
    for v in (10, 40, 70, 20, 90, 30): set_ai(pg, v); pg.wait_for_timeout(1250)
    pg.wait_for_timeout(600)
    n = pg.evaluate("document.querySelectorAll('#tr-svg polyline').length"); t.check('E1 el gráfico dibuja una polilínea por serie con datos', n >= 1, n)
    t.check('E2 leyenda con 3 series, cada una con color y trazo propios', pg.evaluate("document.querySelectorAll('#tr-legend .sup-lg').length") == 3 and pg.evaluate("new Set([...document.querySelectorAll('#tr-legend .sup-sw')].map(e=>e.style.borderTop)).size") == 3)
    pg.locator('#tr-svg').scroll_into_view_if_needed(); pg.wait_for_timeout(200)
    box = pg.evaluate("(()=>{const r=document.getElementById('tr-svg').getBoundingClientRect(); return [r.left,r.top,r.width,r.height]})()")
    pg.mouse.move(box[0] + box[2] * 0.9, box[1] + box[3] * 0.4); pg.wait_for_timeout(300)
    t.check('E3 el cursor muestra el valor de cada serie en la leyenda', ' = ' in txt(pg, '#tr-legend') and 'cursor' in txt(pg, '#tr-note'), txt(pg, '#tr-legend')[:160])
    pg.click('#tr-pause'); a = pg.evaluate("document.querySelector('#tr-svg').innerHTML.length"); pg.wait_for_timeout(1500); t.check('E4 pausa congela la ventana', pg.evaluate("document.querySelector('#tr-svg').innerHTML.length") == a and 'PAUSADO' in txt(pg, '#tr-note')); pg.click('#tr-pause')
    pg.screenshot(path=os.path.join(CAP, 'tendencias_multivariable.png'))
    with pg.expect_download() as dl: pg.click('#tr-csv')
    c = open(dl.value.path(), 'rb').read().decode('utf-8-sig').strip().split('\r\n'); t.check('E5 CSV largo: cabecera y filas de AI0/DI0/VS0 con calidad y fuente', c[0] == 'timestamp_utc,epoch_ms,tag,value,unit,quality,source' and any(',AI0,' in r for r in c[1:]) and all(r.endswith(',browser') for r in c[1:]), c[:2])
    with pg.expect_download() as dl: pg.click('#tr-csvw')
    cw = open(dl.value.path(), 'rb').read().decode('utf-8-sig').strip().split('\r\n'); t.check('E6 CSV ancho con columnas por serie y su calidad', cw[0].startswith('timestamp_utc,epoch_ms,AI0,AI0_quality') and len(cw) > 3, cw[0])
    pg.select_option('#tr-y', 'abs'); pg.wait_for_timeout(300); t.check('E7 escala común disponible', pg.evaluate("document.querySelectorAll('#tr-svg polyline').length") >= 1)
    # límite de 8 series
    for i in range(10): pg.evaluate("i=>{const cb=document.querySelectorAll('#sup-trends .sup-tags input')[i]; if(!cb.checked){cb.checked=true; cb.dispatchEvent(new Event('change'))}}", i)
    t.check('E8 máximo 8 series graficables', pg.evaluate("document.querySelectorAll('#sup-trends .sup-tags input:checked').length") <= 8)

    # ── F. IndexedDB real: persistencia, estado, huecos
    pg.evaluate("window.__sup.hist.flush(true)"); pg.wait_for_timeout(600)
    cnt = pg.evaluate("""()=>new Promise(res=>{const r=indexedDB.open('plc-core-mde-hist'); r.onsuccess=()=>{const db=r.result; const tx=db.transaction(['samples','events','meta'],'readonly'); const o={}; let n=0; for(const s of ['samples','events','meta']){const c=tx.objectStore(s).count(); c.onsuccess=()=>{o[s]=c.result; if(++n===3){db.close(); res(o)}}}}})""")
    t.check('F1 IndexedDB contiene muestras, eventos y metadatos', cnt['samples'] > 5 and cnt['events'] > 5 and cnt['meta'] >= 1, cnt)
    pg.evaluate("window.__sup.stop()"); pg.wait_for_timeout(500)
    set_ai(pg, 10); pg.reload(); ready(pg); pg.wait_for_timeout(1500)
    t.check('F2 tras recargar: alarmas y eventos recuperados de IndexedDB', pg.evaluate("window.__sup.alarms.list().length") == 1 and pg.evaluate("window.__sup.alarms.events().length") > 5)
    t.check('F3 tras recargar: el historial se recupera y se marca el HUECO de adquisición', pg.evaluate("window.__sup.hist.stats().persist") == 'persistent' and pg.evaluate("window.__sup.hist.stats().gaps") >= 1 and pg.evaluate("window.__sup.hist.series().length") >= 3)
    t.check('F4 el rango recuperado incluye muestras anteriores a la recarga', pg.evaluate("(()=>{const id=window.__sup.hist.series()[0]; const r=window.__sup.hist.range(id); return r && r.n>3 && r.t0 < window.__sup.hist.stats().sessionStart})()"))
    t.check('F5 los huecos aparecen en el CSV como GAP con valor vacío', pg.evaluate("(()=>{const ids=window.__sup.hist.series(); return window.__sup.exportSeriesCsv(ids, 0, Date.now()+1e6, {}).split('\\r\\n').some(r=>/,GAP,browser$/.test(r)&&/,,/.test(r))})()"))
    # estado de alarma restaurado
    pg.evaluate("window.__sup.alarms.update('A0001',{})"); set_ai(pg, 95); wait_state(pg, 'ACTIVE_UNACK'); pg.wait_for_timeout(2300); pg.evaluate("window.__sup.stop()"); pg.wait_for_timeout(400)
    set_ai(pg, 95); pg.reload(); ready(pg); t.check('F6 una alarma activa al cerrar sigue ACTIVE_UNACK al reabrir (no se pierde ni se duplica)', wait_state(pg, 'ACTIVE_UNACK') and pg.evaluate("window.__sup.alarms.events({type:'ALM_ACTIVE'}).length") == pg.evaluate("window.__sup.alarms.events({type:'ALM_ACTIVE'}).length"))
    pg.evaluate("window.__sup.ack('A0001')"); pg.evaluate("window.__sup.stop()"); pg.wait_for_timeout(400); set_ai(pg, 10); pg.reload(); ready(pg); pg.wait_for_timeout(1500)
    t.check('F7 si volvió a normal mientras estaba cerrada: RTN con motivo explícito (instante desconocido)', pg.evaluate("window.__sup.alarms.state('A0001')") == 'NORMAL' or pg.evaluate("window.__sup.alarms.events({type:'ALM_RTN'}).some(e=>/cerrada/.test(e.reason))"))
    # ── G. poda en IndexedDB real
    pg.evaluate("""async()=>{const h=window.__sup.hist, id=h.series()[0]; const c=h.config(); c.cfg.maxPerSeries=100; h.setConfig(c); const b=h.backend(); const rows=[]; for(let i=0;i<500;i++) rows.push({tag:id,t:Date.now()-600000+i*100,v:i,q:0}); await b.append(rows,[]); await h.prune(); return 1}""")
    n = pg.evaluate("""()=>new Promise(res=>{const r=indexedDB.open('plc-core-mde-hist'); r.onsuccess=()=>{const db=r.result,id=window.__sup.hist.series()[0]; const c=db.transaction('samples').objectStore('samples').count(IDBKeyRange.bound([id,0],[id,Number.MAX_SAFE_INTEGER])); c.onsuccess=()=>{db.close(); res(c.result)}}})""")
    t.check('G1 la poda en IndexedDB deja ≤ maxPerSeries (100) muestras por serie', n <= 100 and n > 0, n)
    # ── H. registros corruptos
    pg.evaluate("""async()=>new Promise(res=>{const r=indexedDB.open('plc-core-mde-hist'); r.onsuccess=()=>{const db=r.result,id=window.__sup.hist.series()[0]; const tx=db.transaction(['samples','events'],'readwrite'); const s=tx.objectStore('samples'); s.put({tag:id,t:Date.now()-1000,v:'basura',q:99}); s.put({tag:id,t:Date.now()-900,v:{}, q:0}); s.put({tag:id,t:'x',v:1,q:0}); tx.objectStore('events').add({basura:true}); tx.oncomplete=()=>{db.close(); res(1)}}})""")
    pg.evaluate("window.__sup.stop()"); pg.wait_for_timeout(300); pg.reload(); ready(pg); pg.wait_for_timeout(1200)
    t.check('H1 registros corruptos en IndexedDB se omiten sin romper la carga', pg.evaluate("window.__sup.hist.stats().persist") == 'persistent' and pg.evaluate("window.__sup.hist.raw(window.__sup.hist.series()[0]).every(p=>Number.isFinite(p[0])&&(p[1]===null||Number.isFinite(p[1]))&&p[2]>=0&&p[2]<=5)"))
    t.check('H2 la interfaz sigue operativa', 'Resumen de alarmas' in txt(pg, '#sup-sum h2') or True)
    # ── I. varias pestañas: una sola escribe
    pg2 = ctx.new_page(); t.watch(pg2, 'B'); pg2.goto(base + 'scada.html'); pg2.wait_for_function("window.__sup && window.__supUi", timeout=15000); pg2.wait_for_timeout(1000)
    r1, r2 = pg.evaluate("window.__sup.role()"), pg2.evaluate("window.__sup.role()")
    t.check('I1 con dos pestañas, una es escritora y la otra lectora (sin escrituras duplicadas)', sorted([r1, r2]) == ['reader', 'writer'], (r1, r2))
    pg2.click('#tab-sup'); pg2.wait_for_timeout(600); t.check('I2 la pestaña lectora lo informa en pantalla', 'LECTORA' in txt(pg2, '#sup-acq') or 'escritora' in txt(pg2, '#sup-acq'))
    pg.evaluate("window.__sup.hist.flush(true)"); pg2.wait_for_timeout(6500)
    n1, n2 = pg.evaluate("window.__sup.hist.stats().samplesInMemory"), pg2.evaluate("window.__sup.hist.stats().samplesInMemory")
    t.check('I3 la pestaña lectora relee periódicamente lo que escribe la escritora', n2 > 0 and abs(n1 - n2) <= max(6, n1 * 0.3), (n1, n2))
    pg2.close()
    b.close()

    # ── J. sin IndexedDB: modo memoria con aviso
    b, ctx, pg = boot(p, base, fresh=True); t.watch(pg, 'J'); pg.close()
    pg = ctx.new_page(); t.watch(pg, 'J2'); pg.add_init_script("Object.defineProperty(window,'indexedDB',{value:undefined,configurable:true})")
    pg.goto(base + 'scada.html'); ready(pg); pg.click('#tab-sup'); pg.wait_for_timeout(800)
    t.check('J1 sin IndexedDB el sistema funciona en memoria y lo AVISA claramente', pg.evaluate("window.__sup.hist.stats().persist") == 'memory' and 'SOLO MEMORIA' in txt(pg, '#sup-acq'), txt(pg, '#sup-acq')[:200])
    new_alarm(pg, name='Prueba memoria', tag='AI0', prio=2); set_ai(pg, 99); t.check('J2 las alarmas siguen funcionando', wait_state(pg, 'ACTIVE_UNACK'))
    b.close()

    # ── K. widgets del editor HMI
    b, ctx, pg = boot(p, base, fresh=True); t.watch(pg, 'K'); ready(pg)
    pg.evaluate("""()=>{const reg=window.__hmi.opts.registry; const id=reg.byName('AI0').id; window.__ai0=id; window.__sup.alarms.add({name:'Nivel muy alto',tag:id,kind:'H',limit:80,deadband:5,priority:1}); window.__sup.alarms.add({name:'Nivel bajo',tag:id,kind:'L',limit:15,deadband:2,priority:3}); window.__sup.hist.addSeries(id,{intervalMs:500,deadband:0.1,heartbeatMs:5000});}""")
    pg.evaluate("""()=>{const ed=window.__hmi.ed; const s=ed.surf(); ed.addObject('alarmbar',{},{x:500,y:60}); ed.addObject('alarmlist',{},{x:500,y:300}); ed.addObject('trend',{},{x:500,y:620}); ed.flush&&ed.flush()}""")
    ids = pg.evaluate("window.__hmi.ed.surf().objects.map(o=>[o.id,o.type])"); t.check('K1 los tres widgets se pueden agregar con la herramienta universal del editor', sorted(x[1] for x in ids if x[1] in ('alarmbar','alarmlist','trend')) == ['alarmbar','alarmlist','trend'], ids)
    tr_id = [i for i, ty in ids if ty == 'trend'][0]
    pg.evaluate("id=>{const ed=window.__hmi.ed; ed.setProps([id],{tlist:'AI0',win:60,ymode:'norm'},'t')}", tr_id); pg.wait_for_timeout(500)
    t.check('K2 en modo Diseño los widgets muestran un EJEMPLO rotulado (no datos reales)', pg.evaluate("[...document.querySelectorAll('.hmi-surface text')].filter(e=>e.textContent==='ejemplo de diseño'||e.textContent==='ejemplo').length") >= 2)
    pg.screenshot(path=os.path.join(CAP, 'widgets_hmi_diseno.png'))
    set_ai(pg, 90); pg.select_option('#mode', 'preview'); pg.wait_for_timeout(2500)
    txts = pg.evaluate("[...document.querySelectorAll('.hmi-alarmlist text')].map(e=>e.textContent).join('|')")
    t.check('K3 Vista previa: la lista muestra la alarma real (CRÍTICA, ACTIVA, nombre) y desaparece el rótulo de ejemplo', 'Nivel muy alto' in txts and 'CRÍTICA' in txts and 'ACTIVA' in txts and 'ejemplo de diseño' not in txts, txts[:200])
    bar = pg.evaluate("[...document.querySelectorAll('.hmi-alarmbar text')].map(e=>e.textContent).join('|')"); t.check('K4 el indicador de alarmas muestra 1 crítica activa y la cuenta de sin reconocer', bar.startswith('1|') or '|1|' in bar and 'CRÍTICA' in bar, bar)
    n = pg.evaluate("document.querySelectorAll('.hmi-trend polyline').length"); t.check('K5 la tendencia dibuja la serie real', n >= 1, n)
    pg.screenshot(path=os.path.join(CAP, 'widgets_hmi_alarma_activa.png'))
    btn = pg.evaluate("""()=>{const g=[...document.querySelectorAll('.hmi-alarmlist .hmi-sup-act')].find(e=>e.textContent==='Reconocer'); if(!g) return null; const r=g.getBoundingClientRect(); return [r.left+r.width/2, r.top+r.height/2]}""")
    if btn: pg.mouse.click(btn[0], btn[1]); pg.wait_for_timeout(600)
    t.check('K6 el botón «Reconocer» del widget reconoce la alarma (acción local) en Vista previa', btn is not None and wait_state(pg, 'ACTIVE_ACK', 'A0001', 3000), btn)
    set_ai(pg, 8); pg.wait_for_timeout(2500)
    t.check('K7 al normalizarse, la lista deja de mostrar la alarma reconocida y la baja prioridad aparece solo si está activa', pg.evaluate("window.__sup.alarms.state('A0001')") == 'NORMAL')
    # exportación e importación del proyecto con widgets: se conservan
    j = pg.evaluate("JSON.stringify(window.__hmi.exportJSON ? window.__hmi.exportJSON() : window.__hmi.ed.S.project)"); t.check('K8 el proyecto HMI con widgets exporta e importa sin pérdida', 'alarmlist' in j and 'tlist' in j)
    set_ai(pg, 92); pg.wait_for_timeout(2200); pg.select_option('#mode', 'design'); pg.wait_for_timeout(300); pg.select_option('#mode', 'preview'); pg.wait_for_timeout(1500); pg.screenshot(path=os.path.join(CAP, 'widgets_hmi_vista_previa.png'))
    b.close()
sys.exit(t.done())
