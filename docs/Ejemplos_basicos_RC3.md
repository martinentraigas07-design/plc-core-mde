# Ejemplos básicos RC3 — generados y verificados

Generado por `tools/build_basic_examples.js`. Cada Ladder se obtiene con el conversor del editor y se recompila y compara (ir_check) con el FBD; la tabla de verdad se ejecuta en el simulador.

| Ejemplo | Ladder | Equivalencia verificada | Tabla/valores esperados |
|---|---|---|---|
| Una salida activada por una entrada | sí | sí (ir_check + oráculo del conversor) | OK |
| Compuerta AND | sí | sí (ir_check + oráculo del conversor) | OK |
| Compuerta OR | sí | sí (ir_check + oráculo del conversor) | OK |
| Inversión (NOT) | sí | sí (ir_check + oráculo del conversor) | OK |
| Marcha / paro con enclavamiento (RS) | sí | sí (ir_check + oráculo del conversor) | OK |
| Temporizador a la conexión (TON) | sí | sí (ir_check + oráculo del conversor) | OK |
| Contador ascendente (CTU) | sí | sí (ir_check + oráculo del conversor) | OK |
| PWM proporcional a una entrada analógica | sí | sí (ir_check + oráculo del conversor) | OK |
