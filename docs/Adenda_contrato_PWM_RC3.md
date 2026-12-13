# Adenda RC3 al contrato SCADA — semántica PWM / digital (6.10.0-rc.3 — E10 RC3)

Documento aditivo. **No cambia** `api`, formatos de proyecto, IR ni el protocolo Modbus. El firmware solo cambia el identificador de versión.

## 1. Los cinco conceptos (antes mezclados en la consola)

| Concepto | Dónde vive | Campo / TAG |
|---|---|---|
| Estado lógico de la salida | programa (`outputs[]`) | `out` (máscara), TAG `DO:n` |
| Estado digital **efectivo** (tras STOP/inhibición) | pin físico | `ef` (máscara) |
| Modo del canal (digital vs PWM) | programa (bloque `pwm` escribe el canal) | `pm` (máscara de canales en modo PWM) |
| Duty **solicitado** | programa | *no expuesto* (exigiría firmware; no se justificó) |
| Duty **efectivo** | pin físico | `pwm[i]` (cuentas 0–4095); TAG `PW:n` (compatibilidad) y **`PD:n` (nuevo)** |

Hallazgo: `pwm[i]` vale 4095 para un canal digital activo (así lo entrega el firmware); la consola del simulador mostraba 0 % para ese mismo canal (`SimState.pwmValues`). Dos semánticas para el mismo dato. No se reprodujo la captura exacta del usuario (PWM Y1 100 % en HMI / 0 % en consola con DO0 y DO2 encendidos); sí se corrigió la inconsistencia verificada.

## 2. Cambios

* **TAG `PD:n`** (n = 0..3): duty PWM efectivo, **solo** si el bit `n` de `pm` está activo; en un canal digital el TAG queda *sin dato* (no se presenta un digital como «PWM 100 %»). Escala 0–4095 → 0–100 %.
* **TAG `MV:n`** (n = 0..7): variables publicadas por el modelo físico del simulador (`publish`, p. ej. velocidad, posición). Solo existe si `info.mv_slots` > 0 (el firmware no lo informa ⇒ «no existe en este PLC»). **Son valores simulados, no mediciones.**
* **Snapshot**: campo `mv` (8 elementos, `null` de relleno) únicamente cuando hay un modelo con variables publicadas; el snapshot del firmware no cambia (paridad FW == SIM verificada).
* **Consola del simulador**: LEDs DO desde `ef`; barra PWM solo en canales con `pm`; un canal digital muestra «DIG ON» / «DIG».
* `PW:n` no cambia (compatibilidad con proyectos existentes).
* Resumen de calidad de datos y diagnóstico S0005: los TAG integrados `PDn`/`MVn` ausentes **no** cuentan como «sin dato» (son opcionales).

## 3. Consumidores revisados
`js/scada/scada_core.js` (parseRef/readRef/límites), `scada.html` y `hmi.html` (registro de TAG integrados), `js/hmi/hmi_app.js` (grupos de recursos), `js/scada/scada_sup.js` y `scada_diag.js` (conteos), `simulator/sim_panel.js` (consola), `simulator/plc_sim_scada.js` (snapshot/info).

## 4. Pruebas
`t_e10_rc3_motor` (C1–C4 y lazo cerrado 0/25/50/61/75/100 %), `t_e9_fw` (paridad FW == SIM), `t_e9_page` (51 TAG), navegador real `t_e10_rc3_motor_ui` (consola ↔ snapshot ↔ HMI).
