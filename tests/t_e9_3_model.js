'use strict';
// E9.3 — Modelo HMI: widgets de supervisión (alarmbar / alarmlist / trend): tipos, propiedades acotadas, saneado hostil, ida y vuelta.
const path = require('path'); const R = process.env.REPO || path.resolve(__dirname, '..');
const M = require(path.join(R, 'js/hmi/hmi_model.js'));
let pass = 0, fail = 0; const check = (n, ok, d) => { if (ok) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d !== undefined ? '  -> ' + JSON.stringify(d).slice(0, 300) : '')); } };
const mk = () => { const P = M.newProject(); P.screens[0].id = 'S1'; return P; };
const add = (P, t, props) => { const o = M.newObject(P, t, props || {}); P.screens[0].objects.push(o); return o; };
const san = P => M.sanitizeProject(JSON.parse(M.stringify(P)));
const SUP = ['alarmbar', 'alarmlist', 'trend'];
check('W1 los tres tipos existen y están marcados sup:true', SUP.every(t => M.TYPES[t] && M.TYPES[t].sup === true), SUP.map(t => M.TYPES[t] && M.TYPES[t].sup));
{ const P = mk(); SUP.forEach(t => add(P, t)); const r = san(P); check('W2 proyecto con los tres widgets: válido, sin errores y con 3 objetos', r.ok && r.errors.length === 0 && r.project.screens[0].objects.filter(o => SUP.includes(o.type)).length === 3, r.errors);
  const a = M.stringify(r.project), b = M.stringify(san(r.project).project); check('W3 idempotencia del saneado y ida y vuelta sin pérdida', a === b); }
{ const P = mk(); const l = add(P, 'alarmlist', { rows: 9999, show: 'todo', fs: 1e9 }); const t = add(P, 'trend', { win: -5, ymode: 'otro', tlist: 'x'.repeat(5000) }); const r = san(P); const o = r.project.screens[0].objects;
  const L = o.find(x => x.type === 'alarmlist'), T = o.find(x => x.type === 'trend');
  check('W4 rows se acota (3..30), show/ymode inválidos se descartan (valor por defecto) o son válidos', L.rows >= 3 && L.rows <= 30 && (L.show === undefined || ['all', 'active', 'unack'].includes(L.show)) && (T.ymode === undefined || ['abs', 'norm'].includes(T.ymode)), [L.rows, L.show, T.ymode]);
  check('W5 win se acota (10..86400 s) y tlist se recorta a 200 caracteres', T.win >= 10 && T.win <= 86400 && String(T.tlist).length <= 200, [T.win, String(T.tlist).length]); }
{ const evil = { format: M.FORMAT, version: M.VERSION, name: 'x', screens: [{ id: 'S1', name: 'a', w: 800, h: 480, objects: [{ id: 'O1', type: 'trend', x: 0, y: 0, w: 300, h: 200, tlist: '<img src=x onerror=alert(1)>,__proto__', win: '300);alert(1)//' }, { id: 'O2', type: 'alarmlist', x: 0, y: 0, w: 300, h: 200, show: '<script>' }] }] };
  let r; try { r = M.sanitizeProject(evil); } catch (e) { r = { thrown: String(e) }; } check('W6 entrada hostil en propiedades de supervisión no lanza y no conserva marcado', !r.thrown && !/<script|onerror=/.test(JSON.stringify(r.project || {}).replace(/"tlist":"[^"]*"/, '')), r.thrown); }
{ const P = mk(); const o = add(P, 'alarmbar'); check('W7 tamaños mínimos/por defecto coherentes (el widget es legible)', o.w >= 200 && o.h >= 40); }
{ const fs = require('fs'), A = require(path.join(R, 'js/scada/scada_alarm.js')), H = require(path.join(R, 'js/scada/scada_hist.js'));
  const hp = JSON.parse(fs.readFileSync(path.join(R, 'examples/supervision/ejemplo_supervision.hmi.json'), 'utf8')); const r = M.sanitizeProject(hp);
  check('W8 ejemplo HMI de supervisión: saneado sin errores y con los 3 widgets', r.ok && r.errors.length === 0 && SUP.every(t => r.project.screens[0].objects.some(o => o.type === t)), r.errors);
  const cj = JSON.parse(fs.readFileSync(path.join(R, 'examples/supervision/ejemplo_supervision.alarmas.json'), 'utf8')); let ok = true; try { const e = A.createEngine(); e.load(cj.alarms); const h = H.createHistorian({ backend: H.MemoryBackend(), cfg: {} }); h.setConfig(cj.hist); ok = e.list().length === 3 && h.series().length >= 1; } catch (x) { ok = false; }
  check('W9 ejemplo de configuración de alarmas/historial: carga válida (3 alarmas, series)', ok); }
console.log('E9.3 modelo HMI: PASS ' + pass + ' FAIL ' + fail); process.exit(fail ? 1 : 0);
