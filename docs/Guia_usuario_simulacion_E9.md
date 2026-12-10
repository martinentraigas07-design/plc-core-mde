# Guía de usuario — Simulación de procesos y proyectos integrales (E9.5)

Para docentes y estudiantes. Todo lo de esta guía ocurre **en el simulador web**: no necesita hardware y **no envía nada a un PLC real**. Un proceso simulado no es una planta: sirve para probar que su programa «hace lo correcto» antes de conectarlo a algo de verdad. **No es un sistema de seguridad.**

## 1. Qué hay

| Cinco ejemplos completos | Qué se practica |
|---|---|
| **Tanque con bomba** | control por nivel (S/R), fuga simulada y diagnóstico |
| **Portón corredizo** | finales de carrera, enclavamiento, **portón atascado** |
| **Cinta transportadora** | paro de emergencia, térmico, velocidad normal |
| **Semáforo de cruce** | secuencia con temporizadores y fallo seguro (amarillo intermitente) |
| **Horno con termostato** (máquina personalizada) | regulación con histéresis, sonda trabada |

Están en `examples/integrales/`: `<nombre>.mdeproj.json` (proyecto integral: PLC + HMI + alarmas + tendencias + diagnóstico + modelo físico) y `<nombre>.plc` (solo el programa, importable en el editor FBD).

## 2. Primer recorrido (portón, ~5 minutos)

1. Abra `simulador.html`. Es **el único PLC simulado**: todas las pestañas de la barra (Inicio, FBD, Ladder, Monitor, SCADA, Procesos) usan el mismo.
2. **FBD** → botón *Importar* → `examples/integrales/porton.plc` → **Guardar en PLC** (aquí «el PLC» es el simulado). Luego pulse **RUN** en *Inicio* o en *Monitor*.
3. **Procesos** → elija «Portón corredizo» en *Ejemplo* → **Cargar en el editor** → **Cargar modelo** → **Iniciar**.
   El panel superior indica que el modelo **toma X1 y X2** (los finales de carrera): ya no se pueden mover a mano; el panel los marca «origen: MODELO».
4. **SCADA** → *Proyecto* → *Importar proyecto integral* → `porton.mdeproj.json` → marque secciones → **Aplicar** (pide confirmación). Se cargan el HMI, las alarmas, las tendencias y las reglas de diagnóstico. *Nada se envía al PLC.*
5. En el HMI mantenga pulsado **Abrir**: el PLC energiza el motor (Y1), el modelo mueve la hoja, se libera el final de «cerrado» y, a los 5 s, se activa el de «abierto»: el **PLC** detiene el motor. Pruebe **Cerrar**, y ambos botones a la vez (el enclavamiento no mueve nada).

## 3. La página Procesos

* **Cargar / validar:** el modelo es JSON declarativo (ver `Formato_modelos_fisicos_E9.md`). *Validar* explica qué falla y dónde (nombres no declarados, fórmulas no permitidas…). *Cargar* es todo-o-nada.
* **Iniciar · Pausar · Reanudar:** el PLC sigue ciclando aunque el modelo esté en pausa.
* **Paso (10 ms):** avanza el modelo exactamente un paso, solo en pausa; útil para ver una transición.
* **Reiniciar** (estado inicial, tiempo 0) · **Restablecer** (parámetros y fallas por defecto) · **Detener y liberar entradas** (devuelve X1/X2/AI0 al panel manual).
* **Velocidad** 0,1× a 100×: el resultado es **el mismo** a cualquier velocidad (el reloj es virtual), solo cambia cuánto tarda en pantalla.
* **Parámetros:** se editan en vivo (p. ej. la velocidad del portón, el caudal de la bomba).
* **Señales:** *Observado por el PLC* (lo que leen TAGs, HMI, alarmas y diagnóstico: X1, X2, AI0, Y1…Y4, con su «origen») y *Verdad del modelo* (estados internos, **solo para el docente**; no son TAGs).

## 4. Fallas simuladas

En «Fallas SIMULADAS» marque una casilla (p. ej. *Portón atascado*). Aparece el aviso **«FALLA SIMULADA activa … no es una falla real del PLC ni de la planta»** y la etiqueta [SIMULADA] en cada una.

**Experimento — portón atascado.** Active *atasco*, mantenga **Abrir** más de 15 s. El motor está energizado, la hoja no se mueve y el final de «abierto» nunca llega. En **SCADA → Diagnóstico** aparece *«El portón no llega al final de carrera de abierto»* con evidencia (ABRIR, MOTOR_ON, FC_ABIERTO), posibles causas y qué verificar. **El diagnóstico no sabe que la falla es simulada**: razona solo con lo que el PLC observa, como lo haría con una planta real. Pregunta para el aula: ¿qué otra falla produce el *mismo* síntoma? (final de carrera roto, cable cortado, motor sin fuerza…)

**Experimento — horno con sonda trabada.** Active *sonda trabada en 0* y ponga en marcha el horno. El PLC cree que está frío y mantiene el calefactor encendido; la temperatura **real** (en «Verdad del modelo») supera los 195 °C pero el indicador de sobretemperatura **no se enciende**, porque el PLC solo ve la sonda. El diagnóstico detecta «calefactor encendido sin que suba la temperatura». *Moraleja:* un sistema que confía en un único sensor no puede detectar que ese sensor miente; por eso las plantas reales llevan protecciones independientes.

## 5. Exportar e importar un proyecto

SCADA → **Proyecto**:
* **Exportar proyecto integral:** descarga `<nombre>.mdeproj.json` (HMI, TAGs, alarmas, tendencias, diagnóstico y —dentro del simulador— el modelo físico). **No incluye** contraseñas, PIN, tokens, estado de comandos, valores en ejecución ni historiales.
* **Importar:** primero una **vista previa** (qué secciones trae, avisos, qué se ignora); usted elige qué secciones aplicar y confirma. Si algo falla **se revierte todo**. Un archivo dañado, de una versión futura o con claves peligrosas **se rechaza** sin cambiar nada. El programa PLC **no** se aplica desde aquí (se guarda con el editor).
* **Guardar en el PLC / Cargar del PLC / Restaurar anterior / Verificar:** solo con un PLC real conectado (ver `Arquitectura_persistencia_SCADA_E9.md`); piden confirmación y avisan si otra persona cambió el proyecto.

## 6. Crear su propio proceso

1. En Procesos, cargue un ejemplo parecido y **edite el JSON** (parámetros → estados → elementos → sensores).
2. Use **Validar** hasta que no haya errores; el probador de fórmulas (campo «Probar fórmula») evalúa una expresión con los valores actuales.
3. Defina **qué sensores** ve el PLC (X1, X2, AI0) y asegúrese de que su programa **usa esas entradas**.
4. Agregue **fallas simuladas** para practicar diagnóstico.
5. Guarde todo con **Exportar proyecto integral**.

Reglas útiles: un estado lo calcula un solo elemento; las constantes de tiempo en segundos; el paso es de 10 ms (no ponga `tau` menor a 0,05 s); el AI0 va de 0 a 4095 (escale con `valor * 4095 / máximo`).

## 7. Si algo no anda

| Síntoma | Qué mirar |
|---|---|
| «No se puede iniciar» | ¿hay un modelo cargado? ¿está en estado de error numérico? use **Reiniciar** |
| El PLC no se mueve | ¿está en **RUN**? ¿cargó el programa del ejemplo? (Procesos no carga el programa por usted) |
| No puedo mover un pulsador del panel | está gobernado por el modelo: **Detener y liberar entradas** |
| El modelo se detuvo solo | error numérico (3 pasos seguidos con valor no finito): revise divisiones por cero/raíces negativas |
| Dos pestañas abiertas | solo una ejecuta el PLC simulado; la otra lo avisa y ofrece «Tomar el control» |
| Importé un proyecto y la sección «Modelo» no se puede marcar | está en una página sin motor de procesos (p. ej. el firmware): ábralo dentro de `simulador.html` |
