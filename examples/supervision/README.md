# Ejemplo de supervisión (E9.3)

- `ejemplo_supervision.hmi.json` — pantalla HMI con indicador de alarmas, lista de alarmas y tendencia (AI0, DI0). Se importa desde el editor HMI (Proyecto → Importar).
- `ejemplo_supervision.alarmas.json` — configuración de alarmas e historial de ESTE navegador (HH 90 %, H 75 %, L 15 % sobre AI0). Se importa en la pestaña «Alarmas y tendencias» → «Importar configuración…».
  Las alarmas se enlazan por identificador de TAG (`T0007` = AI0 en la tabla de TAGs por defecto); si su proyecto usa otros identificadores, la alarma queda «sin dato» hasta crear el TAG.

Generado por `EXAMPLES=1 python3 tests/browser/t_e9_3_visual.py` con el simulador. Los widgets solo muestran datos reales en Vista previa/Operación; en Diseño llevan el rótulo «ejemplo de diseño».
