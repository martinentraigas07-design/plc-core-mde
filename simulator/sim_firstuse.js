/* PLC-CORE-MDE — Recorrido de primer uso y galería de ejemplos en la página de Inicio (E9.6, §6). SOLO SIMULADOR WEB: no entra en firmware/data.
 * Se muestra únicamente dentro del simulador (window.parent.__PLC_SHELL). Nueve pasos, cada uno con un botón que lleva a la página correcta; las marcas «hecho» son una ayuda
 * personal guardada en este navegador (localStorage, si está disponible). Los cinco ejemplos se abren SIN buscar archivos: la galería abre la vista previa del proyecto en SCADA → Proyecto. */
(function () {
  'use strict';
  var sh = null; try { sh = window.parent && window.parent.__PLC_SHELL; } catch (e) { sh = null; }
  if (!sh || typeof sh.go !== 'function') return;
  var KEY = 'plc-core-mde.firstuse.v1', EX = [['tanque', 'Tanque con bomba y válvulas'], ['porton', 'Portón corredizo'], ['cinta', 'Cinta transportadora'], ['semaforo', 'Semáforo'], ['maquina', 'Horno / máquina']];
  var STEPS = [
    ['Mirar la galería de ejemplos', 'Elija uno de los cinco proyectos completos (programa, pantalla HMI, alarmas, tendencias, diagnóstico y modelo del proceso).', 'Abrir la galería', function () { sh.go('scada.html', 'proj'); }],
    ['Abrir un ejemplo', 'En «Proyecto» pulse «Abrir» en el ejemplo. Verá una vista previa; nada cambia hasta que confirme.', 'Abrir el tanque', function () { sh.go('scada.html', 'proj=tanque'); }],
    ['Ver el programa', 'El programa del ejemplo queda en el espacio de trabajo. Ábralo en el editor para leerlo (no se ejecuta).', 'Ir al editor FBD', function () { sh.go('program.html'); }],
    ['Cargarlo en el PLC simulado', 'Con «Cargar en el simulador» el programa queda cargado y DETENIDO (STOP).', 'Ir a Proyecto', function () { sh.go('scada.html', 'proj'); }],
    ['Ejecutar el PLC simulado', 'Poner el PLC en RUN es una acción aparte. Use el botón RUN de Inicio.', 'Ir a Monitor', function () { sh.go('monitor.html'); }],
    ['Iniciar el proceso simulado', 'En «Procesos» pulse «Iniciar»: el modelo mueve las entradas del PLC a partir de sus salidas.', 'Ir a Procesos', function () { sh.go('procesos.html'); }],
    ['Ver la pantalla SCADA/HMI', 'Observe los TAGs, la pantalla y las alarmas con el proceso en marcha.', 'Ir a SCADA', function () { sh.go('scada.html'); }],
    ['Provocar una falla simulada', 'En «Procesos» active una falla SIMULADA y observe cómo reaccionan las alarmas y el diagnóstico (que solo ve lo que el PLC observa).', 'Ir a Procesos', function () { sh.go('procesos.html'); }],
    ['Guardar su trabajo', 'En SCADA → Proyecto use «Exportar proyecto completo»: un solo archivo con todo. Para su propio proceso use el editor visual de «Procesos».', 'Ir a Proyecto', function () { sh.go('scada.html', 'proj'); }]
  ];
  function h(tag, a, kids) { var e = document.createElement(tag); a = a || {}; Object.keys(a).forEach(function (k) { var v = a[k]; if (v === undefined || v === null || v === false) return; if (k === 'text') e.textContent = v; else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v); else e.setAttribute(k, v === true ? '' : v); }); (kids || []).forEach(function (c) { if (c) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); }); return e; }
  var done = {}; try { done = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { done = {}; }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(done)); } catch (e) { /* sin almacenamiento: las marcas valen solo en esta página */ } }
  function build() {
    var host = document.querySelector('.menu-grid'); if (!host || document.getElementById('fu-guide')) return;
    var box = h('section', { id: 'fu-guide', 'aria-labelledby': 'fu-h', 'class': 'fu-guide' });
    var n = STEPS.filter(function (s, i) { return done['s' + i]; }).length;
    var det = h('details', { id: 'fu-det', open: n === 0 ? true : null }, [h('summary', { id: 'fu-h', text: 'Primeros pasos (9 pasos) — ' + n + ' de 9 hechos' })]);
    var gal = h('div', { id: 'fu-gal', 'class': 'fu-row', role: 'group', 'aria-label': 'Ejemplos' }, [h('strong', { text: 'Abrir un ejemplo ahora: ' })]);
    EX.forEach(function (x) { gal.appendChild(h('button', { type: 'button', id: 'fu-ex-' + x[0], onclick: function () { sh.go('scada.html', 'proj=' + x[0]); }, text: x[1] })); });
    det.appendChild(gal);
    var ol = h('ol', { id: 'fu-steps' });
    STEPS.forEach(function (s, i) {
      var cb = h('input', { type: 'checkbox', id: 'fu-c' + i, checked: done['s' + i] ? true : null, 'aria-label': 'Paso ' + (i + 1) + ' hecho' });
      cb.addEventListener('change', function () { done['s' + i] = cb.checked; save(); var m = STEPS.filter(function (q, j) { return done['s' + j]; }).length; document.getElementById('fu-h').textContent = 'Primeros pasos (9 pasos) — ' + m + ' de 9 hechos'; });
      ol.appendChild(h('li', null, [h('label', { 'for': 'fu-c' + i }, [cb, h('strong', { text: ' ' + s[0] })]), h('div', { 'class': 'fu-desc', text: s[1] }), h('button', { type: 'button', id: 'fu-b' + i, onclick: s[3], text: s[2] })]));
    });
    det.appendChild(ol); det.appendChild(h('p', { 'class': 'fu-note', text: 'Esto es un simulador educativo/experimental: no es un PLC certificado ni sirve para proteger personas o máquinas.' }));
    box.appendChild(det); host.parentNode.insertBefore(box, host.nextSibling);
    var st = document.createElement('style'); st.textContent = '.fu-guide{max-width:960px;margin:18px auto;padding:10px 14px;border:1px solid var(--border2);border-radius:8px;background:var(--panel);color:var(--text);font:14px/1.5 system-ui,sans-serif;position:relative;z-index:1}.fu-guide summary{cursor:pointer;font-weight:700}.fu-row{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin:8px 0}.fu-guide button{background:var(--panel2);color:var(--text);border:1px solid var(--border2);border-radius:6px;padding:4px 10px;cursor:pointer;font:inherit}.fu-guide li{margin:8px 0}.fu-desc{color:var(--text-mid);margin:2px 0 4px 24px}.fu-guide li button{margin-left:24px}.fu-note{color:var(--text-mid);font-size:12px}'; document.head.appendChild(st);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build); else build();
}());
