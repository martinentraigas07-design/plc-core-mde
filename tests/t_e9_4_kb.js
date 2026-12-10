'use strict';
// E9.4 — Base de conocimiento: cada referencia apunta a un ancla/encabezado REAL del manual o de los documentos; acotada y versionada.
const fs = require('fs'), path = require('path');
const K = require('../js/scada/scada_diag_kb.js'), D = require('../js/scada/scada_diag.js');
let pass = 0, fail = 0; const check = (n, ok, d) => { if (ok) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d !== undefined ? ' -> ' + JSON.stringify(d).slice(0, 300) : '')); } };
const root = path.join(__dirname, '..'); const man = fs.readFileSync(path.join(root, 'manual.html'), 'utf8');
const stripTags = s => s.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
const mHeads = {}; man.replace(/<h([1-4])[^>]*>([\s\S]*?)<\/h\1>/g, (_, l, t) => { mHeads[stripTags(t)] = 1; return ''; });
const anchors = {}; man.replace(/\bid="([^"]+)"/g, (_, a) => { anchors[a] = 1; return ''; });
const E = K.entries();
check('K1 la base está versionada (VERSION=' + K.VERSION + ') y acotada (≤ ' + K.MAX_ENTRIES + ' entradas)', K.VERSION === 1 && E.length <= K.MAX_ENTRIES && E.length >= 20, E.length);
check('K2 claves únicas y con formato válido', new Set(E.map(e => e.key)).size === E.length && E.every(e => /^[a-z0-9_.-]{2,40}$/.test(e.key)));
check('K3 cada entrada tiene título, texto breve (≤ ' + K.MAX_TEXT + ' caracteres) y al menos una referencia', E.every(e => e.title && e.text && e.text.length <= K.MAX_TEXT && e.refs.length >= 1), E.filter(e => !(e.text && e.text.length <= K.MAX_TEXT)).map(e => e.key));
let n = 0, bad = [];
E.forEach(e => e.refs.forEach(r => {
  n++;
  if (r.t === 'manual') { if (!anchors[r.a] || !mHeads[r.h]) bad.push([e.key, r]); }
  else if (r.t === 'doc') { const f = path.join(root, r.f); if (!/^docs\/[A-Za-z0-9_]+\.md$/.test(r.f) || !fs.existsSync(f)) { bad.push([e.key, r, 'no existe']); return; }
    const heads = fs.readFileSync(f, 'utf8').split('\n').filter(l => /^#{1,4} /.test(l)).map(l => l.replace(/^#+ /, '').trim()); if (heads.indexOf(r.h) < 0) bad.push([e.key, r, 'encabezado']); }
  else bad.push([e.key, r, 'tipo']);
}));
check('K4 las ' + n + ' referencias apuntan a anclas/encabezados existentes (manual.html y docs/)', bad.length === 0, bad);
const anchorsUsed = new Set(E.flatMap(e => e.refs.filter(r => r.t === 'manual').map(r => r.a)));
check('K5 se usan al menos 3 anclas distintas del manual', anchorsUsed.size >= 3, [...anchorsUsed]);
const textAll = E.map(e => e.text).join(' '); check('K6 los textos no copian párrafos del manual (ninguna frase de 12 palabras coincide)', (() => { const mt = stripTags(man).toLowerCase(); const words = textAll.toLowerCase().replace(/[^a-záéíóúñü0-9 ]/g, ' ').split(/\s+/).filter(Boolean); for (let i = 0; i + 12 <= words.length; i++) if (mt.includes(words.slice(i, i + 12).join(' '))) return false; return true; })());
// todas las claves usadas por reglas incorporadas, ejemplos y análisis estático existen
const used = new Set(); D.BUILTIN.forEach(r => r.kb.forEach(k => used.add(k)));
const exDir = path.join(root, 'examples', 'diagnostico'); fs.readdirSync(exDir).filter(f => /\.json$/.test(f) && !/\.tags\./.test(f)).forEach(f => JSON.parse(fs.readFileSync(path.join(exDir, f), 'utf8')).rules.forEach(r => r.kb.forEach(k => used.add(k))));
const src = fs.readFileSync(path.join(root, 'js', 'scada', 'scada_diag.js'), 'utf8'); (src.match(/\['(?:logic|process|sys|comms|data)\.[a-z_]+'\]/g) || []).forEach(m => used.add(m.slice(2, -2)));
check('K7 toda clave de conocimiento usada por reglas incorporadas, ejemplos o análisis estático existe', [...used].every(k => K.get(k)), [...used].filter(k => !K.get(k)));
check('K8 no hay entradas huérfanas (cada una se usa en alguna regla/ejemplo/análisis)', E.every(e => used.has(e.key)), E.filter(e => !used.has(e.key)).map(e => e.key));
check('K9 una clave inexistente devuelve null (sin inventar contenido)', K.get('no.existe') === null && K.get('__proto__') === null);
console.log('E9.4 base de conocimiento: PASS ' + pass + ' FAIL ' + fail); process.exit(fail ? 1 : 0);
