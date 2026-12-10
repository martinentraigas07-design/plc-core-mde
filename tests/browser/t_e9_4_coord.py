#!/usr/bin/env python3
"""E9.4 §2 — Coordinación entre pestañas SIN Web Locks (como en http://192.168.4.1, contexto no seguro) en Chromium real:
una sola escritora, lectoras de solo lectura, «tomar el control», cierre normal y abrupto de la escritora, y recuperación de lo persistido en IndexedDB real."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from hmi_common import *
srv, base = serve(); t = T('E9.4 coordinación entre pestañas sin Web Locks (Chromium real)'); C = t.check
NOLOCK = "try{Object.defineProperty(navigator,'locks',{value:undefined,configurable:true})}catch(e){}"
def ready(pg): pg.wait_for_function("window.__sup && window.__supUi", timeout=15000)
def role(pg): return pg.evaluate("window.__sup.role()")
def wait_role(pg, want, to=12000):
    try: pg.wait_for_function("w=>window.__sup.role()===w", arg=want, timeout=to); return True
    except Exception: return False
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox']); ctx = b.new_context(viewport={'width': 1300, 'height': 860}); ctx.add_init_script(NOLOCK)
    A = ctx.new_page(); t.watch(A, 'A'); A.goto(base + 'scada.html'); ready(A); A.wait_for_timeout(1200)
    B = ctx.new_page(); t.watch(B, 'B'); B.goto(base + 'scada.html'); ready(B); B.wait_for_timeout(1500)
    C('N0 el entorno simula contexto sin Web Locks', A.evaluate("navigator.locks === undefined") and A.evaluate("window.__sup.coordination().mode") == 'fence', A.evaluate("window.__sup.coordination()"))
    C('N1 dos pestañas sin Web Locks: exactamente una escritora', sorted([role(A), role(B)]) == ['reader', 'writer'], [role(A), role(B)])
    W, R = (A, B) if role(A) == 'writer' else (B, A)
    W.evaluate("window.__sup.alarms.add({name:'Nivel alto',tag:window.__hmi.opts.registry.byName('AI0').id,kind:'H',limit:80,deadband:5,priority:1})"); W.evaluate("window.__sup.housekeepingNow()"); W.wait_for_timeout(600)
    R.click('#tab-sup'); R.wait_for_timeout(500)
    C('N2 la lectora lo informa, indica la exclusión por tokens y ofrece «Tomar el control»', 'LECTORA' in R.inner_text('#sup-role') and 'tokens de propiedad' in R.inner_text('#sup-role') and R.is_visible('#sup-takeover'), R.inner_text('#sup-role')[:160])
    C('N3 en la lectora los botones de modificación están deshabilitados', R.evaluate("document.querySelector('#sup-new').disabled") and R.evaluate("document.querySelector('#sup-ackall').disabled"))
    thrown = R.evaluate("(()=>{try{window.__sup.alarms.add({name:'x',tag:window.__hmi.opts.registry.byName('AI0').id,kind:'H',limit:1,priority:2}); return false}catch(e){return /LECTORA/.test(e.message)}})()")
    C('N4 la API de la lectora rechaza modificar (no se pierde en silencio)', thrown)
    R.wait_for_timeout(6500)
    C('N5 la lectora relee la configuración que guardó la escritora (alarma visible)', R.evaluate("window.__sup.alarms.list().length") == 1, R.evaluate("window.__sup.alarms.list().length"))
    R.click('#sup-takeover'); R.wait_for_timeout(2500)
    C('N6 «Tomar el control» transfiere la escritura y la anterior pasa a lectora', wait_role(R, 'writer') and wait_role(W, 'reader', 6000), [role(A), role(B)])
    # cierre abrupto: la escritora actual deja de renovar (sin liberar nada)
    R.evaluate("window.__sup.tick=function(){return null}; window.__sup.housekeeping=function(){}")
    C('N7 cierre abrupto de la escritora: la otra asume el rol en pocos segundos', wait_role(W, 'writer', 15000), [role(A), role(B)])
    C('N8 la nueva escritora conserva la configuración y registra el relevo en el registro de eventos', W.evaluate("window.__sup.alarms.list().length") == 1 and W.evaluate("window.__sup.alarms.events({type:'SYSTEM'}).some(e=>/ESCRITORA/.test(e.reason))"))
    # con Web Locks (localhost es contexto seguro): «tomar el control» con steal y cierre normal con relevo
    ctx2 = b.new_context(viewport={'width': 1300, 'height': 860}); A2 = ctx2.new_page(); t.watch(A2, 'A2'); A2.goto(base + 'scada.html'); ready(A2); A2.wait_for_timeout(1200)
    B2 = ctx2.new_page(); t.watch(B2, 'B2'); B2.goto(base + 'scada.html'); ready(B2); B2.wait_for_timeout(1500)
    C('N9 con Web Locks: modo weblocks, una escritora y una lectora', A2.evaluate("window.__sup.coordination().mode") == 'weblocks' and sorted([role(A2), role(B2)]) == ['reader', 'writer'], [role(A2), role(B2)])
    W2, R2 = (A2, B2) if role(A2) == 'writer' else (B2, A2)
    R2.evaluate("window.__sup.takeOver()"); C('N10 con Web Locks «tomar el control» (steal) transfiere la escritura', wait_role(R2, 'writer', 8000) and wait_role(W2, 'reader', 8000), [role(A2), role(B2)])
    R2.evaluate("window.__sup.stop()"); C('N11 con Web Locks el cierre ordenado de la escritora deja que la lectora asuma', wait_role(W2, 'writer', 12000), [role(A2), role(B2)])
    b.close()
sys.exit(t.done())
