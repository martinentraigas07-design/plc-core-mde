'use strict';
// E9.1 — núcleo SCADA: TAGs, escalado, calidad, enlace (polling) y comandante. Determinista (reloj falso).
const path = require('path');
const R = process.env.REPO || path.resolve(__dirname, '..');
const Core = require(path.join(R, 'js/scada/scada_core.js'));
const Link = require(path.join(R, 'js/scada/scada_link.js'));
const SApi = require(path.join(R, 'js/scada/scada_api.js'));
let pass = 0, fail = 0;
const check = (n, ok, d) => { if (ok) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d ? '  -> ' + d : '')); } };
const throws = (f) => { try { f(); return null; } catch (e) { return e.message; } };

// ── reloj/temporizadores falsos ──
function Clock() {
  let t = 1000, id = 0, q = [];
  return {
    now: () => t,
    setTimeout: (f, ms) => { const h = ++id; q.push({ h, at: t + ms, f }); return h; },
    clearTimeout: (h) => { q = q.filter(x => x.h !== h); },
    // avanza el tiempo ejecutando temporizadores y vaciando microtareas entre cada uno
    async advance(ms) { const end = t + ms; for (;;) { await flush(); q.sort((a, b) => a.at - b.at || a.h - b.h); if (!q.length || q[0].at > end) break; const x = q.shift(); t = Math.max(t, x.at); x.f(); } t = end; await flush(); },
    pending: () => q.length
  };
}
const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };

(async () => {
  const INFO = { io: { in: 2, out: 4, ai: 1, vc: 8 } };
  // ── 1. Escalado y calidad ──
  const ai = { type: 'REAL', raw: { min: 0, max: 4095 }, eng: { min: 0, max: 100 }, unit: '%' };
  check('escala 0..4095 -> 0..100', Math.abs(Core.scale(2047.5, ai).value - 50) < 1e-9);
  check('escala configurable 819..4095 -> 4..20 mA', Math.abs(Core.scale(819, { type: 'REAL', raw: { min: 819, max: 4095 }, eng: { min: 4, max: 20 } }).value - 4) < 1e-9);
  check('lectura fuera de rango => UNCERTAIN', Core.scale(5000, ai).quality === 'UNCERTAIN');
  check('raw.min==raw.max => BAD y valor null', (r => r.quality === 'BAD' && r.value === null)(Core.scale(10, { type: 'REAL', raw: { min: 5, max: 5 }, eng: { min: 0, max: 1 } })));
  check('INT redondea', Core.scale(2047.5, { type: 'INT', raw: { min: 0, max: 4095 }, eng: { min: 0, max: 100 } }).value === 50);
  check('fmt con unidad y decimales', Core.fmt(12.345, { type: 'REAL', unit: 'bar', dec: 1 }) === '12.3 bar');
  check('fmt de valor desconocido es "—"', Core.fmt(null, { type: 'REAL' }) === '—');

  // ── 2. Registro ──
  const reg = Core.createRegistry({ info: INFO });
  const tIn = reg.add({ name: 'Sensor1', ref: 'DI:0', type: 'BOOL' });
  const tAi = reg.add(Object.assign({ name: 'Nivel', ref: 'AI:0' }, ai));
  const tCmd = reg.add({ name: 'Marcha', ref: 'VC:0', type: 'BOOL', perm: 'RW', cmd: { mode: 'latched' } });
  check('ids estables T0001..', tIn === 'T0001' && tAi === 'T0002' && tCmd === 'T0003', [tIn, tAi, tCmd]);
  check('renombrar conserva el id', reg.rename(tAi, 'Nivel_tanque').id === tAi && reg.get(tAi).name === 'Nivel_tanque');
  check('el id es inmutable', /inmutable/.test(throws(() => reg.update(tAi, { id: 'T9999' })) || ''));
  check('nombre duplicado rechazado', /duplicado/.test(throws(() => reg.add({ name: 'Sensor1', ref: 'DI:1', type: 'BOOL' })) || ''));
  check('nombre inválido rechazado', throws(() => reg.add({ name: '1abc', ref: 'DI:1', type: 'BOOL' })) !== null);
  check('referencia inexistente (DI:2) rechazada', /no existe/.test(throws(() => reg.add({ name: 'X', ref: 'DI:2', type: 'BOOL' })) || ''));
  check('solo VC admite RW', /VC/.test(throws(() => reg.add({ name: 'Y', ref: 'DO:0', type: 'BOOL', perm: 'RW' })) || ''));
  check('TTL fuera de rango rechazado', /ttl/.test(throws(() => reg.add({ name: 'Z', ref: 'VC:1', type: 'BOOL', perm: 'RW', cmd: { mode: 'momentary', ttl: 50 } })) || ''));
  check('raw sin eng rechazado', throws(() => reg.add({ name: 'W', ref: 'AI:0', type: 'REAL', raw: { min: 0, max: 1 } })) !== null);
  check('BOOL con escalado rechazado', throws(() => reg.add({ name: 'V', ref: 'DI:0', type: 'BOOL', raw: { min: 0, max: 1 }, eng: { min: 0, max: 1 } })) !== null);
  check('clave __proto__ rechazada', throws(() => reg.add(JSON.parse('{"name":"P","ref":"DI:0","type":"BOOL","__proto__x":1,"constructor":1}'))) !== null);
  check('límite de TAGs', (() => { const r = Core.createRegistry({}); for (let i = 0; i < Core.MAX_TAGS; i++) r.add({ name: 'T_' + i, ref: 'DI:0', type: 'BOOL' }); return /máximo/.test(throws(() => r.add({ name: 'extra', ref: 'DI:0', type: 'BOOL' })) || ''); })());
  // round-trip y carga transaccional
  const js = JSON.parse(JSON.stringify(reg.toJSON()));
  const reg2 = Core.createRegistry({ info: INFO }); reg2.load(js);
  check('toJSON/load conserva TAGs e ids', reg2.count() === 3 && reg2.get('T0002').name === 'Nivel_tanque');
  check('tras cargar, nuevo id no colisiona', reg2.add({ name: 'N4', ref: 'DI:1', type: 'BOOL' }) === 'T0004');
  const bad = JSON.parse(JSON.stringify(js)); bad.tags.push({ id: 'T0009', name: 'Sensor1', ref: 'DI:0', type: 'BOOL' });
  const reg3 = Core.createRegistry({ info: INFO }); reg3.add({ name: 'previo', ref: 'DI:0', type: 'BOOL' });
  check('carga inválida es todo-o-nada', throws(() => reg3.load(bad)) !== null && reg3.count() === 1 && reg3.byName('previo'));
  check('versión desconocida rechazada', throws(() => reg3.load({ version: 2, tags: [] })) !== null);
  check('validateAll detecta TAG que ya no existe', reg.validateAll({ io: { in: 2, out: 4, ai: 1, vc: 0 } }).map(x => x.name).join() === 'Marcha');

  // ── 3. Evaluación: nunca 0 para lo desconocido ──
  const snap = { run: 1, scan: 10, in: [1, 0], ai: [2048], out: [0, 0, 0, 0], vc: [1, 0, 0, 0, 0, 0, 0, 0], n: [] };
  const lk = (state, extra) => Object.assign({ state, ageMs: 0, lastGoodAt: 1, scanFrozen: false }, extra || {});
  let ev = reg.evaluate(snap, lk('ok'));
  check('evalúa BOOL y escalado', ev[tIn].value === true && ev[tIn].quality === 'GOOD' && Math.abs(ev[tAi].value - 50.01) < 0.02, JSON.stringify(ev[tAi]));
  check('comando leído de vuelta', ev[tCmd].value === true);
  ev = reg.evaluate(null, lk('init'));
  check('sin datos: UNAVAILABLE y value null (no 0)', Object.values(ev).every(e => e.quality === 'UNAVAILABLE' && e.value === null && e.text === '—'));
  ev = reg.evaluate(snap, lk('lost'));
  check('enlace perdido: UNAVAILABLE', Object.values(ev).every(e => e.quality === 'UNAVAILABLE' && e.value === null));
  ev = reg.evaluate(snap, lk('stale'));
  check('dato viejo: STALE conservando el último valor', ev[tIn].quality === 'STALE' && ev[tIn].value === true);
  ev = reg.evaluate(snap, lk('ok', { scanFrozen: true }));
  check('scan congelado: UNCERTAIN (no GOOD)', ev[tIn].quality === 'UNCERTAIN');
  ev = reg.evaluate({ run: 1, scan: 1, in: [1], ai: [], out: [], vc: [] }, lk('ok'));
  check('campo ausente en el snapshot: UNAVAILABLE', ev[tAi].quality === 'UNAVAILABLE' && ev[tAi].value === null && ev[tIn].quality === 'GOOD');
  const regN = Core.createRegistry({ info: INFO }); const tn = regN.add({ name: 'Nodo', ref: 'ND:5', type: 'BOOL' });
  check('nodo en STOP: UNCERTAIN', regN.evaluate({ run: 0, n: [[5, 1, 0]] }, lk('ok'))[tn].quality === 'UNCERTAIN');
  check('nodo en RUN: GOOD', regN.evaluate({ run: 1, n: [[5, 1, 0]] }, lk('ok'))[tn].quality === 'GOOD');
  check('nodo inexistente: UNAVAILABLE', regN.evaluate({ run: 1, n: [[6, 1, 0]] }, lk('ok'))[tn].quality === 'UNAVAILABLE');

  // ── 4. Enlace ──
  let C = Clock(), calls = 0, inflightMax = 0, inflight = 0, mode = 'ok', scan = 0;
  const reqFn = () => { calls++; inflight++; inflightMax = Math.max(inflightMax, inflight);
    if (mode === 'ok') return new Promise(r => C.setTimeout(() => { inflight--; r({ v: 1, seq: calls, run: 1, scan: ++scan, vc: [0] }); }, 20));
    if (mode === 'hang') return new Promise(() => {});
    if (mode === 'fail') { inflight--; return Promise.reject(new Error('net')); }
    if (mode === 'frozen') return new Promise(r => C.setTimeout(() => { inflight--; r({ v: 1, seq: calls, run: 1, scan: 7, vc: [0] }); }, 20));
    if (mode === 'array') { inflight--; return Promise.resolve([1, 2]); } };
  let link = Link.createLink({ request: reqFn, now: C.now, setTimeout: C.setTimeout, clearTimeout: C.clearTimeout, intervalMs: 500, timeoutMs: 1000, staleMs: 3000, lostAfter: 3, backoffMax: 4000, frozenPolls: 4 });
  check('estado inicial "init"', link.status().state === 'init');
  link.start(); await C.advance(100);
  check('primera respuesta => ok', link.status().state === 'ok' && link.snapshot().run === 1);
  await C.advance(5000);
  check('nunca hay dos peticiones en vuelo', inflightMax === 1, inflightMax);
  check('cadencia ~ cada 520 ms', calls >= 9 && calls <= 11, calls);
  mode = 'hang'; await C.advance(1200);
  check('petición colgada: timeout => cuenta fallo', link.status().fails >= 1);
  await C.advance(3500);
  check('sin respuestas: pasa a stale/lost, no queda "ok"', ['stale', 'lost'].indexOf(link.status().state) >= 0, link.status().state);
  await C.advance(20000);
  check('tras varios fallos: lost', link.status().state === 'lost');
  const before = calls; await C.advance(30000);
  check('backoff limita la cadencia (≤ 1 intento/1 s con tope 4 s)', calls - before <= 12, calls - before);
  mode = 'ok'; await C.advance(9000);
  check('recuperación: vuelve a ok y fails=0', link.status().state === 'ok' && link.status().fails === 0, JSON.stringify(link.status()));
  mode = 'array'; const fb = link.status().fails; await C.advance(1200);
  check('respuesta no-objeto cuenta como fallo', link.status().fails > fb);
  mode = 'ok'; await C.advance(9000);
  mode = 'frozen'; await C.advance(4000);
  check('scan sin avanzar => scanFrozen', link.status().scanFrozen === true);
  mode = 'ok'; await C.advance(1500);
  check('scan que avanza limpia scanFrozen', link.status().scanFrozen === false);
  let n = 0; const un = link.onUpdate(() => { n++; }); await C.advance(1500); un(); const n1 = n; await C.advance(1500);
  check('onUpdate y baja de oyente', n >= 2 && n === n1, [n, n1]);
  link.onUpdate(() => { throw new Error('oyente roto'); }); await C.advance(1500);
  check('un oyente que falla no frena el enlace', link.status().state === 'ok');
  link.stop(); const c2 = calls; await C.advance(5000);
  check('stop detiene el polling', calls === c2);

  // ── 5. Comandante con API simulada ──
  C = Clock();
  const rl = Core.createRegistry({ info: INFO });
  const ID = rl.add({ name: 'Marcha', ref: 'VC:0', type: 'BOOL', perm: 'RW', cmd: { mode: 'latched' } });
  const IM = rl.add({ name: 'Jog', ref: 'VC:1', type: 'BOOL', perm: 'RW', cmd: { mode: 'momentary', ttl: 400 } });
  const IC = rl.add({ name: 'Critico', ref: 'VC:2', type: 'BOOL', perm: 'RW', cmd: { mode: 'latched', critical: true } });
  const IR = rl.add({ name: 'Lectura', ref: 'DI:0', type: 'BOOL' });
  let vc = [0, 0, 0, 0, 0, 0, 0, 0], sent = [], policy = 'ok', armRes = { status: 200, body: { ok: 1, res: 'armed', tok: 777, lease: 10000 } }, renewRes = { status: 200, body: { ok: 1, res: 'renewed' } };
  const fake = {
    arm: async () => armRes, renew: async () => renewRes, disarm: async () => ({ status: 200, body: { ok: 1 } }),
    cmd: (c) => { sent.push(c);
      if (policy === 'hang') return new Promise(() => {});
      if (policy === 'reject') return Promise.resolve({ status: 409, body: { ok: 0, res: 'plc_stopped' } });
      if (policy === 'ok') vc[c.idx] = c.val; if (policy === 'noapply') { /* acepta pero no aplica */ }
      return Promise.resolve({ status: 200, body: { ok: 1, res: 'accepted', id: c.id } }); } };
  const L2 = { status: () => ({ state: 'ok' }), onUpdate: (f) => { L2._f = f; return () => { L2._f = null; }; }, pollNow: () => { if (L2._f) setTimeout(() => L2._f({ vc: vc.slice() }), 0); } };
  // pollNow real asincrónico con el reloj falso:
  L2.pollNow = () => { C.setTimeout(() => { if (L2._f) L2._f({ vc: vc.slice() }); }, 50); };
  const events = [];
  const cm = Link.createCommander({ api: fake, registry: rl, link: L2, now: C.now, setTimeout: C.setTimeout, clearTimeout: C.clearTimeout, onEvent: e => events.push(e.type), confirmMs: 1000, requestTimeoutMs: 800, heartbeatMs: 3000 });
  const run = async (p, ms) => { let out; p.then(r => { out = r; }); await C.advance(ms || 200); return out; };
  let r = await run(cm.request(ID, 1)); check('modo diseño bloquea (mode)', r.state === 'BLOCKED' && r.reason === 'mode' && sent.length === 0);
  cm.setMode('preview'); r = await run(cm.request(ID, 1)); check('modo vista previa bloquea', r.reason === 'mode' && sent.length === 0);
  cm.setMode('operate');
  r = await run(cm.request(ID, 1)); check('sin concesión: BLOCKED not_armed y nada enviado', r.reason === 'not_armed' && sent.length === 0);
  r = await run(cm.request(IR, 1)); check('TAG de solo lectura bloqueado', r.reason === 'tag');
  r = await run(cm.request('T9999', 1)); check('TAG inexistente bloqueado', r.reason === 'tag');
  let a = await run(cm.arm('0000')); check('arm correcto', a && a.ok === true && cm.hasSession());
  r = await run(cm.request(ID, 2)); check('valor inválido bloqueado', r.reason === 'value');
  r = await run(cm.request(IC, 1)); check('comando crítico exige confirmación', r.reason === 'needs_confirm' && sent.length === 0);
  r = await run(cm.request(IC, 1, { confirmed: true }), 500); check('crítico confirmado => CONFIRMED', r.state === 'CONFIRMED' && vc[2] === 1);
  sent.length = 0; r = await run(cm.request(ID, 1), 500);
  check('latched: ACCEPTED -> CONFIRMED sólo tras leer el bit', r.state === 'CONFIRMED' && vc[0] === 1 && sent[0].idx === 0 && sent[0].val === 1 && sent[0].ttl === 0, JSON.stringify(sent[0]));
  check('el id de comando es único y entero', Number.isInteger(sent[0].id) && sent[0].id >= 0);
  policy = 'noapply'; vc[0] = 0; r = await run(cm.request(ID, 1), 1500);
  check('aceptado pero sin lectura de vuelta => UNCONFIRMED (no se asume éxito)', r.state === 'UNCONFIRMED', r.state);
  policy = 'hang'; r = await run(cm.request(ID, 1), 1000);
  check('sin respuesta => TIMEOUT (resultado desconocido)', r.state === 'TIMEOUT');
  policy = 'reject'; r = await run(cm.request(ID, 1), 300);
  check('rechazo plc_stopped => REJECTED y se pierde la sesión', r.state === 'REJECTED' && r.reason === 'plc_stopped' && !cm.hasSession());
  r = await run(cm.request(ID, 1)); check('tras perder la sesión, no se envía', r.reason === 'not_armed');
  policy = 'ok'; await run(cm.arm('0000'));
  let lost = null; cm.onSessionLost = (why) => { lost = why; };
  renewRes = { status: 409, body: { ok: 0, res: 'not_armed' } }; await C.advance(3200);
  check('latido rechazado => sesión perdida y aviso', lost === 'not_armed' && !cm.hasSession(), lost);
  renewRes = { status: 200, body: { ok: 1 } };
  armRes = { status: 403, body: { ok: 0, res: 'bad_pin' } }; a = await run(cm.arm('1'));
  check('PIN malo: sin sesión y motivo', a.ok === false && a.reason === 'bad_pin' && !cm.hasSession());
  armRes = { status: 200, body: { ok: 1, res: 'armed', tok: 888 } }; await run(cm.arm('0000'));
  // momentáneo
  sent.length = 0; let pr = await run(cm.press(IM), 300);
  check('press: envía val=1 con TTL del TAG', pr && sent[0].val === 1 && sent[0].ttl === 400, JSON.stringify(sent[0]));
  const n0 = sent.length; await C.advance(1000);
  check('press: renueva mientras se mantiene', sent.length - n0 >= 3, sent.length - n0);
  const rel = await run(cm.release(IM), 200);
  check('release: envía val=0 y cesa renovación', sent[sent.length - 1].val === 0 && sent[sent.length - 1].ttl === 0);
  const n1b = sent.length; await C.advance(1500); check('tras release no hay más envíos', sent.length === n1b);
  // pérdida de modo libera
  await run(cm.press(IM), 300); cm.setMode('preview'); await C.advance(300);
  check('salir de operate libera los momentáneos', sent[sent.length - 1].val === 0 && vc[1] === 0);
  cm.setMode('operate');
  await run(cm.disarm(), 200); check('disarm limpia la sesión', !cm.hasSession());
  check('historial acotado y con estados finales', cm.history().length > 0 && cm.history().length <= 200);

  // ── 5b. Setpoints numéricos retenidos (VS:n) — E9.1-B ──
  {
    C = Clock();
    const INF2 = { io: { in: 2, out: 4, ai: 1, vc: 16, vs: 8 }, vs_lim: [[0, 1000], [-100, 100], [-32768, 32767], [-32768, 32767], [-32768, 32767], [-32768, 32767], [-32768, 32767], [-32768, 32767]] };
    const rg = Core.createRegistry({ info: INF2 });
    check('TAG VS:0 INT RW válido', !throws(() => rg.add({ name: 'Sp0', ref: 'VS:0', type: 'INT', perm: 'RW' })));
    check('VS:8 no existe en este PLC', /no existe/.test(throws(() => rg.add({ name: 'SpX', ref: 'VS:8', type: 'INT', perm: 'RW' })) || ''));
    check('VS RW no puede ser BOOL', /INT o REAL/.test(throws(() => rg.add({ name: 'SpB', ref: 'VS:1', type: 'BOOL', perm: 'RW' })) || ''));
    check('VS RW con escala eng degenerada se rechaza', !!throws(() => rg.add({ name: 'SpD', ref: 'VS:2', type: 'REAL', perm: 'RW', raw: { min: 0, max: 100 }, eng: { min: 5, max: 5 } })));
    check('el modo "momentary" no existe para setpoints', !!throws(() => rg.add({ name: 'SpM', ref: 'VS:3', type: 'INT', perm: 'RW', cmd: { mode: 'momentary' } })));
    check('el TAG VS queda con cmd.mode=held', rg.byName('Sp0').cmd.mode === 'held');
    const IT = rg.add({ name: 'Temp', ref: 'VS:1', type: 'REAL', perm: 'RW', raw: { min: -100, max: 100 }, eng: { min: 0, max: 50 }, limits: { lo: 5, hi: 45 } });
    const IS = rg.byName('Sp0').id;
    check('toRaw: 25 °C -> 0 (escala inversa)', Core.toRaw(25, rg.get(IT)).raw === 0 && Core.toRaw(50, rg.get(IT)).raw === 100);
    check('toRaw rechaza NaN/Infinity/texto', ['x', NaN, Infinity].every(v => !Core.toRaw(v, rg.get(IS)).ok));
    check('toRaw rechaza fuera de int32', !Core.toRaw(3e9, rg.get(IS)).ok);
    let regs = [0, 0, 0, 0, 0, 0, 0, 0], sent2 = [], pol = 'ok';
    const fk = { arm: async () => ({ status: 200, body: { ok: 1, res: 'armed', tok: 55, lease: 10000 } }), renew: async () => ({ status: 200, body: { ok: 1 } }), disarm: async () => ({ status: 200, body: { ok: 1 } }),
      set: (c) => { sent2.push(c); if (pol === 'range') return Promise.resolve({ status: 400, body: { ok: 0, res: 'out_of_range' } });
        if (pol === 'ok') regs[c.idx] = c.val; return Promise.resolve({ status: 200, body: { ok: 1, res: 'accepted', id: c.id } }); } };
    const L3 = { status: () => ({ state: 'ok' }), onUpdate: (f) => { L3._f = f; return () => { L3._f = null; }; }, pollNow: () => { C.setTimeout(() => { if (L3._f) L3._f({ vs: regs.slice() }); }, 50); } };
    const cm2 = Link.createCommander({ api: fk, registry: rg, link: L3, now: C.now, setTimeout: C.setTimeout, clearTimeout: C.clearTimeout, confirmMs: 1000, requestTimeoutMs: 800, heartbeatMs: 3000 });
    const run2 = async (p, ms) => { let out; p.then(r => { out = r; }); await C.advance(ms || 300); return out; };
    let q = await run2(cm2.setpoint(IS, 10)); check('setpoint en modo diseño: bloqueado (mode)', q.reason === 'mode' && !sent2.length);
    cm2.setMode('operate');
    q = await run2(cm2.setpoint(IS, 10)); check('sin concesión: not_armed y nada enviado', q.reason === 'not_armed' && !sent2.length);
    await run2(cm2.arm('0000'));
    q = await run2(cm2.setpoint(IS, 'abc')); check('valor no numérico: bloqueado (value)', q.reason === 'value' && !sent2.length);
    q = await run2(cm2.setpoint(IS, 5000)); check('fuera de vs_lim (0..1000): bloqueado localmente', q.reason === 'out_of_range' && !sent2.length);
    q = await run2(cm2.setpoint(IT, 2)); check('fuera del límite del TAG (5..45): bloqueado', q.reason === 'out_of_range' && !sent2.length);
    q = await run2(cm2.press(IS)); check('press() sobre un setpoint: bloqueado (tag) y nada enviado', q.state === 'BLOCKED' && q.reason === 'tag' && !sent2.length);
    q = await run2(cm2.request(IS, 1)); check('request() (bit) sobre un setpoint: bloqueado (tag)', q.state === 'BLOCKED' && q.reason === 'tag' && !sent2.length);
    q = await run2(cm2.setpoint(rg.add({ name: 'BitX', ref: 'VC:0', type: 'BOOL', perm: 'RW' }), 1)); check('setpoint() sobre un bit de comando: bloqueado (tag)', q.state === 'BLOCKED' && q.reason === 'tag' && !sent2.length);
    sent2.length = 0; q = await run2(cm2.setpoint(IS, 250.4), 800);
    check('setpoint válido: CONFIRMED tras leer vs de vuelta', q.state === 'CONFIRMED' && regs[0] === 250 && sent2[0].val === 250 && sent2[0].idx === 0 && !('ttl' in sent2[0]), JSON.stringify(sent2[0]));
    sent2.length = 0; q = await run2(cm2.setpoint(IT, 25), 800);
    check('setpoint con escala: 25 °C -> registro 0 -> CONFIRMED', q.state === 'CONFIRMED' && sent2[0].val === 0 && sent2[0].idx === 1, JSON.stringify(sent2[0]));
    pol = 'noapply'; q = await run2(cm2.setpoint(IS, 300), 1500);
    check('aceptado pero no reflejado: UNCONFIRMED (nunca se afirma éxito)', q.state === 'UNCONFIRMED', q.state);
    pol = 'range'; q = await run2(cm2.setpoint(IS, 400), 500);
    check('el firmware rechaza: REJECTED con motivo', q.state === 'REJECTED' && q.reason === 'out_of_range', JSON.stringify(q));
  }

  // ── 6. ScadaApi (rutas y manejo de códigos HTTP) ──
  const seen = []; const fetchFn = (p, o) => { seen.push([p, o && o.method, o && o.body]); return Promise.resolve({ status: p.endsWith('cmd') ? 409 : 200, json: () => p.endsWith('info') ? Promise.reject(new Error('x')) : Promise.resolve({ ok: 1 }) }); };
  const api = SApi.create(fetchFn);
  const rr = await api.cmd({ tok: 1, id: 2, idx: 0, val: 1, ttl: 0 });
  check('cmd 409 no lanza: devuelve {status,body}', rr.status === 409 && rr.body.ok === 1);
  await api.arm(1234); check('arm envía el PIN como cadena', JSON.parse(seen[seen.length - 1][2]).pin === '1234');
  check('rutas relativas /api/v1/*', seen.every(s => s[0].startsWith('/api/v1/')));
  check('info con JSON inválido lanza', await api.info().then(() => false, () => true));

  console.log(`\n${pass} PASS, ${fail} FAIL`); process.exit(fail ? 1 : 0);
})().catch(e => { console.log('FAIL excepción: ' + e.stack); process.exit(1); });
