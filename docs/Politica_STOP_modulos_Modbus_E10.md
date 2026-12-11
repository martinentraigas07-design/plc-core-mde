# Política de STOP, pérdida de comunicación y módulos Modbus (E10)

**Estado:** desarrollo completado; pruebas en host y navegador realizadas; **compilación ESP32 y validación física pendientes**.
**Esto no es una parada de emergencia certificada.**

## 1. STOP en las salidas LOCALES (Y1–Y4)
- Al pasar a STOP (y durante todo STOP) las **cuatro salidas locales quedan en cero**: pines digitales en bajo y duty PWM 0.
- Un scan en curso no puede re-energizarlas (`plcOutputsForceOff` / `outInhibit` bajo `plcMutex`); RUN las habilita de nuevo.
- La configuración PWM se conserva; el programa retoma en RUN.
- Estado **efectivo** (`DO`, `ef`: lo que está en el pin) vs **lógico** (`DL`: lo calculado por el programa, solo diagnóstico).

## 2. Módulos Modbus remotos (RS485)
- El firmware actual **no gobierna** las salidas remotas desde el programa: las tablas `rdo[]`/`rao[]` solo se definen en `plc_modbus.cpp` y se envían en 0 en cada poll.
- **No se afirma** que un módulo externo quede apagado al pasar a STOP, ni al perder la comunicación RS485 o el PLC: el comportamiento ante falla lo define el propio módulo (parámetro de «timeout»/estado seguro del fabricante).
- Una prueba estática (`tests/t_e10_s2_version.js`) verifica que ningún otro archivo del firmware escribe `rdo[]`/`rao[]`. Si una versión futura los gobierna, esta política debe revisarse.

## 3. Pérdida de comunicación con la HMI
- El PLC controla; la HMI es un cliente web. Cerrar el navegador, perder WiFi o apagar la pantalla **no cambia** el programa ni las salidas.
- Comandos virtuales: concesión (`lease`) con vigencia limitada; al vencer, los comandos se liberan (sin efectos «pegados»).
- La HMI muestra «SIN ENLACE» y atenúa los valores; nunca presenta datos viejos como vigentes. Se recupera sola.

## 4. Seguridad
- HTTP sin TLS: contraseña y sesión no están protegidas criptográficamente; solo red local controlada.
- Contraseña de Ingeniería de desarrollo `123456` (configurable; no apta para instalaciones definitivas). PIN/concesión del SCADA independientes.

## Adenda RC2 — sincronización STOP ↔ escritura física
- **Defecto auditado (RC1)**: `plcWritePWM`/`plcWriteOutput` leían la bandera de inhibición y *después* escribían; un STOP intercalado entre ambos pasos permitía una escritura posterior a la puesta a cero (reproducido: `after_stop=0, after_scan=2048, reportado=2048, inhibido=1`).
- **Diseño RC2**: un mutex corto `outLock` cubre «comprobar inhibición + escribir GPIO/LEDC». `plcStop()` marca la inhibición, toma `outLock` (≤ 20 ms), pone a cero todo y confirma. Los escritores esperan ≤ 5 ms y, si no obtienen el mutex, **omiten** la escritura (nunca bloquean indefinidamente); tras escribir re-comprueban la inhibición y se auto-corrigen. No depende solo de una bandera atómica.
- **Representación explícita**: `os` = 0 RUN / 1 STOP confirmado / 2 STOP pendiente. Si el STOP no puede confirmarse en el plazo, queda *pendiente* (se reintenta en `loop()`) y el SCADA **no** declara las salidas desenergizadas. RUN y RELOAD reabren las salidas (`plcOutputsEnable`) solo tras la confirmación.
- **Alcance**: salidas locales digitales y PWM (4 canales, 5 kHz, 12 bits). Las salidas remotas Modbus siguen la política anterior (siempre 0).
- **STOP no es una parada de emergencia certificada.** Es una función de software del PLC educativo; no sustituye a un circuito de seguridad cableado ni acredita tiempos de respuesta. Debe verificarse con osciloscopio/carga real en el ESP32 (pendiente).
