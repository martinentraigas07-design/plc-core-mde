// =============================================================
// plc_control.cpp — PLC-CORE-MDE v3
// plcStop(): E10-S2 apaga las 4 salidas locales (digitales Y PWM, duty 0) e inhibe escrituras hasta RUN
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
    plcOutputsEnable();      // E10-S2: rehabilita escrituras antes de pasar a RUN
    plcModeSet(PLC_RUN);
}

void plcStop()
{
    plcOutputsInhibit();    // 0) E10-RC2: inhibe y, a continuación, apaga bajo el mutex corto de salidas (serializado con cualquier escritura en vuelo; sin escrituras concurrentes a GPIO/LEDC)
    plcOutputsForceOff();   //    true = confirmado; false = una escritura estaba en vuelo: el estado queda PENDIENTE (os=2) y esa escritura apaga todo al terminar
    plcModeSet(PLC_STOP);   // 1) (escritura volátil: lo lee el task PLC en otro núcleo) el scan siguiente no corre
    // 2) E9.1-C: espera (≤ 50 ms) a que termine un scan en curso, que corre en el Core 1 bajo plcMutex. Si no se obtiene, se continúa:
    //    un STOP debe tener efecto SIEMPRE; ningún scan puede escribir ya salidas (la comprobación y la escritura física son atómicas bajo el mutex de salidas).
    const bool got = (plcMutex != NULL) && (xSemaphoreTake(plcMutex, pdMS_TO_TICKS(50)) == pdTRUE);
    scadaCmdEndSession();          // E9.1/E9.1-C: ni comandos ni sesión SCADA sobreviven a un STOP

    plcOutputsForceOff();          // E10-RC2: reintenta/confirma con el scan ya terminado (idempotente). Si sigue PENDIENTE lo cierra loop() (plcOutputsServicePending)
    if (got) xSemaphoreGive(plcMutex);
}

void plcReload()
{
    // 1. Detener scan — el mutex en plcScan garantiza que no
    //    interrumpimos en mitad de un ciclo.
    plcOutputsInhibit();
    plcOutputsForceOff();   // E10-RC2: bajo el mutex de salidas
    plcModeSet(PLC_STOP);

    // 2. Esperar que el task PLC libere el mutex (máx. 1 ciclo = 10ms)
    vTaskDelay(25 / portTICK_PERIOD_MS);

    // E9.1-C: la sesión SCADA y las consignas se limpian DESPUÉS de esperar al scan en curso (antes se limpiaban con el scan aún en vuelo)
    scadaCmdEndSession(); // E9.1/E9.1-C: un programa nuevo no hereda comandos ni sesión SCADA
    scadaVsetReset();     // E9.1-B: ni consignas (cada programa define el significado de sus VSET)
    plcOutputsForceOff(); // E10-S2: con el scan ya terminado, apaga las 4 salidas (digitales y PWM)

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
    plcOutputsEnable();
    plcModeSet(PLC_RUN);
}
