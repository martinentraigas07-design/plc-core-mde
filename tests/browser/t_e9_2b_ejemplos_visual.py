#!/usr/bin/env python3
"""E9.2-B — Los 8 ejemplos HMI en Chromium REAL, tema oscuro y claro: carga, Vista previa con el simulador (sin objetos inválidos), capturas,
respuesta a entradas reales del simulador y ausencia de avisos de legibilidad. Uso: python3 tests/browser/t_e9_2b_ejemplos_visual.py [dir_capturas]"""
import sys, os, json
sys.path.insert(0, os.path.dirname(__file__))
from hmi_common import *
OUT = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'docs', 'capturas_E9_2B'))
os.makedirs(OUT, exist_ok=True)
srv, BASE = serve(); t = T('E9.2-B — ejemplos HMI (Chromium real, claro/oscuro)'); C = t.check
KEYS = [('es', 'Panel de entradas y salidas'), ('proceso', 'Depósito, bomba y válvula'), ('consigna', 'Consigna y medición'), ('componente', 'Componente propio con parámetros'),
        ('tanque', 'Tanque con bomba y válvulas'), ('porton', 'Portón corredizo automático'), ('cinta', 'Cinta transportadora'), ('semaforo', 'Semáforo e intersección')]
def mode(pg, m): pg.click('button[data-mode="%s"]' % m); pg.wait_for_timeout(500)
def load(pg, key):
    ok = pg.evaluate("(k)=>{const e=HmiExamples.list.find(x=>x.id===k); if(!e) return false; const r=HmiModel.sanitizeProject(JSON.parse(JSON.stringify(e.project))); if(!r.ok||r.errors.length) return false; __hmi.ed.setProject(r.project,true); return true;}", key); pg.wait_for_timeout(350); return ok
def blank(pg): return pg.evaluate("(()=>{const c=document.querySelector('.hmi-content'); return !!c && c.querySelectorAll('*').length>10;})()")
with sync_playwright() as p:
    for theme in ('dark', 'light'):
        b, ctx, pg = boot(p, BASE, 1440, 860, theme=theme); t.watch(pg, theme)
        for key, name in KEYS:
            C('%s/%s: carga y sanea sin errores' % (theme, key), load(pg, key))
            C('%s/%s: sin avisos de legibilidad (texto ≥ 10 px, contraste ≥ 3:1)' % (theme, key), S(pg, "ed.labelIssues().length") == 0, S(pg, "ed.labelIssues()"))
            C('%s/%s: el lienzo dibuja contenido' % (theme, key), blank(pg)); pg.screenshot(path=os.path.join(OUT, 'ejemplo_%s_diseno_%s.png' % (key, theme)))
            pg.evaluate("SimState.plcMode = PLC_MODE.RUN"); mode(pg, 'preview'); pg.evaluate("SimState.inputs[0]=true; SimState.inputs[1]=false; SimState.analog[0]=3300"); pg.wait_for_timeout(1100)
            q = pg.evaluate("__hmi.ed.renderer.quality()")
            C('%s/%s: Vista previa con el simulador (%d objetos): sin datos inválidos' % (theme, key, q['total']), q['invalid'] == 0, q)
            pg.screenshot(path=os.path.join(OUT, 'ejemplo_%s_vista_%s.png' % (key, theme))); mode(pg, 'design')
        # comportamientos con entradas reales del simulador
        load(pg, 'tanque'); pg.evaluate("SimState.plcMode = PLC_MODE.RUN"); mode(pg, 'preview'); pg.evaluate("SimState.analog[0]=4095"); pg.wait_for_timeout(1000)
        lv = pg.evaluate("(()=>{let r=__hmi.ed.renderer.tops().find(r=>r.o.name==='Tanque'); return [r.p.lvl, r.p.lvlColor]})()"); C('%s/tanque: AI0 al máximo llena el tanque y lo pone en rojo' % theme, lv[0] > 0.97 and lv[1] == '@bad', lv)
        pg.evaluate("SimState.analog[0]=2048"); pg.wait_for_timeout(1000); lv = pg.evaluate("(()=>{let r=__hmi.ed.renderer.tops().find(r=>r.o.name==='Tanque'); return [r.p.lvl, r.p.lvlColor]})()"); C('%s/tanque: a media escala ≈ 50 %% y azul' % theme, 0.45 < lv[0] < 0.55 and lv[1] == '@info', lv)
        pg.screenshot(path=os.path.join(OUT, 'tanque_en_servicio_%s.png' % theme)); mode(pg, 'design')
        load(pg, 'porton'); mode(pg, 'preview'); pg.evaluate("SimState.inputs[0]=true; SimState.inputs[1]=false"); pg.wait_for_timeout(1000)
        tx = pg.evaluate("(()=>{let r=null; (function w(rs){rs.forEach(x=>{if(x.o.type==='text'&&x.p&&/ABIERTO|CERRADO|MOVIMIENTO/.test(x.p.text||''))r=x.p.text; w(x.kids||[])})})(__hmi.ed.renderer.tops()); return r})()"); C('%s/portón: con DI0 activo el estado dice ABIERTO' % theme, tx == 'ABIERTO', tx)
        pg.evaluate("SimState.inputs[0]=false; SimState.inputs[1]=true"); pg.wait_for_timeout(1000)
        tx = pg.evaluate("(()=>{let r=null; (function w(rs){rs.forEach(x=>{if(x.o.type==='text'&&x.p&&/ABIERTO|CERRADO|MOVIMIENTO/.test(x.p.text||''))r=x.p.text; w(x.kids||[])})})(__hmi.ed.renderer.tops()); return r})()"); C('%s/portón: con DI1 activo dice CERRADO' % theme, tx == 'CERRADO', tx); mode(pg, 'design')
        load(pg, 'semaforo'); mode(pg, 'preview'); pg.evaluate("SimState.inputs[0]=true"); pg.wait_for_timeout(900); C('%s/semáforo: la vista previa no muestra falsas alarmas' % theme, pg.evaluate("__hmi.ed.renderer.quality().invalid") == 0); mode(pg, 'design')
        # tarjeta de ejemplos de la interfaz
        pg.click('button[data-cmd="project"]'); pg.click('.hmi-mi:has-text("Ejemplos")'); pg.wait_for_selector('.hmi-ex'); n = pg.locator('.hmi-ex').count(); C('%s: el diálogo «Ejemplos…» lista los 8' % theme, n == 8, n)
        pg.screenshot(path=os.path.join(OUT, 'dialogo_ejemplos_%s.png' % theme)); pg.keyboard.press('Escape'); b.close()
sys.exit(t.done())
