/* PLC-CORE-MDE — Base de conocimiento del motor de diagnóstico (E9.4)
 * Acotada y VERSIONADA. Cada entrada resume en pocas líneas (texto propio, no copiado) un tema y APUNTA a secciones REALES del manual o de
 * los documentos del proyecto. Las referencias se verifican con tests/t_e9_4_kb.js (el ancla o el encabezado deben existir).
 * Tipos de referencia: {t:'manual', a:'<id de ancla de manual.html>', h:'<encabezado exacto>'} · {t:'doc', f:'docs/<archivo>.md', h:'<encabezado exacto>'}
 * No reemplaza al manual: solo orienta. Sin red, sin dependencias. UMD.
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.ScadaDiagKb = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var VERSION = 1, MAX_ENTRIES = 40, MAX_TEXT = 320;
  var M = function (a, h) { return { t: 'manual', a: a, h: h }; };
  var D = function (f, h) { return { t: 'doc', f: 'docs/' + f + '.md', h: h }; };
  var TRB = 'troubleshooting';
  var ENTRIES = [
    { key: 'comms.link_lost', title: 'Pérdida o retraso del enlace con el PLC', text: 'La página consulta al PLC por HTTP. Si no llegan respuestas, los TAGs pasan a UNAVAILABLE (nunca se muestra 0) y las alarmas dejan de evaluarse. Primero se descarta lo físico y la red; después, que el PLC esté en RUN.',
      refs: [M(TRB, 'El programa se guarda pero el PLC no responde'), D('Guia_supervision_E9_3', '3. Calidad de datos')] },
    { key: 'sys.scan_frozen', title: 'Scan del PLC sin avanzar', text: 'El contador de scan debe crecer mientras el PLC está en RUN. Si se detiene, los valores de entrada/salida pueden ser viejos aunque la comunicación funcione, por eso su calidad baja a UNCERTAIN.',
      refs: [M('scan', 'Ciclo de scan del PLC'), M(TRB, 'El programa se guarda pero el PLC no responde')] },
    { key: 'sys.plc_stop', title: 'PLC en STOP', text: 'En STOP el programa no se ejecuta y las salidas no se actualizan. Los valores de memoria quedan congelados, así que se marcan como inciertos.',
      refs: [M(TRB, 'El programa se guarda pero el PLC no responde'), D('Seguridad_comandos_E9_1', '2.2 STOP, reload, reinicio y pérdida de comunicación')] },
    { key: 'sys.clock', title: 'Reloj del equipo y marcas de tiempo', text: 'Las marcas civiles vienen del reloj del navegador (el ESP32 no tiene RTC en este proyecto). Los retardos usan un reloj monotónico, por lo que un salto de hora no los altera pero puede dejar huecos en la línea de tiempo.',
      refs: [D('Arquitectura_historico_E9_3', 'Adquisición: del navegador, no del PLC')] },
    { key: 'data.tag_invalid', title: 'TAG sin dato con el enlace sano', text: 'Un TAG apunta a una variable del PLC por su referencia. Si el área o el índice no existen, el TAG queda UNAVAILABLE aunque el PLC responda. Se corrige revisando la referencia o el tipo del TAG.',
      refs: [D('Guia_supervision_E9_3', '3. Calidad de datos')] },
    { key: 'data.cfg_orphans', title: 'Alarmas o series que apuntan a TAGs borrados', text: 'Las alarmas y series del historial se enlazan a TAGs por su id. Si el TAG se borra, quedan huérfanas y dejan de evaluarse.',
      refs: [D('Guia_supervision_E9_3', '2. Alarmas')] },
    { key: 'data.hist_error', title: 'Errores al guardar el historial', text: 'El historial vive en IndexedDB del navegador. Puede fallar por cuota llena, modo privado o porque otra pestaña es la escritora. Los datos en memoria se conservan mientras la página siga abierta.',
      refs: [D('Arquitectura_historico_E9_3', 'Recuperación'), D('Arquitectura_historico_E9_3', 'Varias pestañas')] },
    { key: 'logic.multi_writer', title: 'Varios bloques escriben la misma salida', text: 'En cada scan se evalúan todos los bloques; si dos escriben la misma salida, prevalece el último evaluado y el otro parece «no responder». Conviene reunir las condiciones en un único bloque de salida.',
      refs: [M(TRB, 'La salida OUT no responde'), M('scan', 'Ciclo de scan del PLC')] },
    { key: 'logic.bad_ref', title: 'Referencia a un bloque inexistente', text: 'Una entrada apunta a un índice fuera del programa. El compilador del editor normalmente lo evita; puede aparecer en archivos editados a mano o corruptos. Se resuelve volviendo a compilar el programa desde el editor.',
      refs: [D('Formato_proyecto_PLC', 'Estructura')] },
    { key: 'logic.unconnected', title: 'Bloques sin conectar', text: 'Una entrada sin conectar se evalúa como 0 (falso). Un bloque cuya salida no alimenta a nadie no tiene efecto sobre el proceso.',
      refs: [M(TRB, 'La salida OUT no responde')] },
    { key: 'logic.contradiction', title: 'Condiciones contradictorias', text: 'Combinar una señal con su negación (AND o OR) produce un resultado constante. Suele indicar un error de cableado lógico o un bloque sobrante.',
      refs: [M('ejemplos', 'Tags a configurar')] },
    { key: 'logic.feedback', title: 'Realimentación en el programa', text: 'Un lazo que pasa por un bloque con memoria (RS, SR, temporizador) es normal en enclavamientos. Un lazo sin memoria depende del orden de evaluación del scan y puede oscilar.',
      refs: [M('scan', 'Ciclo de scan del PLC')] },
    { key: 'logic.timer_pt', title: 'Temporizadores con tiempo inadecuado', text: 'Con un valor de tiempo (PT) igual a 0 el temporizador vence de inmediato; con valores muy grandes parece no actuar nunca.',
      refs: [M(TRB, 'Un temporizador se activa instantáneamente')] },
    { key: 'logic.counter', title: 'Contadores que no cuentan o cuentan de más', text: 'Un contador cuenta flancos, no niveles; sin antirrebote puede contar de más y sin reset solo se reinicia al reiniciar el PLC.',
      refs: [M(TRB, 'El contador no cuenta o cuenta de más')] },
    { key: 'process.no_response', title: 'Orden sin confirmación del actuador', text: 'Se dio la orden (salida o comando) pero el TAG de confirmación no llegó dentro del tiempo configurado. Puede ser el actuador, el sensor de confirmación, el cableado o la propia lógica.',
      refs: [M(TRB, 'La salida OUT no responde'), D('Especificacion_VCMD_VSET', '6. Semántica ante eventos')] },
    { key: 'process.limit_switch', title: 'Movimiento que no llega a su final de carrera', text: 'Tras ordenar el movimiento, el final de carrera esperado no se activó en el tiempo previsto. Compare con el tiempo real de recorrido para fijar el límite en la regla.',
      refs: [D('Guia_supervision_E9_3', '5. Tendencias')] },
    { key: 'process.sensor_conflict', title: 'Sensores contradictorios', text: 'Dos señales que no pueden ser verdaderas a la vez (por ejemplo nivel alto y nivel bajo) lo están. Apunta al sensor, su cableado o su calibración; no implica cuál de los dos está mal.',
      refs: [D('Guia_supervision_E9_3', '3. Calidad de datos')] },
    { key: 'process.out_of_limits', title: 'Valor fuera de límites', text: 'Una magnitud superó el rango definido para el proceso. Las alarmas de límite (HH/H/L/LL) cubren la notificación; el diagnóstico aporta contexto.',
      refs: [D('Guia_supervision_E9_3', '2. Alarmas')] },
    { key: 'process.level_stuck', title: 'Magnitud que no evoluciona', text: 'Con el actuador en marcha la variable no cambió lo esperado en la ventana definida. Compare la tendencia con el historial antes de concluir.',
      refs: [D('Guia_supervision_E9_3', '5. Tendencias')] },
    { key: 'process.recurring', title: 'Alarmas o eventos recurrentes', text: 'Una condición se repite varias veces en poco tiempo. Puede ser un umbral mal ajustado, ruido de señal o un problema intermitente real.',
      refs: [D('Guia_supervision_E9_3', '2. Alarmas')] },
    { key: 'process.sequence', title: 'Secuencia incompleta', text: 'Se inició una secuencia de etapas y alguna no se cumplió en el tiempo previsto. La regla indica en cuál se detuvo.',
      refs: [M('ejemplos', 'Tags a configurar')] },
    { key: 'process.runtime', title: 'Tiempo de operación excesivo', text: 'Un equipo lleva más tiempo en marcha o en una etapa que el límite definido. Revise si el proceso se completó o si falta una condición de fin.',
      refs: [D('Guia_supervision_E9_3', '5. Tendencias')] }
  ];
  function get(key) { for (var i = 0; i < ENTRIES.length; i++) if (ENTRIES[i].key === key) return ENTRIES[i]; return null; }
  return { VERSION: VERSION, MAX_ENTRIES: MAX_ENTRIES, MAX_TEXT: MAX_TEXT, entries: function () { return ENTRIES.slice(); }, get: get, keys: function () { return ENTRIES.map(function (e) { return e.key; }); } };
}));
