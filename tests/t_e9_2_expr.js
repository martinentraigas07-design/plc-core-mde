'use strict';
// E9.2 — evaluador de expresiones propio (HmiExpr): sin eval/Function, lógica de 3 valores, límites, hostilidad, fuzz determinista.
const path = require('path'); const R = process.env.REPO || path.resolve(__dirname, '..');
const X = require(path.join(R, 'js/hmi/hmi_expr.js'));
let pass = 0, fail = 0; const check = (n, ok, d) => { if (ok) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d !== undefined ? '  -> ' + JSON.stringify(d) : '')); } };
const T = { A: { v: 5, q: 'GOOD' }, B: { v: true, q: 'GOOD' }, N: { v: null, q: 'GOOD' }, S: { v: 3, q: 'STALE' } };
const ctx = { get: n => Object.prototype.hasOwnProperty.call(T, n) ? T[n] : undefined };
const ev = s => X.evalStr(s, ctx), val = s => ev(s).v;
// aritmética y precedencia
check('precedencia 1+2*3=7', val('1+2*3') === 7); check('paréntesis (1+2)*3=9', val('(1+2)*3') === 9); check('potencia A**2=25', val('A**2') === 25); check('módulo A%3=2', val('A%3') === 2);
check('división por cero → desconocido (null), nunca Infinity/0', val('A/0') === null && val('1/0') === null); check('raíz de negativo → null', val('sqrt(-1)') === null);
// lógica de 3 valores (nunca se inventa un cero)
check('null && false = false', val('N && false') === false); check('null || true = true', val('N || true') === true); check('null && true = null', val('N && true') === null);
check('!null = null', val('!N') === null); check('null + 1 = null', val('N+1') === null); check('TAG inexistente + 1 = null y se informa', (() => { const r = ev('X+1'); return r.v === null && r.unknown.indexOf('X') >= 0; })());
// funciones y accesos
check('clamp', val('clamp(A,0,3)') === 3); check('map', val('map(A,0,10,0,100)') === 50); check('fmt(A,2)="5.00"', val('fmt(A,2)') === '5.00'); check('between', val('between(A,1,9)') === true); check('if()', val('if(A>3,1,2)') === 1); check('ternario', val('B ? 1 : 2') === 1);
check('bit(5,0)=true y bit(5,1)=false', val('bit(5,0)') === true && val('bit(5,1)') === false); check('ok(TAG desconocido)=false', val('ok(X)') === false);
check('cadenas: "a"+"b"', val('"a"+"b"') === 'ab'); check('notación científica', val('1e3') === 1000);
// parámetros de componente
check('$param sin valor se informa como desconocido', ev('$tag1').unknown.indexOf('$tag1') >= 0 && val('$tag1') === null);
// seguridad: nada de eval, asignaciones, miembros arbitrarios ni prototipos
['constructor', '__proto__', 'prototype', 'toString', 'A.b', 'A=3', '1;2', 'eval("1")', 'Function("return 1")()', 'this', 'window', 'process', 'require("fs")', '`x`', '{}', '[1]', 'A[0]', 'new Date()', 'a=>1', 'A?.b'].forEach(s => { let r; try { r = ev(s); } catch (e) { r = { thrown: String(e) }; } check('hostil rechazado sin lanzar ni ejecutar: ' + s, !r.thrown && (r.err || r.v === null || typeof r.v !== 'object'), r); });
const unsafe = { get: n => T[n] };   // contexto descuidado (sin hasOwnProperty): el analizador debe rechazar los identificadores peligrosos por sí mismo
['constructor', '__proto__', 'prototype'].forEach(s => { const r = X.evalStr(s, unsafe); check('el analizador rechaza «' + s + '» aunque el contexto sea inseguro', !!r.err && r.v === null, r); });
check('no se expone ningún global por evaluación', (() => { globalThis.__pwn = 0; ev('A+1'); ev('constructor.constructor("globalThis.__pwn=1")()'); return globalThis.__pwn === 0; })());
check('Object.prototype no se contamina', ({}).polluted === undefined);
// límites
check('longitud máxima (240)', X.compile('x'.repeat(300)).ok === false && /larga/.test(X.compile('x'.repeat(300)).err));
check('anidamiento excesivo rechazado', X.compile('('.repeat(40) + '1' + ')'.repeat(40)).ok === false);
check('demasiados nodos rechazado', X.compile(Array(130).fill('1').join('+')).ok === false);
check('argumento no numérico en función → null sin excepción', (() => { try { return ev('clamp("a",0,1)').v === null; } catch (e) { return false; } })());
// cambio de nombre de TAG respeta tokens
check('renameRef no toca cadenas ni funciones', X.renameRef('DI0 && fmt(DI0,1) == "DI0"', 'DI0', 'MOTOR') === 'MOTOR && fmt(MOTOR,1) == "DI0"');
check('renameRef no toca miembros .v', X.renameRef('DI0.v + DI0', 'DI0', 'X1') === 'X1.v + X1');
// calidad: STALE visible mediante .stale
check('.stale refleja la calidad', val('S.stale') === true && val('A.stale') === false);
// fuzz determinista: nunca lanza ni se cuelga
let seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const ALPHA = ['A', 'B', 'N', 'X', '1', '2.5', '+', '-', '*', '/', '%', '&&', '||', '!', '(', ')', ',', '?', ':', '"', '.', 'v', 'q', 'if', 'clamp', 'map', ' ', '==', '<', '>=', '$p', '\u0000', '😀', '\\'];
let thrown = 0, slow = 0; const t0 = Date.now();
for (let i = 0; i < 6000; i++) { let s = ''; const n = 1 + Math.floor(rnd() * 30); for (let j = 0; j < n; j++) s += ALPHA[Math.floor(rnd() * ALPHA.length)]; const a = Date.now(); try { const r = ev(s); if (!r || typeof r !== 'object' || !('v' in r)) thrown++; } catch (e) { thrown++; } if (Date.now() - a > 250) slow++; }
check('fuzz 6000 expresiones: ninguna excepción y resultados bien formados', thrown === 0, thrown); check('fuzz: ninguna evaluación tarda > 250 ms (cota holgada: los pasos ya están limitados a 600; evita falsos fallos con la máquina cargada)', slow === 0, slow);
check('compilación en caché devuelve el mismo objeto', X.compile('A+1') === X.compile('A+1'));
console.log('-'.repeat(60)); console.log('PASS ' + pass + ' FAIL ' + fail); process.exit(fail ? 1 : 0);
