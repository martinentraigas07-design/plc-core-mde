/* PLC-CORE-MDE — Símbolos industriales reutilizables del editor HMI/SCADA (RC3).
 *
 * Son COMPONENTES del proyecto (mecanismo existente: M.newProject().components + instancias `comp` con parámetros), construidos solo con primitivas y enlaces
 * ya soportados (spin, fill, stroke, x, visible, text). NO añaden lógica: un objeto gráfico solo REPRESENTA TAGs; no escribe en el PLC, no genera señales de sensores
 * y no ejecuta la lógica del motor ni del portón. Sin eval. Se usan desde la paleta («Bloques genéricos») y desde el generador de ejemplos.
 *   · motor  — Motor industrial: carcasa con aletas, brida, eje y rotor de 3 palas con giro CONTINUO proporcional a un TAG (velocidad simulada o duty PWM).
 *   · tank / conveyor / trafficlight / oven — Tanque con bomba y válvula, cinta transportadora, semáforo y horno (RC3-S2).
 *   · Cada símbolo trae una ventana INFORMATIVA al tocar (acción `info`): solo muestra TAGs; no escribe nada.
 *   · gate   — Portón corredizo: pilares, riel, hoja con barrotes que se DESPLAZA según un TAG de posición, finales de carrera, motor y sentido.
 * UMD: navegador (HmiSymbols) y Node.
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory(); else root.HmiSymbols = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function INFO(title, tags) { return [{ ev: 'click', do: 'info', title: title, tags: tags }]; }
  function B(prop, src, mode, extra) { return Object.assign({ prop: prop, src: src, mode: mode }, extra || {}); }
  var LAYERS = [{ id: 'L1', name: 'Capa 1', visible: true, locked: false }];

  /* Pala (triángulo estrecho) de un rotor de n palas, en coordenadas normalizadas 0..1 del cuadro del objeto. */
  function blade(k, n) {
    var a = (k * 360 / n - 90) * Math.PI / 180, h = 16 * Math.PI / 180, r = 0.5;
    function pt(ang, rad) { return [Math.round((0.5 + Math.cos(ang) * rad) * 1000) / 1000, Math.round((0.5 + Math.sin(ang) * rad) * 1000) / 1000]; }
    return [[0.5, 0.5], pt(a - h, r), pt(a + h, r)];
  }
  function bladesPts(n) { var p = []; for (var k = 0; k < n; k++) p = p.concat(blade(k, n)); return p; }

  /* defs(M): M = modelo HMI (hmi_model.js). `mk` crea objetos con M.newObject (los colores se fijan explícitamente: no dependen de applyDefaults). */
  function defs(M, applyDefaults) {
    var P = M.newProject();
    function o(type, props) {
      var x = M.newObject(P, type, props); if (applyDefaults) applyDefaults(x);
      if (props) Object.keys(props).forEach(function (k) { x[k] = props[k]; }); return x;
    }

    /* ── Motor industrial ─────────────────────────────────────────────────────────────── */
    var motor = { key: 'motor', name: 'Motor industrial', desc: 'Carcasa, eje y rotor con giro continuo proporcional a un TAG', w: 300, h: 190, layers: LAYERS,
      params: [{ n: 'tag1', label: 'TAG de velocidad / duty (proporcional)', t: 'tag', def: '' }, { n: 'tag2', label: 'TAG de marcha (digital)', t: 'tag', def: '' },
        { n: 'tag3', label: 'TAG de consigna (informativo, opcional)', t: 'tag', def: '' }, { n: 'tag4', label: 'TAG de duty PWM efectivo (informativo, opcional)', t: 'tag', def: '' },
        { n: 'max', label: 'Valor máximo del TAG', t: 'number', def: 100 }, { n: 'spd', label: 'Giro visual al máximo (°/s)', t: 'number', def: 720 }, { n: 'label', label: 'Etiqueta', t: 'text', def: 'M1' }],
      objects: [
        o('rect', { x: 18, y: 160, w: 214, h: 14, rx: 3, sw: 2, fill: '@panel2', stroke: '@border' }),                                   // bancada
        o('rect', { x: 36, y: 132, w: 44, h: 30, rx: 3, sw: 2, fill: '@panel2', stroke: '@border' }),                                   // patas
        o('rect', { x: 170, y: 132, w: 44, h: 30, rx: 3, sw: 2, fill: '@panel2', stroke: '@border' }),
        o('rect', { x: 100, y: 12, w: 56, h: 26, rx: 4, sw: 2, fill: '@panel', stroke: '@border' }),                                    // caja de bornes
        o('rect', { x: 40, y: 34, w: 176, h: 102, rx: 16, sw: 4, fill: '@panel2', stroke: '@border', act: INFO('Motor', ['$tag2', '$tag3', '$tag4', '$tag1']), bind: [B('stroke', '$tag2', 'bool', { t: '@ok', f: '@border' })] }),   // carcasa: contorno verde en marcha
        o('rect', { x: 62, y: 48, w: 7, h: 74, rx: 3, sw: 0, fill: '@border' }), o('rect', { x: 84, y: 48, w: 7, h: 74, rx: 3, sw: 0, fill: '@border' }),   // aletas
        o('rect', { x: 106, y: 48, w: 7, h: 74, rx: 3, sw: 0, fill: '@border' }), o('rect', { x: 128, y: 48, w: 7, h: 74, rx: 3, sw: 0, fill: '@border' }),
        o('rect', { x: 150, y: 48, w: 7, h: 74, rx: 3, sw: 0, fill: '@border' }), o('rect', { x: 172, y: 48, w: 7, h: 74, rx: 3, sw: 0, fill: '@border' }),
        o('rect', { x: 216, y: 50, w: 22, h: 70, rx: 6, sw: 3, fill: '@panel', stroke: '@border' }),                                    // brida / tapa frontal
        o('rect', { x: 238, y: 80, w: 20, h: 10, rx: 2, sw: 0, fill: '@muted' }),                                                       // eje
        o('ellipse', { x: 228, y: 55, w: 70, h: 70, sw: 3, fill: '@panel', stroke: '@border' }),                                         // aro del rotor
        o('polygon', { x: 233, y: 60, w: 60, h: 60, pts: bladesPts(3), sw: 1, fill: '@accent', stroke: '@accent', bind: [B('spin', 'clamp($tag1 / $max, 0, 1) * $spd', 'direct')] }),   // rotor: giro continuo
        o('polygon', { x: 233, y: 60, w: 60, h: 60, pts: blade(0, 3).concat([[0.5, 0.5]]), sw: 1, fill: '@warn', stroke: '@warn', bind: [B('spin', 'clamp($tag1 / $max, 0, 1) * $spd', 'direct')] }),   // pala testigo (otro color)
        o('ellipse', { x: 253, y: 80, w: 20, h: 20, sw: 2, fill: '@panel2', stroke: '@accent' }),                                       // cubo
        o('text', { x: 40, y: 168, w: 176, h: 22, text: 'M1', fs: 16, fw: 'bold', ta: 'middle', fill: '@text', pl: { text: 'label' } })
      ] };

    /* ── Portón corredizo ─────────────────────────────────────────────────────────────── */
    function bars() { var l = []; for (var i = 0; i < 9; i++) l.push(o('rect', { x: 8 + i * 20, y: 6, w: 6, h: 98, rx: 2, sw: 0, fill: '@accent' })); return l; }
    var leaf = o('group', { x: 30, y: 62, w: 200, h: 110, bw: 200, bh: 110, act: INFO('Portón', ['$tag1', '$tag2', '$tag3', '$tag5', '$tag6', '$tag4']), bind: [B('x', '$tag1', 'linear', { i0: 0, i1: 100, o0: 30, o1: 220 })],
      children: [o('rect', { x: 0, y: 0, w: 200, h: 110, rx: 6, sw: 3, fill: '@panel2', stroke: '@accent' }), o('rect', { x: 0, y: 100, w: 200, h: 10, rx: 3, sw: 0, fill: '@muted' })].concat(bars()) });
    var gate = { key: 'gate', name: 'Portón corredizo', desc: 'Hoja que se desplaza según la posición (0 % cerrado … 100 % abierto)', w: 430, h: 230, layers: LAYERS,
      params: [{ n: 'tag1', label: 'TAG de posición (0 % cerrado … 100 % abierto)', t: 'tag', def: '' }, { n: 'tag2', label: 'TAG fin de carrera ABIERTO (digital)', t: 'tag', def: '' },
        { n: 'tag3', label: 'TAG fin de carrera CERRADO (digital)', t: 'tag', def: '' }, { n: 'tag4', label: 'TAG de motor en marcha (digital)', t: 'tag', def: '' },
        { n: 'tag5', label: 'TAG sentido ABRIENDO (digital)', t: 'tag', def: '' }, { n: 'tag6', label: 'TAG sentido CERRANDO (digital)', t: 'tag', def: '' }],
      objects: [
        o('rect', { x: 236, y: 70, w: 190, h: 104, rx: 4, sw: 2, fill: '@panel', stroke: '@border', dash: 'dash' }),                    // zona de guarda de la hoja abierta
        o('rect', { x: 0, y: 176, w: 430, h: 10, rx: 3, sw: 0, fill: '@muted' }),                                                         // riel
        o('rect', { x: 4, y: 46, w: 24, h: 134, rx: 4, sw: 3, fill: '@panel2', stroke: '@border', act: INFO('Portón', ['$tag1', '$tag2', '$tag3', '$tag5', '$tag6', '$tag4']) }),                                      // pilar
        o('rect', { x: 232, y: 46, w: 24, h: 134, rx: 4, sw: 3, fill: '@panel2', stroke: '@border', act: INFO('Portón', ['$tag1', '$tag2', '$tag3', '$tag5', '$tag6', '$tag4']) }),
        leaf,
        o('lamp', { x: 6, y: 192, w: 30, h: 30, tag: '$tag3', label: '', onColor: '@ok', offColor: '@panel2', stroke: '@border', fc: '@muted' }),
        o('text', { x: 38, y: 196, w: 90, h: 20, text: 'F. carrera cerrado', fs: 11, ta: 'start', fill: '@muted' }),
        o('lamp', { x: 240, y: 192, w: 30, h: 30, tag: '$tag2', label: '', onColor: '@ok', offColor: '@panel2', stroke: '@border', fc: '@muted' }),
        o('text', { x: 272, y: 196, w: 90, h: 20, text: 'F. carrera abierto', fs: 11, ta: 'start', fill: '@muted' }),
        o('lamp', { x: 190, y: 8, w: 30, h: 30, tag: '$tag4', label: '', onColor: '@warn', offColor: '@panel2', stroke: '@border', fc: '@muted' }),
        o('text', { x: 224, y: 12, w: 90, h: 22, text: 'Motor', fs: 12, ta: 'start', fill: '@muted' }),
        o('polygon', { x: 60, y: 14, w: 44, h: 28, pts: [[0, 0.5], [0.45, 0], [0.45, 0.3], [1, 0.3], [1, 0.7], [0.45, 0.7], [0.45, 1]], sw: 1, fill: '@warn', stroke: '@warn', bind: [B('visible', '$tag6', 'bool', { t: true, f: false })] }),   // ← cerrando
        o('polygon', { x: 120, y: 14, w: 44, h: 28, pts: [[1, 0.5], [0.55, 0], [0.55, 0.3], [0, 0.3], [0, 0.7], [0.55, 0.7], [0.55, 1]], sw: 1, fill: '@warn', stroke: '@warn', bind: [B('visible', '$tag5', 'bool', { t: true, f: false })] })    // → abriendo
      ] };

    /* ── Tanque con bomba y válvula de consumo ─────────────────────────────────────────── */
    function tick(y) { return o('line', { x: 62, y: y, w: 26, h: 0, pts: [[0, 0], [1, 0]], sw: 2, stroke: '@muted' }); }
    var tank = { key: 'tank', name: 'Tanque con bomba', desc: 'Tanque con nivel, bomba de llenado con tubería animada y válvula de consumo', w: 360, h: 330, layers: LAYERS,
      params: [{ n: 'tag1', label: 'TAG de nivel (0…máx)', t: 'tag', def: '' }, { n: 'tag2', label: 'TAG de bomba en marcha (digital)', t: 'tag', def: '' },
        { n: 'tag3', label: 'TAG de nivel bajo (digital, opcional)', t: 'tag', def: '' }, { n: 'tag4', label: 'TAG de nivel alto (digital, opcional)', t: 'tag', def: '' },
        { n: 'max', label: 'Nivel máximo del TAG', t: 'number', def: 100 }, { n: 'label', label: 'Etiqueta', t: 'text', def: 'T1' }],
      objects: [
        o('line', { x: 52, y: 70, w: 80, h: 0, pts: [[0, 0], [1, 0]], sw: 8, stroke: '@info', bind: [B('flow', '$tag2', 'direct')] }),                         // tubería de llenado (flujo animado con la bomba)
        o('line', { x: 52, y: 70, w: 8, h: 90, pts: [[0, 0], [0, 1]], sw: 8, stroke: '@info', bind: [B('flow', '$tag2', 'direct')] }),
        o('ellipse', { x: 4, y: 40, w: 60, h: 60, sw: 4, fill: '@panel2', stroke: '@border', bind: [B('stroke', '$tag2', 'bool', { t: '@ok', f: '@border' })] }),  // bomba
        o('polygon', { x: 18, y: 54, w: 32, h: 32, pts: [[0.1, 0.1], [1, 0.5], [0.1, 0.9]], sw: 2, fill: '@muted', stroke: '@border', bind: [B('fill', '$tag2', 'bool', { t: '@ok', f: '@muted' })] }),
        o('rect', { x: 130, y: 30, w: 150, h: 230, rx: 10, sw: 4, fill: '@panel2', stroke: '@border', lvl: 0, lvlColor: '@info', lvlDir: 'up', act: INFO('Tanque', ['$tag1', '$tag2', '$tag3', '$tag4']), bind: [B('lvl', '$tag1 / $max', 'direct')] }),
        o('line', { x: 130, y: 90, w: 26, h: 0, pts: [[0, 0], [1, 0]], sw: 2, stroke: '@muted' }), o('line', { x: 130, y: 145, w: 26, h: 0, pts: [[0, 0], [1, 0]], sw: 2, stroke: '@muted' }), o('line', { x: 130, y: 200, w: 26, h: 0, pts: [[0, 0], [1, 0]], sw: 2, stroke: '@muted' }),
        o('line', { x: 280, y: 245, w: 60, h: 0, pts: [[0, 0], [1, 0]], sw: 8, stroke: '@info', bind: [B('flow', '$tag1 > 0', 'direct')] }),                    // salida de consumo
        o('polygon', { x: 288, y: 222, w: 44, h: 46, pts: [[0, 0], [1, 1], [1, 0], [0, 1]], sw: 3, fill: '@panel2', stroke: '@border' }),                       // válvula de consumo (siempre abierta: consumo continuo)
        o('lamp', { x: 296, y: 130, w: 28, h: 28, tag: '$tag4', label: '', onColor: '@info', offColor: '@panel2', stroke: '@border', fc: '@muted' }),
        o('text', { x: 296, y: 160, w: 60, h: 16, text: 'Alto', fs: 11, ta: 'start', fill: '@muted' }),
        o('lamp', { x: 296, y: 196, w: 28, h: 28, tag: '$tag3', label: '', onColor: '@warn', offColor: '@panel2', stroke: '@border', fc: '@muted' }),
        o('text', { x: 296, y: 226, w: 60, h: 16, text: 'Bajo', fs: 11, ta: 'start', fill: '@muted' }),
        o('text', { x: 130, y: 270, w: 150, h: 26, text: 'T1', fs: 18, fw: 'bold', ta: 'middle', fill: '@text', pl: { text: 'label' } })
      ] };

    /* ── Cinta transportadora ─────────────────────────────────────────────────────────── */
    function roller(x) { return o('polygon', { x: x, y: 78, w: 40, h: 40, pts: bladesPts(4), sw: 1, fill: '@muted', stroke: '@muted', bind: [B('spin', 'clamp($tag1 / $max, 0, 1) * 420', 'direct')] }); }
    var conveyor = { key: 'conveyor', name: 'Cinta transportadora', desc: 'Banda con rodillos de giro y movimiento proporcional a un TAG, motor y alertas', w: 460, h: 220, layers: LAYERS,
      params: [{ n: 'tag1', label: 'TAG de velocidad (0…máx)', t: 'tag', def: '' }, { n: 'tag2', label: 'TAG de motor en marcha (digital)', t: 'tag', def: '' },
        { n: 'tag3', label: 'TAG de térmico disparado (digital, opcional)', t: 'tag', def: '' }, { n: 'tag4', label: 'TAG de paro de emergencia (digital, opcional)', t: 'tag', def: '' },
        { n: 'max', label: 'Velocidad máxima del TAG', t: 'number', def: 100 }],
      objects: [
        o('rect', { x: 52, y: 130, w: 18, h: 60, rx: 3, sw: 2, fill: '@panel2', stroke: '@border' }), o('rect', { x: 390, y: 130, w: 18, h: 60, rx: 3, sw: 2, fill: '@panel2', stroke: '@border' }),   // patas
        o('rect', { x: 30, y: 70, w: 400, h: 56, rx: 28, sw: 4, fill: '@panel2', stroke: '@border', act: INFO('Cinta', ['$tag2', '$tag1', '$tag3', '$tag4']), bind: [B('stroke', '$tag2', 'bool', { t: '@ok', f: '@border' })] }),   // bastidor/banda
        o('line', { x: 56, y: 82, w: 348, h: 0, pts: [[0, 0], [1, 0]], sw: 5, stroke: '@accent', bind: [B('flow', 'clamp($tag1 / $max, 0, 1) * 6', 'direct')] }),              // banda con movimiento
        o('line', { x: 56, y: 114, w: 348, h: 0, pts: [[0, 0], [1, 0]], sw: 5, stroke: '@accent', bind: [B('flow', '-clamp($tag1 / $max, 0, 1) * 6', 'direct')] }),
        o('ellipse', { x: 30, y: 70, w: 56, h: 56, sw: 3, fill: '@panel', stroke: '@border' }), o('ellipse', { x: 374, y: 70, w: 56, h: 56, sw: 3, fill: '@panel', stroke: '@border' }),
        roller(38), roller(382),
        o('rect', { x: 430, y: 84, w: 26, h: 28, rx: 4, sw: 3, fill: '@panel', stroke: '@border', bind: [B('stroke', '$tag2', 'bool', { t: '@ok', f: '@border' })] }),             // motor
        o('text', { x: 426, y: 114, w: 34, h: 16, text: 'M', fs: 12, fw: 'bold', ta: 'middle', fill: '@text' }),
        o('polygon', { x: 190, y: 8, w: 40, h: 36, pts: [[0.5, 0], [1, 1], [0, 1]], sw: 3, fill: '@bad', stroke: '@bad', bind: [B('visible', '$tag3', 'bool', { t: true, f: false })] }),          // térmico
        o('text', { x: 190, y: 22, w: 40, h: 22, text: '!', fs: 18, fw: 'bold', ta: 'middle', fill: '@text', bind: [B('visible', '$tag3', 'bool', { t: true, f: false })] }),
        o('ellipse', { x: 250, y: 8, w: 40, h: 36, sw: 3, fill: '@bad', stroke: '@text', bind: [B('visible', '$tag4', 'bool', { t: true, f: false })] }),                            // paro
        o('text', { x: 250, y: 18, w: 40, h: 16, text: 'PARO', fs: 9, fw: 'bold', ta: 'middle', fill: '@text', bind: [B('visible', '$tag4', 'bool', { t: true, f: false })] })
      ] };

    /* ── Semáforo ─────────────────────────────────────────────────────────────────────── */
    var trafficlight = { key: 'trafficlight', name: 'Semáforo', desc: 'Cabezal con tres luces y detector de vehículo', w: 150, h: 340, layers: LAYERS,
      params: [{ n: 'tag1', label: 'TAG luz roja (digital)', t: 'tag', def: '' }, { n: 'tag2', label: 'TAG luz amarilla (digital)', t: 'tag', def: '' }, { n: 'tag3', label: 'TAG luz verde (digital)', t: 'tag', def: '' },
        { n: 'tag4', label: 'TAG detector de vehículo (digital, opcional)', t: 'tag', def: '' }],
      objects: [
        o('rect', { x: 62, y: 200, w: 26, h: 100, rx: 3, sw: 2, fill: '@muted', stroke: '@border' }), o('rect', { x: 30, y: 296, w: 90, h: 12, rx: 3, sw: 2, fill: '@panel2', stroke: '@border' }),   // poste y base
        o('rect', { x: 25, y: 4, w: 100, h: 196, rx: 16, sw: 4, fill: '@panel2', stroke: '@border', act: INFO('Semáforo', ['$tag1', '$tag2', '$tag3', '$tag4']) }),
        o('ellipse', { x: 45, y: 16, w: 60, h: 52, sw: 3, fill: '@panel', stroke: '@border', bind: [B('fill', '$tag1', 'bool', { t: '@bad', f: '@panel' }), B('stroke', '$tag1', 'bool', { t: '@bad', f: '@border' })] }),
        o('ellipse', { x: 45, y: 76, w: 60, h: 52, sw: 3, fill: '@panel', stroke: '@border', bind: [B('fill', '$tag2', 'bool', { t: '@warn', f: '@panel' }), B('stroke', '$tag2', 'bool', { t: '@warn', f: '@border' })] }),
        o('ellipse', { x: 45, y: 136, w: 60, h: 52, sw: 3, fill: '@panel', stroke: '@border', bind: [B('fill', '$tag3', 'bool', { t: '@ok', f: '@panel' }), B('stroke', '$tag3', 'bool', { t: '@ok', f: '@border' })] }),
        o('rect', { x: 2, y: 314, w: 66, h: 24, rx: 8, sw: 3, fill: '@info', stroke: '@border', bind: [B('visible', '$tag4', 'bool', { t: true, f: false })] }),                       // vehículo detectado
        o('text', { x: 2, y: 316, w: 66, h: 20, text: 'VEH', fs: 11, fw: 'bold', ta: 'middle', fill: '@bg', bind: [B('visible', '$tag4', 'bool', { t: true, f: false })] })
      ] };

    /* ── Horno ────────────────────────────────────────────────────────────────────────── */
    var oven = { key: 'oven', name: 'Horno', desc: 'Cámara que cambia de color con la temperatura, resistencia y termómetro', w: 380, h: 300, layers: LAYERS,
      params: [{ n: 'tag1', label: 'TAG de temperatura (°C)', t: 'tag', def: '' }, { n: 'tag2', label: 'TAG del calefactor (digital)', t: 'tag', def: '' },
        { n: 'tag3', label: 'TAG de sobretemperatura (digital, opcional)', t: 'tag', def: '' }, { n: 'tag4', label: 'TAG de marcha (digital, opcional)', t: 'tag', def: '' },
        { n: 'max', label: 'Temperatura máxima del termómetro', t: 'number', def: 250 }],
      objects: [
        o('rect', { x: 10, y: 10, w: 280, h: 250, rx: 14, sw: 4, fill: '@panel2', stroke: '@border', act: INFO('Horno', ['$tag1', '$tag2', '$tag3', '$tag4']) }),
        o('rect', { x: 34, y: 34, w: 232, h: 170, rx: 8, sw: 3, fill: '@panel', stroke: '@border', bind: [B('fill', '$tag1', 'steps', { d: '@panel', rows: [{ k: 60, v: '#4a3320' }, { k: 110, v: '#7a4220' }, { k: 150, v: '#a8421c' }, { k: 195, v: '#d0321c' }] })] }),   // cámara: color según temperatura
        o('polyline', { x: 56, y: 150, w: 188, h: 36, pts: [[0, 1], [0.1, 0], [0.2, 1], [0.3, 0], [0.4, 1], [0.5, 0], [0.6, 1], [0.7, 0], [0.8, 1], [0.9, 0], [1, 1]], sw: 5, stroke: '@muted', bind: [B('stroke', '$tag2', 'bool', { t: '@bad', f: '@muted' })] }),   // resistencia
        o('rect', { x: 34, y: 220, w: 232, h: 24, rx: 6, sw: 2, fill: '@panel', stroke: '@border' }),
        o('ellipse', { x: 44, y: 222, w: 20, h: 20, sw: 2, fill: '@panel2', stroke: '@border', bind: [B('fill', '$tag4', 'bool', { t: '@ok', f: '@panel2' })] }),
        o('polygon', { x: 118, y: 40, w: 64, h: 56, pts: [[0.5, 0], [1, 1], [0, 1]], sw: 3, fill: '@bad', stroke: '@bad', bind: [B('visible', '$tag3', 'bool', { t: true, f: false })] }),       // sobretemperatura
        o('text', { x: 118, y: 62, w: 64, h: 34, text: '!', fs: 24, fw: 'bold', ta: 'middle', fill: '@text', bind: [B('visible', '$tag3', 'bool', { t: true, f: false })] }),
        o('rect', { x: 316, y: 20, w: 30, h: 230, rx: 15, sw: 3, fill: '@panel', stroke: '@border', lvl: 0, lvlColor: '@bad', lvlDir: 'up', bind: [B('lvl', '$tag1 / $max', 'direct')] }),          // termómetro
        o('ellipse', { x: 308, y: 238, w: 46, h: 46, sw: 3, fill: '@bad', stroke: '@border' })
      ] };
    return [motor, gate, tank, conveyor, trafficlight, oven];
  }
  return { defs: defs, bladesPts: bladesPts };
}));
