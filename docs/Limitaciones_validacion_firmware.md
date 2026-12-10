# Limitaciones de la validación del firmware — E9.1-C
1. **No hubo compilación para ESP32** (ni Arduino CLI —denegado—, ni toolchain Xtensa). Todo resultado es de host con mocks: **PENDIENTE DE COMPILACIÓN Y VALIDACIÓN EN ESP32 FÍSICO.**
2. No se midió: tamaño del binario, ocupación de la partición/SPIFFS, heap libre, pila usada, latencia real, jitter del scan.
3. cppcheck [X] y compilación `-m32` [X]: instalaciones denegadas por el sistema de permisos; no se reintentaron ni se evadieron.
4. El modelo de FreeRTOS es cooperativo/hilos de host: no reproduce prioridades, 2 núcleos, watchdog ni inversión de prioridades. TSan detecta carreras de datos, no prueba su ausencia.
5. El modelo de SPIFFS es el VFS real sobre un directorio con inyección de fallos: **no demuestra** el comportamiento del SPIFFS real ante cortes de energía; `rename` no garantiza recuperación ante corte. Pendiente en hardware.
6. WiFi/AP real, brownout, RS-485/Modbus: no probados. (H8 resuelto en E9.1-D: `apStart/apStop` solo desde loopTask; sigue sin verificarse en FreeRTOS real de 2 núcleos.)
7. Diferencias host↔ESP32: gcc 13 vs 8.4, glibc vs newlib, x86-64 vs Xtensa (`long` 64 vs 32 bits, alineación, `-fstack-protector`, `-Os`).
8. E9.1-D: H7 (lectura progresiva), H8 (AP en loopTask) y H9 (`plcMode` atómico) resueltos en host; residual H7 BAJO: búfer de lectura de hasta 48 KiB y cuerpo de `/tags/save` como `String`. Documentados: H10–H12. Ver `Revision_focalizada_E9_1D.md`.
9. Los mutantes P02 y P05 de E9.1-C ya no sobreviven (falla de escritura corta silenciosa en el shim; cota de asignación en `t_oom`). Sin mutantes supervivientes conocidos.
10. Navegador: Chromium 55 comprobaciones; no se probaron otros navegadores ni dispositivos táctiles reales.
11. Aceptación provisional para continuar el desarrollo ≠ validación definitiva del producto.
