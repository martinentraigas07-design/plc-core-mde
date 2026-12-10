'use strict';
// E9.6-A — Gestor central de proyecto: abrir un único archivo integral (con programa), exportar de nuevo, cambios sin guardar,
// transacción con reversión, proyecto nuevo, y garantía de que abrir NUNCA envía nada a un PLC. Compatibilidad con importadores anteriores.
const fs = require('fs'), path = require('path');
const REPO = path.resolve(__dirname, '..');
const I = require('../js/project/plc_integral.js'), PM = require('../js/project/plc_manager.js'), PP = require('../js/project/plc_project.js'), SP = require('../simulator/sim_process.js');
let pass = 0, fail = 0; const check = (n, ok, d) => { if (ok) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d !== undefined ? ' -> ' + (typeof d === 'string' ? d : JSON.stringify(d)) : '')); } };
I.registerValidator('sim', SP.integralValidator);
const rd = f => fs.readFileSync(path.join(REPO, f), 'utf8'), clone = x => JSON.parse(JSON.stringify(x));
const NAMES = ['tanque', 'porton', 'cinta', 'semaforo', 'maquina'];

/* Entorno de pruebas: el «navegador» con su HMI/alarmas/…, un PLC que SOLO se puede leer (cualquier escritura es un fallo), y un almacenamiento. */
function env(o) {
  o = o || {}; const E = { hmi: { v: 'vacío' }, alarms: { version: 1, alarms: [] }, trends: { cfg: {}, series: [] }, diag: { version: 1, kind: 'plc-core-mde.diag.rules', rules: [], builtinDisabled: [] }, sim: null, writes: 0, reads: 0, plc: o.plc || null, failOn: o.failOn || null };
  const store = (() => { const m = {}; return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; } }; })();
  const sec = k => ({ snapshot: () => clone(E[k]), apply: s => { if (E.failOn === k) throw new Error('falla inyectada en ' + k); E[k] = clone(s); }, restore: p => { E[k] = clone(p); } });
  const mgr = PM.create({ storage: store, origin: 'simulator',
    parts: () => { const p = { name: 'P' }; p.hmi = clone(E.hmi); p.alarms = clone(E.alarms); p.trends = clone(E.trends); p.diag = clone(E.diag); if (E.sim) p.sim = clone(E.sim); return p; },
    targets: () => ({ hmi: sec('hmi'), alarms: sec('alarms'), trends: sec('trends'), diag: sec('diag'), sim: { snapshot: () => E.sim && clone(E.sim), apply: s => { if (E.failOn === 'sim') throw new Error('falla inyectada en sim'); E.sim = clone(s); }, restore: p => { E.sim = p ? clone(p) : null; } } }),
    readProgram: () => { E.reads++; return Promise.resolve(E.plc); } });
  E.mgr = mgr; E.store = store; return E;
}
const ALL = ['plc', 'hmi', 'alarms', 'trends', 'diag', 'sim'];

(async () => {
  // ── M1: abrir un ÚNICO archivo integral recupera programa + HMI + TAGs + alarmas + tendencias + diagnóstico + modelo ─────────────────
  for (const n of NAMES) {
    const text = rd('examples/integrales/' + n + '.mdeproj.json'), parsed = I.parse(text), E = env();
    const r = E.mgr.open(parsed, ALL);
    check('M1 «' + n + '»: abrir el archivo integral aplica las 6 secciones', r.ok && r.applied.length === 6, r);
    const ws = E.mgr.workspace();
    check('M1a «' + n + '»: el programa FBD/Ladder queda en el espacio de trabajo (idéntico al archivo), sin enviarse a ningún PLC', ws && I.canon(ws.section) === I.canon(parsed.sections.plc) && E.writes === 0 && E.reads === 0);
    check('M1b «' + n + '»: HMI, TAGs, alarmas, tendencias, diagnóstico y modelo físico se recuperan idénticos', ['hmi', 'alarms', 'trends', 'diag', 'sim'].every(k => I.canon(E[k]) === I.canon(parsed.sections[k])));
    const again = E.mgr.exportText('x'), p2 = I.parse(again);
    check('M2 «' + n + '»: exportar de nuevo devuelve TODOS los elementos (6 secciones) con el mismo contenido', p2.ok && ALL.every(k => I.canon(p2.sections[k]) === I.canon(parsed.sections[k])), Object.keys(p2.sections));
    check('M2a «' + n + '»: la exportación es determinista (dos veces, mismo archivo)', E.mgr.exportText('x') === again);
    check('M3 «' + n + '»: tras abrir no hay cambios sin guardar; al modificar el HMI sí; al exportar/marcar vuelve a limpio', !E.mgr.isDirty() && (E.hmi.cambio = 1, E.mgr.isDirty()) && (E.mgr.markClean(), !E.mgr.isDirty()));
  }
  // ── M4: el PROYECTO manda (espacio de trabajo); el PLC es un destino de solo lectura que puede diferir ─────────────────────
  {
    const parsed = I.parse(rd('examples/integrales/tanque.mdeproj.json')), other = I.parse(rd('examples/integrales/cinta.mdeproj.json')), E = env(); E.mgr.open(parsed, ALL);
    const env2 = PM.sectionToEnvelope(parsed.sections.plc); check('M4 la sección plc FBD se convierte a envelope del PLC y de vuelta sin pérdida (FBD)', env2 && env2.format === 'plc_program' && env2.drawflow && I.canon(PM.envelopeToSection(env2, 'simulator').ir) === I.canon(parsed.sections.plc.ir));
    E.plc = PM.sectionToEnvelope(other.sections.plc); await E.mgr.refreshProgram();
    check('M4a refreshProgram lee el PLC (solo lectura, 0 escrituras)', E.reads === 1 && E.writes === 0);
    check('M4b el PLC tiene OTRO programa: se exporta el del PROYECTO abierto y se avisa la diferencia (plcDiffers)', E.mgr.plcSource() === 'workspace' && E.mgr.plcDiffers() && I.canon(I.parse(E.mgr.exportText('x')).sections.plc) === I.canon(parsed.sections.plc));
    check('M4c adoptPlc toma EXPLÍCITAMENTE el programa del PLC como programa del proyecto y marca cambios sin guardar', E.mgr.adoptPlc('x') && !E.mgr.plcDiffers() && E.mgr.isDirty() && I.canon(I.parse(E.mgr.exportText('x')).sections.plc.ir) === I.canon(other.sections.plc.ir));
    const E2 = env({ plc: PM.sectionToEnvelope(parsed.sections.plc) }); await E2.mgr.refreshProgram();
    check('M4d sin programa en el espacio de trabajo (proyecto nuevo) se exporta el programa actual del PLC', E2.mgr.plcSource() === 'plc' && !!E2.mgr.collect().plc && I.canon(E2.mgr.collect().plc.ir) === I.canon(parsed.sections.plc.ir));
  }
  // ── M5: programa Ladder (ejemplo real) ───────────────────────────────────────────────────────────────────────────────
  {
    const lad = PP.parse(rd('examples/Control_Tanque_Ladder.plc'), { ladderAst: require('../js/compiler/ladder_ast.js') });
    check('M5 el ejemplo Ladder existente se lee con el importador .plc anterior (compatibilidad)', lad.ok, lad.errors);
    if (lad.ok) { const envL = { format: 'plc_program', version: 3, source: 'ladder', ladder: lad.project.diagram.ladder, ir: lad.project.ir, drawflow: {}, symbolTable: null };
      const secL = PM.envelopeToSection(envL, 'simulator'); check('M5a el envelope Ladder del PLC se convierte a sección plc (editor ladder) y es válido para el proyecto integral', secL && secL.editor === 'ladder' && I.parse(I.serialize(I.build({ name: 'L', plc: secL }))).ok); }
  }
  // ── M6: transacción — si una sección falla, vuelve TODO al estado anterior (también el espacio de trabajo) ────────────────
  {
    const E = env(), first = I.parse(rd('examples/integrales/porton.mdeproj.json')); E.mgr.open(first, ALL);
    const before = clone({ hmi: E.hmi, alarms: E.alarms, trends: E.trends, diag: E.diag, sim: E.sim, ws: E.mgr.workspace() });
    for (const fk of ['alarms', 'trends', 'diag', 'sim', 'hmi']) {
      E.failOn = fk; const r = E.mgr.open(I.parse(rd('examples/integrales/tanque.mdeproj.json')), ALL); E.failOn = null;
      const now = clone({ hmi: E.hmi, alarms: E.alarms, trends: E.trends, diag: E.diag, sim: E.sim, ws: E.mgr.workspace() });
      check('M6 una falla en «' + fk + '» durante la apertura REVIERTE todo (secciones y programa del espacio de trabajo)', !r.ok && JSON.stringify(now) === JSON.stringify(before), r.error);
    }
    check('M6a tras una apertura fallida el proyecto sigue sin cambios sin guardar', !E.mgr.isDirty());
    const bad = JSON.parse(rd('examples/integrales/tanque.mdeproj.json')); bad.sections.hmi = 'no soy un objeto'; const pb = I.parse(JSON.stringify(bad));
    check('M6b un archivo inválido se rechaza ANTES de tocar nada (vista previa)', !pb.ok && E.mgr.open(pb, ALL).ok === false && JSON.stringify(clone({ hmi: E.hmi, ws: E.mgr.workspace() })) === JSON.stringify({ hmi: before.hmi, ws: before.ws }));
  }
  // ── M7: proyecto nuevo ──────────────────────────────────────────────────────────────────────────────────────────────────
  {
    const E = env(), parsed = I.parse(rd('examples/integrales/cinta.mdeproj.json')); E.mgr.open(parsed, ALL); E.hmi.cambio = 1; const dirty = E.mgr.isDirty();
    const empties = { hmi: () => { E.hmi = { v: 'vacío' }; }, alarms: () => { E.alarms = { version: 1, alarms: [] }; }, trends: () => { E.trends = { cfg: {}, series: [] }; }, diag: () => { E.diag = { version: 1, kind: 'plc-core-mde.diag.rules', rules: [], builtinDisabled: [] }; }, sim: () => { E.sim = null; } };
    const r = E.mgr.newProject('Nuevo', empties);
    check('M7 el proyecto nuevo se detecta con cambios sin guardar ANTES de crearlo (el llamador confirma) y luego queda limpio y vacío', dirty && r.ok && !E.mgr.isDirty() && E.mgr.workspace() === null && E.mgr.name() === 'Nuevo' && E.sim === null && E.writes === 0);
    const E2 = env(); E2.mgr.open(parsed, ALL); const bomb = Object.assign({}, empties, { diag: () => { throw new Error('boom'); } }); const snapHmi = clone(E2.hmi);
    const r2 = E2.mgr.newProject('X', bomb);
    check('M7a si falla al crear el proyecto nuevo se restaura el estado anterior', !r2.ok && JSON.stringify(E2.hmi) === JSON.stringify(snapHmi) && E2.mgr.workspace() !== null, r2);
  }
  // ── M8: abrir nunca envía nada; el gestor no tiene forma de hacerlo ─────────────────────────────────────────────────────
  {
    const src = rd('js/project/plc_manager.js'), api = env().mgr;
    check('M8 el gestor no contiene red ni rutas de PLC (sin fetch, XMLHttpRequest, /save, /plc/, /load, WebSocket, eval)', !/\bfetch\s*\(|XMLHttpRequest|WebSocket|['"]\/(save|plc|load|api)|\beval\s*\(|new Function/.test(src));
    check('M8a la API del gestor no ofrece enviar/transferir/ejecutar/guardar en el PLC', !Object.keys(api).some(k => /send|transfer|run|start|save|flash|upload|post/i.test(k)), Object.keys(api));
  }
  // ── M9: compatibilidad — proyectos v1 de E9.5 se abren por el mismo camino ──────────────────────────────────────────────
  {
    const E = env(), p = I.parse(rd('tests/fixtures/e9_5/tanque.mdeproj.json')), r = E.mgr.open(p, ALL);
    check('M9 un proyecto integral v1 (E9.5) se abre con el gestor (migrado) y se reexporta como v2 sin avisos de migración', r.ok && JSON.parse(E.mgr.exportText('x')).formatVersion === 2 && !I.parse(E.mgr.exportText('x')).warnings.some(w => /migrado/.test(w)));
    check('M9a los importadores anteriores siguen presentes y operativos (.plc, HMI, diagnóstico)', typeof PP.parse === 'function' && typeof require('../js/hmi/hmi_model.js').sanitizeProject === 'function' && typeof require('../js/scada/scada_diag.js').createDiag === 'function');
  }
  console.log('\nt_e9_6_manager: PASS ' + pass + ' FAIL ' + fail); process.exit(fail ? 1 : 0);
})();
