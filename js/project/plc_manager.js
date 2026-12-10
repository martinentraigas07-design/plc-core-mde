/* PLC-CORE-MDE — E9.6-A: gestor central de proyecto. Lógica pura (sin DOM): une el proyecto integral (E9.5-B) con el programa FBD/Ladder.
 *
 * Qué hace:
 *   · captura el programa actual (solo LECTURA: el llamador entrega readProgram(); este módulo nunca lo envía a ningún PLC);
 *   · arma el proyecto completo (programa + HMI + TAGs + alarmas + tendencias + diagnóstico + modelo físico) y lo exporta;
 *   · abre un proyecto (vista previa → secciones → confirmación → aplicación TRANSACCIONAL con reversión), incluida la sección `plc`,
 *     que se guarda en el ESPACIO DE TRABAJO (memoria del navegador): NO se envía a ningún PLC ni al simulador;
 *   · detecta cambios sin guardar (huella de lo exportado / abierto por última vez);
 *   · conserva los importadores y exportadores anteriores (PlcProject .plc, HMI .json, reglas de diagnóstico): no los reemplaza.
 *
 * Acciones DISTINTAS y explícitas (cada una es una operación propia en la interfaz):
 *   1 Abrir para edición  → carga el proyecto en el espacio de trabajo (este módulo).
 *   2 Cargar en el simulador → lo hace el simulador, sin ejecutar (el llamador).
 *   3 Ejecutar simulación → el simulador (RUN), nunca como efecto de abrir/cargar.
 *   4 Guardar proyecto SCADA en el ESP32 → cliente de persistencia (E9.5-A), solo HMI/SCADA.
 *   5 Transferir el programa al PLC físico → solo desde el editor FBD/Ladder («Guardar en el PLC»).
 * Abrir un proyecto NUNCA ejecuta comandos físicos, no cambia salidas ni consignas, no arranca el PLC. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./plc_integral.js'), require('./plc_project.js'));
  else root.PlcManager = factory(root.PlcIntegral, root.PlcProject);
}(typeof self !== 'undefined' ? self : this, function (IN, PP) {
  'use strict';
  var WS_KEY = 'plc-core-mde.workspace.program';

  /* envelope del PLC ({format:'plc_program', fbd|ladder, ir…}) → sección `plc` (proyecto .plc). Nunca lanza. */
  function envelopeToSection(env, origin) {
    try {
      if (!env || typeof env !== 'object' || env.format !== 'plc_program' || !env.ir) return null;
      var lad = env.source === 'ladder' || (!!env.ladder && !env.fbd);
      var sec = lad ? PP.build({ editor: 'ladder', ladder: env.ladder, ir: env.ir, origin: origin })
                    : PP.build({ editor: 'fbd', fbd: env.fbd, ir: env.ir, origin: origin });
      return sec || null;
    } catch (e) { return null; }
  }
  /* sección `plc` → envelope del PLC para el FBD (versión 2). Ladder necesita PlcCompiler.irToDrawflow (lo entrega el simulador): ver `drawflowOf`. */
  function sectionToEnvelope(sec, drawflowOf) {
    var ed = sec && sec.editor, ir = sec && sec.ir; if (!sec || !ir) return null;
    var st = (ir.meta && ir.meta.symbolTable) || null;
    if (ed === 'fbd') { var fbd = sec.diagram && sec.diagram.fbd; if (!fbd) return null; return { format: 'plc_program', version: 2, fbd: fbd, ir: ir, drawflow: fbd.drawflow, symbolTable: st }; }
    if (ed === 'ladder') {
      var lad = sec.diagram && sec.diagram.ladder; if (!lad || typeof drawflowOf !== 'function') return null;
      var df = drawflowOf(ir); if (!df) return null;
      return { format: 'plc_program', version: 3, source: 'ladder', compiledWith: (ir.meta && ir.meta.model) || 'ir', ladder: lad, ir: ir, order: ir.order, drawflow: df, symbolTable: st };
    }
    return null;
  }

  function create(o) {
    o = o || {};
    var parts = o.parts || function () { return {}; };                       // () → { name, hmi, alarms, trends, diag, sim }  (sin plc)
    var targets = o.targets || function () { return {}; };                   // () → targets de IN.apply (sin plc: lo agrega el gestor)
    var readProgram = o.readProgram || function () { return Promise.resolve(null); };   // () → Promise<envelope|null>  (SOLO lectura)
    var store = o.storage === undefined ? (function () { try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch (e) { return null; } }()) : o.storage;
    var S = { baseline: null, name: '', lastProgram: null, lastProgramKey: '', workspace: null, ops: 0 };

    function wsRead() { try { var j = store && JSON.parse(store.getItem(WS_KEY) || 'null'); return j && j.section ? j : null; } catch (e) { return null; } }
    function wsWrite(v) { try { if (store) { if (v) store.setItem(WS_KEY, JSON.stringify(v)); else store.removeItem(WS_KEY); } } catch (e) { /* sin almacenamiento: queda en memoria */ } S.workspace = v; }
    S.workspace = wsRead();

    function progKey(sec) { try { return sec && sec.ir ? PP.irKey(sec.ir) : ''; } catch (e) { return ''; } }
    function fingerprint(p, secPlc) {
      var x = {}; ['hmi', 'alarms', 'trends', 'diag', 'sim'].forEach(function (k) { if (p[k] !== undefined && p[k] !== null) x[k] = p[k]; });
      return IN.crc32(IN.canon(x)) + ':' + (secPlc ? progKey(secPlc) : '');
    }
    var api = {
      WS_KEY: WS_KEY,
      envelopeToSection: envelopeToSection, sectionToEnvelope: sectionToEnvelope,
      workspace: function () { return S.workspace; },
      clearWorkspace: function () { wsWrite(null); },
      /* Lee (solo lectura) el programa actual y lo deja en caché para detectar cambios y exportar. */
      refreshProgram: function () {
        return Promise.resolve().then(readProgram).then(function (env) { var sec = envelopeToSection(env, o.origin); S.lastProgram = sec; S.lastProgramKey = progKey(sec); return sec; }, function () { S.lastProgram = null; S.lastProgramKey = ''; return null; });
      },
      /* Sección plc del PROYECTO: la del espacio de trabajo (la que abrió o adoptó el usuario); si no hay, el programa actual del PLC/simulador (solo lectura).
         El PLC es un DESTINO: puede tener otro programa; en ese caso plcDiffers() lo señala y adoptPlc() lo toma como programa del proyecto (acción explícita). */
      currentPlc: function () { return (S.workspace && S.workspace.section) || S.lastProgram || null; },
      plcSource: function () { return S.workspace && S.workspace.section ? 'workspace' : (S.lastProgram ? 'plc' : 'none'); },
      plcDiffers: function () { return !!(S.workspace && S.workspace.section && S.lastProgram && progKey(S.workspace.section) !== S.lastProgramKey); },
      adoptPlc: function (name) { if (!S.lastProgram) return false; wsWrite({ section: S.lastProgram, name: name || S.name || '', ts: Date.now(), editor: S.lastProgram.editor, adopted: true }); return true; },
      /* Proyecto completo listo para IN.build. */
      collect: function () { var p = parts(); var sec = api.currentPlc(); var r = {}; Object.keys(p).forEach(function (k) { r[k] = p[k]; }); if (sec) r.plc = sec; return r; },
      exportText: function (name) { var p = api.collect(); if (name) p.name = name; return IN.serialize(IN.build(p)); },
      /* Cambios sin guardar: huella actual ≠ huella tomada al abrir/exportar. */
      markClean: function (name) { var p = parts(); S.baseline = fingerprint(p, api.currentPlc()); if (name !== undefined) S.name = name; return S.baseline; },
      isDirty: function () { if (S.baseline === null) return false; return fingerprint(parts(), api.currentPlc()) !== S.baseline; },
      hasBaseline: function () { return S.baseline !== null; },
      name: function () { return S.name; },
      /* Proyecto NUEVO y vacío (no toca el PLC ni el simulador). `targets` debe saber vaciar cada sección. El llamador confirma si isDirty(). */
      newProject: function (name, emptyOps) {
        var snap = api.snapshotAll(), done = [];
        try { Object.keys(emptyOps || {}).forEach(function (k) { emptyOps[k](); done.push(k); }); wsWrite(null); S.lastProgram = null; S.lastProgramKey = ''; api.markClean(name || 'Proyecto nuevo'); return { ok: true }; }
        catch (e) { api.restoreAll(snap); return { ok: false, error: 'No se pudo crear el proyecto (' + (e && e.message || e) + '). Se restauró el estado anterior.' }; }
      },
      /* Instantánea completa del estado editable (para revertir). */
      snapshotAll: function () { var t = targets(), s = { sections: {}, ws: S.workspace }; Object.keys(t).forEach(function (k) { try { s.sections[k] = t[k].snapshot(); } catch (e) { s.sections[k] = undefined; } }); return s; },
      restoreAll: function (s) { var t = targets(); Object.keys(s.sections || {}).forEach(function (k) { if (t[k] && s.sections[k] !== undefined) { try { t[k].restore(s.sections[k]); } catch (e) { /* mejor esfuerzo; se informa arriba */ } } }); wsWrite(s.ws || null); },
      /* Abrir un proyecto ya analizado (IN.parse) con las secciones elegidas. TRANSACCIONAL: si algo falla, vuelve todo al estado anterior (incluido el espacio de trabajo). */
      open: function (parsed, which) {
        if (!parsed || !parsed.ok) return { ok: false, error: 'no hay un proyecto válido para abrir', applied: [] };
        S.ops++; var t = targets(), prevWs = S.workspace, wantPlc = which.indexOf('plc') >= 0 && parsed.sections.plc, rest = which.filter(function (k) { return k !== 'plc'; });
        var snap = api.snapshotAll();
        var tt = {}; Object.keys(t).forEach(function (k) { tt[k] = t[k]; });
        if (wantPlc) tt.plc = { snapshot: function () { return prevWs; }, apply: function (sec) { wsWrite({ section: sec, name: parsed.preview && parsed.preview.name || '', ts: Date.now(), editor: sec.editor }); }, restore: function (prev) { wsWrite(prev || null); } };
        var r = IN.apply(parsed, tt, wantPlc ? rest.concat(['plc']) : rest);
        if (!r.ok) { api.restoreAll(snap); wsWrite(prevWs); return r; }
        S.lastProgram = null; S.lastProgramKey = '';                          // el programa abierto vive en el espacio de trabajo hasta que el usuario lo cargue/guarde
        api.markClean(parsed.preview && parsed.preview.name || S.name); return r;
      }
    };
    return api;
  }
  return { WS_KEY: WS_KEY, create: create, envelopeToSection: envelopeToSection, sectionToEnvelope: sectionToEnvelope };
}));
