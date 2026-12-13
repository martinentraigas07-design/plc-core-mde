/* PLC-CORE-MDE — Interfaz «Alarmas y tendencias» (E9.3). Solo DOM API (sin innerHTML). Consume ScadaSup. */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory(require('./scada_alarm.js'), require('./scada_hist.js'), require('./scada_trend.js'));
  else root.ScadaSupUi = factory(root.ScadaAlarm, root.ScadaHist, root.ScadaTrend);
}(typeof self !== 'undefined' ? self : this, function (AL, HI, TR) {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg';
  var PRIO_L = AL.PRIO, ST_L = { ACTIVE_UNACK: 'ACTIVA · sin reconocer', ACTIVE_ACK: 'ACTIVA · reconocida', RTN_UNACK: 'NORMALIZADA · sin reconocer', NORMAL: 'NORMAL', SHELVED: 'SILENCIADA', DISABLED: 'FUERA DE SERVICIO' };
  var KIND_L = { HH: 'Muy alto (HH)', H: 'Alto (H)', L: 'Bajo (L)', LL: 'Muy bajo (LL)', ON: 'Activo (1)', OFF: 'Inactivo (0)', BADQ: 'Dato no confiable' };
  function h(tag, a, kids) {
    var e = document.createElement(tag); a = a || {};
    Object.keys(a).forEach(function (k) { var v = a[k]; if (v === undefined || v === null || v === false) return; if (k === 'text') e.textContent = v; else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v); else if (k === 'class') e.className = v; else e.setAttribute(k, v === true ? '' : v); });
    (kids || []).forEach(function (c) { if (c) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); }); return e;
  }
  function hm(t) { if (!t) return '—'; var d = new Date(t), p = function (n) { return (n < 10 ? '0' : '') + n; }; return p(d.getDate()) + '/' + p(d.getMonth() + 1) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds()); }
  function fv(v) { if (typeof v === 'boolean') v = v ? 1 : 0; if (typeof v !== 'number' && v !== null && v !== undefined) { v = Number(v); } return v === null || v === undefined || !isFinite(v) ? '—' : (Math.abs(v) >= 100 ? v.toFixed(1) : Math.abs(v) >= 1 ? v.toFixed(2) : String(Math.round(v * 1000) / 1000)); }
  function download(name, text, mime) { var b = new Blob([text], { type: (mime || 'text/csv') + ';charset=utf-8' }), a = h('a', { href: URL.createObjectURL(b), download: name }); document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500); return b.size; }
  function stamp() { var d = new Date(), p = function (n) { return (n < 10 ? '0' : '') + n; }; return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds()); }

  function mount(o) {
    var host = o.root, sup = o.sup, reg = o.registry, log = o.log || function () { }, A = {};
    host.textContent = '';
    var msg = h('div', { 'class': 'note', role: 'status', 'aria-live': 'polite', id: 'sup-msg' });
    function say(t) { msg.textContent = t; log(t); }
    var sub = { alarm: null, shelve: null };

    /* ── resumen global ── */
    var gsum = h('section', { 'class': 'card', id: 'sup-sum', 'aria-label': 'Indicadores globales de alarmas' }), sumRow = h('div', { 'class': 'row' }), acq = h('div', { 'class': 'note', id: 'sup-acq' });
    var ackAll = h('button', { type: 'button', id: 'sup-ackall', text: 'Reconocer todas', onclick: function () { var n = sup.ackAll('operador'); say(n ? n + ' alarma(s) reconocida(s) (acción local del navegador)' : 'No había alarmas por reconocer'); paint(); } });
    gsum.appendChild(h('h2', { text: 'Resumen de alarmas' })); gsum.appendChild(sumRow); gsum.appendChild(h('div', { 'class': 'row', style: 'margin-top:8px' }, [ackAll])); gsum.appendChild(acq);
    var roleBox = h('div', { 'class': 'note', id: 'sup-role', style: 'margin-top:8px' }), takeBtn = h('button', { type: 'button', id: 'sup-takeover', text: 'Tomar el control', style: 'display:none', onclick: function () { takeBtn.disabled = true; sup.takeOver().then(function (ok) { say(ok ? 'Esta pestaña es ahora la ESCRITORA.' : 'No se pudo tomar el control.'); takeBtn.disabled = false; paint(); }); } });
    gsum.appendChild(roleBox); gsum.appendChild(takeBtn);
    function paintRole() {
      var rl = sup.role(), c = sup.coordination ? sup.coordination() : { mode: '', note: '' }, ro = rl === 'reader';
      roleBox.textContent = (ro ? 'PESTAÑA LECTORA: otra pestaña de este navegador guarda alarmas e historial; aquí solo se consulta. Los reconocimientos y cambios de configuración se hacen en la pestaña escritora (o tome el control). ' : '') +
        'Coordinación entre pestañas: ' + c.note + '. Los reconocimientos son locales a este navegador (no se comparten con otros equipos).';
      roleBox.style.borderLeft = ro || c.degraded ? '4px solid var(--warn, #d4a017)' : ''; roleBox.style.paddingLeft = ro || c.degraded ? '8px' : '';
      takeBtn.style.display = ro ? '' : 'none';
      [].forEach.call(host.querySelectorAll('[data-act="ack"],[data-act="unshelve"],[data-act="shelve"],[data-act="enable"],[data-act="disable"],[data-act="del"],#sup-new,#sup-ackall,#sup-form-ok,#al-ok,#hist-clear,#cfg-import'), function (b) { if (ro) { b.disabled = true; b.title = 'Pestaña lectora: acción no disponible'; } else if (b.title === 'Pestaña lectora: acción no disponible') { b.disabled = false; b.title = ''; } });
    }
    function pillS(cls, txt, id) { return h('span', { 'class': 'pill ' + cls, id: id, text: txt }); }
    function paintSummary() {
      var s = sup.summary(), P = ['p-bad', 'p-warn', 'p-warn', 'p-off'];
      sumRow.textContent = '';
      [1, 2, 3, 4].forEach(function (k) { var n = s.byPrio[k]; sumRow.appendChild(pillS(n.active ? P[k - 1] : 'p-off', AL.PRIO[k] + ': ' + n.active + (n.unack ? ' (' + n.unack + ' sin rec.)' : ''), 'sum-p' + k)); });
      sumRow.appendChild(pillS(s.unack ? 'p-bad' : 'p-ok', 'SIN RECONOCER: ' + s.unack, 'sum-unack')); sumRow.appendChild(pillS(s.shelved ? 'p-warn' : 'p-off', 'SILENCIADAS: ' + s.shelved, 'sum-shelved'));
      sumRow.appendChild(pillS(s.disabled ? 'p-warn' : 'p-off', 'FUERA DE SERVICIO: ' + s.disabled, 'sum-dis')); sumRow.appendChild(pillS(s.noData ? 'p-warn' : 'p-off', 'SIN DATO: ' + s.noData, 'sum-nodata'));
      if (s.chatter) sumRow.appendChild(pillS('p-warn', 'CON REBOTE: ' + s.chatter, 'sum-chat'));
      ackAll.disabled = !s.unack || sup.role() === 'reader';
      var hs = sup.hist.stats();
      acq.textContent = 'Adquisición: ESTE navegador, solo con la página abierta (no es adquisición autónoma del PLC). Marcas de tiempo del reloj del navegador. Persistencia: ' +
        (hs.persist === 'persistent' ? 'IndexedDB' : 'SOLO MEMORIA (' + (hs.persistError || 'sin respaldo') + '): se pierde al cerrar') + ' · pestaña ' + (sup.role() === 'writer' || sup.role() === 'single' ? 'escritora' : 'LECTORA (otra pestaña adquiere)') + '.';
    }

    /* ── alarmas ── */
    var cardA = h('section', { 'class': 'card', id: 'sup-alarms' }), fsel = h('select', { id: 'sup-afilter', 'aria-label': 'Filtro de alarmas', onchange: paintAlarms }, [h('option', { value: 'open', text: 'Abiertas (activas o por reconocer)' }), h('option', { value: 'unack', text: 'Solo sin reconocer' }), h('option', { value: 'all', text: 'Todas las configuradas' })]);
    var atb = h('tbody'), aform = h('div', { id: 'sup-aform' });
    cardA.appendChild(h('h2', { text: 'Alarmas' })); cardA.appendChild(h('div', { 'class': 'row' }, [h('label', {}, ['Mostrar ', fsel])]));
    cardA.appendChild(h('table', { id: 'sup-atable' }, [h('thead', {}, [h('tr', {}, ['Prio.', 'Estado', 'Alarma', 'TAG', 'Valor', 'Límite', 'Desde', 'Acciones'].map(function (t) { return h('th', { text: t }); }))]), atb])); cardA.appendChild(aform);
    function tagName(id) { var t = reg.get(id); return t ? t.name : id + ' (inexistente)'; }
    function paintAlarms() {
      var f = fsel.value, rows = sup.alarms.snapshot(Date.now()).filter(function (r) { if (f === 'all') return true; if (f === 'unack') return r.unack; return r.state === 'ACTIVE_UNACK' || r.state === 'ACTIVE_ACK' || r.state === 'RTN_UNACK' || r.state === 'SHELVED'; });
      rows.sort(function (a, b) { return (b.unack - a.unack) || (a.prio - b.prio) || (b.tOn - a.tOn); });
      if (atb.__k === JSON.stringify(rows) && !sub.shelve) return; atb.__k = JSON.stringify(rows); atb.textContent = '';
      if (!rows.length) atb.appendChild(h('tr', {}, [h('td', { colspan: 8, text: f === 'all' ? 'No hay alarmas configuradas. Créelas en «Configuración de alarmas».' : 'No hay alarmas en este filtro.' })]));
      rows.forEach(function (r) {
        var acts = h('td', { 'class': 'sup-acts' });
        if (r.unack) acts.appendChild(h('button', { type: 'button', 'data-act': 'ack', 'data-id': r.id, text: 'Reconocer', onclick: function () { sup.ack(r.id, 'operador'); say(r.name + ': reconocida (local)'); paint(); } }));
        if (r.state === 'SHELVED') acts.appendChild(h('button', { type: 'button', 'data-act': 'unshelve', 'data-id': r.id, text: 'Quitar silencio', onclick: function () { sup.alarms.unshelve(r.id, 'operador', Date.now()); paint(); } }));
        else if (r.state !== 'DISABLED') acts.appendChild(h('button', { type: 'button', 'data-act': 'shelve', 'data-id': r.id, text: 'Silenciar…', onclick: function () { shelveForm(r); } }));
        if (r.state === 'DISABLED') acts.appendChild(h('button', { type: 'button', 'data-act': 'enable', 'data-id': r.id, text: 'Habilitar', onclick: function () { sup.alarms.enable(r.id, 'operador', Date.now()); paint(); } }));
        else acts.appendChild(h('button', { type: 'button', 'data-act': 'disable', 'data-id': r.id, text: 'Fuera de servicio…', onclick: function () { disableForm(r); } }));
        atb.appendChild(h('tr', { 'class': 'sup-r sup-' + r.state, 'data-id': r.id }, [h('td', {}, [h('span', { 'class': 'pill ' + (r.prio === 1 ? 'p-bad' : r.prio === 4 ? 'p-off' : 'p-warn'), text: PRIO_L[r.prio] })]),
          h('td', { text: ST_L[r.state] + (r.shelved ? ' hasta ' + hm(r.shelvedUntil) : '') + (r.disabledReason ? ' · ' + r.disabledReason : '') }), h('td', { text: r.name + (r.noData ? ' ⚠ sin dato' : '') + (r.chatter ? ' ⚠ rebote' : ''), title: r.msg }),
          h('td', { text: tagName(r.tag) }), h('td', { text: r.noData ? '—' : fv(r.value) }), h('td', { text: r.limit === null ? KIND_L[r.kind] : r.kind + ' ' + fv(r.limit) + (r.deadband ? ' (hist. ' + fv(r.deadband) + ')' : '') }), h('td', { text: hm(r.tOn) }), acts]));
      });
    }
    function inlineForm(title, fields, onOk, okLabel) {
      aform.textContent = ''; var f = h('div', { 'class': 'sup-form', role: 'group', 'aria-label': title }); f.appendChild(h('b', { text: title })); var ctl = {};
      fields.forEach(function (d) { ctl[d.k] = d.el; f.appendChild(h('label', {}, [d.label + ' ', d.el])); });
      f.appendChild(h('button', { type: 'button', id: 'sup-form-ok', text: okLabel || 'Aceptar', onclick: function () { try { onOk(ctl); aform.textContent = ''; sub.shelve = null; paint(); } catch (e) { say('No se pudo: ' + e.message); } } }));
      f.appendChild(h('button', { type: 'button', text: 'Cancelar', onclick: function () { aform.textContent = ''; sub.shelve = null; } })); aform.appendChild(f); sub.shelve = true;
    }
    function shelveForm(r) {
      var dur = h('select', { id: 'sh-dur', 'aria-label': 'Duración' }, [['300000', '5 minutos'], ['1800000', '30 minutos'], ['3600000', '1 hora'], ['28800000', '8 horas (máximo)']].map(function (x) { return h('option', { value: x[0], text: x[1] }); }));
      var why = h('input', { type: 'text', id: 'sh-why', maxlength: 80, placeholder: 'motivo (obligatorio)', 'aria-label': 'Motivo' });
      inlineForm('Silenciar «' + r.name + '»', [{ k: 'd', label: 'Duración', el: dur }, { k: 'w', label: 'Motivo', el: why }], function (c) { sup.alarms.shelve(r.id, Number(c.d.value), c.w.value, 'operador', Date.now()); say(r.name + ': silenciada. Volverá a mostrarse al vencer el tiempo si sigue activa.'); }, 'Silenciar');
    }
    function disableForm(r) {
      var why = h('input', { type: 'text', id: 'dis-why', maxlength: 80, placeholder: 'motivo (obligatorio)', 'aria-label': 'Motivo' });
      inlineForm('Sacar de servicio «' + r.name + '»', [{ k: 'w', label: 'Motivo', el: why }], function (c) { sup.alarms.disable(r.id, c.w.value, 'operador', Date.now()); say(r.name + ': fuera de servicio (no se evalúa hasta habilitarla).'); }, 'Sacar de servicio');
    }

    /* ── configuración de alarmas ── */
    var cardC = h('section', { 'class': 'card', id: 'sup-config' }), ctb = h('tbody'), cform = h('div', { id: 'sup-cform' });
    cardC.appendChild(h('h2', { text: 'Configuración de alarmas' }));
    cardC.appendChild(h('div', { 'class': 'note', text: 'Límites con histéresis (banda muerta) y retardos de activación/retorno. Si el dato no es GOOD la alarma NO se evalúa (se marca «sin dato»). El PLC no evalúa estas alarmas: solo este navegador, con la página abierta.' }));
    cardC.appendChild(h('div', { 'class': 'row' }, [h('button', { type: 'button', id: 'sup-new', text: 'Nueva alarma…', onclick: function () { alarmForm(null); } })]));
    cardC.appendChild(h('table', { id: 'sup-ctable' }, [h('thead', {}, [h('tr', {}, ['Id', 'Nombre', 'TAG', 'Tipo', 'Límite', 'Histéresis', 'Retardos', 'Prio.', ''].map(function (t) { return h('th', { text: t }); }))]), ctb])); cardC.appendChild(cform);
    function paintConfig() {
      var list = sup.alarms.list(), k = JSON.stringify(list); if (ctb.__k === k) return; ctb.__k = k; ctb.textContent = '';
      if (!list.length) ctb.appendChild(h('tr', {}, [h('td', { colspan: 9, text: 'Sin alarmas configuradas.' })]));
      list.forEach(function (d) {
        var del = h('button', { type: 'button', 'data-act': 'del', 'data-id': d.id, text: 'Eliminar' });
        del.addEventListener('click', function () { if (del.__c) { sup.alarms.remove(d.id); say('Alarma ' + d.id + ' eliminada'); paint(); } else { del.__c = true; del.textContent = '¿Confirmar?'; setTimeout(function () { del.__c = false; del.textContent = 'Eliminar'; }, 4000); } });
        ctb.appendChild(h('tr', { 'data-id': d.id }, [h('td', { text: d.id }), h('td', { text: d.name }), h('td', { text: tagName(d.tag) }), h('td', { text: KIND_L[d.kind] }), h('td', { text: d.limit === null ? '—' : fv(d.limit) }), h('td', { text: fv(d.deadband) }),
          h('td', { text: d.onDelayMs / 1000 + ' s / ' + d.offDelayMs / 1000 + ' s' }), h('td', { text: PRIO_L[d.priority] + (d.ackRequired ? '' : ' (auto-rec.)') }), h('td', {}, [h('button', { type: 'button', 'data-act': 'edit', 'data-id': d.id, text: 'Editar…', onclick: function () { alarmForm(d); } }), ' ', del])]));
      });
    }
    function alarmForm(d) {
      cform.textContent = ''; var f = h('div', { 'class': 'sup-form', role: 'group', 'aria-label': d ? 'Editar alarma' : 'Nueva alarma' }), C = {};
      function add(k, label, el) { C[k] = el; f.appendChild(h('label', {}, [label + ' ', el])); }
      add('name', 'Nombre', h('input', { type: 'text', id: 'al-name', maxlength: 40, value: d ? d.name : '' }));
      var ts = h('select', { id: 'al-tag' }, reg.list().map(function (t) { return h('option', { value: t.id, text: t.name + ' (' + t.ref + ')' }); })); if (d) ts.value = d.tag; add('tag', 'TAG', ts);
      var ks = h('select', { id: 'al-kind' }, AL.KINDS.map(function (k) { return h('option', { value: k, text: KIND_L[k] }); })); ks.value = d ? d.kind : 'H'; add('kind', 'Tipo', ks);
      add('limit', 'Límite', h('input', { type: 'number', id: 'al-limit', step: 'any', value: d && d.limit !== null ? d.limit : '80' })); add('deadband', 'Histéresis', h('input', { type: 'number', id: 'al-db', step: 'any', min: 0, value: d ? d.deadband : '0' }));
      add('on', 'Retardo de activación (s)', h('input', { type: 'number', id: 'al-on', min: 0, max: 3600, step: 1, value: d ? d.onDelayMs / 1000 : '0' })); add('off', 'Retardo de retorno (s)', h('input', { type: 'number', id: 'al-off', min: 0, max: 3600, step: 1, value: d ? d.offDelayMs / 1000 : '0' }));
      var ps = h('select', { id: 'al-prio' }, [1, 2, 3, 4].map(function (k) { return h('option', { value: k, text: k + ' · ' + PRIO_L[k] }); })); ps.value = d ? d.priority : 2; add('prio', 'Prioridad', ps);
      add('msg', 'Mensaje', h('input', { type: 'text', id: 'al-msg', maxlength: 96, value: d ? d.msg : '' }));
      var ar = h('input', { type: 'checkbox', id: 'al-ack' }); ar.checked = d ? d.ackRequired : true; add('ack', 'Requiere reconocimiento', ar);
      f.appendChild(h('button', { type: 'button', id: 'al-ok', text: d ? 'Guardar' : 'Crear', onclick: function () {
        var def = { name: C.name.value.trim(), tag: C.tag.value, kind: C.kind.value, priority: Number(C.prio.value), deadband: Number(C.deadband.value) || 0, onDelayMs: Math.round(Number(C.on.value) * 1000) || 0, offDelayMs: Math.round(Number(C.off.value) * 1000) || 0, msg: C.msg.value, ackRequired: C.ack.checked };
        if (['HH', 'H', 'L', 'LL'].indexOf(def.kind) >= 0) def.limit = Number(C.limit.value);
        try { if (d) sup.alarms.update(d.id, def); else sup.alarms.add(def); cform.textContent = ''; say('Alarma guardada'); paint(); } catch (e) { say('No se pudo guardar: ' + e.message); }
      } })); f.appendChild(h('button', { type: 'button', text: 'Cancelar', onclick: function () { cform.textContent = ''; } })); cform.appendChild(f);
    }

    /* ── eventos ── */
    var cardE = h('section', { 'class': 'card', id: 'sup-events' }), etb = h('tbody'), etype = h('select', { id: 'ev-type', 'aria-label': 'Tipo de evento', onchange: paintEvents }, [h('option', { value: '', text: 'Todos los eventos' })].concat(Object.keys(AL.EV).map(function (k) { return h('option', { value: AL.EV[k], text: AL.EV[k] }); })));
    cardE.appendChild(h('h2', { text: 'Registro de eventos' })); cardE.appendChild(h('div', { 'class': 'row' }, [h('label', {}, ['Tipo ', etype]), h('button', { type: 'button', id: 'ev-csv', text: 'Exportar CSV', onclick: function () { var n = download('eventos-' + stamp() + '.csv', sup.exportEventsCsv({ type: etype.value || undefined }, { bom: true })); say('Eventos exportados (' + n + ' bytes, UTC)'); } })]));
    cardE.appendChild(h('table', { id: 'ev-table' }, [h('thead', {}, [h('tr', {}, ['Fecha/hora (navegador)', 'Tipo', 'Alarma', 'Prio.', 'Valor', 'Detalle'].map(function (t) { return h('th', { text: t }); }))]), etb]));
    function paintEvents() {
      var ev = sup.alarms.events({ type: etype.value || undefined, limit: 200 }).reverse(), k = ev.length + ':' + (ev[0] ? ev[0].seq : 0) + etype.value; if (etb.__k === k) return; etb.__k = k; etb.textContent = '';
      if (!ev.length) etb.appendChild(h('tr', {}, [h('td', { colspan: 6, text: 'Sin eventos.' })]));
      ev.forEach(function (e) { etb.appendChild(h('tr', { 'data-seq': e.seq }, [h('td', { text: hm(e.t) }), h('td', { text: e.type }), h('td', { text: e.name || '—' }), h('td', { text: e.prio ? PRIO_L[e.prio] : '—' }), h('td', { text: fv(e.v) }), h('td', { text: (e.reason || e.msg || '') + (e.user ? ' · ' + e.user : '') })])); });
    }

    /* ── tendencias ── */
    var cardT = h('section', { 'class': 'card', id: 'sup-trends' }), tagBox = h('div', { 'class': 'sup-tags', role: 'group', 'aria-label': 'TAGs a graficar (máx. 8)' }), sel = [], paused = false, cursorT = null, pausedAt = 0;
    var win = h('select', { id: 'tr-win', 'aria-label': 'Ventana', onchange: paintTrend }, [['60000', '1 min'], ['300000', '5 min'], ['900000', '15 min'], ['3600000', '1 h'], ['21600000', '6 h'], ['86400000', '24 h']].map(function (x, i) { return h('option', { value: x[0], text: x[1], selected: i === 1 }); }));
    var ymode = h('select', { id: 'tr-y', 'aria-label': 'Escala', onchange: paintTrend }, [h('option', { value: 'norm', text: 'Normalizada (cada serie 0–100 %)' }), h('option', { value: 'abs', text: 'Común (mismas unidades)' })]);
    var pbtn = h('button', { type: 'button', id: 'tr-pause', text: 'Pausar', onclick: function () { paused = !paused; pausedAt = Date.now(); pbtn.textContent = paused ? 'Reanudar' : 'Pausar'; paintTrend(); } });
    var svg = document.createElementNS(NS, 'svg'); svg.setAttribute('id', 'tr-svg'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'Gráfico de tendencias'); svg.setAttribute('width', '100%'); svg.setAttribute('height', '320'); svg.style.display = 'block'; svg.style.background = 'var(--bg2)'; svg.style.borderRadius = '6px';
    var gT = document.createElementNS(NS, 'g'); svg.appendChild(gT); var legendEl = h('div', { id: 'tr-legend', 'class': 'note', 'aria-live': 'off' }), trNote = h('div', { 'class': 'note', id: 'tr-note' });
    cardT.appendChild(h('h2', { text: 'Tendencias (adquiridas por este navegador)' })); cardT.appendChild(tagBox);
    cardT.appendChild(h('div', { 'class': 'row' }, [h('label', {}, ['Ventana ', win]), h('label', {}, ['Escala ', ymode]), pbtn,
      h('button', { type: 'button', id: 'tr-csv', text: 'Exportar CSV (largo)', onclick: function () { exportTrend('long'); } }), h('button', { type: 'button', id: 'tr-csvw', text: 'Exportar CSV (ancho, 1 s)', onclick: function () { exportTrend('wide'); } })]));
    cardT.appendChild(svg); cardT.appendChild(legendEl); cardT.appendChild(trNote);
    function selected() { return sel.filter(function (id) { return !!reg.get(id); }); }
    function paintTagBox() {
      var tags = reg.list(), k = tags.map(function (t) { return t.id; }).join(); if (tagBox.__k === k) return; tagBox.__k = k; tagBox.textContent = '';
      tags.forEach(function (t) { var cb = h('input', { type: 'checkbox', 'data-tag': t.id, 'aria-label': t.name }); cb.checked = sel.indexOf(t.id) >= 0;
        cb.addEventListener('change', function () { var i = sel.indexOf(t.id); if (cb.checked && i < 0) { if (sel.length >= 8) { cb.checked = false; say('Máximo 8 series por gráfico'); return; } sel.push(t.id); if (sup.hist.series().indexOf(t.id) < 0) { try { sup.hist.addSeries(t.id); } catch (e) { say(e.message); } } } else if (!cb.checked && i >= 0) sel.splice(i, 1); paintTrend(); });
        tagBox.appendChild(h('label', { 'class': 'sup-tag' }, [cb, ' ' + t.name])); });
    }
    function paintTrend() {
      var span = Number(win.value), t1 = paused ? pausedAt : Date.now(), t0 = t1 - span, ids = selected(), w = Math.max(300, svg.clientWidth || 800);
      var series = ids.map(function (id) { var t = reg.get(id); return { id: id, name: t.name, unit: t.unit, samples: sup.hist.query(id, t0, t1, Math.floor(w / 2)) }; });
      var marks = sup.alarms.events({ type: 'ALM_ACTIVE', since: t0 }).map(function (e) { return { t: e.t, prio: e.prio }; });
      var cs = getComputedStyle(document.documentElement), C = { bg: cs.getPropertyValue('--bg2') || '#111', text: cs.getPropertyValue('--text') || '#ddd', muted: cs.getPropertyValue('--text-mid') || '#999', border: cs.getPropertyValue('--border2') || '#555', grid: cs.getPropertyValue('--border') || '#444', bad: cs.getPropertyValue('--red') || '#d33' };
      var H = Math.max(180, Math.round(svg.clientHeight || 320)); svg.setAttribute('viewBox', '0 0 ' + w + ' ' + H); var info = TR.draw(gT, { w: w, h: H, t0: t0, t1: t1, series: series, mode: ymode.value, colors: C, cursorT: cursorT, marks: marks }); A.trendInfo = info;
      legendEl.textContent = ''; var lg = TR.legend(series);
      lg.forEach(function (l, i) { var v = cursorT !== null ? sup.hist.valueAt(l.id, cursorT) : null; var sw = h('span', { 'class': 'sup-sw', style: 'display:inline-block;width:22px;border-top:3px ' + (l.dash ? 'dashed' : 'solid') + ' ' + l.color + ';vertical-align:middle;margin-right:4px' });
        legendEl.appendChild(h('span', { 'class': 'sup-lg', 'data-tag': l.id, style: 'margin-right:14px;white-space:nowrap' }, [sw, l.name + (cursorT !== null ? ' = ' + (v ? fv(v.v) + (l.unit ? ' ' + l.unit : '') : 'sin dato') : (info.ranges[i] ? ' [' + fv(info.ranges[i].min) + '…' + fv(info.ranges[i].max) + ']' : ''))])); });
      trNote.textContent = (ids.length ? '' : 'Marque uno o más TAGs. ') + 'Eje X: reloj del navegador · ' + (paused ? 'PAUSADO' : 'en vivo') + (cursorT !== null ? ' · cursor ' + hm(cursorT) : ' · pase el puntero sobre el gráfico para leer valores') + '. Tramos sombreados = sin adquisición (página cerrada/suspendida). Una línea cortada = dato sin calidad GOOD.';
    }
    svg.addEventListener('pointermove', function (e) { if (!A.trendInfo) return; var r = svg.getBoundingClientRect(), vb = svg.viewBox.baseVal, x = (e.clientX - r.left) * (vb.width / r.width); var t = A.trendInfo.x2t(x); cursorT = t >= Number(win.value) * 0 && A.trendInfo.plot && x >= A.trendInfo.plot.x && x <= A.trendInfo.plot.x + A.trendInfo.plot.w ? t : null; paintTrend(); });
    svg.addEventListener('pointerleave', function () { cursorT = null; paintTrend(); });
    function exportTrend(kind) {
      var ids = selected(); if (!ids.length) { say('Elija al menos un TAG para exportar'); return; } var t1 = paused ? pausedAt : Date.now(), t0 = t1 - Number(win.value);
      try { var csv = kind === 'wide' ? sup.exportWideCsv(ids, t0, t1, { stepMs: Math.max(1000, Math.ceil((t1 - t0) / 20000 / 1000) * 1000), bom: true }) : sup.exportSeriesCsv(ids, t0, t1, { bom: true });
        var n = download('tendencia-' + kind + '-' + stamp() + '.csv', csv); say('CSV exportado (' + n + ' bytes; horas en UTC; origen: este navegador)'); } catch (e) { say('No se pudo exportar: ' + e.message); }
    }

    /* ── historial ── */
    var cardH = h('section', { 'class': 'card', id: 'sup-hist' }), hstat = h('div', { 'class': 'note', id: 'hist-stat' }), htb = h('tbody');
    cardH.appendChild(h('h2', { text: 'Historial de este navegador' })); cardH.appendChild(hstat);
    cardH.appendChild(h('div', { 'class': 'note', text: 'Se guarda en IndexedDB del navegador (no en la memoria flash del ESP32). Con deadband y latido se escriben solo los cambios relevantes; los datos antiguos se podan por antigüedad y cantidad.' }));
    cardH.appendChild(h('table', { id: 'hist-table' }, [h('thead', {}, [h('tr', {}, ['TAG', 'Intervalo (s)', 'Banda muerta', 'Latido (s)', 'Muestras', ''].map(function (t) { return h('th', { text: t }); }))]), htb]));
    var clr = h('button', { type: 'button', id: 'hist-clear', text: 'Borrar historial…' });
    clr.addEventListener('click', function () { if (clr.__c) { clr.__c = false; clr.textContent = 'Borrar historial…'; sup.hist.clear().then(function () { say('Historial borrado'); paint(); }); } else { clr.__c = true; clr.textContent = '¿Confirmar el borrado?'; setTimeout(function () { clr.__c = false; clr.textContent = 'Borrar historial…'; }, 4000); } });
    var imp = h('input', { type: 'file', accept: 'application/json,.json', id: 'cfg-file', hidden: true, 'aria-label': 'Importar configuración' });
    imp.addEventListener('change', function () { var f = imp.files[0]; if (!f) return; if (f.size > 200000) { say('Archivo demasiado grande'); return; } f.text().then(function (t) { try { sup.loadConfig(JSON.parse(t)); say('Configuración importada'); paint(); } catch (e) { say('Configuración rechazada: ' + e.message); } }); imp.value = ''; });
    cardH.appendChild(h('div', { 'class': 'row' }, [clr, h('button', { type: 'button', id: 'cfg-export', text: 'Exportar configuración (JSON)', onclick: function () { download('supervision-' + stamp() + '.json', JSON.stringify(sup.exportConfig(), null, 1), 'application/json'); say('Configuración exportada'); } }),
      h('button', { type: 'button', id: 'cfg-import', text: 'Importar configuración…', onclick: function () { imp.click(); } }), imp]));
    function paintHist() {
      var hs = sup.hist.stats(), cfg = sup.hist.config(); hstat.textContent = 'Series: ' + hs.series + ' · muestras en memoria: ' + hs.samplesInMemory + ' (≈ ' + Math.round(hs.estimatedBytes / 1024) + ' KiB) · escritas: ' + hs.written + ' · pendientes: ' + hs.pendingWrite + ' · huecos marcados: ' + hs.gaps + ' · podadas: ' + hs.pruned +
        ' · retención: ' + Math.round(cfg.cfg.maxAgeMs / 3600000) + ' h / ' + cfg.cfg.maxPerSeries + ' muestras por serie' + (hs.quotaFull ? ' · ⚠ CUOTA LLENA' : '') + (hs.lastError ? ' · ⚠ ' + hs.lastError : '');
      var k = JSON.stringify(cfg.series) + hs.samplesInMemory; if (htb.__k === k) return; htb.__k = k; htb.textContent = '';
      cfg.series.forEach(function (s) { var t = reg.get(s.tag), rg = sup.hist.range(s.tag);
        var iv = h('input', { type: 'number', min: 0.5, step: 0.5, value: s.intervalMs / 1000, 'aria-label': 'Intervalo' }), db = h('input', { type: 'number', min: 0, step: 'any', value: s.deadband, 'aria-label': 'Banda muerta' }), hb = h('input', { type: 'number', min: 1, step: 1, value: s.heartbeatMs / 1000, 'aria-label': 'Latido' });
        function save() { try { var c = sup.hist.config(); c.series = c.series.map(function (x) { return x.tag === s.tag ? { tag: s.tag, intervalMs: Math.round(Number(iv.value) * 1000), deadband: Number(db.value), heartbeatMs: Math.round(Number(hb.value) * 1000) } : x; }); sup.hist.setConfig(c); say('Serie ' + (t ? t.name : s.tag) + ' actualizada'); } catch (e) { say('No se pudo: ' + e.message); paintHist(); } }
        [iv, db, hb].forEach(function (x) { x.addEventListener('change', save); });
        htb.appendChild(h('tr', { 'data-tag': s.tag }, [h('td', { text: t ? t.name : s.tag }), h('td', {}, [iv]), h('td', {}, [db]), h('td', {}, [hb]), h('td', { text: rg ? String(rg.n) : '0' }), h('td', {}, [h('button', { type: 'button', 'data-act': 'rm', text: 'Dejar de registrar', onclick: function () { sup.hist.removeSeries(s.tag); sel = sel.filter(function (x) { return x !== s.tag; }); tagBox.__k = ''; paint(); } })])]));
      });
      if (!cfg.series.length) htb.appendChild(h('tr', {}, [h('td', { colspan: 6, text: 'Ningún TAG se está registrando. Márquelos en «Tendencias» o en un widget Tendencia.' })]));
    }

    [gsum, cardA, cardC, cardE, cardT, cardH].forEach(function (c) { host.appendChild(c); }); host.appendChild(msg);
    function paint() { paintSummary(); paintAlarms(); paintConfig(); paintEvents(); paintTagBox(); if (!paused) paintTrend(); paintHist(); paintRole(); }
    A.paint = paint; A.sel = function (ids) { sel = ids.slice(0, 8); tagBox.__k = ''; paint(); }; A.setCursor = function (t) { cursorT = t; paintTrend(); };
    paint(); return A;
  }
  return { mount: mount, ST_L: ST_L, KIND_L: KIND_L };
}));
