// =============================================================
// plc_io.cpp — PLC-CORE-MDE v3
// Fixes respecto a v2:
//   - plcStop() ya NO llama plcUnmarkPinAsPWM (se hace en plcReload)
//   - plcRegisterPWM: detach seguro antes de re-adjuntar
//   - pwmTable limpia en plcIOInit
//   - plcWriteOutput: protección correcta contra sobreescribir LEDC
//   - Separación clara: registrar ≠ marcar ≠ escribir
// =============================================================

#include "plc_io.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include <Arduino.h>
#include "driver/ledc.h"

// -----------------------------------------------------------
// Mapa de pines físicos (índice → GPIO)
// -----------------------------------------------------------
static const int inputPins [NUM_INPUTS]   = { 21, 19 };
static const int outputPins[NUM_OUTPUTS]  = { 14, 27, 26, 25 };
static const int analogPins[NUM_ANALOG]   = { 36 };
static const int pinLedStatus = 5;
static const int pinLedWifi   = 2;

// -----------------------------------------------------------
// Tabla PWM — un canal LEDC por salida (índice = canal LEDC)
// -----------------------------------------------------------
#define PWM_FREQ_HZ    5000   // 5 kHz — adecuado para cargas inductivas/resistivas
#define PWM_RESOLUTION 12     // 12 bits → 0-4095 (igual que ADC: sin re-escalar)
#define PWM_MAX        4095

struct PwmSlot {
    bool configured; // ledcSetup+ledcAttachPin realizado
    bool active;     // marcado por runtime (bloquea digitalWrite)
};
static PwmSlot pwmTable[NUM_OUTPUTS];
// E10-RC2 — SINCRONIZACIÓN DE SALIDAS (STOP vs escrituras en vuelo).
// La bandera de inhibición SOLA no basta: un escritor puede haber pasado la comprobación y quedar interrumpido justo antes de ledcWrite/digitalWrite.
// Por eso TODA escritura física de salidas (GPIO digital y LEDC) ocurre dentro de «outLock», un mutex CORTO que solo cubre «comprobar + escribir»
// (nunca se retiene durante un scan ni durante una espera: tiempo de retención acotado a una escritura de registro).
//  · STOP (plcOutputsForceOff): marca la inhibición, toma outLock (≤ 20 ms), apaga las 4 salidas y declara «STOP CONFIRMADO».
//  · Si outLock está ocupado por una escritura en vuelo, STOP NO se declara confirmado: el estado es «STOP PENDIENTE» (os=2). La escritura en vuelo, al
//    terminar y DENTRO de su misma sección crítica, vuelve a comprobar la inhibición y apaga todo ella misma; además loop() reintenta (plcOutputsServicePending).
//  · Después de «STOP confirmado» ninguna escritura física posterior es posible hasta plcOutputsEnable() (RUN).
// outInhibit/outConfirmed/pwmApplied/digApplied se leen sin lock desde otros hilos solo con acceso atómico (informe SCADA); NUNCA se decide una escritura con ellos sin outLock.
static SemaphoreHandle_t outLock = NULL;
static bool outInhibit   = false;   // STOP/recarga vigente (acceso atómico)
static bool outConfirmed = false;   // las salidas ya fueron llevadas a 0 bajo outLock (solo significativo con outInhibit)
static int  pwmApplied[NUM_OUTPUTS];  // duty efectivamente escrito al LEDC (acceso atómico para el snapshot SCADA)
static int  digApplied[NUM_OUTPUTS];  // último nivel digital ordenado al GPIO (0/1) (acceso atómico)
#define OUT_WRITE_WAIT_TICKS  pdMS_TO_TICKS(5)    // un escritor que no obtiene outLock en 5 ms omite ESA escritura (el siguiente scan reintenta); nunca bloquea indefinidamente
#define OUT_STOP_WAIT_TICKS   pdMS_TO_TICKS(20)
static inline bool outTake(TickType_t t) { return outLock == NULL ? true : (xSemaphoreTake(outLock, t) == pdTRUE); }
static inline void outGive() { if (outLock != NULL) xSemaphoreGive(outLock); }
static void outPostCheckLocked();
static inline bool inhibited() { return __atomic_load_n(&outInhibit, __ATOMIC_ACQUIRE); }

// -----------------------------------------------------------
// plcIOInit — configura pines y limpia tabla PWM
// -----------------------------------------------------------
void plcIOInit()
{
    if (outLock == NULL) outLock = xSemaphoreCreateMutex();   // una sola vez (el handle persiste)
    for (int i = 0; i < NUM_INPUTS; i++)
        pinMode(inputPins[i], INPUT);

    for (int i = 0; i < NUM_OUTPUTS; i++)
    {
        pinMode(outputPins[i], OUTPUT);
        digitalWrite(outputPins[i], LOW);
        pwmTable[i] = { false, false };
        __atomic_store_n(&pwmApplied[i], 0, __ATOMIC_RELAXED);
        __atomic_store_n(&digApplied[i], 0, __ATOMIC_RELAXED);
    }

    pinMode(pinLedStatus, OUTPUT);
    pinMode(pinLedWifi,   OUTPUT);
    digitalWrite(pinLedStatus, LOW);
    digitalWrite(pinLedWifi,   LOW);
}

// -----------------------------------------------------------
// plcRegisterPWM
// Configura el canal LEDC para outputPins[pinIndex].
// Llamada desde parseProgram() ANTES de plcScan().
// Si ya estaba configurado: detach seguro + re-attach limpio.
// -----------------------------------------------------------
void plcRegisterPWM(int pinIndex)
{
    if (pinIndex < 0 || pinIndex >= NUM_OUTPUTS) return;

    int gpio    = outputPins[pinIndex];
    uint8_t ch  = (uint8_t)pinIndex; // canal LEDC = índice de salida (0-3)

    const bool got = outTake(pdMS_TO_TICKS(50));   // reconfigurar el canal LEDC también es escritura física: bajo outLock (si vence el plazo se sigue: la inhibición ya impide escrituras de datos)
    if (pwmTable[pinIndex].configured)
        ledcDetachPin(gpio); // detach limpio antes de reconfigurar

    ledcSetup(ch, PWM_FREQ_HZ, PWM_RESOLUTION);
    ledcAttachPin(gpio, ch);
    ledcWrite(ch, 0); // arrancar en 0%
    __atomic_store_n(&pwmApplied[pinIndex], 0, __ATOMIC_RELAXED);

    pwmTable[pinIndex].configured = true;
    pwmTable[pinIndex].active     = false; // se activa con plcMarkPinAsPWM
    if (got) outGive();
}

// -----------------------------------------------------------
// plcMarkPinAsPWM / plcUnmarkPinAsPWM
// Controla si plcWriteOutput puede usar digitalWrite en ese pin.
// -----------------------------------------------------------
void plcMarkPinAsPWM(int pinIndex)
{
    if (pinIndex >= 0 && pinIndex < NUM_OUTPUTS)
        pwmTable[pinIndex].active = true;
}

void plcUnmarkPinAsPWM(int pinIndex)
{
    if (pinIndex >= 0 && pinIndex < NUM_OUTPUTS)
        pwmTable[pinIndex].active = false;
}

// -----------------------------------------------------------
// plcResetPWM — desmarca todos los pines PWM (en plcReload)
// NO hace detach: el canal LEDC queda para ser re-registrado.
// -----------------------------------------------------------
void plcResetAllPWM()
{
    const bool got = outTake(pdMS_TO_TICKS(50));
    for (int i = 0; i < NUM_OUTPUTS; i++)
    {
        if (pwmTable[i].configured)
        {
            ledcWrite(i, 0);           // poner a 0% antes de desregistrar
            ledcDetachPin(outputPins[i]);
            pwmTable[i].configured = false;
        }
        pwmTable[i].active = false;
        __atomic_store_n(&pwmApplied[i], 0, __ATOMIC_RELAXED);
        __atomic_store_n(&digApplied[i], 0, __ATOMIC_RELAXED);
        // Restaurar el pin como salida digital
        pinMode(outputPins[i], OUTPUT);
        digitalWrite(outputPins[i], LOW);
    }
    if (got) outGive();
}

// -----------------------------------------------------------
// plcWritePWM — escribe duty cycle (0-4095 = 0-100%)
// -----------------------------------------------------------
void plcWritePWM(int pinIndex, int value)
{
    if (pinIndex < 0 || pinIndex >= NUM_OUTPUTS) return;
    if (!outTake(OUT_WRITE_WAIT_TICKS)) return;        // STOP/recarga en curso: se omite esta escritura (el siguiente scan reintenta)
    if (pwmTable[pinIndex].configured && !inhibited())  // la comprobación y la escritura son ATÓMICAS respecto de STOP (ambas bajo outLock)
    {
        int duty = constrain(value, 0, PWM_MAX);
        ledcWrite((uint8_t)pinIndex, duty);
        __atomic_store_n(&pwmApplied[pinIndex], duty, __ATOMIC_RELEASE);
    }
    outPostCheckLocked();
    outGive();
}

// -----------------------------------------------------------
// plcWriteOutput — escribe salida digital
// IGNORA el pin si está bajo control PWM activo.
// -----------------------------------------------------------
void plcWriteOutput(int n, bool state)
{
    if (n < 0 || n >= NUM_OUTPUTS) return;
    if (!outTake(OUT_WRITE_WAIT_TICKS)) return;        // STOP/recarga en curso: se omite esta escritura
    if (!pwmTable[n].active && !inhibited())            // protegido por LEDC / STOP vigente; comprobación + escritura bajo outLock
    {
        digitalWrite(outputPins[n], state ? HIGH : LOW);
        __atomic_store_n(&digApplied[n], state ? 1 : 0, __ATOMIC_RELEASE);
    }
    outPostCheckLocked();
    outGive();
}

// -----------------------------------------------------------
// E10-S2 — Política de STOP (A.1): las CUATRO salidas locales quedan desactivadas, sean digitales o PWM.
//  - PWM: duty 0 con el canal LEDC y su configuración conservados (RUN retoma sin reconfigurar; sin detach ⇒ sin pulsos).
//  - Digital: nivel bajo. Además se inhibe cualquier escritura posterior hasta plcOutputsEnable() (llamada desde RUN).
// NO es una parada de emergencia ni una función de seguridad certificada.
// -----------------------------------------------------------
// Con outLock tomado: lleva las 4 salidas locales a 0 (LEDC duty 0 con el canal conservado; GPIO digital en bajo) y las informa.
static void outZeroAllLocked()
{
    for (int i = 0; i < NUM_OUTPUTS; i++)
    {
        if (pwmTable[i].configured) { ledcWrite((uint8_t)i, 0); __atomic_store_n(&pwmApplied[i], 0, __ATOMIC_RELEASE); }
        if (!pwmTable[i].active && !pwmTable[i].configured) digitalWrite(outputPins[i], LOW);
        __atomic_store_n(&digApplied[i], 0, __ATOMIC_RELEASE);
    }
    __atomic_store_n(&outConfirmed, true, __ATOMIC_RELEASE);
}
// Con outLock tomado, al terminar una escritura: si STOP llegó mientras se escribía, esta misma sección crítica apaga todo (cierra la ventana «comprobar → escribir»).
static void outPostCheckLocked()
{
    if (inhibited() && !__atomic_load_n(&outConfirmed, __ATOMIC_ACQUIRE)) outZeroAllLocked();
}
void plcOutputsInhibit()   // solo el indicador; NO declara nada confirmado
{
    if (!__atomic_exchange_n(&outInhibit, true, __ATOMIC_ACQ_REL)) __atomic_store_n(&outConfirmed, false, __ATOMIC_RELEASE);
}
bool plcOutputsForceOff()   // true = STOP CONFIRMADO (salidas en 0 con la escritura física ya serializada); false = PENDIENTE (outLock ocupado por una escritura en vuelo)
{
    plcOutputsInhibit();
    if (__atomic_load_n(&outConfirmed, __ATOMIC_ACQUIRE)) return true;
    if (!outTake(OUT_STOP_WAIT_TICKS)) return false;
    outZeroAllLocked();
    outGive();
    return true;
}
void plcOutputsServicePending()   // loopTask: reintento no bloqueante mientras el STOP esté pendiente
{
    if (inhibited() && !__atomic_load_n(&outConfirmed, __ATOMIC_ACQUIRE) && outTake(0)) { outZeroAllLocked(); outGive(); }
}
void plcOutputsEnable()   // RUN: rehabilita escrituras (bajo outLock si se obtiene en el plazo; nunca se bloquea indefinidamente)
{
    const bool got = outTake(OUT_STOP_WAIT_TICKS);
    __atomic_store_n(&outConfirmed, false, __ATOMIC_RELEASE);
    __atomic_store_n(&outInhibit, false, __ATOMIC_RELEASE);
    if (got) outGive();
}
bool plcOutputsInhibited() { return inhibited(); }
int  plcOutputsState()     // 0 = RUN (escrituras habilitadas) · 1 = STOP CONFIRMADO · 2 = STOP PENDIENTE (no se afirma que las salidas estén en 0)
{
    if (!inhibited()) return 0;
    return __atomic_load_n(&outConfirmed, __ATOMIC_ACQUIRE) ? 1 : 2;
}
bool plcDigitalApplied(int pinIndex) { return pinIndex >= 0 && pinIndex < NUM_OUTPUTS && __atomic_load_n(&digApplied[pinIndex], __ATOMIC_ACQUIRE) != 0; }

// -----------------------------------------------------------
// Lectura de entradas
// -----------------------------------------------------------
bool plcReadInput(int n)
{
    if (n < 0 || n >= NUM_INPUTS) return false;
    return digitalRead(inputPins[n]) == HIGH;
}

int plcReadAnalog(int n)
{
    if (n < 0 || n >= NUM_ANALOG) return 0;
    return analogRead(analogPins[n]);
}

// -----------------------------------------------------------
// LEDs de estado del sistema (independientes del programa PLC)
// -----------------------------------------------------------
void plcSetStatusLed(bool s) { digitalWrite(pinLedStatus, s ? HIGH : LOW); }
void plcSetWifiLed  (bool s) { digitalWrite(pinLedWifi,   s ? HIGH : LOW); }

// E10: lectura del duty efectivo y del estado PWM del canal (para /api/v1/snapshot)
int plcPwmApplied(int pinIndex)
{
    if (pinIndex < 0 || pinIndex >= NUM_OUTPUTS) return 0;
    return __atomic_load_n(&pwmApplied[pinIndex], __ATOMIC_ACQUIRE);
}
bool plcPwmActive(int pinIndex)
{
    if (pinIndex < 0 || pinIndex >= NUM_OUTPUTS) return false;
    return pwmTable[pinIndex].active;
}
