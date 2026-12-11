# Ejemplo integral 6: Motor con velocidad proporcional (PWM) — 6.10.0-rc.2 — E10

**Didáctico.** No es una conexión eléctrica directa a un motor: la salida PWM (Y1, GPIO del canal 0) debe comandar una **etapa de potencia** (puente H o driver con alimentación, protecciones y, si corresponde, parada de seguridad cableada). STOP del PLC no es una parada de emergencia certificada.

## Qué muestra
- **Entrada analógica virtual**: consigna `VS0` (setpoint SCADA, 0–100 % ↔ 0–4095), escrita desde el deslizador de la HMI.
- **Habilitación y paro**: `ARRANCAR` (V0) y `PARAR` (V1) alimentan un bloque **RS** (PARAR domina) cuya salida es **Y2** (habilitación del puente de potencia).
- **Salida PWM**: bloque PWM1 alimentado por VS0 (5 kHz, 12 bits).
- **SCADA**: indicador de aguja y valor en %, barra del PWM, lámpara de puente habilitado, motor gráfico (rotor que gira proporcional a la velocidad medida), alarma de velocidad alta, tendencia y una regla de diagnóstico (puente habilitado con PWM > 20 % y velocidad 0 durante 8 s).
- **Modelo físico (solo simulador)**: motor de primer orden (τ = 1,5 s): velocidad = habilitación × PWM × 100 %; el tacómetro entra por AI0. Fallas: «carga excesiva» (tope 50 %) y «tacómetro trabado».

## Resultado esperado (RUN/STOP)
1. RUN + «Iniciar» el modelo físico. Consigna 60 % → PWM1 = 2457 (60 %) pero el puente sigue en 0 y el motor no gira.
2. «Arrancar» → Y2 = 1 (retenido) y la velocidad medida sube a ≈ 60 %.
3. Consigna 25 % / 100 % → PWM 1024 / 4095 y la velocidad sigue proporcionalmente.
4. «Parar» (o Arrancar+Parar a la vez) → Y2 = 0 y la velocidad cae a 0 aunque la consigna siga alta.
5. STOP del PLC → PWM = 0 y Y2 = 0 (`os` = 1 confirmado); RUN vuelve a aplicar la consigna.

## Construcción (solo bloques existentes)
`vset1 → pwm(out 0)`; `vcmd1 → rs.S`, `vcmd2 → rs.R`; `rs → output2`. Sin cambios en compiladores, IR ni runtime. En Ladder (conversión verificada) las salidas se numeran desde 0: la bobina «Y1» es la salida 2 del panel (Y2). Pruebas: `tests/t_e10_rc2_motor.js` (FBD, Ladder, FW == SIM, lazo cerrado, STOP, fallas, HMI) y que los cinco ejemplos originales son idénticos byte a byte a E10_FINAL (`tests/baseline/E10_ejemplos_integrales_sha256.json`).
