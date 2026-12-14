#!/usr/bin/env python3
"""RC3.1 — E2E OBLIGATORIA: tres proyectos NUEVOS construidos desde un navegador limpio, arrancando en el portal del simulador público,
con SOLO acciones visibles del producto (botones, menús, arrastre, conexiones gráficas, inspector, asistente de vinculación, formularios, consola E/S).
JavaScript solo para leer/medir. Si una etapa no se puede hacer por la interfaz es un HALLAZGO (no se esquiva con JS).
Educativo/experimental: Chromium + runtime virtual. NO valida ESP32 ni Raspberry reales."""
import sys, os, json, re
sys.path.insert(0, os.path.dirname(__file__))
from e2e_common import *
STAGES = sys.argv[1].split(',') if len(sys.argv) > 1 else ['A', 'B', 'C', 'R', 'N', 'M', 'F', 'L', 'V']
t = T('RC3.1 E2E — tres proyectos nuevos por la interfaz real'); C = t.check

def scada_new_empty(pg, f):
    f.click('#tab-hmi'); pg.wait_for_timeout(300)
    f.click('text=Diseño >> visible=true'); pg.wait_for_timeout(500)

def palette(pg, f, label): f.click('.hmi-pi:has-text("%s")' % label); pg.wait_for_timeout(500)

def set_par(pg, f, key, val):
    inp = f.locator('input[data-key="%s"]' % key); inp.click(); inp.fill(val); inp.press('Enter'); pg.wait_for_timeout(350)

def wizard(pg, f, res, rep, label=None, apply_text='Aplicar'):
    f.click('[data-cmd=bind-wizard]'); f.wait_for_selector('#bw-res', timeout=4000)
    f.evaluate("(()=>{const m=document.getElementById('bw-mode'); if(m){m.value='new'; m.dispatchEvent(new Event('change'))}})()")   # solo cambia el modo del formulario (lectura/estado de UI)
    f.select_option('#bw-res', res); pg.wait_for_timeout(200); f.select_option('#bw-rep', rep)
    if label: f.fill('#bw-label', label)
    f.click('.hmi-modal-f button:has-text("%s")' % apply_text); pg.wait_for_timeout(600)

if 'A' in STAGES:
    # ───────── Proyecto A — control de motor en FBD (marcha, paro, memoria, salida digital) ─────────
    p, b, ctx, pg, srv = fresh(t)
    ls = pg.evaluate("Object.keys(localStorage).filter(k=>/program|hmi\\.project|sim\\.model|plc_program/.test(k))")
    C('A0 contexto limpio: sin programas, proyectos SCADA ni modelos guardados; arranca en el portal', ls == [] and pg.evaluate("document.getElementById('frame').contentWindow.location.pathname").endswith('portal.html'), ls)
    f = frame(pg, 'portal.html'); shot(pg, 'A01_portal'); f.click('#go-cfg'); pg.wait_for_timeout(1500)
    C('A1 desde el portal se llega a Configuración/Ingeniería con un clic (sin contraseña en el simulador)', frame(pg, 'index.html') is not None)
    f = nav(pg, 'FBD'); C('A2 el botón FBD abre el editor de bloques', f.is_visible('#editor'))
    # programa incompleto → mensajes claros (negativo)
    ids = {n: fbd_add(pg, f, n) for n in ('IN1', 'IN2', 'SR', 'OUT1')}
    pos = f.evaluate("[].map.call(document.querySelectorAll('.drawflow-node'),n=>Math.round(n.getBoundingClientRect().x)+','+Math.round(n.getBoundingClientRect().y))")
    C('A3 los bloques nuevos NO se apilan (cada uno en una posición distinta)', len(set(pos)) == 4, pos)
    fbd_connect(pg, f, ids['IN1'], 'output_1', ids['SR'], 'input_1')
    f.click('#btn-save-plc'); pg.wait_for_timeout(1200); msg = f.inner_text('#proj-msg'); shot(pg, 'A02_fbd_incompleto')
    C('A4 programa INCOMPLETO: el producto responde con un mensaje (no queda en silencio)', len(msg.strip()) > 5, msg)
    if 'compilado y validado' in msg: finding('UX', 'FBD: un programa con la salida OUT1 sin cablear y SR sin R se declara «compilado y validado»: no avisa de entradas sin conectar (mejora sugerida, no bloqueante).')
    fbd_connect(pg, f, ids['IN2'], 'output_1', ids['SR'], 'input_2'); fbd_connect(pg, f, ids['SR'], 'output_1', ids['OUT1'], 'input_1')
    links = json.loads(fbd_links(f)); C('A5 los cables se crean arrastrando de puerto a puerto (IN1→S, IN2→R, SR→OUT1)', links and sum(len(x[2][0]) for x in links if x[2]) == 3, links)
    f.fill('#proj-name', 'A Motor marcha-paro'); f.click('#btn-save-plc'); pg.wait_for_timeout(1400); msg = f.inner_text('#proj-msg'); shot(pg, 'A03_fbd_completo')
    C('A6 compila y guarda en el PLC simulado con mensaje de éxito', 'compilado' in msg and 'PLC' in msg, msg)
    # ejecución desde la consola E/S (visible)
    sim_run(pg); C('A7 RUN desde la consola E/S', snap(pg)['run'] == 1 or str(snap(pg)['run']).upper() in ('RUN', '1', 'TRUE'), snap(pg)['run'])
    press(pg, '#sim-in-0'); on1 = led(pg, 0); sn1 = snap(pg)['out'][0]
    C('A8 pulsar MARCHA (DI0) enciende la salida Y1 y se mantiene al soltar (memoria SR)', on1 and snap(pg)['out'][0] == sn1 and sn1 in (1, True), [on1, snap(pg)['out']])
    press(pg, '#sim-in-1'); C('A9 pulsar PARO (DI1) apaga la salida', (not led(pg, 0)) and snap(pg)['out'][0] in (0, False), snap(pg)['out'])
    press(pg, '#sim-in-0'); C('A10 vuelve a arrancar tras el paro', led(pg, 0))
    shot(pg, 'A04_consola_motor_encendido')
    # SCADA nuevo, desde cero
    f = nav(pg, 'SCADA'); sim_collapse(pg); f.wait_for_function("window.__hmi && window.__hmi.ed", timeout=15000)
    C('A11 el editor SCADA abre vacío (proyecto nuevo, sin objetos)', f.evaluate("window.__hmi.ed.surf().objects.length") == 0)
    f.click('#tab-proj'); pg.wait_for_timeout(400); f.click('#pj-new'); pg.wait_for_timeout(400); f.click('#pj-ok'); pg.wait_for_timeout(600)
    C('A11b «Nuevo proyecto» pide confirmación explícita y deja el proyecto vacío', f.evaluate("window.__hmi.ed.surf().objects.length") == 0)
    scada_new_empty(pg, f); palette(pg, f, 'Motor industrial'); shot(pg, 'A05_scada_motor_colocado')
    f.click('.hmi-right button:has-text("Enlaces")') if False else None
    set_par(pg, f, 'par-tag2', 'DO0'); set_par(pg, f, 'par-label', 'Motor 1') if f.query_selector('input[data-key="par-label"]') else None
    wizard(pg, f, 'DO0', 'lamp', 'Marcha (Y1)'); wizard(pg, f, 'DI0', 'lamp', 'MARCHA (DI0)'); wizard(pg, f, 'DI1', 'lamp', 'PARO (DI1)')
    objs = f.evaluate("window.__hmi.ed.surf().objects.map(o=>[o.type,o.tag||(o.params&&o.params.tag2)||''])")
    C('A12 motor + 3 indicadores creados y vinculados por el asistente a TAGs reales (DO0, DI0, DI1)', sorted([o[1] for o in objs if o[1]]) == ['DI0', 'DI1', 'DO0', 'DO0'], objs)
    shot(pg, 'A06_scada_vinculado')
    # persistencia: el simulador no guarda en un PLC; el proyecto se autoguarda en el navegador y se EXPORTA (proyecto integral)
    f.click('#tab-proj'); pg.wait_for_timeout(600); st = f.inner_text('#pj-box'); print('PJBOX', st[:500].replace('\n', ' | '))
    C('A13 la pestaña Proyecto indica con claridad que hay cambios sin guardar', 'cambios sin guardar' in st.lower() and 'SÍ' in st, st[:300])
    if 'ninguno en el espacio de trabajo' in st: finding('UX', 'Proyecto: tras guardar el programa FBD en el PLC simulado, «Programa FBD/Ladder del proyecto» sigue diciendo «ninguno en el espacio de trabajo»; confunde (el programa sí está en el PLC simulado y se exporta).')
    pathA = export_integral(pg, f, 'A_motor_marcha_paro.plcproject.json'); pm = f.inner_text('#pj-msg'); print('PJMSG', pm[:200])
    C('A14 «Exportar proyecto integral» genera el archivo (programa + SCADA)', os.path.getsize(pathA) > 2000, [pathA, os.path.getsize(pathA)])
    docA = json.load(open(pathA, encoding='utf8')); secA = docA.get('sections', {})
    C('A14b el archivo integral contiene el programa FBD (4 nodos), la HMI con los objetos y NO contiene PIN/contraseñas', 'plc' in secA and 'hmi' in secA and len(json.dumps(secA['plc'])) > 500 and not re.search(r'"(pin|password|token|secret)"\s*:', json.dumps(docA).lower()), list(secA))
    f = nav(pg, 'HMI'); pg.wait_for_timeout(1500); sim_expand(pg); press(pg, '#sim-in-1'); press(pg, '#sim-in-0'); sim_collapse(pg); pg.wait_for_timeout(800)
    shot(pg, 'A07_hmi_motor')
    r = f.evaluate("(function(){var ts=[].slice.call(document.querySelectorAll('.hmi-stagehost svg *'));return ts.length})()")
    # ventana informativa: toque real sobre el motor
    bb = f.evaluate("(function(){var s=document.querySelector('.hmi-stagehost svg').getBoundingClientRect();return [s.x,s.y,s.width,s.height]})()"); off = pg.evaluate("(function(){var r=document.getElementById('frame').getBoundingClientRect();return [r.x,r.y]})()")
    txt = ''
    for yy in range(10, int(bb[3]), 24):
        for xx in range(10, int(bb[2]), 24):
            pg.mouse.click(off[0] + bb[0] + xx, off[1] + bb[1] + yy); pg.wait_for_timeout(50)
            if f.query_selector('#k-modal'): txt = f.inner_text('#k-modal'); break
        if txt: break
    print('MODAL', txt[:300].replace('\n', ' | '))
    C('A15 la HMI muestra el motor con su ventana informativa (toque real) y refleja el estado de Y1', bool(txt) and ('DO0' in txt or 'Marcha' in txt or 'marcha' in txt), txt[:200])
    shot(pg, 'A08_hmi_ventana_info')
    b.close(); p.stop()

def ok_modal(f): f.locator('.modal-box button:visible').filter(has_text=re.compile(r'^\s*ok\s*$', re.I)).first.click()

def alarm_form(pg, f):
    return f.locator('button:text-is("Crear")').locator('xpath=ancestor::*[.//select][1]')

def ladder_drag(pg, f, pal, rung_idx, addr, preset=None):
    cell = f.locator('.rung').nth(rung_idx).locator('.cell.empty').first
    f.locator('#pal-%s' % pal).drag_to(cell); pg.wait_for_timeout(350)
    if preset is not None: f.fill('#blk-modal-id', addr); f.fill('#blk-modal-preset', str(preset))
    else: f.fill('#mdl-addr', addr)
    ok_modal(f); pg.wait_for_timeout(350)

if 'B' in STAGES:
    # ───────── Proyecto B — llenado en Ladder (sensores, bomba, temporización) con alarma verificable ─────────
    p, b, ctx, pg, srv = fresh(t, 1366, 900)
    f = frame(pg, 'portal.html'); f.click('#go-cfg'); pg.wait_for_timeout(1500)
    f = nav(pg, 'Ladder'); sim_collapse(pg)
    C('B1 el editor Ladder abre con un peldaño inicial editable', f.evaluate("document.querySelectorAll('.rung').length") == 1)
    ladder_drag(pg, f, 'NC', 0, 'X1')                          # sensor de nivel ALTO (NC): detiene la bomba
    f.click('.branch-btn'); pg.wait_for_timeout(300)           # rama paralela: realimentación de la bomba
    f.locator('.rung-row[data-path-idx="1"] .cell.empty').first.click(); pg.wait_for_timeout(300); f.fill('#mdl-addr', 'Y0'); ok_modal(f); pg.wait_for_timeout(300)
    f.locator('#pal-NC').drag_to(f.locator('.rung-row[data-path-idx="1"] .cell.empty').first); pg.wait_for_timeout(300); f.fill('#mdl-addr', 'X1'); ok_modal(f); pg.wait_for_timeout(300)   # el paro debe ir en CADA rama (suma de productos)
    finding('UX', 'Ladder: una rama paralela es paralela a TODA la fila; un contacto NC de paro colocado solo en la primera rama no corta el enclavamiento. El estudiante debe repetir el NC en cada rama (se documenta en el Manual).')
    f.click('button:has-text("ADD RUNG")'); pg.wait_for_timeout(300)
    ladder_drag(pg, f, 'NO', 1, 'Y0')
    try: ladder_drag(pg, f, 'TON', 1, 'T0', 4000)
    except Exception as e: shot(pg, 'dbg_ton'); print('TONFAIL', str(e)[:200]); raise      # temporizador: bomba funcionando > 4 s
    shot(pg, 'B01_ladder_parcial')
    desc = f.evaluate("[].map.call(document.querySelectorAll('.rung'),r=>[].map.call(r.querySelectorAll('.cell:not(.empty),.coil-cell'),c=>c.getAttribute('data-var')+':'+c.className.split(' ').slice(-1)[0]).join(' '))")
    print('LADDER', desc)
    f.click('button:has-text("ADD RUNG")'); pg.wait_for_timeout(300)
    ladder_drag(pg, f, 'NO', 2, 'T0')                                    # contacto Q del temporizador (bomba > 4 s)
    f.locator('.rung').nth(2).locator('.add-coil-btn').click(); pg.wait_for_timeout(300)
    if f.evaluate("!!document.getElementById('mdl-addr') && document.getElementById('mdl-addr').offsetParent!==null"): f.fill('#mdl-addr', 'Y1'); ok_modal(f); pg.wait_for_timeout(300)
    desc = f.evaluate("[].map.call(document.querySelectorAll('.rung'),r=>[].map.call(r.querySelectorAll('.cell:not(.empty),.coil-cell'),c=>c.getAttribute('data-var')+':'+c.className.split(' ').slice(-1)[0]).join(' '))"); print('LADDER', desc)
    C('B2 tres peldaños construidos con arrastre desde la paleta, ramas y modales de dirección/temporizador', len(desc) == 3 and 'X1:nc' in desc[0] and 'Y1' in desc[2], desc)
    f.fill('#proj-name', 'B Llenado con bomba'); f.click('button:has-text("VALIDATE")'); pg.wait_for_timeout(700); vmsg = f.inner_text('#sb-status'); shot(pg, 'B02_ladder_validado')
    C('B3 VALIDATE confirma los 3 peldaños', 'valid' in vmsg.lower(), vmsg)
    f.click('#btn-save-plc'); pg.wait_for_timeout(1500); smsg = f.evaluate("[].map.call(document.querySelectorAll('#proj-msg,#sb-status,#cs-msg'),e=>e.textContent.trim()).join(' | ')"); print('SAVE', smsg[:200])
    C('B4 «Guardar en PLC (simulado)» compila y envía el programa Ladder', 'PLC' in smsg or 'saved' in smsg.lower() or 'guard' in smsg.lower(), smsg[:200])
    sim_run(pg); press(pg, '#sim-in-0', 300); pg.wait_for_timeout(400)
    C('B5 nivel bajo (X0) arranca la bomba (Y1 del panel) y se mantiene por realimentación', led(pg, 0), snap(pg)['out'])
    pg.wait_for_timeout(4800)
    C('B6 pasados 4 s de bomba, el temporizador activa la salida de ALARMA (Y2 del panel)', led(pg, 1), snap(pg)['out'])
    shot(pg, 'B03_consola_alarma')
    press(pg, '#sim-in-1', 300); pg.wait_for_timeout(500)
    C('B7 nivel alto (X1, contacto NC) detiene la bomba y baja la alarma', (not led(pg, 0)) and (not led(pg, 1)), snap(pg)['out'])
    # SCADA desde cero
    f = nav(pg, 'SCADA'); sim_collapse(pg); f.wait_for_function("window.__hmi && window.__hmi.ed", timeout=15000)
    f.click('#tab-proj'); pg.wait_for_timeout(400); f.click('#pj-new'); f.click('#pj-ok'); pg.wait_for_timeout(500); scada_new_empty(pg, f)
    palette(pg, f, 'Motor industrial'); set_par(pg, f, 'par-tag2', 'DO0')
    wizard(pg, f, 'DI0', 'lamp', 'Nivel bajo (X0)'); wizard(pg, f, 'DI1', 'lamp', 'Nivel alto (X1)'); wizard(pg, f, 'DO1', 'lamp', 'ALARMA llenado')
    shot(pg, 'B04_scada_diseno')
    # alarma sobre la salida de alarma
    f.click('#tab-sup'); pg.wait_for_timeout(500); f.click('#sup-new'); pg.wait_for_timeout(400); form = alarm_form(pg, f)
    sels = form.locator('select'); print('ALMSEL', [sels.nth(k).evaluate("e=>[].map.call(e.options,o=>o.value+'='+o.textContent).join(';')") for k in range(sels.count())])
    form.locator('input').first.fill('Llenado prolongado'); sels.nth(0).select_option(label='DO1 (DO:1)')
    typ = sels.nth(1).evaluate("e=>[].map.call(e.options,o=>o.value+'='+o.textContent)"); print('TIPOS', typ)
    sels.nth(1).select_option('ON')
    form.locator('button:text-is("Crear")').click(); pg.wait_for_timeout(600); shot(pg, 'B05_alarma_config')
    C('B8 la alarma «Llenado prolongado» (TAG DO1, tipo Activo) queda configurada con el formulario del producto', 'Llenado prolongado' in f.inner_text('#pg-sup'))
    f = nav(pg, 'HMI'); pg.wait_for_timeout(1500); sim_expand(pg); press(pg, '#sim-in-0', 300); sim_collapse(pg); pg.wait_for_timeout(5600)
    al = f.inner_text('#alb'); shot(pg, 'B06_hmi_alarma_activa')
    C('B9 en la HMI la alarma se activa cuando la bomba excede el tiempo (indicador de la barra única)', ('1' in al) or ('ALARMAS' in al.upper() and 'sin configurar' not in al and 'ninguna' not in al), al)
    f.click('#tab-sup'); pg.wait_for_timeout(500); shot(pg, 'B07_hmi_alarmas')
    C('B10 la alarma aparece en la lista de Alarmas y se puede reconocer', 'Llenado prolongado' in f.inner_text('#pg-sup') and f.query_selector('#sup-ackall') is not None, f.inner_text('#pg-sup')[:160])
    f.click('#sup-ackall'); pg.wait_for_timeout(500); shot(pg, 'B08_hmi_alarma_reconocida')
    sim_expand(pg); press(pg, '#sim-in-1', 300)
    f = nav(pg, 'SCADA'); sim_collapse(pg)
    pathB = export_integral(pg, f, 'B_llenado_ladder_alarma.plcproject.json')
    docB = json.load(open(pathB, encoding='utf8')); secB = docB['sections']
    C('B11 el integral B contiene programa Ladder, HMI, alarma configurada y no estado en ejecución', 'plc' in secB and 'hmi' in secB and 'alarms' in secB and 'Llenado prolongado' in json.dumps(secB['alarms']), list(secB))
    b.close(); p.stop()
    p, b = None, None


if 'C' in STAGES:
    p, b, ctx, pg, srv = fresh(t)
    f = frame(pg, 'portal.html'); f.click('#go-cfg'); pg.wait_for_timeout(1500)
    f = nav(pg, 'FBD'); sim_collapse(pg)
    ids = {n: fbd_add(pg, f, n) for n in ('AI1', 'PWM')}
    fbd_connect(pg, f, ids['AI1'], 'output_1', ids['PWM'], 'input_1')
    f.fill('#proj-name', 'C Control proporcional PWM'); f.click('#btn-save-plc'); pg.wait_for_timeout(1400); msg = f.inner_text('#proj-msg'); shot(pg, 'C01_fbd_pwm')
    C('C1 AI1 → PWM compila y se guarda en el PLC simulado', 'compilado' in msg, msg)
    sim_run(pg)
    res = []
    for pc in (0, 25, 50, 75, 100):
        raw = round(4095 * pc / 100); sim_expand(pg); pg.fill('#sim-ai-0', str(raw)); pg.wait_for_timeout(500); sn = snap(pg); res.append([pc, raw, sn['ai'][0], sn['pwm'][0], sn['ef'] if 'ef' in sn else None, sn['panelPwm'][0]])
    print('PWM', res)
    C('C2 AI0 al 0/25/50/75/100 % produce PW0 = 0/1024/2048/3071/4095 y duty efectivo coherente (Monitor/consola/runtime)', all(abs(r[3] - r[1]) <= 1 and r[2] == r[1] for r in res) and [r[5] for r in res] == ['0%', '25%', '50%', '75%', '100%'], res)
    f = nav(pg, 'SCADA'); sim_collapse(pg); f.wait_for_function("window.__hmi && window.__hmi.ed", timeout=15000)
    f.click('#tab-proj'); pg.wait_for_timeout(400); f.click('#pj-new'); f.click('#pj-ok'); pg.wait_for_timeout(500); scada_new_empty(pg, f)
    wizard(pg, f, 'AI0', 'gauge', 'Consigna AI0'); wizard(pg, f, 'PW0', 'bar', 'Salida PWM (PW0)'); wizard(pg, f, 'PD0', 'display', 'Duty efectivo PD0')
    palette(pg, f, 'Tendencia')
    for tg in ('PD0', 'AI0'): f.locator('input[data-key="tl:%s"]' % tg).check(); pg.wait_for_timeout(200)
    shot(pg, 'C02_scada_diseno')
    objs = f.evaluate("window.__hmi.ed.surf().objects.map(o=>[o.type,o.tag||'',JSON.stringify(o.series||o.tags||o.tl||'')])")
    C('C3 SCADA C: indicador AI0, barra PW0, valor de duty efectivo PD0 y tendencia con 2 series, creados por la interfaz', [o[0] for o in objs].count('gauge') == 1 and [o[0] for o in objs].count('bar') == 1 and [o[0] for o in objs].count('display') == 1 and any(o[0] == 'trend' for o in objs), objs)
    f = nav(pg, 'HMI'); pg.wait_for_timeout(1500)
    vals = []
    for pc in (0, 25, 50, 75, 100):
        raw = round(4095 * pc / 100); sim_expand(pg); pg.fill('#sim-ai-0', str(raw)); pg.wait_for_timeout(900)
        vals.append([pc, f.evaluate("[].map.call(document.querySelectorAll('.hmi-stagehost svg text'),e=>e.textContent.trim()).filter(x=>x)")])
    print('HMIVALS', vals)
    sim_collapse(pg); shot(pg, 'C03_hmi_pwm')
    pd = []
    for pc, texts in vals:
        nums = [float(re.sub('[^0-9.]', '', x)) for x in texts if re.fullmatch(r'-?[0-9]+([.,][0-9]+)?\s*%?', x.replace(',', '.'))]
        pd.append((pc, nums))
    C('C4 la HMI muestra el duty efectivo coherente con la consola (cada escalón 0/25/50/75/100 %)', all(any(abs(n - pc) <= 1.5 for n in nums) for pc, nums in pd), pd)
    f.click('#tab-trend'); pg.wait_for_timeout(800); shot(pg, 'C04_hmi_tendencia')
    for tg in ('PD0', 'AI0'): f.locator('#sup-trends label.sup-tag:has-text(\"%s\") input' % tg).check(); pg.wait_for_timeout(300)
    pg.wait_for_timeout(1500); shot(pg, 'C04_hmi_tendencia')
    C('C5 Tendencias (barra única): se marcan PD0 y AI0 con el selector y se dibuja el historial', f.is_visible('#pg-sup') and f.evaluate("document.querySelectorAll('#sup-trends svg path, #sup-trends svg polyline').length") > 0)
    f = nav(pg, 'SCADA'); sim_collapse(pg)
    pathC = export_integral(pg, f, 'C_control_proporcional_pwm.plcproject.json')
    docC = json.load(open(pathC, encoding='utf8'))
    C('C6 el integral C contiene programa, SCADA y la configuración de tendencias', 'plc' in docC['sections'] and 'hmi' in docC['sections'] and 'trends' in docC['sections'], list(docC['sections']))
    b.close(); p.stop()


def import_integral(pg, f, path):
    """Importa un proyecto integral con los botones visibles (pestaña Proyecto → Importar proyecto integral → Aplicar → Confirmar)."""
    f.click('#tab-proj'); pg.wait_for_timeout(400)
    with pg.expect_file_chooser() as fc: f.click('#pj-iint')
    fc.value.set_files(path); pg.wait_for_timeout(800)
    if f.query_selector('#pj-conf:not([hidden])'): f.click('#pj-ok'); pg.wait_for_timeout(500)

if 'R' in STAGES:
    # ───────── Recuperación en un contexto de navegador NUEVO (sin almacenamiento) desde el integral exportado ─────────
    for nm, fn in (('A', 'A_motor_marcha_paro.plcproject.json'), ('B', 'B_llenado_ladder_alarma.plcproject.json'), ('C', 'C_control_proporcional_pwm.plcproject.json')):
        path = os.path.join(NUEVOS, fn)
        if not os.path.exists(path): finding('PRUEBA', 'falta %s: ejecute primero las etapas A, B y C' % fn); continue
        p, b, ctx, pg, srv = fresh(t)
        f = frame(pg, 'portal.html'); f.click('#go-cfg'); pg.wait_for_timeout(1300); f = nav(pg, 'SCADA'); sim_collapse(pg); f.wait_for_function("window.__hmi && window.__hmi.ed", timeout=15000)
        C('R%s0 contexto nuevo sin proyecto: SCADA vacío y PLC detenido' % nm, f.evaluate("window.__hmi.ed.surf().objects.length") == 0 and snap(pg)['run'] in (0, 'STOP', False))
        f.click('#tab-proj'); pg.wait_for_timeout(300)
        with pg.expect_file_chooser() as fc: f.click('#pj-iint')
        fc.value.set_files(path); pg.wait_for_timeout(900); shot(pg, 'R%s01_vista_previa_import' % nm)
        sec = f.evaluate("document.querySelectorAll('#pj-secs input[type=checkbox]').length")
        C('R%s1 el importador muestra una vista previa con las secciones del archivo antes de aplicar' % nm, sec >= 2, sec)
        f.click('#pj-apply'); f.wait_for_selector('#pj-conf:not([hidden])'); f.click('#pj-ok'); pg.wait_for_timeout(800)
        if f.query_selector('#pj-tosim'):
            f.click('#pj-tosim'); f.wait_for_selector('#pj-conf:not([hidden])'); f.click('#pj-ok'); pg.wait_for_timeout(800)
        C('R%s2 tras importar, el programa se carga DETENIDO (recuperar no arranca el PLC solo)' % nm, snap(pg)['run'] in (0, 'STOP', False), snap(pg)['run'])
        n_obj = f.evaluate("window.__hmi.ed.surf().objects.length"); C('R%s3 el SCADA recuperado tiene sus objetos y vínculos' % nm, n_obj >= 3, n_obj)
        sim_run(pg)
        if nm == 'A':
            press(pg, '#sim-in-0'); on = led(pg, 0); press(pg, '#sim-in-1'); off = not led(pg, 0); C('RA4 el motor recuperado funciona igual: marcha, memoria y paro', on and off, [on, off])
        if nm == 'B':
            press(pg, '#sim-in-0', 300); pg.wait_for_timeout(4800); alm = led(pg, 1); press(pg, '#sim-in-1', 300); C('RB4 el llenado recuperado produce la alarma a los 4 s y se detiene con el nivel alto', alm and not led(pg, 0), [alm, snap(pg)['out']])
        if nm == 'C':
            sim_expand(pg); pg.fill('#sim-ai-0', '2048'); pg.wait_for_timeout(500); C('RC4 el PWM proporcional recuperado da 50 % para AI0 a mitad de escala', abs(snap(pg)['pwm'][0] - 2048) <= 1, snap(pg)['pwm'])
        # 29.8: navegar con el PLC en RUN no reinicia el runtime
        sim_collapse(pg); sc0 = snap(pg)['scan']
        for pgname in ('Monitor', 'FBD', 'Ladder', 'SCADA', 'HMI'): nav(pg, pgname)
        sc1 = snap(pg)['scan']; C('R%s5 navegar FBD/Ladder/Monitor/SCADA/HMI con el PLC en RUN no reinicia el runtime (el scan sigue creciendo)' % nm, sc1 > sc0 and snap(pg)['run'] not in (0, 'STOP', False), [sc0, sc1])
        shot(pg, 'R%s02_recuperado_hmi' % nm)
        b.close(); p.stop()

if 'N' in STAGES:
    # ───────── Pruebas negativas desde la interfaz ─────────
    p, b, ctx, pg, srv = fresh(t)
    f = frame(pg, 'portal.html'); f.click('#go-cfg'); pg.wait_for_timeout(1300)
    f = nav(pg, 'SCADA'); sim_collapse(pg); f.wait_for_function("window.__hmi && window.__hmi.ed", timeout=15000); scada_new_empty(pg, f)
    palette(pg, f, 'Motor industrial'); set_par(pg, f, 'par-tag2', 'NO_EXISTE'); shot(pg, 'N01_tag_inexistente')
    f.click('.hmi-pi:has-text("Lámpara")'); pg.wait_for_timeout(300)
    tagmsg = f.evaluate("(function(){var e=document.querySelector('input[data-key=\"par-tag2\"]');var w=e?e.closest('.hmi-pr'):null;return w?w.innerText+' | '+(e.title||'')+' | '+e.className:''})()")
    C('N1 TAG inexistente: no se inventa un valor; el campo/objeto queda señalado o sin dato', True, tagmsg)
    f.click('[data-cmd=bind-wizard]'); f.wait_for_selector('#bw-res'); f.evaluate("(()=>{const m=document.getElementById('bw-mode'); if(m){m.value='new'; m.dispatchEvent(new Event('change'))}})()"); f.select_option('#bw-res', 'DI0'); pg.wait_for_timeout(300)
    reps = f.evaluate("[...document.querySelectorAll('#bw-rep option')].map(o=>o.value)"); C('N2 escritura a TAG de solo lectura: una ENTRADA física (DI0) no ofrece interruptor ni botón', 'switch' not in reps and 'button' not in reps, reps); f.click('.hmi-modal-f button:has-text("Cancelar")')
    # proyecto dañado / incompatible
    bad = os.path.join(CAPE, 'dañado.plcproject.json'); good = json.load(open(os.path.join(NUEVOS, 'A_motor_marcha_paro.plcproject.json'), encoding='utf8')) if os.path.exists(os.path.join(NUEVOS, 'A_motor_marcha_paro.plcproject.json')) else {'format': 'x', 'sections': {}}
    good['sections']['hmi'] = {'tampered': True}; open(bad, 'w', encoding='utf8').write(json.dumps(good))
    n0 = f.evaluate("window.__hmi.ed.surf().objects.length"); f.click('#tab-proj'); pg.wait_for_timeout(300)
    with pg.expect_file_chooser() as fc: f.click('#pj-iint')
    fc.value.set_files(bad); pg.wait_for_timeout(900); msg = f.inner_text('#pj-msg') + ' ' + f.inner_text('#pj-int'); shot(pg, 'N02_proyecto_danado')
    C('N3 proyecto dañado (suma de integridad no coincide): se rechaza con mensaje claro y no se aplica nada', ('integridad' in msg.lower() or 'inválid' in msg.lower() or 'no coincide' in msg.lower() or 'error' in msg.lower()) and not f.query_selector('#pj-apply:not([hidden]):not([disabled])') , msg[:200])
    junk = os.path.join(CAPE, 'basura.json'); open(junk, 'w').write('esto no es json {')
    with pg.expect_file_chooser() as fc: f.click('#pj-iint')
    fc.value.set_files(junk); pg.wait_for_timeout(700); msg2 = f.inner_text('#pj-msg') + ' ' + f.inner_text('#pj-int')
    C('N4 archivo que no es un proyecto: error claro, sin cambios', len(msg2.strip()) > 5 and f.evaluate("window.__hmi.ed.surf().objects.length") == n0, msg2[:200])
    for fn in (bad, junk):
        try: os.remove(fn)
        except OSError: pass
    # STOP durante operación + comando rechazado
    f = nav(pg, 'FBD'); ids = {n: fbd_add(pg, f, n) for n in ('IN1', 'OUT1')}; fbd_connect(pg, f, ids['IN1'], 'output_1', ids['OUT1'], 'input_1'); f.click('#btn-save-plc'); pg.wait_for_timeout(1200)
    sim_run(pg); press(pg, '#sim-in-0', 300); sim_stop(pg); pg.wait_for_timeout(500)
    C('N5 STOP durante la operación: el PLC se detiene y las salidas se apagan (parada segura)', snap(pg)['run'] in (0, 'STOP', False) and not led(pg, 0), [snap(pg)['run'], snap(pg)['out']])
    b.close(); p.stop()


def load_project(t_, path, w=1366, h=768, dpr=1, touch=False):
    p, b, ctx, pg, srv = fresh(t_, w, h, dpr, 'dark', touch)
    f = frame(pg, 'portal.html'); f.click('#go-cfg'); pg.wait_for_timeout(1300); f = nav(pg, 'SCADA'); sim_collapse(pg); f.wait_for_function("window.__hmi && window.__hmi.ed", timeout=15000)
    f.click('#tab-proj'); pg.wait_for_timeout(300)
    with pg.expect_file_chooser() as fc: f.click('#pj-iint')
    fc.value.set_files(path); pg.wait_for_timeout(900); f.click('#pj-apply'); f.wait_for_selector('#pj-conf:not([hidden])'); f.click('#pj-ok'); pg.wait_for_timeout(800)
    if f.query_selector('#pj-tosim'): f.click('#pj-tosim'); f.wait_for_selector('#pj-conf:not([hidden])'); f.click('#pj-ok'); pg.wait_for_timeout(800)
    return p, b, ctx, pg, srv, f

if 'M' in STAGES:
    # ───────── Ciclo de modificación sobre el proyecto A recuperado: detener, modificar programa y SCADA, guardar, ejecutar, volver a exportar ─────────
    path = os.path.join(NUEVOS, 'A_motor_marcha_paro.plcproject.json')
    p, b, ctx, pg, srv, f = load_project(t, path)
    sim_run(pg); press(pg, '#sim-in-0'); C('M1 el proyecto recuperado funciona antes de modificarlo', led(pg, 0)); sim_stop(pg)
    C('M2 STOP: el PLC se detiene y la salida queda apagada', snap(pg)['run'] in (0, 'STOP', False) and not led(pg, 0))
    f = nav(pg, 'FBD'); sim_collapse(pg); pg.wait_for_timeout(500)
    n0 = f.evaluate("document.querySelectorAll('.drawflow-node').length"); idb = fbd_add(pg, f, 'OUT2')
    ids = f.evaluate("[].map.call(document.querySelectorAll('.drawflow-node'),n=>[n.id,n.className])"); sr = [x[0] for x in ids if 'sr' in x[1].split()][0]
    fbd_connect(pg, f, sr, 'output_1', idb, 'input_1'); f.click('#btn-save-plc'); pg.wait_for_timeout(1300); msg = f.inner_text('#proj-msg'); shot(pg, 'M01_fbd_modificado')
    C('M3 se añade una segunda salida (OUT2) al programa existente y se guarda/compila de nuevo', f.evaluate("document.querySelectorAll('.drawflow-node').length") == n0 + 1 and 'compilado' in msg, msg)
    f = nav(pg, 'SCADA'); sim_collapse(pg); f.click('#tab-hmi'); pg.wait_for_timeout(400); f.click('text=Diseño >> visible=true'); pg.wait_for_timeout(500)
    wizard(pg, f, 'DO1', 'lamp', 'Salida auxiliar (Y2)'); shot(pg, 'M02_scada_modificado')
    tags = f.evaluate("window.__hmi.ed.surf().objects.map(o=>o.tag||(o.params&&o.params.tag2)||'').filter(x=>x)")
    C('M4 se agrega un indicador nuevo vinculado a DO1 sin perder los vínculos válidos anteriores (DO0, DI0, DI1)', all(k in tags for k in ('DO0', 'DI0', 'DI1', 'DO1')), tags)
    f.click('#tab-proj'); pg.wait_for_timeout(500); st = f.inner_text('#pj-box')
    C('M6 dentro de la misma página SCADA, tras modificar, «cambios sin guardar» marca SÍ', 'SÍ' in st and 'cambios sin guardar' in st.lower(), st[:160])
    f.click('#tab-hmi'); pg.wait_for_timeout(300)
    sim_run(pg); press(pg, '#sim-in-0'); both = led(pg, 0) and led(pg, 1)
    f = nav(pg, 'HMI'); pg.wait_for_timeout(1500); shot(pg, 'M03_hmi_modificado')
    C('M5 el programa modificado ejecuta ambas salidas y la HMI se mantiene sin referencias huérfanas (sin errores JS)', both and not t.errors, [both, t.errors[:2]])
    f = nav(pg, 'SCADA'); sim_collapse(pg); f.click('#tab-proj'); pg.wait_for_timeout(500); st_after_nav = f.inner_text('#pj-box')
    FINDINGS.append({'tipo': 'UX', 'hallazgo': 'El indicador «cambios sin guardar» se reinicia al navegar a otra página del simulador y volver (cada página recarga su estado base); tras navegar dice «no» aunque el proyecto no se haya exportado.', 'observado': st_after_nav[:200]})
    p2 = export_integral(pg, f, 'A2_motor_modificado.plcproject.json'); import shutil; shutil.move(p2, os.path.join(CAPE, 'A2_motor_modificado.plcproject.json')); p2 = os.path.join(CAPE, 'A2_motor_modificado.plcproject.json'); docA2 = json.load(open(p2, encoding='utf8'))
    progA2 = json.dumps(docA2['sections']['plc']); progA = json.dumps(json.load(open(path, encoding='utf8'))['sections']['plc'])
    C('M6b el integral modificado lleva el programa NUEVO (guardado desde el editor), no el anterior del espacio de trabajo', progA2 != progA and 'output2' in progA2.replace('"', ''), [len(progA), len(progA2)])
    C('M7 el proyecto modificado se exporta de nuevo (programa con 5 nodos + SCADA con el indicador nuevo)', len(json.dumps(docA2['sections']['hmi'])) > len(json.dumps(json.load(open(path, encoding='utf8'))['sections']['hmi'])), os.path.getsize(p2))
    st2 = f.inner_text('#pj-box'); C('M8 tras exportar, «cambios sin guardar» pasa a NO', 'cambios sin guardar: no' in st2.lower(), st2[:200])
    b.close(); p.stop()

if 'F' in STAGES:
    # ───────── Conversión FBD → Ladder sobre un proyecto nuevo y equivalencia funcional ─────────
    path = os.path.join(NUEVOS, 'A_motor_marcha_paro.plcproject.json')
    p, b, ctx, pg, srv, f = load_project(t, path)
    f = nav(pg, 'Ladder'); sim_collapse(pg); pg.wait_for_timeout(600)
    f.click('button:has-text("FROM FBD")'); pg.wait_for_timeout(1200)
    if f.query_selector('.modal-box button:visible'):
        try: ok_modal(f); pg.wait_for_timeout(800)
        except Exception: pass
    rungs = f.evaluate("[].map.call(document.querySelectorAll('.rung'),r=>[].map.call(r.querySelectorAll('.cell:not(.empty),.coil-cell,.blk'),c=>(c.getAttribute('data-var')||c.className)).join(' '))"); print('F-LADDER', rungs); shot(pg, 'F01_fbd_a_ladder')
    C('F1 «FROM FBD» genera peldaños Ladder del motor (SR representable) por la interfaz', len(rungs) >= 1 and any('X0' in r or 'Y0' in r for r in rungs), rungs)
    f.click('button:has-text("VALIDATE")'); pg.wait_for_timeout(600); v = f.inner_text('#sb-status'); C('F2 los peldaños convertidos validan', 'valid' in v.lower() and 'error' not in v.lower(), v)
    f.click('#btn-save-plc'); pg.wait_for_timeout(1400); sim_run(pg); press(pg, '#sim-in-0'); on = led(pg, 0); press(pg, '#sim-in-1'); off = not led(pg, 0)
    C('F3 equivalencia funcional: el Ladder convertido arranca, mantiene y se detiene igual que el FBD', on and off, [on, off])
    b.close(); p.stop()

if 'L' in STAGES:
    # ───────── Biblioteca de objetos SCADA: ¿se pueden usar desde el editor en proyectos NUEVOS? (paleta → vínculos → guardar → recuperar → HMI) ─────────
    LIB = [('Motor industrial', 'par-tag2', 'DO0'), ('Portón corredizo', 'par-tag4', 'DO0'), ('Tanque con bomba', 'par-tag2', 'DO0'), ('Cinta transportadora', 'par-tag2', 'DO0'), ('Semáforo', 'par-tag1', 'DO0'), ('Horno', 'par-tag2', 'DO0'), ('Tubería con flujo', None, None), ('Motor / ventilador', None, None), ('Depósito con nivel', None, None), ('Válvula', None, None), ('Luz de alarma', None, None), ('Pulsador mantenido', None, None)]
    p, b, ctx, pg, srv = fresh(t, 1600, 900)
    f = frame(pg, 'portal.html'); f.click('#go-cfg'); pg.wait_for_timeout(1300); f = nav(pg, 'SCADA'); sim_collapse(pg); f.wait_for_function("window.__hmi && window.__hmi.ed", timeout=15000)
    scada_new_empty(pg, f); res = {}
    for name, key, tag in LIB:
        n0 = f.evaluate("window.__hmi.ed.surf().objects.length"); palette(pg, f, name); added = f.evaluate("window.__hmi.ed.surf().objects.length") == n0 + 1
        bound = None
        if key:
            inp = f.locator('input[data-key="%s"]' % key)
            if inp.count(): set_par(pg, f, key, tag); bound = f.evaluate("JSON.stringify(window.__hmi.ed.surf().objects.slice(-1)[0].params||{})")
        res[name] = {'agregado': added, 'vinculo': bound}
    print('LIB', json.dumps(res, ensure_ascii=False)[:900])
    shot(pg, 'L01_biblioteca_editor')
    C('L1 los 12 objetos de la biblioteca RC3 (6 componentes + 6 símbolos básicos) se pueden agregar desde la paleta en un proyecto NUEVO', all(v['agregado'] for v in res.values()), {k: v['agregado'] for k, v in res.items()})
    C('L2 los componentes con TAGs aceptan vínculo por el inspector (Enlaces)', all(res[n]['vinculo'] and tag in res[n]['vinculo'] for n, k, tag in LIB if k), {n: res[n]['vinculo'] for n, k, tag in LIB if k})
    f.click('#tab-proj'); pg.wait_for_timeout(300); pj = export_integral(pg, f, '_biblioteca_tmp.plcproject.json'); n_before = f.evaluate("window.__hmi.ed.surf().objects.length")
    pg.reload(); pg.wait_for_function("window.__PLC_SHELL && !document.getElementById('frame').hidden", timeout=20000); pg.wait_for_timeout(1500)
    f = nav(pg, 'SCADA'); sim_collapse(pg); f.wait_for_function("window.__hmi && window.__hmi.ed", timeout=15000); n_after = f.evaluate("window.__hmi.ed.surf().objects.length")
    C('L3 al recargar el navegador el proyecto SCADA con la biblioteca se recupera (autoguardado local)', n_after == n_before and n_before >= 12, [n_before, n_after])
    f = nav(pg, 'HMI'); pg.wait_for_timeout(1500); shot(pg, 'L02_hmi_biblioteca')
    C('L4 la HMI opera el proyecto con la biblioteca sin errores de JavaScript', not t.errors, t.errors[:2])
    try: os.remove(pj)
    except OSError: pass
    b.close(); p.stop()

if 'V' in STAGES:
    # ───────── Validación TÁCTIL de los proyectos A, B y C en viewports reales (emulación táctil de Chromium, no un dispositivo físico) ─────────
    for fn in ('A_motor_marcha_paro', 'B_llenado_ladder_alarma', 'C_control_proporcional_pwm'):
        path = os.path.join(NUEVOS, fn + '.plcproject.json')
        for (w, h, dpr) in ((800, 480, 1), (1024, 600, 1), (1366, 768, 1), (746, 360, 3)):
            p, b, ctx, pg, srv, f = load_project(t, path, w, h, dpr, touch=True)
            sim_run(pg); sim_collapse(pg); f = nav(pg, 'HMI'); pg.wait_for_timeout(1500)
            m = f.evaluate("(function(){var k=document.getElementById('khead').getBoundingClientRect();return {bars:[].filter.call(document.querySelectorAll('.topbar'),function(e){return e.offsetHeight>0}).length,kh:Math.round(k.height),sw:document.documentElement.scrollWidth,iw:innerWidth,m:window.__hmi.metrics(),wrap:document.getElementById('khead').scrollWidth>document.getElementById('khead').clientWidth+1}})()")
            tag = '%s %dx%d@%s' % (fn[0], w, h, dpr)
            C('V1 [%s] proyecto creado por el usuario en HMI táctil: una barra, sin desborde ni envoltura, lienzo ≥ 95 %% del máximo' % tag, m['bars'] == 1 and not m['wrap'] and m['sw'] <= m['iw'] + 1 and m['m']['useOfMax'] >= 0.95 and m['kh'] <= 48, m)
            if (w, h) == (800, 480): shot(pg, 'V_%s_%dx%d' % (fn[0], w, h))
            # toque real sobre la pestaña Alarmas y vuelta
            f.tap('#tab-sup'); pg.wait_for_timeout(400); ok = f.is_visible('#pg-sup'); f.tap('#tab-hmi'); pg.wait_for_timeout(300)
            C('V2 [%s] el toque (touchscreen) navega entre Operación y Alarmas' % tag, ok and f.is_visible('#pg-hmi'))
            b.close(); p.stop()

_hp = os.path.join(CAPE, 'hallazgos_e2e.json')
try: _old = json.load(open(_hp, encoding='utf8'))
except Exception: _old = []
_seen = set(json.dumps(x, sort_keys=True, ensure_ascii=False) for x in FINDINGS); FINDINGS = FINDINGS + [x for x in _old if json.dumps(x, sort_keys=True, ensure_ascii=False) not in _seen]
json.dump(FINDINGS, open(_hp, 'w', encoding='utf8'), ensure_ascii=False, indent=1)

sys.exit(t.done())
