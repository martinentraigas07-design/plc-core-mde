/* PLC-CORE-MDE — HMI: enlaces declarativos propiedad⇄expresión (E9.2)
 *
 * Motor de animación UNIVERSAL: cualquier propiedad animable de cualquier objeto puede depender de una expresión sobre TAGs.
 * No hay lógica específica de máquinas. Reglas de calidad (heredadas de E9.1):
 *   - dato desconocido (null / UNAVAILABLE / BAD)  → el enlace NO se aplica, el objeto queda marcado "inválido" (nunca un 0 inventado);
 *   - dato STALE / UNCERTAIN                       → el enlace se aplica pero el objeto queda marcado "viejo";
 * Modos: direct | linear (escala con saturación) | bool (verdadero/falso) | steps (umbrales) | enum (igualdad).
 * Sin DOM. UMD: navegador (window.HmiBind) y Node.
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory(require('./hmi_expr.js'), require('./hmi_model.js'));
  else root.HmiBind = factory(root.HmiExpr, root.HmiModel);
}(typeof self !== 'undefined' ? self : this, function (X, M) {
  'use strict';
  var has = Object.prototype.hasOwnProperty;
  function isNum(x) { return typeof x === 'number' && isFinite(x); }

  /* Contexto de evaluación. tags: {nombre: {v,q,raw,text}} o función nombre→estado. time en segundos. */
  function makeCtx(tags, time, parent, defs, params) {
    var look = typeof tags === 'function' ? tags : function (n) { return has.call(tags, n) ? tags[n] : undefined; };
    var vals = {};
    if (defs) defs.forEach(function (d) {
      var v = params && has.call(params, d.n) ? params[d.n] : d.def;
      vals[d.n] = { t: d.t, v: v };
    });
    var ctx = {
      time: time || 0, tags: tags, parent: parent || null,
      get: function (name) {
        if (name.charAt(0) === '$') {
          var p = vals[name.slice(1)]; if (!p) return undefined;
          var v = p.v;
          if (p.t === 'tag') { if (typeof v !== 'string' || !v) return undefined; if (v.charAt(0) === '$' && parent) return parent.get(v); return look(v); }
          if (typeof v === 'string' && v.charAt(0) === '$' && parent) return parent.get(v);
          return { v: v === undefined ? null : v, q: 'GOOD' };
        }
        return look(name);
      },
      child: function (defs2, params2) { return makeCtx(tags, ctx.time, ctx, defs2, params2); },
      // nombre de TAG real al que apunta un identificador ($param → TAG elegido en la instancia); null si no es un TAG
      resolveTag: function (name) {
        if (typeof name !== 'string' || !name) return null;
        if (name.charAt(0) !== '$') return name;
        var p = vals[name.slice(1)]; if (!p || p.t !== 'tag' || typeof p.v !== 'string' || !p.v) return null;
        return p.v.charAt(0) === '$' ? (parent ? parent.resolveTag(p.v) : null) : p.v;
      }
    };
    return ctx;
  }

  function worse(a, b) { var rank = { GOOD: 0, UNCERTAIN: 1, STALE: 2, BAD: 3, UNAVAILABLE: 4 }; return (rank[b] || 0) > (rank[a] || 0) ? b : a; }

  /* Calidad agregada de las referencias de una expresión */
  function qualityOf(comp, ctx) {
    var q = 'GOOD';
    (comp.refs || []).forEach(function (r) { var s = ctx.get(r); if (s === undefined) q = worse(q, 'UNAVAILABLE'); else if (s && typeof s === 'object' && s.q) q = worse(q, s.q); });
    return q;
  }

  /* Valor numérico dentro de los límites de la propiedad (p. ej. opacidad 0–1); NaN/Infinity → null (dato inválido) */
  function limitNum(prop, v) {
    if (v === null || !isNum(v)) return null;
    var d = M.PD[prop]; return d && d[0] === 'n' ? Math.min(d[2], Math.max(d[1], v)) : v;
  }
  function outVal(b, v) { var r = outVal0(b, v); return typeof r === 'number' ? limitNum(b.prop, r) : r; }
  function outVal0(b, v) {
    var t = M.ANIM[b.prop];
    if (b.mode === 'direct') {
      if (t === 'n') return isNum(v) ? v : (typeof v === 'boolean' ? (v ? 1 : 0) : null);
      if (t === 'b') { var tv = X.truthy(v); return tv === null ? null : tv; }
      if (t === 'c') return typeof v === 'string' && M.colorOk(v) ? v : null;
      return v === null ? null : String(v);
    }
    if (b.mode === 'linear') {
      if (typeof v === 'boolean') v = v ? 1 : 0;
      if (!isNum(v) || !isNum(b.i0) || !isNum(b.i1) || b.i0 === b.i1) return null; var f = (v - b.i0) / (b.i1 - b.i0); f = f < 0 ? 0 : f > 1 ? 1 : f; return b.o0 + f * (b.o1 - b.o0);
    }
    if (b.mode === 'bool') { var tr = X.truthy(v); return tr === null ? null : (tr ? b.t : b.f); }
    if (b.mode === 'steps') {
      if (typeof v === 'boolean') v = v ? 1 : 0; if (!isNum(v)) return null;
      var rows = (b.rows || []).slice().sort(function (p, q) { return p.k - q.k; }), res = b.d;
      for (var i = 0; i < rows.length; i++) if (v >= rows[i].k) res = rows[i].v; return res;
    }
    if (b.mode === 'enum') {
      if (typeof v === 'boolean') v = v ? 1 : 0; if (!isNum(v)) return null;
      var r2 = b.rows || []; for (var j = 0; j < r2.length; j++) if (r2[j].k === v) return r2[j].v; return b.d;
    }
    return null;
  }

  /* Evalúa los enlaces de un objeto. Devuelve {ov, invalid, stale, errs}  (ov = valores para propiedades) */
  function evalObject(o, ctx) {
    var res = { ov: {}, invalid: false, stale: false, errs: [], badProps: {} };
    (o.bind || []).forEach(function (b) {
      if (b.on === false) return;
      var c = X.compile(b.src);
      if (!c.ok) { res.errs.push(b.prop + ': ' + c.err); res.invalid = true; res.badProps[b.prop] = 1; return; }
      var r = X.evaluate(c, ctx);
      if (r.err) { res.errs.push(b.prop + ': ' + r.err); res.invalid = true; res.badProps[b.prop] = 1; return; }
      var q = qualityOf(c, ctx);
      if (q === 'STALE' || q === 'UNCERTAIN') res.stale = true;
      var v = r.v === null || q === 'UNAVAILABLE' || q === 'BAD' ? null : outVal(b, r.v);
      if (v === null) { res.invalid = true; res.badProps[b.prop] = 1; return; }
      res.ov[b.prop] = v;
    });
    return res;
  }

  /* Valor de un widget: expresión explícita (ex) o su TAG. {v,q,text,valid} */
  function widgetValue(o, ctx) {
    var src = o.ex || o.tag; if (!src) return { v: null, q: 'UNAVAILABLE', valid: false, none: true };
    var c = X.compile(o.ex ? o.ex : src);
    if (!c.ok) return { v: null, q: 'BAD', valid: false, err: c.err };
    var r = X.evaluate(c, ctx), q = qualityOf(c, ctx);
    if (r.err || r.v === null || q === 'UNAVAILABLE' || q === 'BAD') return { v: null, q: q === 'GOOD' ? 'BAD' : q, valid: false, err: r.err };
    var st = !o.ex && c.refs.length === 1 ? ctx.get(c.refs[0]) : null;
    return { v: r.v, q: q, valid: true, text: st && st.text, raw: st && st.raw };
  }

  /* Sustituye propiedades estáticas vinculadas a parámetros (obj.pl) por el valor del parámetro de la instancia */
  function applyParamLinks(o, ctx) {
    if (!o.pl) return o;
    var c = {}; Object.keys(o).forEach(function (k) { c[k] = o[k]; });
    Object.keys(o.pl).forEach(function (k) { var s = ctx.get('$' + o.pl[k]); if (s && s.v !== null && s.v !== undefined) { var d = M.PD[k]; if (d && ((d[0] === 'c' && M.colorOk(s.v)) || (d[0] === 'n' && isNum(s.v)) || (d[0] === 's' && typeof s.v === 'string') || (d[0] === 'b'))) c[k] = s.v; } });
    return c;
  }

  /* Formato de un valor numérico para widgets */
  function fmtNum(v, dec, unit) {
    if (typeof v === 'boolean') return v ? 'ON' : 'OFF';
    if (!isNum(v)) return typeof v === 'string' ? v : '—';
    var s = v.toFixed(Math.max(0, Math.min(6, dec === undefined ? 1 : dec)));
    return unit ? s + ' ' + unit : s;
  }

  return { makeCtx: makeCtx, evalObject: evalObject, widgetValue: widgetValue, applyParamLinks: applyParamLinks, fmtNum: fmtNum, qualityOf: qualityOf, outVal: outVal };
}));
