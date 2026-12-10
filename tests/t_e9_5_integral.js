'use strict';
// E9.5-B — Proyecto integral plc-core-mde.project: construir/validar/previsualizar/aplicar; round-trip con los ejemplos reales; exclusiones; importación hostil; transaccionalidad.
const fs = require('fs'), path = require('path');
const I = require('../js/project/plc_integral.js'), HM = require('../js/hmi/hmi_model.js'), PP = require('../js/project/plc_project.js'), DG = require('../js/scada/scada_diag.js');
let pass = 0, fail = 0; const check = (n, ok, d) => { if (ok) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d !== undefined ? ' -> ' + (typeof d === 'string' ? d : JSON.stringify(d)).slice(0, 300) : '')); } };
const R = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8'), J = p => JSON.parse(R(p));
const hmis = fs.readdirSync(path.join(__dirname, '../examples/hmi')).filter(f => /\.hmi\.json$/.test(f));
// I1: round-trip de cada ejemplo HMI real
hmis.forEach(f => {
  const raw = J('examples/hmi/' + f), san = HM.sanitizeProject(raw); const o = I.build({ name: f, hmi: san.project }), t = I.serialize(o), r = I.parse(t);
  check('I1 round-trip HMI «' + f + '»: válido, sin descartes ni secretos ignorados', r.ok && r.ignored.length === 0 && r.warnings.length === 0, r.errors.concat(r.ignored, r.warnings));
  check('I1b «' + f + '»: el HMI importado es idéntico al exportado', r.ok && I.canon(r.sections.hmi) === I.canon(san.project));
});
// I2: proyecto completo con todas las secciones reales
const plc = J('examples/Control_Tanque_FBD.plc'), diag = J('examples/diagnostico/tanque_bomba.json'), alarms = J('examples/supervision/ejemplo_supervision.alarmas.json');
const hmiT = HM.sanitizeProject(J('examples/hmi/ejemplo_tanque.hmi.json')).project;
const alarmsCfg = alarms.alarms && Array.isArray(alarms.alarms.alarms) ? alarms.alarms : alarms;
const trends = { cfg: {}, series: [{ tag: 'T0007', intervalMs: 1000, deadband: 0.5, heartbeatMs: 60000 }] };
const full = I.build({ name: 'Tanque completo', description: 'prueba', plc, hmi: hmiT, alarms: alarmsCfg || undefined, trends, diag });
const fullT = I.serialize(full), pf = I.parse(fullT);
check('I2 proyecto con plc+hmi+alarmas+tendencias+diagnóstico válido', pf.ok, pf.errors);
check('I2b la vista previa lista cada sección con su resumen y lo que NO se tocará', pf.ok && Object.keys(pf.preview.sections).length >= 4 && /NO guarda el programa en el PLC/.test(pf.preview.plcUntouched) && pf.preview.excluded.length >= 4, pf.preview);
check('I3 determinismo: construir dos veces = mismo archivo byte a byte', I.serialize(I.build({ name: 'Tanque completo', description: 'prueba', plc, hmi: hmiT, alarms: alarmsCfg || undefined, trends, diag })) === fullT);
check('I3b exportar→importar→exportar es estable', pf.ok && I.serialize(I.build({ name: 'Tanque completo', description: 'prueba', plc: pf.sections.plc, hmi: pf.sections.hmi, alarms: pf.sections.alarms, trends: pf.sections.trends, diag: pf.sections.diag })) === fullT);
// I4: exclusiones al construir
const dirty = clone(hmiT); dirty.settings = Object.assign({}, dirty.settings, { password: 'x', pin: '0000', token: 't', history: [1], events: [2] });
function clone(o) { return JSON.parse(JSON.stringify(o)); }
const od = I.build({ name: 'x', hmi: dirty }), odT = I.serialize(od);
check('I4 al exportar NO salen contraseñas/PIN/tokens/historiales aunque estén en el origen', !/"password"|"pin"|"token"|"history"|"events"/.test(odT) && !/0000/.test(odT), odT.slice(0, 200));
// I5: al importar, los secretos se ignoran y se avisan
const evil = clone(full); evil.sections.hmi.settings = Object.assign({}, evil.sections.hmi.settings, { password: 'secreto', pin: '1234', armed: true }); evil.integrity.value = I.crc32(I.canonSections(evil.sections));
const pe = I.parse(JSON.stringify(evil));
check('I5 secretos/estado en el archivo importado: IGNORADOS y avisados, no aplicados', pe.ok && pe.ignored.some(s => /password/.test(s)) && !JSON.stringify(pe.sections).includes('secreto') && !JSON.stringify(pe.sections).includes('"pin"'), pe.ignored);
// I6: hostiles
const bad = (name, mut, rx) => { const o = clone(full); const r0 = mut(o); const t = typeof r0 === 'string' ? r0 : JSON.stringify(o); const r = I.parse(t); check('H ' + name, !r.ok && (!rx || rx.test(r.errors.join(' | '))), r.errors); };
bad('no es JSON', () => '{no json', /JSON/);
bad('no es objeto (array)', () => '[1,2]', /objeto/);
bad('formato equivocado', o => { o.format = 'otro'; }, /formato/);
bad('versión futura (3; desde E9.6 la actual es 2)', o => { o.formatVersion = 3; }, /más nueva/);
bad('versión 0/negativa/fraccionaria', o => { o.formatVersion = 0.5; }, /inválida/);
bad('falta sections', o => { delete o.sections; }, /sections/);
bad('clave __proto__ en cualquier nivel', () => '{"format":"plc-core-mde.project","formatVersion":1,"sections":{"hmi":{"__proto__":{"x":1}}}}', /no permitida/);
bad('clave constructor anidada', () => '{"format":"plc-core-mde.project","formatVersion":1,"sections":{"alarms":{"version":1,"alarms":[{"constructor":{}}]}}}', /no permitida/);
bad('anidamiento extremo', () => '{"format":"plc-core-mde.project","formatVersion":1,"sections":{"hmi":' + '['.repeat(60) + ']'.repeat(60) + '}}', /anidamiento/);
bad('archivo enorme (>1 MiB)', () => '{"format":"plc-core-mde.project","formatVersion":1,"sections":{},"x":"' + 'a'.repeat(1100000) + '"}', /máximo/);
bad('cadena enorme dentro del límite de archivo', () => '{"format":"plc-core-mde.project","formatVersion":1,"sections":{},"x":"' + 'a'.repeat(450000) + '"}', /demasiado larga/);
bad('suma de integridad incorrecta (edición manual)', o => { o.sections.hmi.name = 'cambiado'; }, /integridad/);
bad('sección HMI con formato inválido', o => { o.sections.hmi = { format: 'x' }; o.integrity.value = I.crc32(I.canonSections(o.sections)); }, /hmi/);
bad('alarma inválida', o => { o.sections.alarms = { version: 1, alarms: [{ id: 'A1', name: '', tag: '', kind: 'ZZ', limit: 'x' }] }; o.integrity.value = I.crc32(I.canonSections(o.sections)); }, /alarms/);
bad('regla de diagnóstico con expresión maliciosa/ inválida', o => { o.sections.diag = { kind: 'plc-core-mde.diag.rules', version: 1, rules: [{ id: 'D0001', name: 'x', category: 'logic', severity: 'info', kind: 'cond', when: 'process.exit(1)' }] }; o.integrity.value = I.crc32(I.canonSections(o.sections)); }, /diag/);
bad('tendencias con intervalo inválido', o => { o.sections.trends = { cfg: {}, series: [{ tag: 'T0007', intervalMs: -5 }] }; o.integrity.value = I.crc32(I.canonSections(o.sections)); }, /trends/);
bad('programa PLC dañado', o => { o.sections.plc = { format: 'plc_project', formatVersion: 1, editor: 'fbd' }; o.integrity.value = I.crc32(I.canonSections(o.sections)); }, /plc/);
// I7: SVG con contenido activo → se descarta la imagen y se avisa (el resto se importa)
const svgBad = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>').toString('base64'), svgOk = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><rect width="5" height="5"/></svg>').toString('base64');
function withImg(b64) { const p = clone(hmiT); p.screens[0].objects = (p.screens[0].objects || []).concat([{ id: 'zz1', type: 'image', x: 1, y: 1, w: 20, h: 20, src: 'data:image/svg+xml;base64,' + b64, fit: 'contain' }]); return p; }
const pi = I.parse(I.serialize(I.build({ name: 'img', hmi: withImg(svgBad) })));
const imgSrc = p => JSON.stringify(p.sections.hmi).match(/data:image\/svg\+xml;base64,[A-Za-z0-9+/=]*/);
check('I7 SVG con <script>: la imagen se DESCARTA y se avisa; el proyecto sigue siendo importable', pi.ok && !imgSrc(pi) && pi.warnings.some(w => /SVG/.test(w)), [pi.errors, pi.warnings]);
const pi2 = I.parse(I.serialize(I.build({ name: 'img', hmi: withImg(svgOk) })));
check('I7b SVG inocuo se conserva', pi2.ok && !!imgSrc(pi2) && !pi2.warnings.some(w => /SVG/.test(w)), pi2.warnings);
['<svg xmlns="http://www.w3.org/2000/svg" onload="x()"></svg>', '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><div/></foreignObject></svg>', '<svg xmlns="http://www.w3.org/2000/svg"><rect style="fill:url(http://evil/x)"/></svg>', '<svg xmlns="http://www.w3.org/2000/svg"><a href="javascript:alert(1)"/></svg>', '<svg xmlns="http://www.w3.org/2000/svg"><image href="http://evil/x.png"/></svg>'].forEach((s, i) => {
  const r = I.parse(I.serialize(I.build({ name: 'img', hmi: withImg(Buffer.from(s).toString('base64')) }))); check('I7c variante activa #' + (i + 1) + ' descartada', r.ok && !imgSrc(r), r.warnings);
});
// I8: sección desconocida y sim sin motor
const unk = clone(full); unk.sections.zzz = { a: 1 }; unk.integrity.value = I.crc32(I.canonSections(unk.sections)); const pu = I.parse(JSON.stringify(unk));
check('I8 sección desconocida: se ignora y se informa', pu.ok && pu.ignored.some(s => /zzz/.test(s)) && !pu.sections.zzz);
// I9: aplicar transaccional con reversión
function mkTargets(failOn) { const st = { plc: 'P0', hmi: 'H0', alarms: 'A0', trends: 'T0', diag: 'D0' }, log = []; const t = {}; Object.keys(st).forEach(k => t[k] = { snapshot: () => st[k], apply: s => { if (failOn === k) throw new Error('boom en ' + k); st[k] = 'NEW_' + k; log.push('apply ' + k); }, restore: p => { st[k] = p; log.push('restore ' + k); } }); return { st, t, log }; }
let M = mkTargets(null); let ap = I.apply(pf, M.t);
check('I9 aplicar todas las secciones elegidas', ap.ok && ap.applied.length === Object.keys(pf.sections).length && M.st.hmi === 'NEW_hmi');
M = mkTargets('diag'); ap = I.apply(pf, M.t);
check('I9b si una sección falla, se REVIERTE todo (ninguna queda a medias)', !ap.ok && /Se revirtió todo/.test(ap.error) && Object.keys(M.st).every(k => /0$/.test(M.st[k])), M.st);
M = mkTargets(null); ap = I.apply(pf, M.t, ['hmi']); check('I9c aplicar solo la sección elegida', ap.ok && M.st.hmi === 'NEW_hmi' && M.st.plc === 'P0' && M.st.diag === 'D0');
check('I9d aplicar un análisis inválido no hace nada', !I.apply({ ok: false }, M.t).ok);
const noTarget = I.apply(pf, { hmi: M.t.hmi }); check('I9e sin destino para una sección → no aplica nada', !noTarget.ok && M.st.hmi === 'NEW_hmi' && true);
// I10: el módulo no puede tocar el PLC
const src = R('js/project/plc_integral.js'); check('I10 el módulo no usa fetch/XMLHttpRequest/PlcApi/eval/new Function/innerHTML/Web Crypto', !/\bfetch\b|XMLHttpRequest|PlcApi|\beval\(|new Function|innerHTML|crypto\.subtle/.test(src.replace(/\/\*[\s\S]*?\*\//g, '')));
// I11: compatibilidad con importadores existentes
const legacy = PP.parse(R('examples/Control_Tanque_FBD.plc')); check('I11 los importadores existentes (.plc) siguen funcionando', legacy.ok, legacy.errors);
check('I11b una sección plc del integral es el mismo .plc (se puede extraer tal cual)', pf.ok && PP.parse(JSON.stringify(pf.sections.plc)).ok);
const dd = DG.createDiag({ kb: () => null }); let dOk = true; try { dd.importText(JSON.stringify(pf.sections.diag), { mode: 'replace' }); } catch (e) { dOk = false; } check('I11c la sección diag se importa con el importador original de reglas', dOk);
// I12: rendimiento/tamaño razonables
check('I12 proyecto completo de ejemplo < 200 KiB', fullT.length < 204800, fullT.length);
console.log('PASS=' + pass + ' FAIL=' + fail); process.exit(fail ? 1 : 0);
