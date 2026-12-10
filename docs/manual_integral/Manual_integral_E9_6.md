---
title: "PLC-CORE-MDE — Manual integral"
subtitle: "Versión 6.9.0-rc.1 (candidata a versión final, etapa E9.6) · MDE Electrónica · Trelew, Chubut"
lang: es
---

> **Estado del firmware.** El firmware continúa **PENDIENTE DE COMPILACIÓN Y VALIDACIÓN EN ESP32 FÍSICO.** Todo lo que este manual describe como «verificado» se probó en una computadora (Node.js, Chromium real y pruebas de host con las fuentes de Arduino-ESP32 2.0.17), no en un ESP32.
>
> **Esto no es un PLC de seguridad.** PLC-CORE-MDE es una plataforma **educativa y experimental**. No declara ni acredita cumplimiento de normas (IEC 61131, IEC 61508, ISO 13849 u otras). No debe proteger personas ni equipos reales.

**Cómo leer este manual.** Cada tema indica con una etiqueta qué es lo que existe hoy:

* **[Implementado]** — está en esta versión y tiene pruebas automáticas en computadora.
* **[Implementado, sin validar en ESP32]** — está en el firmware fuente, pero solo se verificó en computadora.
* **[Previsto]** — es una idea o límite pendiente; **no** está hecho.

# Parte A — Qué es y cómo empezar

## 1. Qué es PLC-CORE-MDE y para qué sirve {#t01}

PLC-CORE-MDE es un PLC didáctico sobre ESP32 con herramientas web para programarlo (diagramas de bloques FBD y Ladder), observarlo (Monitor), supervisarlo (SCADA/HMI con TAGs, alarmas, tendencias y diagnóstico) y probarlo contra un **proceso simulado** sin hardware. Está pensado para docentes y alumnos de 12 a 14 años y para quienes enseñan automatización.

**[Implementado]** Todo el entorno web corre también como **simulador** en el navegador: el PLC simulado ejecuta su ciclo de scan y un modelo físico simple cierra el lazo entre las salidas y las entradas.

**Lo que no es.** No es un PLC industrial ni de seguridad; no es un SCADA de planta; los modelos físicos son de orden bajo y didácticos; la red del PLC se considera **de confianza** (no hay HTTPS ni autenticación fuerte).

## 2. Primer uso del simulador {#t02}

**[Implementado]** Abra `simulador.html` en el navegador (no hace falta instalar nada ni usar Node.js). En **Inicio** aparece la guía «Primeros pasos» con **nueve pasos**, cada uno con un botón que lo lleva a la página correcta:

1. Mirar la galería de ejemplos.
2. Abrir un ejemplo (vista previa; no cambia nada hasta confirmar).
3. Ver el programa en el editor.
4. Cargarlo en el PLC simulado (queda **detenido**, en STOP).
5. Ejecutar el PLC simulado (RUN es una acción aparte).
6. Iniciar el proceso simulado (página **Procesos**).
7. Ver la pantalla SCADA/HMI.
8. Provocar una falla **simulada** y observar alarmas y diagnóstico.
9. Guardar su trabajo con «Exportar proyecto completo».

Las marcas «hecho» son una ayuda personal guardada en el navegador.

![Guía de primeros pasos (Inicio)](../capturas_E9_6/primer_uso_claro.png)

## 3. Las ocho páginas del simulador {#t03}

**[Implementado]** El simulador es **un marco único** con ocho páginas: **Inicio, Editor FBD, Editor Ladder, Monitor, SCADA, Procesos, Manual y Acerca de**. El marco es el único dueño del PLC simulado y del proceso; las páginas comparten ese estado. Hay un **panel flotante** de control del PLC simulado, que puede colapsarse. Las páginas se adaptan a anchos de 1440, 1366, 1024, 768 y 390 px y a tema claro y oscuro (se verificó sin desbordes horizontales).

![SCADA en tema claro, 1440 px](../capturas_E9_6/ui_light_1440_scada.png)

![SCADA en tema oscuro, 390 px](../capturas_E9_6/ui_dark_390_scada.png)

## 4. Cargar el firmware en un ESP32 y la web en SPIFFS {#t04}

**[Implementado, sin validar en ESP32]** Se usa **Arduino IDE 1.8.19**, el paquete de placas **esp32 de Espressif 2.0.17** y la librería **ArduinoJson 6.x**. Se abre `firmware/PLC_CORE_MDE.ino` (el IDE incluye todos los `.cpp/.h`), se elige *ESP32 Dev Module* con flash de 4 MB y manda `firmware/partitions.csv`. La carpeta `firmware/data` ya viene generada: **no se necesita Node.js**. Se sube con el plugin *ESP32 Sketch Data Upload*.

Los pasos completos están en `docs/Guia_instalacion_Arduino_IDE_1_8_19.md` y `docs/Guia_carga_SPIFFS.md`. **Antes de usar el equipo con alumnos** cambie el PIN de comandos (`SCADA_PIN`, por defecto `0000`) en `firmware/scada_config.h`.

Si el compilador informa un error, **no se había compilado con Arduino-ESP32 en el entorno de desarrollo**: envíe el mensaje completo para corregirlo.

# Parte B — Programar el PLC

## 5. Editor FBD (bloques de función) {#t05}

**[Implementado]** El editor FBD permite armar un programa uniendo bloques (entradas, salidas, lógica, temporizadores, contadores, comparadores, aritmética). El programa se guarda como un proyecto y se transfiere al PLC (simulado o real) con «Guardar en PLC». La referencia de bloques está en el **Manual de programación** (página *Manual*).

## 6. Editor Ladder (contactos y bobinas) {#t06}

**[Implementado]** Representa lo mismo en lenguaje de contactos. Un programa Ladder se convierte a la misma representación interna que usa el PLC. El formato de archivo está en `docs/Formato_proyecto_PLC.md`.

## 7. Direccionamiento: entradas, salidas y memoria {#t07}

**[Implementado]** El PLC simulado tiene **2 entradas digitales (X1, X2), 1 entrada analógica (AI0, 0–4095) y 4 salidas (Y1–Y4)**, además de marcas de memoria, temporizadores y contadores. Un modelo físico solo puede escribir X1, X2 y AI0 (los sensores).

## 8. Ciclo de scan {#t08}

**[Implementado]** El PLC repite: leer entradas → ejecutar el programa → escribir salidas. En el simulador el ciclo es de **10 ms**. El detalle del scan está en el Manual de programación (tema «Ciclo de scan del PLC»).

## 9. Monitor {#t09}

**[Implementado]** La página Monitor muestra en vivo entradas, salidas y estado del PLC. En el simulador permite observar el efecto de RUN/STOP.

# Parte C — Supervisión (SCADA/HMI)

## 10. Editor y vista HMI {#t10}

**[Implementado]** Se arma una pantalla con objetos (indicadores, botones, medidores, textos) enlazados a **TAGs**. Las pantallas se guardan con el proyecto. Guía: `docs/Guia_editor_HMI_E9_2.md`.

## 11. TAGs e identificadores persistentes {#t11}

**[Implementado]** Un TAG es una variable con nombre (por ejemplo `NIVEL`) que apunta a una dirección: `DI:0` (entrada), `VC:0` (bit de comando virtual), etc. Cada TAG recibe un **id persistente** (`T1001`, `T1002`, …) que **no cambia** si se renombra o se reordena la lista. **Las alarmas y las tendencias se enlazan por id; la pantalla HMI y el diagnóstico, por nombre.** Los proyectos antiguos (formato v1) se migran al formato v2 al abrirse.

## 12. Alarmas {#t12}

**[Implementado]** Cada alarma mira un TAG con un tipo (`ON` para un bit, o límites `HH`, `H`, `L`, `LL` para un valor) y tiene prioridad, reconocimiento, puesta en espera (shelve) y registro de eventos. Una alarma **queda registrada hasta que alguien la reconoce**, aunque la condición haya desaparecido.

## 13. Tendencias e histórico {#t13}

**[Implementado]** Las series de tendencia se enlazan a TAGs por id y se muestran en la pantalla de Tendencias. El histórico se guarda en el navegador (IndexedDB) y se **puede exportar**. No se incluye en el archivo de proyecto.

## 14. Diagnóstico guiado {#t14}

**[Implementado]** El motor de diagnóstico evalúa reglas sobre los **TAGs observados** (lo que el PLC realmente ve) y propone causas probables y verificaciones. Tipos de regla: condición (`cond`), falta de respuesta (`noResponse`), falta de cambio (`noChange`), repetición (`recurrence`) y secuencia dentro de un tiempo (`sequence`). Cada hallazgo muestra la **evidencia** (los valores de los TAGs usados) y enlaces a la base de conocimiento.

**Punto importante:** el diagnóstico **no conoce** las fallas que se inyectan en la simulación; solo ve lo que el PLC observa. Las reglas de los ejemplos son ilustrativas; en una planta real hay que ajustar tiempos y umbrales. Guía: `docs/Guia_usuario_diagnostico_E9.md`.

## 15. Comandos remotos y su seguridad {#t15}

**[Implementado, sin validar en ESP32]** SCADA puede enviar órdenes cortas (bits `VC` y valores `VS`) al PLC solo si el firmware las habilita (`SCADA_COMMANDS_ENABLED`, **desactivado por defecto**) y el operador «arma» una sesión con PIN. La sesión vence a los 120 s sin uso. Cinco medidas: comparación de PIN en tiempo constante, bloqueo creciente tras intentos fallidos (30 a 240 s), revocación del token tras 10 solicitudes consecutivas con token inválido, ningún secreto se devuelve en las respuestas y guardar/importar un proyecto **nunca** habilita comandos.

**El PIN, el CRC-32 y la cabecera `X-PLC-Action` son frenos contra errores, no autenticación.** Cualquier equipo de la red del PLC puede hacer una petición bien formada. Use una red de confianza o aislada.

# Parte D — Proyecto, tiempo y procesos

## 16. El proyecto integral y el gestor de proyecto {#t16}

**[Implementado]** Un **proyecto integral** es un solo archivo (`.mdeproj.json`, formato v2) con seis secciones: **programa PLC, HMI y TAGs, alarmas, tendencias, diagnóstico y modelo del proceso**. En SCADA → **Proyecto** están las acciones, que son **separadas a propósito**:

* **Abrir** (vista previa y confirmación): el programa queda en el **espacio de trabajo**; **no se ejecuta nada ni se envía nada al PLC**.
* **Abrir el programa en el editor.**
* **Cargar en el simulador:** el programa queda cargado y el PLC **detenido (STOP)**. Un proyecto nuevo parte con entradas y salidas en reposo.
* **Ejecutar** (RUN): acción propia del simulador.
* **Exportar proyecto completo.**

El gestor avisa de **cambios sin guardar** y pide confirmación antes de reemplazarlos. El archivo no contiene PIN, tokens ni historiales. Formato: `docs/Formato_proyecto_integral_E9.md`.

![Vista previa al abrir un proyecto](../capturas_E9_6/gestor_vista_previa.png)

## 17. Reloj virtual {#t17}

**[Implementado]** El simulador tiene un **reloj virtual** que se puede **pausar, avanzar paso a paso (10 ms) y acelerar de 0,1× a 100×**. Hay tres tiempos: virtual (del modelo), real (de la computadora) y civil (fecha y hora para registros). Si la computadora no alcanza la velocidad pedida, se informa la **velocidad efectiva**. En una prueba de este equipo (2 núcleos, ver tema 24) las velocidades pedidas de 1×, 10× y 100× se sostuvieron con el modelo de cada ejemplo.

## 18. Procesos y modelos físicos {#t18}

**[Implementado]** Un modelo es un archivo JSON (`plc-core-mde.sim.model`) con **estados** (nivel, temperatura…), **elementos** (integrador, primer orden, rampa, retardo, histéresis), **sensores** que escriben X1, X2 o AI0, y **entradas** que leen las salidas del PLC. Las fórmulas usan una lista cerrada de funciones. La página **Procesos** carga un modelo, lo inicia, lo pausa y muestra por separado las **señales observadas** y la **verdad del modelo** (que **no** es un TAG). Formato: `docs/Formato_modelos_fisicos_E9.md`.

**Límites:** modelos de orden bajo; paso fijo de 10 ms; un modelo por simulador; no simula dinámica de fluidos ni electrónica.

## 19. Editor visual de modelos físicos {#t19}

**[Implementado, solo en el simulador]** Dentro de Procesos, el **editor visual** permite crear un modelo sin escribir JSON: estados, parámetros, elementos, sensores, entradas, fallas y unidades. Valida mientras se escribe, muestra una **vista previa aislada** (que no toca el PLC simulado) y solo aplica el modelo cuando se confirma. El JSON sigue disponible en «Opciones avanzadas». Este editor y los modelos **no entran en el firmware**.

![Editor visual de modelos (tema claro)](../capturas_E9_6/editor_modelo_claro.png)

## 20. Fallas simuladas {#t20}

**[Implementado]** Cada modelo define fallas (por ejemplo «fuga», «portón atascado», «sensor trabado»). Toda falla está rotulada **[SIMULADA]**. Sirven para enseñar a **diagnosticar**: el alumno activa una falla (o la activa otra persona), y debe reconocerla mirando alarmas, tendencias y diagnóstico, sin ver «la verdad del modelo».

# Parte E — Los cinco ejemplos

Los cinco ejemplos son proyectos integrales completos: programa, pantalla, TAGs, alarmas, tendencias, diagnóstico y modelo. Se abren desde la **galería** (SCADA → Proyecto) o con los botones de la guía de Inicio, sin buscar archivos. Cada ejemplo se validó en Chromium real: operación normal, falla simulada, recuperación, tres velocidades y capturas en tema claro y oscuro (`docs/capturas_E9_6/`).

## 21. Tanque con bomba {#t21}

Una bomba llena un tanque con sensores de nivel bajo y alto y un nivel analógico. Alarmas: nivel muy alto (HH 90) y muy bajo (L 10). Fallas simuladas: **fuga**, sensor alto trabado, lectura analógica trabada. Diagnóstico: «Bomba en marcha sin que suba el nivel»; sensores contradictorios; nivel fuera de rango; arranques repetidos; bomba funcionando demasiado tiempo.

![Tanque con una fuga simulada](../capturas_E9_6/ejemplo_tanque_falla_claro.png)

## 22. Portón corredizo {#t22}

Órdenes ABRIR/CERRAR, finales de carrera y motor. Fallas simuladas: **atasco**, final de carrera de abierto o cerrado trabado. Diagnóstico: el portón no llega al final de carrera; finales contradictorios; órdenes simultáneas. *Nota didáctica:* si la falla se activa cuando el portón ya llegó al final, no se nota; hay que activarla antes de ordenar abrir.

## 23. Cinta, semáforo y horno {#t23}

* **Cinta:** orden de marcha, paro de emergencia (didáctico), térmico y velocidad. Fallas simuladas: sobrecarga, patinaje, sensor de velocidad trabado. Diagnóstico: orden sin confirmación del contactor; secuencia de arranque incompleta; térmico disparado con orden de marcha. El térmico dispara y rearma varias veces, por lo que las alarmas pueden aparecer y desaparecer.
* **Semáforo:** luces roja, amarilla y verde con detector de vehículos y pulsador de peatón. Fallas simuladas: pico de llegada de vehículos y detector sordo. Alarma: cola larga (H 20). Diagnóstico: más de una luz encendida, todas apagadas con el PLC en RUN, verde demasiado tiempo.
* **Horno (máquina con termostato):** marcha, calefactor y sonda de temperatura. Fallas simuladas: sonda trabada, resistencia débil, desvío de la sonda. Alarma: sobretemperatura (HH 195). Diagnóstico: calefactor encendido sin que suba la temperatura; encendido demasiado tiempo; sobretemperatura.

**Ninguna lógica de «paro» de estos ejemplos protege a personas.**

# Parte F — Almacenamiento, rendimiento y seguridad

## 24. Rendimiento medido {#t24}

**[Implementado]** Las mediciones de la etapa E9.6 se hicieron en una computadora de desarrollo (no en un ESP32) y están detalladas, con el equipo y las limitaciones, en `docs/Informe_rendimiento_E9_6.md`. Resumen: el ciclo de scan simulado cuesta una fracción de milisegundo por ciclo, el modelo y el diagnóstico caben holgadamente en el paso de 10 ms y el simulador sostiene 100× en este equipo. **En un ESP32 los tiempos serán otros y no están medidos.**

## 25. Almacenamiento en el ESP32 {#t25}

**[Implementado, sin validar en ESP32]** La flash de 4 MB se reparte así: `nvs` 20 KiB, `app0` 1728 KiB, `spiffs` 2240 KiB y `coredump` 64 KiB, **sin OTA** (se programa por USB). La web de `firmware/data` se entrega **comprimida con GZIP** (50 de 51 archivos) y ocupa 470.559 B, aproximadamente el 22 % de SPIFFS. El simulador, la galería, el editor de modelos y los ejemplos **no se copian al firmware**. El PLC guarda **un proyecto** (con una copia anterior) con un máximo provisional de 192 KiB. **No se modificaron las particiones** y las reservas de espacio libre se conservaron. Detalle: `docs/Informe_almacenamiento_E9_6.md`.

## 26. Seguridad: lo que hay y lo que no {#t26}

Ver el tema 15 y `docs/Seguridad_persistencia_E9_6.md`. En resumen: red de confianza; comandos remotos desactivados por defecto; PIN contra errores, no autenticación; sin HTTPS; el CRC-32 detecta daño accidental, no manipulación.

# Parte G — Ayuda

## 27. Resolución de problemas {#t27}

* **La página no abre el simulador:** abra `simulador.html` (no `index.html` suelto) con un navegador moderno. Los ejemplos y la guía de primeros pasos funcionan **solo dentro del simulador**.
* **Abrí un ejemplo y no pasó nada:** abrir solo muestra la vista previa; hay que elegir «Aplicar», confirmar y luego «Cargar en el simulador».
* **El PLC no se mueve:** está en STOP. Ejecutar es una acción aparte (botón RUN).
* **El proceso no responde:** inicie el modelo en Procesos. Si hubo un error numérico, use «Reiniciar».
* **El diagnóstico no muestra nada:** necesita que el PLC esté en RUN y que el proceso corra. Algunas reglas esperan un tiempo.
* **El simulador va más lento de lo pedido:** mire la velocidad efectiva; reduzca la velocidad o cierre otras pestañas. Si la pestaña pasa a segundo plano, el navegador puede ralentizar el scan.
* **Los comandos remotos no funcionan en el PLC real:** están deshabilitados por defecto.

## 28. Estado de validación, límites y pendientes {#t28}

**Verificado en computadora:** baterías de pruebas de Node.js; pruebas de interfaz en Chromium real; pruebas de host del firmware con las fuentes de Arduino-ESP32 2.0.17.

**No verificado:** compilación con Arduino IDE 1.8.19; ejecución en ESP32 físico; RAM libre, tiempos y desgaste de SPIFFS; comportamiento con varios clientes simultáneos; Safari, Firefox y tabletas.

**[Previsto]** Compilar y medir en ESP32 físico; ajustar los límites de proyecto según esas mediciones; definir una política de exportación de históricos más amplia. Nada de esto está hecho.

**Referencias.** Las referencias de la base de conocimiento del diagnóstico a este manual se verifican con `tests/t_e9_4_kb.js`. Los documentos técnicos de cada etapa están en `docs/`.
