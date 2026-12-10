/* PLC-CORE-MDE — HMI: evaluador seguro de expresiones (E9.2)
 *
 * NO usa eval, new Function, with ni acceso a objetos del navegador: analizador propio (Pratt) + intérprete de AST.
 * Lógica de 3 valores: un dato desconocido es null y se propaga; nunca se convierte en 0.
 *   null && false = false      null || true = true      null ?? x = x      !null = null      null + 1 = null
 * Identificadores = nombres de TAG (o $parámetros de un componente). Miembros permitidos: .v .q .ok .raw .text .stale
 * Límites: ≤ 240 caracteres, ≤ 120 nodos, profundidad ≤ 24, ≤ 600 pasos de evaluación. Todo error devuelve {err}, nunca lanza.
 * UMD: navegador (window.HmiExpr) y Node.
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.HmiExpr = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var MAX_LEN = 240, MAX_NODES = 120, MAX_DEPTH = 24, MAX_STEPS = 600, MAX_ARGS = 6, CACHE_MAX = 400;
  var MEMBERS = { v: 1, q: 1, ok: 1, raw: 1, text: 1, stale: 1 };
  var CONST = { pi: Math.PI, e: Math.E };
  var has = Object.prototype.hasOwnProperty;

  /* ── Léxico ─────────────────────────────────────────────────── */
  function lex(src) {
    var t = [], i = 0, n = src.length, c, m;
    while (i < n) {
      c = src.charAt(i);
      if (c === ' ' || c === '\t' || c === '\n' || c === '\r') { i++; continue; }
      var rest = src.slice(i, i + 32);
      if ((m = /^(?:0[xX][0-9a-fA-F]+|\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)/.exec(rest))) { t.push({ k: 'num', v: Number(m[0]), p: i, e: i + m[0].length }); i += m[0].length; continue; }
      if ((m = /^[A-Za-z_$][A-Za-z0-9_$]*/.exec(src.slice(i, i + 64)))) { t.push({ k: 'id', v: m[0], p: i, e: i + m[0].length }); i += m[0].length; continue; }
      if (c === '"' || c === "'") {
        var j = i + 1, s = '';
        while (j < n && src.charAt(j) !== c) { if (src.charAt(j) === '\\' && j + 1 < n) j++; s += src.charAt(j); j++; }
        if (j >= n) return { err: 'cadena sin cerrar' };
        t.push({ k: 'str', v: s, p: i, e: j + 1 }); i = j + 1; continue;
      }
      var three = src.substr(i, 3), two = src.substr(i, 2);
      if (three === '===' || three === '!==') { t.push({ k: 'op', v: three === '===' ? '==' : '!=', p: i, e: i + 3 }); i += 3; continue; }
      if (['&&', '||', '??', '==', '!=', '<=', '>=', '**'].indexOf(two) >= 0) { t.push({ k: 'op', v: two, p: i, e: i + 2 }); i += 2; continue; }
      if ('+-*/%<>!?:(),.'.indexOf(c) >= 0) { t.push({ k: 'op', v: c, p: i, e: i + 1 }); i++; continue; }
      return { err: 'carácter no permitido: ' + c };
    }
    return { t: t };
  }

  /* ── Sintaxis (Pratt) ───────────────────────────────────────── */
  var BIN = { '??': 1, '||': 2, '&&': 3, '==': 4, '!=': 4, '<': 5, '<=': 5, '>': 5, '>=': 5, '+': 6, '-': 6, '*': 7, '/': 7, '%': 7, '**': 9 };
  function parse(src) {
    if (typeof src !== 'string') return { err: 'la expresión debe ser texto' };
    if (src.length > MAX_LEN) return { err: 'expresión demasiado larga (máx. ' + MAX_LEN + ')' };
    var L = lex(src); if (L.err) return { err: L.err };
    var tk = L.t, pos = 0, nodes = 0, refs = [], fail = null;
    function peek() { return tk[pos]; }
    function isOp(v) { var t = tk[pos]; return t && t.k === 'op' && t.v === v; }
    function bad(m) { if (!fail) fail = m; return { t: 'null' }; }
    function node(o, d) { if (++nodes > MAX_NODES) bad('expresión demasiado compleja'); if (d > MAX_DEPTH) bad('anidamiento excesivo'); return o; }
    function expr(minP, d) {
      if (fail) return { t: 'null' };
      var left = unary(d + 1);
      for (;;) {
        var t = peek(); if (!t || t.k !== 'op') break;
        if (t.v === '?' && minP <= 0) {
          pos++; var a = expr(0, d + 1);
          if (!isOp(':')) return bad('falta ":" en el condicional'); pos++;
          var b = expr(0, d + 1); left = node({ t: 'cond', c: left, a: a, b: b }, d); continue;
        }
        var p = has.call(BIN, t.v) ? BIN[t.v] : 0; if (!p || p < minP || p === 0) break;
        pos++; var right = expr(t.v === '**' ? p : p + 1, d + 1);
        left = node({ t: 'bin', o: t.v, a: left, b: right }, d);
        if (fail) break;
      }
      return left;
    }
    function unary(d) {
      var t = peek(); if (!t) return bad('expresión incompleta');
      if (t.k === 'op' && (t.v === '-' || t.v === '+' || t.v === '!')) { pos++; return node({ t: 'un', o: t.v, a: unary(d + 1) }, d); }
      return primary(d);
    }
    function primary(d) {
      var t = peek(); if (!t) return bad('expresión incompleta');
      pos++;
      if (t.k === 'num') return node({ t: 'num', v: t.v }, d);
      if (t.k === 'str') return node({ t: 'str', v: t.v }, d);
      if (t.k === 'op' && t.v === '(') { var e = expr(0, d + 1); if (!isOp(')')) return bad('falta ")"'); pos++; return e; }
      if (t.k === 'id') {
        var name = t.v;
        if (name === 'true' || name === 'false') return node({ t: 'bool', v: name === 'true' }, d);
        if (name === 'null') return node({ t: 'null' }, d);
        if (isOp('(')) {                                     // llamada a función de la lista blanca
          pos++; var args = [];
          if (!isOp(')')) { for (;;) { args.push(expr(0, d + 1)); if (args.length > MAX_ARGS) return bad('demasiados argumentos'); if (isOp(',')) { pos++; continue; } break; } }
          if (!isOp(')')) return bad('falta ")" en la llamada'); pos++;
          if (!has.call(FN, name)) return bad('función desconocida: ' + name);
          return node({ t: 'call', f: name, a: args }, d);
        }
        if (has.call(CONST, name)) return node({ t: 'num', v: CONST[name] }, d);
        var mem = 'v';
        if (isOp('.')) { pos++; var m = peek(); if (!m || m.k !== 'id' || !has.call(MEMBERS, m.v)) return bad('miembro no permitido (use .v .q .ok .raw .text .stale)'); mem = m.v; pos++; }
        if (name === '__proto__' || name === 'constructor' || name === 'prototype') return bad('identificador no permitido');
        if (refs.indexOf(name) < 0) refs.push(name);
        return node({ t: 'ref', n: name, m: mem }, d);
      }
      return bad('símbolo inesperado');
    }
    var ast = expr(0, 0);
    if (!fail && pos < tk.length) fail = 'sobra texto después de la expresión';
    if (!tk.length) fail = 'expresión vacía';
    return fail ? { err: fail } : { ast: ast, refs: refs, nodes: nodes };
  }

  /* ── Funciones (lista blanca) ───────────────────────────────── */
  function isN(x) { return typeof x === 'number' && isFinite(x); }
  var FN = {
    abs: function (a) { return isN(a[0]) ? Math.abs(a[0]) : null; },
    min: function (a) { var r = null; for (var i = 0; i < a.length; i++) { if (!isN(a[i])) return null; r = r === null ? a[i] : Math.min(r, a[i]); } return r; },
    max: function (a) { var r = null; for (var i = 0; i < a.length; i++) { if (!isN(a[i])) return null; r = r === null ? a[i] : Math.max(r, a[i]); } return r; },
    clamp: function (a) { return isN(a[0]) && isN(a[1]) && isN(a[2]) ? Math.min(Math.max(a[0], a[1]), a[2]) : null; },
    round: function (a) { if (!isN(a[0])) return null; var d = isN(a[1]) ? Math.max(0, Math.min(6, Math.floor(a[1]))) : 0, k = Math.pow(10, d); return Math.round(a[0] * k) / k; },
    floor: function (a) { return isN(a[0]) ? Math.floor(a[0]) : null; },
    ceil: function (a) { return isN(a[0]) ? Math.ceil(a[0]) : null; },
    sqrt: function (a) { return isN(a[0]) && a[0] >= 0 ? Math.sqrt(a[0]) : null; },
    pow: function (a) { var r = isN(a[0]) && isN(a[1]) ? Math.pow(a[0], a[1]) : null; return isN(r) ? r : null; },
    sin: function (a) { return isN(a[0]) ? Math.sin(a[0]) : null; },
    cos: function (a) { return isN(a[0]) ? Math.cos(a[0]) : null; },
    sign: function (a) { return isN(a[0]) ? (a[0] > 0 ? 1 : a[0] < 0 ? -1 : 0) : null; },
    // map(x, inMin, inMax, outMin, outMax): escala lineal con saturación
    map: function (a) {
      if (!isN(a[0]) || !isN(a[1]) || !isN(a[2]) || !isN(a[3]) || !isN(a[4]) || a[1] === a[2]) return null;
      var f = (a[0] - a[1]) / (a[2] - a[1]); f = f < 0 ? 0 : f > 1 ? 1 : f; return a[3] + f * (a[4] - a[3]);
    },
    between: function (a) { return isN(a[0]) && isN(a[1]) && isN(a[2]) ? (a[0] >= a[1] && a[0] <= a[2]) : null; },
    ok: function (a) { return a[0] !== null && a[0] !== undefined; },                      // ¿el dato existe?
    bit: function (a) { return isN(a[0]) && isN(a[1]) && a[1] >= 0 && a[1] < 31 ? ((Math.floor(a[0]) >> a[1]) & 1) === 1 : null; },
    fmt: function (a) { return isN(a[0]) ? a[0].toFixed(isN(a[1]) ? Math.max(0, Math.min(6, Math.floor(a[1]))) : 0) : null; },
    if: null, t: null, blink: null                                                         // se resuelven en el intérprete (necesitan contexto/evaluación diferida)
  };

  /* ── Intérprete ─────────────────────────────────────────────── */
  function truthy(x) { return x === null || x === undefined ? null : (typeof x === 'number' ? x !== 0 : !!x); }
  function run(ast, ctx) {
    var steps = 0, unknown = [];
    function ev(n) {
      if (++steps > MAX_STEPS) throw 'límite de pasos';
      switch (n.t) {
        case 'num': case 'str': case 'bool': return n.v;
        case 'null': return null;
        case 'ref': {
          var r = ctx && ctx.get ? ctx.get(n.n) : undefined;
          if (r === undefined) { if (unknown.indexOf(n.n) < 0) unknown.push(n.n); return null; }
          if (r === null || typeof r !== 'object') return n.m === 'v' ? (r === undefined ? null : r) : null;
          switch (n.m) {
            case 'v': return r.v === undefined ? null : r.v;
            case 'q': return r.q === undefined ? 'UNAVAILABLE' : r.q;
            case 'ok': return r.q === 'GOOD';
            case 'stale': return r.q === 'STALE';
            case 'raw': return r.raw === undefined ? null : r.raw;
            case 'text': return r.text === undefined ? null : r.text;
          }
          return null;
        }
        case 'un': {
          var a = ev(n.a);
          if (n.o === '!') { var b0 = truthy(a); return b0 === null ? null : !b0; }
          if (!isN(a)) return null;
          return n.o === '-' ? -a : +a;
        }
        case 'cond': { var c = truthy(ev(n.c)); if (c === null) return null; return ev(c ? n.a : n.b); }
        case 'call': return call(n);
        case 'bin': return bin(n);
      }
      return null;
    }
    function call(n) {
      if (n.f === 'if') { if (n.a.length !== 3) return null; var c = truthy(ev(n.a[0])); return c === null ? null : ev(c ? n.a[1] : n.a[2]); }
      if (n.f === 't') return ctx && isN(ctx.time) ? ctx.time : 0;
      if (n.f === 'blink') { var hz = n.a.length ? ev(n.a[0]) : 1; if (!isN(hz) || hz <= 0 || hz > 20) return null; var tm = ctx && isN(ctx.time) ? ctx.time : 0; return (Math.floor(tm * hz * 2) % 2) === 0; }
      var args = []; for (var i = 0; i < n.a.length; i++) args.push(ev(n.a[i]));
      var f = FN[n.f]; return f ? f(args) : null;
    }
    function bin(n) {
      var o = n.o;
      if (o === '&&') { var x = truthy(ev(n.a)); if (x === false) return false; var y = truthy(ev(n.b)); if (y === false) return false; return x === null || y === null ? null : true; }
      if (o === '||') { var x2 = truthy(ev(n.a)); if (x2 === true) return true; var y2 = truthy(ev(n.b)); if (y2 === true) return true; return x2 === null || y2 === null ? null : false; }
      if (o === '??') { var l = ev(n.a); return l === null ? ev(n.b) : l; }
      var p = ev(n.a), q = ev(n.b);
      if (o === '==' || o === '!=') { if (p === null || q === null) return null; var eq = (p === q); return o === '==' ? eq : !eq; }
      if (o === '+' && (typeof p === 'string' || typeof q === 'string')) { if (p === null || q === null) return null; return String(p) + String(q); }
      if (typeof p === 'boolean') p = p ? 1 : 0; if (typeof q === 'boolean') q = q ? 1 : 0;
      if (!isN(p) || !isN(q)) { if ((o === '<' || o === '>' || o === '<=' || o === '>=') && typeof p === 'string' && typeof q === 'string') return o === '<' ? p < q : o === '>' ? p > q : o === '<=' ? p <= q : p >= q; return null; }
      var r;
      switch (o) {
        case '+': r = p + q; break; case '-': r = p - q; break; case '*': r = p * q; break;
        case '/': if (q === 0) return null; r = p / q; break;
        case '%': if (q === 0) return null; r = p % q; break;
        case '**': r = Math.pow(p, q); break;
        case '<': return p < q; case '>': return p > q; case '<=': return p <= q; case '>=': return p >= q;
        default: return null;
      }
      return isN(r) ? r : null;
    }
    try { var v = ev(ast); return { v: v === undefined ? null : v, unknown: unknown }; }
    catch (e) { return { v: null, unknown: unknown, err: typeof e === 'string' ? e : 'error de evaluación' }; }
  }

  /* ── API ────────────────────────────────────────────────────── */
  var cache = {}, cacheN = 0;
  function compile(src) {
    if (typeof src === 'string' && has.call(cache, src)) return cache[src];
    var p = parse(src), out = p.err ? { ok: false, err: p.err, refs: [] } : { ok: true, ast: p.ast, refs: p.refs, nodes: p.nodes };
    if (typeof src === 'string' && src.length <= MAX_LEN) { if (cacheN >= CACHE_MAX) { cache = {}; cacheN = 0; } cache[src] = out; cacheN++; }
    return out;
  }
  function evaluate(c, ctx) {
    if (!c || !c.ok) return { v: null, err: c ? c.err : 'expresión no compilada', unknown: [] };
    return run(c.ast, ctx);
  }
  function evalStr(src, ctx) { return evaluate(compile(src), ctx); }
  // Renombra un identificador en el texto de la expresión (reconoce tokens; no toca cadenas ni miembros)
  function renameRef(src, from, to) {
    var L = lex(src); if (L.err) return src;
    var out = '', last = 0;
    for (var i = 0; i < L.t.length; i++) {
      var t = L.t[i];
      if (t.k === 'id' && t.v === from && !(i > 0 && L.t[i - 1].k === 'op' && L.t[i - 1].v === '.') && !(L.t[i + 1] && L.t[i + 1].v === '(')) { out += src.slice(last, t.p) + to; last = t.e; }
    }
    return out + src.slice(last);
  }
  return { compile: compile, evaluate: evaluate, evalStr: evalStr, renameRef: renameRef, truthy: truthy,
           LIMITS: { MAX_LEN: MAX_LEN, MAX_NODES: MAX_NODES, MAX_DEPTH: MAX_DEPTH, MAX_STEPS: MAX_STEPS },
           FUNCTIONS: Object.keys(FN) };
}));
