#!/usr/bin/env python3
"""E9.5 §2 — Exclusión por tokens de propiedad (fencing) sobre IndexedDB REAL (Chromium): varias pestañas del mismo perfil, transacciones reales."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from hmi_common import *
srv, base = serve(); t = T('E9.5 exclusión por tokens sobre IndexedDB real (Chromium)'); C = t.check
DB = 'fence-test-%d' % int(time.time() * 1000)
def mk(ctx, tag):
    pg = ctx.new_page(); t.watch(pg, tag); pg.goto(base + 'scada.html'); pg.wait_for_function("window.ScadaHist && window.ScadaHist.IdbBackend", timeout=15000)
    pg.evaluate("async n=>{ window.__b = window.ScadaHist.IdbBackend(n); const r = await window.__b.open(); return r.ok; }", DB); return pg
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox']); ctx = b.new_context()
    P = [mk(ctx, 'P%d' % i) for i in range(6)]
    # I1 adquisición simultánea: barrera por reloj, 6 pestañas compiten con compara-y-cambia (registro vacío)
    # alternativa segura: una sola página lanza las 6 adquisiciones concurrentes desde 6 conexiones IDB distintas
    out = P[0].evaluate("""async n=>{ const bs=[]; for(let i=0;i<6;i++){ const x=window.ScadaHist.IdbBackend(n); await x.open(); bs.push(x); }
      const rs = await Promise.all(bs.map((x,i)=>x.fenceAcquire('c'+i, null))); return rs.map(r=>r?r.owner+':'+r.gen:null); }""", DB + '-i1')
    C('I1 6 conexiones simultáneas con el registro vacío: exactamente UNA obtiene el token (compara-y-cambia atómico)', sum(1 for x in out if x) == 1 and [x for x in out if x][0].endswith(':1'), out)
    # I2 token viejo rechazado dentro de la misma transacción
    r = P[0].evaluate("async ()=>{ const tk = await window.__b.fenceAcquire('A', null); window.__tkA = tk; window.__b.setFence(tk, true); await window.__b.setMeta('k', {v:1}); return tk; }")
    C('I2 la dueña escribe con su token', r and r['gen'] >= 1 and P[0].evaluate("window.__b.getMeta('k')") == {'v': 1}, r)
    P[1].evaluate("async ()=>{ const tk = await window.__b.fenceAcquire('B', undefined); window.__tkB = tk; window.__b.setFence(tk, true); return tk; }")
    w = P[0].evaluate("async ()=>{ try{ await window.__b.setMeta('k', {v:'EVIL'}); return 'wrote'; }catch(e){ return e.name; } }")
    C('I2b tras ser sustituida, la antigua dueña es rechazada con FenceLostError', w == 'FenceLostError', w)
    C('I2c y el valor persistido no cambió (la comprobación y la escritura son una sola transacción)', P[1].evaluate("window.__b.getMeta('k')") == {'v': 1})
    ops = P[0].evaluate("""async ()=>{ const o={}; const b=window.__b; const f=async(k,fn)=>{ try{ await fn(); o[k]='wrote'; }catch(e){ o[k]=e.name; } };
      await f('append',()=>b.append([{tag:'T0001',t:5,v:1,q:0}],[{t:5,type:'X'}])); await f('clear',()=>b.clear()); await f('meta',()=>b.setMeta('z',1));
      o.prune = await b.prune('T0001', 0, 1); o.drop = await b.dropTag('T0001'); return o; }""")
    C('I2d append, clear y setMeta del token viejo se rechazan; prune y dropTag no cambian nada', ops['append'] == ops['clear'] == ops['meta'] == 'FenceLostError', ops)
    C('I2e nada llegó a las muestras ni a los eventos', P[1].evaluate("async ()=>{ const e = await window.__b.loadEvents(100); const t = await window.__b.listTags(); return e.length + t.length; }") == 0)
    # I3 carrera: A escribe en bucle; B le roba la propiedad a mitad; después ningún evento de A puede aparecer tras uno de B
    P[2].evaluate("async n=>{ window.__c = window.ScadaHist.IdbBackend(n); await window.__c.open(); }", DB)
    P[3].evaluate("async n=>{ window.__d = window.ScadaHist.IdbBackend(n); await window.__d.open(); }", DB)
    P[2].evaluate("async ()=>{ const tk = await window.__c.fenceAcquire('C', undefined); window.__c.setFence(tk, true); window.__tkC = tk; }")
    P[3].evaluate("async ()=>{ window.__d.setFence(null, true); }")
    P[2].evaluate("""()=>{ window.__run=(async()=>{ let ok=0, rej=0; for(let i=0;i<400;i++){ try{ await window.__c.append([], [{t:i, type:'W', who:'C', gen: window.__tkC.gen}]); ok++; }catch(e){ rej++; } } return {ok,rej}; })(); }""")
    P[3].wait_for_timeout(15)
    tkD = P[3].evaluate("async ()=>{ const tk = await window.__d.fenceAcquire('D', undefined); window.__d.setFence(tk, true); window.__tkD = tk; return tk; }")
    P[3].evaluate("""async ()=>{ for(let i=0;i<50;i++){ await window.__d.append([], [{t:1000+i, type:'W', who:'D', gen: window.__tkD.gen}]); } }""")
    rr = P[2].evaluate("window.__run")
    evs = P[3].evaluate("async ()=>{ const e = await window.__d.loadEvents(1000); return e.map(x=>x.who+x.gen); }")
    gens = [int(''.join(ch for ch in x[1:])) for x in evs]
    firstD = next((i for i, x in enumerate(evs) if x.startswith('D')), None)
    C('I3 carrera real: tras el relevo no aparece NINGÚN evento de la dueña anterior (orden de confirmación)', firstD is not None and all(x.startswith('D') for x in evs[firstD:]) and gens == sorted(gens), (rr, evs[:3], len(evs)))
    C('I3b la antigua dueña tuvo escrituras aceptadas antes y rechazadas después', rr['ok'] > 0 and rr['rej'] > 0 and rr['ok'] + rr['rej'] == 400, rr)
    # I4 sin token (lectora) rechazado; renovación con token ajeno falla; la generación sólo crece tras liberar
    q = P[3].evaluate("""async n=>{ const x = window.ScadaHist.IdbBackend(n); await x.open(); x.setFence(null, true); try{ await x.setMeta('r',1); return 'wrote'; }catch(e){ return e.name; } }""", DB)
    C('I4 una conexión sin token (lectora) no puede escribir', q == 'FenceLostError', q)
    rn = P[2].evaluate("window.__c.fenceRenew(window.__tkC)"); rn2 = P[3].evaluate("window.__d.fenceRenew(window.__tkD)")
    C('I4b renovar con el token viejo falla; con el vigente funciona', rn is False and rn2 is True, [rn, rn2])
    rel = P[3].evaluate("window.__d.fenceRelease(window.__tkD)"); rec = P[3].evaluate("window.__d.fenceRead()")
    nxt = P[4].evaluate("""async n=>{ const x=window.ScadaHist.IdbBackend(n); await x.open(); const cur = await x.fenceRead(); const tk = await x.fenceAcquire('E', cur); return {cur, tk}; }""", DB)
    C('I4c liberar deja dueña vacía pero CONSERVA la generación; la siguiente adquisición la incrementa', rel is True and rec['owner'] is None and nxt['tk'] and nxt['tk']['gen'] == rec['gen'] + 1, [rec, nxt])
    stale = P[5].evaluate("""async n=>{ const x=window.ScadaHist.IdbBackend(n); await x.open(); const tk = await x.fenceAcquire('F', {gen:1, owner:'nadie', n:0}); return tk; }""", DB)
    C('I4d compara-y-cambia con una observación vieja NO adquiere', stale is None, stale)
    # I5 migración de esquema: base v1 (E9.3/E9.4, sin almacén «fence») → se actualiza conservando los datos
    mig = P[0].evaluate("""async ()=>{ const n='fence-mig-'+Date.now(); await new Promise((res,rej)=>{ const r=indexedDB.open(n,1); r.onupgradeneeded=()=>{ const d=r.result; d.createObjectStore('samples',{keyPath:['tag','t']}); d.createObjectStore('events',{autoIncrement:true}); d.createObjectStore('meta',{keyPath:'k'}); };
        r.onsuccess=()=>{ const tx=r.result.transaction('meta','readwrite'); tx.objectStore('meta').put({k:'cfg',v:{version:1,keep:true}}); tx.oncomplete=()=>{ r.result.close(); res(); }; }; r.onerror=()=>rej(r.error); });
      const x = window.ScadaHist.IdbBackend(n); const o = await x.open(); const m = await x.getMeta('cfg'); const tk = await x.fenceAcquire('M', null); x.setFence(tk, true); await x.setMeta('after', 1); return {ok:o.ok, m, tk, after: await x.getMeta('after')}; }""")
    C('I5 base antigua (versión 1) se migra: conserva la configuración y habilita la exclusión', mig['ok'] and mig['m'] == {'version': 1, 'keep': True} and mig['tk'] and mig['after'] == 1, mig)
    b.close()
sys.exit(t.done())
