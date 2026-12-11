#!/usr/bin/env python3
"""E10-S1 — Asistente «Vincular con el PLC…», banner de Diseño y PWM en objetos SCADA (Chromium REAL, simulador).
Navegador + runtime virtual. NO valida firmware ni hardware."""
import sys, os, json
sys.path.insert(0, os.path.dirname(__file__))
from hmi_common import *
srv, base = serve(); t = T('E10-S1 asistente de vinculación, banner de Diseño y PWM en SCADA (Chromium real)'); C = t.check
def prog(nodes): 
    d = {}
    for n in nodes: d[str(n['id'])] = {'id': n['id'], 'name': n['name'], 'data': n.get('data', {}), 'class': n['name'], 'html': '', 'typenode': False, 'inputs': {}, 'outputs': {'output_1': {'connections': []}}, 'pos_x': 0, 'pos_y': 0}
    return {'drawflow': {'Home': {'data': d}}}
PWM = prog([{'id': 1, 'name': 'pwm', 'data': {'out': '1', 'value': '2048'}}])
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    ctx = b.new_context(viewport={'width': 1366, 'height': 800}); pg = ctx.new_page(); t.watch(pg)
    pg.add_init_script("try{if(!sessionStorage.getItem('__f')){localStorage.removeItem('plc-core-mde.hmi.project');sessionStorage.setItem('__f','1')}}catch(e){}")
    pg.goto(base + 'simulador.html'); pg.wait_for_timeout(1200)
    pg.evaluate("__PLC_SHELL.go('scada.html')"); pg.wait_for_timeout(1500)
    f = [x for x in pg.frames if x.url.split('?')[0].endswith('/scada.html')][0]
    f.wait_for_function("window.__hmi && window.__hmi.ed", timeout=15000)
    f.evaluate("(()=>{const m=document.getElementById('mode'); m.value='design'; m.dispatchEvent(new Event('change'));})()"); pg.wait_for_timeout(500)
    # banner de Diseño
    C('Diseño: banner de valores de demostración / sin datos del PLC y acceso a «Ver en vivo»', f.evaluate("(()=>{const e=document.querySelector('[data-dbar]');return !!e && e.offsetParent!==null && /DEMOSTRACI|no muestran dat/i.test(e.textContent) && !!e.querySelector('[data-cmd=see-live]')})()"))
    C('Diseño: botón del asistente visible', f.evaluate("!!document.querySelector('[data-cmd=bind-wizard]') && document.querySelector('[data-cmd=bind-wizard]').offsetParent!==null"))
    # programa PWM 50 % en Y2 y RUN
    pg.evaluate("__PLC_SHELL.loadProgram(%s)" % json.dumps(PWM)); pg.evaluate("__PLC_SHELL.plcRun()"); pg.wait_for_timeout(600)
    # --- asistente: nuevo objeto vinculado a PW1 (barra proporcional)
    n0 = f.evaluate("window.__hmi.ed.surf().objects.length")
    f.click('[data-cmd=bind-wizard]'); f.wait_for_selector('#bw-res', timeout=3000)
    opts = f.evaluate("[...document.querySelectorAll('#bw-res option')].map(o=>o.value)")
    C('el asistente ofrece solo recursos del registro real (DI/DO/PW/AI/VC/VS…)', all(k in opts for k in ['DI0', 'PW0', 'PW3', 'V0']) and len(opts) >= 35 and 'PW4' not in opts, opts[:6])
    f.select_option('#bw-res', 'PW1'); f.evaluate("document.getElementById('bw-res').dispatchEvent(new Event('change'))")
    reps = f.evaluate("[...document.querySelectorAll('#bw-rep option')].map(o=>o.value)")
    C('PW1 ofrece representaciones proporcionales (barra, medidor, valor) y lámpara', 'bar' in reps and 'gauge' in reps and 'display' in reps, reps)
    C('PW1 (solo lectura) NO ofrece interruptor ni botón', 'switch' not in reps and 'button' not in reps, reps)
    f.fill('#bw-label', 'Salida PWM 2'); f.select_option('#bw-rep', 'bar')
    f.click('.hmi-modal-f button:has-text("Aplicar y ver en vivo")'); pg.wait_for_timeout(1200)
    C('se agregó un objeto', f.evaluate("window.__hmi.ed.surf().objects.length") == n0 + 1)
    o = f.evaluate("(()=>{const o=window.__hmi.ed.surf().objects.slice(-1)[0];return {type:o.type,tag:o.tag,label:o.label}})()")
    C('el objeto usa el TAG del registro (PW1) con la etiqueta dada', o['type'] == 'bar' and o['tag'] == 'PW1' and o['label'] == 'Salida PWM 2', o)
    mode = f.evaluate("document.getElementById('mode').value")
    C('«ver en vivo» pasa a Operación simulada (sin PIN)', str(mode) in ('operate', 'preview'), mode)
    # valor en vivo: el PWM 2048 ≈ 50 %
    pw = pg.evaluate("(()=>{const s=ScadaSim.snapshot(Math.floor(performance.now()));return [s.pwm[1], s.pm]})()")
    C('runtime virtual: canal Y2 PWM = 2048 y máscara pm incluye Y2', pw[0] == 2048 and (pw[1] & 2) == 2, pw)
    # mismo recurso en otro objeto gráfico (lámpara) + valor numérico
    for rep in ('lamp', 'display'):
        f.evaluate("(()=>{const m=document.getElementById('mode'); m.value='design'; m.dispatchEvent(new Event('change'));})()"); pg.wait_for_timeout(300)
        f.click('[data-cmd=bind-wizard]'); f.wait_for_selector('#bw-res'); f.evaluate("(()=>{const m=document.getElementById('bw-mode'); m.value='new'; m.dispatchEvent(new Event('change'))})()")
        f.select_option('#bw-res', 'PW1'); f.evaluate("document.getElementById('bw-res').dispatchEvent(new Event('change'))"); f.select_option('#bw-rep', rep)
        f.click('.hmi-modal-f button:has-text("Aplicar")'); pg.wait_for_timeout(300)
    tags = f.evaluate("window.__hmi.ed.surf().objects.filter(o=>o.tag==='PW1').map(o=>o.type)")
    C('el mismo recurso PW1 se usa en barra, lámpara y valor a la vez', sorted(tags) == ['bar', 'display', 'lamp'], tags)
    # entrada digital → lámpara y comando VC → interruptor (sólo RW)
    f.click('[data-cmd=bind-wizard]'); f.wait_for_selector('#bw-res'); f.evaluate("(()=>{const m=document.getElementById('bw-mode'); m.value='new'; m.dispatchEvent(new Event('change'))})()")
    f.select_option('#bw-res', 'V0'); f.evaluate("document.getElementById('bw-res').dispatchEvent(new Event('change'))")
    reps = f.evaluate("[...document.querySelectorAll('#bw-rep option')].map(o=>o.value)"); C('comando virtual V0 (RW) ofrece interruptor y botón', 'switch' in reps and 'button' in reps, reps)
    f.select_option('#bw-rep', 'switch'); f.click('.hmi-modal-f button:has-text("Aplicar")'); pg.wait_for_timeout(300)
    C('el interruptor quedó enlazado a V0', f.evaluate("window.__hmi.ed.surf().objects.some(o=>o.type==='switch'&&o.tag==='V0')"))
    f.click('[data-cmd=bind-wizard]'); f.wait_for_selector('#bw-res'); f.evaluate("(()=>{const m=document.getElementById('bw-mode'); m.value='new'; m.dispatchEvent(new Event('change'))})()")
    f.select_option('#bw-res', 'DI0'); f.evaluate("document.getElementById('bw-res').dispatchEvent(new Event('change'))")
    reps = f.evaluate("[...document.querySelectorAll('#bw-rep option')].map(o=>o.value)"); C('entrada física DI0 NO ofrece interruptor/botón (no se escribe una entrada)', 'switch' not in reps and 'button' not in reps and 'lamp' in reps, reps)
    f.click('.hmi-modal-f button:has-text("Cancelar")'); pg.wait_for_timeout(200)
    C('Cancelar no agrega objetos', f.evaluate("window.__hmi.ed.surf().objects.length") == n0 + 4)
    # operación: el interruptor V0 actúa por el mecanismo de comandos (bit VC0), nunca escribe salidas directamente
    f.evaluate("(()=>{const m=document.getElementById('mode'); m.value='operate'; m.dispatchEvent(new Event('change'));})()"); pg.wait_for_timeout(1500)
    C('PLC sigue en RUN tras pasar a Operación (no hay auto-RUN ni STOP)', 'RUN' in str(pg.evaluate("__PLC_SHELL.plcMode()")).upper())
    C('sin errores de JavaScript', not t.errors, t.errors[:3])
    b.close()
sys.exit(t.done())
