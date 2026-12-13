// =============================================================
// PLC-CORE-MDE Project
// Copyright (c) 2026 Martín Entraigas / PLC-CORE-MDE
// sim_panel.js — v2 (IR-based simulator, Fase 1)
//
// Panel flotante de IO del simulador.
// Se inyecta en program.html, ladder.html y monitor.html.
//
// NO modifica la UI existente — se agrega encima como overlay.
// Refresca a 10Hz leyendo SimState directamente.
//
// Secciones:
//   Header  — modo RUN/STOP + scan counter
//   INPUTS  — toggle DI0, DI1 (SimState.inputs[])
//   ANALOG  — slider AI0 0-4095 (SimState.analog[])
//   OUTPUTS — LEDs DO0-DO3 + barras PWM (SimState.outputs[])
//   TIMERS  — estado Q + ET de cada timer node activo
//   COUNTERS— estado Q + CV/PV de cada counter node activo
// =============================================================

// sim_panel.js opera sin 'use strict' global para no interferir
// con editores existentes. Las funciones expuestas son globales
// por diseño — los editores las llaman por nombre.

// =============================================================
// simPanelInject — crea el panel y lo agrega al DOM
// =============================================================
function simPanelInject() {
  if (document.getElementById('sim-panel')) return; // idempotente

  const panel = document.createElement('div');
  panel.id = 'sim-panel';
  panel.innerHTML = `
    <div class="sim-panel-inner" id="sim-panel-inner">

      <!-- Header -->
      <div class="sim-section-title" id="sim-drag-handle">
        <span class="sim-dot" id="sim-run-dot"></span>
        <span style="font-size:9px;letter-spacing:3px;">SIMULATOR</span>
        <span class="sim-mode-tag" id="sim-mode-tag">STOP</span>
        <button class="sim-collapse-btn" id="sim-collapse-btn" title="Colapsar">▲</button>
        <button class="sim-collapse-btn" id="sim-close-btn" title="Cerrar la consola (se recupera con el botón «Consola E/S» de la barra superior)" aria-label="Cerrar la consola de E/S" hidden>✕</button>
      </div>

      <div id="sim-panel-body">

        <!-- INPUTS -->
        <div class="sim-sub-title">ENTRADAS DIGITALES</div>
        <div class="sim-io-row">
          <button class="sim-input-btn off" id="sim-in-0"
                  onclick="simToggleInput(0)"
                  onmousedown="simPressInput(0,true)"
                  onmouseup="simPressInput(0,false)"
                  onmouseleave="simPressInput(0,false)"
                  ontouchstart="simPressInput(0,true)"
                  ontouchend="simPressInput(0,false)">
            <span class="sim-led" id="sim-led-in0"></span>
            <span>DI0</span>
            <span class="sim-tag">input1</span>
          </button>
          <button class="sim-input-btn off" id="sim-in-1"
                  onclick="simToggleInput(1)"
                  onmousedown="simPressInput(1,true)"
                  onmouseup="simPressInput(1,false)"
                  onmouseleave="simPressInput(1,false)"
                  ontouchstart="simPressInput(1,true)"
                  ontouchend="simPressInput(1,false)">
            <span class="sim-led" id="sim-led-in1"></span>
            <span>DI1</span>
            <span class="sim-tag">input2</span>
          </button>
        </div>
        <div class="sim-hint">Click = toggle | Mantener = momentáneo</div>

        <!-- ANALOG -->
        <div class="sim-sub-title" style="margin-top:8px;">ENTRADA ANALÓGICA</div>
        <div class="sim-analog-row">
          <div class="sim-analog-header">
            <span>AI0 <span class="sim-tag">analog1</span></span>
            <span id="sim-ai-val" style="color:var(--accent2);">0</span>
          </div>
          <input type="range" min="0" max="4095" value="0" id="sim-ai-0"
                 class="sim-slider"
                 oninput="simSetAnalog(0, parseInt(this.value))">
          <div class="sim-scale-marks">
            <span>0</span><span>2048</span><span>4095</span>
          </div>
        </div>

        <!-- E10: RUN/STOP (solo en el contenedor) y comandos virtuales del proyecto -->
        <div id="sim-runrow" class="sim-runrow" hidden>
          <button type="button" class="sim-run-btn run" id="sim-run-btn" title="Ejecutar el PLC simulado (RUN)">▶ RUN</button>
          <button type="button" class="sim-run-btn stop" id="sim-stop-btn" title="Detener el PLC simulado (STOP)">■ STOP</button>
        </div>
        <div id="sim-model-wrap" style="display:none;">
          <div class="sim-sub-title" style="margin-top:8px;">MODELO FÍSICO</div>
          <div class="sim-runrow"><span id="sim-model-name" class="sim-model-name"></span><button type="button" class="sim-run-btn run" id="sim-model-btn">Iniciar</button></div>
          <div class="sim-hint" id="sim-model-hint"></div>
        </div>
        <div id="sim-cmds-wrap" style="display:none;">
          <div class="sim-sub-title" style="margin-top:8px;">COMANDOS VIRTUALES (HMI)</div>
          <div id="sim-cmds-body" class="sim-cmds"></div>
          <div class="sim-hint" id="sim-cmds-hint">Entran a la lógica del programa. Requieren RUN.</div>
        </div>

        <!-- OUTPUTS -->
        <div class="sim-sub-title" style="margin-top:8px;">SALIDAS DIGITALES</div>
        <div class="sim-io-row">
          <div class="sim-out-cell">
            <span class="sim-out-led" id="sim-led-out0"></span>
            <span>DO0</span>
          </div>
          <div class="sim-out-cell">
            <span class="sim-out-led" id="sim-led-out1"></span>
            <span>DO1</span>
          </div>
          <div class="sim-out-cell">
            <span class="sim-out-led" id="sim-led-out2"></span>
            <span>DO2</span>
          </div>
          <div class="sim-out-cell">
            <span class="sim-out-led" id="sim-led-out3"></span>
            <span>DO3</span>
          </div>
        </div>

        <!-- PWM -->
        <div class="sim-sub-title" style="margin-top:8px;">PWM</div>
        <div id="sim-pwm-bars">
          ${[0,1,2,3].map(i => `
          <div class="sim-pwm-row">
            <span class="sim-pwm-lbl">OUT${i}</span>
            <div class="sim-pwm-track"><div class="sim-pwm-fill" id="sim-pwm-${i}"></div></div>
            <span class="sim-pwm-val" id="sim-pwm-val-${i}">0</span>
          </div>`).join('')}
        </div>

        <!-- TIMERS (dinámico) -->
        <div id="sim-timers-wrap" style="display:none;">
          <div class="sim-sub-title" style="margin-top:8px;">TIMERS</div>
          <div id="sim-timers-body"></div>
        </div>

        <!-- COUNTERS (dinámico) -->
        <div id="sim-counters-wrap" style="display:none;">
          <div class="sim-sub-title" style="margin-top:8px;">COUNTERS</div>
          <div id="sim-counters-body"></div>
        </div>

        <!-- RS485 SIMULATION -->
        <div class="sim-sub-title" style="margin-top:8px;display:flex;align-items:center;justify-content:space-between;">
          <span>RS485 SIMULATION</span>
          <button class="sim-rs485-add-btn" id="sim-rs485-add-btn" onclick="simModuleAddPrompt()" title="Add module">+</button>
        </div>
        <!-- Add form (hidden by default) -->
        <div id="sim-rs485-form" style="display:none;margin-bottom:6px;">
          <select id="sim-rs485-type" class="sim-rs485-select">
            <option value="MOD_WS_IO8">WS-IO8 (8DI+8DO)</option>
            <option value="MOD_WS_RELAY8">WS-RELAY8 (8DO)</option>
            <option value="MOD_WS_AI8">WS-AI8 (8AI)</option>
            <option value="MOD_WS_AO8">WS-AO8 (8AO)</option>
            <option value="MOD_MDE_DI16">MDE-DI16 (16DI)</option>
            <option value="MOD_MDE_DO16">MDE-DO16 (16DO)</option>
            <option value="MOD_MDE_AI8">MDE-AI8 (8AI)</option>
          </select>
          <div style="display:flex;gap:4px;margin-top:4px;">
            <input id="sim-rs485-addr" type="number" min="1" max="247" value="1"
                   class="sim-rs485-input" placeholder="Addr 1-247">
            <button class="sim-rs485-ok-btn" onclick="simModuleAddConfirm()">ADD</button>
            <button class="sim-rs485-cancel-btn" onclick="simModuleAddCancel()">&#x2715;</button>
          </div>
        </div>
        <!-- Module list -->
        <div id="sim-rs485-body"></div>

        <!-- Stats footer -->
        <div class="sim-stats">
          <span>SCANS: <b id="sim-scan-cnt">0</b></span>
          <span id="sim-scan-us" style="color:var(--text-dim)">0µs</span>
          <span>MODE: <b id="sim-stat-mode">STOP</b></span>
        </div>

      </div><!-- /sim-panel-body -->
    </div>
  `;

  document.body.appendChild(panel);
  _injectSimStyles();
  _injectRS485Styles();
  _makeSimPanelDraggable();
  _makeSimPanelCollapsible();
}

// =============================================================
// simPanelRefresh — actualiza el panel en tiempo real
// Llamado por setInterval (10Hz) y por handlers de IO.
// Lee directamente de SimState — sin fetch.
// =============================================================
function simPanelRefresh() {
  try { _spFit(); } catch (e) { /* sin panel */ }
  // ── Modo ────────────────────────────────────────────────────
  const isRun    = SimState.plcMode === PLC_MODE.RUN;
  const modeTag  = document.getElementById('sim-mode-tag');
  const statMode = document.getElementById('sim-stat-mode');
  const dot      = document.getElementById('sim-run-dot');

  if (modeTag)  { modeTag.textContent  = SimState.plcMode; }
  if (statMode) {
    statMode.textContent = SimState.plcMode;
    statMode.style.color = isRun ? 'var(--green)' : 'var(--accent)';
  }
  if (dot) {
    dot.style.background  = isRun ? 'var(--green)' : 'var(--accent)';
    dot.style.boxShadow   = isRun
      ? '0 0 8px var(--green)'
      : '0 0 4px var(--accent)';
    dot.style.animation   = isRun ? 'sim-dot-pulse 1.2s infinite' : 'none';
  }

  // ── Entradas digitales ───────────────────────────────────────
  SimState.inputs.forEach((val, i) => {
    const btn = document.getElementById(`sim-in-${i}`);
    const led = document.getElementById(`sim-led-in${i}`);
    if (btn) { btn.className = 'sim-input-btn ' + (val ? 'on' : 'off'); const own = _simOwned('X' + (i + 1)); btn.title = own ? 'Controlada por el modelo de proceso (origen: MODELO). Detenga el modelo para usarla a mano.' : ''; btn.setAttribute('data-origin', own ? 'modelo' : 'manual'); btn.setAttribute('aria-disabled', own ? 'true' : 'false'); }
    if (led) led.className = 'sim-led ' + (val ? 'on' : '');
  });

  // ── Analógico ────────────────────────────────────────────────
  const aiVal = document.getElementById('sim-ai-val');
  if (aiVal) { aiVal.textContent = SimState.analog[0] ?? 0; aiVal.setAttribute('data-origin', _simOwned('AI0') ? 'modelo' : 'manual'); aiVal.title = _simOwned('AI0') ? 'Controlada por el modelo de proceso (origen: MODELO)' : ''; }
  const aiSl = document.getElementById('sim-ai-0'); if (aiSl) { const o = _simOwned('AI0'); aiSl.disabled = o; if (o) aiSl.value = SimState.analog[0] ?? 0; }

  // ── Salidas digitales y PWM (RC3: UNA sola fuente = el snapshot efectivo del PLC simulado, el mismo que usan TAGs y SCADA) ──────────
  //   LED DOn = canal energizado (efectivo: duty>0 o digital activo, y en RUN). Barra PWM solo para canales en modo PWM (máscara pm);
  //   un canal digital muestra «DIG ON/OFF», nunca «PWM 100 %».
  let _sn = null; try { _sn = (typeof ScadaSim !== 'undefined' && ScadaSim.snapshot) ? ScadaSim.snapshot() : null; } catch (e) { _sn = null; }
  SimState.outputs.forEach((val, i) => {
    const led = document.getElementById(`sim-led-out${i}`);
    const on = _sn ? ((_sn.ef >> i) & 1) === 1 : !!val;
    if (led) led.className = 'sim-out-led ' + (on ? 'on' : '');
  });
  SimState.pwmValues.forEach((val, i) => {
    const fill = document.getElementById(`sim-pwm-${i}`);
    const valEl = document.getElementById(`sim-pwm-val-${i}`);
    const isPwm = _sn ? ((_sn.pm >> i) & 1) === 1 : true;
    const eff = _sn ? _sn.pwm[i] : val;
    if (isPwm) {
      if (fill)  fill.style.width  = Math.round(eff / 4095 * 100) + '%';
      if (valEl) { valEl.textContent = Math.round(eff / 4095 * 100) + '%'; valEl.title = 'duty PWM efectivo ' + eff + ' / 4095 (no es velocidad medida)'; }
    } else {
      if (fill)  fill.style.width  = '0%';
      if (valEl) { valEl.textContent = eff > 0 ? 'DIG ON' : 'DIG'; valEl.title = 'Canal en modo DIGITAL (no PWM): ' + (eff > 0 ? 'activo' : 'inactivo'); }
    }
  });
  _refreshCmds();

  // ── Timers (nodos activos en el programa) ────────────────────
  _refreshTimers();

  // ── Counters ─────────────────────────────────────────────────
  _refreshCounters();

  // RS485 modules refresh
  _refreshRS485();

  // ── Métricas ─────────────────────────────────────────────────
  const scanCnt = document.getElementById('sim-scan-cnt');
  const scanUs  = document.getElementById('sim-scan-us');
  if (scanCnt) scanCnt.textContent = SimState.scanCount;
  if (scanUs)  scanUs.textContent  = SimState.lastScanUs + 'µs';
}

// ── Timers dinámicos ─────────────────────────────────────────
function _refreshTimers() {
  const TIMER_NAMES = ['ton', 'tof', 'tp', 'blink'];
  const timerNodes  = SimState.nodes.filter(n => TIMER_NAMES.includes(n.name));
  const wrap   = document.getElementById('sim-timers-wrap');
  const body   = document.getElementById('sim-timers-body');
  if (!wrap || !body) return;

  wrap.style.display = timerNodes.length ? '' : 'none';
  if (!timerNodes.length) return;

  // Reconstruir sólo si cambió la cantidad de nodos timer
  if (body.dataset.count !== String(timerNodes.length)) {
    body.dataset.count = timerNodes.length;
    body.innerHTML = timerNodes.map((n, i) => `
      <div class="sim-timer-row">
        <span class="sim-timer-name">${n.name.toUpperCase()}[${i}]</span>
        <span class="sim-timer-q" id="sim-tq-${i}">Q=0</span>
        <div class="sim-timer-bar-bg">
          <div class="sim-timer-bar-fill" id="sim-tb-${i}"></div>
        </div>
        <span class="sim-timer-et" id="sim-tet-${i}">0ms</span>
      </div>`).join('');
  }

  // Actualizar valores
  timerNodes.forEach((n, i) => {
    const q   = document.getElementById(`sim-tq-${i}`);
    const bar = document.getElementById(`sim-tb-${i}`);
    const et  = document.getElementById(`sim-tet-${i}`);
    if (!q) return;

    const elapsed = n.timerRunning
      ? Math.round((window.SimSingle ? window.SimSingle.now() : performance.now()) - n.timerStart)
      : 0;
    const pct = n.preset > 0 ? Math.min(100, elapsed / n.preset * 100) : 0;

    q.textContent   = 'Q=' + (n.state ? '1' : '0');
    q.style.color   = n.state ? 'var(--green)' : 'var(--text-dim)';
    if (bar) bar.style.width = pct + '%';
    if (et)  et.textContent  = elapsed + 'ms/' + n.preset + 'ms';
  });
}

// ── Counters dinámicos ───────────────────────────────────────
function _refreshCounters() {
  const CTR_NAMES  = ['ctu', 'ctd'];
  const ctrNodes   = SimState.nodes.filter(n => CTR_NAMES.includes(n.name));
  const wrap  = document.getElementById('sim-counters-wrap');
  const body  = document.getElementById('sim-counters-body');
  if (!wrap || !body) return;

  wrap.style.display = ctrNodes.length ? '' : 'none';
  if (!ctrNodes.length) return;

  if (body.dataset.count !== String(ctrNodes.length)) {
    body.dataset.count = ctrNodes.length;
    body.innerHTML = ctrNodes.map((n, i) => `
      <div class="sim-timer-row">
        <span class="sim-timer-name">${n.name.toUpperCase()}[${i}]</span>
        <span class="sim-timer-q" id="sim-cq-${i}">Q=0</span>
        <div class="sim-timer-bar-bg">
          <div class="sim-timer-bar-fill" id="sim-cb-${i}" style="background:var(--accent2)"></div>
        </div>
        <span class="sim-timer-et" id="sim-cet-${i}">0/0</span>
      </div>`).join('');
  }

  ctrNodes.forEach((n, i) => {
    const q   = document.getElementById(`sim-cq-${i}`);
    const bar = document.getElementById(`sim-cb-${i}`);
    const et  = document.getElementById(`sim-cet-${i}`);
    if (!q) return;

    const cv  = n.intValue ?? 0;
    const pv  = n.value    ?? 0;
    const pct = pv > 0 ? Math.min(100, cv / pv * 100) : 0;

    q.textContent  = 'Q=' + (n.state ? '1' : '0');
    q.style.color  = n.state ? 'var(--green)' : 'var(--text-dim)';
    if (bar) bar.style.width = pct + '%';
    if (et)  et.textContent  = 'CV:' + cv + ' PV:' + pv;
  });
}

// =============================================================
// IO interaction handlers — escriben en SimState directamente
// =============================================================

// Toggle permanente (click)
function _simOwned(dst) { return !!(SimState.inputOwner && SimState.inputOwner[dst]); }   // E9.5-C: entrada gobernada por el modelo de proceso
function simToggleInput(n) {
  if (_simOwned('X' + (n + 1))) { simPanelRefresh(); return; }
  SimState.inputs[n] = !SimState.inputs[n];
  simPanelRefresh();
}

// Momentáneo: press/release (mousedown/mouseup)
let _pressTimers = {};
function simPressInput(n, pressed) {
  // Si hay un click pendiente (toggle), lo cancelamos en press
  // Para botón momentáneo: sólo actúa si se mantiene > 80ms
  if (pressed) {
    _pressTimers[n] = setTimeout(() => {
      // Activación momentánea
      if (_simOwned('X' + (n + 1))) { _pressTimers[n] = null; return; }
      SimState.inputs[n] = true;
      simPanelRefresh();
      _pressTimers[n] = null;
    }, 80);
  } else {
    if (_pressTimers[n]) {
      // Fue un click rápido → toggle
      clearTimeout(_pressTimers[n]);
      _pressTimers[n] = null;
      // toggle lo maneja onclick, no hacer nada aquí
    } else {
      // Fue un press largo → soltar
      if (_simOwned('X' + (n + 1))) return;
      SimState.inputs[n] = false;
      simPanelRefresh();
    }
  }
}

function simSetAnalog(n, val) {
  if (_simOwned('AI' + n)) { simPanelRefresh(); return; }
  SimState.analog[n] = val;
  simPanelRefresh();
}

// =============================================================
// E10 — Estado, arrastre y plegado de la consola
//  · UNA sola consola, en el contenedor (simulador.html). Las páginas embebidas NO inyectan la suya (ver el arranque, al final).
//  · Posición y estado (cerrada / plegada) persisten entre páginas y durante la sesión.
//  · Arrastre con eventos de puntero (ratón y táctil) + captura: el arrastre no se pierde al salir del marco. Acotado al área visible.
// =============================================================
const _SP_KEY = 'plc-core-mde.simpanel.v2';
const _spState = { closed: false, collapsed: null, x: null, y: null };
function _spIsHost() { return !!(document.body && document.body.hasAttribute('data-sim-host')); }
function _spLoad() {
  try {
    const r = JSON.parse(sessionStorage.getItem(_SP_KEY) || 'null');
    if (r && typeof r === 'object') { _spState.closed = !!r.closed; _spState.collapsed = (r.collapsed === undefined || r.collapsed === null) ? null : !!r.collapsed;
      _spState.x = Number.isFinite(r.x) ? r.x : null; _spState.y = Number.isFinite(r.y) ? r.y : null; return; }
    const old = sessionStorage.getItem('plc-core-mde.simpanel.collapsed');      // clave de E9.6
    if (old === '1' || old === '0') _spState.collapsed = old === '1';
  } catch (e) { /* sin almacenamiento */ }
}
function _spSave() { try { sessionStorage.setItem(_SP_KEY, JSON.stringify(_spState)); } catch (e) { /* sin almacenamiento */ } }

// Mantiene el panel (y su encabezado) dentro del área visible y por debajo de la barra superior del contenedor.
/* RC3: la ALTURA del cuerpo se limita al espacio realmente disponible (ventana − barra superior − márgenes): el encabezado queda siempre visible y el resto se desplaza dentro del panel. */
function _spFit() {
  const panel = document.getElementById('sim-panel'), body = document.getElementById('sim-panel-body'); if (!panel || !body || panel.hidden) return;
  const bar = document.getElementById('bar'), minTop = bar ? Math.ceil(bar.getBoundingClientRect().bottom) : 0, vh = window.innerHeight || 600;
  const hh = (document.getElementById('sim-drag-handle') || {}).offsetHeight || 24;
  const maxBody = Math.max(60, vh - minTop - hh - 16 - 12 - 24);       // 16 = margen inferior · 12 = holgura · 24 = relleno del panel
  body.style.maxHeight = maxBody + 'px'; body.style.overflowY = 'auto'; body.style.overscrollBehavior = 'contain';
}
function _spClamp() {
  _spFit();
  const panel = document.getElementById('sim-panel'); if (!panel || _spState.x === null || _spState.y === null) return;
  const bar = document.getElementById('bar'), minTop = bar ? Math.ceil(bar.getBoundingClientRect().bottom) : 0;
  const hh = (document.getElementById('sim-drag-handle') || {}).offsetHeight || 24;
  const w = panel.offsetWidth, h = panel.offsetHeight, vw = window.innerWidth || 800, vh = window.innerHeight || 600;
  const x = Math.min(Math.max(0, _spState.x), Math.max(0, vw - w));
  const maxY = (h <= vh - minTop) ? (vh - h) : (vh - (hh + 24));      // si cabe entera, entera; si es más alta que la ventana, al menos el encabezado
  const y = Math.min(Math.max(minTop, _spState.y), Math.max(minTop, maxY));
  _spState.x = x; _spState.y = y;
  panel.style.left = x + 'px'; panel.style.top = y + 'px'; panel.style.right = 'auto'; panel.style.bottom = 'auto';
}

function _makeSimPanelDraggable() {
  const panel  = document.getElementById('sim-panel');
  const handle = document.getElementById('sim-drag-handle');
  if (!panel || !handle) return;
  handle.style.touchAction = 'none';
  let drag = null;
  handle.addEventListener('pointerdown', e => {
    if (e.button !== undefined && e.button !== 0) return;
    if (e.target.closest && e.target.closest('button')) return;
    const r = panel.getBoundingClientRect();
    drag = { id: e.pointerId, ox: e.clientX - r.left, oy: e.clientY - r.top };
    try { handle.setPointerCapture(e.pointerId); } catch (er) { /* puntero sintético */ }
    e.preventDefault();
  });
  handle.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    _spState.x = e.clientX - drag.ox; _spState.y = e.clientY - drag.oy; _spClamp();
  });
  const end = e => {
    if (!drag || (e && e.pointerId !== undefined && e.pointerId !== drag.id)) return;
    try { handle.releasePointerCapture(drag.id); } catch (er) { /* ya liberado */ }
    drag = null; _spSave();
  };
  handle.addEventListener('pointerup', end); handle.addEventListener('pointercancel', end); handle.addEventListener('lostpointercapture', end);
  window.addEventListener('resize', () => { _spClamp(); });
  // doble clic/doble toque en el encabezado: vuelve a la posición por defecto (recuperación si algo quedó fuera de alcance)
  handle.addEventListener('dblclick', e => { if (e.target.closest && e.target.closest('button')) return; _spState.x = _spState.y = null; panel.style.left = panel.style.top = ''; panel.style.right = panel.style.bottom = ''; _spSave(); });
}

// =============================================================
// Plegar / cerrar / recuperar
// =============================================================
function _makeSimPanelCollapsible() {
  const btn  = document.getElementById('sim-collapse-btn');
  const body = document.getElementById('sim-panel-body');
  const panel = document.getElementById('sim-panel');
  const close = document.getElementById('sim-close-btn');
  if (!btn || !body || !panel) return;
  _spLoad();
  /* Política de arranque (E9.6, sin cambios): expandida solo en Inicio/FBD/Ladder con ventana ancha (≥ 1200 px); plegada en el resto.
     En el contenedor la página inicial sale del parámetro ?p=; después manda lo que elija el usuario. */
  const host = _spIsHost();
  const page = host ? (new URLSearchParams(location.search).get('p') || 'index.html') : (location.pathname.split('/').pop() || 'index.html');
  const wide = (window.innerWidth || 0) >= 1200, wanted = /^(index|program|ladder)\.html$/.test(page) && wide;
  if (_spState.collapsed === null) _spState.collapsed = !wanted;
  if (close) close.hidden = !host;                       // sin barra superior no habría cómo recuperarla
  function apply(persist) {
    const collapsed = !!_spState.collapsed;
    panel.hidden = !!_spState.closed;
    body.style.display = collapsed ? 'none' : '';
    btn.textContent = collapsed ? '▼' : '▲'; btn.title = collapsed ? 'Expandir la consola de E/S' : 'Minimizar la consola de E/S';
    btn.setAttribute('aria-expanded', collapsed ? 'false' : 'true'); btn.setAttribute('aria-label', btn.title);
    panel.classList.toggle('sim-collapsed', collapsed);
    _spClamp();
    if (persist) _spSave();
    try { window.dispatchEvent(new Event('simpanelchange')); } catch (e) { /* */ }
  }
  btn.addEventListener('click', () => { _spState.collapsed = !_spState.collapsed; apply(true); });
  if (close) close.addEventListener('click', () => { _spState.closed = true; apply(true); });
  window.simPanelToggle  = function () { if (_spState.closed) { _spState.closed = false; _spState.collapsed = false; } else _spState.collapsed = !_spState.collapsed; apply(true); return window.simPanelIsOpen(); };
  window.simPanelIsOpen  = function () { return !_spState.closed && !_spState.collapsed; };
  window.simPanelVisible = function () { return !_spState.closed; };
  window.simPanelShow    = function () { _spState.closed = false; apply(true); return true; };
  window.simPanelHide    = function () { _spState.closed = true; apply(true); return false; };
  window.simPanelState   = function () { return { closed: !!_spState.closed, collapsed: !!_spState.collapsed, x: _spState.x, y: _spState.y }; };
  apply(false);
  if (_spState.x !== null) _spClamp();
}

// =============================================================
// E10 — Comandos virtuales del proyecto (bits VC:n → nodos vcmd del programa)
//  Los comandos ENTRAN A LA LÓGICA del PLC (igual que los botones del SCADA): no escriben salidas. Solo existen con RUN y solo en el entorno virtual
//  (ScadaSim.simCmd rechaza todo si el contenedor no activó AUTO_ARM).
// =============================================================
const _PROJ_KEY = 'plc-core-mde.hmi.project';
let _cmdSig = '', _cmdHold = {};
function _projectCmds() {
  const list = [], seen = {};
  try {
    const p = JSON.parse(localStorage.getItem(_PROJ_KEY) || 'null');
    ((p && p.tags) || []).forEach(t => {
      const m = t && typeof t.ref === 'string' ? /^VC:(\d{1,2})$/.exec(t.ref) : null;
      if (m && t.perm === 'RW' && +m[1] < 16 && !seen[+m[1]]) { seen[+m[1]] = 1; list.push({ idx: +m[1], name: String(t.name || ('V' + m[1])).slice(0, 24), mode: (t.cmd && t.cmd.mode === 'momentary') ? 'momentary' : 'latched', desc: String(t.desc || '').slice(0, 96) }); }
    });
  } catch (e) { /* proyecto ilegible: solo se listan los comandos del programa */ }
  if (typeof _getVcmdIndex === 'function') {
    for (let i = 0; i < (SimState.nodeCount || 0); i++) { const k = _getVcmdIndex(SimState.nodes[i].name); if (k >= 0 && !seen[k]) { seen[k] = 1; list.push({ idx: k, name: 'V' + k, mode: 'latched', desc: 'Comando virtual que usa el programa (' + SimState.nodes[i].name + ')' }); } }
  }
  list.sort((a, b) => a.idx - b.idx); return list;
}
function _cmdSet(idx, val, ttl) { return (typeof ScadaSim !== 'undefined' && ScadaSim.simCmd) ? ScadaSim.simCmd(idx, val, ttl || 0, ScadaSim.nowMs()) : -8; }
function _cmdRelease(idx) { if (_cmdHold[idx]) { clearInterval(_cmdHold[idx]); delete _cmdHold[idx]; _cmdSet(idx, 0, 0); } }
function _refreshModel() {
  const wrap = document.getElementById('sim-model-wrap'); if (!wrap) return;
  const eng = window.__simProcessEngine, st = eng && eng.status ? eng.status() : null;
  if (!st || !st.loaded || !_spIsHost()) { wrap.style.display = 'none'; return; }
  wrap.style.display = '';
  const running = st.run === 'running', paused = st.run === 'paused';
  document.getElementById('sim-model-name').textContent = (st.name || 'Modelo') + ' · ' + (running ? 'en marcha' : paused ? 'en pausa' : 'detenido');
  const btn = document.getElementById('sim-model-btn'); btn.textContent = running ? 'Detener' : 'Iniciar'; btn.className = 'sim-run-btn ' + (running ? 'stop' : 'run');
  const hint = document.getElementById('sim-model-hint');
  if (hint) hint.textContent = running ? 'El modelo gobierna sus sensores (entradas «MODELO»).' : 'Con el modelo detenido, sus sensores quedan a mano en la consola.';
}
function _refreshCmds() {
  _refreshModel();
  const wrap = document.getElementById('sim-cmds-wrap'), bodyEl = document.getElementById('sim-cmds-body'); if (!wrap || !bodyEl) return;
  if (typeof ScadaSim === 'undefined' || !ScadaSim.simCmd || !ScadaSim.CFG.AUTO_ARM) { wrap.style.display = 'none'; return; }
  const list = _projectCmds(), sig = JSON.stringify(list);
  if (sig !== _cmdSig) {                                   // se reconstruye solo cuando cambia la lista (evita parpadeo y fugas de listeners)
    _cmdSig = sig; Object.keys(_cmdHold).forEach(k => _cmdRelease(+k)); bodyEl.textContent = '';
    list.forEach(c => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'sim-cmd-btn off'; b.setAttribute('data-vc', String(c.idx)); b.setAttribute('data-mode', c.mode);
      const n = document.createElement('span'); n.textContent = c.name; const t = document.createElement('span'); t.className = 'sim-tag'; t.textContent = 'V' + c.idx + (c.mode === 'momentary' ? ' · pulsar' : ' · alternar');
      b.appendChild(n); b.appendChild(t); b.title = (c.desc ? c.desc + ' — ' : '') + (c.mode === 'momentary' ? 'mantener pulsado' : 'clic para alternar');
      if (c.mode === 'momentary') {
        b.style.touchAction = 'none';
        b.addEventListener('pointerdown', e => { if (e.button !== undefined && e.button !== 0) return; try { b.setPointerCapture(e.pointerId); } catch (er) { /* */ }
          _cmdRelease(c.idx); _cmdSet(c.idx, 1, 1000); _cmdHold[c.idx] = setInterval(() => { _cmdSet(c.idx, 1, 1000); }, 400); e.preventDefault(); });
        ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(ev => b.addEventListener(ev, () => _cmdRelease(c.idx)));
      } else {
        b.addEventListener('click', () => { _cmdSet(c.idx, ScadaSim.read(c.idx) ? 0 : 1, 0); _refreshCmds(); });
      }
      bodyEl.appendChild(b);
    });
  }
  wrap.style.display = list.length ? '' : 'none';
  const run = SimState.plcMode === PLC_MODE.RUN;
  const hint = document.getElementById('sim-cmds-hint'); if (hint) hint.textContent = run ? 'Entran a la lógica del programa (no escriben salidas).' : 'PLC en STOP: pulse RUN para que los comandos actúen.';
  Array.prototype.forEach.call(bodyEl.children, b => { const i = +b.getAttribute('data-vc'); b.className = 'sim-cmd-btn ' + (ScadaSim.read(i) ? 'on' : 'off'); b.disabled = !run; });
}

// =============================================================
// Estilos — inyectados una sola vez, usan vars de style.css
// =============================================================
function _injectSimStyles() {
  if (document.getElementById('sim-panel-styles')) return;
  const style = document.createElement('style');
  style.id = 'sim-panel-styles';
  style.textContent = `
    @keyframes sim-dot-pulse {
      0%,100% { opacity:1; transform:scale(1); }
      50%      { opacity:.5; transform:scale(1.4); }
    }

    #sim-panel[hidden] { display: none; }
    /* E10: origen visible de cada entrada: MANUAL (la mueve el usuario) o MODELO (la gobierna el modelo físico del proceso) */
    .sim-input-btn[data-origin="modelo"] { opacity: .75; cursor: not-allowed; outline: 1px dashed var(--accent2, #4aa3ff); }
    .sim-input-btn[data-origin="modelo"]::after { content: 'MODELO'; font-size: 8px; letter-spacing: 1px; color: var(--accent2, #4aa3ff); margin-left: 4px; }
    #sim-ai-val[data-origin="modelo"]::after { content: ' · MODELO'; font-size: 8px; color: var(--accent2, #4aa3ff); }
    #sim-panel { touch-action: manipulation; }
    .sim-runrow { display: flex; gap: 6px; margin-top: 8px; }
    .sim-runrow[hidden] { display: none; }
    .sim-run-btn { flex: 1; padding: 5px 0; border-radius: 4px; border: 1px solid var(--border2, #263445); background: var(--panel2, #1a222c); color: var(--text, #cdd); font: inherit; font-size: 11px; font-weight: 700; cursor: pointer; }
    .sim-run-btn.run { color: var(--green, #3ddc84); } .sim-run-btn.stop { color: var(--accent, #f5a623); }
    .sim-model-name { flex: 1; align-self: center; font-size: 10px; color: var(--text-mid, #8aa); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .sim-runrow .sim-run-btn { flex: 0 0 auto; padding: 5px 10px; }
    .sim-input-btn[data-origin="modelo"] .sim-tag { display: none; }
    .sim-cmds { display: flex; flex-direction: column; gap: 4px; }
    .sim-cmd-btn { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 6px 8px; border-radius: 4px; border: 1px solid var(--border2, #263445); background: var(--panel2, #1a222c); color: var(--text, #cdd); font: inherit; font-size: 11px; cursor: pointer; text-align: left; }
    .sim-cmd-btn.on { border-color: var(--green, #3ddc84); color: var(--green, #3ddc84); }
    .sim-cmd-btn:disabled { opacity: .5; cursor: not-allowed; }
    #sim-panel.sim-collapsed { width: auto; min-width: 150px; }
    #sim-panel-body { max-height: calc(100vh - 120px); overflow-y: auto; overflow-x: hidden; overscroll-behavior: contain; }
    @media (max-width: 600px) { #sim-panel { right: 8px; bottom: 8px; } }
    #sim-panel {
      position: fixed;
      bottom: 16px;
      right: 16px;
      z-index: 9999;
      width: 230px;
      font-family: var(--font-mono, 'Share Tech Mono', monospace);
      font-size: 10px;
      user-select: none;
    }
    .sim-panel-inner {
      background: var(--panel, #141920);
      border: 1px solid var(--accent, #f5a623);
      border-radius: 5px;
      padding: 10px;
      box-shadow: var(--shadow-panel);
    }

    /* Header */
    .sim-section-title {
      display: flex;
      align-items: center;
      gap: 6px;
      font-family: var(--font-head, 'Rajdhani', sans-serif);
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 3px;
      color: var(--accent, #f5a623);
      text-transform: uppercase;
      margin-bottom: 8px;
      padding-bottom: 7px;
      border-bottom: 1px solid var(--border2, #263445);
      cursor: move;
    }
    .sim-dot {
      width: 7px; height: 7px;
      border-radius: 50%;
      background: var(--accent, #f5a623);
      box-shadow: 0 0 6px var(--accent, #f5a623);
      flex-shrink: 0;
      transition: background .2s, box-shadow .2s;
    }
    .sim-mode-tag {
      margin-left: auto;
      font-size: 9px;
      letter-spacing: 2px;
    }
    .sim-collapse-btn {
      background: none;
      border: none;
      color: var(--text-dim, #4a6070);
      cursor: pointer;
      font-size: 9px;
      padding: 0 2px;
      line-height: 1;
    }
    .sim-collapse-btn:hover { color: var(--accent, #f5a623); }

    /* Sub-titles */
    .sim-sub-title {
      font-size: 8px;
      letter-spacing: 3px;
      color: var(--text-dim, #4a6070);
      text-transform: uppercase;
      margin: 6px 0 4px;
    }

    /* Hint */
    .sim-hint {
      font-size: 8px;
      color: var(--text-dim, #4a6070);
      margin-top: 2px;
      text-align: center;
      opacity: .7;
    }

    /* IO rows */
    .sim-io-row { display: flex; gap: 5px; }

    /* Input buttons */
    .sim-input-btn {
      flex: 1;
      display: flex;
      align-items: center;
      gap: 5px;
      padding: 6px 7px;
      border: 1px solid var(--border2, #263445);
      border-radius: 3px;
      background: var(--bg2, #0f1318);
      color: var(--text-dim, #4a6070);
      cursor: pointer;
      font-family: var(--font-mono, monospace);
      font-size: 10px;
      font-weight: 600;
      letter-spacing: 1px;
      transition: all .1s;
    }
    .sim-input-btn.on {
      border-color: var(--green, #00e676);
      color: var(--green, #00e676);
      background: rgba(var(--green-rgb),.1);
      box-shadow: 0 0 8px rgba(var(--green-rgb),.2);
    }
    .sim-input-btn:hover { filter: brightness(1.2); }
    .sim-input-btn:active { filter: brightness(1.4); }

    .sim-tag {
      font-size: 7px;
      letter-spacing: .5px;
      color: var(--text-dim, #4a6070);
      opacity: .7;
      margin-left: auto;
    }

    /* LEDs */
    .sim-led {
      width: 7px; height: 7px;
      border-radius: 50%;
      background: var(--border2, #263445);
      flex-shrink: 0;
      transition: all .1s;
    }
    .sim-led.on {
      background: var(--green, #00e676);
      box-shadow: 0 0 6px var(--green, #00e676);
    }

    /* Analog */
    .sim-analog-row { margin-bottom: 4px; }
    .sim-analog-header {
      display: flex;
      justify-content: space-between;
      color: var(--text-mid, #7a9ab0);
      margin-bottom: 3px;
    }
    .sim-scale-marks {
      display: flex;
      justify-content: space-between;
      font-size: 7px;
      color: var(--text-dim, #4a6070);
      margin-top: 2px;
    }
    .sim-slider {
      -webkit-appearance: none;
      width: 100%;
      height: 4px;
      border-radius: 2px;
      background: var(--border2, #263445);
      cursor: pointer;
      outline: none;
    }
    .sim-slider::-webkit-slider-thumb {
      -webkit-appearance: none;
      width: 12px; height: 12px;
      border-radius: 50%;
      background: var(--accent2, #3ab4f2);
      box-shadow: 0 0 5px var(--accent2, #3ab4f2);
      cursor: pointer;
    }

    /* Output cells */
    .sim-out-cell {
      flex: 1;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 4px;
      padding: 5px 3px;
      background: var(--bg2, #0f1318);
      border: 1px solid var(--border, #1e2a38);
      border-radius: 3px;
      color: var(--text-dim, #4a6070);
      font-size: 9px;
    }
    .sim-out-led {
      width: 12px; height: 12px;
      border-radius: 50%;
      background: var(--border2, #263445);
      border: 1px solid rgba(var(--hl-rgb),.06);
      transition: all .1s;
    }
    .sim-out-led.on {
      background: var(--accent, #f5a623);
      box-shadow: 0 0 8px var(--accent, #f5a623);
      border-color: rgba(var(--accent-rgb),.4);
    }

    /* PWM */
    .sim-pwm-row {
      display: flex;
      align-items: center;
      gap: 5px;
      margin-bottom: 4px;
    }
    .sim-pwm-lbl { width: 30px; color: var(--text-dim, #4a6070); }
    .sim-pwm-track {
      flex: 1;
      height: 5px;
      background: var(--bg2, #0f1318);
      border: 1px solid var(--border, #1e2a38);
      border-radius: 3px;
      overflow: hidden;
    }
    .sim-pwm-fill {
      height: 100%;
      width: 0%;
      background: linear-gradient(90deg, #9b59b6, var(--accent2, #3ab4f2));
      border-radius: 3px;
      transition: width .12s;
    }
    .sim-pwm-val { width: 44px; text-align: right; color: var(--text-dim, #4a6070); }

    /* Timers / Counters */
    .sim-timer-row {
      display: flex;
      align-items: center;
      gap: 4px;
      margin-bottom: 4px;
    }
    .sim-timer-name {
      width: 52px;
      color: var(--text-mid, #7a9ab0);
      font-size: 9px;
      flex-shrink: 0;
    }
    .sim-timer-q {
      width: 26px;
      font-size: 9px;
      flex-shrink: 0;
    }
    .sim-timer-bar-bg {
      flex: 1;
      height: 4px;
      background: var(--bg2, #0f1318);
      border: 1px solid var(--border, #1e2a38);
      border-radius: 2px;
      overflow: hidden;
    }
    .sim-timer-bar-fill {
      height: 100%;
      width: 0%;
      background: linear-gradient(90deg, var(--accent2, #3ab4f2), var(--green, #00e676));
      transition: width .1s;
    }
    .sim-timer-et {
      font-size: 8px;
      color: var(--text-dim, #4a6070);
      width: 68px;
      text-align: right;
      flex-shrink: 0;
    }

    /* Stats footer */
    .sim-stats {
      display: flex;
      justify-content: space-between;
      margin-top: 8px;
      padding-top: 6px;
      border-top: 1px solid var(--border2, #263445);
      color: var(--text-dim, #4a6070);
      font-size: 8px;
    }
    .sim-stats b { color: var(--text-mid, #7a9ab0); }

    /* Banner (ribbon en topbar) */
    #sim-banner {
      display: none;
      align-items: center;
      gap: 6px;
      padding: 2px 10px;
      background: rgba(var(--accent-rgb),.12);
      border: 1px solid rgba(var(--accent-rgb),.3);
      border-radius: 3px;
      font-family: var(--font-mono, monospace);
      font-size: 9px;
      color: var(--accent, #f5a623);
      letter-spacing: 1px;
    }
    #sim-banner::before {
      content: '⚡';
      font-size: 10px;
    }
  `;
  document.head.appendChild(style);
}

// =============================================================
// RS485 — funciones del panel de módulos
// mirrors: modbusRegisterSlave, ModbusSlave, rdi/rdo/rai UI
// =============================================================

function simModuleAddPrompt() {
  var form = document.getElementById('sim-rs485-form');
  if (form) form.style.display = form.style.display === 'none' ? '' : 'none';
}

function simModuleAddConfirm() {
  var typeEl = document.getElementById('sim-rs485-type');
  var addrEl = document.getElementById('sim-rs485-addr');
  var typeKey = typeEl ? typeEl.value : '';
  var addr = addrEl ? parseInt(addrEl.value, 10) : NaN;
  if (!typeKey || isNaN(addr) || addr < 1 || addr > 247) return;
  if (typeof simRegisterModule === 'function') {
    simRegisterModule(addr, typeKey);
    simModuleAddCancel();
    simPanelRefresh();
  }
}

function simModuleAddCancel() {
  var form = document.getElementById('sim-rs485-form');
  if (form) form.style.display = 'none';
}

// Toggle a remote digital input (rdi[idx]).
// Immediately propagates to mem.X[8+idx] so the next scan sees it.
// mirrors: rdi[] -> X[8+] in readInputs() / simReadRemoteInputs()
function simToggleRDI(rdiIdx) {
  if (!SimState.rdi) return;
  SimState.rdi[rdiIdx] = !SimState.rdi[rdiIdx];
  if (SimState.mem && SimState.mem.X) {
    SimState.mem.X[8 + rdiIdx] = SimState.rdi[rdiIdx];
  }
  simPanelRefresh();
}

// Set a remote analog input value (rai[idx], 0-4095).
// Immediately propagates to mem.A[4+idx].
// mirrors: rai[] -> A[4+] in readInputs() / simReadRemoteInputs()
function simSetRAI(raiIdx, val) {
  if (!SimState.rai) return;
  SimState.rai[raiIdx] = parseInt(val, 10) || 0;
  if (SimState.mem && SimState.mem.A) {
    SimState.mem.A[4 + raiIdx] = SimState.rai[raiIdx];
  }
  var el = document.getElementById('sim-rai-val-' + raiIdx);
  if (el) el.textContent = SimState.rai[raiIdx];
}

function simRemoveModule(address) {
  if (typeof simUnregisterModule === 'function') {
    simUnregisterModule(address);
    simPanelRefresh();
  }
}

// Refresh the RS485 modules section.
// Reads rdi[], rdo[], rai[] from SimState directly — no fetch needed.
function _refreshRS485() {
  var body = document.getElementById('sim-rs485-body');
  if (!body) return;
  var slaves = SimState.mbSlaves || [];

  if (slaves.length === 0) {
    body.innerHTML = '<div class="sim-rs485-empty">Sin modulos. Pulsa + para agregar.</div>';
    return;
  }

  var html = '';
  for (var si = 0; si < slaves.length; si++) {
    var s = slaves[si];
    html += '<div class="sim-rs485-module">';

    // Header
    html += '<div class="sim-rs485-header">';
    html += '<span class="sim-rs485-online" style="color:var(--green,#00e676);font-size:8px;">&#9679;</span>';
    html += '<span class="sim-rs485-lbl">' + s.label + '</span>';
    html += '<button class="sim-rs485-del" onclick="simRemoveModule(' + s.address + ')" title="Quitar">x</button>';
    html += '</div>';

    // DI — toggleable (maps to X[8+rdiOff+i])
    if (s.numDI > 0) {
      html += '<div class="sim-rs485-io-label">DI &rarr; X[' + (8 + s.rdiOff) + '+]</div>';
      html += '<div class="sim-rs485-io-row">';
      for (var i = 0; i < s.numDI; i++) {
        var idx = s.rdiOff + i;
        var on  = (SimState.rdi && SimState.rdi[idx]) ? true : false;
        html += '<button class="sim-rs485-di' + (on ? ' on' : '') + '"'
             + ' onclick="simToggleRDI(' + idx + ')"'
             + ' title="rdi[' + idx + '] X[' + (8 + idx) + ']">DI' + i + '</button>';
      }
      html += '</div>';
    }

    // AI — sliders (maps to A[4+raiOff+i])
    if (s.numAI > 0) {
      html += '<div class="sim-rs485-io-label">AI &rarr; A[' + (4 + s.raiOff) + '+]</div>';
      for (var i = 0; i < s.numAI; i++) {
        var idx = s.raiOff + i;
        var val = (SimState.rai && SimState.rai[idx]) || 0;
        html += '<div class="sim-analog-row">';
        html += '<div class="sim-analog-header">'
             + '<span>AI' + i + '</span>'
             + '<span id="sim-rai-val-' + idx + '">' + val + '</span>'
             + '</div>';
        html += '<input type="range" min="0" max="4095" value="' + val + '"'
             + ' class="sim-slider" oninput="simSetRAI(' + idx + ', this.value)">';
        html += '</div>';
      }
    }

    // DO — read-only (reflects rdo[], driven by Y[8+rdoOff+i])
    if (s.numDO > 0) {
      html += '<div class="sim-rs485-io-label">DO &larr; Y[' + (8 + s.rdoOff) + '+]</div>';
      html += '<div class="sim-rs485-io-row">';
      for (var i = 0; i < s.numDO; i++) {
        var idx = s.rdoOff + i;
        var on  = (SimState.rdo && SimState.rdo[idx]) ? true : false;
        html += '<span class="sim-rs485-do' + (on ? ' on' : '') + '"'
             + ' title="rdo[' + idx + '] Y[' + (8 + idx) + ']">DO' + i + '</span>';
      }
      html += '</div>';
    }

    html += '</div>'; // .sim-rs485-module
  }
  body.innerHTML = html;
}

function _injectRS485Styles() {
  if (document.getElementById('sim-rs485-styles')) return;
  var style = document.createElement('style');
  style.id = 'sim-rs485-styles';
  style.textContent = [
    '.sim-rs485-add-btn{background:none;border:1px solid var(--border2,#263445);color:var(--accent2,#3ab4f2);cursor:pointer;width:16px;height:16px;border-radius:3px;font-size:12px;line-height:1;padding:0;}',
    '.sim-rs485-add-btn:hover{border-color:var(--accent2,#3ab4f2);}',
    '.sim-rs485-module{background:var(--bg2,#0f1318);border:1px solid var(--border,#1e2a38);border-radius:3px;padding:6px;margin-bottom:5px;}',
    '.sim-rs485-header{display:flex;align-items:center;gap:5px;margin-bottom:4px;}',
    '.sim-rs485-lbl{flex:1;font-size:9px;color:var(--text-mid,#7a9ab0);font-weight:600;letter-spacing:1px;}',
    '.sim-rs485-del{background:none;border:none;color:var(--text-dim,#4a6070);cursor:pointer;font-size:9px;padding:0 2px;}',
    '.sim-rs485-del:hover{color:var(--red,#ff3d5a);}',
    '.sim-rs485-io-label{font-size:7px;color:var(--text-dim,#4a6070);letter-spacing:1px;margin-bottom:2px;}',
    '.sim-rs485-io-row{display:flex;flex-wrap:wrap;gap:3px;margin-bottom:4px;}',
    '.sim-rs485-di{padding:2px 4px;border:1px solid var(--border2,#263445);border-radius:2px;background:var(--bg2,#0f1318);color:var(--text-dim,#4a6070);cursor:pointer;font-family:var(--font-mono,monospace);font-size:8px;transition:all .1s;}',
    '.sim-rs485-di.on{border-color:var(--green,#00e676);color:var(--green,#00e676);background:rgba(var(--green-rgb),.1);}',
    '.sim-rs485-di:active{filter:brightness(1.4);}',
    '.sim-rs485-do{padding:2px 4px;border:1px solid var(--border,#1e2a38);border-radius:2px;background:var(--bg2,#0f1318);color:var(--text-dim,#4a6070);font-family:var(--font-mono,monospace);font-size:8px;}',
    '.sim-rs485-do.on{border-color:var(--accent,#f5a623);color:var(--accent,#f5a623);background:rgba(var(--accent-rgb),.1);box-shadow:0 0 5px rgba(var(--accent-rgb),.3);}',
    '.sim-rs485-empty{font-size:9px;color:var(--text-dim,#4a6070);text-align:center;padding:6px 0;}',
    '.sim-rs485-row{display:flex;gap:4px;align-items:center;margin-bottom:4px;}',
    '.sim-rs485-select{flex:1;background:var(--bg2,#0f1318);border:1px solid var(--border2,#263445);color:var(--text,#c8d6e5);font-family:var(--font-mono,monospace);font-size:8px;padding:2px;border-radius:2px;outline:none;}',
    '.sim-rs485-input{width:38px;background:var(--bg2,#0f1318);border:1px solid var(--border2,#263445);color:var(--text,#c8d6e5);font-family:var(--font-mono,monospace);font-size:8px;padding:2px 3px;border-radius:2px;outline:none;}',
    '.sim-rs485-ok-btn,.sim-rs485-cancel-btn{background:none;border:1px solid var(--border2,#263445);color:var(--text-dim,#4a6070);cursor:pointer;font-size:10px;padding:1px 5px;border-radius:2px;}',
    '.sim-rs485-ok-btn:hover{color:var(--green,#00e676);border-color:var(--green,#00e676);}',
    '.sim-rs485-cancel-btn:hover{color:var(--red,#ff3d5a);border-color:var(--red,#ff3d5a);}',
  ].join('');
  document.head.appendChild(style);
}


// Boot — inyectar panel y arrancar refresh a 10Hz
// E10: dentro del contenedor del simulador (página embebida en un iframe de simulador.html) NO se inyecta ni se refresca nada:
// la consola es UNA sola y vive en el contenedor, junto al único runtime. Sin contenedor (página abierta suelta) todo sigue como antes.
const _SP_IN_SHELL_FRAME = (function () { try { return window.parent !== window && !!window.parent.__PLC_SHELL; } catch (e) { return false; } })();
document.addEventListener('DOMContentLoaded', () => {
  if (_SP_IN_SHELL_FRAME) {
    // compatibilidad: las páginas que llamaban a estas funciones controlan la consola del contenedor
    ['simPanelToggle', 'simPanelIsOpen', 'simPanelVisible', 'simPanelShow', 'simPanelHide', 'simPanelState'].forEach(fn => { window[fn] = function () { try { return window.parent[fn].apply(window.parent, arguments); } catch (e) { return undefined; } }; });
    return;
  }
  simPanelInject();
  _spWireRunButtons();
  setInterval(simPanelRefresh, 100);
});
function _spWireRunButtons() {
  const mb = document.getElementById('sim-model-btn');
  if (mb) mb.addEventListener('click', () => { const eng = window.__simProcessEngine; if (!eng) return; const st = eng.status(); if (st.run === 'running') eng.stop(); else eng.start(); simPanelRefresh(); });
  const row = document.getElementById('sim-runrow'); if (!row || !_spIsHost()) return;
  row.hidden = false;
  const sh = () => window.__PLC_SHELL;
  document.getElementById('sim-run-btn').addEventListener('click', () => { try { sh().plcRun(); } catch (e) { /* */ } simPanelRefresh(); });
  document.getElementById('sim-stop-btn').addEventListener('click', () => { try { sh().plcStop(); } catch (e) { /* */ } simPanelRefresh(); });
}
