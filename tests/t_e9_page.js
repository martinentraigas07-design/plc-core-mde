'use strict';
// E9.1 — scada.html de punta a punta en jsdom: simulador REAL + ScadaCore/Link/Api reales (sin fetch simulado a mano).
const L = require('./portable_lib'); const { bootPage, tick } = L;
let pass = 0, fail = 0;
const check = (n, ok, d) => { if (ok) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d ? '  -> ' + d : '')); } };
(async () => {
  const S = await bootPage('scada.html', 'sim'); const w = S.w, d = w.document;
  await tick(1500);
  const rows = () => [...d.querySelectorAll('#tags tr')];
  const byName = n => rows().find(r => r.children[0].textContent === n);
  check('sin errores de script al cargar', S.errs.filter(e => !/Not implemented|navigation/i.test(e)).length === 0, S.errs.join(' | '));
  check('TAGs generados desde /api/v1/info: 2 DI + 4 DO + 1 AI + 16 V + 8 VS + 4 PW + 4 DL (E10) + 4 PD + 8 MV (RC3: duty PWM efectivo y variables de modelo; MV solo si el PLC lo informa) = 51', rows().length === 51, rows().length);
  check('enlace OK', /ENLACE OK/.test(d.getElementById('lk').textContent), d.getElementById('lk').textContent);
  const q = n => byName(n).children[3].textContent;
  const SIM = w.eval('ScadaSim'), SST = w.eval('SimState'), PM = w.eval('PLC_MODE');
  check('con datos válidos, calidad GOOD', q('DI0') === 'GOOD' && q('V0') === 'GOOD', q('DI0') + ' ' + q('V0'));
  // sin concesión ni modo operación no se envía nada
  const bits0 = SIM.bits().join();
  byName('V0').querySelectorAll('button')[0].click(); await tick(300);
  check('en modo Diseño el botón no actúa (bit sigue en 0) y queda registrado', SIM.bits().join() === bits0 && /mode/.test(d.getElementById('log').textContent), d.getElementById('log').textContent.slice(0, 120));
  // PLC en STOP: el arm se rechaza
  // E9.1-B: la operación remota arranca DESHABILITADA; el usuario debe habilitarla explícitamente (solo simulador)
  check('operación remota deshabilitada por defecto: aviso visible, opción Operación y botón Armar inhabilitados',
    !d.getElementById('endis').hidden && d.querySelector('#mode option[value=operate]').disabled && d.getElementById('arm').disabled && SIM.CFG.COMMANDS_ENABLED === false);
  d.getElementById('enbox').click(); await tick(300);
  check('al habilitar: aviso oculto, Operación y Armar disponibles, cmd_enabled=1', d.getElementById('endis').hidden && !d.querySelector('#mode option[value=operate]').disabled && !d.getElementById('arm').disabled && SIM.CFG.COMMANDS_ENABLED === true);
  const mode = d.getElementById('mode'); mode.value = 'operate'; mode.dispatchEvent(new w.Event('change'));
  const pin = d.getElementById('pin');
  pin.value = '0000'; d.getElementById('arm').click(); await tick(400);
  const armed = /ARMADO/.test(d.getElementById('sess').textContent);
  check('armar con PIN correcto (si el PLC corre) o rechazo por STOP: nunca estado ambiguo', armed || /plc_stopped/.test(d.getElementById('log').textContent), d.getElementById('log').textContent.slice(0, 160));
  check('el campo PIN se vacía tras el intento', pin.value === '');
  if (!armed) {   // forzamos RUN como lo haría el usuario desde el simulador
    SST.plcMode = PM.RUN; pin.value = '0000'; d.getElementById('arm').click(); await tick(500);
  }
  check('concesión armada', /ARMADO/.test(d.getElementById('sess').textContent), d.getElementById('sess').textContent);
  byName('V0').querySelectorAll('button')[0].click(); await tick(1200);
  check('ON en V0: el PLC tiene el bit en 1 (leído de vuelta)', SIM.bits()[0] === 1 && q('V0') === 'GOOD' && byName('V0').children[2].textContent === 'ON', byName('V0').children[2].textContent + ' ' + SIM.bits());
  check('el log muestra CONFIRMED', /CONFIRMED/.test(d.getElementById('log').textContent), d.getElementById('log').textContent.slice(0, 200));
  byName('V0').querySelectorAll('button')[1].click(); await tick(1200);
  check('OFF en V0 devuelve el bit a 0', SIM.bits()[0] === 0 && byName('V0').children[2].textContent === 'OFF');
  d.getElementById('disarm').click(); await tick(300);
  check('desarmar limpia la concesión', /SIN CONCESI/.test(d.getElementById('sess').textContent) && !d.getElementById('disarm').disabled === false);
  // seguridad del DOM
  check('la página no usa innerHTML con datos del PLC', !/innerHTML\s*=/.test(require('fs').readFileSync(require('path').join(L.R, 'scada.html'), 'utf8')));
  console.log(`\n${pass} PASS, ${fail} FAIL`); w.close(); process.exit(fail ? 1 : 0);
})().catch(e => { console.log('FAIL excepción: ' + e.stack); process.exit(1); });
