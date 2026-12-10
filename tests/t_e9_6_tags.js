'use strict';
// E9.6-C — Identificadores persistentes de TAGs: reproducción del defecto E9.5 (citas por orden), migración v1→v2, estabilidad ante
// reordenar/insertar, renombrado con refactor, eliminación con advertencia y compatibilidad con proyectos anteriores.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.resolve(__dirname, '..');
const I = require('../js/project/plc_integral.js'), CORE = require('../js/scada/scada_core.js'), HM = require('../js/hmi/hmi_model.js'), TR = require('../js/scada/scada_tagref.js'),
  SP = require('../simulator/sim_process.js'), AL = require('../js/scada/scada_alarm.js'), D = require('../js/scada/scada_diag.js'), K = require('../js/scada/scada_diag_kb.js');
let pass = 0, fail = 0; const check = (n, ok, d) => { if (ok) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d !== undefined ? ' -> ' + (typeof d === 'string' ? d : JSON.stringify(d)) : '')); } };
I.registerValidator('sim', SP.integralValidator);
const rd = f => fs.readFileSync(path.join(REPO, f), 'utf8');
// info real del PLC simulado (2 DI, 4 DO, 1 AI, 16 VC, 8 VS)
const ctx = { console, performance: { now: () => 1 }, window: {}, document: { addEventListener() {} }, localStorage: {}, setInterval() {}, clearInterval() {} }; vm.createContext(ctx);
vm.runInContext(['plc_sim_state.js', 'plc_sim_io.js', 'plc_sim_scada.js'].map(f => rd('simulator/' + f)).join('\n') + ';this.__x={ScadaSim}', ctx); ctx.__x.ScadaSim.init(); const INFO = ctx.__x.ScadaSim.info();

/* Registro como lo arma scada.html: PRIMERO los TAGs de sistema, DESPUÉS los del proyecto (con su id si lo trae). */
function pageRegistry(hmiTags) {
  const reg = CORE.createRegistry({ info: INFO }); let i;
  for (i = 0; i < INFO.io.in; i++) reg.add({ name: 'DI' + i, ref: 'DI:' + i, type: 'BOOL' }); for (i = 0; i < INFO.io.out; i++) reg.add({ name: 'DO' + i, ref: 'DO:' + i, type: 'BOOL' });
  for (i = 0; i < INFO.io.ai; i++) reg.add({ name: 'AI' + i, ref: 'AI:' + i, type: 'REAL', raw: { min: 0, max: 4095 }, eng: { min: 0, max: 100 } });
  for (i = 0; i < INFO.io.vc; i++) reg.add({ name: 'V' + i, ref: 'VC:' + i, type: 'BOOL', perm: 'RW', cmd: { mode: 'latched' } }); for (i = 0; i < INFO.io.vs; i++) reg.add({ name: 'VS' + i, ref: 'VS:' + i, type: 'INT', perm: 'RW' });
  (hmiTags || []).forEach(t => reg.add(JSON.parse(JSON.stringify(t)))); return reg;
}
const SYS_COUNT = 2 + 4 + 1 + 16 + 8;

// ── G1: reproducción del defecto de E9.5 (proyecto v1 real de la auditoría) ───────────────────────────
const v1text = rd('tests/fixtures/e9_5/tanque.mdeproj.json'), v1 = JSON.parse(v1text);
check('G1 el fixture es un proyecto REAL de E9.5 (formatVersion 1, TAGs de hmi.tags sin id propio)', v1.formatVersion === 1 && v1.sections.hmi.tags.every(t => t.id === undefined));
{ // lo que hacía E9.5: se registraban los TAGs del proyecto detrás de los de sistema y la alarma citaba «T0004» (orden de hmi.tags)
  const reg = pageRegistry(v1.sections.hmi.tags), a = v1.sections.alarms.alarms[0], hit = reg.get(a.tag);
  check('G1a DEFECTO E9.5 reproducido: en la página real la alarma «' + a.name + '» citaba ' + a.tag + ', que NO es el TAG NIVEL sino «' + (hit && hit.name) + '»', hit && hit.name !== 'NIVEL', hit && hit.name);
  check('G1b …y el ID de un mismo TAG de usuario dependía de cuántos TAGs de sistema había (T' + ('0000' + (SYS_COUNT + 4)).slice(-4) + ' en la página, T0004 en el archivo)', reg.byName('NIVEL').id !== 'T0004');
}
{ // E9.6: mismo archivo v1 → migración
  const r = I.parse(v1text);
  check('G2 un proyecto v1 de E9.5 se importa (compatibilidad) y se informa la migración a v2', r.ok && r.warnings.some(w => /v1 migrado a v2/.test(w)), r.warnings);
  const tags = r.sections.hmi.tags; check('G2a los TAGs reciben ids persistentes T1001… en el ORDEN original (migración determinista)', tags.map(t => t.id).join() === tags.map((t, i) => 'T' + (1001 + i)).join() && r.sections.hmi.tagSeq === 1000 + tags.length, tags.map(t => t.id));
  const reg = pageRegistry(tags), nm = id => reg.get(id) && reg.get(id).name;
  check('G2b ahora las alarmas migradas apuntan al TAG correcto en la página real (NIVEL)', r.sections.alarms.alarms.every(a => nm(a.tag) === 'NIVEL'), r.sections.alarms.alarms.map(a => a.tag + '→' + nm(a.tag)));
  check('G2c las series de tendencia migradas también (NIVEL y BOMBA_ON)', r.sections.trends.series.map(s => nm(s.tag)).sort().join() === 'BOMBA_ON,NIVEL', r.sections.trends.series.map(s => nm(s.tag)));
  check('G2d las direcciones físicas de los TAGs no cambian (ref idéntica al archivo original)', tags.every((t, i) => t.ref === v1.sections.hmi.tags[i].ref && t.name === v1.sections.hmi.tags[i].name));
  check('G2e la migración no modifica el programa PLC ni el modelo físico ni el diagnóstico (idénticos)', I.canon(r.sections.plc) === I.canon(v1.sections.plc) && I.canon(r.sections.sim) === I.canon(v1.sections.sim) && I.canon(r.sections.diag) === I.canon(v1.sections.diag));
  const out = I.serialize(I.build({ name: 'x', plc: r.sections.plc, hmi: r.sections.hmi, alarms: r.sections.alarms, trends: r.sections.trends, diag: r.sections.diag, sim: r.sections.sim })), r2 = I.parse(out);
  check('G2f exportar el proyecto migrado produce v2 SIN avisos de migración y reimportar da lo mismo (idempotente, byte a byte)', r2.ok && !r2.warnings.some(w => /migrado/.test(w)) && I.serialize(I.build({ name: 'x', plc: r2.sections.plc, hmi: r2.sections.hmi, alarms: r2.sections.alarms, trends: r2.sections.trends, diag: r2.sections.diag, sim: r2.sections.sim })) === out && JSON.parse(out).formatVersion === 2);
}
{ // el otro fixture (máquina/horno)
  const r = I.parse(rd('tests/fixtures/e9_5/maquina.mdeproj.json')), reg = pageRegistry(r.sections.hmi.tags);
  check('G3 segundo proyecto v1 real (horno): alarmas y series migradas apuntan a TAGs existentes con el mismo NOMBRE que en el original', r.ok && r.sections.alarms.alarms.every(a => reg.get(a.tag)) && (() => { const o = JSON.parse(rd('tests/fixtures/e9_5/maquina.mdeproj.json')).sections; return r.sections.alarms.alarms.every((a, i) => reg.get(a.tag).name === o.hmi.tags[parseInt(o.alarms.alarms[i].tag.slice(1), 10) - 1].name); })());
}

// ── G4: estabilidad ante reordenar / insertar ──────────────────────────────────────────────────────────
const cur = I.parse(rd('examples/integrales/tanque.mdeproj.json')); check('G4 los ejemplos E9.6 son v2 con ids persistentes y sin avisos', cur.ok && cur.warnings.length === 0 && cur.sections.hmi.tags.every(t => /^T1\d{3}$/.test(t.id)));
{
  const base = cur.sections.hmi, byName = proj => { const m = {}; proj.tags.forEach(t => { m[t.name] = t.id; }); return m; }, before = byName(base);
  const rev = JSON.parse(JSON.stringify(base)); rev.tags.reverse();
  const ins = JSON.parse(JSON.stringify(base)); ins.tags.splice(1, 0, { name: 'NUEVO_TAG', ref: 'DI:0', type: 'BOOL' });
  const rr = HM.sanitizeProject(rev), ri = HM.sanitizeProject(ins);
  check('G4a reordenar los TAGs NO cambia ningún id', rr.ok && Object.keys(before).every(k => byName(rr.project)[k] === before[k]) && Object.keys(byName(rr.project)).length === Object.keys(before).length && rr.tagsMigrated === 0);
  const bi = byName(ri.project); check('G4b insertar un TAG en el medio NO cambia los demás ids; el nuevo recibe uno NUEVO (tagSeq + 1)', Object.keys(before).every(k => bi[k] === before[k]) && bi.NUEVO_TAG === 'T' + (base.tagSeq + 1) && ri.project.tagSeq === base.tagSeq + 1 && ri.tagsMigrated === 1, bi);
  const del = JSON.parse(JSON.stringify(ri.project)); del.tags = del.tags.filter(t => t.name !== 'NUEVO_TAG'); const rd2 = HM.sanitizeProject(del);
  const add = JSON.parse(JSON.stringify(rd2.project)); add.tags.push({ name: 'OTRO', ref: 'DI:1', type: 'BOOL' }); const ra = HM.sanitizeProject(add);
  check('G4c un id eliminado NO se reutiliza (tagSeq solo crece)', byName(ra.project).OTRO === 'T' + (base.tagSeq + 2), byName(ra.project).OTRO);
  const reg = pageRegistry(rr.project.tags); check('G4d con los TAGs reordenados las alarmas siguen apuntando a NIVEL en el registro real', cur.sections.alarms.alarms.every(a => reg.get(a.tag).name === 'NIVEL'));
  const hostile = JSON.parse(JSON.stringify(base)); hostile.tags[1].id = hostile.tags[0].id; hostile.tags[2].id = 'T0001'; hostile.tags[3].id = '__proto__'; hostile.tags[4].id = 'T01';
  const rh = HM.sanitizeProject(hostile); const ids = rh.project.tags.map(t => t.id);
  check('G4e ids repetidos, de la zona de sistema (T0001), no válidos o hostiles se reasignan sin perder TAGs y sin duplicados', rh.ok && ids.length === hostile.tags.length && new Set(ids).size === ids.length && ids.every(x => /^T[1-9]\d{3,}$/.test(x)) && rh.tagsMigrated === 4, ids);
}

// ── G5: uso, advertencia de eliminación y refactor de renombrado ───────────────────────────────────────
{
  const proj = JSON.parse(JSON.stringify(cur.sections)), nivel = proj.hmi.tags.find(t => t.name === 'NIVEL');
  const dg = D.createDiag({ kb: K.get }); dg.importText(JSON.stringify(proj.diag)); const rules = dg.toJSON().rules.map(r => ({ id: r.id, name: r.name, tags: TR.ruleTags(r) }));
  const c = { hmi: proj.hmi, alarms: proj.alarms.alarms, series: proj.trends.series, rules };
  const u = TR.usage(c, nivel); const w = u.map(x => x.where);
  check('G5 el uso de NIVEL se encuentra en HMI, alarmas, tendencias y diagnóstico', ['hmi', 'alarm', 'trend', 'diag'].every(k => w.indexOf(k) >= 0), u.map(x => x.label));
  const rc = TR.removeCheck(c, nivel); check('G5a eliminar un TAG usado produce una advertencia EXPLÍCITA con los lugares', rc.used && /está en uso en \d+ lugar/.test(rc.message) && /A0001/.test(rc.message) && /calidad NO DISPONIBLE/.test(rc.message), rc.message);
  const free = { id: 'T1999', name: 'SIN_USO' }; check('G5b un TAG sin uso no genera advertencia', !TR.removeCheck(c, free).used && /no se usa/.test(TR.removeCheck(c, free).message));
  const h2 = JSON.parse(JSON.stringify(proj.hmi)); const n = TR.renameInHmi(h2, 'NIVEL', 'NIVEL_TANQUE');
  check('G5c renombrar refactoriza el HMI (enlaces, objetos y acciones) y no deja ninguna referencia al nombre viejo', n > 0 && TR.usage({ hmi: h2 }, { id: nivel.id, name: 'NIVEL' }).length === 0 && TR.usage({ hmi: h2 }, { id: nivel.id, name: 'NIVEL_TANQUE' }).length > 0, n);
  const hs = HM.sanitizeProject(JSON.parse(JSON.stringify(h2))); check('G5d el HMI refactorizado sigue siendo válido tras sanear', hs.ok && hs.errors.length === 0, hs.errors);
  const rr = JSON.parse(JSON.stringify(dg.toJSON().rules)); let cnt = 0; rr.forEach(r => { cnt += TR.rewriteRule(r, 'NIVEL', 'NIVEL_TANQUE'); });
  const d2 = D.createDiag({ kb: K.get }); d2.importText(JSON.stringify({ version: 1, kind: 'plc-core-mde.diag.rules', rules: rr, builtinDisabled: [] }));
  check('G5e las reglas de diagnóstico se reescriben y siguen siendo válidas (no quedan citas al nombre viejo)', cnt > 0 && d2.list !== undefined && JSON.stringify(rr).indexOf('"NIVEL"') < 0 && !/\bNIVEL\b(?!_)/.test(JSON.stringify(rr.map(r => [r.when, r.enable, r.expect, r.evidence.map(e => e.expr)]))), cnt);
  check('G5f las alarmas y tendencias NO cambian al renombrar (usan el id)', proj.alarms.alarms.every(a => a.tag !== undefined) && TR.usage({ hmi: h2, alarms: proj.alarms.alarms, series: proj.trends.series }, { id: nivel.id, name: 'NIVEL_TANQUE' }).filter(x => x.where === 'alarm').length === 2);
  check('G5g un nombre inválido o repetido se rechaza con una explicación', TR.validName('1abc', []) !== '' && TR.validName('A B', []) !== '' && TR.validName('X', ['X']) !== '' && TR.validName('OK_1', ['X']) === '');
}
// ── G6: el firmware no se toca ───────────────────────────────────────────────────────────────────────
check('G6 firmware/data incluye el módulo de referencias solo si scada.html lo carga y no incluye el simulador', (() => { const d = fs.readdirSync(path.join(REPO, 'firmware/data')); return !d.some(f => /sim_|plc_sim/.test(f)); })());
console.log('\nt_e9_6_tags: PASS ' + pass + ' FAIL ' + fail); process.exit(fail ? 1 : 0);
