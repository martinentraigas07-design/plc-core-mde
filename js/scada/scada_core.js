/* PLC-CORE-MDE — SCADA core (E9.1): calidad de datos, TAGs, escalado
 *
 * Reglas de oro:
 *  - Un dato desconocido NUNCA se representa como 0 válido: value=null y quality != GOOD.
 *  - El TAG tiene un id estable e inmutable; el nombre simbólico es solo presentación.
 *  - El escalado es configurable por TAG (no se asume 0–4095).
 * Sin dependencias, sin eval. UMD: navegador (window.ScadaCore) y Node.
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.ScadaCore = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var Q = { GOOD: 'GOOD', UNCERTAIN: 'UNCERTAIN', BAD: 'BAD', STALE: 'STALE', UNAVAILABLE: 'UNAVAILABLE' };
  var TYPES = ['BOOL', 'INT', 'REAL'];
  var MAX_TAGS = 128, NAME_MAX = 32, DESC_MAX = 96, UNIT_MAX = 12;
  var NAME_RE = /^[A-Za-z_][A-Za-z0-9_]{0,31}$/;
  var FORBIDDEN = { '__proto__': 1, 'constructor': 1, 'prototype': 1 };

  /* ── Referencias a señales del PLC ─────────────────────────────
     DI:n  entrada digital     DO:n  salida digital     AI:n  entrada analógica
     PW:n  salida efectiva del canal n en cuentas 0-4095 (E10; duty si es PWM, 0/4095 si es digital)
     MV:n  RC3: VARIABLE DE MODELO publicada por el simulador (solo lectura, solo simulador; no existe en el PLC físico ⇒ «sin dato»)
     PD:n  RC3: duty PWM efectivo del canal n (0-4095) SOLO si el canal está en modo PWM (máscara `pm`); si es digital NO hay dato (no se presenta 0/4095 como duty)
     VC:n  bit de comando V(n)  VS:n  setpoint numérico VS(n) (E9.1-B)  ND:id estado de un nodo  NDI:id valor entero de un nodo
     SYS:run | SYS:scan | SYS:up                                                    */
  function parseRef(ref) {
    if (typeof ref !== 'string') return null;
    var m = /^(DI|DO|DL|AI|PW|PD|MV|VC|VS|ND|NDI):(\d{1,5})$/.exec(ref);
    if (m) return { kind: m[1], idx: parseInt(m[2], 10) };
    m = /^SYS:(run|scan|up)$/.exec(ref);
    return m ? { kind: 'SYS', sub: m[1] } : null;
  }
  function refInfo(ref, info) {                       // ¿existe en este PLC? (info = /api/v1/info)
    var p = parseRef(ref); if (!p) return 'referencia inválida';
    if (!info || !info.io) return null;
    var lim = { DI: info.io.in, DO: info.io.out, DL: info.io.out, AI: info.io.ai, VC: info.io.vc, VS: info.io.vs, PW: info.io.pw, PD: info.io.pw, MV: info.mv_slots || 0 };
    if (lim[p.kind] !== undefined && p.idx >= lim[p.kind]) return ref + ' no existe en este PLC (límite ' + lim[p.kind] + ')';
    return null;
  }
  function readRef(snap, ref) {
    var p = parseRef(ref); if (!p || !snap) return { ok: false };
    if (p.kind === 'DO') {   // E10-S2: DO = salida EFECTIVA (pin energizado). Con `ef` del PLC se usa tal cual; sin `ef` (PLC anterior) = lógica Y en RUN
      if (typeof snap.ef === 'number') return { ok: true, v: (snap.ef >> p.idx) & 1 };
      if (snap.out && p.idx < snap.out.length && snap.run !== undefined) return { ok: true, v: snap.run && snap.out[p.idx] ? 1 : 0 };
      return { ok: false };
    }
    if (p.kind === 'PD') {   // RC3: duty PWM solo si el canal está en modo PWM; un canal digital activo NO es «PWM 100 %»
      if (!snap.pwm || p.idx >= snap.pwm.length || typeof snap.pm !== 'number') return { ok: false };
      return ((snap.pm >> p.idx) & 1) ? { ok: true, v: snap.pwm[p.idx] } : { ok: false };
    }
    var arr = { DI: snap['in'], DL: snap.out, AI: snap.ai, VC: snap.vc, VS: snap.vs, PW: snap.pwm, MV: snap.mv }[p.kind];
    if (arr) return (p.idx < arr.length && arr[p.idx] !== undefined && arr[p.idx] !== null) ? { ok: true, v: arr[p.idx] } : { ok: false };
    if (p.kind === 'SYS') {
      if (p.sub === 'run') return snap.run === undefined ? { ok: false } : { ok: true, v: snap.run ? 1 : 0 };
      if (p.sub === 'scan') return snap.scan === undefined || snap.scan === null ? { ok: false } : { ok: true, v: snap.scan };
      return snap.up === undefined ? { ok: false } : { ok: true, v: snap.up };
    }
    if (p.kind === 'ND' || p.kind === 'NDI') {                    // n = [[id,state,int],...]
      var list = snap.n || [];
      for (var i = 0; i < list.length; i++) if (list[i][0] === p.idx) return { ok: true, v: p.kind === 'ND' ? list[i][1] : list[i][2] };
    }
    return { ok: false };
  }

  /* ── Escalado lineal con calidad ─────────────────────────────── */
  function scale(raw, def) {
    if (def.type === 'BOOL') return { value: !!raw, quality: Q.GOOD };
    var r = def.raw, e = def.eng;
    if (!r || !e) return { value: raw, quality: Q.GOOD };
    if (r.max === r.min) return { value: null, quality: Q.BAD };
    var v = e.min + (raw - r.min) * (e.max - e.min) / (r.max - r.min);
    if (!isFinite(v)) return { value: null, quality: Q.BAD };
    var span = Math.abs(r.max - r.min) * 0.02, lo = Math.min(r.min, r.max), hi = Math.max(r.min, r.max);
    var q = (raw < lo - span || raw > hi + span) ? Q.UNCERTAIN : Q.GOOD;   // lectura fuera del rango declarado
    if (def.type === 'INT') v = Math.round(v);
    return { value: v, quality: q };
  }
  function fmt(value, def) {
    if (value === null || value === undefined) return '—';
    if (def.type === 'BOOL') return value ? 'ON' : 'OFF';
    var d = def.dec === undefined ? (def.type === 'INT' ? 0 : 2) : def.dec;
    return Number(value).toFixed(d) + (def.unit ? ' ' + def.unit : '');
  }

  /* ── Conversión ingeniería → registro (inversa de scale) ─────────
     Devuelve {ok, raw, reason}. El registro es int32; se redondea al entero más cercano. */
  function toRaw(eng, def) {
    if (typeof eng !== 'number' || !isFinite(eng)) return { ok: false, reason: 'value' };
    var r = def.raw, e = def.eng, v = eng;
    if (r && e) {
      if (e.max === e.min) return { ok: false, reason: 'scale' };
      v = r.min + (eng - e.min) * (r.max - r.min) / (e.max - e.min);
    }
    v = Math.round(v);
    if (!isFinite(v) || v < -2147483648 || v > 2147483647) return { ok: false, reason: 'range' };
    return { ok: true, raw: v };
  }

  /* ── Validación de definiciones ──────────────────────────────── */
  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function validateDef(d, info) {
    var errs = [];
    if (!d || typeof d !== 'object' || Array.isArray(d)) return ['definición inválida'];
    Object.keys(d).forEach(function (k) { if (FORBIDDEN[k]) errs.push('clave prohibida: ' + k); });
    if (typeof d.name !== 'string' || !NAME_RE.test(d.name)) errs.push('nombre inválido (letras, números y _; máx ' + NAME_MAX + ')');
    var re = refInfo(d.ref, info); if (re) errs.push(re);
    if (TYPES.indexOf(d.type) < 0) errs.push('tipo inválido');
    if (d.desc !== undefined && (typeof d.desc !== 'string' || d.desc.length > DESC_MAX)) errs.push('descripción inválida');
    if (d.unit !== undefined && (typeof d.unit !== 'string' || d.unit.length > UNIT_MAX)) errs.push('unidad inválida');
    if (d.perm !== undefined && d.perm !== 'R' && d.perm !== 'RW') errs.push('permiso inválido');
    if (d.dec !== undefined && !(Number.isInteger(d.dec) && d.dec >= 0 && d.dec <= 6)) errs.push('decimales inválidos');
    ['raw', 'eng'].forEach(function (k) {
      if (d[k] === undefined || d[k] === null) return;
      if (!isNum(d[k].min) || !isNum(d[k].max)) errs.push(k + ': min/max numéricos requeridos');
      else if (k === 'raw' && d[k].min === d[k].max) errs.push('raw: min y max no pueden ser iguales');
    });
    if ((d.raw && !d.eng) || (!d.raw && d.eng)) errs.push('raw y eng deben definirse juntos');
    if (d.type === 'BOOL' && (d.raw || d.eng)) errs.push('un TAG BOOL no admite escalado');
    if (d.limits) { if ((d.limits.lo !== undefined && !isNum(d.limits.lo)) || (d.limits.hi !== undefined && !isNum(d.limits.hi))) errs.push('límites inválidos'); }
    var p = parseRef(d.ref);
    if (d.perm === 'RW') {
      if (!p || (p.kind !== 'VC' && p.kind !== 'VS')) errs.push('solo los bits de comando (VC:n) y los setpoints (VS:n) admiten permiso RW');
      else if (p.kind === 'VC' && d.type !== 'BOOL') errs.push('un TAG de comando debe ser BOOL');
      else if (p.kind === 'VS') {
        if (d.type === 'BOOL') errs.push('un TAG de setpoint debe ser INT o REAL');
        if (d.eng && d.eng.min === d.eng.max) errs.push('eng: min y max no pueden ser iguales en un setpoint escribible');
        if (d.cmd && d.cmd.mode !== undefined && d.cmd.mode !== 'held') errs.push('un setpoint es siempre retenido (cmd.mode = held)');
      }
      if (d.cmd && p && p.kind === 'VC') {
        if (d.cmd.mode !== 'latched' && d.cmd.mode !== 'momentary') errs.push('cmd.mode inválido');
        if (d.cmd.ttl !== undefined && !(Number.isInteger(d.cmd.ttl) && d.cmd.ttl >= 100 && d.cmd.ttl <= 10000)) errs.push('cmd.ttl fuera de 100–10000 ms');
      }
    }
    return errs;
  }

  /* ── Registro de TAGs ────────────────────────────────────────── */
  function createRegistry(opts) {
    opts = opts || {};
    var tags = [], byId = {}, nextN = 1;
    var info = opts.info || null;
    function newId() { var id; do { id = 'T' + ('0000' + (nextN++)).slice(-4); } while (byId[id]); return id; }
    function nameTaken(name, exceptId) { return tags.some(function (t) { return t.name === name && t.id !== exceptId; }); }
    function clean(d) {
      var t = { id: d.id, name: d.name, ref: d.ref, type: d.type, desc: d.desc || '', unit: d.unit || '',
                perm: d.perm || 'R', cat: d.cat || '' };
      if (d.raw) t.raw = { min: d.raw.min, max: d.raw.max };
      if (d.eng) t.eng = { min: d.eng.min, max: d.eng.max };
      if (d.dec !== undefined) t.dec = d.dec;
      if (d.limits) t.limits = { lo: d.limits.lo, hi: d.limits.hi };
      var isVS = /^VS:/.test(d.ref || '');
      if (isVS && t.perm === 'RW') t.cmd = { mode: 'held', critical: !!(d.cmd && d.cmd.critical) };
      else if (d.cmd) t.cmd = { mode: d.cmd.mode, ttl: d.cmd.ttl === undefined ? 1000 : d.cmd.ttl, critical: !!d.cmd.critical };
      else if (t.perm === 'RW') t.cmd = { mode: 'latched', ttl: 1000, critical: false };
      return t;
    }
    var api = {
      setInfo: function (i) { info = i; },
      getInfo: function () { return info; },
      add: function (d) {
        if (tags.length >= MAX_TAGS) throw new Error('máximo de TAGs: ' + MAX_TAGS);
        var errs = validateDef(d, info);
        if (nameTaken(d.name)) errs.push('nombre duplicado: ' + d.name);
        if (d.id !== undefined && (typeof d.id !== 'string' || !/^T\d{4,}$/.test(d.id) || byId[d.id])) errs.push('id inválido o repetido');
        if (errs.length) throw new Error(errs.join('; '));
        var t = clean(Object.assign({}, d, { id: d.id || newId() }));
        tags.push(t); byId[t.id] = t;
        var n = parseInt(t.id.slice(1), 10); if (n >= nextN) nextN = n + 1;
        return t.id;
      },
      update: function (id, patch) {
        var t = byId[id]; if (!t) throw new Error('TAG inexistente: ' + id);
        if (patch && ('id' in patch)) throw new Error('el id es inmutable');
        var d = Object.assign({}, t, patch);
        var errs = validateDef(d, info); if (nameTaken(d.name, id)) errs.push('nombre duplicado: ' + d.name);
        if (errs.length) throw new Error(errs.join('; '));
        var c = clean(d); var i = tags.indexOf(t); tags[i] = c; byId[id] = c; return c;
      },
      rename: function (id, name) { return api.update(id, { name: name }); },
      remove: function (id) { var t = byId[id]; if (!t) return false; tags.splice(tags.indexOf(t), 1); delete byId[id]; return true; },
      get: function (id) { return byId[id] || null; },
      byName: function (name) { for (var i = 0; i < tags.length; i++) if (tags[i].name === name) return tags[i]; return null; },
      list: function () { return tags.slice(); },
      count: function () { return tags.length; },
      validateAll: function (i) {                       // detecta TAGs que ya no existen en el PLC conectado
        var out = []; tags.forEach(function (t) { var e = refInfo(t.ref, i || info); if (e) out.push({ id: t.id, name: t.name, error: e }); }); return out;
      },
      toJSON: function () { return { version: 1, tags: tags.map(function (t) { return JSON.parse(JSON.stringify(t)); }) }; },
      load: function (obj) {                            // transaccional: o entra todo o nada
        if (!obj || obj.version !== 1 || !Array.isArray(obj.tags)) throw new Error('formato de TAGs inválido');
        if (obj.tags.length > MAX_TAGS) throw new Error('demasiados TAGs');
        var tmp = createRegistry({ info: info });
        obj.tags.forEach(function (d, i) { try { tmp.add(d); } catch (e) { throw new Error('TAG #' + (i + 1) + ': ' + e.message); } });
        tags = tmp.list(); byId = {}; tags.forEach(function (t) { byId[t.id] = t; });
        nextN = 1; tags.forEach(function (t) { var n = parseInt(t.id.slice(1), 10); if (n >= nextN) nextN = n + 1; });
      },
      /* Evalúa todos los TAGs contra el último snapshot y el estado del enlace.
         link = {state:'init'|'ok'|'stale'|'lost', ageMs, lastGoodAt, scanFrozen}                        */
      evaluate: function (snap, link) {
        var res = {}, st = link ? link.state : 'init';
        tags.forEach(function (t) {
          var out = { id: t.id, name: t.name, value: null, raw: null, quality: Q.UNAVAILABLE, text: '—', ts: link ? link.lastGoodAt || null : null, ageMs: link ? link.ageMs : null };
          if (!snap || st === 'init' || st === 'lost') { res[t.id] = out; return; }          // sin dato: nunca 0
          var rr = readRef(snap, t.ref);
          if (!rr.ok) { res[t.id] = out; return; }                                           // referencia ausente: UNAVAILABLE
          var s = scale(rr.v, t);
          out.raw = rr.v; out.value = s.value; out.quality = s.quality;
          var p = parseRef(t.ref);
          if (out.quality === Q.GOOD && (p.kind === 'ND' || p.kind === 'NDI') && snap.run === 0) out.quality = Q.UNCERTAIN;   // PLC en STOP: valores congelados
          if (out.quality === Q.GOOD && link && link.scanFrozen && p.kind !== 'SYS') out.quality = Q.UNCERTAIN;                  // scan sin avanzar
          if (st === 'stale') out.quality = Q.STALE;                                                                              // dato viejo: se conserva el último valor pero marcado
          out.text = fmt(out.value, t);
          res[t.id] = out;
        });
        return res;
      }
    };
    return api;
  }

  return { Q: Q, TYPES: TYPES, MAX_TAGS: MAX_TAGS, parseRef: parseRef, readRef: readRef, scale: scale, fmt: fmt,
           validateDef: validateDef, toRaw: toRaw, createRegistry: createRegistry };
}));
