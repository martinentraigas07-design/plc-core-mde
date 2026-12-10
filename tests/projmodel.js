/* Modelo del servidor de proyectos del firmware (reglas de ruta/relleno/CRC de scada_proj_http.cpp) para pruebas de cliente en Node y en navegador. NO es el firmware: el firmware real se prueba en tests/hostino/t_proj.cpp. */
(function (root, factory) { if (typeof module !== 'undefined' && module.exports) module.exports = factory(require('../js/scada/scada_proj.js')); else root.ProjModel = factory(root.ScadaProj); }(typeof self !== 'undefined' ? self : this, function (P) {
'use strict';
const enc = s => new TextEncoder().encode(s);
const cat = parts => { let n = 0; parts.forEach(p => n += p.length); const o = new Uint8Array(n); let k = 0; parts.forEach(p => { o.set(p, k); k += p.length; }); return o; };
function server(o) {
  o = o || {}; const S = { ver: 0, act: null, prev: null, tok: 0, sess: null, log: [], editing: false, fail: o.fail || {} };
  const J = (code, j, h) => ({ status: code, headers: { get: k => (h || {})[k] ?? null }, arrayBuffer: async () => (j instanceof Uint8Array ? j : enc(JSON.stringify(j))).buffer.slice(0) });
  const R = (res, ex) => J({ ok: 200, duplicate: 200, bad_crc: 400, bad_args: 400, not_editing: 401, conflict: 409, busy: 409, bad_seq: 409, no_space: 507, io_error: 500, no_project: 404, no_previous: 404, hash_mismatch: 400, incomplete: 400, too_big: 413 }[res] || 500, Object.assign({ ok: res === 'ok' || res === 'duplicate' ? 1 : 0, res }, ex || {}));
  async function f(url, init) {
    init = init || {}; const m = init.method || 'GET', seg = url.replace('/api/v1/proj/', '').split('/'); S.log.push({ m, url, h: init.headers, len: init.body ? init.body.length : 0 });
    if (S.fail.net && /chunk/.test(url) && S.fail.net-- > 0) throw new Error('net');
    if (m === 'POST' && (!init.headers || init.headers['X-PLC-Action'] !== '1')) return J(405, { ok: 0 });
    const op = seg[0]; for (const s of seg.slice(1)) if (!/^[A-Za-z0-9_.-]+$/.test(s)) return R('bad_args');
    if (m === 'GET') {
      if (op === 'info') { const d = a => a ? { ver: a.ver, len: a.bytes.length, crc: P.crc32(a.bytes), ts: a.ts || 1.7e12, name: a.name || 'proyecto' } : null; return J(200, { ok: 1, enabled: 1, editing: S.tok ? 1 : 0, busy: S.sess ? 1 : 0, active: d(S.act), prev: d(S.prev), max: 196608, chunk: 4096, free: 900000, reserve: 32768, pin: 0 }); }
      if (op === 'get' || op === 'getprev') { const a = op === 'get' ? S.act : S.prev; if (!a) return R(op === 'get' ? 'no_project' : 'no_previous'); return J(200, a.bytes, { 'X-Proj-Ver': String(a.ver), 'X-Proj-Crc': String(S.fail.badHdr ? 1 : P.crc32(a.bytes)), 'X-Proj-Len': String(a.bytes.length) }); }
      if (op === 'verify') return J(200, { ok: 1, active: S.act ? 'ok' : 'none', prev: S.prev ? 'ok' : 'none' });
    }
    if (op === 'edit') { S.tok = 777; return R('ok', { tok: 777, lease_ms: 120000 }); }
    if (+seg[1] !== S.tok) return R('not_editing');
    if (op === 'renew') return R('ok'); if (op === 'lock') { S.tok = 0; return R('ok'); }
    if (op === 'begin') {
      const [, , len, crc, base, force, ts, name] = seg; if (S.sess) return R('busy'); if (!force || force === '0') { if (+base !== S.ver) return R('conflict', { cur: S.ver }); }
      S.sess = { len: +len, crc: +crc, got: [], next: 0, name, ver: S.ver + 1 }; return R('ok', { sid: 5, ver: S.sess.ver, chunk: 4096 });
    }
    if (op === 'chunk') {
      const [, , sid, seq, crc, len] = seg; const b = init.body; if (!S.sess) return R('no_session');
      if (b.length % 1436 !== 0 || Math.ceil(+len / 1436) * 1436 !== b.length) return R('bad_args');
      if (+seq < S.sess.next) return R('ok', {});
      if (+seq !== S.sess.next) return R('bad_seq'); const piece = b.subarray(0, +len);
      if (S.fail.corrupt && S.fail.corrupt-- > 0) return R('bad_crc'); if (S.fail.io && S.fail.io-- > 0) return R('io_error'); if (S.fail.full) return R('no_space');
      if (P.crc32(piece) !== +crc) return R('bad_crc'); S.sess.got.push(piece); S.sess.next++; return R('ok', { next: S.sess.next });
    }
    if (op === 'commit') { const s = S.sess; if (!s) return R('no_session'); const all = cat(s.got); if (all.length !== s.len) return R('incomplete'); if (P.crc32(all) !== s.crc) { S.sess = null; return R('hash_mismatch'); } S.prev = S.act; S.act = { ver: s.ver, bytes: all, name: s.name, ts: 1.7e12 }; S.ver = s.ver; S.sess = null; return R('ok', { ver: S.ver }); }
    if (op === 'cancel') { S.sess = null; return R('ok'); }
    if (op === 'restore') { if (!S.prev) return R('no_previous'); if (seg[3] === '0' && +seg[2] !== S.ver) return R('conflict', { cur: S.ver }); const a = S.act; S.act = { ver: S.ver + 1, bytes: S.prev.bytes }; S.prev = a; S.ver++; return R('ok', { ver: S.ver }); }
    return J(404, { ok: 0 });
  }
  return { f, S };
}

return { server };
}));
