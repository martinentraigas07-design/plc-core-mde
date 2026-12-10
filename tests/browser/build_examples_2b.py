#!/usr/bin/env python3
"""E9.2-B — Ejemplos HMI profesionales construidos CON LAS HERRAMIENTAS DEL EDITOR (objetos, grupos, enlaces, imán de tuberías con gestos reales).
Genera examples/hmi/ejemplo_{tanque,porton,cinta,semaforo}.hmi.json, REHACE «componente» (el de E9.2 incluía por error el título dentro del componente)
y regenera js/hmi/hmi_examples.js a partir de TODOS los archivos .hmi.json (orden fijo). Las animaciones son ILUSTRATIVAS: toman valores de TAGs;
no simulan física. Uso: python3 tests/browser/build_examples_2b.py [dir_capturas]"""
import sys, os, json
sys.path.insert(0, os.path.dirname(__file__))
from hmi_common import *
OUT = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'docs', 'capturas_E9_2B'))
EXD = os.path.join(ROOT, 'examples', 'hmi'); os.makedirs(OUT, exist_ok=True)
srv, BASE = serve(); t = T('E9.2-B — construcción de ejemplos profesionales con el editor'); C = t.check
ORDER = [('es', 'Panel de entradas y salidas', 'Lámparas, interruptores, valores y barra: lo básico de cualquier panel.'),
         ('proceso', 'Depósito, bomba y válvula', 'Bloques reutilizables con parámetros: depósito, motor, válvula y tubería.'),
         ('consigna', 'Consigna y medición', 'Aguja, rangos de color, relleno proporcional, texto dinámico y consigna.'),
         ('componente', 'Componente propio con parámetros', 'Un indicador creado por el usuario y usado cuatro veces con TAGs distintos.'),
         ('tanque', 'Tanque con bomba y válvulas', 'Tanque con nivel, bomba con rodete giratorio, válvulas y tuberías con flujo. Animación ilustrativa.'),
         ('porton', 'Portón corredizo automático', 'Hoja que se desplaza según la posición (VS0), finales de carrera, baliza y botonera. Animación ilustrativa.'),
         ('cinta', 'Cinta transportadora', 'Cinta con rodillos giratorios, piezas según VS0, sensores y velocidad. Animación ilustrativa.'),
         ('semaforo', 'Semáforo e intersección', 'Dos semáforos y un cruce peatonal que reflejan las salidas DO0–DO3 del PLC. La secuencia la define el programa del PLC.')]
NEW = lambda name: pg.evaluate("(n)=>{const ed=__hmi.ed, M=window.HmiModel; const p=M.newProject(); ed.setProject(p,true); ed.setScreenProps({name:n}); return true;}", name)
DEFS = {'rect': (160, 90), 'ellipse': (120, 120), 'line': (160, 0), 'polyline': (160, 80), 'polygon': (120, 100), 'text': (160, 32), 'display': (150, 64), 'bar': (96, 220), 'gauge': (200, 170), 'lamp': (56, 56), 'button': (140, 52), 'switch': (90, 44), 'slider': (240, 56), 'input': (170, 56)}
def add(typ, props, x, y):
    w = props.get('w', DEFS[typ][0]); h = props.get('h', DEFS[typ][1])
    return pg.evaluate("([t,p,x,y])=>{const o=__hmi.ed.addObject(t,p,{x:x,y:y}); return o&&o.id||o}", [typ, props, x + w / 2.0, y + h / 2.0])
def setp(ids, patch): pg.evaluate("([ids,p])=>{__hmi.ed.setProps(ids,p,'k'+Math.random()); __hmi.ed.flush();}", [ids if isinstance(ids, list) else [ids], patch])
def bind(oid, binds): setp(oid, {'bind': binds})
def B(prop, src, mode, **kw): d = {'prop': prop, 'src': src, 'mode': mode}; d.update(kw); return d
def group(ids, name):
    pg.evaluate("(ids)=>{__hmi.ed.select(ids); __hmi.ed.group();}", ids); gid = pg.evaluate("__hmi.ed.S.sel[0]"); setp(gid, {'name': name}); return gid
def text(s, x, y, fs=18, bold=False, w=300, fill='@text', ta='start'): return add('text', {'text': s, 'fs': fs, 'fw': 'bold' if bold else 'normal', 'w': w, 'h': fs + 12, 'ta': ta, 'fill': fill}, x, y)
def head(title, sub):
    text(title, 40, 28, 30, True, 800); text(sub, 40, 72, 16, False, 1100, '@muted'); add('line', {'stroke': '@border', 'sw': 2, 'w': 1200, 'h': 0}, 40, 112)
def disclaimer(s): text(s, 40, 680, 14, False, 1180, '@muted')
def pipe(points, name, flow_src, color_src):
    """Dibuja una tubería con el editor: clics REALES del ratón (el imán la pega a los puertos) y Enter para terminar."""
    pg.click('button[data-cmd="polyline"]')
    for q in points: pg.mouse.click(*w2c(pg, *q)); pg.wait_for_timeout(40)
    pg.keyboard.press('Enter'); pg.wait_for_timeout(120)
    pid = pg.evaluate("__hmi.ed.S.sel[0]"); setp(pid, {'name': name, 'sw': 12, 'stroke': '@muted'})
    bind(pid, [B('flow', flow_src, 'direct'), B('stroke', color_src, 'bool', t='@info', f='@muted')]); return pid
def valve(x, y, tag, name, rot=0):
    """Válvula simétrica verticalmente (los puertos de los lados quedan en el eje del tubo)."""
    ids = [add('rect', {'w': 40, 'h': 10, 'rx': 4, 'sw': 0, 'fill': '@muted'}, x + 15, y), add('rect', {'w': 8, 'h': 14, 'sw': 0, 'fill': '@muted'}, x + 31, y + 10),
           add('polygon', {'w': 35, 'h': 40, 'pts': [[0, 0], [1, .5], [0, 1]], 'sw': 2, 'stroke': '@border', 'fill': '@muted'}, x, y + 12), add('polygon', {'w': 35, 'h': 40, 'pts': [[1, 0], [0, .5], [1, 1]], 'sw': 2, 'stroke': '@border', 'fill': '@muted'}, x + 35, y + 12),
           add('rect', {'w': 40, 'h': 10, 'rx': 4, 'sw': 0, 'fill': '@border'}, x + 15, y + 54)]
    for i in (2, 3): bind(ids[i], [B('fill', tag, 'bool', t='@ok', f='@muted')])
    g = group(ids, name)
    if rot: setp(g, {'rot': rot})
    return g
def lamp(tag, label, x, y, on='@ok', off='@panel2', w=56, **kw): d = {'tag': tag, 'label': label, 'onColor': on, 'offColor': off, 'w': w, 'h': w}; d.update(kw); return add('lamp', d, x, y)
def sw_(tag, label, x, y, w=130): return add('switch', {'tag': tag, 'label': label, 'w': w, 'h': 48}, x, y)
def btn(label, tag, x, y, w=150, fill='@info'): return add('button', {'label': label, 'w': w, 'h': 52, 'fill': fill, 'act': [{'ev': 'press', 'do': 'vcmd', 'tag': tag, 'op': 'hold'}, {'ev': 'release', 'do': 'vcmd', 'tag': tag, 'op': 'hold'}]}, x, y)
def finish(key):
    pg.evaluate("__hmi.ed.fit()"); pg.wait_for_timeout(300); pg.evaluate("__hmi.save()")
    pj = json.loads(pg.evaluate("__hmi.exportJSON()")); open(os.path.join(EXD, 'ejemplo_%s.hmi.json' % key), 'w').write(json.dumps(pj, ensure_ascii=False, indent=1))
    li = pg.evaluate("__hmi.ed.labelIssues()"); C('%s: sin etiquetas poco legibles (tamaño ≥ 10 px y contraste ≥ 3:1)' % key, not li, li)
    C('%s: sanea sin descartar nada' % key, pg.evaluate("(s)=>{const r=HmiModel.sanitizeProject(JSON.parse(s)); return r.ok && r.errors.length===0}", json.dumps(pj)), '')
    return pj
with sync_playwright() as p:
    b, ctx, pg = boot(p, BASE, 1440, 860); t.watch(pg)
    # ── Tanque con bomba y válvulas
    NEW('Tanque con bomba y válvulas'); head('Tanque con bomba y válvulas', 'Nivel desde AI0; bomba y válvulas desde bits de comando; tuberías con flujo animado (ilustrativo)')
    tank = add('rect', {'name': 'Tanque', 'w': 240, 'h': 320, 'rx': 10, 'sw': 4, 'fill': '@panel2', 'stroke': '@border', 'lvlColor': '@info', 'lvlDir': 'up'}, 560, 200)
    bind(tank, [B('lvl', 'AI0', 'linear', i0=0, i1=100, o0=0, o1=1), B('lvlColor', 'AI0', 'steps', rows=[{'k': 0, 'v': '@info'}, {'k': 75, 'v': '@warn'}, {'k': 90, 'v': '@bad'}], d='@info')])
    for k, (lbl, yy) in enumerate([('100 %', 200), ('50 %', 360), ('0 %', 520)]):
        add('line', {'stroke': '@muted', 'sw': 2, 'w': 14, 'h': 0}, 804, yy); text(lbl, 826, yy - 12, 14, False, 70, '@muted')
    add('display', {'tag': 'AI0', 'label': 'Nivel', 'unit': '%', 'dec': 1, 'w': 200, 'h': 76}, 300, 520)
    body = add('ellipse', {'w': 100, 'h': 100, 'sw': 4, 'fill': '@panel2', 'stroke': '@accent'}, 120, 310); nozzle = add('rect', {'w': 30, 'h': 30, 'sw': 3, 'fill': '@panel2', 'stroke': '@accent'}, 220, 345)
    r1 = add('rect', {'w': 70, 'h': 10, 'rx': 5, 'sw': 0, 'fill': '@accent'}, 135, 355); r2 = add('rect', {'w': 70, 'h': 10, 'rx': 5, 'sw': 0, 'fill': '@accent', 'rot': 90}, 135, 355)
    rod = group([r1, r2], 'Rodete'); bind(rod, [B('spin', 'V0', 'bool', t=240, f=0)]); pump = group([body, nozzle, rod], 'Bomba P1')
    text('Bomba P1', 120, 420, 18, True, 120); lamp('DO1', 'Marcha', 140, 230, '@ok', '@panel2', 60)
    v1 = valve(330, 328, 'V1', 'Válvula de entrada'); text('Válvula de entrada', 290, 410, 16, False, 180, '@text'); v2 = valve(645, 563, 'V2', 'Válvula de salida', 90); text('Válvula de salida', 722, 575, 16, False, 160)
    # Tuberías con el editor (clics reales; el imán las pega a los puertos de cada equipo)
    pg.evaluate("__hmi.ed.select([])"); pg.evaluate("__hmi.ed.fit()"); pg.wait_for_timeout(250)
    ports = pg.evaluate("(ids)=>__hmi.ed.pipePorts().filter(q=>ids.includes(q.id)).map(q=>[q.id,q.kind,Math.round(q.x),Math.round(q.y)])", [pump, v1, tank, v2])
    def port(i, x, y):
        c = [q for q in ports if q[0] == i and q[1] == 'side']; c.sort(key=lambda q: (q[2] - x) ** 2 + (q[3] - y) ** 2); return (c[0][2], c[0][3])
    pe = port(pump, 250, 360); v1l = port(v1, 330, 360); v1r = port(v1, 400, 360); tl = port(tank, 560, 360); tb = port(tank, 680, 520); v2t = port(v2, 680, 545); v2b = port(v2, 680, 615)
    pg.evaluate("__hmi.ed.select([])")
    flow_in = 'if(V0 && V1, 1.5, 0)'; col_in = 'V0 && V1'; flow_out = 'if(V2, 1.5, 0)'
    p1 = pipe([pe, v1l], 'Tubería bomba–válvula', flow_in, col_in); p2 = pipe([v1r, tl], 'Tubería válvula–tanque', flow_in, col_in)
    p3 = pipe([tb, v2t], 'Tubería tanque–válvula', flow_out, 'V2'); p4 = pipe([v2b, (v2b[0], v2b[1] + 40), (940, v2b[1] + 40)], 'Tubería de salida', flow_out, 'V2')
    # las tuberías se mandan al fondo para que los equipos queden por encima de sus extremos
    pg.evaluate("(ids)=>{__hmi.ed.select(ids); __hmi.ed.order('back'); __hmi.ed.select([]);}", [p1, p2, p3, p4])
    ep = pg.evaluate("(ids)=>ids.map(i=>{const o=__hmi.ed.objById(i); return [o.x+o.pts[0][0]*o.w, o.y+o.pts[0][1]*o.h]})", [p1, p2, p3])
    C('tanque: los extremos de las tuberías dibujadas coinciden con los puertos de los equipos (imán real)', all(abs(ep[0][0] - pe[0]) < .01 and abs(ep[0][1] - pe[1]) < .01 for _ in [0]) and abs(ep[1][0] - v1r[0]) < .01 and abs(ep[2][0] - tb[0]) < .01, [ep, pe, v1r, tb])
    text('Mando', 900, 150, 20, True, 200); sw_('V0', 'Bomba', 900, 190); sw_('V1', 'Entrada', 900, 250); sw_('V2', 'Salida', 900, 310)
    add('slider', {'tag': 'VS0', 'min': 0, 'max': 100, 'label': 'Consigna de nivel (%)', 'w': 330, 'h': 64}, 900, 390); lamp('DO0', 'Nivel alto', 900, 480, '@bad', '@panel2', 64)
    text('Alarma de nivel alto (DO0)', 980, 500, 16, False, 250); disclaimer('Animación ilustrativa: el nivel viene de AI0 y el estado de bomba/válvulas de V0–V2; el dibujo no simula la hidráulica.')
    finish('tanque')
    # ── Portón corredizo
    NEW('Portón corredizo automático'); head('Portón corredizo automático', 'Posición de la hoja desde VS0 (0 % cerrado, 100 % abierto); finales de carrera DI0/DI1; baliza DO2')
    add('rect', {'w': 1100, 'h': 8, 'sw': 0, 'fill': '@border'}, 40, 520)
    for i, xx in enumerate([500, 640, 780, 900]): add('rect', {'w': 14, 'h': 220, 'sw': 0, 'fill': '@border'}, xx, 300)
    for yy in (320, 420): add('rect', {'w': 420, 'h': 10, 'sw': 0, 'fill': '@muted'}, 500, yy)
    text('Cerca', 640, 530, 16, False, 120, '@muted')
    add('rect', {'name': 'Poste izquierdo', 'w': 40, 'h': 300, 'sw': 2, 'fill': '@panel2', 'stroke': '@border'}, 60, 228); add('rect', {'name': 'Riel', 'w': 860, 'h': 6, 'sw': 0, 'fill': '@muted'}, 60, 526)
    add('line', {'name': 'Haz fotocélula', 'stroke': '@warn', 'sw': 2, 'dash': 'dash', 'w': 760, 'h': 0}, 108, 470)
    parts = [add('rect', {'w': 400, 'h': 240, 'rx': 6, 'sw': 4, 'fill': '@panel2', 'stroke': '@text'}, 100, 280)]
    for i in range(1, 10): parts.append(add('rect', {'w': 6, 'h': 220, 'sw': 0, 'fill': '@border'}, 100 + i * 40 - 3, 290))
    leaf = group(parts, 'Hoja del portón'); bind(leaf, [B('x', 'VS0', 'linear', i0=0, i1=100, o0=100, o1=500)])
    add('polygon', {'w': 70, 'h': 44, 'pts': [[0, .25], [.6, .25], [.6, 0], [1, .5], [.6, 1], [.6, .75], [0, .75]], 'sw': 2, 'stroke': '@border', 'fill': '@panel2', 'name': 'Flecha abrir'}, 320, 200)
    ar = pg.evaluate("__hmi.ed.surf().objects.filter(o=>o.name==='Flecha abrir')[0].id"); bind(ar, [B('fill', 'DO0', 'bool', t='@ok', f='@panel2')])
    add('polygon', {'w': 70, 'h': 44, 'pts': [[1, .25], [.4, .25], [.4, 0], [0, .5], [.4, 1], [.4, .75], [1, .75]], 'sw': 2, 'stroke': '@border', 'fill': '@panel2', 'name': 'Flecha cerrar'}, 220, 200)
    al = pg.evaluate("__hmi.ed.surf().objects.filter(o=>o.name==='Flecha cerrar')[0].id"); bind(al, [B('fill', 'DO1', 'bool', t='@warn', f='@panel2')])
    text('Abrir', 322, 246, 14, False, 80, '@muted'); text('Cerrar', 218, 246, 14, False, 80, '@muted')
    lamp('DO2', 'Baliza', 430, 190, '@warn', '@panel2', 60); lb = pg.evaluate("__hmi.ed.surf().objects.filter(o=>o.type==='lamp').slice(-1)[0].id"); bind(lb, [B('blink', 'DO2', 'bool', t=2, f=0)])
    text('Panel', 960, 140, 20, True, 200); lamp('DI0', 'Abierto', 960, 180, '@ok', '@panel2', 60); lamp('DI1', 'Cerrado', 1060, 180, '@info', '@panel2', 60); lamp('DO2', 'Baliza', 1160, 180, '@warn', '@panel2', 60)
    est = add('text', {'text': '', 'fs': 22, 'fw': 'bold', 'w': 300, 'h': 36, 'ta': 'start', 'font': 'mono'}, 960, 270); bind(est, [B('text', 'if(DI0, "ABIERTO", if(DI1, "CERRADO", "EN MOVIMIENTO"))', 'direct')])
    add('bar', {'tag': 'VS0', 'min': 0, 'max': 100, 'unit': '%', 'orient': 'h', 'label': 'Apertura', 'w': 300, 'h': 64, 'dec': 0}, 960, 330)
    btn('Abrir', 'V0', 960, 430, 140, '@info'); btn('Cerrar', 'V1', 1110, 430, 140, '@info'); btn('Parar', 'V2', 960, 500, 140, '@bad'); add('slider', {'tag': 'VS0', 'min': 0, 'max': 100, 'label': 'Posición VS0 (prueba)', 'w': 300, 'h': 60}, 960, 580)
    disclaimer('Animación ilustrativa: la hoja se mueve según VS0; el dibujo no simula motor, inercia ni seguridad. Un portón real requiere sus protecciones.')
    finish('porton')
    # ── Cinta transportadora
    NEW('Cinta transportadora'); head('Cinta transportadora', 'Rodillos y banda según DO0; piezas según VS0; sensores DI0/DI1; velocidad AI0')
    add('rect', {'w': 840, 'h': 8, 'sw': 0, 'fill': '@border'}, 40, 560)
    for xx in (220, 740): add('rect', {'w': 18, 'h': 110, 'sw': 0, 'fill': '@muted'}, xx, 440)
    add('rect', {'name': 'Banda', 'w': 640, 'h': 64, 'rx': 32, 'sw': 4, 'fill': '@panel2', 'stroke': '@border'}, 160, 380)
    for k, xx in enumerate((160, 736)):
        circ = add('ellipse', {'w': 64, 'h': 64, 'sw': 4, 'fill': '@panel', 'stroke': '@muted'}, xx, 380); sp = [add('rect', {'w': 44, 'h': 8, 'rx': 4, 'sw': 0, 'fill': '@accent'}, xx + 10, 408), add('rect', {'w': 44, 'h': 8, 'rx': 4, 'sw': 0, 'fill': '@accent', 'rot': 90}, xx + 10, 408)]
        sg = group(sp, 'Radios %d' % (k + 1)); bind(sg, [B('spin', 'DO0', 'bool', t=180, f=0)]); group([circ, sg], 'Rodillo %d' % (k + 1))
    for yy, fl in ((380, 'if(DO0, 1.2, 0)'), (444, 'if(DO0, -1.2, 0)')):
        ln = add('line', {'stroke': '@text', 'sw': 3, 'dash': 'dash', 'w': 576, 'h': 0, 'name': 'Superficie de banda' if yy == 380 else 'Retorno'}, 192, yy); bind(ln, [B('flow', fl, 'direct')])
    for i, off in enumerate((0, 213, 426)):
        bx = add('rect', {'w': 70, 'h': 56, 'rx': 4, 'sw': 3, 'fill': '@warn', 'stroke': '@border', 'name': 'Pieza %d' % (i + 1)}, 200, 322)
        bind(bx, [B('x', '200 + (VS0 * 6 + %d) %% 540' % off, 'direct')])
    add('rect', {'w': 12, 'h': 90, 'sw': 0, 'fill': '@muted'}, 330, 230); add('rect', {'w': 12, 'h': 90, 'sw': 0, 'fill': '@muted'}, 650, 230)
    s1 = add('polygon', {'w': 60, 'h': 70, 'pts': [[.35, 0], [.65, 0], [1, 1], [0, 1]], 'sw': 0, 'fill': '@panel2', 'opacity': .75}, 306, 250); bind(s1, [B('fill', 'DI0', 'bool', t='@ok', f='@panel2')])
    s2 = add('polygon', {'w': 60, 'h': 70, 'pts': [[.35, 0], [.65, 0], [1, 1], [0, 1]], 'sw': 0, 'fill': '@panel2', 'opacity': .75}, 626, 250); bind(s2, [B('fill', 'DI1', 'bool', t='@ok', f='@panel2')])
    text('Sensor de entrada (DI0)', 250, 205, 15, False, 220, '@muted'); text('Sensor de salida (DI1)', 570, 205, 15, False, 220, '@muted')
    add('gauge', {'tag': 'AI0', 'min': 0, 'max': 100, 'unit': '%', 'label': 'Velocidad', 'w': 300, 'h': 230, 'bands': [{'a': 0, 'b': 70, 'c': '@ok'}, {'a': 70, 'b': 90, 'c': '@warn'}, {'a': 90, 'b': 100, 'c': '@bad'}]}, 940, 175)
    lamp('DO0', 'Motor', 940, 430, '@ok', '@panel2', 60); lamp('DO1', 'Atasco', 1040, 430, '@bad', '@panel2', 60); sw_('V0', 'Marcha', 1140, 436, 110)
    add('slider', {'tag': 'VS0', 'min': 0, 'max': 90, 'label': 'Posición de piezas VS0', 'w': 300, 'h': 60}, 940, 520); add('display', {'tag': 'VS1', 'label': 'Piezas contadas (VS1)', 'dec': 0, 'w': 300, 'h': 76}, 940, 592)
    disclaimer('Animación ilustrativa: las piezas se ubican según VS0 y los rodillos giran con DO0; no es una simulación física de la cinta.')
    finish('cinta')
    # ── Semáforo e intersección
    NEW('Semáforo e intersección'); head('Semáforo e intersección', 'Luces según DO0 (rojo), DO1 (amarillo), DO2 (verde); la secuencia la define el programa del PLC')
    add('rect', {'name': 'Calle horizontal', 'w': 880, 'h': 160, 'sw': 0, 'fill': '@panel2'}, 40, 320); add('rect', {'name': 'Calle vertical', 'w': 160, 'h': 560, 'sw': 0, 'fill': '@panel2'}, 420, 130)
    add('line', {'stroke': '@muted', 'sw': 3, 'dash': 'dash', 'w': 380, 'h': 0}, 40, 400); add('line', {'stroke': '@muted', 'sw': 3, 'dash': 'dash', 'w': 380, 'h': 0}, 600, 400)
    cw = [add('rect', {'w': 56, 'h': 12, 'sw': 0, 'fill': '@text', 'opacity': .85}, 350, 330 + i * 26) for i in range(6)]; group(cw, 'Cebra')
    def light(x, y, name, lamps):
        h = add('rect', {'w': 64, 'h': 24 + 60 * len(lamps) + 6 * (len(lamps) - 1), 'rx': 12, 'sw': 3, 'fill': '#0b0f14', 'stroke': '@border'}, x, y); ids = [h]
        for i, (tag, ex, on, off) in enumerate(lamps):
            d = {'w': 44, 'h': 44, 'onColor': on, 'offColor': '#2a3342', 'stroke': '#0b0f14'}
            if tag: d['tag'] = tag
            if ex: d['ex'] = ex
            ids.append(add('lamp', d, x + 10, y + 12 + i * 66))
        return group(ids, name), ids[1:]
    ga, la = light(290, 130, 'Semáforo calle A', [('DO0', '', '@bad', 0), ('DO1', '', '@warn', 0), ('DO2', '', '@ok', 0)])
    bind(la[1], [B('blink', 'V0', 'bool', t=1.5, f=0)])
    gb, lb_ = light(610, 500, 'Semáforo calle B', [('', 'DO2 || DO1', '@bad', 0), ('', 'DO0', '@ok', 0)])
    gp, lp = light(380, 500, 'Semáforo peatonal', [('', 'DO2 || DO1', '@bad', 0), ('', 'DO0', '@ok', 0)])
    text('Calle A', 120, 170, 18, True, 150); text('Calle B', 700, 540, 18, True, 160); text('Peatonal', 250, 560, 16, False, 120, '@muted', 'end')
    text('Estado del ciclo', 960, 140, 20, True, 300)
    est = add('text', {'text': '', 'fs': 30, 'fw': 'bold', 'w': 280, 'h': 44, 'ta': 'start', 'font': 'mono'}, 960, 180); bind(est, [B('text', 'if(DO0, "ROJO", if(DO1, "AMARILLO", if(DO2, "VERDE", "APAGADO")))', 'direct'), B('fill', 'if(DO0, 1, if(DO1, 2, if(DO2, 3, 0)))', 'enum', rows=[{'k': 1, 'v': '@bad'}, {'k': 2, 'v': '@warn'}, {'k': 3, 'v': '@ok'}], d='@muted')])
    add('display', {'tag': 'VS0', 'label': 'Tiempo de fase (s)', 'dec': 0, 'w': 280, 'h': 76}, 960, 250); add('slider', {'tag': 'VS1', 'min': 5, 'max': 60, 'label': 'Duración del verde (s)', 'w': 280, 'h': 64}, 960, 350)
    sw_('V0', 'Intermitente', 960, 450, 170); lamp('DI0', 'Pulsador peatón', 1160, 438, '@info', '@panel2', 64); lamp('DO3', 'Cruce', 960, 530, '@accent', '@panel2', 60)
    disclaimer('Las luces reflejan las salidas DO0–DO3; el dibujo no genera la secuencia ni garantiza seguridad vial. No es un controlador de tránsito.')
    finish('semaforo')
    # ── Componente propio (rehecho: solo el indicador entra al componente)
    NEW('Componente propio'); head('Componente propio con parámetros', 'Un indicador creado por el usuario y usado cuatro veces con TAGs distintos')
    r = add('rect', {'w': 260, 'h': 76, 'rx': 12, 'sw': 3, 'fill': '@panel2', 'stroke': '@border'}, 100, 220); e = add('ellipse', {'w': 36, 'h': 36, 'sw': 2, 'fill': '@panel2', 'stroke': '@muted'}, 120, 240); tx = add('text', {'text': 'Equipo', 'fs': 20, 'fw': 'bold', 'w': 180, 'h': 32, 'ta': 'start'}, 172, 242)
    bind(e, [B('fill', 'DI0', 'bool', t='@ok', f='@panel2')]); bind(r, [B('stroke', 'DI0', 'bool', t='@ok', f='@border')])
    pg.evaluate("(ids)=>__hmi.ed.select(ids)", [r, e, tx]); pg.click('button[data-cmd="mkcomp"]'); pg.wait_for_selector('.hmi-modal'); pg.fill('.hmi-modal input[type=text]', 'Indicador de equipo'); pg.click('.hmi-modal button:has-text("Crear")'); pg.wait_for_timeout(300)
    first = pg.evaluate("__hmi.ed.surf().objects.filter(o=>o.type==='comp')[0].id"); cid = pg.evaluate("__hmi.ed.S.project.components[0].id")
    pos = [(100, 220), (420, 220), (100, 330), (420, 330)]; tags = ['DI0', 'DI1', 'DO0', 'DO1']; nm = ['Bomba 1', 'Bomba 2', 'Ventilador', 'Compresor']
    ids = [first] + [pg.evaluate("([c,x,y])=>__hmi.ed.addComponentInstance(c,{x:x,y:y}).id", [cid, 0, 0]) for _ in range(3)]
    for i, oid in enumerate(ids): setp(oid, {'x': pos[i][0], 'y': pos[i][1], 'params': {'tag1': tags[i]}, 'name': nm[i]})
    text('Cada copia usa su propio TAG; si se edita el componente, cambian todas.', 100, 450, 18, False, 900)
    pj = finish('componente')
    comp = pj['components'][0]; C('componente: el componente contiene SOLO el indicador (3 objetos), no el título', len(comp['objects']) == 3 and comp['w'] < 400, [len(comp['objects']), comp['w'], comp['h']])
    C('componente: 4 instancias dentro de la pantalla y con TAG propio', len([o for o in pj['screens'][0]['objects'] if o['type'] == 'comp']) == 4 and len(set(o['params']['tag1'] for o in pj['screens'][0]['objects'] if o['type'] == 'comp')) == 4)
    # ── regenerar hmi_examples.js
    lst = []
    for k, n, d in ORDER:
        pj = json.load(open(os.path.join(EXD, 'ejemplo_%s.hmi.json' % k))); lst.append({'id': k, 'name': n, 'desc': d, 'project': pj})
    open(os.path.join(ROOT, 'js', 'hmi', 'hmi_examples.js'), 'w').write('/* Generado por tests/browser/build_examples_2b.py (E9.2-B) a partir de examples/hmi/*.hmi.json creados con el editor. No editar a mano. */\nwindow.HmiExamples = ' + json.dumps({'list': lst}, ensure_ascii=False, separators=(',', ':')) + ';\n')
    C('hmi_examples.js regenerado con %d ejemplos' % len(lst), len(lst) == 8)
    b.close()
sys.exit(t.done())
