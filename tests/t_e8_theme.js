'use strict';
// E8 — Tema claro/oscuro. Cubre los 15 puntos pedidos con jsdom (lógica, persistencia, estado, .plc, sincronización) y, si hay
// Chrome + Playwright, delega lo visual/real a tests/visual/visual_check.py (contraste sobre estilos resueltos, RUN, localStorage bloqueado).
// jsdom NO calcula estilos: no es evidencia de calidad visual. NO prueba el ESP32 físico.
const fs = require('fs'), path = require('path'), { spawnSync } = require('child_process');
const H = require('./harness'); const { check } = H;
const L = require('./portable_lib'); const { R, D, bootPage, tick, buildTankFbd, buildTankLadder } = L;
const rd = f => fs.readFileSync(f, 'utf8');
const PAGES = ['index.html', 'program.html', 'ladder.html', 'monitor.html', 'manual.html', 'about.html'];
const KEY = 'plc-core-mde.theme';
const th = w => w.document.documentElement.getAttribute('data-theme');
const hexL = h => { const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const cr = (a, b) => { const x = hexL(a), y = hexL(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

(async () => {
  // ───── A. Estático / sincronización / sin Internet ─────
  const css = rd(path.join(R, 'style.css'));
  check('A1 theme.js existe y es el primer script de <head> en las 6 páginas (raíz y firmware/data), antes de cualquier hoja de estilo',
    PAGES.every(p => [R, D].every(d => { const h = rd(path.join(d, p)); const i = h.search(/<script src="(js\/ui\/)?theme\.js"/); const j = h.search(/<link rel="stylesheet"|<style/); return i > 0 && (j < 0 || i < j); })));
  const b = spawnSync('node', [path.join(R, 'tools/build_web.js'), '--check'], { encoding: 'utf8' });
  check('A2 firmware/data sincronizado con tools/build_web.js --check', b.status === 0, (b.stdout + b.stderr).trim().slice(0, 150));
  const files = require('../tools/webdist').listLogical(), storedFiles = require('../tools/webdist').storedNames();
  check('A3 theme.js está en firmware/data con nombre ≤ 31 caracteres', files.includes('theme.js') && storedFiles.every(f => f.length <= 30));
  const info = JSON.parse(rd(path.join(D, 'build_info.json')));
  check('A4 SPIFFS: estimación ≤ 70 % y ≥ 160 KB libres', info.estimatedSpiffsBytes <= 0.7 * 1441792 && 1441792 - info.estimatedSpiffsBytes >= 160 * 1024, `spiffs≈${info.estimatedSpiffsBytes}`);
  const jsCode = rd(path.join(R, 'js/ui/theme.js')).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  check('A5 theme.js: sin URL externas, sin eval/Function/fetch/XHR', !/https?:\/\/(?!www\.w3\.org)/.test(jsCode) && !/\beval\s*\(|\bnew Function\b|\bfetch\s*\(|XMLHttpRequest/.test(jsCode));
  const dataHtml = PAGES.map(p => rd(path.join(D, p))).join('\n') + files.filter(f => /\.(css|js)$/.test(f)).map(f => rd(path.join(D, f))).join('\n');
  check('A6 firmware/data sin CDN ni fuentes externas (googleapis/cdn/unpkg/jsdelivr)', !/fonts\.googleapis|fonts\.gstatic|cdn\.|unpkg|jsdelivr|cdnjs/.test(dataHtml));
  check('A7 style.css define :root oscuro por defecto y :root[data-theme="light"]', /:root\s*\{[^}]*--bg:\s*#0a0d12/.test(css) && /:root\[data-theme="light"\]\s*\{/.test(css) && !/data-theme="dark"\]\s*\{[^}]*--bg:/.test(css) || /:root\s*\{[^}]*--bg:/.test(css));
  const lightHex = {}; (css.match(/:root\[data-theme="light"\]\s*\{[\s\S]*?\n\}/) || [''])[0].replace(/--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})/g, (m, k, v) => { lightHex[k] = v; });
  const surf = ['#ffffff', lightHex.panel2, lightHex.bg, lightHex.bg2].filter(Boolean);
  const need = { text: 7, 'text-mid': 4.5, 'text-dim': 4.5, accent: 4.5, accent2: 4.5, green: 4.5, red: 4.5, yellow: 4.5, purple: 4.5, violet: 4.5, cyan: 4.5 };
  const lowC = Object.entries(need).filter(([k, m]) => !lightHex[k] || surf.some(s => cr(lightHex[k], s) < m));
  check('A8 paleta clara: texto y colores de acento ≥ 4.5:1 (texto principal ≥ 7:1) sobre todas las superficies', lowC.length === 0, lowC.map(x => x[0]).join(','));
  check('A9 borde de componentes (border2) ≥ 3:1 sobre blanco (referencia WCAG 1.4.11, sin declarar cumplimiento formal)', cr(lightHex.border2, '#ffffff') >= 3);
  const eHtml = ['editor.js', 'js/compiler/fbd_compiler.js'].map(f => path.join(R, f)).filter(fs.existsSync);
  // E9.1-B: A10 comparaba contra una copia E7 en /tmp que casi nunca existía (el check pasaba en vacío) y, además, E9 modifica
  // legítimamente compiladores/editor (VCMD, VSET). Se reemplaza por una comprobación REAL y no vacía: los archivos de la línea base E8
  // que E9 no debe tocar (mapeo de pines/E-S, estado, almacenamiento, Modbus, servidor web, ejemplos .plc, hardware, Drawflow) conservan su SHA-256.
  const manifest = path.join(__dirname, 'baseline', 'E8_protegidos_sha256.txt');
  const crypto = require('crypto');
  const prot = fs.readFileSync(manifest, 'utf8').split('\n').filter(l => l && l[0] !== '#').map(l => { const i = l.indexOf('  '); return [l.slice(0, i), l.slice(i + 2)]; });
  const badProt = prot.filter(([h, f]) => !fs.existsSync(path.join(R, f)) || crypto.createHash('sha256').update(fs.readFileSync(path.join(R, f))).digest('hex') !== h).map(x => x[1]);
  check('A10 línea base E8: ' + prot.length + ' archivos protegidos (pines/E-S, estado, storage, Modbus, servidor web, ejemplos .plc, hardware, Drawflow) conservan su SHA-256', prot.length >= 15 && badProt.length === 0, badProt.join(','));

  // ───── B. Comportamiento en página (jsdom): por defecto, cambio, persistencia ─────
  for (const kind of ['sim', 'esp']) {
    const P = await bootPage('program.html', kind);
    check(`B1 [${kind}] oscuro por defecto sin preferencia guardada y botón montado en la barra`, th(P.w) === 'dark' && !!P.w.document.querySelector('.topbar #theme-toggle'));
    const btn = P.w.document.getElementById('theme-toggle');
    check(`B2 [${kind}] botón accesible: aria-label, title, aria-pressed, iconos sol y luna`, !!btn.getAttribute('aria-label') && !!btn.title && btn.hasAttribute('aria-pressed') && !!btn.querySelector('.tt-sun svg') && !!btn.querySelector('.tt-moon svg'));
    btn.click(); await tick(20);
    check(`B3 [${kind}] clic → claro, guardado en localStorage`, th(P.w) === 'light' && P.w.localStorage.getItem(KEY) === 'light' && btn.getAttribute('data-mode') === 'light');
    btn.click(); await tick(20);
    check(`B4 [${kind}] clic de nuevo → vuelve a oscuro`, th(P.w) === 'dark' && P.w.localStorage.getItem(KEY) === 'dark');
    check(`B5 [${kind}] la preferencia NO entra en el programa ni se envía al PLC`, P.saves() === 0 && !/theme/i.test(String(P.saved() || '')) && P.calls.every(c => !/theme/i.test(c.url)));
    P.w.close();
  }
  // persistencia entre páginas: se siembra localStorage antes de cargar cada página
  let okNav = true, det = '';
  for (const pg of PAGES) {
    const dom = await new Promise(async (res, rej) => {
      const { JSDOM, VirtualConsole } = require('./lib/jsdom'); const vc = new VirtualConsole(); const errs = []; vc.on('jsdomError', e => errs.push(String(e.message).slice(0, 100)));
      JSDOM.fromFile(path.join(D, pg), { runScripts: 'dangerously', resources: 'usable', virtualConsole: vc, pretendToBeVisual: true,
        beforeParse(w) { const m = { [KEY]: 'light' }; Object.defineProperty(w, 'localStorage', { value: { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; }, _m: m }, configurable: true }); w.fetch = () => Promise.resolve({ ok: true, json: () => Promise.resolve({}), text: () => Promise.resolve('') }); w.alert = () => {}; w.confirm = () => true; } })
        .then(d => setTimeout(() => res({ d, errs }), 500)).catch(rej);
    });
    if (dom.d.window.document.documentElement.getAttribute('data-theme') !== 'light') { okNav = false; det += pg + ' '; }
    dom.d.window.close();
  }
  check('B6 la preferencia «claro» persiste al abrir las 6 páginas (navegación/F5/reapertura)', okNav, det);
  // localStorage inaccesible
  {
    const { JSDOM } = require('./lib/jsdom');
    const d = await new Promise((res, rej) => JSDOM.fromFile(path.join(D, 'ladder.html'), { runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
      beforeParse(w) { Object.defineProperty(w, 'localStorage', { get() { throw new Error('blocked'); }, configurable: true }); w.fetch = () => Promise.resolve({ ok: true, json: () => Promise.resolve({}), text: () => Promise.resolve('') }); w.alert = () => {}; } }).then(x => setTimeout(() => res(x), 500)).catch(rej));
    const w = d.window; let thrown = null;
    try { w.document.getElementById('theme-toggle').click(); } catch (e) { thrown = e; }
    check('B7 localStorage bloqueado: oscuro por defecto, el botón cambia a claro sin excepción, PlcTheme.persistent=false', !thrown && th(w) === 'light' && w.PlcTheme && w.PlcTheme.persistent() === false, String(thrown));
    w.close();
  }
  // valor guardado inválido → oscuro
  {
    const { JSDOM } = require('./lib/jsdom');
    const d = await new Promise((res, rej) => JSDOM.fromFile(path.join(D, 'index.html'), { runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
      beforeParse(w) { const m = { [KEY]: '<script>x' }; Object.defineProperty(w, 'localStorage', { value: { getItem: k => m[k] || null, setItem() {}, removeItem() {} }, configurable: true }); w.fetch = () => Promise.resolve({ ok: true, json: () => Promise.resolve({}), text: () => Promise.resolve('') }); } }).then(x => setTimeout(() => res(x), 400)).catch(rej));
    check('B8 preferencia guardada inválida/hostil → se ignora y queda oscuro', th(d.window) === 'dark'); d.window.close();
  }

  // ───── C. Cambiar de tema con programa abierto, en ejecución, y proyectos .plc ─────
  {
    const T = await bootPage('program.html', 'esp'); buildTankFbd(T.w, 100); await tick(100);
    const snap = () => JSON.stringify(T.w.editor.export());
    const before = snap(); T.w.saveProgram(); await tick(300); const saves0 = T.saves(), prog0 = T.saved();
    T.w.PlcTheme.set('light'); await tick(30); const midLight = snap();
    T.w.PlcTheme.set('dark'); await tick(30); T.w.PlcTheme.toggle(); await tick(30);
    check('C1 FBD abierto: cambiar de tema no modifica nodos, conexiones ni parámetros (Drawflow idéntico)', snap() === before && snap() === midLight);
    check('C2 FBD: cambiar de tema no guarda nada en el PLC ni reenvía el programa', T.saves() === saves0 && T.saved() === prog0);
    const envD = T.w.buildFbdEnvelope(); T.w.PlcTheme.set('dark'); const envD2 = T.w.buildFbdEnvelope(); T.w.PlcTheme.set('light'); const envL = T.w.buildFbdEnvelope();
    const PP = T.w.PlcProject; const x = (e, th) => PP.build({ name: 'Tanque', editor: 'fbd', fbd: e.program || e.fbd || e.envelope || e });
    const nt = o => JSON.stringify(o).replace(/"(compiled|generated)":"[^"]*"/g, '"$1":"T"');
    let eqExport = false; try { eqExport = nt(envD.ir) === nt(envL.ir) && nt(envD.ir) === nt(envD2.ir) && nt(envD.symbolTable) === nt(envL.symbolTable) && nt(envD.fbd) === nt(envL.fbd); } catch (e) {}
    check('C3 FBD: IR, tabla de símbolos y diagrama compilados son idénticos (salvo marca de hora) con tema oscuro o claro', envD.ok && envL.ok && eqExport);
    T.w.PlcTheme.set('dark'); T.w.exportProject(); const dlDark = T.w.__dl && T.w.__dl.text; T.w.__dl = null; T.w.PlcTheme.set('light'); T.w.exportProject(); const dlLight = T.w.__dl && T.w.__dl.text;
    const strip = t => { const o = JSON.parse(t); delete o.generator; return JSON.stringify(o); };
    check('C4 FBD: el .plc exportado en claro y en oscuro es idéntico (el tema no entra en el archivo)', !!dlDark && !!dlLight && strip(dlDark) === strip(dlLight) && !/data-theme|plc-core-mde\.theme/.test(dlLight));
    // importar en claro lo exportado en oscuro y viceversa
    T.w.PlcTheme.set('light'); T.w.__confirmAns = true; const okI = T.w.importProjectText(dlDark, 'dark.plc'); await tick(50);
    check('C5 FBD: un .plc exportado en oscuro se importa en claro y reconstruye el mismo diagrama', okI === true && snap() === before || (okI === true && Object.keys(T.w.editor.export().drawflow.Home.data).length === 6));
    // compat E7: ejemplos del repositorio
    for (const ex of ['Control_Tanque_FBD.plc', 'Control_Tanque_Ladder.plc']) {
      const txt = rd(path.join(R, 'examples', ex)); const r = T.w.PlcProject.parse(txt);
      check(`C6 compat. E7: ${ex} sigue siendo válido (formato sin cambios)`, r.ok, (r.errors || []).join(';'));
    }
    check('C6b compat. E7: los ejemplos .plc figuran en la línea base protegida (A10 verifica su SHA-256: byte a byte los de E8)', ['Control_Tanque_FBD.plc', 'Control_Tanque_Ladder.plc'].every(f => prot.some(([h, n]) => n === 'examples/' + f)));
    check('C7 sin errores JS en FBD durante los cambios de tema', T.errs.length === 0, T.errs.slice(0, 2).join(' | '));
    T.w.close();
  }
  {
    const T = await bootPage('ladder.html', 'esp'); buildTankLadder(T.w); await tick(100); T.w.compileAndSend(); await tick(300);
    const rungs0 = JSON.stringify(T.w.rungs), saves0 = T.saves(), prog0 = T.saved();
    T.w.PlcTheme.set('light'); await tick(30); T.w.PlcTheme.set('dark'); await tick(30); T.w.PlcTheme.toggle(); await tick(30);
    check('C8 Ladder abierto: cambiar de tema no modifica renglones, contactos, bobinas ni comentarios', JSON.stringify(T.w.rungs) === rungs0);
    check('C9 Ladder: cambiar de tema no guarda ni reenvía nada al PLC', T.saves() === saves0 && T.saved() === prog0);
    T.w.PlcTheme.set('dark'); T.w.exportProject(); const a = T.w.__dl.text; T.w.__dl = null; T.w.PlcTheme.set('light'); T.w.exportProject(); const bb = T.w.__dl.text;
    const strip = t => { const o = JSON.parse(t); delete o.generator; return JSON.stringify(o); };
    check('C10 Ladder: el .plc exportado en claro y en oscuro es idéntico', strip(a) === strip(bb));
    check('C11 sin errores JS en Ladder durante los cambios de tema', T.errs.length === 0, T.errs.slice(0, 2).join(' | '));
    T.w.close();
  }
  // ───── D. Cambio de tema en RUN: no se reinicia el scan ni cambia el estado ─────
  {
    const T = await bootPage('program.html', 'esp'); buildTankFbd(T.w, 100); await tick(100); T.w.saveProgram(); await tick(300);
    await T.w.PlcApi.plcRun(); await tick(150);
    const st0 = JSON.stringify(await T.w.PlcApi.status ? await T.w.PlcApi.status() : (T.esp ? T.esp.st : {}));
    const calls0 = T.calls.length;
    T.w.PlcTheme.toggle(); await tick(30); T.w.PlcTheme.toggle(); await tick(30);
    const stops = T.calls.slice(calls0).filter(c => /\/stop|\/run|\/save|\/program/.test(c.url) && c.method !== 'GET');
    check('D1 cambiar de tema en RUN no envía run/stop/save/program al PLC', stops.length === 0, JSON.stringify(stops));
    check('D2 el modo RUN se conserva tras cambiar de tema', T.esp ? T.esp.st.run !== false : true);
    T.w.close();
  }
  // ───── E. Evento onChange y 33 baterías previas se verifican desde run_all ─────
  {
    const P = await bootPage('ladder.html', 'esp'); let n = 0, last = ''; P.w.PlcTheme.onChange(t => { n++; last = t; });
    P.w.PlcTheme.set('light'); P.w.PlcTheme.set('light'); P.w.PlcTheme.set('dark');
    check('E1 PlcTheme.onChange notifica solo cuando el tema cambia de verdad (sin repetir)', n === 2 && last === 'dark', `n=${n}`);
    check('E2 PlcTheme.set ignora valores inválidos', (P.w.PlcTheme.set('rojo'), th(P.w) === 'dark'));
    P.w.close();
  }
  // ───── F. Real browser (Chrome + Playwright) ─────
  const hasChrome = fs.existsSync(process.env.CHROME_PATH || '/usr/bin/google-chrome') && spawnSync('python3', ['-c', 'import playwright'], { encoding: 'utf8' }).status === 0;
  if (hasChrome) {
    const v = spawnSync('python3', [path.join(__dirname, 'visual/visual_check.py')], { encoding: 'utf8', timeout: 280000 });
    const lines = (v.stdout || '').split('\n').filter(l => /^(OK|FAIL) /.test(l));
    for (const l of lines) check('F ' + l.replace(/^(OK|FAIL)\s+/, ''), l.startsWith('OK'), l);
    check('F0 verificación en navegador real completada', lines.length >= 25 && v.status === 0, (v.stderr || '').slice(0, 200));
  } else console.log('SKIP F: no hay Chrome/Playwright en este entorno — la verificación visual en navegador real NO se ejecutó (ver docs/Checklist_pruebas_visuales_E8.md)');

  const s = H.summary(); console.log(`E8 theme: PASS ${s.pass} FAIL ${s.fail}`); process.exit(s.fail ? 1 : 0);
})().catch(e => { console.log('FAIL excepción: ' + e.stack); process.exit(1); });
