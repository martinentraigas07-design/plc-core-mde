# Componentes gráficos y ventanas informativas — E10 RC3 (Sesión 2)

## Componentes (js/hmi/hmi_symbols.js)
Se construyen solo con primitivas y enlaces existentes (spin, flow, lvl, fill, stroke, visible, steps). **No añaden lógica**: representan TAGs; no escriben salidas ni generan sensores. Sin dependencias externas, sin imágenes pesadas.

| Componente | Representa | Animación (TAG) | Notas |
|---|---|---|---|
| Motor industrial | motor | giro continuo proporcional a velocidad simulada o duty | duty PWM ≠ velocidad medida |
| Portón corredizo | hoja, finales de carrera, sentido | desplazamiento por posición simulada | posición intermedia = variable de modelo (solo simulador) |
| Tanque con bomba | nivel, bomba, tuberías, válvula de consumo | nivel (`lvl`), flujo animado con la bomba | sensores X1/X2 como lámparas |
| Cinta transportadora | banda, rodillos, motor | movimiento ∝ velocidad | alertas de térmico y paro |
| Semáforo | tres luces + detector | luces por TAG | |
| Horno | cámara, resistencia, termómetro | color por temperatura (steps), termómetro (`lvl`) | marca de sobretemperatura |

Se agregan desde «Bloques genéricos» del editor SCADA y se enlazan a TAGs por parámetros (`tag1…tag4`).

## Ventana informativa (acción `info`)
Formato: `{ "ev":"click", "do":"info", "title":"…", "tags":["$tag1", …] }` (≤ 40 caracteres de título, ≤ 8 TAGs). Al tocar el objeto se abre una ventana **de solo lectura** con los valores en vivo, cada uno rotulado como *medido*, *calculado*, *simulado*, *estado de comando* o *configuración*. No modifica entradas ni salidas. Los parámetros vacíos se omiten (no se inventan variables). Una versión anterior a RC3-S2 descarta la acción desconocida con advertencia (formato aditivo).

## Reglas de clasificación de los ejemplos
A) señales externas simuladas (consola/modelo físico); B) órdenes operativas de la HMI (comandos VC que **entran al programa** y respetan sus enclavamientos); C) interacciones solo informativas. La HMI nunca activa una salida física ni simula un sensor. Detalle por ejemplo: Manual → «Los seis ejemplos integrales».
