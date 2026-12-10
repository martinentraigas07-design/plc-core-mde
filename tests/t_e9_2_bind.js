'use strict';
// E9.2 — enlaces propiedad⇄expresión (HmiBind): modos, calidad (invalid/stale), sin inventar ceros, parámetros de componente, determinismo.
const path = require('path'); const R = process.env.REPO || path.resolve(__dirname, '..');
const B = require(path.join(R, 'js/hmi/hmi_bind.js'));
let pass = 0, fail = 0; const check = (n, ok, d) => { if (ok) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d !== undefined ? '  -> ' + JSON.stringify(d).slice(0, 300) : '')); } };
const G = (v) => ({ v, q: 'GOOD' });
const tags = { DI0: G(true), DI1: G(false), AI0: G(50), HI: G(90), ST: { v: 10, q: 'STALE' }, UN: { v: 7, q: 'UNCERTAIN' }, BD: { v: null, q: 'BAD' } };
const ctx = B.makeCtx(tags, 1.0), ev = (b, o) => B.evalObject(Object.assign({ bind: [b] }, o || {}), ctx);
// bool
check('bool: TAG activo → valor «sí»', ev({ prop: 'fill', src: 'DI0', mode: 'bool', t: '@ok', f: '@muted' }).ov.fill === '@ok'); check('bool: TAG inactivo → valor «no»', ev({ prop: 'fill', src: 'DI1', mode: 'bool', t: '@ok', f: '@muted' }).ov.fill === '@muted');
check('bool sobre una expresión (AI0 > 40 && DI0)', ev({ prop: 'fill', src: 'AI0 > 40 && DI0', mode: 'bool', t: '@ok', f: '@muted' }).ov.fill === '@ok');
// steps (rangos)
const stepB = v => B.evalObject({ bind: [{ prop: 'fill', src: 'X', mode: 'steps', rows: [{ k: 0, v: '@ok' }, { k: 60, v: '@warn' }, { k: 85, v: '@bad' }], d: '@muted' }] }, B.makeCtx({ X: G(v) }, 0)).ov.fill;
check('rangos: 10→ok, 59.9→ok, 60→warn, 84→warn, 85→bad, 500→bad', [stepB(10), stepB(59.9), stepB(60), stepB(84), stepB(85), stepB(500)].join() === '@ok,@ok,@warn,@warn,@bad,@bad'); check('rangos: valor por debajo del primer umbral usa el color por defecto', stepB(-5) === '@muted');
// linear
const lin = (v, extra) => B.evalObject({ bind: [Object.assign({ prop: 'x', src: 'X', mode: 'linear', i0: 0, i1: 100, o0: 0, o1: 200 }, extra || {})] }, B.makeCtx({ X: G(v) }, 0)).ov.x;
check('lineal: 0→0, 50→100, 100→200', lin(0) === 0 && lin(50) === 100 && lin(100) === 200); check('lineal: se satura fuera del rango de entrada (no extrapola)', lin(-50) === 0 && lin(500) === 200);
check('lineal inversa (i0>i1 / o0>o1)', B.evalObject({ bind: [{ prop: 'y', src: 'X', mode: 'linear', i0: 0, i1: 100, o0: 300, o1: 100 }] }, B.makeCtx({ X: G(25) }, 0)).ov.y === 250);
check('lineal con rango de entrada degenerado (i0==i1): no se aplica (ni NaN ni Infinity) y se marca inválido', (() => { const v = B.evalObject({ bind: [{ prop: 'x', src: 'X', mode: 'linear', i0: 5, i1: 5, o0: 0, o1: 10 }] }, B.makeCtx({ X: G(5) }, 0)).ov.x; return v === undefined; })());
// direct / texto / visibilidad
check('texto con fmt()', ev({ prop: 'text', src: 'fmt(AI0, 1) + " %"', mode: 'direct' }).ov.text === '50.0 %'); check('visible directo (bool)', ev({ prop: 'visible', src: 'DI0', mode: 'direct' }).ov.visible === true && ev({ prop: 'visible', src: 'DI1', mode: 'direct' }).ov.visible === false);
check('opacidad se acota a 0–1 (directo y lineal)', B.evalObject({ bind: [{ prop: 'opacity', src: 'X', mode: 'direct' }] }, B.makeCtx({ X: G(7) }, 0)).ov.opacity === 1 && B.evalObject({ bind: [{ prop: 'opacity', src: 'X', mode: 'linear', i0: 0, i1: 1, o0: -3, o1: -2 }] }, B.makeCtx({ X: G(1) }, 0)).ov.opacity === 0);
check('propiedad numérica con texto no numérico no se aplica', (() => { const r = B.evalObject({ bind: [{ prop: 'x', src: '"abc"', mode: 'direct' }] }, ctx); return r.ov.x === undefined && r.invalid === true; })());
// calidad
const bq = ev({ prop: 'x', src: 'BD', mode: 'linear', i0: 0, i1: 100, o0: 0, o1: 200 }); check('calidad BAD: no se aplica el enlace y el objeto queda inválido (no se inventa 0)', bq.ov.x === undefined && bq.invalid === true);
const uq = ev({ prop: 'x', src: 'NOPE', mode: 'linear', i0: 0, i1: 100, o0: 0, o1: 200 }); check('TAG inexistente: no se aplica y queda inválido', uq.ov.x === undefined && uq.invalid === true);
const sq = ev({ prop: 'x', src: 'ST', mode: 'linear', i0: 0, i1: 100, o0: 0, o1: 200 }); check('calidad STALE: se aplica el último valor y se marca como atenuado', sq.ov.x === 20 && sq.stale === true && sq.invalid === false);
check('calidad UNCERTAIN: se aplica y se marca', ev({ prop: 'x', src: 'UN', mode: 'linear', i0: 0, i1: 100, o0: 0, o1: 200 }).stale === true);
check('un enlace inválido no impide que otros enlaces válidos del mismo objeto se apliquen', (() => { const r = B.evalObject({ bind: [{ prop: 'x', src: 'BD', mode: 'direct' }, { prop: 'fill', src: 'DI0', mode: 'bool', t: '@ok', f: '@muted' }] }, ctx); return r.ov.fill === '@ok' && r.invalid === true; })());
check('expresión con error de sintaxis: inválido sin excepción', (() => { try { const r = ev({ prop: 'fill', src: 'DI0 &&', mode: 'bool', t: '@ok', f: '@muted' }); return r.invalid === true && r.ov.fill === undefined; } catch (e) { return false; } })());
check('valor devuelto no válido para la propiedad (color mal formado) se descarta', (() => { const r = B.evalObject({ bind: [{ prop: 'fill', src: '"javascript:alert(1)"', mode: 'direct' }] }, ctx); return r.ov.fill === undefined; })());
// widgets
check('widget: TAG STALE válido pero marcado', (() => { const w = B.widgetValue({ tag: 'ST' }, ctx); return w.valid && w.q === 'STALE' && w.v === 10; })()); check('widget: TAG BAD no válido', B.widgetValue({ tag: 'BD' }, ctx).valid === false);
check('widget sin TAG: sin dato (none), no cero', (() => { const w = B.widgetValue({ tag: '' }, ctx); return w.none === true && w.v === null; })()); check('widget: expresión explícita (ex) tiene prioridad', B.widgetValue({ tag: 'AI0', ex: 'AI0 * 2' }, ctx).v === 100);
check('fmtNum: ON/OFF, guion para no numérico, decimales acotados', B.fmtNum(true) === 'ON' && B.fmtNum(false) === 'OFF' && B.fmtNum(NaN) === '—' && B.fmtNum(null) === '—' && B.fmtNum(3.14159, 2, 'V') === '3.14 V' && B.fmtNum(1, 99).length < 20);
// parámetros de componente
const root = B.makeCtx(tags, 0); const child = root.child([{ n: 'tag1', t: 'tag', def: '' }, { n: 'umbral', t: 'number', def: 30 }], { tag1: 'AI0' });
check('$param de tipo tag resuelve al TAG de la instancia', B.evalObject({ bind: [{ prop: 'fill', src: '$tag1 > $umbral', mode: 'bool', t: '@ok', f: '@muted' }] }, child).ov.fill === '@ok');
check('$param sin valor (instancia sin TAG elegido) → inválido, no cero', (() => { const c2 = root.child([{ n: 'tag1', t: 'tag', def: '' }], {}); const r = B.evalObject({ bind: [{ prop: 'x', src: '$tag1', mode: 'direct' }] }, c2); return r.invalid === true && r.ov.x === undefined; })());
check('componentes anidados: el $param se reenvía al padre', (() => { const mid = root.child([{ n: 'tag1', t: 'tag', def: '' }], { tag1: 'AI0' }); const leaf = mid.child([{ n: 'tag1', t: 'tag', def: '' }], { tag1: '$tag1' }); return B.evalObject({ bind: [{ prop: 'x', src: '$tag1', mode: 'direct' }] }, leaf).ov.x === 50 && leaf.resolveTag('$tag1') === 'AI0'; })());
check('resolveTag: nombre normal se devuelve y $desconocido da null', root.resolveTag('AI0') === 'AI0' && child.resolveTag('$noexiste') === null);
check('applyParamLinks sustituye propiedades estáticas por el parámetro (color)', (() => { const c3 = root.child([{ n: 'color', t: 'color', def: '@bad' }], { color: '@info' }); return B.applyParamLinks({ fill: '@ok', pl: { fill: 'color' } }, c3).fill === '@info'; })());
check('applyParamLinks rechaza valores no válidos para la propiedad', (() => { const c4 = root.child([{ n: 'color', t: 'text', def: '' }], { color: 'url(x)' }); return B.applyParamLinks({ fill: '@ok', pl: { fill: 'color' } }, c4).fill === '@ok'; })());
// determinismo y sin efectos laterales
check('evaluación determinista y sin mutar el objeto', (() => { const o = { bind: [{ prop: 'x', src: 'AI0', mode: 'linear', i0: 0, i1: 100, o0: 0, o1: 200 }], x: 1 }; const a = JSON.stringify(B.evalObject(o, ctx)); const b = JSON.stringify(B.evalObject(o, ctx)); return a === b && o.x === 1; })());
check('animaciones por tiempo (parpadeo) dependen solo del reloj del contexto', (() => { const f = t => B.evalObject({ bind: [{ prop: 'blink', src: 'DI0', mode: 'bool', t: 2, f: 0 }] }, B.makeCtx(tags, t)).ov.blink; return f(0) === f(5); })());
console.log('-'.repeat(60)); console.log('PASS ' + pass + ' FAIL ' + fail); process.exit(fail ? 1 : 0);
