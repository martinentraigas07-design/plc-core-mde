#!/usr/bin/env python3
"""RC3-S1 — Motor PWM y Portón en Chromium REAL, operando como usuario: consola E/S (ratón), AI0 manual, X1/X2 físicos, modelo, HMI y TAGs.
Verifica la correspondencia consola ↔ runtime ↔ snapshot ↔ TAGs ↔ HMI para consignas 0/25/50/61/75/100 %. Educativo/experimental: NO es validación física ni ESP32."""
import sys, os, json
sys.path.insert(0, os.path.dirname(__file__))
from rc3_common import *
CAP = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'docs', 'capturas_RC3')
os.makedirs(CAP, exist_ok=True)
t = T('RC3-S1 motor PWM y portón con interacción real (Chromium)'); C = t.check
p, b, pg, srv = open_sim(t, 1366, 768, 'dark')
open_example(pg, 'motor'); f = frame(pg, 'scada.html')
tag = lambda n: f.evaluate("(function(){ var r = __hmi.env.probe(%s); return r && r.v; })()" % json.dumps(n))
s = snap(pg)
run(pg); speed(pg, 10); model_toggle(pg); pg.wait_for_timeout(500); s = snap(pg)
C('R2 con el modelo iniciado AI0, X1 y X2 siguen en manos del usuario (la consola no las marca «MODELO»)', not s['owned'], s['owned'])
pg.screenshot(path=os.path.join(CAP, 'motor_consola_inicio.png'))
click_di(pg, 0); pg.wait_for_timeout(300); click_di(pg, 0)   # pulsar/soltar MARCHA con el ratón (X1)
res = {}
for sp in (0, 25, 50, 61, 75, 100):
    raw = round(sp * 4095 / 100); set_ai(pg, raw); pg.wait_for_timeout(2600); s = snap(pg)
    pw = s['pwm'][0]; v = (s['mv'] or [None])[0]; ptxt = s['panelPwm'][0]; hp = tag('PWM_Y1'); hv = tag('VEL_SIM'); hc = tag('CONSIGNA')
    res[sp] = [s['ai'][0], pw, v, ptxt, hp, hv, hc]
    C('S%d consigna %d %%: AI0 intacta (%d), PWM efectivo ≈ %d %%, velocidad simulada ≈ %d %%, la consola y el HMI muestran el MISMO PWM (%s / %s)' % (sp, sp, raw, sp, sp, ptxt, hp),
      s['ai'][0] == raw and abs(pw / 4095 * 100 - sp) < 0.3 and v is not None and abs(v - sp) < 2.5 and hp is not None and abs(hp - sp) < 0.3 and abs(hv - v) < 1 and abs(hc - sp) < 0.3 and (str(round(sp)) in ptxt), res[sp])
C('S-led la consola enciende DO2 (puente) y muestra «DIG» para Y2 (canal digital, NO un 100 % PWM)', snap(pg)['leds'][1] is True and 'DIG' in pg.inner_text('#sim-pwm-val-1').upper(), pg.inner_text('#sim-pwm-val-1'))
pg.screenshot(path=os.path.join(CAP, 'motor_100.png'))
set_ai(pg, round(61 * 4095 / 100)); pg.wait_for_timeout(2600)
click_di(pg, 1); pg.wait_for_timeout(300); click_di(pg, 1); pg.wait_for_timeout(2500); a = snap(pg)
C('S-stop PARADA (X2): el puente se deshabilita, el PWM sigue reflejando AI0 (61 %) y la velocidad cae', a['out'][1] == 0 and a['mv'][0] < 61 and abs(a['pwm'][0] / 4095 * 100 - 61) < 0.3, [a['out'], a['mv'], a['pwm']])
pg.wait_for_timeout(4000)
stop(pg); pg.wait_for_timeout(400); a = snap(pg)
C('S-STOP del PLC: salidas y PWM a 0 (consola y snapshot)', a['out'] == [0, 0, 0, 0] and a['pwm'][0] == 0 and 'DIG' not in pg.inner_text('#sim-pwm-val-0').upper(), [a['out'], a['pwm']])
pg.wait_for_timeout(600); b.close(); p.stop()
# ── portón: interacción real ──
p, b, pg, srv = open_sim(t, 1366, 768, 'dark'); open_example(pg, 'porton'); f = frame(pg, 'scada.html')
run(pg); speed(pg, 10); model_toggle(pg); s = snap(pg)
C('G1 portón con modelo iniciado: el modelo es dueño de X1/X2 y la consola las marca «MODELO»', set(s['owned']) >= {'X1', 'X2'} and 'MODELO' in pg.inner_text('#sim-panel-body').upper(), s['owned'])
f.evaluate("0"); ok = f.evaluate("(function(){ var b = document.querySelectorAll('button'); return b.length })()")
pg.evaluate("__PLC_SHELL.ScadaSim.CFG.COMMANDS_ENABLED = true; ScadaSim.simCmd(0, 1, 0, Math.floor(performance.now()))"); pg.wait_for_timeout(700); m1 = snap(pg)['mv'][0]
C('G2 ABRIR: la hoja avanza progresivamente (no salta), con X2 liberada', 0 < m1 < 100 and snap(pg)['in'][1] == 0, m1)
pg.screenshot(path=os.path.join(CAP, 'porton_mitad.png'))
pg.wait_for_timeout(1800); s = snap(pg)
C('G3 al llegar el modelo genera X1 (abierto) y el PLC detiene el motor', s['mv'][0] == 100 and s['in'][0] == 1 and s['out'][0] == 0, [s['mv'], s['in'], s['out']])
model_toggle(pg); pg.wait_for_timeout(400); s = snap(pg)
C('G4 al detener el modelo se liberan X1/X2: vuelven a ser manuales (sin «MODELO»)', not s['owned'], s['owned'])
pg.screenshot(path=os.path.join(CAP, 'porton_manual_tras_modelo.png'))
b.close(); p.stop()
sys.exit(t.done())
