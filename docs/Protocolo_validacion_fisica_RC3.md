# Protocolo de validación física — E10 RC3 (PENDIENTE: no realizada)

Estado: **ninguna de estas pruebas se ejecutó**. El entorno de desarrollo no tiene hardware ni toolchain ESP32. Marque cada ítem solo después de verlo en el equipo real y registre fecha, versión y responsable.

## A. Compilación y carga (ESP32)
1. Compilar según `docs/Guia_instalacion_Arduino_IDE_1_8_19.md` con el esquema de particiones E9 (`docs/Configuracion_particiones_ESP32.md`). Registrar tamaño de sketch y de SPIFFS usado (presupuesto estimado de RC3: ver informe técnico).
2. Cargar sketch y datos SPIFFS (`docs/Guia_carga_SPIFFS.md`). Verificar versión `6.10.0-rc.3 — E10 RC3` en el pie de las páginas.
## B. Funciones PLC
3. Salidas y PWM: confirmar con instrumento que STOP inhibe salidas y PWM; PWM 0/25/50/61/75/100 % del analógico coincide con el duty (osciloscopio/multímetro de duty).
4. Persistencia: reiniciar y comprobar programa, TAGs, contraseña y WiFi. Provocar corte de energía durante guardado y comprobar recuperación.
5. Autenticación: operaciones de modificación sin sesión devuelven 401; `/config` pide contraseña; `/hmi` no.
## C. HMI y Raspberry Pi
6. Kiosco en Raspberry Pi (`docs/Guia_Raspberry_HMI_E10_RC3.md`): arranque automático, 800×480 táctil, legibilidad, tamaño de controles, ventanas informativas por toque.
7. Pérdida de comunicación: apagar el PLC; la HMI muestra SIN ENLACE y se recupera sola. El PLC físico no muestra consola ni modelos de simulación.
8. Consumo de CPU del navegador, retardo de actualización por WiFi, pantalla encendida de forma continua.
## D. Criterio
Un punto fallido se registra con captura/medición y no se declara «validado»; la validación física solo se afirma cuando A–C están completos.
