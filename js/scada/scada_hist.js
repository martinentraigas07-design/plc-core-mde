/* PLC-CORE-MDE — Historiador del NAVEGADOR (E9.3)
 *
 * ALCANCE (importante): este historiador registra datos SOLO mientras esta página está abierta, el enlace con el PLC responde y la pestaña
 * es la «escritora» designada. NO es adquisición autónoma del PLC: con el navegador cerrado no se registra nada. Al reabrir se inserta un
 * marcador de HUECO (GAP) para que las tendencias no interpolen sobre el tiempo sin datos. Las marcas de tiempo son del reloj del navegador.
 *
 * Almacenamiento: IndexedDB del navegador (nunca SPIFFS del ESP32: no hay escrituras continuas en la memoria flash del equipo).
 *   · escrituras agrupadas (una transacción cada flushMs o N muestras), no una por muestra;
 *   · muestreo con banda muerta + latido (solo se guarda un valor si cambió ≥ deadband o venció el latido) → menos escrituras y menos espacio;
 *   · retención por antigüedad, por muestras por serie y por total; poda por rangos de clave;
 *   · cuota llena (QuotaExceededError) → poda adicional y aviso; sin IndexedDB (modo privado, bloqueado) → solo memoria, con aviso explícito;
 *   · varias pestañas: solo una escribe (Web Locks); las demás leen.
 * Muestra = [t, v, q]: v es null cuando la calidad no es GOOD (un dato desconocido nunca se guarda como 0). q: 0 GOOD, 1 UNCERTAIN, 2 STALE, 3 BAD, 4 UNAVAILABLE, 5 GAP.
 * Sin dependencias ni eval. UMD: navegador (window.ScadaHist) y Node (con MemoryBackend).
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.ScadaHist = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var QC = { GOOD: 0, UNCERTAIN: 1, STALE: 2, BAD: 3, UNAVAILABLE: 4, GAP: 5 }, QN = ['GOOD', 'UNCERTAIN', 'STALE', 'BAD', 'UNAVAILABLE', 'GAP'];
  var LIM = { SERIES: 16, MIN_INTERVAL: 500, MAX_INTERVAL: 3600000, MAX_AGE: 30 * 86400000, PER_SERIES: 100000, TOTAL: 400000, EVENTS: 20000, BUF: 6000, BYTES_PER_SAMPLE: 48, FLUSH_MIN: 1000 };
  var DEF = { intervalMs: 1000, deadband: 0, heartbeatMs: 30000, maxAgeMs: 24 * 3600000, maxPerSeries: 20000, maxTotal: 150000, maxEvents: 5000, flushMs: 5000, flushN: 400 };
  var TAGID_RE = /^T\d{4,}$/;
  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function qcode(q) { var c = QC[q]; return c === undefined ? QC.UNAVAILABLE : c; }

  /* ── utilidades puras ─────────────────────────────────────────── */
  function iso(t) { return new Date(t).toISOString(); }
  // Decimación min/max por columna: conserva picos y bordes de huecos con ≤ 4·buckets puntos. samples ordenadas por t.
  function decimate(samples, t0, t1, buckets) {
    var out = [], i = 0, n = samples.length; if (!n || !(t1 > t0)) return out;
    if (n <= buckets * 3) { for (i = 0; i < n; i++) if (samples[i][0] >= t0 && samples[i][0] <= t1) out.push(samples[i]); return out; }
    var w = (t1 - t0) / buckets, cur = -1, first = null, last = null, mn = null, mx = null;
    function flush() {
      if (!first) return; var pts = [first, mn, mx, last].filter(function (p, k, a) { return p && a.indexOf(p) === k; }).sort(function (a, b) { return a[0] - b[0]; });
      for (var k = 0; k < pts.length; k++) out.push(pts[k]); first = last = mn = mx = null;
    }
    for (i = 0; i < n; i++) {
      var s = samples[i], t = s[0]; if (t < t0 || t > t1) continue;
      var b = Math.min(buckets - 1, Math.floor((t - t0) / w));
      if (s[2] !== QC.GOOD || s[1] === null) { if (b !== cur) { flush(); cur = b; } flush(); out.push(s); continue; }   // los no-GOOD y GAP se conservan siempre
      if (b !== cur) { flush(); cur = b; }
      if (!first) first = s; last = s; if (!mn || s[1] < mn[1]) mn = s; if (!mx || s[1] > mx[1]) mx = s;
    }
    flush(); return out;
  }
  // Valor interpolado en t (null si cae en un hueco/no-GOOD o fuera del rango)
  function valueAt(samples, t) {
    var lo = 0, hi = samples.length - 1; if (hi < 0 || t < samples[0][0] || t > samples[hi][0]) return null;
    while (lo < hi) { var m = (lo + hi + 1) >> 1; if (samples[m][0] <= t) lo = m; else hi = m - 1; }
    var a = samples[lo], b = samples[lo + 1]; if (a[2] !== QC.GOOD || a[1] === null) return null;
    if (!b || b[2] !== QC.GOOD || b[1] === null || b[0] === a[0]) return { t: a[0], v: a[1], exact: a[0] === t };
    return { t: t, v: a[1] + (b[1] - a[1]) * (t - a[0]) / (b[0] - a[0]), exact: false };
  }

  /* ── CSV (RFC 4180, UTF-8, CRLF). Contra inyección de fórmulas (=,+,-,@, tab, CR) en CAMPOS DE TEXTO ──────────────── */
  function csvText(s) {
    s = s === null || s === undefined ? '' : String(s);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function csvNum(v) { return v === null || v === undefined || !isNum(v) ? '' : String(v); }
  function seriesCsv(series, o) {   // series: [{tag:'NOMBRE', unit, samples:[[t,v,q]]}] — formato largo
    o = o || {}; var rows = ['timestamp_utc,epoch_ms,tag,value,unit,quality,source'];
    series.forEach(function (s) { (s.samples || []).forEach(function (p) {
      if (o.t0 !== undefined && p[0] < o.t0) return; if (o.t1 !== undefined && p[0] > o.t1) return;
      rows.push([iso(p[0]), p[0], csvText(s.tag), csvNum(p[1]), csvText(s.unit || ''), QN[p[2]] || 'UNAVAILABLE', 'browser'].join(','));
    }); });
    return (o.bom ? '﻿' : '') + rows.join('\r\n') + '\r\n';
  }
  function wideCsv(series, o) {     // remuestreado a paso fijo con RETENCIÓN del último valor durante ≤ holdMs; celdas vacías si no hay dato (nunca 0)
    o = o || {}; var step = o.stepMs || 1000, t0 = o.t0, t1 = o.t1, hold = o.holdMs === undefined ? 120000 : o.holdMs;
    if (!isNum(t0) || !isNum(t1) || t1 < t0 || !(step >= 1)) throw new Error('rango inválido');
    if ((t1 - t0) / step > 200000) throw new Error('demasiadas filas (máx. 200000): aumente el paso');
    var hdr = ['timestamp_utc', 'epoch_ms'], idx = series.map(function () { return -1; });
    series.forEach(function (s) { hdr.push(csvText(s.tag)); hdr.push(csvText(s.tag) + '_quality'); });
    var rows = [hdr.join(',')];
    for (var t = t0; t <= t1; t += step) {
      var r = [iso(t), t];
      series.forEach(function (s, k) {
        var a = s.samples || []; while (idx[k] + 1 < a.length && a[idx[k] + 1][0] <= t) idx[k]++;
        var p = a[idx[k]];
        if (!p || p[2] === QC.GAP || t - p[0] > hold) { r.push('', p && p[2] === QC.GAP ? 'GAP' : ''); return; }
        r.push(csvNum(p[1]), QN[p[2]] || 'UNAVAILABLE');
      });
      rows.push(r.join(','));
    }
    return (o.bom ? '\ufeff' : '') + rows.join('\r\n') + '\r\n';
  }
  function eventsCsv(events, o) {
    o = o || {}; var rows = ['timestamp_utc,epoch_ms,seq,type,alarm,name,tag,priority,value,limit,user,reason,quality,source'];
    (events || []).forEach(function (e) { rows.push([iso(e.t), e.t, e.seq, csvText(e.type), csvText(e.alarm), csvText(e.name), csvText(e.tag), e.prio || '', csvNum(e.v), csvNum(e.limit), csvText(e.user), csvText(e.reason), csvText(e.q), csvText(e.src || 'browser')].join(',')); });
    return (o.bom ? '﻿' : '') + rows.join('\r\n') + '\r\n';
  }

  /* ── Respaldo en memoria (pruebas y modo degradado) ─────────────────────────────────────────── */
  /* Los respaldos exponen EXCLUSIÓN POR TOKENS DE PROPIEDAD (fencing): fenceRead/fenceAcquire/fenceRenew/fenceRelease, setFence(token, enforce) y onFenceLost(cb).
     Con la exclusión activada, TODA escritura comprueba el token dentro de la MISMA transacción que escribe: una pestaña que perdió la propiedad (suspendida, expulsada,
     con un token viejo) no puede modificar datos persistentes. La generación (gen) solo crece. Sin reloj civil: el vencimiento lo decide quien observa (ver scada_sup.js). */
  function fenceErr(msg) { var e = new Error(msg || 'propiedad de escritura perdida (token vencido)'); e.name = 'FenceLostError'; return e; }
  function fenceOk(cur, tok) { return !!(tok && cur && cur.owner === tok.owner && cur.gen === tok.gen); }
  function fenceCas(cur, expect) {                       // expect: undefined = sin condición; null = debe estar libre; objeto = debe ser idéntica
    if (expect === undefined) return true;
    if (expect === null) return !cur || cur.owner === null;
    return !!cur && cur.gen === expect.gen && cur.owner === expect.owner && cur.n === expect.n;
  }
  function MemoryBackend(core) {
    var C = core || { S: {}, E: [], M: {}, F: null, quota: Infinity, fail: false };
    var tok = null, enforce = false, lostCb = null, claimed = false;
    function guardW() { if (enforce && !fenceOk(C.F, tok)) { if (lostCb) { try { lostCb(); } catch (e) { /* */ } } return fenceErr(); } return null; }
    return {
      kind: 'memory', persistent: false,
      view: function () { return MemoryBackend(C); },
      claim: function () { if (claimed) return MemoryBackend(C); claimed = true; return this; },   // la primera «pestaña» usa el objeto; las siguientes, vistas con su propio token                 // otra «pestaña» sobre los mismos datos, con su propio token
      open: function () { return Promise.resolve({ ok: true }); },
      loadSeries: function (tag, t0, maxN) { var a = (C.S[tag] || []).filter(function (p) { return p[0] >= t0; }); if (maxN > 0 && a.length > maxN) a = a.slice(a.length - maxN); return Promise.resolve(a.map(function (p) { return p.slice(); })); },
      listTags: function () { return Promise.resolve(Object.keys(C.S)); },
      dropTag: function (tag) { if (guardW()) return Promise.resolve(0); var n = (C.S[tag] || []).length; delete C.S[tag]; return Promise.resolve(n); },
      loadEvents: function (n) { return Promise.resolve(C.E.slice(-n).map(function (e) { return Object.assign({}, e); })); },
      append: function (samples, events) {
        var g = guardW(); if (g) return Promise.reject(g);
        if (C.fail) return Promise.reject(new Error('fallo simulado'));
        var cnt = 0; Object.keys(C.S).forEach(function (k) { cnt += C.S[k].length; });
        if (cnt + samples.length > C.quota) { var e = new Error('cuota'); e.name = 'QuotaExceededError'; return Promise.reject(e); }
        samples.forEach(function (s) { (C.S[s.tag] = C.S[s.tag] || []).push([s.t, s.v, s.q]); }); (events || []).forEach(function (e) { C.E.push(Object.assign({}, e)); }); return Promise.resolve();
      },
      prune: function (tag, cutoffT, maxN) {
        if (guardW()) return Promise.resolve(0);
        var a = C.S[tag] || []; var n0 = a.length; a = a.filter(function (p) { return p[0] >= cutoffT; }); if (a.length > maxN) a = a.slice(a.length - maxN); C.S[tag] = a; return Promise.resolve(n0 - a.length);
      },
      pruneEvents: function (maxN) { if (guardW()) return Promise.resolve(); if (C.E.length > maxN) C.E.splice(0, C.E.length - maxN); return Promise.resolve(); },
      clear: function () { var g = guardW(); if (g) return Promise.reject(g); C.S = {}; C.E = []; return Promise.resolve(); },
      getMeta: function (k) { return Promise.resolve(Object.prototype.hasOwnProperty.call(C.M, k) ? JSON.parse(JSON.stringify(C.M[k])) : null); },
      setMeta: function (k, v) { var g = guardW(); if (g) return Promise.reject(g); C.M[k] = JSON.parse(JSON.stringify(v)); return Promise.resolve(); },
      estimate: function () { return Promise.resolve(null); },
      /* exclusión */
      fenceCapable: true,
      setFence: function (t, en) { tok = t ? { gen: t.gen, owner: t.owner } : null; enforce = !!en; },
      onFenceLost: function (cb) { lostCb = cb; },
      fenceRead: function () { return Promise.resolve(C.F ? Object.assign({}, C.F) : null); },
      fenceAcquire: function (owner, expect) {
        if (!fenceCas(C.F, expect)) return Promise.resolve(null);
        C.F = { gen: (C.F ? C.F.gen : 0) + 1, owner: owner, n: 0 }; return Promise.resolve({ gen: C.F.gen, owner: owner });
      },
      fenceRenew: function (t) { if (!fenceOk(C.F, t)) return Promise.resolve(false); C.F.n++; return Promise.resolve(true); },
      fenceRelease: function (t) { if (fenceOk(C.F, t)) { C.F = { gen: C.F.gen, owner: null, n: C.F.n + 1 }; return Promise.resolve(true); } return Promise.resolve(false); },
      _setQuota: function (n) { C.quota = n; }, _setFail: function (f) { C.fail = f; }, _raw: function () { return { S: C.S, E: C.E, M: C.M, F: C.F }; }
    };
  }

  /* ── Respaldo IndexedDB ─────────────────────────────────────────────────────────────────────── */
  function IdbBackend(name, idb) {
    var db = null, tok = null, enforce = false, lostCb = null; idb = idb || (typeof indexedDB !== 'undefined' ? indexedDB : null); name = name || 'plc-core-mde-hist';
    function req(r) { return new Promise(function (res, rej) { r.onsuccess = function () { res(r.result); }; r.onerror = function () { rej(r.error || new Error('error IndexedDB')); }; }); }
    function done(tx) { return new Promise(function (res, rej) { tx.oncomplete = function () { res(); }; tx.onerror = function () { rej(tx.error || new Error('transacción fallida')); }; tx.onabort = function () { rej(tx.error || new Error('transacción abortada')); }; }); }
    /* Transacción de escritura CERCADA: lee el token de propiedad y escribe en la MISMA transacción (IndexedDB serializa las transacciones con alcance común entre pestañas). */
    function fenced(stores, body) {
      return new Promise(function (resolve, reject) {
        if (!db) { reject(new Error('IndexedDB cerrada')); return; }
        var tx; try { tx = db.transaction(enforce ? stores.concat('fence') : stores, 'readwrite'); } catch (e) { reject(e); return; }
        var lost = false, result;
        tx.oncomplete = function () { resolve(result); };
        tx.onerror = function () { if (!lost) reject(tx.error || new Error('transacción fallida')); };
        tx.onabort = function () { if (lost) { if (lostCb) { try { lostCb(); } catch (e) { /* */ } } reject(fenceErr()); } else reject(tx.error || new Error('transacción abortada')); };
        if (!enforce) { try { result = body(tx); } catch (e) { try { tx.abort(); } catch (e2) { /* */ } } return; }
        var g = tx.objectStore('fence').get('w');
        g.onsuccess = function () {
          if (!fenceOk(g.result, tok)) { lost = true; try { tx.abort(); } catch (e) { /* */ } return; }
          try { result = body(tx); } catch (e) { try { tx.abort(); } catch (e2) { /* */ } }
        };
        g.onerror = function () { try { tx.abort(); } catch (e) { /* */ } };
      });
    }
    function swallow(v) { return function (e) { if (e && e.name === 'FenceLostError') return v; return v; }; }
    return {
      kind: 'indexeddb', persistent: true,
      open: function () {
        return new Promise(function (resolve) {
          if (db) { resolve({ ok: true }); return; }
          if (!idb) { resolve({ ok: false, error: 'IndexedDB no disponible en este navegador/contexto' }); return; }
          var r; try { r = idb.open(name, 2); } catch (e) { resolve({ ok: false, error: 'no se pudo abrir IndexedDB: ' + e.message }); return; }
          r.onupgradeneeded = function () {
            var d = r.result;
            if (!d.objectStoreNames.contains('samples')) d.createObjectStore('samples', { keyPath: ['tag', 't'] });
            if (!d.objectStoreNames.contains('events')) d.createObjectStore('events', { autoIncrement: true });
            if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta', { keyPath: 'k' });
            if (!d.objectStoreNames.contains('fence')) d.createObjectStore('fence');
          };
          r.onsuccess = function () { db = r.result; db.onversionchange = function () { try { db.close(); } catch (e) { /* */ } db = null; }; resolve({ ok: true }); };
          r.onerror = function () { resolve({ ok: false, error: 'IndexedDB: ' + (r.error && r.error.message || 'error') }); };
          r.onblocked = function () { resolve({ ok: false, error: 'IndexedDB bloqueada por otra pestaña' }); };
        });
      },
      loadSeries: function (tag, t0, maxN) {        // las más NUEVAS (≤ maxN): una base grande no se carga completa en memoria
        if (!db) return Promise.resolve([]);
        return new Promise(function (resolve) {
          var out = [], tx = db.transaction('samples', 'readonly'), c = tx.objectStore('samples').openCursor(IDBKeyRange.bound([tag, t0], [tag, Number.MAX_SAFE_INTEGER]), maxN > 0 ? 'prev' : 'next'), bad = 0;
          function fin() { resolve(maxN > 0 ? out.reverse() : out); }
          c.onsuccess = function () { var cur = c.result; if (!cur || (maxN > 0 && out.length >= maxN)) { fin(); return; } var v = cur.value; if (v && isNum(v.t) && (v.v === null || isNum(v.v)) && Number.isInteger(v.q) && v.q >= 0 && v.q <= 5) out.push([v.t, v.v, v.q]); else bad++; cur.continue(); };   // registros corruptos: se omiten
          c.onerror = function () { fin(); };
        });
      },
      listTags: function () {
        if (!db) return Promise.resolve([]);
        return new Promise(function (resolve) {
          var seen = {}, out = [], tx = db.transaction('samples', 'readonly'), c = tx.objectStore('samples').openKeyCursor();
          c.onsuccess = function () { var cur = c.result; if (!cur) { resolve(out); return; } var tag = Array.isArray(cur.key) ? cur.key[0] : null; if (typeof tag === 'string' && !seen[tag]) { seen[tag] = 1; out.push(tag); } try { cur.continue([tag, Number.MAX_SAFE_INTEGER + 1]); } catch (e) { cur.continue(); } };
          c.onerror = function () { resolve(out); };
        });
      },
      dropTag: function (tag) {
        return fenced(['samples'], function (tx) { tx.objectStore('samples').delete(IDBKeyRange.bound([tag], [tag, []])); return 1; }).catch(swallow(0));
      },
      loadEvents: function (n) {
        if (!db) return Promise.resolve([]);
        return new Promise(function (resolve) {
          var out = [], tx = db.transaction('events', 'readonly'), c = tx.objectStore('events').openCursor(null, 'prev');
          c.onsuccess = function () { var cur = c.result; if (!cur || out.length >= n) { resolve(out.reverse()); return; } var e = cur.value; if (e && isNum(e.t) && typeof e.type === 'string') out.push(e); cur.continue(); };
          c.onerror = function () { resolve(out.reverse()); };
        });
      },
      append: function (samples, events) {
        return fenced(['samples', 'events'], function (tx) {
          var ss = tx.objectStore('samples'), es = tx.objectStore('events');
          samples.forEach(function (x) { ss.put({ tag: x.tag, t: x.t, v: x.v, q: x.q }); }); (events || []).forEach(function (e) { es.add(e); });
        });
      },
      prune: function (tag, cutoffT, maxN) {
        return fenced(['samples'], function (tx) {
          var st = tx.objectStore('samples'), range = IDBKeyRange.bound([tag, 0], [tag, Number.MAX_SAFE_INTEGER]);
          var cnt = st.count(range);
          cnt.onsuccess = function () {
            var total = cnt.result;
            function del(upTo) { if (upTo > 0) st.delete(IDBKeyRange.bound([tag, 0], [tag, upTo], false, false)); }
            del(cutoffT - 1);
            if (total > maxN) {                                             // exceso: se busca la clave de la muestra nº (total−maxN) y se borra hasta ella
              var skip = total - maxN, c = st.openCursor(range);
              c.onsuccess = function () { var cur = c.result; if (!cur) return; if (skip > 0) { cur.advance(skip); skip = 0; return; } del(cur.key[1] - 1); };
            }
          };
          return 0;
        }).catch(swallow(0));
      },
      pruneEvents: function (maxN) {
        return fenced(['events'], function (tx) {
          var st = tx.objectStore('events'), c = st.count();
          c.onsuccess = function () { var ex = c.result - maxN; if (ex > 0) { var cc = st.openCursor(); cc.onsuccess = function () { var cur = cc.result; if (!cur || ex <= 0) return; cur.delete(); ex--; cur.continue(); }; } };
        }).then(function () { /* ok */ }, swallow());
      },
      clear: function () { if (!db) return Promise.resolve(); return fenced(['samples', 'events'], function (tx) { tx.objectStore('samples').clear(); tx.objectStore('events').clear(); }); },
      getMeta: function (k) { if (!db) return Promise.resolve(null); return req(db.transaction('meta', 'readonly').objectStore('meta').get(k)).then(function (r) { return r ? r.v : null; }, function () { return null; }); },
      setMeta: function (k, v) { return fenced(['meta'], function (tx) { tx.objectStore('meta').put({ k: k, v: v }); }); },
      /* exclusión por tokens (ver arriba) */
      fenceCapable: true,
      setFence: function (t, en) { tok = t ? { gen: t.gen, owner: t.owner } : null; enforce = !!en; },
      onFenceLost: function (cb) { lostCb = cb; },
      fenceRead: function () { if (!db) return Promise.resolve(null); return req(db.transaction('fence', 'readonly').objectStore('fence').get('w')).then(function (r) { return r || null; }, function () { return null; }); },
      fenceAcquire: function (owner, expect) {           // compara-y-cambia ATÓMICO; → token {gen, owner} o null
        return new Promise(function (resolve) {
          if (!db) { resolve(null); return; }
          var tx = db.transaction('fence', 'readwrite'), st = tx.objectStore('fence'), out = null, g = st.get('w');
          g.onsuccess = function () { var cur = g.result || null; if (!fenceCas(cur, expect)) return; var rec = { gen: (cur ? cur.gen : 0) + 1, owner: owner, n: 0 }; st.put(rec, 'w'); out = { gen: rec.gen, owner: owner }; };
          tx.oncomplete = function () { resolve(out); }; tx.onerror = tx.onabort = function () { resolve(null); };
        });
      },
      fenceRenew: function (t) {
        return new Promise(function (resolve) {
          if (!db) { resolve(false); return; }
          var tx = db.transaction('fence', 'readwrite'), st = tx.objectStore('fence'), ok = false, g = st.get('w');
          g.onsuccess = function () { var cur = g.result; if (!fenceOk(cur, t)) return; cur.n++; st.put(cur, 'w'); ok = true; };
          tx.oncomplete = function () { resolve(ok); }; tx.onerror = tx.onabort = function () { resolve(false); };
        });
      },
      fenceRelease: function (t) {
        return new Promise(function (resolve) {
          if (!db) { resolve(false); return; }
          var tx = db.transaction('fence', 'readwrite'), st = tx.objectStore('fence'), ok = false, g = st.get('w');
          g.onsuccess = function () { var cur = g.result; if (!fenceOk(cur, t)) return; st.put({ gen: cur.gen, owner: null, n: cur.n + 1 }, 'w'); ok = true; };
          tx.oncomplete = function () { resolve(ok); }; tx.onerror = tx.onabort = function () { resolve(false); };
        });
      },
      estimate: function () { try { if (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.estimate) return navigator.storage.estimate(); } catch (e) { /* */ } return Promise.resolve(null); },
      close: function () { try { if (db) db.close(); } catch (e) { /* */ } db = null; },
      _drop: function () { return new Promise(function (res) { try { var r = idb.deleteDatabase(name); r.onsuccess = r.onerror = r.onblocked = function () { res(); }; } catch (e) { res(); } }); }
    };
  }

  /* ── Historiador ──────────────────────────────────────────────────────────────────────────────── */
  function createHistorian(opts) {
    opts = opts || {};
    var backend = opts.backend || MemoryBackend(), cfg = Object.assign({}, DEF, opts.cfg || {}), nowFn = opts.now || Date.now;
    var series = {}, order = [], buf = [], evBuf = [], dropped = 0, stats = { samples: 0, written: 0, flushes: 0, lastFlush: 0, lastError: '', quota: false, pruned: 0, gaps: 0, clockJumps: 0, clockSkewMs: 0, role: 'single' };
    var monoLast = null, civPrev = null, needPrune = false, capNow = Infinity, pendCap = Infinity;
    var persist = { mode: 'memory', error: '' }, opened = false, started = false, writer = true, flushing = null, lastNow = 0, sessionStart = 0, listeners = [];

    function clampCfg() {
      cfg.maxAgeMs = Math.max(60000, Math.min(LIM.MAX_AGE, cfg.maxAgeMs | 0)); cfg.maxPerSeries = Math.max(100, Math.min(LIM.PER_SERIES, cfg.maxPerSeries | 0));
      cfg.maxTotal = Math.max(1000, Math.min(LIM.TOTAL, cfg.maxTotal | 0)); cfg.flushMs = Math.max(LIM.FLUSH_MIN, cfg.flushMs | 0); cfg.maxEvents = Math.max(100, Math.min(LIM.EVENTS, cfg.maxEvents | 0));
    }
    clampCfg();
    function norm(d) {
      var e = []; if (!d || typeof d.tag !== 'string' || !TAGID_RE.test(d.tag)) e.push('tag inválido');
      var iv = d.intervalMs === undefined ? DEF.intervalMs : d.intervalMs, db = d.deadband === undefined ? 0 : d.deadband, hb = d.heartbeatMs === undefined ? DEF.heartbeatMs : d.heartbeatMs;
      if (!Number.isInteger(iv) || iv < LIM.MIN_INTERVAL || iv > LIM.MAX_INTERVAL) e.push('intervalo ' + LIM.MIN_INTERVAL + '–' + LIM.MAX_INTERVAL + ' ms');
      if (!isNum(db) || db < 0) e.push('banda muerta ≥ 0'); if (!Number.isInteger(hb) || hb < iv || hb > LIM.MAX_AGE) e.push('latido ≥ intervalo');
      if (e.length) throw new Error(e.join('; ')); return { tag: d.tag, intervalMs: iv, deadband: db, heartbeatMs: hb };
    }
    function srs(tag) { return series[tag]; }
    function notify() { listeners.forEach(function (f) { try { f(); } catch (e) { /* */ } }); }
    function total() { var n = 0; order.forEach(function (t) { n += series[t].a.length; }); return n; }
    function trimMem(s) {
      var cutoff = lastNow - cfg.maxAgeMs, a = s.a, i = 0; while (i < a.length && a[i][0] < cutoff) i++; if (i) { a.splice(0, i); dropped += i; }
      if (a.length > cfg.maxPerSeries) { var ex = a.length - cfg.maxPerSeries; a.splice(0, ex); dropped += ex; }
    }

    /* Tiempo monotónico (intervalos y latidos): si el llamador no lo da, se deriva acumulando solo avances positivos del reloj civil. */
    function monoOf(now, m) {
      if (isNum(m)) { if (monoLast === null || m > monoLast) monoLast = m; }
      else if (monoLast === null) monoLast = now; else if (civPrev !== null && now > civPrev) monoLast += now - civPrev;
      civPrev = now; return monoLast;
    }
    /* Reparto equitativo: mayor tope c tal que Σ min(len, c) ≤ max. */
    function capFor(max, lens) {
      var a = lens.slice().sort(function (x, y) { return x - y; }), rem = max, n = a.length;
      for (var i = 0; i < n; i++) { var share = Math.floor(rem / (n - i)); if (a[i] <= share) rem -= a[i]; else return Math.max(1, share); }
      return Infinity;
    }
    /* La memoria obedece edad, tope por serie y tope TOTAL (el mismo reparto que se aplica al almacenamiento). */
    function enforceMem() {
      order.forEach(function (t) { trimMem(series[t]); });
      var tot = total(); capNow = cfg.maxPerSeries;
      if (tot > cfg.maxTotal) { capNow = Math.min(cfg.maxPerSeries, capFor(cfg.maxTotal, order.map(function (t) { return series[t].a.length; })));
        pendCap = Math.min(pendCap, capNow);        // el respaldo conserva más que la memoria hasta la próxima poda: se recuerda el tope
        order.forEach(function (t) { var a = series[t].a; if (a.length > capNow) { var ex = a.length - capNow; a.splice(0, ex); dropped += ex; } }); }
    }
    var api = {
      QC: QC, QN: QN, LIM: LIM, DEF: DEF,
      config: function () { return JSON.parse(JSON.stringify({ cfg: cfg, series: order.map(function (t) { var s = series[t]; return { tag: t, intervalMs: s.iv, deadband: s.db, heartbeatMs: s.hb }; }) })); },
      setConfig: function (c) {                                       // transaccional: valida todo antes de aplicar
        c = c || {}; var list = (c.series || []).map(norm); if (list.length > LIM.SERIES) throw new Error('máximo de series: ' + LIM.SERIES);
        var seen = {}; list.forEach(function (d) { if (seen[d.tag]) throw new Error('serie repetida: ' + d.tag); seen[d.tag] = 1; });
        if (c.cfg) Object.keys(DEF).forEach(function (k) { if (c.cfg[k] !== undefined) { if (!isNum(c.cfg[k])) throw new Error('cfg.' + k + ' inválido'); } });
        if (c.cfg) Object.keys(c.cfg).forEach(function (k) { if (k in DEF) cfg[k] = c.cfg[k]; }); clampCfg();
        var keep = {}; list.forEach(function (d) { keep[d.tag] = 1; var s = series[d.tag]; if (!s) { series[d.tag] = { a: [], iv: d.intervalMs, db: d.deadband, hb: d.heartbeatMs, lastT: 0, lastM: null, lastV: null, lastQ: -1, lastStore: 0, lastStoreM: null }; order.push(d.tag); } else { s.iv = d.intervalMs; s.db = d.deadband; s.hb = d.heartbeatMs; } });
        order = order.filter(function (t) { if (keep[t]) return true; delete series[t]; return false; }); needPrune = true; notify();
      },
      series: function () { return order.slice(); },
      /* Alta de una serie con sus valores por defecto */
      addSeries: function (tag, o) { var c = api.config(); c.series.push(Object.assign({ tag: tag }, o || {})); api.setConfig(c); },
      removeSeries: function (tag) { var c = api.config(); c.series = c.series.filter(function (s) { return s.tag !== tag; }); api.setConfig(c); },
      onChange: function (f) { listeners.push(f); },
      noteClockJump: function (deltaMs) { stats.clockJumps++; stats.clockSkewMs = deltaMs; },
      needsPrune: function () { var n = needPrune; return n; },
      /* Una pestaña lectora pasa a escritora: relee el respaldo y marca el hueco desde la última muestra escrita por la anterior. */
      promote: function (now) {
        writer = true; stats.role = 'writer'; now = now === undefined ? nowFn() : now; lastNow = Math.max(lastNow, now);
        return api.reload(now).then(function () {
          order.forEach(function (t) { var s = series[t]; s.lastM = null; s.lastStoreM = null;
            if (s.a.length && now - s.a[s.a.length - 1][0] > s.iv * 3 && s.a[s.a.length - 1][2] !== QC.GAP) { var g = [Math.max(now - 1, s.a[s.a.length - 1][0] + 1), null, QC.GAP]; s.a.push(g); buf.push({ tag: t, t: g[0], v: null, q: QC.GAP }); stats.gaps++; }
            if (s.a.length) { var l = s.a[s.a.length - 1]; s.lastT = l[0]; s.lastQ = l[2]; s.lastV = l[1]; s.lastStore = l[0]; } });
          needPrune = true;
        });
      },
      setWriter: function (w) { writer = !!w; stats.role = w ? 'writer' : 'reader'; },
      /* Pérdida de la propiedad: lo pendiente NO se escribirá nunca (otro escritor es dueño); se descarta y se cuenta. */
      discardPending: function () { var n = buf.length + evBuf.length; stats.discarded = (stats.discarded || 0) + n; buf.length = 0; evBuf.length = 0; return n; },
      isWriter: function () { return writer; },

      /* Abre el respaldo y recupera el pasado reciente. Marca un HUECO en cada serie: el tiempo con la página cerrada NO tiene datos. */
      start: function (now) {
        now = now === undefined ? nowFn() : now; lastNow = now; sessionStart = now; stats.lastFlush = now;
        var op = opened ? Promise.resolve() : backend.open().then(function (r) {        // se abre una sola vez aunque start() se repita
          opened = true; persist = r && r.ok ? { mode: backend.persistent ? 'persistent' : 'memory', error: '' } : { mode: 'memory', error: (r && r.error) || 'sin persistencia' };
          if (!(r && r.ok)) { backend = MemoryBackend(); return backend.open(); }
        });
        return op.then(function () {
          return Promise.all(order.map(function (t) { return backend.loadSeries(t, now - cfg.maxAgeMs, cfg.maxPerSeries).then(function (a) {
            a.sort(function (x, y) { return x[0] - y[0]; });
            var s = series[t]; s.a = a.concat(s.a.filter(function (p) { return !a.length || p[0] > a[a.length - 1][0]; })); trimMem(s);
            if (writer && s.a.length && now - s.a[s.a.length - 1][0] > s.iv * 3 && s.a[s.a.length - 1][2] !== QC.GAP) {   // hubo tiempo sin adquisición
              var g = [Math.max(now - 1, s.a[s.a.length - 1][0] + 1), null, QC.GAP]; s.a.push(g); buf.push({ tag: t, t: g[0], v: null, q: QC.GAP }); stats.gaps++;
            }
            if (s.a.length) { var l = s.a[s.a.length - 1]; s.lastT = l[0]; s.lastQ = l[2]; s.lastV = l[1]; s.lastStore = l[0]; s.lastM = null; s.lastStoreM = null; }
          }); }));
        }).then(function () { enforceMem(); needPrune = true; }).then(function () { return backend.loadEvents(cfg.maxEvents); }).then(function (evs) { started = true; stats.loadedEvents = evs.length; notify(); return { persist: persist, events: evs }; });
      },
      /* Toma una muestra de cada serie a partir de {tagId:{value,quality}}. */
      sample: function (ev, now, m) {
        if (!started || !writer) return 0; now = isNum(now) ? Math.max(now, lastNow) : lastNow; lastNow = now; var n = 0, mm = monoOf(now, m);
        order.forEach(function (t) {
          var s = series[t], e = ev && ev[t]; if (s.lastM !== null && mm - s.lastM < s.iv) return;
          var q = e ? qcode(e.quality) : QC.UNAVAILABLE, v = q === QC.GOOD && e && isNum(e.value) ? e.value : null; if (q === QC.GOOD && v === null) q = QC.BAD;
          if (s.lastM !== null && Math.max(now - s.lastT, mm - s.lastM) > Math.max(s.iv * 3, 3000) && s.lastQ !== QC.GAP) {        // la página estuvo suspendida (pestaña en segundo plano, equipo dormido…)
            var g = [Math.max(now - 1, s.a.length ? s.a[s.a.length - 1][0] + 1 : 0), null, QC.GAP]; s.a.push(g); buf.push({ tag: t, t: g[0], v: null, q: QC.GAP }); stats.gaps++; s.lastQ = QC.GAP; s.lastStoreM = null;
          }
          s.lastT = now; s.lastM = mm;
          var store = s.lastStoreM === null || q !== s.lastQ || (q === QC.GOOD && (Math.abs(v - s.lastV) >= s.db && (s.db > 0 || v !== s.lastV))) || mm - s.lastStoreM >= s.hb;
          if (!store) return;
          var st = s.a.length && now <= s.a[s.a.length - 1][0] ? s.a[s.a.length - 1][0] + 1 : now;      // las claves (serie, t) son únicas y crecientes
          s.a.push([st, v, q]); buf.push({ tag: t, t: st, v: v, q: q }); s.lastV = v; s.lastQ = q; s.lastStore = st; s.lastStoreM = mm; stats.samples++; n++; trimMem(s);
        });
        if (n && total() > cfg.maxTotal) enforceMem();
        if (buf.length > LIM.BUF) { var ex = buf.length - LIM.BUF; buf.splice(0, ex); dropped += ex; stats.lastError = 'búfer de escritura lleno: se descartaron ' + ex + ' muestras del respaldo (siguen en memoria)'; }
        return n;
      },
      logEvent: function (e) { if (!writer) return; evBuf.push(JSON.parse(JSON.stringify(e))); if (evBuf.length > LIM.BUF) evBuf.splice(0, evBuf.length - LIM.BUF); },
      /* Escritura agrupada. Debe llamarse periódicamente (flushMs). */
      flush: function (force) {
        if (flushing) return flushing.then(function () { return api.flush(force); }); if ((!buf.length && !evBuf.length) || !writer) return Promise.resolve(0);
        if (!force && buf.length < cfg.flushN && lastNow - stats.lastFlush < cfg.flushMs) return Promise.resolve(0);
        var sb = buf, eb = evBuf; buf = []; evBuf = [];
        flushing = backend.append(sb, eb).then(function () { stats.written += sb.length; stats.flushes++; stats.lastFlush = lastNow; stats.lastError = ''; stats.quota = false; return sb.length; }, function (err) {
          if (err && err.name === 'FenceLostError') { stats.discarded = (stats.discarded || 0) + sb.length + eb.length; stats.lastError = 'se perdió la propiedad de escritura: lo pendiente se descartó (otra pestaña es la escritora)'; return 0; }
          var quota = err && (err.name === 'QuotaExceededError' || /quota/i.test(err.message || ''));
          stats.lastError = quota ? 'cuota de almacenamiento llena: se poda el historial más antiguo' : 'error de escritura: ' + (err && err.message); stats.quota = !!quota;
          buf = sb.concat(buf).slice(-LIM.BUF); evBuf = eb.concat(evBuf).slice(-LIM.BUF);       // se reintenta; el búfer está acotado
          if (quota) { cfg.maxPerSeries = Math.max(100, Math.floor(cfg.maxPerSeries * 0.75)); return api.prune(true).then(function () { return 0; }); }
          return 0;
        }).then(function (n) { flushing = null; return n; }, function () { flushing = null; return 0; });
        return flushing;
      },
      prune: function (aggressive) {
        var cutoff = lastNow - cfg.maxAgeMs; enforceMem(); needPrune = false;
        var per = Math.min(aggressive ? Math.floor(cfg.maxPerSeries * 0.6) : cfg.maxPerSeries, capNow, pendCap); pendCap = Infinity;
        var orphans = backend.listTags ? backend.listTags().then(function (tags) { return Promise.all(tags.filter(function (t) { return !series[t]; }).map(function (t) { return backend.dropTag(t); })); }) : Promise.resolve([]);
        return orphans.then(function () { return Promise.all(order.map(function (t) { return backend.prune(t, cutoff, per); })); }).then(function (r) { var n = r.reduce(function (a, b) { return a + (b || 0); }, 0); stats.pruned += n; return backend.pruneEvents(cfg.maxEvents); })
          .catch(function (e) { stats.lastError = 'error de poda: ' + (e && e.message); });
      },
      /* Para pestañas lectoras: vuelve a leer del respaldo */
      reload: function (now) {
        now = now === undefined ? nowFn() : now; lastNow = Math.max(lastNow, now);
        return Promise.all(order.map(function (t) { return backend.loadSeries(t, now - cfg.maxAgeMs, cfg.maxPerSeries).then(function (a) { a.sort(function (x, y) { return x[0] - y[0]; }); series[t].a = a; }); })).then(function () { enforceMem(); notify(); });
      },
      /* Consulta: muestras de una serie en [t0,t1], decimadas a ≤ ~4·buckets puntos */
      query: function (tag, t0, t1, buckets) { var s = series[tag]; if (!s) return []; return decimate(s.a, t0, t1, buckets || 600); },
      raw: function (tag, t0, t1) { var s = series[tag]; if (!s) return []; return s.a.filter(function (p) { return (t0 === undefined || p[0] >= t0) && (t1 === undefined || p[0] <= t1); }); },
      valueAt: function (tag, t) { var s = series[tag]; return s ? valueAt(s.a, t) : null; },
      range: function (tag) { var s = series[tag]; if (!s || !s.a.length) return null; return { t0: s.a[0][0], t1: s.a[s.a.length - 1][0], n: s.a.length }; },
      stats: function () {
        var n = total(); return { persist: persist.mode, persistError: persist.error, role: stats.role === 'single' ? (writer ? 'writer' : 'reader') : stats.role, series: order.length, samplesInMemory: n, estimatedBytes: n * LIM.BYTES_PER_SAMPLE,
          sampledThisSession: stats.samples, written: stats.written, pendingWrite: buf.length, flushes: stats.flushes, droppedMemory: dropped, pruned: stats.pruned, gaps: stats.gaps, clockJumps: stats.clockJumps, clockSkewMs: stats.clockSkewMs, quotaFull: stats.quota, lastError: stats.lastError,
          sessionStart: sessionStart, cfg: JSON.parse(JSON.stringify(cfg)), acquisition: 'navegador (solo con la página abierta)' };
      },
      clear: function () { order.forEach(function (t) { var s = series[t]; s.a = []; s.lastT = 0; s.lastStore = 0; s.lastQ = -1; s.lastV = null; }); buf = []; evBuf = []; return backend.clear().then(notify); },
      backend: function () { return backend; },
      persistState: function () { return persist; }
    };
    return api;
  }

  return { QC: QC, QN: QN, LIM: LIM, DEF: DEF, MemoryBackend: MemoryBackend, IdbBackend: IdbBackend, fenceErr: fenceErr, createHistorian: createHistorian, decimate: decimate, valueAt: valueAt,
           seriesCsv: seriesCsv, wideCsv: wideCsv, eventsCsv: eventsCsv, csvText: csvText, iso: iso };
}));
