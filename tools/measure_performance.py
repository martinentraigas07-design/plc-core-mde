#!/usr/bin/env python3
"""E9.6 §8 — Mediciones de rendimiento del SIMULADOR (Chromium real) con cada ejemplo integral. NO mide el ESP32.
Salida: JSON en stdout y en docs/capturas_E9_6/rendimiento.json. Uso: python3 tools/measure_performance.py [throttle=1]"""
import sys, os, json, time, platform
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
sys.path.insert(0, os.path.join(ROOT, 'tests', 'browser'))
from hmi_common import *
EX = ['tanque', 'porton', 'cinta', 'semaforo', 'maquina']
THR = float(sys.argv[1]) if len(sys.argv) > 1 else 1.0
srv, base = serve(); R = {'throttle': THR, 'ejemplos': {}}
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox', '--enable-precise-memory-info']); ctx = b.new_context(viewport={'width': 1366, 'height': 900}); pg = ctx.new_page()
    if THR != 1.0:
        cdp = ctx.new_cdp_session(pg); cdp.send('Emulation.setCPUThrottlingRate', {'rate': THR})
    pg.goto(base + 'simulador.html?p=scada.html'); pg.wait_for_function("window.__PLC_SHELL && !document.getElementById('frame').hidden", timeout=20000); pg.wait_for_timeout(1500)
    fr = lambda: [f for f in pg.frames if f.url.split('?')[0].endswith('/scada.html')][0]
    f = fr(); f.wait_for_function("window.__hmi && window.__sup", timeout=15000); f.click('#tab-proj'); f.wait_for_function("window.__projUi", timeout=8000)
    R['navegador'] = b.version; R['equipo'] = {'cpu': [l.split(':')[1].strip() for l in open('/proc/cpuinfo') if l.startswith('model name')][0], 'nucleos': os.cpu_count(), 'ram_MB': int(open('/proc/meminfo').readline().split()[1]) // 1024, 'so': platform.platform()}
    for n in EX:
        f = fr(); f.click('#pj-ex-' + n); pg.wait_for_timeout(500)
        if f.query_selector('#pj-conf:not([hidden])'): f.click('#pj-ok')
        f.wait_for_selector('#pj-secs'); f.click('#pj-apply'); f.wait_for_selector('#pj-conf:not([hidden])'); f.click('#pj-ok'); pg.wait_for_timeout(400)
        f.click('#pj-tosim'); f.wait_for_selector('#pj-conf:not([hidden])'); f.click('#pj-ok'); pg.wait_for_timeout(400)
        pg.evaluate("ScadaSim.CFG.COMMANDS_ENABLED = true; __PLC_SHELL.plcRun(); __simProcessEngine.start()")
        pg.evaluate("(function(){var a=ScadaSim.arm('0000',Math.floor(performance.now())); window.__tok=a.tok; ScadaSim.set(a.tok,1,0,1,0,Math.floor(performance.now())); window.__lease=setInterval(function(){ScadaSim.renew(window.__tok,Math.floor(performance.now()))},3000);})(); 0")
        E = {'velocidades': {}}
        for sp in (1, 10, 100):
            pg.evaluate("__PLC_SHELL.clock.setSpeed(%d)" % sp); pg.wait_for_timeout(1500)
            s0 = json.loads(pg.evaluate("JSON.stringify(__PLC_SHELL.clock.stats())")); pg.wait_for_timeout(4000); s = json.loads(pg.evaluate("JSON.stringify(__PLC_SHELL.clock.stats())"))
            E['velocidades'][str(sp)] = {'efectiva': round(s['effectiveSpeed'], 2), 'ciclo_medio_ms': round(s['avgCycleMs'], 3), 'peor_tick_ms': round(s['worstTickMs'], 2), 'descartados': s['dropped'] - s0['dropped']}
        # costo de scan + modelo + diagnóstico en una ráfaga controlada (1000 pasos)
        E['modelo_1000_pasos_afterScan_ms'] = pg.evaluate("(function(){ __PLC_SHELL.clock.setSpeed(1); var e=__simProcessEngine; var t=performance.now(); for(var i=0;i<1000;i++) e.afterScan(); return Math.round((performance.now()-t)*100)/100; })()")
        E['diag'] = f.evaluate("JSON.stringify(__sup.diag.stats())"); E['diag'] = json.loads(E['diag'])
        E['hist'] = json.loads(f.evaluate("JSON.stringify(__sup.hist.stats())"))
        E['heap_MB'] = round(pg.evaluate("performance.memory ? performance.memory.usedJSHeapSize/1048576 : -1"), 1)
        # respuesta de la interfaz: clic → actualización del DOM
        E['clic_ms'] = f.evaluate("(function(){ var b=document.getElementById('tab-proj'); var t=performance.now(); b.click(); return Math.round((performance.now()-t)*100)/100; })()")
        pg.evaluate("__PLC_SHELL.clock.setSpeed(1); clearInterval(window.__lease); __PLC_SHELL.plcStop(); __simProcessEngine.stop()")
        R['ejemplos'][n] = E; print(n, json.dumps(E)[:300], flush=True)
    # sesión larga: 60 min virtuales a 100× con el último ejemplo (horno)
    pg.evaluate("__PLC_SHELL.plcRun(); __simProcessEngine.start(); __PLC_SHELL.clock.setSpeed(100)")
    h0 = pg.evaluate("performance.memory.usedJSHeapSize/1048576"); v0 = json.loads(pg.evaluate("JSON.stringify(__PLC_SHELL.clock.stats())"))['virtualMs']; t0 = time.time()
    while True:
        v = json.loads(pg.evaluate("JSON.stringify(__PLC_SHELL.clock.stats())"))['virtualMs']
        if v - v0 >= 3600000 or time.time() - t0 > 120: break
        pg.wait_for_timeout(1000)
    st = json.loads(pg.evaluate("JSON.stringify(__PLC_SHELL.clock.stats())"))
    R['sesion_larga'] = {'virtual_min': round((st['virtualMs'] - v0) / 60000, 1), 'real_s': round(time.time() - t0, 1), 'heap_inicio_MB': round(h0, 1), 'heap_fin_MB': round(pg.evaluate("performance.memory.usedJSHeapSize/1048576"), 1), 'efectiva': round(st['effectiveSpeed'], 2), 'errores_numericos': pg.evaluate("__simProcessEngine.status().numericErrors")}
    pg.evaluate("__PLC_SHELL.clock.setSpeed(1); __PLC_SHELL.plcStop(); __simProcessEngine.stop()")
    # IndexedDB: tiempo de una escritura y lectura de 200 registros
    R['indexeddb'] = pg.evaluate("""(async function(){ var n='perf_e9_6_'+Date.now(); var db=await new Promise((ok,ko)=>{var r=indexedDB.open(n,1); r.onupgradeneeded=()=>r.result.createObjectStore('s',{keyPath:'k'}); r.onsuccess=()=>ok(r.result); r.onerror=()=>ko(r.error);});
      var t=performance.now(); await new Promise((ok,ko)=>{var tx=db.transaction('s','readwrite'); var st=tx.objectStore('s'); for(var i=0;i<200;i++) st.put({k:i,v:'x'.repeat(200)}); tx.oncomplete=ok; tx.onerror=()=>ko(tx.error);}); var w=performance.now()-t;
      t=performance.now(); await new Promise((ok,ko)=>{var tx=db.transaction('s'); var r=tx.objectStore('s').getAll(); r.onsuccess=()=>ok(r.result.length); r.onerror=()=>ko(r.error);}); var rd=performance.now()-t; db.close(); indexedDB.deleteDatabase(n); return {escribir_200_ms: Math.round(w*10)/10, leer_200_ms: Math.round(rd*10)/10}; })()""")
    b.close()
out = os.path.join(ROOT, 'docs', 'capturas_E9_6', 'rendimiento%s.json' % ('' if THR == 1.0 else '_cpu%gx' % THR))
json.dump(R, open(out, 'w'), indent=1, ensure_ascii=False); print('listo', out)
