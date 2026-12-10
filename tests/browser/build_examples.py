#!/usr/bin/env python3
"""E9.2 — Construye las pantallas de ejemplo CON EL PROPIO EDITOR (API del editor + gestos reales en el navegador),
las exporta a examples/hmi/*.hmi.json, genera js/hmi/hmi_examples.js y toma capturas reales (claro/oscuro).
Uso: python3 tests/browser/build_examples.py [dir_capturas]"""
import sys, os, json
sys.path.insert(0, os.path.dirname(__file__))
from hmi_common import *
OUT = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'docs', 'capturas_E9_2'))
EXD = os.path.join(ROOT, 'examples', 'hmi'); os.makedirs(OUT, exist_ok=True); os.makedirs(EXD, exist_ok=True)
srv, BASE = serve(); t = T('E9.2 — construcción de ejemplos con el editor'); C = t.check
JS_NEW = "(name)=>{const ed=__hmi.ed, M=window.HmiModel; const p=M.newProject(); ed.setProject(p,true); ed.setScreenProps({name:name}); return true;}"
DEFS = {'rect': (160, 90), 'ellipse': (120, 120), 'line': (160, 0), 'text': (160, 32), 'display': (150, 64), 'bar': (96, 220), 'gauge': (200, 170), 'lamp': (56, 56), 'button': (140, 52), 'switch': (90, 44), 'slider': (240, 56), 'input': (170, 56)}
def add(pg, typ, props, x, y):
    """x,y = esquina superior izquierda; el editor coloca por el centro."""
    w = props.get('w', DEFS[typ][0]); h = props.get('h', DEFS[typ][1])
    return pg.evaluate("([t,p,x,y])=>{const o=__hmi.ed.addObject(t,p,{x:x,y:y}); return o&&o.id||o}", [typ, props, x + w / 2.0, y + h / 2.0])
def bindobj(pg, oid, binds): pg.evaluate("([id,b])=>{__hmi.ed.setProps([id],{bind:b},'bind'); __hmi.ed.flush();}", [oid, binds])
def starter(pg, name, x, y, params, w=None):
    pg.click('.hmi-tab[data-tab="obj"]'); pg.click('.hmi-pi:has-text("%s")' % name); pg.wait_for_timeout(200)
    pg.evaluate("([x,y,p,w])=>{const ed=__hmi.ed, o=ed.selObjs()[0]; const patch={x:x,y:y,params:Object.assign({},o.params||{},p)}; if(w){patch.w=w[0];patch.h=w[1];} ed.setProps([o.id],patch,'inst'); ed.flush();}", [x, y, params, w])
def label(pg, text, x, y, fs=20, bold=True, w=300): return add(pg, 'text', {'text': text, 'fs': fs, 'fw': 'bold' if bold else 'normal', 'w': w, 'h': fs + 12, 'ta': 'start'}, x, y)
def title(pg, text, sub):
    label(pg, text, 40, 28, 30, True, 700); add(pg, 'text', {'text': sub, 'fs': 16, 'fill': '@muted', 'w': 900, 'h': 28, 'ta': 'start'}, 40, 72)
    add(pg, 'line', {'stroke': '@border', 'sw': 2, 'w': 1200, 'h': 0}, 40, 112)
def B(prop, src, mode, **kw): d = {'prop': prop, 'src': src, 'mode': mode}; d.update(kw); return d
def export(pg, fname):
    txt = pg.evaluate("__hmi.A ? 0 : 0") if False else pg.evaluate("window.__hmi.exportJSON ? window.__hmi.exportJSON() : null")
    return txt
EX = []
with sync_playwright() as p:
    b, ctx, pg = boot(p, BASE, 1440, 860); t.watch(pg)
    # ── 1. Panel de entradas y salidas ───────────────────────────────
    pg.evaluate(JS_NEW, 'Panel de E/S'); title(pg, 'Panel de entradas y salidas', 'Lámparas enlazadas a entradas digitales, interruptores a bits de comando y valores analógicos')
    label(pg, 'Entradas y salidas digitales', 60, 140, 20)
    for i, tg in enumerate(['DI0', 'DI1', 'DO0', 'DO1']):
        x = 60 + i * 150; add(pg, 'lamp', {'tag': tg, 'label': tg, 'w': 60, 'h': 60}, x, 190)
    label(pg, 'Salidas por comando', 60, 300, 20)
    for i in range(4):
        add(pg, 'switch', {'tag': 'V%d' % i, 'label': 'V%d' % i, 'w': 100, 'h': 48}, 60 + i * 150, 350)
    label(pg, 'Valores analógicos', 700, 140, 20)
    add(pg, 'display', {'tag': 'AI0', 'label': 'AI0', 'unit': '%', 'dec': 1, 'w': 180, 'h': 80}, 700, 190)
    add(pg, 'display', {'tag': 'VS0', 'label': 'VS0 (consigna)', 'dec': 0, 'w': 180, 'h': 80}, 900, 190)
    add(pg, 'bar', {'tag': 'AI0', 'min': 0, 'max': 100, 'unit': '%', 'orient': 'h', 'w': 380, 'h': 60}, 700, 300)
    pg.evaluate("__hmi.ed.fit()"); pg.wait_for_timeout(300)
    EX.append(('es', 'Panel de entradas y salidas', 'Lámparas, interruptores, valores y barra: lo básico de cualquier panel.')); pg.evaluate("__hmi.save()")
    EX[-1] += (pg.evaluate("__hmi.exportJSON()"),)
    # ── 2. Depósito, bomba y válvula (componentes reutilizables)
    pg.evaluate(JS_NEW, 'Proceso con depósito'); title(pg, 'Depósito, bomba y válvula', 'Bloques reutilizables con parámetros, tubería animada y consigna')
    starter(pg, 'Depósito con nivel', 620, 160, {'tag1': 'AI0', 'max': 100}, None)
    starter(pg, 'Motor / ventilador', 130, 260, {'tag1': 'DI0'})
    starter(pg, 'Válvula', 420, 400, {'tag1': 'DI1'})
    starter(pg, 'Tubería con flujo', 220, 285, {'tag1': 'DI0'}, (200, 24))
    starter(pg, 'Luz de alarma', 880, 170, {'tag1': 'DO0'})
    label(pg, 'Bomba', 140, 370, 18, True, 100); label(pg, 'Válvula de salida', 380, 460, 18, True, 220); label(pg, 'Alarma nivel alto', 960, 190, 18, True, 240)
    add(pg, 'slider', {'tag': 'VS0', 'min': 0, 'max': 1000, 'label': 'Consigna VS0', 'w': 340, 'h': 60}, 760, 330)
    add(pg, 'switch', {'tag': 'V3', 'label': 'Marcha V3', 'w': 110, 'h': 48}, 760, 430)
    add(pg, 'button', {'label': 'Pulsar para marcha (V4)', 'w': 260, 'h': 52, 'act': [{'ev': 'press', 'do': 'vcmd', 'tag': 'V4', 'op': 'hold'}, {'ev': 'release', 'do': 'vcmd', 'tag': 'V4', 'op': 'hold'}]}, 760, 520)
    pg.evaluate("__hmi.ed.fit()"); pg.wait_for_timeout(300); pg.evaluate("__hmi.save()")
    EX.append(('proceso', 'Depósito, bomba y válvula', 'Bloques reutilizables con parámetros: depósito, motor, válvula y tubería.', pg.evaluate("__hmi.exportJSON()")))
    # ── 3. Consigna y manómetro
    pg.evaluate(JS_NEW, 'Consigna y medición'); title(pg, 'Consigna y medición', 'Indicador de aguja, color por rangos, nivel y escritura de consigna con confirmación')
    add(pg, 'gauge', {'tag': 'AI0', 'min': 0, 'max': 100, 'unit': '%', 'label': 'AI0', 'w': 320, 'h': 270}, 60, 170)
    add(pg, 'bar', {'tag': 'VS0', 'min': 0, 'max': 1000, 'unit': '', 'w': 100, 'h': 300}, 440, 140)
    o = add(pg, 'ellipse', {'w': 90, 'h': 90, 'sw': 4}, 620, 180); bindobj(pg, o, [B('fill', 'AI0', 'steps', rows=[{'k': 0, 'v': '@ok'}, {'k': 60, 'v': '@warn'}, {'k': 85, 'v': '@bad'}], d='@muted')])
    label(pg, 'Estado por rangos', 600, 285, 18, True, 240)
    o = add(pg, 'rect', {'w': 24, 'h': 150, 'fill': '@panel2', 'sw': 2, 'lvlColor': '@accent'}, 790, 150); bindobj(pg, o, [B('lvl', 'AI0', 'linear', i0=0, i1=100, o0=0, o1=1)])
    o = add(pg, 'text', {'text': '0', 'fs': 28, 'fw': 'bold', 'font': 'mono', 'w': 200, 'h': 44, 'ta': 'start'}, 840, 190); bindobj(pg, o, [B('text', 'fmt(AI0, 1) + " %"', 'direct')])
    add(pg, 'slider', {'tag': 'VS0', 'min': 0, 'max': 1000, 'label': 'Consigna VS0', 'w': 420, 'h': 60}, 620, 360)
    add(pg, 'input', {'tag': 'VS1', 'min': 0, 'max': 1000, 'label': 'Consigna VS1', 'w': 200, 'h': 60}, 620, 450)
    add(pg, 'display', {'tag': 'VS0', 'label': 'VS0 leído', 'dec': 0, 'w': 180, 'h': 70}, 860, 450)
    pg.evaluate("__hmi.ed.fit()"); pg.wait_for_timeout(300); pg.evaluate("__hmi.save()")
    EX.append(('consigna', 'Consigna y medición', 'Aguja, rangos de color, relleno proporcional, texto dinámico y consigna.', pg.evaluate("__hmi.exportJSON()")))
    # ── 4. Componente propio
    pg.evaluate(JS_NEW, 'Componente propio'); title(pg, 'Componente propio con parámetros', 'Un indicador creado por el usuario y usado cuatro veces con TAGs distintos')
    add(pg, 'rect', {'w': 230, 'h': 70, 'rx': 10, 'sw': 3, 'fill': '@panel2'}, 100, 200)
    add(pg, 'ellipse', {'w': 34, 'h': 34, 'sw': 2}, 118, 218); add(pg, 'text', {'text': 'Equipo', 'fs': 20, 'fw': 'bold', 'w': 150, 'h': 32, 'ta': 'start'}, 170, 218)
    ids = pg.evaluate("__hmi.ed.surf().objects.map(o=>o.id)")
    pg.evaluate("([i])=>{__hmi.ed.setProps([i[1]],{bind:[{prop:'fill',src:'DI0',mode:'bool',t:'@ok',f:'@muted'}]},'b'); __hmi.ed.setProps([i[0]],{bind:[{prop:'stroke',src:'DI0',mode:'bool',t:'@ok',f:'@border'}]},'b'); __hmi.ed.flush(); __hmi.ed.select(__hmi.ed.surf().objects.map(o=>o.id));}", [ids])
    pg.click('button[data-cmd="mkcomp"]'); pg.wait_for_selector('.hmi-modal'); pg.fill('.hmi-modal input[type=text]', 'Indicador de equipo'); pg.click('.hmi-modal button:has-text("Crear")'); pg.wait_for_timeout(300)
    cid = pg.evaluate("__hmi.ed.S.project.components[0].id")
    for i in range(3):
        pg.evaluate("([c,i])=>{__hmi.ed.addComponentInstance(c,{x:100+(i+1)%2*300,y:200+Math.floor((i+1)/2)*110});}", [cid, i])
    objs_ = pg.evaluate("__hmi.ed.surf().objects.map(o=>o.id)")
    for i, tg in enumerate(['DI0', 'DI1', 'DO0', 'DO1']):
        pg.evaluate("([id,tg])=>{__hmi.ed.setProps([id],{params:{tag1:tg}},'p'); __hmi.ed.flush();}", [objs_[i], tg])
    label(pg, 'Cada copia usa su propio TAG; si se edita el componente, cambian todas.', 100, 450, 18, False, 800)
    pg.evaluate("__hmi.ed.fit()"); pg.wait_for_timeout(300); pg.evaluate("__hmi.save()")
    EX.append(('componente', 'Componente propio con parámetros', 'Indicador reutilizable con parámetro de TAG.', pg.evaluate("__hmi.exportJSON()")))
    # ── guardar archivos y generar hmi_examples.js
    lst = []
    for k, n, d, txt in EX:
        pj = json.loads(txt); fn = os.path.join(EXD, 'ejemplo_%s.hmi.json' % k); open(fn, 'w').write(json.dumps(pj, ensure_ascii=False, indent=1)); lst.append({'id': k, 'name': n, 'desc': d, 'project': pj})
    # Los ejemplos dependen unos de otros solo por «ir a pantalla»: cada uno se exporta como proyecto independiente de una pantalla
    js = '/* Generado por tests/browser/build_examples.py a partir de proyectos creados con el editor. No editar a mano. */\nwindow.HmiExamples = ' + json.dumps({'list': lst}, ensure_ascii=False, separators=(',', ':')) + ';\n'
    open(os.path.join(ROOT, 'js', 'hmi', 'hmi_examples.js'), 'w').write(js)
    C('ejemplos exportados: %d archivos .hmi.json' % len(lst), len(lst) == 4 and all(os.path.getsize(os.path.join(EXD, f)) > 500 for f in os.listdir(EXD)))
    b.close()
sys.exit(t.done())
