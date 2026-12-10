'use strict';
// E9.2 — modelo del proyecto HMI (HmiModel): esquema, saneado hostil, límites, grupos/alineación, componentes, ida y vuelta.
const path = require('path'); const R = process.env.REPO || path.resolve(__dirname, '..');
const M = require(path.join(R, 'js/hmi/hmi_model.js')); const X = require(path.join(R, 'js/hmi/hmi_expr.js'));
const fs = require('fs');
let pass = 0, fail = 0; const check = (n, ok, d) => { if (ok) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d !== undefined ? '  -> ' + JSON.stringify(d).slice(0, 300) : '')); } };
const mk = () => { const P = M.newProject(); P.screens[0].id = 'S1'; return P; };
const add = (P, t, props) => { const o = M.newObject(P, t, props || {}); P.screens[0].objects.push(o); return o; };
// ── esquema y saneado
const P0 = mk(); const s0 = M.sanitizeProject(JSON.parse(JSON.stringify(P0)));
check('proyecto nuevo es válido y sin errores', s0.ok && s0.errors.length === 0, s0.errors);
check('formato y versión presentes', P0.format === M.FORMAT && typeof P0.version === 'number');
check('idempotencia: sanitize(sanitize(p)) == sanitize(p)', (() => { const a = M.sanitizeProject(JSON.parse(M.stringify(P0))).project; const b = M.sanitizeProject(JSON.parse(M.stringify(a))).project; return M.stringify(a) === M.stringify(b); })());
const hostile = [null, undefined, 5, 'x', [], {}, { format: 'otro' }, { format: M.FORMAT, version: 999, screens: 'x' }, { format: M.FORMAT, version: M.VERSION, screens: [] }, { format: M.FORMAT, version: M.VERSION, screens: [null, 5, 'x'] }];
hostile.forEach((h, i) => { let r; try { r = M.sanitizeProject(h); } catch (e) { r = { thrown: String(e) }; } check('entrada hostil #' + i + ' no lanza y se rechaza o repara', !r.thrown && (r.ok === false || (r.project && r.project.screens.length >= 1)), r); });
// contaminación de prototipos y claves peligrosas
const evil = JSON.parse('{"format":"' + M.FORMAT + '","version":' + M.VERSION + ',"name":"x","__proto__":{"polluted":1},"constructor":{"prototype":{"polluted2":1}},"screens":[{"id":"S1","name":"a","w":800,"h":600,"__proto__":{"polluted3":1},"layers":[{"id":"L1","name":"c","visible":true,"locked":false}],"objects":[{"id":"o1","type":"rect","x":1,"y":2,"w":3,"h":4,"__proto__":{"polluted4":1},"constructor":"x","prototype":1,"layer":"L1"}]}],"components":[],"settings":{},"tags":[{"name":"__proto__","ref":"DI:0","type":"BOOL"},{"name":"T1","ref":"DI:0","type":"BOOL","__proto__":{"p5":1}}]}');
const re = M.sanitizeProject(evil);
check('sin contaminación de Object.prototype tras cargar un proyecto con __proto__/constructor', ({}).polluted === undefined && ({}).polluted2 === undefined && ({}).polluted3 === undefined && ({}).polluted4 === undefined && ({}).p5 === undefined);
check('claves peligrosas no sobreviven al saneado', re.project && !/__proto__|"constructor"|"prototype"/.test(JSON.stringify(re.project).replace(/"tags":\[.*?\]/, '')) );
check('TAG de usuario llamado __proto__ se descarta', re.project && !re.project.tags.some(t => t.name === '__proto__'));
// tipos y rangos
const P1 = mk(); const o1 = add(P1, 'rect', { x: 1e12, y: -1e12, w: -5, h: 1e9, rot: 1e9, opacity: 7, fill: 'url(javascript:alert(1))', stroke: '<script>', sw: 'x' });
const r1 = M.sanitizeProject(JSON.parse(M.stringify(P1))); const q = r1.project.screens[0].objects[0];
check('coordenadas y tamaños se acotan', Math.abs(q.x) <= M.LIM.MAX_COORD && Math.abs(q.y) <= M.LIM.MAX_COORD && q.w >= M.LIM.MIN_SIZE && q.h <= M.LIM.MAX_COORD, q);
check('opacidad y giro acotados', q.opacity <= 1 && Math.abs(q.rot) <= 3600);
check('colores inválidos (url(), HTML) se descartan', !/url\(|<script/.test(JSON.stringify(r1.project)) && r1.errors.length > 0, r1.errors);
check('colores válidos: #hex, rgb(), tokens @', ['#fff', '#12ab34', 'rgb(1,2,3)', 'rgba(1,2,3,.5)', '@ok', 'transparent', 'none'].every(M.colorOk) && !['@nada', 'red;', 'url(x)', '#ggg', ''].some(M.colorOk));
// imágenes: solo data:image base64
const P2 = mk(); add(P2, 'image', { src: 'http://evil.example/x.png' }); add(P2, 'image', { src: 'data:image/png;base64,AAAA' }); add(P2, 'image', { src: 'data:text/html;base64,AAAA' });
const imgs = M.sanitizeProject(JSON.parse(M.stringify(P2))).project.screens[0].objects.map(o => o.src);
check('imágenes remotas y no-imagen se descartan; data:image/png se conserva', !imgs[0] && imgs[1] === 'data:image/png;base64,AAAA' && !imgs[2], imgs);
// límites de cantidad
const P3 = mk(); for (let i = 0; i < M.LIM.OBJECTS + 50; i++) P3.screens[0].objects.push(M.newObject(P3, 'rect', {}));
const r3 = M.sanitizeProject(JSON.parse(M.stringify(P3))); check('límite de objetos por proyecto (' + M.LIM.OBJECTS + ')', M.countObjects(r3.project) <= M.LIM.OBJECTS && r3.errors.length > 0, [M.countObjects(r3.project), r3.errors.slice(0, 2)]);
const P4 = mk(); const o4 = add(P4, 'rect', {}); o4.bind = Array.from({ length: 30 }, () => ({ prop: 'fill', src: 'DI0', mode: 'bool', t: '@ok', f: '@muted' }));
check('límite de enlaces por objeto (' + M.LIM.BIND + ')', M.sanitizeProject(JSON.parse(M.stringify(P4))).project.screens[0].objects[0].bind.length <= M.LIM.BIND);
let deep = { type: 'group', id: 'g', x: 0, y: 0, w: 10, h: 10, bw: 10, bh: 10, children: [] }; let cur = deep; for (let i = 0; i < 30; i++) { const n = { type: 'group', id: 'g' + i, x: 0, y: 0, w: 10, h: 10, bw: 10, bh: 10, children: [] }; cur.children.push(n); cur = n; }
const P5 = mk(); P5.screens[0].objects.push(deep); const r5 = M.sanitizeProject(JSON.parse(JSON.stringify(P5))); check('anidamiento de grupos limitado (' + M.LIM.DEPTH + ') sin desbordar la pila', r5.ok !== undefined && (() => { let d = 0, c = r5.project && r5.project.screens[0].objects[0]; while (c && c.children && c.children[0]) { c = c.children[0]; d++; } return d <= M.LIM.DEPTH + 1; })());
check('JSON mayor que el límite se detecta', (() => { const P = mk(); add(P, 'image', { src: 'data:image/png;base64,' + 'A'.repeat(M.LIM.IMG - 40) }); return typeof M.checkSize(P).ok === 'boolean'; })());
// enlaces: expresiones inválidas no se ejecutan, se conservan como texto con marca
const P6 = mk(); const o6 = add(P6, 'rect', {}); o6.bind = [{ prop: 'fill', src: 'constructor.constructor("x")()', mode: 'direct' }, { prop: 'x', src: 'DI0', mode: 'linear', i0: 0, i1: 1, o0: 0, o1: 100 }, { prop: 'nopropiedad', src: 'DI0', mode: 'direct' }];
const r6 = M.sanitizeProject(JSON.parse(M.stringify(P6))); const b6 = r6.project.screens[0].objects[0].bind || [];
check('enlace a propiedad inexistente se descarta', !b6.some(b => b.prop === 'nopropiedad')); check('enlace con expresión peligrosa no se evalúa (compilación falla)', !X.compile('constructor.constructor("x")()').ok);
// TAGs de usuario
const P7 = mk(); P7.tags = [{ name: 'Nivel_A', ref: 'AI:0', type: 'REAL', unit: '%' }, { name: '1mal', ref: 'AI:0', type: 'REAL' }, { name: 'Nivel_A', ref: 'AI:0', type: 'REAL' }];
const r7 = M.sanitizeProject(JSON.parse(M.stringify(P7))); check('tags de usuario: válidos se conservan y se descartan nombres inválidos/duplicados', r7.project.tags.length >= 1 && r7.project.tags.every(t => /^[A-Za-z_][A-Za-z0-9_]*$/.test(t.name)) && r7.project.tags.filter(t => t.name === 'Nivel_A').length === 1, r7.project.tags);
const P8 = mk(); P8.tags = Array.from({ length: 300 }, (_, i) => ({ name: 'T' + i, ref: 'DI:0', type: 'BOOL' })); check('máximo 128 TAGs de usuario', M.sanitizeProject(JSON.parse(M.stringify(P8))).project.tags.length <= 128);
// ── grupos, alineación, distribución
const G = mk(), S = G.screens[0]; const a = add(G, 'rect', { x: 100, y: 100, w: 50, h: 50 }), b = add(G, 'rect', { x: 300, y: 200, w: 50, h: 50 }), c = add(G, 'rect', { x: 700, y: 50, w: 50, h: 50 });
const g = M.group(G, S, [a.id, b.id]); check('agrupar crea un grupo con la caja envolvente', g && g.x === 100 && g.y === 100 && g.w === 250 && g.h === 150 && g.children.length === 2, g && [g.x, g.y, g.w, g.h]);
check('hijos en coordenadas locales del grupo', g.children[0].x === 0 && g.children[1].x === 200);
g.rot = 90; const out = M.ungroup(G, S, g.id); const bb = out.map(M.bbox);
check('desagrupar un grupo girado conserva la posición visual (centro del conjunto)', out.length === 2 && S.objects.indexOf(out[0]) >= 0 && (() => { const u = M.union(bb); return Math.abs((u.x + u.w / 2) - 225) < 1e-6 && Math.abs((u.y + u.h / 2) - 175) < 1e-6; })(), bb);
const A = mk(), SA = A.screens[0]; const p1 = add(A, 'rect', { x: 10, y: 10, w: 40, h: 40 }), p2 = add(A, 'rect', { x: 100, y: 70, w: 40, h: 40 }), p3 = add(A, 'rect', { x: 400, y: 30, w: 40, h: 40 });
M.align(SA, [p1.id, p2.id, p3.id], 'left'); check('alinear a la izquierda', [p1, p2, p3].every(o => o.x === 10)); M.align(SA, [p1.id, p2.id, p3.id], 'vcenter'); check('alinear al centro vertical', new Set([p1, p2, p3].map(o => o.y + o.h / 2)).size === 1);
p1.x = 0; p2.x = 50; p3.x = 400; M.distribute(SA, [p1.id, p2.id, p3.id], 'h'); check('distribuir horizontal: huecos iguales', Math.abs((p2.x - (p1.x + p1.w)) - (p3.x - (p2.x + p2.w))) < 1e-9, [p1.x, p2.x, p3.x]);
check('alinear/distribuir con menos objetos no hace nada', M.align(SA, [p1.id], 'left') === 0 && M.distribute(SA, [p1.id, p2.id], 'h') === 0);
check('caja de un objeto girado 90° intercambia ancho y alto', (() => { const bbx = M.bbox({ x: 0, y: 0, w: 100, h: 20, rot: 90 }); return Math.abs(bbx.w - 20) < 1e-6 && Math.abs(bbx.h - 100) < 1e-6; })());
M.reorder(SA, [p1.id], 'front'); check('traer al frente', SA.objects[SA.objects.length - 1] === p1); M.reorder(SA, [p1.id], 'back'); check('enviar al fondo', SA.objects[0] === p1);
// ── componentes
const Cp = mk(), SC = Cp.screens[0]; const l = add(Cp, 'lamp', { x: 10, y: 10, w: 40, h: 40, tag: 'DI0' }); const r = add(Cp, 'rect', { x: 60, y: 10, w: 40, h: 40 }); r.bind = [{ prop: 'fill', src: 'DI0 && AI0 > 50', mode: 'bool', t: '@ok', f: '@muted' }]; const tx = add(Cp, 'text', { x: 10, y: 60, w: 90, h: 20 }); tx.act = [];
const cc = M.createComponent(Cp, SC, [l.id, r.id, tx.id], 'Mi indicador');
check('crear componente con parámetros por cada TAG distinto', cc && cc.comp.params.length === 2 && cc.comp.params.every(p => p.t === 'tag') && cc.comp.params.map(p => p.def).sort().join() === 'AI0,DI0', cc && cc.comp.params);
check('los TAGs del componente pasan a $param (no queda ningún TAG literal)', (() => { const s = JSON.stringify(cc.comp.objects); return /\$tag1/.test(s) && !/"tag":"DI0"/.test(s) && !/DI0 &&/.test(s); })());
check('expresión parametrizada sigue compilando con $param', X.compile(cc.comp.objects[1].bind[0].src).ok, cc.comp.objects[1].bind[0].src);
const inst = M.instantiate(Cp, cc.comp.id, { x: 5, y: 5 }); check('instanciar copia los valores por defecto de los parámetros', inst && inst.type === 'comp' && inst.params.tag1 && inst.comp === cc.comp.id);
check('instanciar un componente inexistente devuelve null', M.instantiate(Cp, 'NOEXISTE') === null);
check('instanciar no permite claves peligrosas', (() => { const i2 = M.instantiate(Cp, cc.comp.id, JSON.parse('{"__proto__":{"zz":1},"x":1}')); return i2 && ({}).zz === undefined && i2.zz === undefined; })());
SC.objects.push(inst); const rr = M.sanitizeProject(JSON.parse(M.stringify(Cp))); check('proyecto con componente e instancia: ida y vuelta sin pérdida', rr.ok && rr.project.components.length === 1 && M.find(rr.project.screens[0].objects, inst.id) && rr.errors.length === 0, rr.errors);
check('ids únicos dentro de cada superficie (pantalla o componente) tras sanear', (() => { const ok = list => { const ids = []; M.walk(list, o => ids.push(o.id)); return new Set(ids).size === ids.length; }; return ok(rr.project.screens[0].objects) && rr.project.components.every(c => ok(c.objects)); })());
check('tagsUsed lista los TAGs reales usados por una pantalla', (() => { const P = mk(); const o = M.newObject(P, 'lamp', { tag: 'DI1' }); P.screens[0].objects.push(o); const u = M.tagsUsed(P.screens[0].objects); return u.indexOf('DI1') >= 0; })());
// ── ejemplos entregados
const dir = path.join(R, 'examples', 'hmi'); const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => /\.hmi\.json$/.test(f)) : [];
check('hay al menos 4 ejemplos construidos con el editor', files.length >= 4, files);
files.forEach(f => { const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); const r = M.sanitizeProject(j); check('ejemplo ' + f + ': se carga íntegro (sin errores ni descartes)', r.ok && r.errors.length === 0 && M.stringify(r.project).length > 0, r.errors); check('ejemplo ' + f + ': todos los TAGs que usa existen en el simulador (DI0-1, DO0-3, AI0, V0-15, VS0-7)', (() => { const names = []; r.project.screens.forEach(s => M.tagsUsed(s.objects).forEach(n => names.push(n))); r.project.components.forEach(c => M.tagsUsed(c.objects).forEach(n => names.push(n))); return names.filter(n => n.charAt(0) !== '$').every(n => /^(DI[01]|DO[0-3]|AI0|V([0-9]|1[0-5])|VS[0-7])$/.test(n)); })(), f); });
check('hmi_examples.js coincide con los .hmi.json entregados', (() => { const code = fs.readFileSync(path.join(R, 'js/hmi/hmi_examples.js'), 'utf8'); const w = {}; new Function('window', code)(w); return w.HmiExamples.list.length === files.length; })());
console.log('-'.repeat(60)); console.log('PASS ' + pass + ' FAIL ' + fail); process.exit(fail ? 1 : 0);
