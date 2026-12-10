// =============================================================
// plc_control.cpp — PLC-CORE-MDE v3
// plcStop(): apaga salidas digitales, NO toca pines PWM
// plcReload(): reset PWM completo antes de reparse
// =============================================================

#include "plc_control.h"
#include "plc_state.h"
#include "plc_runtime.h"
#include "scada_cmd.h"
#include "plc_io.h"
#include "storage.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "plc_mode.h"

void plcRun()
{
    plcModeSet(PLC_RUN);
}

void plcStop()
{
    plcModeSet(PLC_STOP);   // 1) (escritura volátil: lo lee el task PLC en otro núcleo) el scan siguiente no corre y el scan en curso ya no escribe salidas (guarda en la FASE 4)
    // 2) E9.1-C: espera (≤ 50 ms) a que termine un scan en curso, que corre en el Core 1 bajo plcMutex. Si no se obtiene, se continúa:
    //    un STOP debe tener efecto SIEMPRE (la guarda de la FASE 4 evita que ese scan re-energice salidas).
    const bool got = (plcMutex != NULL) && (xSemaphoreTake(plcMutex, pdMS_TO_TICKS(50)) == pdTRUE);
    scadaCmdEndSession();          // E9.1/E9.1-C: ni comandos ni sesión SCADA sobreviven a un STOP

    // Apagar salidas digitales (las PWM las maneja plcResetAllPWM)
    for (int i = 0; i < NUM_OUTPUTS; i++)
        plcWriteOutput(i, false);
    if (got) xSemaphoreGive(plcMutex);
}

void plcReload()
{
    // 1. Detener scan — el mutex en plcScan garantiza que no
    //    interrumpimos en mitad de un ciclo.
    plcModeSet(PLC_STOP);

    // 2. Esperar que el task PLC libere el mutex (máx. 1 ciclo = 10ms)
    vTaskDelay(25 / portTICK_PERIOD_MS);

    // E9.1-C: la sesión SCADA y las consignas se limpian DESPUÉS de esperar al scan en curso (antes se limpiaban con el scan aún en vuelo)
    scadaCmdEndSession(); // E9.1/E9.1-C: un programa nuevo no hereda comandos ni sesión SCADA
    scadaVsetReset();     // E9.1-B: ni consignas (cada programa define el significado de sus VSET)

    // 3. Reset PWM: detach canales LEDC, restaurar pines como GPIO
    plcResetAllPWM();

    // 4. NO se limpia la tabla de nodos aquí: parseProgram() es transaccional y
    //    solo reemplaza el programa cuando el JSON nuevo se leyó completo. Si el
    //    JSON es inválido o no entra en memoria, el programa anterior sigue
    //    cargado (y parseProgram vuelve a registrar sus canales PWM).

    // 5. Reparse (incluye pasada de registro PWM con LEDC fresco)
    String json = loadProgram();
    parseProgram(json);

    // 6. Reanudar
    plcModeSet(PLC_RUN);
}
