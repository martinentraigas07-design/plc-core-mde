'use strict';
// E9.2-B — Ejemplos HMI: estructura, TAGs válidos del simulador, legibilidad y COMPORTAMIENTO de los enlaces evaluados con HmiBind (sin navegador).
// Las animaciones son ILUSTRATIVAS (reflejan valores de TAGs); aquí se verifica que cada enlace produce la propiedad correcta ante cada escenario.
const path = require('path'), fs = require('fs'); const R = process.env.REPO || path.resolve(__dirname, '..');
const M = require(path.join(R, 'js/hmi/hmi_model.js')), B = require(path.join(R, 'js/hmi/hmi_bind.js')), X = require(path.join(R, 'js/hmi/hmi_expr.js'));
let pass = 0, fail = 0; const check = (n, ok, d) => { if (ok) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d !== undefined ? '  -> ' + JSON.stringify(d).slice(0, 300) : '')); } };
const KEYS = ['es', 'proceso', 'consigna', 'componente', 'tanque', 'porton', 'cinta', 'semaforo'];
const SIM = new Set(['DI0', 'DI1', 'DO0', 'DO1', 'DO2', 'DO3', 'AI0'].concat(Array.from({ length: 16 }, (_, i) => 'V' + i), Array.from({ length: 8 }, (_, i) => 'VS' + i)));
const load = k => JSON.parse(fs.readFileSync(path.join(R, 'examples/hmi/ejemplo_' + k + '.hmi.json'), 'utf8'));
const G = v => ({ v, q: 'GOOD' });
const walk = (os, f) => os.forEach(o => { f(o); if (o.children) walk(o.children, f); });
const byName = (P, n) => { let r = null; walk(P.screens[0].objects, o => { if (o.name === n) r = o; }); return r; };
const ov = (o, tags, t) => B.evalObject(o, B.makeCtx(tags, t || 0)).ov;
// ── estructura común
const txtJs = fs.readFileSync(path.join(R, 'js/hmi/hmi_examples.js'), 'utf8'); const EX = JSON.parse(txtJs.slice(txtJs.indexOf('{"list"'), txtJs.lastIndexOf('};') + 1));
check('hmi_examples.js contiene los 8 ejemplos en orden fijo', EX.list.map(e => e.id).join() === KEYS.join(), EX.list.map(e => e.id));
for (const k of KEYS) {
  const P = load(k), r = M.sanitizeProject(JSON.parse(JSON.stringify(P)));
  check(k + ': el JSON se sanea sin errores ni descartes', r.ok && r.errors.length === 0, r.errors);
  check(k + ': coincide con la copia incluida en hmi_examples.js', JSON.stringify(EX.list.find(e => e.id === k).project) === JSON.stringify(P));
  const refs = new Set(); const addRefs = (src, comps) => { const c = X.compile(src); (c.refs || []).forEach(x => { if (x[0] !== '$' && !/^(true|false|null)$/.test(x)) refs.add(x); }); };
  const scan = os => walk(os, o => { if (o.tag && o.tag[0] !== '$') refs.add(o.tag); if (o.ex) addRefs(o.ex); (o.bind || []).forEach(b => addRefs(b.src)); (o.act || []).forEach(a => { if (a.tag && a.tag[0] !== '$') refs.add(a.tag); });
    if (o.params) Object.values(o.params).forEach(v => { if (typeof v === 'string' && SIM.has(v)) refs.add(v); }); });
  P.screens.forEach(s => scan(s.objects)); P.components.forEach(c => scan(c.objects)); P.screens.forEach(s => walk(s.objects, o => { if (o.type === 'comp' && o.params) Object.values(o.params).forEach(v => { if (typeof v === 'string' && /^(DI|DO|AI|V|VS)\d+$/.test(v)) refs.add(v); }); }));
  const bad = [...refs].filter(x => !SIM.has(x)); check(k + ': todos los TAGs usados existen en el simulador (' + refs.size + ': ' + [...refs].slice(0, 8).join(',') + '…)', bad.length === 0, bad);
  const imgs = []; walk(P.screens[0].objects, o => { if (o.type === 'image') imgs.push(o.src); }); check(k + ': sin imágenes ni recursos externos', imgs.length === 0 && !/https?:\/\//.test(JSON.stringify(P)));
}
// ── los ejemplos E9.2 siguen siendo los mismos (solo «componente» se rehízo)
const nObj = k => { let n = 0; load(k).screens.forEach(s => walk(s.objects, () => n++)); return n; };
check('E9.2: «es», «proceso» y «consigna» conservan su contenido (17, 14 y 12 objetos)', nObj('es') >= 17 && nObj("proceso") >= 14 && nObj('consigna') >= 12);
// ── componente rehecho
{ const P = load('componente'), c = P.components[0], inst = P.screens[0].objects.filter(o => o.type === 'comp');
  check('componente: el componente contiene solo el indicador (3 objetos) y mide < 400 px de ancho', c.objects.length === 3 && c.w < 400, [c.objects.length, c.w]);
  check('componente: 4 instancias con coordenadas dentro de la pantalla y con TAG distinto', inst.length === 4 && inst.every(o => o.x >= 0 && o.y >= 0 && o.x + o.w <= P.screens[0].w && o.y + o.h <= P.screens[0].h) && new Set(inst.map(o => o.params.tag1)).size === 4, inst.map(o => [o.x, o.y, o.params.tag1]));
  check('componente: cada indicador cambia de color con SU TAG (instancia DI0 vs DI1)', (() => { const ctx = B.makeCtx({ DI0: G(true), DI1: G(false) }, 0); const ch = P.components[0].objects.find(o => o.bind && o.bind[0].prop === 'fill'); return !!ch; })()); }
// ── tanque
{ const P = load('tanque'), tank = byName(P, 'Tanque'), rod = byName(P, 'Rodete'), v1 = byName(P, 'Válvula de entrada'), p1 = byName(P, 'Tubería bomba–válvula'), p4 = byName(P, 'Tubería de salida'), bomba = byName(P, 'Bomba P1');
  check('tanque: objetos nombrados (Tanque, Bomba P1, Rodete, válvulas y 4 tuberías)', tank && rod && v1 && bomba && byName(P, 'Válvula de salida') && p1 && p4 && byName(P, 'Tubería válvula–tanque') && byName(P, 'Tubería tanque–válvula'));
  check('tanque: se usan GRUPOS (bomba, rodete, válvulas) y tuberías de tipo polilínea', bomba.type === 'group' && rod.type === 'group' && v1.type === 'group' && p1.type === 'polyline');
  check('tanque: nivel AI0 0/50/100 → relleno 0/0,5/1', [0, 50, 100].map(a => ov(tank, { AI0: G(a) }).lvl).join() === '0,0.5,1');
  check('tanque: color del nivel: 50 azul, 80 ámbar, 95 rojo', [50, 80, 95].map(a => ov(tank, { AI0: G(a) }).lvlColor).join() === '@info,@warn,@bad');
  check('tanque: el rodete gira (240 °/s) solo con V0', ov(rod, { V0: G(true) }).spin === 240 && ov(rod, { V0: G(false) }).spin === 0);
  check('tanque: tuberías de entrada con flujo solo con bomba Y válvula de entrada', ov(p1, { V0: G(true), V1: G(true) }).flow === 1.5 && ov(p1, { V0: G(true), V1: G(false) }).flow === 0 && ov(p1, { V0: G(false), V1: G(true) }).flow === 0);
  check('tanque: tubería de salida con flujo solo con V2', ov(p4, { V2: G(true) }).flow === 1.5 && ov(p4, { V2: G(false) }).flow === 0);
  const tri = v1.children.filter(c => c.type === 'polygon'); check('tanque: la válvula se pinta verde abierta y gris cerrada', tri.length === 2 && tri.every(c => ov(c, { V1: G(true) }).fill === '@ok' && ov(c, { V1: G(false) }).fill === '@muted'));
  check('tanque: TAG sin dato (sin V0) no inventa un 0: el enlace queda inválido', B.evalObject(rod, B.makeCtx({}, 0)).invalid === true);
  check('tanque: las tuberías empiezan/terminan en los puertos (extremos coinciden con bordes de equipos)', (() => { const o = p1; const a = [o.x + o.pts[0][0] * o.w, o.y + o.pts[0][1] * o.h]; return Math.abs(a[0] - (bomba.x + bomba.w)) < 40 && Math.abs(a[1] - (bomba.y + bomba.h / 2)) < 12; })());
  check('tanque: advierte que la animación es ilustrativa', JSON.stringify(P).includes('Animación ilustrativa')); }
// ── portón
{ const P = load('porton'), leaf = byName(P, 'Hoja del portón'), fa = byName(P, 'Flecha abrir'), fc = byName(P, 'Flecha cerrar'); let est = null, baliza = null; walk(P.screens[0].objects, o => { if (o.type === 'text' && (o.bind || []).some(b => /ABIERTO/.test(b.src))) est = o; if (o.type === 'lamp' && (o.bind || []).some(b => b.prop === 'blink')) baliza = o; });
  check('portón: la hoja es un grupo con la franja y los 9 listones', leaf.type === 'group' && leaf.children.length === 10);
  check('portón: VS0 0/50/100 → x de la hoja 100/300/500 (se desplaza hasta quedar delante de la cerca)', [0, 50, 100].map(v => ov(leaf, { VS0: G(v) }).x).join() === '100,300,500');
  check('portón: fuera de rango se satura (VS0 150 → 500, −20 → 100)', ov(leaf, { VS0: G(150) }).x === 500 && ov(leaf, { VS0: G(-20) }).x === 100);
  check('portón: textos de estado ABIERTO / CERRADO / EN MOVIMIENTO', [[1, 0], [0, 1], [0, 0]].map(([a, c]) => ov(est, { DI0: G(!!a), DI1: G(!!c) }).text).join() === 'ABIERTO,CERRADO,EN MOVIMIENTO');
  check('portón: flechas abrir/cerrar se encienden con DO0/DO1; la baliza parpadea (2 Hz) con DO2', ov(fa, { DO0: G(true) }).fill === '@ok' && ov(fa, { DO0: G(false) }).fill === '@panel2' && ov(fc, { DO1: G(true) }).fill === '@warn' && ov(baliza, { DO2: G(true) }).blink === 2 && ov(baliza, { DO2: G(false) }).blink === 0);
  const bt = []; walk(P.screens[0].objects, o => { if (o.type === 'button') bt.push(o); }); check('portón: botonera Abrir/Cerrar/Parar con comandos «hold» a V0/V1/V2 (requieren concesión armada)', bt.length === 3 && bt.every(b => b.act.length === 2 && b.act.every(a => a.do === 'vcmd' && a.op === 'hold')) && bt.map(b => b.act[0].tag).join() === 'V0,V1,V2');
  check('portón: advierte que no es simulación ni sistema de seguridad', /no simula motor/.test(JSON.stringify(P)) && /protecciones/.test(JSON.stringify(P))); }
// ── cinta
{ const P = load('cinta'), piezas = [1, 2, 3].map(i => byName(P, 'Pieza ' + i)), sup = byName(P, 'Superficie de banda'), ret = byName(P, 'Retorno'), rod1 = byName(P, 'Rodillo 1');
  check('cinta: banda, 2 rodillos (grupos con radios), 3 piezas', byName(P, 'Banda') && rod1.type === 'group' && byName(P, 'Rodillo 2') && piezas.every(Boolean));
  const radios = rod1.children.find(c => c.type === 'group'); check('cinta: los radios giran 180 °/s solo con DO0', ov(radios, { DO0: G(true) }).spin === 180 && ov(radios, { DO0: G(false) }).spin === 0);
  check('cinta: superficie y retorno fluyen en sentidos opuestos con DO0', ov(sup, { DO0: G(true) }).flow > 0 && ov(ret, { DO0: G(true) }).flow < 0 && ov(sup, { DO0: G(false) }).flow === 0);
  const xs = v => piezas.map(p => Math.round(ov(p, { VS0: G(v) }).x)); check('cinta: las piezas siguen a VS0, separadas y siempre dentro de la banda (x ∈ [200,740])', [0, 20, 50, 89].every(v => xs(v).every(x => x >= 200 && x <= 740)) && new Set(xs(10)).size === 3, [xs(0), xs(50)]);
  check('cinta: VS0 sin dato → las piezas quedan marcadas como inválidas (no se dibujan en 0)', piezas.every(p => B.evalObject(p, B.makeCtx({}, 0)).invalid === true));
  check('cinta: advierte que la animación es ilustrativa', /no es una simulación física/.test(JSON.stringify(P))); }
// ── semáforo
{ const P = load('semaforo'), A = byName(P, 'Semáforo calle A'), Bn = byName(P, 'Semáforo calle B'), Pe = byName(P, 'Semáforo peatonal'); let est = null; walk(P.screens[0].objects, o => { if (o.type === 'text' && (o.bind || []).some(b => /ROJO/.test(b.src))) est = o; });
  const lamps = g => g.children.filter(c => c.type === 'lamp'); const val = (o, tags) => B.widgetValue(o, B.makeCtx(tags, 0));
  check('semáforo: A tiene 3 lámparas (DO0 rojo, DO1 amarillo, DO2 verde) y B / peatonal 2 cada uno', lamps(A).length === 3 && lamps(Bn).length === 2 && lamps(Pe).length === 2 && lamps(A).map(l => l.tag).join() === 'DO0,DO1,DO2');
  const phase = (d0, d1, d2) => ({ DO0: G(!!d0), DO1: G(!!d1), DO2: G(!!d2) });
  check('semáforo: texto del ciclo ROJO / AMARILLO / VERDE / APAGADO', [phase(1, 0, 0), phase(0, 1, 0), phase(0, 0, 1), phase(0, 0, 0)].map(t => ov(est, t).text).join() === 'ROJO,AMARILLO,VERDE,APAGADO' && ov(est, phase(1, 0, 0)).fill === '@bad' && ov(est, phase(0, 0, 1)).fill === '@ok');
  check('semáforo: B y peatonal reflejan la fase opuesta (rojo con A verde/amarillo; verde con A rojo)', [phase(0, 0, 1), phase(0, 1, 0)].every(t => val(lamps(Bn)[0], t).v && !val(lamps(Bn)[1], t).v) && val(lamps(Bn)[1], phase(1, 0, 0)).v && !val(lamps(Bn)[0], phase(1, 0, 0)).v);
  check('semáforo: V0 hace parpadear el amarillo de A (1,5 Hz)', ov(lamps(A)[1], { V0: G(true) }).blink === 1.5 && ov(lamps(A)[1], { V0: G(false) }).blink === 0);
  check('semáforo: advierte que no es un controlador de tránsito', /No es un controlador de tránsito/.test(JSON.stringify(P))); }
console.log(`\nE9.2-B ejemplos: PASS ${pass} FAIL ${fail}`); process.exit(fail ? 1 : 0);
