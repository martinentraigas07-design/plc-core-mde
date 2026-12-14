# Recorrido completo: del portal a una HMI operativa (RC3.1)

Versión **6.10.0-rc.3.1 — E10 RC3.1**. Todas las capturas son **reales** (Chromium con el runtime virtual del simulador; **no** son del ESP32 ni de una Raspberry física). Las rutas de las imágenes son relativas a este archivo.

## 1. Entrada y proyecto nuevo (ejemplo A: motor con marcha/paro)

1. **Portal** público: dos entradas iguales, «HMI» y «Configuración / Ingeniería». Para crear un proyecto se entra por Configuración. ![portal](capturas_RC3_1/e2e/A01_portal.png)
2. **FBD**: botones de la paleta (IN1, IN2, SR, OUT1). Cada bloque nuevo aparece en una posición distinta (RC3.1: antes se apilaban). Unir con el ratón/toque `salida → entrada`. El editor marca «compilado y validado» aunque falten conexiones (ver *Hallazgos*). ![fbd](capturas_RC3_1/e2e/A03_fbd_completo.png)
3. **Consola E/S** (solo simulador): RUN, tocar IN1 (marcha) y comprobar que el LED de Y0 se enciende y se mantiene; IN2 (paro) lo apaga. ![consola](capturas_RC3_1/e2e/A04_consola_motor_encendido.png)
4. **SCADA → Diseño**: paleta de la izquierda, agregar «Motor industrial», vincular su TAG de salida (`DO0`) en el inspector. Las entradas físicas `DI0`/`DI1` **no** se ofrecen como botón en la HMI (solo se leen); los controles de operación se vinculan a comandos virtuales (`VC`) previstos en el programa (ver el proyecto A exportado). ![scada](capturas_RC3_1/e2e/A06_scada_vinculado.png)
5. **HMI** operativa: una sola barra, lienzo auto-ajustado. Tocar el motor abre la ventana informativa (solo lectura). ![hmi](capturas_RC3_1/e2e/A07_hmi_motor.png) ![info](capturas_RC3_1/e2e/A08_hmi_ventana_info.png)

## 2. Ejemplo B (Ladder + alarma) y C (FBD con PWM + tendencia)

- **B – llenado con Ladder**: peldaños NO/NC/coil; la rama paralela es paralela a *toda* la fila, por lo que el contacto NC de paro debe repetirse en cada rama. Se valida con VALIDATE, se guarda, se configura una alarma en SCADA → Alarmas. ![ladder](capturas_RC3_1/e2e/B02_ladder_validado.png) ![alarma](capturas_RC3_1/e2e/B06_hmi_alarma_activa.png) ![reconocida](capturas_RC3_1/e2e/B08_hmi_alarma_reconocida.png)
- **C – control proporcional con PWM**: AI0 → PWM; tendencia en la pestaña Tendencias. ![pwm](capturas_RC3_1/e2e/C03_hmi_pwm.png) ![tendencia](capturas_RC3_1/e2e/C04_hmi_tendencia.png)

## 3. Guardar, recuperar y modificar

- **Exportar proyecto completo** (SCADA → Proyecto) genera el `.plcproject.json` (en `examples/nuevos_RC3_1/`). **Abrir proyecto…** lo importa; la vista previa muestra qué se va a reemplazar y nada se aplica hasta confirmar. ![vista previa](capturas_RC3_1/e2e/RA01_vista_previa_import.png) ![recuperado](capturas_RC3_1/e2e/RA02_recuperado_hmi.png)
- **Cargar programa en el simulador (sin ejecutar)**: el PLC queda detenido; RUN es una acción explícita.
- **Ciclo de modificación** (probado): detener → agregar OUT2 en FBD → guardar → agregar indicador en SCADA → RUN → volver a exportar. ![mod](capturas_RC3_1/e2e/M03_hmi_modificado.png)
- **FBD → Ladder**: botón «FROM FBD» del editor Ladder genera los peldaños del programa SR (probado equivalente por consola). ![f2l](capturas_RC3_1/e2e/F01_fbd_a_ladder.png)

## 4. HMI táctil: lo que cambió en RC3.1

| Tema | Comportamiento |
|---|---|
| Barra | Una sola fila de 42–46 px; pestañas Operación / Alarmas / Tendencias / Diagnóstico; alarmas con texto compacto («sin alarmas», «sin configurar»); lo que no cabe pasa al menú ☰ (compactación medida, no por dispositivo). |
| Lienzo | `min(ancho/W, alto/H)`, sin deformar, con ampliación > 1 en pantallas grandes; se reajusta al girar o redimensionar. La resolución *lógica* del proyecto (p. ej. 1280×720) no es la física del equipo. |
| Pantalla completa | Botón de la barra; la gestiona el contenedor, así la consola E/S sigue accesible. |
| Consola E/S | Una sola, flotante y plegable (botón de consola de la barra). En el PLC físico no existe. |
| Comandos | Éxito: marca breve junto al control. Rechazo/fallo: aviso con la causa (hasta 3, persisten ~6,5 s, se descartan tocando). Un comando *mantenido* se suelta al soltar, cancelar el toque, perder foco, ocultar la página o salir de pantalla completa. |
| Modelo de proceso | Su configuración se guarda en el navegador y, al recargar, queda **cargada y detenida** (no arranca sola ni toma entradas). Estados: no configurado / configurado detenido / activo / en pausa / error (visible en el menú ☰). Mientras el modelo está detenido, sus variables muestran el valor inicial del modelo (p. ej. 0 %), **no** una medición real. |

Capturas: ![800x480](capturas_RC3_1/rc31_dark_hmi_porton_800x480_dpr1.png) ![claro](capturas_RC3_1/rc31_light_hmi_porton_800x480_dpr1.png) ![fs](capturas_RC3_1/rc31_fullscreen_800x480.png) ![fs+consola](capturas_RC3_1/rc31_fullscreen_consola_1024x600.png) ![android-eq](capturas_RC3_1/rc31_dark_hmi_porton_746x360_dpr3.png)

## 5. Recursos: físicos frente a solo simulador

| TAG | Qué es | Existe en el PLC físico |
|---|---|---|
| `DI0`, `DI1` (X1, X2) | Entradas digitales | Sí (GPIO físico). En el simulador se accionan desde la consola. |
| `AI0` | Entrada analógica | Sí (ADC). Simulador: deslizador de la consola. |
| `DO0`–`DO3` (Y0–Y3) | Salidas digitales | Sí. |
| `PD0`–`PD3`, `PW0`–`PW3` | Duty / salida efectiva PWM | Sí en los canales PWM configurados. |
| `V0`–`V15` (VC) | Comandos virtuales de la HMI (escritura por pulso/retención) | Sí, los gestiona el firmware. |
| `VS0`–`VS7` | Estados/configuración virtuales | Sí. |
| `DL0`–`DL3` | Datos calculados del runtime | Sí. |
| `MV0`–`MV7` | **Variables del modelo de proceso** | **No: solo simulador.** El selector de TAGs las lista siempre; una HMI que dependa de ellas mostrará «SIN DATO» en el PLC real. |

## 6. Hallazgos de la prueba E2E (registrados en `capturas_RC3_1/e2e/hallazgos_e2e.json`)

Corregidos en RC3.1: `/load` simulado devolvía `{}` (el integral decía «no hay programa»); bloques FBD apilados; objetos SCADA apilados; lista de TAGs de tendencias inalcanzable; programa viejo del espacio de trabajo exportado en lugar del guardado desde el editor.
Pendientes (UX, no corregidos, sin cambio de alcance): FBD declara «compilado y validado» con entradas sin conectar; la pestaña Proyecto dice «ninguno en el espacio de trabajo» aunque el programa esté en el PLC simulado; el indicador «cambios sin guardar» se reinicia al navegar entre páginas; la rama paralela de Ladder exige repetir el contacto NC de paro; el selector de TAGs ofrece `MV` también en proyectos para el PLC físico.
