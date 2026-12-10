'use strict';
// E9.5-A — Cliente web de persistencia (js/scada/scada_proj.js) contra un MODELO del protocolo del firmware (mismas reglas de ruta, relleno a 1436 B, X-PLC-Action, CRC-32).
// La compatibilidad con el firmware REAL se verifica en tests/hostino/t_proj.cpp (WebServer real); aquí se comprueba que el cliente cumple las reglas que ese test impone.
const P = require('../js/scada/scada_proj.js');
let pass = 0, fail = 0; const check = (n, ok, d) => { if (ok) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d !== undefined ? ' -> ' + d : '')); } };
const enc = s => new TextEncoder().encode(s);
// CRC-32 de referencia (vector estándar y zlib)
check('C1 CRC-32("123456789") = 0xCBF43926', P.crc32(enc('123456789')) === 0xCBF43926);
check('C2 CRC-32 vacío = 0', P.crc32(new Uint8Array(0)) === 0);
check('C3 CRC-32 incremental = de una vez', P.crc32(enc('456789'), P.crc32(enc('123'))) === P.crc32(enc('123456789')));
check('C4 UTF-8 con tildes/emoji coincide con TextEncoder', (() => { const s = 'Válvula ñ ✓ 😀'; return P.crc32(P.utf8(s)) === P.crc32(enc(s)); })());

const { server } = require('./projmodel.js');
const text = n => JSON.stringify({ hmi: { w: Array.from({ length: n }, (_, i) => ({ id: 'w' + i, t: 'Válvula ' + i })) } });
(async () => {
  let M = server(), c = P.create({ fetch: M.f, now: () => 1.7e12 });
  let r = await c.save(text(10), { name: 'x', base: 0 }); check('S1 guardar sin habilitar edición => not_editing y NO se envía nada', !r.ok && r.code === 'not_editing' && M.S.log.length === 0);
  r = await c.enableEdit(); check('S2 habilitar edición devuelve token y vigencia', r.ok && c.editing());
  const T1 = text(400); r = await c.save(T1, { name: 'Mi proyecto/ñ', base: 0, onProgress: () => {} });
  check('S3 guardar multi-fragmento OK; el nombre se sanea', r.ok && r.ver === 1 && /begin\/777\/\d+\/\d+\/0\/0\/\d+\/Mi_proyecto__$/.test(M.S.log.find(l => /begin/.test(l.url)).url.replace(/_{1,3}$/, '__')), JSON.stringify(r));
  const chunks = M.S.log.filter(l => /chunk/.test(l.url)); check('S4 más de un fragmento, todos con cuerpo múltiplo de 1436 B y X-PLC-Action', chunks.length > 1 && chunks.every(l => l.len % 1436 === 0 && l.h['X-PLC-Action'] === '1'), chunks.length);
  check('S5 todo POST lleva X-PLC-Action: 1', M.S.log.filter(l => l.m === 'POST').every(l => l.h['X-PLC-Action'] === '1'));
  check('S6 los endpoints de control no llevan cuerpo', M.S.log.filter(l => l.m === 'POST' && !/chunk/.test(l.url)).every(l => l.len === 0));
  check('S7 ningún fragmento supera 4096 B útiles ni usa /plc/run|stop|reload', M.S.log.every(l => !/\/plc\/(run|stop|reload)/.test(l.url)) && chunks.every(l => +l.url.split('/').pop() <= 4096));
  let g = await c.load(); check('S8 cargar devuelve exactamente lo guardado (acentos incluidos) y verifica CRC', g.ok && g.text === T1 && g.ver === 1);
  M.S.fail.badHdr = true; g = await c.load(); check('S9 cabecera CRC inconsistente => local_crc y NO se entrega el texto', !g.ok && g.code === 'local_crc' && g.text === undefined); M.S.fail.badHdr = false;
  r = await c.save(text(5), { name: 'v2', base: 0 }); check('S10 base desactualizada => conflict con versión vigente (no sobrescribe)', !r.ok && r.code === 'conflict' && r.cur === 1 && (await c.load()).text === T1);
  check('S11 tras el conflicto no queda transferencia colgada', M.S.sess === null);
  r = await c.save(text(5), { name: 'v2', base: 0, force: true }); check('S12 con force=true y confirmación explícita guarda como nueva versión', r.ok && r.ver === 2);
  // reintentos
  M.S.fail.net = 2; r = await c.save(text(300), { name: 'n', base: 2 }); check('S13 red caída transitoria: reintenta y completa', r.ok && r.ver === 3, JSON.stringify(r));
  M.S.fail.corrupt = 1; r = await c.save(text(300), { name: 'n', base: 3 }); check('S14 fragmento dañado en tránsito: reintenta (CRC)', r.ok && r.ver === 4);
  M.S.fail.io = 2; r = await c.save(text(300), { name: 'n', base: 4 }); check('S15 error de escritura transitorio: reintenta y completa', r.ok && r.ver === 5);
  M.S.fail.full = true; const before = M.S.act.ver; r = await c.save(text(300), { name: 'n', base: 5 }); M.S.fail.full = false;
  check('S16 sin espacio: error claro en español, se CANCELA la transferencia y la versión activa no cambia', !r.ok && r.code === 'no_space' && /espacio/.test(r.message) && M.S.sess === null && M.S.act.ver === before);
  M.S.fail.io = 99; r = await c.save(text(300), { name: 'n', base: 5 }); M.S.fail.io = 0; check('S17 fallo persistente: agota reintentos, cancela y devuelve io_error', !r.ok && r.code === 'io_error' && M.S.sess === null);
  r = await c.restorePrev(5, false); check('S18 restaurar la versión anterior crea una versión NUEVA', r.ok && r.ver === 6);
  r = await c.restorePrev(1, false); check('S19 restaurar con base vieja => conflict', !r.ok && r.code === 'conflict');
  const pv = await c.loadPrev(); check('S20 cargar la versión anterior', pv.ok);
  const vf = await c.verify(); check('S21 verify informa activo/anterior', vf.ok && vf.active === 'ok');
  await c.lock(); check('S22 bloquear la edición invalida el token local', !c.editing());
  const M2 = server(); const c2 = P.create({ fetch: async () => { throw new Error('x'); } }); r = await c2.info(); check('S23 sin red => code network con mensaje', !r.ok && r.code === 'network' && /red/.test(r.message));
  check('S24 todos los códigos del firmware tienen mensaje en español', ['disabled','not_editing','bad_token','bad_pin','locked','busy','no_session','bad_seq','bad_crc','too_big','no_space','io_error','conflict','incomplete','hash_mismatch','no_previous','no_project','expired','corrupt'].every(k => P.message(k) && P.message(k) !== P.message('error')));
  // sin fetch
  const c3 = P.create({ fetch: null }); r = await c3.info(); check('S25 sin fetch no lanza', !r.ok);
  // jamás guarda por sí solo: no hay temporizadores ni autoguardado
  const src = require('fs').readFileSync(__dirname + '/../js/scada/scada_proj.js', 'utf8'); check('S26 el módulo no usa temporizadores/eval/innerHTML (sin guardado automático)', !/setInterval|setTimeout|eval\(|innerHTML|new Function/.test(src));
  console.log('PASS=' + pass + ' FAIL=' + fail); process.exit(fail ? 1 : 0);
})();
