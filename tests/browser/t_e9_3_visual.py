#!/usr/bin/env python3
"""E9.3 — Visual en Chromium REAL (tema oscuro y claro): pestaña «Alarmas y tendencias» (alarmas, eventos, tendencia, historial) y widgets HMI en
Diseño y Vista previa. Comprueba legibilidad básica (sin texto desbordado de su caja, sin errores JS) y guarda capturas. Uso: python3 t_e9_3_visual.py [dir_capturas]
Además escribe el ejemplo examples/supervision/ejemplo_supervision.hmi.json (si EXAMPLES=1). Fuente de datos: simulador (no es el ESP32)."""
import sys, os, json
sys.path.insert(0, os.path.dirname(__file__))
from hmi_common import *
OUT = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'docs', 'capturas_E9_3')); os.makedirs(OUT, exist_ok=True)
srv, base = serve(); t = T('E9.3 visual (Chromium real, claro/oscuro)'); C = t.check
def ai(pg, pct): pg.evaluate("p=>{SimState.analog[0]=Math.round(4095*p/100)}", pct)
SETUP = """()=>{const reg=window.__hmi.opts.registry; const id=reg.byName('AI0').id; const s=window.__sup;
  s.alarms.add({name:'Nivel muy alto',tag:id,kind:'HH',limit:90,deadband:3,priority:1,msg:'Desborde inminente'}); s.alarms.add({name:'Nivel alto',tag:id,kind:'H',limit:75,deadband:3,priority:2,msg:'Nivel alto'}); s.alarms.add({name:'Nivel bajo',tag:id,kind:'L',limit:15,deadband:2,priority:3,msg:'Nivel bajo'});
  s.hist.addSeries(id,{intervalMs:500,deadband:0.2,heartbeatMs:5000}); const di=reg.byName('DI0'); if(di) s.hist.addSeries(di.id,{intervalMs:500,deadband:0,heartbeatMs:5000});
  const ed=window.__hmi.ed; ed.addObject('text',{text:'Supervisión del depósito'},{x:420,y:36}); ed.addObject('alarmbar',{},{x:420,y:100}); ed.addObject('alarmlist',{},{x:390,y:320}); ed.addObject('trend',{tlist:'AI0,DI0',win:120},{x:1000,y:320}); ed.flush&&ed.flush();}"""
def overflow(pg): return pg.evaluate("""()=>{const bad=[]; document.querySelectorAll('#pg-sup button, #pg-sup th, #hdr button, .grp span').forEach(e=>{if(e.offsetWidth&&e.scrollWidth>e.clientWidth+2) bad.push((e.id||e.textContent||'').slice(0,30))}); return bad}""")
with sync_playwright() as p:
    for theme in ('dark', 'light'):
        b, ctx, pg = boot(p, base, 1440, 860, theme=theme); t.watch(pg, theme)
        pg.wait_for_function("window.__sup && window.__supUi", timeout=15000); pg.evaluate(SETUP); ai(pg, 40); pg.wait_for_timeout(2000)
        for v in (30, 55, 80, 95, 60): ai(pg, v); pg.wait_for_timeout(900)
        pg.screenshot(path=os.path.join(OUT, 'encabezado_alarma_%s.png' % theme), clip={'x': 0, 'y': 0, 'width': 1440, 'height': 110})
        C('%s: indicador global de alarmas visible y con cuenta' % theme, pg.evaluate("document.getElementById('alb').textContent.trim().length>0 && document.getElementById('alb').offsetWidth>0"), pg.evaluate("document.getElementById('alb').textContent"))
        pg.click('#tab-sup'); pg.wait_for_timeout(700); pg.screenshot(path=os.path.join(OUT, 'pestana_alarmas_%s.png' % theme), full_page=True)
        C('%s: pestaña de supervisión sin botones/encabezados con texto cortado' % theme, overflow(pg) == [], overflow(pg))
        pg.evaluate("[...document.querySelectorAll('#pg-sup label')].filter(l=>['AI0','DI0'].includes(l.textContent.trim())).forEach(l=>{const c=l.querySelector('input'); if(c&&!c.checked) c.click()})"); pg.wait_for_timeout(1500)
        pg.evaluate("document.querySelector('#tr-svg')&&document.querySelector('#tr-svg').scrollIntoView()"); pg.wait_for_timeout(300); pg.screenshot(path=os.path.join(OUT, 'tendencia_%s.png' % theme))
        C('%s: la tendencia dibuja líneas y leyenda' % theme, pg.evaluate("document.querySelectorAll('#tr-svg polyline').length")>=1 and pg.evaluate("document.querySelectorAll('#tr-legend *').length")>=2)
        # HMI: diseño y vista previa
        pg.click('#tab-hmi') if pg.evaluate("!!document.getElementById('tab-hmi')") else None; pg.wait_for_timeout(500)
        pg.screenshot(path=os.path.join(OUT, 'hmi_widgets_diseno_%s.png' % theme))
        C('%s: en Diseño los widgets llevan el rótulo de ejemplo' % theme, 'ejemplo de diseño' in pg.evaluate("document.querySelector('.hmi-content').textContent"))
        pg.select_option('#mode', 'preview'); pg.wait_for_timeout(1800); ai(pg, 95); pg.wait_for_timeout(2300)
        pg.screenshot(path=os.path.join(OUT, 'hmi_widgets_vista_%s.png' % theme)); C('%s: Vista previa con datos reales y sin rótulo de ejemplo' % theme, 'ejemplo de diseño' not in pg.evaluate("document.querySelector('.hmi-content').textContent"))
        if theme == 'dark' and os.environ.get('EXAMPLES') == '1':
            pg.select_option('#mode', 'design'); pg.wait_for_timeout(300)
            j = pg.evaluate("JSON.stringify(window.__hmi.exportJSON ? window.__hmi.exportJSON() : window.__hmi.ed.S.project)"); open(os.path.join(ROOT, 'examples', 'supervision', 'ejemplo_supervision.hmi.json'), 'w').write(json.dumps((lambda o: json.loads(o) if isinstance(o, str) else o)(json.loads(j)), ensure_ascii=False, indent=1) + '\n')
            open(os.path.join(ROOT, 'examples', 'supervision', 'ejemplo_supervision.alarmas.json'), 'w').write(json.dumps(pg.evaluate("window.__sup.exportConfig()"), ensure_ascii=False, indent=1) + '\n')
        b.close()
sys.exit(t.done())
