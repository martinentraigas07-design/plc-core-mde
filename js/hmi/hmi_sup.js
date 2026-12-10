/* PLC-CORE-MDE — HMI: widgets de supervisión (E9.3): «Indicador de alarmas», «Lista de alarmas» y «Tendencia».
 * Se dibujan con DOM API (sin innerHTML). En modo Diseño muestran un EJEMPLO rotulado (no datos reales). En Vista previa / Operación leen el
 * supervisor del navegador (ScadaSup) conectado con HmiSup.attach(). Si no hay supervisor, avisan en lugar de inventar datos.
 * Los datos históricos son los que adquirió ESTE navegador; no hay adquisición autónoma del PLC. Reconocer una alarma aquí es una acción LOCAL
 * (no es un comando al PLC y no usa la concesión de comandos).
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory(require('../scada/scada_trend.js'));
  else root.HmiSup = factory(root.ScadaTrend);
}(typeof self !== 'undefined' ? self : this, function (TR) {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg', sup = null, reg = null;
  var PRIO_L = { 1: 'CRÍTICA', 2: 'ALTA', 3: 'MEDIA', 4: 'BAJA' }, PRIO_TOK = { 1: '@bad', 2: '@accent', 3: '@info', 4: '@muted' };
  var ST_L = { ACTIVE_UNACK: 'ACTIVA', ACTIVE_ACK: 'RECONOCIDA', RTN_UNACK: 'NORMALIZADA SIN RECONOCER', NORMAL: 'NORMAL', SHELVED: 'SILENCIADA', DISABLED: 'FUERA DE SERVICIO' };
  function el(n, a, p) { var e = document.createElementNS(NS, n); if (a) for (var k in a) e.setAttribute(k, a[k]); if (p) p.appendChild(e); return e; }
  function T(p, x, y, s, a) { var t = el('text', Object.assign({ x: x, y: y, 'dominant-baseline': 'central' }, a || {}), p); t.textContent = s; return t; }
  function cut(s, n) { s = String(s); return s.length > n ? s.slice(0, Math.max(1, n - 1)) + '…' : s; }
  function hm(t) { if (!t) return '—'; var d = new Date(t), p = function (n) { return (n < 10 ? '0' : '') + n; }; return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds()); }
  function clear(g) { while (g.firstChild) g.removeChild(g.firstChild); }
  function fv(v) { if (typeof v === 'boolean') v = v ? 1 : 0; if (typeof v !== 'number' && v !== null && v !== undefined) { v = Number(v); } return v === null || v === undefined || !isFinite(v) ? '—' : (Math.abs(v) >= 100 ? v.toFixed(1) : Math.abs(v) >= 1 ? v.toFixed(2) : String(Math.round(v * 1000) / 1000)); }

  function summaryOf(live) { return live ? sup.summary() : { total: 4, active: 3, unack: 2, rtnUnack: 1, shelved: 0, disabled: 0, noData: 0, chatter: 0, byPrio: { 1: { active: 1, unack: 1 }, 2: { active: 1, unack: 1 }, 3: { active: 1, unack: 0 }, 4: { active: 0, unack: 0 } }, top: 1, flash: true }; }

  function drawBar(g, p, w, h, env, live) {
    var s = summaryOf(live), fs = Math.max(10, Math.min(p.fs && p.fs > 6 ? p.fs : 16, h * 0.4)), x = 8, cw = (w - 16) / 4;
    [1, 2, 3, 4].forEach(function (k, i) {
      var n = s.byPrio[k].active, u = s.byPrio[k].unack, c = env.col(PRIO_TOK[k]), bx = 8 + i * cw;
      var r = el('rect', { x: bx + 2, y: 6, width: cw - 6, height: h - 12, rx: 6, fill: n ? c : 'none', 'fill-opacity': n ? 0.22 : 0, stroke: c, 'stroke-width': n ? 2.5 : 1, 'stroke-dasharray': n ? '' : '3 3' }, g);
      if (live && u && env.mode === 'run') r.setAttribute('class', 'hmi-flash');
      T(g, bx + cw / 2 - 1, 6 + (h - 12) * 0.34, String(n), { 'text-anchor': 'middle', 'font-size': fs * 1.15, 'font-weight': 'bold', fill: env.col(p.fc), 'font-family': 'ui-monospace,Consolas,monospace' });
      T(g, bx + cw / 2 - 1, 6 + (h - 12) * 0.74, cut(PRIO_L[k] + (u ? ' · ' + u + ' s/rec.' : ''), Math.floor((cw - 8) / (fs * 0.5))), { 'text-anchor': 'middle', 'font-size': Math.max(9, fs * 0.62), fill: env.col(p.fc) });
    });
    var parts = []; if (s.shelved) parts.push(s.shelved + ' silenciada(s)'); if (s.disabled) parts.push(s.disabled + ' fuera de servicio'); if (s.noData) parts.push(s.noData + ' sin dato'); if (s.chatter) parts.push(s.chatter + ' con rebote');
    if (parts.length && h >= 44) { /* línea de avisos bajo el indicador cuando hay alto */ }
    var t = el('title', null, g); t.textContent = 'Alarmas activas por prioridad' + (parts.length ? ' · ' + parts.join(' · ') : '') + (live ? '' : ' (EJEMPLO de diseño)');
    if (!live) T(g, w - 6, h - 5, 'ejemplo', { 'text-anchor': 'end', 'font-size': 9, fill: env.col('@muted') });
  }

  var SAMPLE_ROWS = [{ id: 'A0001', name: 'Nivel muy alto', prio: 1, state: 'ACTIVE_UNACK', value: 96.2, tOn: 0, unack: true, noData: false }, { id: 'A0002', name: 'Temperatura alta', prio: 2, state: 'ACTIVE_ACK', value: 71.5, tOn: 0, unack: false, noData: false },
    { id: 'A0003', name: 'Presión baja', prio: 3, state: 'RTN_UNACK', value: 3.4, tOn: 0, unack: true, noData: false }];
  function drawList(g, p, w, h, env, live) {
    var fs = Math.max(9, Math.min(p.fs && p.fs > 6 ? p.fs : 13, 22)), rh = Math.round(fs * 1.9), hh = rh, maxRows = Math.max(1, Math.min(p.rows | 0 || 8, Math.floor((h - hh - 4) / rh)));
    var rows = live ? sup.alarms.snapshot(Date.now()) : SAMPLE_ROWS.map(function (r) { return Object.assign({ shelved: false, active: r.state !== 'RTN_UNACK' }, r); });
    var mode = p.show || 'active';
    rows = rows.filter(function (r) { if (r.state === 'DISABLED') return mode === 'all'; if (mode === 'all') return true; if (mode === 'unack') return r.unack; return r.state === 'ACTIVE_UNACK' || r.state === 'ACTIVE_ACK' || r.state === 'RTN_UNACK'; });
    rows.sort(function (a, b) { return (b.unack - a.unack) || (a.prio - b.prio) || (b.tOn - a.tOn); });
    var az = Math.min(118, Math.max(74, w * 0.18)), cw = [0.14, 0.2, 0.32, 0.16, 0.18], x0 = 6, cx = []; var acc = x0; cw.forEach(function (f) { cx.push(acc); acc += f * (w - 12 - az); });   // az: zona fija de acciones a la derecha (no se pisa con las columnas)
    var hdr = el('rect', { x: 0, y: 0, width: w, height: hh, fill: env.col('@panel2') }, g);
    ['Prioridad', 'Estado', 'Alarma', 'Valor', 'Desde'].forEach(function (t, i) { T(g, cx[i], hh / 2, t, { 'font-size': Math.max(9, fs * 0.85), 'font-weight': 'bold', fill: env.col('@muted') }); });
    var okAck = live && env.mode === 'run';
    var ab = el('g', { 'class': okAck ? 'hmi-sup-act' : '', style: okAck ? 'cursor:pointer' : '' }, g), bw = az - 6;
    el('rect', { x: w - bw - 4, y: 3, width: bw, height: hh - 6, rx: 4, fill: 'none', stroke: env.col('@border'), 'stroke-width': 1 }, ab); T(ab, w - bw / 2 - 4, hh / 2, (w < 420 ? 'Rec. todas' : 'Reconocer todas'), { 'text-anchor': 'middle', 'font-size': Math.max(8, Math.min(fs * 0.8, (bw - 6) / 8)), fill: env.col(p.fc) });
    if (okAck) ab.addEventListener('click', function (e) { e.stopPropagation(); sup.ackAll('operador'); env.refresh(); });
    var shown = rows.slice(0, maxRows);
    if (!rows.length) T(g, w / 2, hh + (h - hh) / 2, mode === 'unack' ? 'No hay alarmas sin reconocer' : 'No hay alarmas activas', { 'text-anchor': 'middle', 'font-size': fs, fill: env.col('@muted') });
    shown.forEach(function (r, i) {
      var y = hh + i * rh, c = env.col(PRIO_TOK[r.prio]);
      if (r.unack) el('rect', { x: 0, y: y, width: w, height: rh, fill: c, 'fill-opacity': 0.14 }, g);
      el('rect', { x: 0, y: y + 2, width: 5 + (5 - r.prio) * 2, height: rh - 4, fill: c }, g);          // barra: más ancha = más prioritaria (no depende solo del color)
      el('line', { x1: 0, x2: w, y1: y + rh, y2: y + rh, stroke: env.col('@border'), 'stroke-opacity': 0.4 }, g);
      var cpc = Math.max(4, Math.floor((w - 12) * 0.26 / (fs * 0.55)));
      T(g, cx[0] + 12, y + rh / 2, cut(PRIO_L[r.prio], Math.floor((w - 12) * 0.12 / (fs * 0.55))), { 'font-size': fs * 0.85, 'font-weight': 'bold', fill: env.col(p.fc) });
      T(g, cx[1], y + rh / 2, cut(ST_L[r.state] || r.state, cpc), { 'font-size': fs * 0.85, 'font-weight': r.unack ? 'bold' : 'normal', fill: env.col(p.fc) });
      T(g, cx[2], y + rh / 2, cut(r.name + (r.noData ? ' (sin dato)' : ''), Math.floor((w - 12) * 0.30 / (fs * 0.55))), { 'font-size': fs, fill: env.col(p.fc) });
      T(g, cx[3], y + rh / 2, r.noData ? '—' : fv(r.value), { 'font-size': fs, 'font-family': 'ui-monospace,Consolas,monospace', fill: env.col(p.fc) });
      T(g, cx[4], y + rh / 2, hm(r.tOn || (live ? 0 : Date.now())), { 'font-size': fs * 0.9, fill: env.col('@muted'), 'font-family': 'ui-monospace,Consolas,monospace' });
      if (r.unack) {
        var bg = el('g', { 'class': okAck ? 'hmi-sup-act' : '', style: okAck ? 'cursor:pointer' : '' }, g); var bx = w - az + 1, bww = az - 6;
        el('rect', { x: bx, y: y + 3, width: bww, height: rh - 6, rx: 4, fill: env.col('@panel'), stroke: c, 'stroke-width': 1.5 }, bg); T(bg, bx + bww / 2, y + rh / 2, 'Reconocer', { 'text-anchor': 'middle', 'font-size': Math.max(9, fs * 0.8), fill: env.col(p.fc) });
        if (okAck) bg.addEventListener('click', function (e) { e.stopPropagation(); sup.ack(r.id, 'operador'); env.refresh(); });
      }
    });
    if (rows.length > shown.length) T(g, w - 6, h - 8, '+' + (rows.length - shown.length) + ' más…', { 'text-anchor': 'end', 'font-size': 10, fill: env.col('@muted') });
    if (!live) T(g, 6, h - 8, 'ejemplo de diseño', { 'font-size': 9, fill: env.col('@muted') });
  }

  /* Diagnósticos (E9.4): lista de los diagnósticos ACTIVOS del motor experto. Solo lectura: no hay controles que actúen sobre el PLC. */
  var SAMPLE_DIAG = [{ key: 'D0001#1', severity: 'critical', title: 'Sensores de nivel contradictorios', since: 0, dataLost: false }, { key: 'D0002#1', severity: 'warning', title: 'Bomba sin confirmación de caudal', since: 0, dataLost: false }, { key: 'S0004#1', severity: 'info', title: 'PLC en STOP', since: 0, dataLost: false }];
  function drawDiag(g, p, w, h, env, live) {
    var fs = Math.max(9, Math.min(p.fs && p.fs > 6 ? p.fs : 13, 22)), rh = Math.round(fs * 1.9), maxRows = Math.max(1, Math.min(p.rows | 0 || 6, Math.floor((h - rh - 4) / rh)));
    var rows = live && sup.diag ? sup.diag.list() : SAMPLE_DIAG, SL = { critical: 'CRÍTICO', warning: 'AVISO', info: 'INFO' }, SC = { critical: '@bad', warning: '@accent', info: '@muted' };
    el('rect', { x: 0, y: 0, width: w, height: rh, fill: env.col('@panel2') }, g);
    T(g, 8, rh / 2, 'Diagnósticos' + (live ? ' (' + rows.length + ')' : ''), { 'font-size': Math.max(9, fs * 0.9), 'font-weight': 'bold', fill: env.col('@muted') });
    var shown = rows.slice(0, maxRows);
    if (!shown.length) T(g, w / 2, rh + (h - rh) / 2, 'Sin diagnósticos activos', { 'text-anchor': 'middle', 'font-size': fs, fill: env.col('@muted') });
    shown.forEach(function (r, i) {
      var y = rh + i * rh, c = env.col(SC[r.severity] || '@muted');
      el('line', { x1: 0, x2: w, y1: y + rh, y2: y + rh, stroke: env.col('@border'), 'stroke-opacity': 0.4 }, g);
      el('rect', { x: 6, y: y + 4, width: 4, height: rh - 8, rx: 2, fill: c }, g);
      T(g, 16, y + rh / 2, SL[r.severity] || r.severity, { 'font-size': fs * 0.85, 'font-weight': 'bold', fill: c });
      T(g, 16 + fs * 6.2, y + rh / 2, cut(r.title + (r.dataLost ? ' (sin dato)' : ''), Math.floor((w - 24 - fs * 10) / (fs * 0.55))), { 'font-size': fs, fill: env.col(p.fc) });
      T(g, w - 6, y + rh / 2, hm(r.since || r.detectedAt || (live ? 0 : Date.now())), { 'text-anchor': 'end', 'font-size': fs * 0.9, fill: env.col('@muted'), 'font-family': 'ui-monospace,Consolas,monospace' });
    });
    if (rows.length > shown.length) T(g, w - 6, h - 8, '+' + (rows.length - shown.length) + ' más…', { 'text-anchor': 'end', 'font-size': 10, fill: env.col('@muted') });
    if (!live) T(g, 6, h - 8, 'ejemplo de diseño', { 'font-size': 9, fill: env.col('@muted') });
  }

  function drawTrend(g, p, w, h, env, live) {
    var win = Math.max(10, Math.min(86400, p.win || 300)) * 1000, now = Date.now(), series = [], names = String(p.tlist || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean).slice(0, 8);
    var C = { bg: env.col('@panel2'), text: env.col(p.fc), muted: env.col('@muted'), border: env.col('@border'), grid: env.col('@border'), bad: env.col('@bad') };
    var legendH = 18, marks = [];
    if (live) {
      names.forEach(function (n) { var t = reg && reg.byName(n); if (t) { var hs = sup.hist; if (hs.series().indexOf(t.id) < 0) { try { hs.addSeries(t.id); } catch (e) { /* límite de series */ } } series.push({ id: t.id, name: t.name, unit: t.unit, samples: hs.raw(t.id, now - win, now), min: undefined }); } });
      sup.alarms.events({ type: 'ALM_ACTIVE', since: now - win }).forEach(function (e) { marks.push({ t: e.t, prio: e.prio }); });
    } else {
      for (var k = 0; k < 3; k++) { var a = []; for (var i = 0; i <= 60; i++) a.push([now - win + win * i / 60, 50 + Math.sin(i / 6 + k * 2) * (20 - k * 4), 0]); series.push({ id: 'x' + k, name: 'Serie ' + (k + 1), unit: '', samples: a }); }
    }
    var o = TR.draw(g, { w: w, h: h - legendH, t0: now - win, t1: now, series: series, mode: p.ymode || 'norm', colors: C, marks: marks });
    var lg = TR.legend(series), lx = 6; if (!series.length) T(g, w / 2, (h - legendH) / 2, live ? 'Elija los TAGs en el inspector (Datos)' : 'Sin series', { 'text-anchor': 'middle', 'font-size': 13, fill: C.muted });
    lg.forEach(function (l) { var tw = Math.min(150, 26 + l.name.length * 6.2); if (lx + tw > w) return; var ln = el('line', { x1: lx, x2: lx + 20, y1: h - 9, y2: h - 9, stroke: l.color, 'stroke-width': 2.2 }, g); if (l.dash) ln.setAttribute('stroke-dasharray', l.dash); T(g, lx + 24, h - 9, cut(l.name, 20), { 'font-size': 10, fill: C.text }); lx += tw; });
    if (!live) T(g, w - 6, h - 9, 'ejemplo de diseño', { 'text-anchor': 'end', 'font-size': 9, fill: C.muted });
    else T(g, w - 6, h - 9, 'adquirido por este navegador', { 'text-anchor': 'end', 'font-size': 9, fill: C.muted });
    return o;
  }

  /* Punto de entrada del renderizador. env: { col, mode:'edit'|'run' } */
  function draw(type, g, p, w, h, env) {
    var st = g.__sup || (g.__sup = { at: 0, key: '' }), now = Date.now(), live = !!sup && env.mode === 'run';
    var gap = type === 'trend' ? (Math.max(10, p.win || 300) <= 300 ? 500 : 1000) : 700;
    var key = type + '|' + w + '|' + h + '|' + (p.rows || '') + '|' + (p.show || '') + '|' + (p.win || '') + '|' + (p.tlist || '') + '|' + (p.ymode || '') + '|' + p.fc + '|' + p.fs + '|' + live + '|' + (env.themeKey || '');
    if (st.key === key && now - st.at < gap) return; st.key = key; st.at = now;
    var local = { col: env.col, mode: env.mode, refresh: function () { st.at = 0; draw(type, g, p, w, h, env); } };
    clear(g);
    if (env.mode === 'run' && !sup) { T(g, w / 2, h / 2, 'Supervisión no disponible en esta página', { 'text-anchor': 'middle', 'font-size': 13, fill: env.col('@muted') }); return; }
    if (type === 'alarmbar') drawBar(g, p, w, h, local, live); else if (type === 'alarmlist') drawList(g, p, w, h, local, live); else if (type === 'trend') drawTrend(g, p, w, h, local, live); else if (type === 'diaglist') drawDiag(g, p, w, h, local, live);
  }
  return { attach: function (s, r) { sup = s; reg = r; }, detach: function () { sup = null; reg = null; }, draw: draw, PRIO_L: PRIO_L, ST_L: ST_L };
}));
