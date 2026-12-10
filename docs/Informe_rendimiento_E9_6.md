# Informe de rendimiento — E9.6 (6.9.0-rc.1)

**Qué se midió:** el **simulador web** (PLC simulado + reloj virtual + modelo físico + SCADA/diagnóstico) con cada uno de los cinco ejemplos, en Chromium real. **NO se midió el ESP32**: el firmware continúa **PENDIENTE DE COMPILACIÓN Y VALIDACIÓN EN ESP32 FÍSICO**, y los tiempos del equipo real serán otros.

## 1. Equipo y método
| | |
|---|---|
| Equipo | Intel Xeon @ 2,10 GHz, **2 núcleos**, 8 GB de RAM, Linux (máquina virtual de desarrollo, **sin GPU**, Chromium headless 153) |
| Herramienta | `tools/measure_performance.py` (reproducible; escribe `docs/capturas_E9_6/rendimiento*.json`) |
| Escenario | cada ejemplo abierto desde la galería, cargado, PLC en RUN, proceso iniciado, comando de marcha activo; 1,5 s de estabilización y 4 s de medición por velocidad |
| CPU limitada | emulación de Chromium `Emulation.setCPUThrottlingRate` ×4 y ×12 (aproxima un equipo mucho más lento; **no** es un ESP32 ni una tableta real) |

## 2. Resultados sin limitar la CPU (×1)
Velocidad efectiva lograda (pedida → efectiva) y costo medio de un ciclo completo (scan + modelo + sensores):

| Ejemplo | 1× | 10× | 100× | Ciclo medio (ms) 1× / 100× |
|---|---|---|---|---|
| Tanque | 1,00 | 10,0 | 100 | 0,060 / 0,016 |
| Portón | 0,98 | 9,1 | 100 | 0,060 / 0,015 |
| Cinta | 1,00 | 9,1 | 100 | 0,063 / 0,015 |
| Semáforo | 1,00 | 10,0 | 100 | 0,080 / 0,015 |
| Horno | 1,00 | 10,0 | 100 | 0,067 / 0,014 |

* Ciclos descartados: **0** en todas las velocidades. Peor tick observado: ≤ 7,5 ms (ventana de 10 ms).
* 1000 pasos del modelo + escritura de sensores (`afterScan`) en ráfaga: 1,4 a 5,8 ms (cinta, la más cara).
* Respuesta de la interfaz (clic en pestaña → DOM): 1,3 a 1,5 ms.
* **Sesión larga:** 60,3 min virtuales a 100× en 36 s reales, 0 errores numéricos; memoria JS de 9,4 → 19,2 MB (no se demostró fuga; incluye el crecimiento esperado del histórico).
* IndexedDB: escribir 200 registros 10 ms; leer 200 registros 5,1 ms.
* Diagnóstico: las evaluaciones cuestan menos que la resolución del reloj del navegador (0 ms informado); no se pudo medir mejor con esta herramienta.

## 3. CPU limitada
| Condición | 100× pedido → efectiva | Ciclos descartados en 4 s | Peor tick | Sesión larga (60 min virtuales) |
|---|---|---|---|---|
| ×4 | 100 (los cinco ejemplos) | 0 a 246 | 29 a 46 ms | 36 s, memoria 9,1 → 11,8 MB |
| ×12 | **36 a 70** | 22 000 a 26 000 | 69 a 81 ms | 78 s reales (efectiva 63×), memoria 14,8 → 15,9 MB |

* A 1× y 10× la velocidad pedida se sostiene incluso con CPU ×12 (0,93 a 1,0 y 9,9 a 10,0).
* Con CPU ×12 a 100× el simulador **no puede** sostener la velocidad: la **informa** (velocidad efectiva) y descarta ciclos en lugar de acumular retraso. El modelo y el PLC siguen coherentes entre sí porque ambos avanzan con el mismo reloj virtual.
* Respuesta de la interfaz con CPU ×12: 13 a 30 ms por clic. IndexedDB: escribir 200 registros 131 ms (con la CPU limitada).

## 4. Limitaciones de estas mediciones
1. Una sola máquina y una sola corrida por condición; **no se calcularon intervalos de confianza**. Las cifras individuales (p. ej. «9,1» a 10×) tienen ruido de ventana de medición.
2. Chromium headless sin GPU: no mide el costo de pintar gráficos reales en pantalla.
3. La CPU limitada es una emulación de Chromium, no un dispositivo real; **no se probaron tabletas, Safari ni Firefox**.
4. No hay mediciones de **energía**, de la **red** ni del **ESP32** (tiempo de scan real, RAM libre, SPIFFS). Pendiente de hardware.
5. La memoria JS fluctúa por el recolector de basura; 60 minutos virtuales no equivalen a horas reales de uso.

## 5. Conclusión práctica
En una computadora común el simulador sostiene 100× con holgura; en un equipo ≈ 12 veces más lento sostiene 10× y degrada 100× avisando la velocidad efectiva. Para clase se recomienda 1× a 10×.
