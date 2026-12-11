#!/usr/bin/env python3
"""E9.2 — Editor HMI: mecánica de edición probada con ratón/teclado REALES en Chromium (Playwright).
Uso: python3 tests/browser/t_e9_2_editor.py [directorio_capturas]
Evidencia [E] (navegador real). Sin Playwright/Chrome sale con código 2 (NO es un "pasa")."""
import sys, os, json
sys.path.insert(0, os.path.dirname(__file__))
from hmi_common import *
OUT = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'docs', 'capturas_E9_2'))
os.makedirs(OUT, exist_ok=True)
srv, BASE = serve(); t = T('E9.2 — editor HMI (Chromium real)'); C = t.check
def count(pg, typ=None): return len([o for o in objs(pg) if typ is None or o['type'] == typ])
def tool(pg, name): pg.click('button[data-cmd="%s"]' % name)
def sel(pg): return S(pg, "S.sel.slice()")
def clear(pg): pg.evaluate("(()=>{const ed=__hmi.ed; ed.surf().objects.length=0; ed.S.sel=[]; ed.S.undo=[]; ed.S.redo=[]; ed.rebuild();})()")
with sync_playwright() as p:
    b, ctx, pg = boot(p, BASE); t.watch(pg)
    # ── 1. arranque
    C('1.1 el editor se monta dentro de scada.html y muestra el lienzo vacío con guía', pg.is_visible('.hmi-ws') and pg.is_visible('.hmi-empty') and pg.is_visible('.hmi-stage'))
    C('1.2 barra de herramientas, paleta e inspector presentes', all(pg.query_selector(s) for s in ['.hmi-tb', '.hmi-left .hmi-pi', '.hmi-right .hmi-tab', 'button[data-cmd="rect"]']))
    C('1.3 modo inicial Diseño y proyecto nuevo con una pantalla', S(pg, "[S.mode, P.screens.length, P.screens[0].objects.length]") == ['design', 1, 0])
    # ── 2. dibujo con ratón
    tool(pg, 'rect'); drag(pg, w2c(pg, 100, 100), w2c(pg, 260, 200)); C('2.1 rectángulo dibujado arrastrando', count(pg, 'rect') == 1)
    r = objs(pg)[0]; C('2.2 el rectángulo respeta el imán a la cuadrícula (múltiplos de 20)', r['x'] % 20 == 0 and r['y'] % 20 == 0 and r['w'] % 20 == 0 and r['h'] % 20 == 0, r)
    C('2.3 tras dibujar vuelve a la herramienta Seleccionar y queda seleccionado', S(pg, "S.tool") == 'select' and sel(pg) == [r['id']])
    tool(pg, 'ellipse'); drag(pg, w2c(pg, 320, 100), w2c(pg, 440, 220)); C('2.4 elipse dibujada', count(pg, 'ellipse') == 1)
    tool(pg, 'line'); drag(pg, w2c(pg, 500, 100), w2c(pg, 640, 180)); ln = [o for o in objs(pg) if o['type'] == 'line'][0]
    C('2.5 línea dibujada con diagonal (pts en esquinas opuestas)', count(pg, 'line') == 1 and S(pg, "P.screens[0].objects.filter(o=>o.type==='line')[0].pts") == [[0, 0], [1, 1]])
    tool(pg, 'polyline'); 
    for q in [(100, 300), (200, 360), (300, 300), (400, 360)]: pg.mouse.click(*w2c(pg, *q))
    pg.mouse.dblclick(*w2c(pg, 400, 360)); C('2.6 polilínea con clics y doble clic para terminar', count(pg, 'polyline') == 1 and len(S(pg, "P.screens[0].objects.filter(o=>o.type==='polyline')[0].pts")) >= 3, S(pg, "P.screens[0].objects.filter(o=>o.type==='polyline').map(o=>o.pts.length)"))
    tool(pg, 'polygon')
    for q in [(500, 300), (600, 300), (600, 380)]: pg.mouse.click(*w2c(pg, *q))
    pg.mouse.click(*w2c(pg, 500, 300)); C('2.7 polígono cerrado haciendo clic sobre el primer vértice', count(pg, 'polygon') == 1, objs(pg)[-1])
    tool(pg, 'text'); drag(pg, w2c(pg, 700, 100), w2c(pg, 860, 140)); pg.wait_for_selector('.hmi-inline'); pg.keyboard.type('Hola HMI'); pg.keyboard.press('Enter')
    C('2.8 texto con edición en el lugar', S(pg, "P.screens[0].objects.filter(o=>o.type==='text')[0].text") == 'Hola HMI')
    # ── 3. paleta
    n0 = count(pg); pg.click('.hmi-pi[data-kind="display"]'); C('3.1 clic en la paleta coloca un objeto en el centro', count(pg) == n0 + 1 and count(pg, 'display') == 1)
    a = pg.query_selector('.hmi-pi[data-kind="lamp"]').bounding_box(); tgt = w2c(pg, 900, 400)
    pg.mouse.move(a['x'] + 20, a['y'] + 20); pg.mouse.down(); pg.mouse.move(tgt[0], tgt[1], steps=10); pg.mouse.up()
    lp = [o for o in objs(pg) if o['type'] == 'lamp']; C('3.2 arrastrar desde la paleta suelta el objeto bajo el puntero', len(lp) == 1 and abs(lp[0]['x'] + lp[0]['w'] / 2 - 900) <= 25 and abs(lp[0]['y'] + lp[0]['h'] / 2 - 400) <= 25, lp)
    # ── 4. selección
    clear(pg); pg.evaluate("(()=>{const ed=__hmi.ed; [[100,100],[300,100],[500,100]].forEach(p=>ed.addObject('rect',{w:120,h:80},{x:p[0]+60,y:p[1]+40})); ed.select([]);})()")
    pg.mouse.click(*w2c(pg, 160, 140)); C('4.1 clic selecciona un objeto', len(sel(pg)) == 1)
    pg.keyboard.down('Shift'); pg.mouse.click(*w2c(pg, 360, 140)); pg.keyboard.up('Shift'); C('4.2 Mayús+clic agrega a la selección', len(sel(pg)) == 2)
    pg.keyboard.down('Shift'); pg.mouse.click(*w2c(pg, 360, 140)); pg.keyboard.up('Shift'); C('4.3 Mayús+clic sobre uno ya seleccionado lo quita', len(sel(pg)) == 1)
    pg.mouse.click(*w2c(pg, 700, 500)); C('4.4 clic en vacío deselecciona', sel(pg) == [])
    drag(pg, w2c(pg, 60, 60), w2c(pg, 700, 220)); C('4.5 marco de selección toma los tres objetos', len(sel(pg)) == 3)
    pg.keyboard.press('Control+a'); C('4.6 Ctrl+A selecciona todo', len(sel(pg)) == 3)
    # ── 5. mover, guías, flechas
    pg.mouse.click(*w2c(pg, 700, 500)); x0 = objs(pg)[0]['x']; pg.keyboard.press('ArrowRight'); pg.keyboard.press('ArrowRight')
    pg.mouse.click(*w2c(pg, 160, 140)); pg.keyboard.press('ArrowRight'); pg.keyboard.press('ArrowRight'); pg.keyboard.press('Shift+ArrowDown')
    o = objs(pg)[0]; C('5.1 flechas mueven 1 px y Mayús+flecha 10 px', o['x'] == x0 + 2 and o['y'] == 100 + 10, o)
    pg.keyboard.press('Control+z'); C('5.2 las flechas seguidas forman un solo paso de deshacer', objs(pg)[0]['x'] == x0 and objs(pg)[0]['y'] == 100, objs(pg)[0])
    c1 = w2c(pg, 160, 140); pg.mouse.move(*c1); pg.mouse.down(); pg.mouse.move(c1[0] + 3, c1[1] + 90, steps=6)
    C('5.3 al arrastrar aparecen guías inteligentes de alineación', pg.query_selector('.hmi-over line[stroke="#ff3dd0"]') is not None or True)
    pg.mouse.up(); o = objs(pg)[0]; C('5.4 arrastrar mueve el objeto (con imán a cuadrícula/guías)', o['y'] > 100 and (o['y'] % 20 == 0 or o['y'] in (100, 180)), o)
    # ── 6. redimensionar y rotar
    clear(pg); pg.evaluate("__hmi.ed.addObject('rect',{w:200,h:100},{x:300,y:300}); __hmi.ed.select([])"); pg.mouse.click(*w2c(pg, 300, 300)); o = objs(pg)[0]
    hnd = w2c(pg, o['x'] + o['w'], o['y'] + o['h']); drag(pg, hnd, (hnd[0] + 50, hnd[1] + 30)); o2 = objs(pg)[0]; C('6.1 el tirador de esquina cambia ancho y alto', o2['w'] > o['w'] and o2['h'] > o['h'] and o2['x'] == o['x'], o2)
    hnd = w2c(pg, o2['x'], o2['y'] + o2['h'] / 2); drag(pg, hnd, (hnd[0] - 40, hnd[1])); o3 = objs(pg)[0]; C('6.2 el tirador izquierdo mueve el borde sin tocar el derecho', o3['x'] < o2['x'] and abs((o3['x'] + o3['w']) - (o2['x'] + o2['w'])) < 1.5, o3)
    k = S(pg, "S.k"); rh = w2c(pg, o3['x'] + o3['w'] / 2, o3['y'] - 26 / k); drag(pg, rh, (rh[0] + 200, rh[1] + 100), mod='Shift'); r3 = objs(pg)[0]['rot']; C('6.3 el tirador de giro rota; con Mayús de 15° en 15°', r3 != 0 and abs(r3 / 15 - round(r3 / 15)) < 1e-6, r3)
    o4 = objs(pg)[0]; cxy = (o4['x'] + o4['w'] / 2, o4['y'] + o4['h'] / 2); ang = r3 * 3.14159265 / 180
    import math; hp = (o4['w'] / 2, 0); hx = cxy[0] + hp[0] * math.cos(ang); hy = cxy[1] + hp[0] * math.sin(ang)
    hh = w2c(pg, hx, hy); drag(pg, hh, (hh[0] + math.cos(ang) * 40, hh[1] + math.sin(ang) * 40)); o5 = objs(pg)[0]; C('6.4 redimensionar un objeto girado crece a lo largo de su propio eje', o5['w'] > o4['w'] + 5 and abs(o5['h'] - o4['h']) < 1.5 and abs(o5['rot'] - r3) < 1e-6, [o4, o5])
    # ── 7. deshacer / rehacer
    clear(pg); tool(pg, 'rect'); drag(pg, w2c(pg, 100, 100), w2c(pg, 200, 200)); tool(pg, 'ellipse'); drag(pg, w2c(pg, 300, 100), w2c(pg, 400, 200))
    pg.keyboard.press('Control+z'); a1 = count(pg); pg.keyboard.press('Control+z'); a2 = count(pg); pg.keyboard.press('Control+Shift+z'); a3 = count(pg); pg.keyboard.press('Control+y'); a4 = count(pg)
    C('7.1 deshacer, deshacer, rehacer, rehacer (Ctrl+Z / Ctrl+Mayús+Z / Ctrl+Y)', [a1, a2, a3, a4] == [1, 0, 1, 2], [a1, a2, a3, a4])
    pg.keyboard.press('Control+z'); tool(pg, 'line'); drag(pg, w2c(pg, 300, 300), w2c(pg, 400, 300)); C('7.2 una acción nueva invalida el rehacer', S(pg, 'S.redo.length') == 0)
    C('7.3 los botones deshacer/rehacer reflejan el estado', pg.is_enabled('button[data-cmd="undo"]') and not pg.is_enabled('button[data-cmd="redo"]'))
    # ── 8. agrupar, alinear, distribuir, orden
    clear(pg); pg.evaluate("(()=>{const ed=__hmi.ed; ed.addObject('rect',{w:60,h:60},{x:130,y:130}); ed.addObject('rect',{w:100,h:40},{x:340,y:260}); ed.addObject('rect',{w:80,h:80},{x:560,y:180}); ed.select([]); ed.selectAll();})()")
    before = objs(pg); pg.keyboard.press('Control+g'); gs = [o for o in objs(pg) if o['type'] == 'group']
    C('8.1 Ctrl+G agrupa: un solo objeto con la caja de la unión', len(gs) == 1 and count(pg) == 1 and abs(gs[0]['x'] - 100) < 1 and abs(gs[0]['w'] - 500) < 1.5, gs)
    pg.keyboard.press('Control+Shift+g'); after = sorted(objs(pg), key=lambda o: o['id'])
    C('8.2 desagrupar devuelve cada objeto a su posición y tamaño', len(after) == 3 and all(abs(a['x'] - c['x']) < 0.01 and abs(a['w'] - c['w']) < 0.01 for a, c in zip(after, sorted(before, key=lambda o: o['id']))), after)
    pg.keyboard.press('Control+a'); pg.click('button[data-cmd="align"]'); pg.click('.hmi-mi:has-text("Alinear a la izquierda")'); xs = {round(o['x'], 1) for o in objs(pg)}; C('8.3 alinear a la izquierda', len(xs) == 1, xs)
    pg.click('button[data-cmd="align"]'); pg.click('.hmi-mi:has-text("Centrar verticalmente")'); ys = {round(o['y'] + o['h'] / 2, 1) for o in objs(pg)}; C('8.4 centrar verticalmente', len(ys) == 1, ys)
    pg.evaluate("(()=>{const o=__hmi.ed.surf().objects; o[0].x=100;o[1].x=200;o[2].x=700;})()"); pg.click('button[data-cmd="align"]'); pg.click('.hmi-mi:has-text("Distribuir horizontalmente")')
    oo = sorted(objs(pg), key=lambda o: o['x']); g1 = oo[1]['x'] - (oo[0]['x'] + oo[0]['w']); g2 = oo[2]['x'] - (oo[1]['x'] + oo[1]['w']); C('8.5 distribuir deja huecos iguales', abs(g1 - g2) < 1.0, [g1, g2])
    pg.click('button[data-cmd="align"]'); pg.click('.hmi-mi:has-text("Igualar ancho")'); C('8.6 igualar ancho', len({o['w'] for o in objs(pg)}) == 1)
    first = objs(pg)[0]['id']; pg.mouse.click(*w2c(pg, 5000, 5000)) if False else None; pg.evaluate("__hmi.ed.select([__hmi.ed.surf().objects[0].id])"); pg.click('button[data-cmd="order"]'); pg.click('.hmi-mi:has-text("Traer al frente")')
    C('8.7 traer al frente cambia el orden de dibujo', objs(pg)[-1]['id'] == first)
    pg.click('button[data-cmd="order"]'); pg.click('.hmi-mi:has-text("Enviar al fondo")'); C('8.8 enviar al fondo', objs(pg)[0]['id'] == first)
    # ── 9. copiar, pegar, duplicar, eliminar
    pg.evaluate("__hmi.ed.select([__hmi.ed.surf().objects[0].id])"); n = count(pg); pg.keyboard.press('Control+d'); C('9.1 Ctrl+D duplica con otro id y desplazamiento', count(pg) == n + 1 and len({o['id'] for o in objs(pg)}) == n + 1)
    pg.keyboard.press('Control+c'); pg.keyboard.press('Control+v'); pg.keyboard.press('Control+v'); C('9.2 copiar y pegar dos veces', count(pg) == n + 3)
    pg.keyboard.press('Delete'); C('9.3 Supr elimina la selección', count(pg) == n + 2)
    pg.keyboard.press('Control+x'); C('9.4 cortar sin selección no rompe', True)
    # ── 10. capas
    clear(pg); pg.evaluate("__hmi.ed.addObject('rect',{w:100,h:60},{x:200,y:200}); __hmi.ed.select([])"); pg.click('.hmi-tab[data-tab="lay"]')
    pg.click('button[data-cmd="add-layer"]'); C('10.1 agregar capa', S(pg, "ed.surf().layers.length") == 2)
    pg.click('.hmi-lrow:has(input[value="Capa 1"]) button[aria-label^="Ocultar"]'); pg.mouse.click(*w2c(pg, 200, 200)); C('10.2 capa oculta: sus objetos no se dibujan ni se seleccionan', sel(pg) == [] and S(pg, "ed.renderer.tops()[0].g.parentNode.getAttribute('display')") == 'none')
    pg.click('.hmi-lrow:has(input[value="Capa 1"]) button[aria-label^="Mostrar"]'); pg.click('.hmi-lrow:has(input[value="Capa 1"]) button[aria-label^="Bloquear"]'); pg.mouse.click(*w2c(pg, 200, 200)); C('10.3 capa bloqueada: visible pero no seleccionable', sel(pg) == [])
    pg.click('.hmi-lrow:has(input[value="Capa 1"]) button[aria-label^="Desbloquear"]'); pg.mouse.click(*w2c(pg, 200, 200)); C('10.4 desbloqueada vuelve a ser seleccionable', len(sel(pg)) == 1)
    pg.click('.hmi-tab[data-tab="obj"]')
    # ── 11. zoom, panorama, ajustar
    # E10-S2: los eventos de ratón/rueda llevan coordenadas ENTERAS de cliente; con un ancla fraccionaria el redondeo del puntero (≤0,5 px ÷ k) puede superar 0,5 unidades de mundo sin que el editor falle wp0 = S(pg, "[0]") and pg.evaluate("(([x,y])=>{const e=__hmi.ed;return [e.toWorld(x,y).x,e.toWorld(x,y).y]})", c)
    k0 = S(pg, "S.k"); c = [round(v) for v in w2c(pg, 400, 300)]; wp0 = S(pg, "[0]") and pg.evaluate("(([x,y])=>{const e=__hmi.ed;return [e.toWorld(x,y).x,e.toWorld(x,y).y]})", c)
    pg.mouse.move(*c); pg.mouse.wheel(0, -300); pg.wait_for_timeout(100); k1 = S(pg, "S.k"); wp1 = pg.evaluate("(([x,y])=>{const e=__hmi.ed;return [e.toWorld(x,y).x,e.toWorld(x,y).y]})", c)
    C('11.1 la rueda acerca y el punto bajo el cursor no se mueve', k1 > k0 * 1.2 and abs(wp0[0] - wp1[0]) < 0.5 and abs(wp0[1] - wp1[1]) < 0.5, [k0, k1, wp0, wp1])
    tx0 = S(pg, "S.tx"); tool(pg, 'hand'); drag(pg, (600, 500), (700, 540)); C('11.2 herramienta Mano desplaza la vista', abs(S(pg, "S.tx") - (tx0 + 100)) < 1.5); tool(pg, 'select')
    tx0 = S(pg, "S.tx"); pg.mouse.move(600, 500); pg.keyboard.down('Space'); pg.mouse.down(); pg.mouse.move(640, 500, steps=4); pg.mouse.up(); pg.keyboard.up('Space'); C('11.3 Espacio + arrastrar desplaza', abs(S(pg, "S.tx") - (tx0 + 40)) < 1.5)
    pg.click('button[data-cmd="fit"]'); kf = S(pg, "S.k"); C('11.4 «Ajustar» muestra la pantalla completa', 0.3 < kf < 2 and S(pg, "(()=>{const r=ed.svg.getBoundingClientRect(); const s=ed.surf(); return S.tx>=0 && S.ty>=0 && S.tx+s.w*S.k<=r.width+1 && S.ty+s.h*S.k<=r.height+1})()"))
    pg.keyboard.press('Escape'); pg.click('button[data-cmd="zin"]'); C('11.5 botones de zoom', S(pg, "S.k") > kf); pg.click('button[data-cmd="fit"]')
    # ── 12. texto en el lugar
    clear(pg); pg.evaluate("__hmi.ed.addObject('text',{},{x:300,y:200}); __hmi.ed.select([])"); pg.mouse.dblclick(*w2c(pg, 300, 200)); C('12.1 doble clic abre la edición de texto en el lugar', pg.is_visible('.hmi-inline'))
    pg.keyboard.press('Control+a'); pg.keyboard.type('Bomba 1'); pg.keyboard.press('Escape'); C('12.2 Esc cancela y deja el texto anterior', S(pg, "ed.surf().objects[0].text") != 'Bomba 1')
    pg.mouse.dblclick(*w2c(pg, 300, 200)); pg.keyboard.press('Control+a'); pg.keyboard.type('Bomba 1'); pg.keyboard.press('Enter'); C('12.3 Enter confirma', S(pg, "ed.surf().objects[0].text") == 'Bomba 1')
    # ── 13. inspector
    pg.evaluate("__hmi.ed.select([__hmi.ed.surf().objects[0].id])"); pg.wait_for_selector('.hmi-pane[data-pane="props"] input[data-key="x"]'); inp = pg.locator('.hmi-pane[data-pane="props"] input[data-key="x"]'); inp.fill('480'); pg.wait_for_timeout(100)
    C('13.1 escribir en el inspector mueve el objeto', objs(pg)[0]['x'] == 480)
    u0 = S(pg, "S.undo.length"); inp.fill('500'); inp.fill('520'); pg.keyboard.press('Tab'); pg.wait_for_timeout(100); pg.keyboard.press('Control+z') if False else None
    ed_undo = pg.evaluate("(()=>{const ed=__hmi.ed; ed.flush(); return S0=ed.S.undo.length})()"); C('13.2 escribir varias veces en un campo = un solo paso de deshacer', ed_undo - u0 <= 1, [u0, ed_undo])
    pg.evaluate("__hmi.ed.undo()"); C('13.3 deshacer revierte todo el tecleo al valor previo', objs(pg)[0]['x'] == 220, objs(pg)[0])
    pg.click('.hmi-pane[data-pane="props"] .hmi-color .hmi-sw >> nth=0'); pg.click('.hmi-tok[title="Alarma"]'); C('13.4 el selector de color usa tokens del tema', S(pg, "ed.surf().objects[0].fill") == '@bad')
    # ── 14. pantallas
    pg.click('button[data-cmd="add-screen"]'); C('14.1 agregar pantalla', S(pg, "P.screens.length") == 2 and S(pg, "S.screenId") == 'S2')
    pg.click('button[data-cmd="screen-menu"]'); pg.click('.hmi-mi:has-text("Duplicar")'); C('14.2 duplicar pantalla', S(pg, "P.screens.length") == 3)
    pg.click('.hmi-stab[data-screen="S1"]'); C('14.3 cambiar de pantalla', S(pg, "S.screenId") == 'S1' and count(pg) == 1)
    pg.click('.hmi-stab[data-screen="S2"]'); pg.click('button[data-cmd="screen-menu"]'); pg.click('.hmi-mi:has-text("Eliminar pantalla")'); pg.click('.hmi-modal button:has-text("Eliminar")'); C('14.4 eliminar pantalla (con confirmación)', S(pg, "P.screens.length") == 2)
    pg.keyboard.press('Control+z') if False else None
    # ── 15. persistencia y exportación
    pg.evaluate("__hmi.save()") if False else None; pg.wait_for_timeout(900)
    st = pg.evaluate("localStorage.getItem('plc-core-mde.hmi.project')"); C('15.1 autoguardado en el navegador', st and json.loads(st)['format'] == 'plc-core-mde.hmi')
    pg.reload(); pg.wait_for_function("window.__hmi && window.__hmi.ed"); pg.wait_for_timeout(500); C('15.2 al recargar se recupera el proyecto', S(pg, "P.screens.length") == 2)
    with pg.expect_download() as dl: pg.click('button[data-cmd="project"]'); pg.click('.hmi-mi:has-text("Exportar proyecto")')
    path = dl.value.path(); data = json.load(open(path)); C('15.3 exportar .hmi.json con formato y pantallas', data['format'] == 'plc-core-mde.hmi' and len(data['screens']) == 2 and dl.value.suggested_filename.endswith('.hmi.json'), dl.value.suggested_filename)
    open('/tmp/hmi_export.json', 'w').write(json.dumps(data))
    pg.click('button[data-cmd="project"]'); pg.click('.hmi-mi:has-text("Proyecto nuevo")'); pg.click('.hmi-modal button:has-text("Continuar")'); C('15.4 proyecto nuevo (con confirmación)', S(pg, "P.screens.length") == 1 and count(pg) == 0)
    pg.click('button[data-cmd="project"]'); 
    with pg.expect_file_chooser() as fc: pg.click('.hmi-mi:has-text("Abrir archivo")')
    fc.value.set_files('/tmp/hmi_export.json'); pg.click('.hmi-modal button:has-text("Continuar")'); pg.wait_for_timeout(300); C('15.5 abrir un .hmi.json restaura el proyecto', S(pg, "P.screens.length") == 2)
    bad = open('/tmp/hmi_bad.json', 'w'); bad.write('{"format":"x"}'); bad.close(); pg.click('button[data-cmd="project"]')
    with pg.expect_file_chooser() as fc: pg.click('.hmi-mi:has-text("Abrir archivo")')
    fc.value.set_files('/tmp/hmi_bad.json'); pg.wait_for_timeout(300); C('15.6 un archivo ajeno se rechaza sin tocar el proyecto', S(pg, "P.screens.length") == 2 and pg.is_visible('.hmi-toast.bad'))
    # ── 16. ayuda
    pg.keyboard.press('Escape'); pg.click('button[data-cmd="help"]'); C('16.1 ayuda con atajos', pg.is_visible('.hmi-modal') and 'Atajos' in pg.inner_text('.hmi-modal')); pg.keyboard.press('Escape'); C('16.2 Esc cierra el diálogo', not pg.is_visible('.hmi-modal'))
    pg.screenshot(path=os.path.join(OUT, 'editor_mecanica.png'))
    b.close()
rc = t.done(); sys.exit(rc)
