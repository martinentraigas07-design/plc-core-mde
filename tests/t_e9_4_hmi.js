'use strict';
// E9.4 — Widget HMI «Diagnósticos» (diaglist): modelo, propiedades acotadas, saneado hostil, ida y vuelta, dibujo con DOM mínimo simulado y sin acciones sobre el PLC.
const path = require('path'), fs = require('fs'); const R = process.env.REPO || path.resolve(__dirname, '..');
const M = require(path.join(R, 'js/hmi/hmi_model.js'));
let pass = 0, fail = 0; const check = (n, ok, d) => { if (ok) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d !== undefined ? '  -> ' + JSON.stringify(d).slice(0, 300) : '')); } };
const mk = () => { const P = M.newProject(); P.screens[0].id = 'S1'; return P; };
const add = (P, t, props) => { const o = M.newObject(P, t, props || {}); P.screens[0].objects.push(o); return o; };
const san = P => M.sanitizeProject(JSON.parse(M.stringify(P)));
check('H1 el tipo diaglist existe y es de supervisión (sup:true)', M.TYPES.diaglist && M.TYPES.diaglist.sup === true && M.TYPES.diaglist.label === 'Diagnósticos');
{ const P = mk(); add(P, 'diaglist'); const r = san(P); check('H2 proyecto con el widget: válido y sin errores', r.ok && r.errors.length === 0 && r.project.screens[0].objects[0].type === 'diaglist', r.errors); check('H3 idempotencia del saneado', M.stringify(r.project) === M.stringify(san(r.project).project)); }
{ const P = mk(); add(P, 'diaglist', { rows: 99999, fs: 1e9 }); const o = san(P).project.screens[0].objects[0]; check('H4 rows se acota (3..30)', o.rows >= 3 && o.rows <= 30, o.rows); }
{ const evil = { format: M.FORMAT, version: M.VERSION, name: 'x', screens: [{ id: 'S1', name: 'a', w: 800, h: 480, objects: [{ id: 'O1', type: 'diaglist', x: 0, y: 0, w: 300, h: 200, rows: '<script>', fill: '<img src=x onerror=alert(1)>' }] }] };
  let r; try { r = M.sanitizeProject(evil); } catch (e) { r = { thrown: String(e) }; } check('H5 entrada hostil no lanza ni conserva marcado', !r.thrown && !/<script|onerror/.test(JSON.stringify(r.project || {})), r.thrown); }
// dibujo con un DOM SVG mínimo
const S = require(path.join(R, 'js/hmi/hmi_sup.js'));
function mkEl(n) { return { n, attrs: {}, kids: [], textContent: '', setAttribute(k, v) { this.attrs[k] = v; }, appendChild(c) { this.kids.push(c); return c; }, addEventListener() { }, get firstChild() { return this.kids[0] || null; }, removeChild(c) { this.kids.splice(this.kids.indexOf(c), 1); } }; }
global.document = { createElementNS: (ns, n) => mkEl(n) };
const texts = g => { const o = []; (function w(e) { if (e.n === 'text') o.push(e.textContent); e.kids.forEach(w); }(g)); return o; };
const env = { col: x => '#000', mode: 'run', themeKey: 'x' };
{ const g = mkEl('g'); S.detach(); S.draw('diaglist', g, { rows: 5, fc: '@text', fs: 13 }, 560, 240, { col: env.col, mode: 'edit', themeKey: 'a' }); const t = texts(g).join('|'); check('H6 en diseño muestra un EJEMPLO rotulado', /ejemplo de diseño/.test(t) && /Diagnósticos/.test(t), t); }
{ const g = mkEl('g'); S.detach(); S.draw('diaglist', g, { rows: 5, fc: '@text', fs: 13 }, 560, 240, { col: env.col, mode: 'run', themeKey: 'b' }); check('H7 en ejecución sin supervisor avisa y no inventa datos', /Supervisión no disponible/.test(texts(g).join('|'))); }
{ const calls = []; const sup = { diag: { list: () => [{ key: 'D0001#1', severity: 'critical', title: 'Falla de prueba', since: 1.7e12, dataLost: false }, { key: 'D0002#1', severity: 'info', title: 'Info', since: 0, detectedAt: 1.7e12, dataLost: true }] }, alarms: new Proxy({}, { get: (_, k) => () => { calls.push('alarms.' + String(k)); return []; } }), hist: {} };
  S.attach(sup, { byName: () => null }); const g = mkEl('g'); S.draw('diaglist', g, { rows: 5, fc: '@text', fs: 13 }, 560, 240, { col: env.col, mode: 'run', themeKey: 'c' }); const t = texts(g).join('|');
  check('H8 en ejecución lista los diagnósticos reales con severidad y marca de sin dato', /CRÍTICO/.test(t) && /Falla de prueba/.test(t) && /sin dato/.test(t) && !/ejemplo de diseño/.test(t), t);
  check('H9 el widget no llama a nada que modifique alarmas ni al PLC', calls.length === 0, calls);
  const src = fs.readFileSync(path.join(R, 'js/hmi/hmi_sup.js'), 'utf8'); const seg = src.slice(src.indexOf('function drawDiag'), src.indexOf('function drawTrend'));
  check('H10 el código del widget no usa innerHTML, fetch ni acciones de escritura', !/innerHTML|fetch\(|\.ack\(|cmdr|\.write|\.set\(/.test(seg)); }
console.log('E9.4 widget HMI de diagnóstico: PASS ' + pass + ' FAIL ' + fail); process.exit(fail ? 1 : 0);
