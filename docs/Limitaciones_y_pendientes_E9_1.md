# Limitaciones y pendientes — E9.1-B

Evidencia: [V] verificado · [P] parcial · [E] estimado · [X] no verificado.

## No verificado [X]
1. **Compilación para ESP32.** Nada de `firmware/` se compiló con el toolchain de Arduino-ESP32. Se compilaron en el host (g++) `plc_runtime.cpp`, `scada_*.cpp`, `plc_tags.cpp` con shims. El `.ino` (incluido el glue `/api/v1`, `collectHeaders`, `HTTP_ANY` con lambdas capturadoras) **no está compilado**.
2. **Hardware.** Ninguna prueba en ESP32 físico: ADC, PWM, RS-485, SPIFFS real, WiFi, tiempos de scan, heap.
3. **Tamaño del firmware** y entrada en la partición app0 (1 728 KiB). **No se afirma que entre.**
4. **Ocupación real de SPIFFS.** Solo estimación (≈ 791 KB sobre 2 240 KiB con la tabla E9).
5. **Arduino CLI**: bloqueado por el entorno; sin ejecutar.
6. **IDE 1.8.19**: no se abrió el IDE.
7. Prueba de Web Locks en un **origen no seguro de red local**: la solicitud de servir por una IP de red fue denegada y no se repitió; solo se probó el respaldo BroadcastChannel quitando `navigator.locks` [P].
8. Safari/iOS, Firefox y otros navegadores.
9. Cortes de energía reales durante el guardado.

## Limitaciones conocidas
- **Seguridad:** HTTP sin TLS; PIN `0000` de prueba y en claro; sin autenticación en `/plc/*`, `/save`, `/tags/save`, `/wifi/toggle`, `/modbus/discover`. La mitigación de `/plc/*` (POST + cabecera) frena CSRF, no a un atacante en la red. Ver `Seguridad_comandos_E9_1.md`.
- **Servidor de un solo hilo**; sin cifras de rendimiento.
- **Anillo de 8 ids**: un reintento con más de 8 comandos intermedios se reaplicaría.
- **`/save` no atómico** (remove + rename); se recupera el `.tmp` al arrancar.
- **Simulador:** el estado del PLC simulado no persiste entre recargas (solo el programa guardado); los navegadores limitan los temporizadores de pestañas ocultas (el scan de 10 ms no se mantiene en segundo plano); una página suelta heredada abre su propio runtime si es la única.
- **VSET:** enteros de 32 bits (límites del firmware −32768..32767 por defecto); sin tipos reales. Se conservan ante pérdida de enlace (el programa debe implementar valores seguros).
- **MAX_NODES = 64**; 2 DI, 4 DO, 1 AI.
- El motor de procesos es solo un **contrato de diseño**.

## Pendientes (no autorizados en esta etapa)
- E9.2: editor HMI profesional. E9.3: alarmas y tendencias (búfer circular en RAM).
- Autenticación real o interruptor físico para los endpoints de ingeniería.
- Compilación y medición real (tamaño, RAM, SPIFFS) y pruebas en hardware.
