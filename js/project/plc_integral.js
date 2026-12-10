/* PLC-CORE-MDE — Proyecto integral `plc-core-mde.project` v1 (E9.5-B). Ver docs/Formato_proyecto_integral_E9.md.
 * Este módulo NO tiene acceso a la API del PLC ni a la red: construye, valida, previsualiza y aplica (por callbacks) en el NAVEGADOR.
 * Aplicar jamás envía programas, comandos, salidas ni consignas al PLC. Sin eval/new Function.
 * UMD: navegador (window.PlcIntegral) y Node.
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory(require('../hmi/hmi_model.js'), require('./plc_project.js'), require('../scada/scada_alarm.js'), require('../scada/scada_hist.js'), require('../scada/scada_diag.js'), require('../scada/scada_tagref.js'));
  else root.PlcIntegral = factory(root.HmiModel, root.PlcProject, root.ScadaAlarm, root.ScadaHist, root.ScadaDiag, root.ScadaTagRef);
}(typeof self !== 'undefined' ? self : this, function (HM, PP, AL, HI, DG, TR) {
  'use strict';
  var FORMAT = 'plc-core-mde.project', VERSION = 2, EXT = '.mdeproj.json', MAX_BYTES = 1048576, MAX_DEPTH = 40, MAX_STR = 400000;
  var ORDER = ['plc', 'hmi', 'alarms', 'trends', 'diag', 'sim'];
  var LABEL = { plc: 'Programa PLC', hmi: 'Pantallas HMI, componentes y TAGs', alarms: 'Alarmas', trends: 'Tendencias (configuración)', diag: 'Reglas de diagnóstico', sim: 'Modelo de simulación' };
  var BAD = { '__proto__': 1, 'constructor': 1, 'prototype': 1 };
  /* Claves que NUNCA se importan (ni se exportan): secretos y estado en ejecución. */
  var SECRET = /^(pass(word)?|pin|token|tok|secret|apikey|api_key|ssid|wifi(_?pass(word)?)?|psk|credentials?|armed|arm|lease|session|sid|cmdstate|commandstate|runtime|runtimestate|history|events|ack(s|state)?)$/i;
  var migrations = {                                     // migrations[v] = function (obj) → obj en la versión v+1
    1: function (j) { return j; }                        // v1→v2 (E9.6-C): las secciones no cambian de forma; las citas T000n de alarmas/series (orden de hmi.tags) se convierten a ids persistentes tras sanear el HMI (ver parse)
  };

  /* ── utilidades ── */
  function crc32(str) { var t = crc32.t || (crc32.t = (function () { var a = []; for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; a[n] = c >>> 0; } return a; }())); var c = 0xFFFFFFFF; for (var i = 0; i < str.length; i++) { var ch = str.charCodeAt(i); if (ch < 128) c = t[(c ^ ch) & 255] ^ (c >>> 8); else { var b = unescape(encodeURIComponent(str[i] + (ch >= 0xD800 && ch < 0xDC00 ? str[++i] || '' : ''))); for (var j = 0; j < b.length; j++) c = t[(c ^ b.charCodeAt(j)) & 255] ^ (c >>> 8); } } return ((c ^ 0xFFFFFFFF) >>> 0).toString(16).padStart(8, '0'); }
  function canon(v) {                                    // JSON canónico: claves ordenadas → misma salida byte a byte
    if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
    if (v && typeof v === 'object') return '{' + Object.keys(v).sort().filter(function (k) { return v[k] !== undefined; }).map(function (k) { return JSON.stringify(k) + ':' + canon(v[k]); }).join(',') + '}';
    return JSON.stringify(v);
  }
  /* La sección `plc` conserva el orden de claves con que la produjo PlcProject (su suma de verificación depende de él); es determinista porque PlcProject.build lo es. El resto se canoniza. */
  function canonSections(sec) { return '{' + Object.keys(sec).sort().filter(function (k) { return sec[k] !== undefined; }).map(function (k) { return JSON.stringify(k) + ':' + (k === 'plc' ? JSON.stringify(sec[k]) : canon(sec[k])); }).join(',') + '}'; }
  function canonDoc(o) { return '{' + Object.keys(o).sort().filter(function (k) { return o[k] !== undefined; }).map(function (k) { return JSON.stringify(k) + ':' + (k === 'sections' ? canonSections(o[k]) : canon(o[k])); }).join(',') + '}'; }
  function utf8Len(s) { var n = 0; for (var i = 0; i < s.length; i++) { var c = s.charCodeAt(i); n += c < 128 ? 1 : c < 2048 ? 2 : (c >= 0xD800 && c < 0xDC00 ? (i++, 4) : 3); } return n; }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  /* Recorre el árbol buscando claves peligrosas, profundidad, números no finitos, cadenas enormes. */
  function scan(v, path, depth, st) {
    if (depth > MAX_DEPTH) { st.errs.push('anidamiento excesivo en ' + path); return; }
    if (typeof v === 'string') { if (v.length > MAX_STR) st.errs.push('cadena demasiado larga en ' + path); return; }
    if (typeof v === 'number') { if (!isFinite(v)) st.errs.push('número no finito en ' + path); return; }
    if (!v || typeof v !== 'object') return;
    if (st.n++ > 200000) { st.errs.push('demasiados elementos'); return; }
    Object.keys(v).forEach(function (k) {
      if (BAD[k]) { st.errs.push('clave no permitida «' + k + '» en ' + path); return; }
      scan(v[k], path + '.' + k, depth + 1, st);
    });
  }
  /* Quita (y cuenta) claves secretas/estado en ejecución a cualquier nivel: nunca se aplican. */
  function stripSecrets(v, path, out) {
    if (Array.isArray(v)) { v.forEach(function (x, i) { stripSecrets(x, path + '[' + i + ']', out); }); return; }
    if (!v || typeof v !== 'object') return;
    Object.keys(v).forEach(function (k) { if (SECRET.test(k)) { out.push(path + '.' + k); delete v[k]; } else stripSecrets(v[k], path + '.' + k, out); });
  }
  /* El programa PLC (`plc`) NO se filtra: tiene su propio validador estricto y suma de verificación, y sus claves (p. ej. «events», «session») pueden ser nombres legítimos del diagrama. */
  function stripSections(sec, out) { Object.keys(sec).forEach(function (k) { if (k !== 'plc') { var sub = []; stripSecrets(sec[k], 'sections.' + k, sub); sub.forEach(function (x) { out.push(x); }); } }); }
  function b64(s) { if (typeof atob === 'function') return atob(s); return Buffer.from(s, 'base64').toString('binary'); }
  var SVG_BAD = /<\s*script|<\s*foreignObject|<\s*iframe|<\s*embed|<\s*object|\bon[a-z]+\s*=|javascript:|data:text\/html|<\s*(?:use|image)[^>]+(?:xlink:)?href\s*=\s*["'](?!#)|url\(\s*["']?(?!#)|@import|<!ENTITY|<!DOCTYPE/i;
  function svgSafe(dataUri) { try { var t = b64(dataUri.split(',')[1] || ''); return !SVG_BAD.test(t); } catch (e) { return false; } }
  function cleanImages(v, path, rep) {                  // descarta (vacía) las imágenes SVG no permitidas; el resto de `src` ya lo valida HmiModel
    if (Array.isArray(v)) { v.forEach(function (x, i) { cleanImages(x, path + '[' + i + ']', rep); }); return; }
    if (!v || typeof v !== 'object') return;
    Object.keys(v).forEach(function (k) {
      var x = v[k];
      if (typeof x === 'string' && /^data:image\/svg\+xml;base64,/i.test(x) && !svgSafe(x)) { v[k] = ''; rep.push(path + '.' + k); }
      else cleanImages(x, path + '.' + k, rep);
    });
  }

  /* ── construir ──
     parts: { name, description, plc (objeto plc_project), hmi (proyecto HMI), alarms, trends, diag, sim } — todos opcionales. */
  function build(parts) {
    parts = parts || {}; var sections = {}, ex = [];
    ORDER.forEach(function (k) { if (parts[k] !== undefined && parts[k] !== null) sections[k] = clone(parts[k]); });
    stripSections(sections, ex);                          // jamás se exporta un secreto/estado aunque algún editor lo incluyera
    var o = { format: FORMAT, formatVersion: VERSION, generator: { name: 'PLC-CORE-MDE', toolVersion: parts.toolVersion || '6.9.0-rc.1' }, meta: { name: String(parts.name || 'Proyecto').slice(0, 60), description: String(parts.description || '').slice(0, 400) }, sections: sections };
    o.integrity = { algorithm: 'crc32', covers: 'sections', value: crc32(canonSections(sections)) };
    return o;
  }
  function serialize(o) { return canonDoc(o); }

  /* ── validar secciones (cada una con SU validador existente, sobre copia; nada se aplica aquí) ── */
  function vPlc(s, R) {
    var r = PP.parse(JSON.stringify(s), { maxBytes: 262144 });
    if (!r.ok) { R.errors.push('plc: ' + (r.errors || []).slice(0, 3).join(' | ')); return null; }
    (r.warnings || []).slice(0, 3).forEach(function (w) { R.warnings.push('plc: ' + w); });
    return clone(s);                                      // se conserva el archivo original ya validado (no la versión normalizada del analizador)
  }
  function vHmi(s, R) {
    var r = HM.sanitizeProject(clone(s));
    if (!r.ok) { R.errors.push('hmi: ' + (r.errors || []).slice(0, 3).join(' | ')); return null; }
    (r.errors || []).slice(0, 5).forEach(function (e) { R.warnings.push('hmi (descartado): ' + e); });
    var rep = []; cleanImages(r.project, 'hmi', rep); rep.slice(0, 5).forEach(function (p) { R.warnings.push('hmi: imagen SVG con contenido activo DESCARTADA en ' + p); });
    return r.project;
  }
  function vAlarms(s, R, tagSet) {
    if (!s || s.version !== 1 || !Array.isArray(s.alarms)) { R.errors.push('alarms: formato no reconocido (se esperaba {version:1, alarms:[…]})'); return null; }
    if (s.alarms.length > AL.LIM.ALARMS && AL.LIM.ALARMS) { R.errors.push('alarms: demasiadas alarmas'); return null; }
    var ids = {}, bad = [], n = 0;
    s.alarms.forEach(function (d, i) {
      var e = AL.validateDef(d, function () { return true; }); if (d && ids[d.id]) e.push('id repetido'); if (d) ids[d.id] = 1;
      if (e.length) bad.push('alarma ' + (i + 1) + ': ' + e.join('; ')); else n++;
      if (!e.length && tagSet && d.tag && !tagSet[d.tag] && !tagSet['*']) R.warnings.push('alarms: la alarma «' + d.name + '» usa un TAG que no está en el proyecto (' + d.tag + ')');
    });
    if (bad.length) { R.errors.push('alarms: ' + bad.slice(0, 3).join(' | ')); return null; }
    return clone(s);
  }
  function vTrends(s, R) {
    try { var h = HI.createHistorian({ backend: HI.MemoryBackend() }); h.setConfig(clone(s)); return clone(s); }
    catch (e) { R.errors.push('trends: ' + (e && e.message || e)); return null; }
  }
  function vDiag(s, R) {
    try { var d = DG.createDiag({ kb: function () { return null; } }); d.importText(JSON.stringify(s), { mode: 'replace' }); return clone(s); }
    catch (e) { R.errors.push('diag: ' + (e && e.message || e)); return null; }
  }
  /* Conjunto de TAGs citables: ids persistentes y nombres del HMI ya saneado. Sin HMI en el archivo se acepta cualquier cita ('*'). */
  function tagSetOf(hmi) {
    var set = {}; var tags = hmi && Array.isArray(hmi.tags) ? hmi.tags : null;
    if (!tags || !tags.length) { set['*'] = 1; return set; }
    tags.forEach(function (t) { set[t.name] = 1; set[t.id] = 1; });
    return set;
  }
  function migrateCites(hmi, sec, R) {                    // v1 citaba «T000n» = n-ésimo TAG de hmi.tags; se convierte a los ids persistentes (también tendencias)
    var tags = hmi && Array.isArray(hmi.tags) ? hmi.tags : null; if (!tags || !tags.length) return;
    var mig = TR.migrateV1(tags, sec.alarms && sec.alarms.alarms, sec.trends && sec.trends.series);
    R.warnings.push('formato v1 migrado a v2: las citas de alarmas y tendencias se convirtieron a identificadores persistentes de TAG (' + Object.keys(mig.map).length + ' TAGs)');
    mig.warnings.forEach(function (w) { R.warnings.push('migración: ' + w); });
  }
  var extra = {};                                        // validadores adicionales registrables (p. ej. `sim`, E9.5-C): extra.sim = function (s, R) → objeto limpio | null
  function registerValidator(name, fn) { extra[name] = fn; }

  /* parse(text, opts) → { ok, errors[], warnings[], ignored[], doc, sections:{…limpias…}, preview } — NO modifica nada. */
  function parse(text, opts) {
    opts = opts || {}; var R = { errors: [], warnings: [], ignored: [] };
    function fail() { return { ok: false, errors: R.errors, warnings: R.warnings, ignored: R.ignored, sections: {}, preview: null, integrityFailed: !!R.integrityFailed }; }
    if (typeof text !== 'string') { R.errors.push('el contenido no es texto'); return fail(); }
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    if (utf8Len(text) > (opts.maxBytes || MAX_BYTES)) { R.errors.push('el archivo supera el máximo de ' + (opts.maxBytes || MAX_BYTES) + ' bytes'); return fail(); }
    var j; try { j = JSON.parse(text); } catch (e) { R.errors.push('no es un JSON válido'); return fail(); }
    if (!j || typeof j !== 'object' || Array.isArray(j)) { R.errors.push('el archivo debe ser un objeto JSON'); return fail(); }
    var st = { errs: [], n: 0 }; scan(j, '$', 0, st); if (st.errs.length) { R.errors = R.errors.concat(st.errs.slice(0, 5)); return fail(); }
    if (j.format !== FORMAT) { R.errors.push('formato desconocido (se esperaba ' + FORMAT + ')'); return fail(); }
    if (typeof j.formatVersion !== 'number' || j.formatVersion !== Math.floor(j.formatVersion) || j.formatVersion < 1) { R.errors.push('formatVersion inválida'); return fail(); }
    if (j.formatVersion > VERSION) { R.errors.push('el archivo es de una versión más nueva del formato (v' + j.formatVersion + '); esta aplicación entiende hasta v' + VERSION + '. Actualice la aplicación.'); return fail(); }
    var origVersion = j.formatVersion;
    var v = j.formatVersion; while (v < VERSION) { var m = migrations[v]; if (!m) { R.errors.push('no hay migración desde la versión ' + v); return fail(); } j = m(j); v++; }
    if (!j.sections || typeof j.sections !== 'object' || Array.isArray(j.sections)) { R.errors.push('falta «sections»'); return fail(); }
    var secrets = []; var sec = clone(j.sections); stripSections(sec, secrets);
    secrets.slice(0, 8).forEach(function (p) { R.ignored.push(p + ' (secreto o estado en ejecución: IGNORADO)'); });
    Object.keys(sec).forEach(function (k) { if (ORDER.indexOf(k) < 0 && !extra[k]) R.ignored.push('sections.' + k + ' (sección desconocida: ignorada)'); });
    var integ = j.integrity;
    if (!integ) R.warnings.push('el archivo no trae suma de integridad');
    else if (integ.algorithm !== 'crc32' || integ.value !== crc32(canonSections(j.sections))) { if (!opts.ignoreIntegrity) { R.errors.push('la suma de integridad NO coincide: el archivo está dañado o fue editado a mano (puede importarlo de todos modos si lo confirma explícitamente)'); R.integrityFailed = true; } else R.warnings.push('suma de integridad distinta (importado a pedido)'); }
    var out = {};
    ORDER.forEach(function (k) {
      if (sec[k] === undefined) return;
      var r = null;
      if (k === 'plc') r = vPlc(sec[k], R); else if (k === 'hmi') r = vHmi(sec[k], R); else if (k === 'alarms') r = vAlarms(sec[k], R, tagSetOf(out.hmi));
      else if (k === 'trends') r = vTrends(sec[k], R); else if (k === 'diag') r = vDiag(sec[k], R); else if (k === 'sim') r = extra.sim ? extra.sim(sec[k], R) : (R.warnings.push('sim: este navegador no tiene el motor de simulación; la sección se ignora'), null);
      if (r !== null && r !== undefined) out[k] = r;
      if (k === 'hmi' && r && origVersion === 1) migrateCites(r, sec, R);
    });
    if (R.errors.length) return fail();
    var meta = j.meta && typeof j.meta === 'object' ? { name: String(j.meta.name || '').slice(0, 60), description: String(j.meta.description || '').slice(0, 400) } : { name: '', description: '' };
    var pv = { name: meta.name, sections: {}, excluded: ['contraseñas, PIN y tokens', 'valores en ejecución (E/S, memorias, timers, contadores)', 'estado de comandos', 'historiales de tendencias y eventos de alarma', 'credenciales WiFi'], plcUntouched: 'Importar NO guarda el programa en el PLC ni envía comandos, salidas o consignas.' };
    Object.keys(out).forEach(function (k) {
      var c = out[k], n;
      if (k === 'hmi') n = (c.screens || []).length + ' pantallas, ' + (c.components || []).length + ' componentes, ' + (c.tags || []).length + ' TAGs';
      else if (k === 'alarms') n = c.alarms.length + ' alarmas'; else if (k === 'trends') n = (c.series || []).length + ' series'; else if (k === 'diag') n = (c.rules || []).length + ' reglas';
      else if (k === 'plc') n = (c.editor || '?') + ', ' + (c.project && c.project.name || ''); else n = 'presente';
      pv.sections[k] = { label: LABEL[k], summary: n };
    });
    return { ok: true, errors: [], warnings: R.warnings, ignored: R.ignored, doc: { meta: meta, formatVersion: VERSION }, sections: out, preview: pv };
  }

  /* apply(parsed, targets, which) — transaccional por secciones elegidas.
     targets[k] = { snapshot(): estado previo, apply(sec): aplica (puede lanzar), restore(prev): revierte }. Si algo falla → se revierte TODO lo ya aplicado. */
  function apply(parsed, targets, which) {
    if (!parsed || !parsed.ok) return { ok: false, error: 'no hay un proyecto válido para aplicar', applied: [] };
    var keys = (which && which.length ? which : Object.keys(parsed.sections)).filter(function (k) { return parsed.sections[k] !== undefined; });
    for (var i = 0; i < keys.length; i++) if (!targets[keys[i]]) return { ok: false, error: 'no hay destino para la sección «' + keys[i] + '»', applied: [] };
    var snaps = {}, done = [];
    try { keys.forEach(function (k) { snaps[k] = targets[k].snapshot(); }); } catch (e) { return { ok: false, error: 'no se pudo preparar la reversión: ' + (e && e.message || e), applied: [] }; }
    try { keys.forEach(function (k) { targets[k].apply(clone(parsed.sections[k])); done.push(k); }); }
    catch (e) {
      var rb = []; done.slice().reverse().concat(keys.filter(function (k) { return done.indexOf(k) < 0; })).forEach(function (k) { try { targets[k].restore(snaps[k]); rb.push(k); } catch (e2) { /* se informa abajo */ } });
      return { ok: false, error: 'falló al aplicar «' + (keys[done.length] || '?') + '»: ' + (e && e.message || e) + '. Se revirtió todo.', applied: [], reverted: rb };
    }
    return { ok: true, applied: done };
  }

  return { FORMAT: FORMAT, VERSION: VERSION, EXT: EXT, MAX_BYTES: MAX_BYTES, ORDER: ORDER, LABEL: LABEL, build: build, serialize: serialize, parse: parse, apply: apply, crc32: crc32, canon: canon, canonSections: canonSections, registerValidator: registerValidator, migrations: migrations };
}));
