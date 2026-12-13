# Motor PWM, Portón y propiedad de entradas — RC3 Sesión 1

Educativo/experimental: los valores del modelo son **simulados**; no hay validación física ni compilación ESP32 en esta entrega.

## Motor con velocidad proporcional (PWM) — rediseñado
* **AI0 = consigna manual** (consola de E/S, 0–4095 → 0–100 %). El modelo **no** posee AI0 (no hay segundo canal analógico).
* **X1 MARCHA / X2 PARADA** son entradas físicas (consola); el programa retiene la habilitación con un RS; PARADA domina. El HMI conserva solo la **PARADA OPERATIVA** (comando VC:0), integrada explícitamente en el programa (OR con X2).
* **PWM1 (Y1)** = AI0 (programa); **Y2** = habilitación del puente de potencia.
* **Modelo**: velocidad simulada (`MV:0`, `vel`) con inercia: `tauUp` (2,5 s) al acelerar, `tauDown` (4 s) al desacelerar, `vmax` 100; falla simulada «tope mecánico» (limita al 50 %). Sin sensores: no escribe ninguna entrada.
* **HMI**: componente «Motor industrial» (rotor con giro continuo proporcional a la velocidad simulada), medidor, barra, lámparas y botón de parada operativa. Sin slider de consigna ni botones duplicados.
* Equivalencia FBD ≡ Ladder ≡ FBD verificada con el oráculo `ir_check`.

## Portón corredizo — objeto gráfico
* Componente reutilizable «Portón corredizo» (hoja que se desplaza por enlace lineal de `x` a la posición), finales de carrera, motor y sentido. Se agrega desde el editor SCADA por TAGs (`tag1..tag6`).
* Modelo: `tViaje` 12 s (configurable), posición publicada `MV:0`, FC abierto/cerrado generados por el modelo (X1/X2). Falla simulada «atasco».
* ABRIR/CERRAR permanecen como **comandos operativos** del HMI (el CORE tiene solo dos entradas digitales, ambas usadas como FC). Limitación documentada.

## Propiedad de entradas (manual / automático / mixto)
* **Cargar** un modelo no toma ninguna entrada. **Iniciar** reclama solo las que sus sensores declaran; **Detener/Reiniciar** las libera (conservan el último valor).
* Manual: sin modelo, el usuario maneja X1/X2/AI0. Automático: el modelo genera todas sus señales (la consola las marca «MODELO» y bloquea su edición). Mixto: p. ej. cinta (X1 manual; X2 y AI0 del modelo).
* El tiempo del modelo es el reloj virtual (no la frecuencia de repintado).

## Pruebas
`t_e10_rc3_motor` (43), `t_e10_rc3_porton_inputs` (22), `t_e10_rc3_motor_ui` (navegador real, 0/25/50/61/75/100 %).
