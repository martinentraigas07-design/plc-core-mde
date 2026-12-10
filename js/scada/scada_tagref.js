/* PLC-CORE-MDE — E9.6-C: referencias estables a TAGs. Lógica pura (sin DOM, sin red, sin eval).
 *
 * Modelo de referencias:
 *   · Alarmas y series de tendencia: por ID persistente del TAG (T1001, T1002, …; nunca se reutiliza ni depende del orden).
 *   · HMI (enlaces, expresiones, acciones, parámetros de componentes) y reglas de diagnóstico: por NOMBRE (se refactorizan al renombrar).
 *   · TAGs de sistema (DI/DO/AI/V/VS): ids fijos T0001–T0999 según el hardware (no cambian las direcciones físicas del PLC).
 * Operaciones: usage() lista dónde se usa un TAG; removeCheck() da la advertencia explícita previa a eliminar; renameRefs() refactoriza nombres;
 * migrateV1() convierte referencias del formato integral v1 (ids por orden de hmi.tags) a ids persistentes. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../hmi/hmi_expr.js'));
  else root.ScadaTagRef = factory(root.HmiExpr);
}(typeof self !== 'undefined' ? self : this, function (X) {
  'use strict';
  var has = Object.prototype.hasOwnProperty;
  function walkObjs(list, f) { (list || []).forEach(function (o) { if (!o || typeof o !== 'object') return; f(o); if (Array.isArray(o.children)) walkObjs(o.children, f); if (Array.isArray(o.objects)) walkObjs(o.objects, f); }); }
  function surfaces(h) { var out = []; (h && h.screens || []).forEach(function (s) { out.push({ kind: 'pantalla', name: s.name || s.id, objects: s.objects || [] }); }); (h && h.components || []).forEach(function (c) { out.push({ kind: 'componente', name: c.name || c.id, objects: c.objects || [] }); }); return out; }
  function refsOf(src) { if (typeof src !== 'string' || !src) return []; try { var c = X.compile(src); return c && c.ok ? (c.refs || []) : []; } catch (e) { return []; } }
  function objRefs(o) {                                      // todos los NOMBRES de TAG que un objeto HMI menciona (no parámetros «$x»)
    var r = []; if (typeof o.tag === 'string' && o.tag && o.tag.charAt(0) !== '$') r.push(o.tag);
    (o.bind || []).forEach(function (b) { refsOf(b && b.src).forEach(function (x) { if (x.charAt(0) !== '$') r.push(x); }); });
    refsOf(o.ex).forEach(function (x) { if (x.charAt(0) !== '$') r.push(x); });
    (o.act || []).forEach(function (a) { if (a && typeof a.tag === 'string' && a.tag && a.tag.charAt(0) !== '$') r.push(a.tag); });
    if (o.params && typeof o.params === 'object') Object.keys(o.params).forEach(function (k) { var v = o.params[k]; if (typeof v === 'string' && v && v.charAt(0) !== '$') r.push(v); });
    return r;
  }
  function paramDefs(h, name, out) { (h && h.components || []).forEach(function (c) { (c.params || []).forEach(function (p) { if (p && p.t === 'tag' && p.def === name) out.push({ where: 'hmi', label: 'valor por defecto del parámetro «' + p.n + '» del componente «' + (c.name || c.id) + '»' }); }); }); }

  /* usage(ctx, tag) → [{where, label, id?}]. ctx = { hmi, alarms:[defs], series:[defs], rules:[{id,name,tags:[nombres]}] }; tag = { id, name } */
  function usage(ctx, tag) {
    var out = [];
    surfaces(ctx.hmi).forEach(function (s) {
      var n = 0; walkObjs(s.objects, function (o) { if (objRefs(o).indexOf(tag.name) >= 0) n++; });
      if (n) out.push({ where: 'hmi', label: n + ' objeto(s) en ' + s.kind + ' «' + s.name + '»' });
    });
    paramDefs(ctx.hmi, tag.name, out);
    (ctx.alarms || []).forEach(function (a) { if (a.tag === tag.id) out.push({ where: 'alarm', id: a.id, label: 'alarma ' + a.id + ' «' + (a.name || '') + '»' }); });
    (ctx.series || []).forEach(function (s) { if (s.tag === tag.id) out.push({ where: 'trend', label: 'serie de tendencia del TAG' }); });
    (ctx.rules || []).forEach(function (r) { if ((r.tags || []).indexOf(tag.name) >= 0) out.push({ where: 'diag', id: r.id, label: 'regla de diagnóstico ' + r.id + ' «' + (r.name || '') + '»' }); });
    return out;
  }
  /* Advertencia explícita previa a eliminar. Nunca elimina: devuelve el texto y si hay referencias. */
  function removeCheck(ctx, tag) {
    var u = usage(ctx, tag);
    return { used: u.length > 0, uses: u, message: u.length ? 'El TAG «' + tag.name + '» (' + tag.id + ') está en uso en ' + u.length + ' lugar(es): ' + u.slice(0, 6).map(function (x) { return x.label; }).join('; ') + (u.length > 6 ? '; …' : '') + '. Si lo elimina, esas referencias quedarán sin dato (calidad NO DISPONIBLE).' : 'El TAG «' + tag.name + '» no se usa en ningún lugar.' };
  }
  function rewriteStr(src, from, to) { return typeof src === 'string' && src ? X.renameRef(src, from, to) : src; }
  /* Refactoriza el NOMBRE de un TAG dentro de un proyecto HMI y devuelve el número de cambios. Muta `hmi`. Las reglas de diagnóstico se reescriben con rewriteRule(). */
  function renameInHmi(hmi, from, to) {
    var n = 0;
    function chg(a, b) { if (a !== b) n++; return b; }
    surfaces(hmi).forEach(function (s) {
      walkObjs(s.objects, function (o) {
        if (typeof o.tag === 'string' && o.tag === from) o.tag = chg(o.tag, to);
        (o.bind || []).forEach(function (b) { if (b && typeof b.src === 'string') b.src = chg(b.src, rewriteStr(b.src, from, to)); });
        if (typeof o.ex === 'string') o.ex = chg(o.ex, rewriteStr(o.ex, from, to));
        (o.act || []).forEach(function (a) { if (a && a.tag === from) a.tag = chg(a.tag, to); });
        if (o.params && typeof o.params === 'object') Object.keys(o.params).forEach(function (k) { if (o.params[k] === from) o.params[k] = chg(o.params[k], to); });
      });
    });
    (hmi && hmi.components || []).forEach(function (c) { (c.params || []).forEach(function (p) { if (p && p.t === 'tag' && p.def === from) p.def = chg(p.def, to); }); });
    return n;
  }
  function rewriteRule(r, from, to) {                         // reescribe expresiones de una regla (copia profunda por el llamador)
    var n = 0; function f(s) { var t = rewriteStr(s, from, to); if (t !== s) n++; return t; }
    ['enable', 'when', 'expect'].forEach(function (k) { if (typeof r[k] === 'string') r[k] = f(r[k]); });
    (r.steps || []).forEach(function (st, i) { if (typeof st === 'string') r.steps[i] = f(st); else if (st && typeof st.expr === 'string') st.expr = f(st.expr); });
    (r.vars || []).forEach(function (v) { if (v && typeof v.expr === 'string') v.expr = f(v.expr); });
    (r.evidence || []).forEach(function (e) { if (e && typeof e.expr === 'string') e.expr = f(e.expr); });
    return n;
  }
  function ruleTags(r) {                                     // nombres de TAG citados por una regla (sin variables propias de la regla)
    var seen = {}, out = [], own = {}; (r.vars || []).forEach(function (v) { if (v && v.name) own[v.name] = 1; });
    function add(src) { refsOf(src).forEach(function (x) { if (!seen[x] && !own[x] && !/^(true|false|null|time)$/.test(x)) { seen[x] = 1; out.push(x); } }); }
    ['enable', 'when', 'expect'].forEach(function (k) { add(r[k]); }); (r.steps || []).forEach(function (st) { add(typeof st === 'string' ? st : st && st.expr); });
    (r.vars || []).forEach(function (v) { add(v && v.expr); }); (r.evidence || []).forEach(function (e) { add(e && e.expr); });
    return out;
  }
  var NAME_RE = /^[A-Za-z_][A-Za-z0-9_]{0,31}$/;
  function validName(name, taken) { if (typeof name !== 'string' || !NAME_RE.test(name)) return 'nombre inválido (letras, números y _; máx. 32; no empieza con número)'; if (taken && taken.indexOf(name) >= 0) return 'ya existe un TAG con ese nombre'; return ''; }

  /* Migración del formato integral v1: en v1 las alarmas/series citaban «T000n» = n-ésimo TAG de hmi.tags. Devuelve { map:{Tviejo:Tnuevo}, warnings }.
     hmiTags ya viene saneado (con ids persistentes). Si una cita no corresponde a ningún TAG del archivo se informa y se conserva. */
  function migrateV1(hmiTags, alarms, series) {
    var map = {}, warnings = [];
    (hmiTags || []).forEach(function (t, i) { map['T' + ('0000' + (i + 1)).slice(-4)] = t.id; });
    function fix(list, what) { (list || []).forEach(function (d) { if (!d || typeof d.tag !== 'string') return; if (has.call(map, d.tag)) { if (d.tag !== map[d.tag]) { d.tag = map[d.tag]; } } else if (!/^T[1-9]\d{3,}$/.test(d.tag) || !hmiTags.some(function (t) { return t.id === d.tag; })) warnings.push(what + ' ' + (d.id || '') + ' cita «' + d.tag + '», que no corresponde a ningún TAG del archivo'); }); }
    fix(alarms, 'alarma'); fix(series, 'serie');
    return { map: map, warnings: warnings };
  }
  return { usage: usage, removeCheck: removeCheck, renameInHmi: renameInHmi, rewriteRule: rewriteRule, ruleTags: ruleTags, validName: validName, migrateV1: migrateV1, objRefs: objRefs };
}));
