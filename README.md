# PLC-CORE-MDE

**PLC modular abierto basado en ESP32 con programación FBD + Ladder, simulador web y arquitectura industrial escalable**

---

> ## Versión 6.10.0-rc.3.1 — E10 RC3.1 (candidata, etapa E10: HMI/Ingeniería separadas, STOP con PWM, autenticación y WiFi)
> **El firmware continúa PENDIENTE DE COMPILACIÓN Y VALIDACIÓN EN ESP32 FÍSICO.** Lo verificado se probó en computadora (Node.js, Chromium real y pruebas de host con las fuentes de Arduino-ESP32 2.0.17).
> PLC-CORE-MDE es **educativo y experimental**: **no es un PLC de seguridad** y no acredita cumplimiento de normas. La red del PLC se considera de confianza (sin HTTPS; PIN y CRC no son autenticación).
> - Manual integral (28 temas): `docs/manual_integral/Manual_integral_E9_6.html` y `.pdf`.
> - Primer uso: abrir `simulador.html` → «Primeros pasos» (9 pasos) y galería de 6 ejemplos integrales. No requiere Node.js.
> - Programar un ESP32: `docs/Guia_instalacion_Arduino_IDE_1_8_19.md` (Arduino IDE 1.8.19, esp32 2.0.17, ArduinoJson 6.x).
> - Cambios: `CHANGELOG.md` · Terceros: `THIRD_PARTY_NOTICES.md` · Seguridad: `SECURITY.md`.

## 🚀 Descripción

**PLC-CORE-MDE** es un controlador lógico programable (PLC) modular, abierto y escalable, basado en ESP32, diseñado para:

* Automatización industrial
* Domótica
* Educación técnica
* Desarrollo experimental

El sistema permite programar lógica de control utilizando:

👉 **FBD (Function Block Diagram)**
👉 **Ladder (diagrama de contactos)**

Ambos inspirados en los lenguajes de **IEC 61131-3**, con conversión interna automática y consistente. *Esto no implica cumplimiento ni certificación de ninguna norma.*

---

## 🧠 Diferencial del sistema

A diferencia de otros proyectos, PLC-CORE-MDE utiliza una arquitectura unificada basada en una:

### 🔄 Representación Intermedia (IR)

Esto permite coherencia total entre:

**FBD ↔ IR ↔ Ladder ↔ Runtime**

✔ El simulador y el firmware ejecutan el mismo modelo de evaluación (verificado con pruebas diferenciales en PC; ver "Estado de validación")
✔ FBD y Ladder compilan a la misma representación intermedia y la ejecuta el mismo runtime
✔ Permite múltiples lenguajes sobre un mismo núcleo

---

## 🌐 Simulador online

Podés probar el sistema completo directamente desde el navegador:

👉 https://martinentraigas07-design.github.io/plc-core-mde/

El simulador incluye:

* Editor FBD (Drawflow)
* Conversión a Ladder
* Runtime PLC completo en JavaScript
* Monitor en tiempo real
* Simulación de entradas/salidas
* Módulos virtuales RS485

💡 No requiere hardware

---

## ✨ Características principales

* ⚡ Núcleo basado en ESP32
* 🌐 Servidor web embebido (sin software externo)
* 🧩 Arquitectura modular RS485 / Modbus
* 🔄 Programación en **FBD y Ladder**
* 🧠 Runtime propio en C++ (PLC real)
* 🧪 Simulador web con la misma lógica que el firmware (comparación diferencial en PC; no sustituye la prueba en hardware)
* 📡 Monitor en tiempo real
* 🔍 Sistema de debug integrado
* 🔌 Detección de módulos Modbus a nivel de driver (sin probar en hardware)
* 📦 Expansión mediante módulos externos
* 🏭 Diseño para montaje en riel DIN
* 🎓 Orientado a educación técnica y uso profesional

---

## ✅ Implementado vs. 🔧 previsto

| Área | Estado | Nota |
|---|---|---|
| Editor FBD (Drawflow) | ✅ Implementado | `program.html` |
| Editor Ladder (v4) | ✅ Implementado | `ladder.html` |
| Conversión FBD → Ladder → FBD | ✅ Implementada | Convierte AI1, SCALE, CMP, PWM, BLINK, flancos y XOR. Rechaza con mensaje explícito lo que no puede convertir con fidelidad (lazos con 2 o más memorias, lazos combinacionales, entradas sin conectar, etc.) |
| Compilador a IR + verificador | ✅ Implementado | `js/compiler/` |
| Runtime determinista (C++) | ✅ Implementado | `firmware/plc_runtime.cpp`; orden por dependencias, 10 ms por scan |
| Simulador web | ✅ Implementado | `simulator/`; mismo modelo que el firmware |
| Servidor web embebido | ✅ Implementado (sin validar en hardware) | `/status`, `/nodes`, `/save`, `/load`, `/plc/*`, `/tags/*`, `/modbus/*`...; sirve FBD, Ladder v4, monitor y manual desde SPIFFS (≈0,66 MB) |
| Persistencia del programa | ✅ Implementada | Guardado transaccional (`.tmp` + renombrado) y recuperación |
| Maestro Modbus RTU (driver) | ⚠ Parcial | Existe el driver (9600 8N1, sondeo, descubrimiento 1–10, hasta 16 esclavos). **No hay nodos Modbus en el editor, el compilador ni el runtime** |
| Nodos RDI / RDO / RAI / RAO | 🔧 Previsto | No existen en el editor actual; los ejemplos del Capítulo 9 del manual son conceptuales |
| Ethernet / TCP, gateway, data logging | 🔧 Previsto | Ver "Futuro del proyecto" |

### Estado de validación

* **Validado en PC:** 68 baterías automáticas de Node + pruebas de navegador real + hostino (`tests/run_all.sh`): motor, compiladores, Ladder, conversión bidireccional, persistencia, simulador vs. firmware compilado en el host, ejemplos del manual y auditoría estática, más una batería del **tema claro/oscuro** (jsdom + navegador Chrome real). Es validación **diferencial/funcional en PC, no una prueba formal**.
* **No validado en hardware:** entradas/salidas físicas, ADC, PWM, SPIFFS, WiFi/servidor web en el ESP32, RS-485/Modbus. La lista de pruebas físicas está en `docs/Checklist_pruebas_fisicas.md`.
* **Interfaz embebida (desde E7):** `firmware/data/` contiene FBD, Ladder v4, monitor, manual y los compiladores, y se **genera** desde las páginas de la raíz con `node tools/build_web.js` (sin simulador, sin Internet). El simulador sigue disponible como aplicación aparte (`simulator/`, páginas de la raíz). Probado contra un ESP32 *simulado* a nivel HTTP; **falta probarlo en el ESP32 real** (`docs/Checklist_servidor_embebido.md`). Instrucciones: `docs/Instrucciones_carga_ESP32.md`.
* **Proyectos portables `.plc` (desde E7 FINAL):** FBD y Ladder pueden **exportar** el proyecto completo a un archivo `.plc` (JSON versionado) y **importarlo** en el simulador o en el servidor embebido del ESP32, sin Internet. Importar no guarda en el PLC: hay que pulsar «Guardar en PLC» y confirmar. Ejemplos en `examples/`; formato en `docs/Formato_proyecto_PLC.md`. Validado en PC (jsdom + firmware compilado en el host); **sin probar en el ESP32 real**.

### 🌗 Tema claro / oscuro (E8)
Todas las páginas tienen un botón de tema (sol = claro, luna = oscuro) en la barra superior (flotante en Inicio y Acerca de). El cambio es inmediato, no recarga ni interrumpe la ejecución y la preferencia se guarda solo en el navegador (`localStorage`, clave `plc-core-mde.theme`); **no forma parte del programa ni del `.plc`**. Sin preferencia guardada el tema es oscuro. Uso y detalles: `docs/Uso_selector_tema.md`.

### 🖥 SCADA (E9.1-B, en desarrollo)
**La operación remota viene DESHABILITADA de fábrica** (firmware: `SCADA_COMMANDS_ENABLED 0`; simulador: casilla explícita). El PIN `0000` es de prueba, no es seguridad: ver `docs/Seguridad_comandos_E9_1.md`. El firmware **no está compilado para ESP32 ni probado en hardware** (`docs/Limitaciones_y_pendientes_E9_1.md`). Infraestructura de supervisión y comandos: bits de comando `V0..V15`, consignas numéricas `VS0..VS7`, API `/api/v1`, TAGs con calidad y página `scada.html` (simulador y ESP32). Requiere la partición propia de `firmware/partitions.csv` (sin OTA): ver `docs/Configuracion_particiones_ESP32.md`, `docs/Guia_instalacion_Arduino_IDE_1_8_19.md`, `docs/Guia_carga_SPIFFS.md` y `docs/Migracion_E8_a_E9.md`. Sin validación en hardware; no es un sistema de seguridad ni reemplaza una parada de emergencia física.

## 🎓 Aplicaciones

* **Educativas:** aprendizaje de lógica PLC con FBD y Ladder, simulador sin hardware, y el *Manual didáctico v3* (`docs/Manual_PLC_CORE_MDE_COMPLETO_v3.pdf`) con ejercicios verificados por ejecución.
* **Automatización:** control discreto y analógico de baja complejidad (temporizadores, contadores, biestables, escalado analógico, PWM). Los ejemplos de seguridad del manual son ejercicios didácticos; **no constituyen un sistema de seguridad certificado**.

---

## 🏗 Arquitectura del sistema


### 🏭 Persistencia, proyecto integral y simulación de procesos (E9.5)
El ESP32 puede **guardar un proyecto HMI/SCADA** (versión activa + anterior, CRC-32, transferencia por fragmentos) sin ejecutar nada de planta; el **proyecto integral** `.mdeproj.json` reúne PLC + HMI + alarmas + tendencias + diagnóstico + modelo físico y se importa con vista previa y reversión. En el simulador, la página **Procesos** ejecuta un modelo físico declarativo y determinista que cierra el lazo con el PLC simulado (solo lee salidas, solo escribe sensores X1/X2/AI0; fallas simuladas rotuladas). Cinco ejemplos completos en `examples/integrales/`. Ver `docs/Guia_usuario_simulacion_E9.md`, `docs/Arquitectura_persistencia_SCADA_E9.md`, `docs/Arquitectura_motor_procesos_E9.md`. **No es un sistema de seguridad; firmware pendiente de validación en ESP32 físico.**

### 🩺 Diagnóstico experto offline (E9.4)
Dentro de `Diagnóstico y TAGs`: motor de reglas determinista y explicable (sin IA generativa, sin Internet) que **solo supervisa y recomienda**: no escribe salidas ni cambia el programa. Editor visual de reglas, base de conocimiento con referencias al manual, análisis estático del programa y widget HMI. Ver `docs/Guia_usuario_diagnostico_E9.md`, `docs/Arquitectura_motor_diagnostico_E9.md`, `docs/Informe_tecnico_E9_4.md` y `examples/diagnostico/`. Firmware: PENDIENTE DE COMPILACIÓN Y VALIDACIÓN EN ESP32 FÍSICO.

### 📈 Supervisión SCADA (E9.3)
Pestaña `Alarmas y tendencias`: alarmas ISA-18.2 con reconocimiento, registro de eventos, tendencias multivariable e historial en IndexedDB del navegador, CSV y widgets HMI. **La adquisición es del navegador (página abierta), no del PLC.** Ver `docs/Guia_supervision_E9_3.md`, `docs/Arquitectura_historico_E9_3.md`, `docs/Informe_tecnico_E9_3.md`.

### 🗜 Web gzip y editor consolidado (E9.2-B)
`node tools/build_web.js` genera `firmware/data` en gzip (−67 %); ver `docs/Informe_optimizacion_GZIP_E9.md`, `docs/Presupuesto_almacenamiento_E9.md`, `docs/Arquitectura_persistencia_HMI_E9.md`. Ejemplos nuevos: tanque, portón, cinta, semáforo (animación ilustrativa, no simulación física). Capturas: `docs/capturas_E9_2B/`. **PENDIENTE DE COMPILACIÓN Y VALIDACIÓN EN ESP32 FÍSICO.**

### 🎛 Editor HMI profesional (E9.2)
En `scada.html ▸ Editor HMI`: herramienta **universal** de diseño de pantallas SCADA (primitivas, widgets, componentes con parámetros, capas, varias pantallas, enlaces propiedad⇄TAG con expresiones seguras, Diseño / Vista previa / Operación, claro/oscuro, táctil, sin Internet). Guía: `docs/Guia_editor_HMI_E9_2.md`; informe: `docs/Informe_tecnico_E9_2.md`; ejemplos construidos con el propio editor: `examples/hmi/`; capturas reales: `docs/capturas_E9_2/`. El proyecto HMI se guarda en el navegador y en archivos `.hmi.json` exportados (el firmware no lo almacena). Firmware sin cambios; **PENDIENTE DE COMPILACIÓN Y VALIDACIÓN EN ESP32 FÍSICO**; no es un PLC de seguridad.

### 🔹 Módulo CORE (ESP32)

* Ejecución del programa PLC
* Runtime de control
* Servidor web embebido
* Gestión de comunicaciones
* Maestro Modbus RS485 (driver; ver "Implementado vs. previsto")
* Configuración del sistema

---

### 🔹 Módulos de expansión

* Entradas digitales
* Salidas digitales
* Entradas analógicas
* Salidas analógicas
* Módulos mixtos
* Dispositivos Modbus RS485
* Futuros módulos de comunicación

---

## 🔄 Flujo de programación

El sistema trabaja con un flujo unificado:

**FBD (editor gráfico)**
→ **IR (representación interna)**
→ **Ladder (visualización industrial)**
→ **Runtime (ejecución real o simulada)**

Esto garantiza:

✔ Consistencia total
✔ Portabilidad entre simulador y hardware
✔ Base sólida para futuras expansiones (IEC 61131 completo)

---

## 🧑‍💻 Cómo empezar

### 🔹 Opción 1 — Simulador (recomendado)

Abrí directamente:

👉 https://martinentraigas07-design.github.io/plc-core-mde/

---

### 🔹 Opción 2 — PLC real

1. Renombrar la carpeta `firmware/` a `PLC_CORE_MDE/`, compilar y grabar `PLC_CORE_MDE.ino` (Arduino IDE 1.8.19) y subir `firmware/data/` a SPIFFS (pasos exactos en `docs/Instrucciones_carga_ESP32.md`)
2. Conectarse a la red WiFi del PLC y abrir `192.168.4.1`
3. Programar desde la interfaz web

---

## 📂 Estructura del repositorio

```
firmware/              → Runtime PLC (ESP32)
firmware/data/         → Interfaz embebida (SPIFFS) — GENERADA por tools/build_web.js
examples/              → Proyectos de ejemplo .plc (FBD y Ladder)
js/project/            → Formato de proyecto portable .plc (plc_project.js)
tools/                 → build_web.js: construye firmware/data/ desde la raíz
web_legacy_E6/         → Interfaz embebida anterior (E6), conservada sin usar
js/                    → Compiladores, decompilador Ladder, API, verificador IR
simulator/             → Simulador web
*.html                 → Editores FBD / Ladder, monitor, manual (versión web)
tests/                 → Pruebas automáticas de host (no son pruebas del ESP32)
docs/                  → Manual didáctico v3, informes, checklist de pruebas físicas
hardware/              → Esquemáticos y PCB
CHANGELOG.md · VERSION → Historial y versión propuesta
```

---

## 🎯 Objetivos del proyecto

PLC-CORE-MDE está diseñado para:

* Educación técnica en automatización
* Aprendizaje de lógica PLC (FBD / Ladder)
* Desarrollo de sistemas de control personalizados
* Proyectos de bajo costo
* Experimentación con arquitectura industrial
* Formación en IEC 61131

---

## 🔮 Futuro del proyecto

* Simulación híbrida (PLC real + virtual)
* Comunicación Ethernet / TCP
* Gateway industrial
* Monitoreo remoto
* Registro de datos (data logging)
* Paneles web de visualización
* Soporte multi-dispositivo

---

## 👤 Autor

**Martín Entraigas** - **MDE-ELECTRONICA**
Argentina

Proyecto enfocado en educación técnica, automatización y desarrollo abierto.

---

## 🔐 Licencia

**PLC-CORE-MDE License v1.0**

* ✔ Uso educativo permitido
* ⚠ Uso comercial requiere autorización
* ✔ Modificaciones permitidas bajo condiciones

Ver archivo `LICENSE` para más detalles.
