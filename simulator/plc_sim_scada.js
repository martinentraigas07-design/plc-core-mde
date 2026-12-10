// =============================================================
// plc_sim_scada.js — Canal SCADA del simulador (E9.1)
// Espejo EXACTO de firmware/scada_cmd.cpp + scada_api.cpp (mismos códigos,
// mismos nombres de resultado, mismas reglas de concesión y TTL).
// Contrato HTTP: /api/v1/{snapshot,info,arm,renew,disarm,cmd,set}
// Solo para el SIMULADOR: build_web.js lo quita del ESP32 (allí lo implementa el firmware).
// =============================================================
const ScadaSim = (function () {
  'use strict';
  const CFG = { PIN: '0000', VCMD_COUNT: 16, VSET_COUNT: 8, COMMANDS_ENABLED: false,   /* E9.1-B: igual que el firmware, la operación remota arranca DESHABILITADA */ LEASE_MS: 10000, TTL_MIN: 100, TTL_MAX: 10000,
                PIN_MAX_FAILS: 5, PIN_LOCK_MS: 30000, API_VERSION: 1 };
  const SC = { OK: 0, DUP: 1, BAD_ARGS: -1, NOT_ARMED: -2, BAD_TOKEN: -3, BAD_PIN: -4, STOPPED: -5, LOCKED: -6, RANGE: -7, DISABLED: -8 };
  // Límites por registro: espejo de SCADA_VSET_LIMITS (scada_config.h)
  const VLIM = Array.from({ length: 8 }, () => [-32768, 32767]);
  const NAMES = { 0: 'accepted', 1: 'duplicate', '-1': 'bad_args', '-2': 'not_armed', '-3': 'bad_token',
                  '-4': 'bad_pin', '-5': 'plc_stopped', '-6': 'locked', '-7': 'out_of_range', '-8': 'disabled' };
  let vset, bits, expiry, armed, armUntil, token, recent, pinFails, locked, lockUntil, seq;
  const clampV = (i, v) => Math.min(VLIM[i][1], Math.max(VLIM[i][0], v));
  function init() {
    vset = new Array(CFG.VSET_COUNT).fill(0).map((v, i) => clampV(i, 0));
    bits = new Array(CFG.VCMD_COUNT).fill(0); expiry = new Array(CFG.VCMD_COUNT).fill(0);
    armed = false; armUntil = 0; token = 0; recent = []; pinFails = 0; locked = false; lockUntil = 0; seq = 0;
  }
  init();
  const reached = (now, t) => (now - t) >= 0;
  const nowMs = () => Math.floor(typeof performance !== 'undefined' ? performance.now() : Date.now());
  const isRun = () => (typeof SimState !== 'undefined') && SimState.plcMode === PLC_MODE.RUN;

  function clearAll() { for (let i = 0; i < CFG.VCMD_COUNT; i++) { bits[i] = 0; expiry[i] = 0; } }
  // E9.1-C: igual que scadaCmdEndSession() del firmware: STOP/reload cierran la sesión (token, lease, ids) además de limpiar VCMD
  function endSession() { armed = false; token = 0; recent = []; clearAll(); }
  function read(i) { return i >= 0 && i < CFG.VCMD_COUNT && bits[i] !== 0; }
  function tick(now) {
    now = Math.floor(now);
    if (armed && reached(now, armUntil)) { armed = false; token = 0; clearAll(); return; }
    for (let i = 0; i < CFG.VCMD_COUNT; i++)
      if (bits[i] && expiry[i] !== 0 && reached(now, expiry[i])) { bits[i] = 0; expiry[i] = 0; }
  }
  const isArmed = (now) => armed && !reached(now, armUntil);
  const leaseLeft = (now) => isArmed(now) ? (armUntil - now) : 0;
  function newToken() { let t = 0; while (t === 0) t = (Math.floor(Math.random() * 0xFFFFFFFF) + 1) >>> 0; return t; }

  function arm(pin, now) {
    if (!CFG.COMMANDS_ENABLED) return { r: SC.DISABLED };
    if (locked) { if (!reached(now, lockUntil)) return { r: SC.LOCKED }; locked = false; pinFails = 0; }
    if ((pin || '') !== CFG.PIN) {
      if (++pinFails >= CFG.PIN_MAX_FAILS) { locked = true; lockUntil = now + CFG.PIN_LOCK_MS; }
      return { r: SC.BAD_PIN };
    }
    pinFails = 0;
    if (!isRun()) return { r: SC.STOPPED };
    clearAll(); token = newToken(); armUntil = now + CFG.LEASE_MS; armed = true; recent = [];
    return { r: SC.OK, tok: token };
  }
  function renew(tok, now) {
    if (!isArmed(now)) return SC.NOT_ARMED;
    if (!tok || tok !== token) return SC.BAD_TOKEN;
    if (!isRun()) return SC.STOPPED;
    armUntil = now + CFG.LEASE_MS; return SC.OK;
  }
  function disarm(tok) {
    if (!armed) return SC.NOT_ARMED;
    if (!tok || tok !== token) return SC.BAD_TOKEN;
    armed = false; token = 0; clearAll(); return SC.OK;
  }
  function set(tok, id, idx, val, ttl, now) {
    if (!Number.isInteger(idx) || idx < 0 || idx >= CFG.VCMD_COUNT || (val !== 0 && val !== 1)) return SC.BAD_ARGS;
    if (!Number.isInteger(ttl) || ttl < 0 || (ttl !== 0 && (ttl < CFG.TTL_MIN || ttl > CFG.TTL_MAX))) return SC.BAD_ARGS;
    if (!CFG.COMMANDS_ENABLED) return SC.DISABLED;
    if (!isArmed(now)) return SC.NOT_ARMED;
    if (!tok || tok !== token) return SC.BAD_TOKEN;
    if (!isRun()) return SC.STOPPED;
    if (recent.indexOf(id) >= 0) return SC.DUP;
    recent.push(id); if (recent.length > 8) recent.shift();
    expiry[idx] = (val && ttl) ? (now + ttl) : 0; if (val && ttl && expiry[idx] === 0) expiry[idx] = 1;
    bits[idx] = val; armUntil = now + CFG.LEASE_MS; return SC.OK;
  }
  function setV(tok, id, idx, val, now) {
    if (!Number.isInteger(idx) || idx < 0 || idx >= CFG.VSET_COUNT) return SC.BAD_ARGS;
    if (!CFG.COMMANDS_ENABLED) return SC.DISABLED;
    if (!isArmed(now)) return SC.NOT_ARMED;
    if (!tok || tok !== token) return SC.BAD_TOKEN;
    if (!isRun()) return SC.STOPPED;
    if (recent.indexOf(id) >= 0) return SC.DUP;
    if (val < VLIM[idx][0] || val > VLIM[idx][1]) return SC.RANGE;     // un rechazo no consume el id
    recent.push(id); if (recent.length > 8) recent.shift();
    vset[idx] = val; armUntil = now + CFG.LEASE_MS; return SC.OK;
  }
  const readV = (i) => (i >= 0 && i < CFG.VSET_COUNT) ? vset[i] : 0;
  const resetV = () => { vset = new Array(CFG.VSET_COUNT).fill(0).map((v, i) => clampV(i, 0)); };
  const httpFor = (r) => r === SC.OK || r === SC.DUP ? 200 : (r === SC.BAD_ARGS || r === SC.RANGE) ? 400 :
    (r === SC.BAD_PIN || r === SC.BAD_TOKEN || r === SC.DISABLED) ? 403 : r === SC.LOCKED ? 429 : 409;
  const parse = (body) => { try { if (!body || String(body).length > 240) return null;
    const d = typeof body === 'string' ? JSON.parse(body) : body; return d && typeof d === 'object' ? d : null; } catch (e) { return null; } };
  const rep = (http, res, ok, extra) => ({ http, body: Object.assign({ ok, res }, extra || {}) });
  const uint = (v) => Number.isInteger(v) && v >= 0 ? v : 0;

  function apiArm(body, now) {
    const d = parse(body); if (!d) return rep(400, 'bad_json', 0);
    const a = arm(typeof d.pin === 'string' ? d.pin : '', now);
    return a.r === SC.OK ? rep(200, 'armed', 1, { tok: a.tok, lease: CFG.LEASE_MS }) : rep(httpFor(a.r), NAMES[a.r], 0);
  }
  function apiRenew(body, now) {
    const d = parse(body); if (!d) return rep(400, 'bad_json', 0);
    const r = renew(uint(d.tok), now);
    return r === SC.OK ? rep(200, 'renewed', 1, { lease: leaseLeft(now) }) : rep(httpFor(r), NAMES[r], 0);
  }
  function apiDisarm(body, now) {
    const d = parse(body); if (!d) return rep(400, 'bad_json', 0);
    const r = disarm(uint(d.tok));
    return r === SC.OK ? rep(200, 'disarmed', 1) : rep(httpFor(r), NAMES[r], 0);
  }
  function apiCmd(body, now) {
    const d = parse(body); if (!d) return rep(400, 'bad_json', 0);
    if (!Number.isInteger(d.idx) || !Number.isInteger(d.val) || !Number.isInteger(d.id) || d.id < 0) return rep(400, 'bad_args', 0);
    const r = set(uint(d.tok), d.id, d.idx, d.val, d.ttl === undefined ? 0 : d.ttl, now);
    return rep(httpFor(r), NAMES[r], (r === SC.OK || r === SC.DUP) ? 1 : 0, { id: d.id, idx: d.idx });
  }
  function apiSet(body, now) {
    const d = parse(body); if (!d) return rep(400, 'bad_json', 0);
    if (!Number.isInteger(d.idx) || !Number.isInteger(d.val) || !Number.isInteger(d.id) || d.id < 0) return rep(400, 'bad_args', 0);
    if (d.val < -2147483647 || d.val > 2147483647) return rep(400, 'bad_args', 0);
    const r = setV(uint(d.tok), d.id, d.idx, d.val, now);
    return rep(httpFor(r), NAMES[r], (r === SC.OK || r === SC.DUP) ? 1 : 0, { id: d.id, idx: d.idx, val: d.val });
  }
  function snapshot(now) {
    const S = SimState; const out = [false, false, false, false];
    for (const n of S.nodes) { if (/^output[1-4]$/.test(n.name)) out[parseInt(n.name.slice(6), 10) - 1] = !!n.state; }   /* E9.5-D: el índice sale del NOMBRE del nodo (output1..4); outIdx es solo del PWM y vale 0 en los nodos output, lo que reportaba Y2..Y4 como Y1 */
    const nodes = []; for (let i = 0; i < S.nodeCount && nodes.length < 64; i++) { const n = S.nodes[i]; nodes.push([n.id, n.state ? 1 : 0, n.intValue | 0]); }
    return { v: CFG.API_VERSION, seq: ++seq, up: Math.floor(now), run: S.plcMode === PLC_MODE.RUN ? 1 : 0,
      scan: S.scanCount, in: S.inputs.map(v => v ? 1 : 0), ai: S.analog.slice(), out: out.map(v => v ? 1 : 0),
      vc: bits.map(v => v ? 1 : 0), vs: vset.slice(), arm: isArmed(now) ? 1 : 0, lease: leaseLeft(now), n: nodes, trunc: 0 };
  }
  function info() {
    return { api: CFG.API_VERSION, fw: 'simulator', embedded: 0, cmd_enabled: CFG.COMMANDS_ENABLED ? 1 : 0, io: { in: 2, ai: 1, out: 4, vc: CFG.VCMD_COUNT, vs: CFG.VSET_COUNT },
      lease_ms: CFG.LEASE_MS, ttl_min: CFG.TTL_MIN, ttl_max: CFG.TTL_MAX, max_nodes: 64, vs_lim: VLIM.map(l => l.slice()) };
  }
  return { CFG, SC, NAMES, init, read, readV, resetV, setV, tick, clearAll, endSession, arm, renew, disarm, set, apiArm, apiRenew, apiDisarm, apiCmd, apiSet,
           snapshot, info, nowMs, bits: () => bits.slice(), __tok: () => token /* solo pruebas */ };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = ScadaSim;
