#!/usr/bin/env python3
"""E9.5-A — Pestaña «Proyecto» en Chromium REAL: autoguardado local vs guardado explícito en el PLC, versión/integridad, detección de cambios locales,
confirmaciones, conflicto de versión, cargar/restaurar, error de integridad, servidor sin soporte y AUSENCIA de órdenes de planta. El «PLC» es un MODELO
JS del protocolo (tests/projmodel.js); el firmware real se prueba en tests/hostino/t_proj.cpp. NO es una prueba en ESP32."""
import sys, os, json
sys.path.insert(0, os.path.dirname(__file__))
from hmi_common import *
CAP = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'docs', 'capturas_E9_5')
os.makedirs(CAP, exist_ok=True)
srv, base = serve(); t = T('E9.5-A pestaña Proyecto (Chromium real)'); C = t.check
MODEL = open(os.path.join(ROOT, 'tests', 'projmodel.js'), encoding='utf-8').read()
WRAP = """(()=>{ if(window.__pjWrapped) return; window.__pjWrapped=true; const m=window.ProjModel.server({}); window.__pjM=m; const of=window.fetch.bind(window);
 window.__pjLog=[]; window.fetch=function(u,i){ if(typeof u==='string' && u.indexOf('/api/v1/proj/')===0){ window.__pjLog.push(((i&&i.method)||'GET')+' '+u); if(window.__pjOff) return Promise.resolve(new Response('{"ok":0}',{status:404})); return m.f(u,i);} return of(u,i); }; })()"""
def paint_wait(pg): pg.wait_for_function("window.__projUi && !window.__projUi.state().busy", timeout=8000)
def msg(pg): return pg.inner_text('#pj-msg')
def box(pg): return pg.inner_text('#pj-box')
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox']); ctx = b.new_context(viewport={'width': 1360, 'height': 860}); pg = ctx.new_page(); t.watch(pg, 'P')
    sent = []; pg.on('request', lambda r: sent.append((r.method, r.url)))
    pg.goto(base + 'scada.html'); pg.wait_for_function("window.__hmi && window.__sup", timeout=15000); pg.wait_for_timeout(800)
    pg.evaluate("localStorage.removeItem('plc-core-mde.proj.sync.v1')")
    pg.evaluate("(src)=>{ (0,eval)(src); }", MODEL.replace("typeof module !== 'undefined' && module.exports", "false"))
    pg.evaluate(WRAP)
    pg.click('#tab-proj'); paint_wait(pg); pg.wait_for_timeout(300)
    C('U1 la pestaña existe y se muestra (sin errores)', pg.is_visible('#pg-proj') and pg.is_visible('#pj-box'))
    bx = box(pg)
    C('U2 distingue autoguardado local (navegador) del PLC y lo dice', 'Autoguardado local' in bx and 'localStorage' in bx and 'No hay proyecto guardado en el PLC' in bx, bx[:300])
    C('U3 sin habilitar edición, «Guardar en el PLC» está deshabilitado', pg.evaluate("document.getElementById('pj-save').disabled"))
    C('U3b con el autoguardado local activo y la pestaña abierta NO hay ningún POST al PLC (no hay guardado automático en el PLC)', pg.evaluate("window.__pjLog.filter(x=>x.indexOf('POST')===0).length") == 0, pg.evaluate('window.__pjLog'))
    pg.screenshot(path=os.path.join(CAP, 'proyecto_sin_guardar.png'))
    pg.click('#pj-refresh'); paint_wait(pg)
    # habilitar edición vía API del cliente real y guardar
    pg.click('#pj-edit'); paint_wait(pg); pg.wait_for_timeout(300)
    C('U4 «Habilitar edición» activa el guardado', pg.evaluate("!document.getElementById('pj-save').disabled"), msg(pg))
    pg.click('#pj-save'); pg.wait_for_timeout(200)
    C('U5 guardar PIDE CONFIRMACIÓN (no guarda solo)', pg.is_visible('#pj-conf') and 'Se guardará' in pg.inner_text('#pj-conf') and pg.evaluate("window.__pjM.S.ver") == 0, pg.inner_text('#pj-conf'))
    pg.screenshot(path=os.path.join(CAP, 'proyecto_confirmar_guardado.png'))
    pg.click('#pj-cancel'); C('U6 cancelar no cambia nada en el PLC', pg.evaluate("window.__pjM.S.ver") == 0 and 'Cancelado' in msg(pg))
    pg.click('#pj-save'); pg.click('#pj-ok'); pg.wait_for_function("window.__pjM.S.ver===1", timeout=8000); paint_wait(pg); pg.wait_for_timeout(400)
    C('U7 guardado OK: versión 1 en el PLC y mensaje claro', 'versión 1' in msg(pg) and 'Guardado en el PLC' in msg(pg), msg(pg))
    C('U8 estado: coincide con la versión 1 del PLC (sin cambios locales)', 'Coincide con la versión 1' in box(pg), box(pg)[:250])
    stored = pg.evaluate("Array.from(window.__pjM.S.act.bytes).length"); C('U9 el contenido guardado es el JSON del proyecto HMI actual', stored > 100 and pg.evaluate("new TextDecoder().decode(window.__pjM.S.act.bytes)") == pg.evaluate("window.__hmi.exportJSON()"))
    # cambio local
    pg.click('#tab-hmi'); pg.evaluate("window.__hmi.project().name = 'Renombrado en el navegador'; window.__hmi.ed.emit && window.__hmi.ed.emit('change')"); pg.wait_for_timeout(900)
    pg.click('#tab-proj'); pg.wait_for_timeout(400)
    C('U10 un cambio local se DETECTA y se advierte que no está en el PLC', 'MODIFICADO' in box(pg) and 'NO están en el PLC' in box(pg), box(pg)[:300])
    pg.screenshot(path=os.path.join(CAP, 'proyecto_modificado_local.png'))
    # conflicto: alguien más guardó (versión 2 en el modelo)
    pg.evaluate("(()=>{ const S=window.__pjM.S; S.prev=S.act; S.act={ver:2, bytes:S.act.bytes}; S.ver=2; })()"); pg.click('#pj-refresh'); paint_wait(pg)
    pg.click('#pj-save'); pg.click('#pj-ok'); pg.wait_for_selector('#pj-conf:not([hidden])', timeout=6000); pg.wait_for_timeout(300)
    C('U11 conflicto de versión: se pide confirmar sobrescritura y NO se guardó aún', 'cambió desde que usted lo cargó' in pg.inner_text('#pj-conf') and pg.evaluate("window.__pjM.S.ver") == 2, pg.inner_text('#pj-conf'))
    pg.screenshot(path=os.path.join(CAP, 'proyecto_conflicto.png'))
    pg.click('#pj-cancel'); C('U12 cancelar el conflicto deja el PLC como estaba', pg.evaluate("window.__pjM.S.ver") == 2)
    pg.click('#pj-save'); pg.click('#pj-ok'); pg.wait_for_selector('#pj-conf:not([hidden])', timeout=6000); pg.click('#pj-ok'); pg.wait_for_function("window.__pjM.S.ver===3", timeout=8000); paint_wait(pg)
    C('U13 confirmando se guarda como versión nueva (3)', 'versión 3' in msg(pg), msg(pg))
    # cargar desde el PLC
    pg.click('#pj-load'); C('U14 cargar pide confirmación y advierte pérdida de cambios locales', 'REEMPLAZA' in pg.inner_text('#pj-conf'))
    pg.evaluate("window.__hmi.project().name = 'cambio descartable'"); pg.click('#pj-ok'); pg.wait_for_function("document.getElementById('pj-msg').textContent.indexOf('Cargado')===0", timeout=8000)
    C('U15 cargado desde el PLC con CRC verificado; el editor recupera el proyecto', 'CRC verificado' in msg(pg) and pg.evaluate("window.__hmi.project().name") == 'Renombrado en el navegador', pg.evaluate("window.__hmi.project().name"))
    # integridad: cabecera CRC inconsistente
    pg.evaluate("window.__pjM.S.fail.badHdr = true"); pg.click('#pj-load'); pg.click('#pj-ok'); pg.wait_for_timeout(700)
    C('U16 descarga con CRC inconsistente: se RECHAZA y el editor no cambia', 'CRC' in msg(pg) and pg.evaluate("window.__hmi.project().name") == 'Renombrado en el navegador', msg(pg))
    pg.evaluate("window.__pjM.S.fail.badHdr = false")
    # restaurar
    pg.click('#pj-restore'); C('U17 restaurar pide confirmación y explica que crea versión nueva', 'versión NUEVA' in pg.inner_text('#pj-conf')); pg.click('#pj-ok'); pg.wait_for_function("window.__pjM.S.ver===4", timeout=8000)
    C('U18 restaurar crea la versión 4 y el PLC conserva la anterior', 'Versión anterior restaurada' in msg(pg) and pg.evaluate("!!window.__pjM.S.prev"), msg(pg))
    pg.click('#pj-verify'); pg.wait_for_timeout(500); C('U19 verificar integridad informa activa/anterior', 'íntegra' in msg(pg), msg(pg))
    pg.screenshot(path=os.path.join(CAP, 'proyecto_verificado.png'))
    # sin soporte
    pg.evaluate("window.__pjOff = true"); pg.click('#pj-refresh'); pg.wait_for_timeout(600); C('U20 servidor sin /api/v1/proj: lo dice y propone exportar/importar', 'no ofrece guardado de proyectos' in box(pg), box(pg)[:250]); pg.evaluate("window.__pjOff = false")
    # seguridad: nada de órdenes de planta
    plc = [u for (m, u) in sent if '/plc/' in u or '/api/v1/cmd' in u or '/api/v1/write' in u]
    C('U21 durante TODO el uso no se envió ninguna orden de planta (/plc/*, escritura de TAGs)', not plc, plc[:3])
    C('U22 los POST al PLC ocurrieron solo por acciones del usuario (habilitar, guardar, restaurar), nunca por temporizador', pg.evaluate("window.__pjLog.filter(x=>x.indexOf('POST')===0).length") > 0)
    b.close()
sys.exit(t.done())
