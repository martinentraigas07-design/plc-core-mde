#ifndef PLC_IO_H
#define PLC_IO_H

#define NUM_INPUTS   2
#define NUM_OUTPUTS  4
#define NUM_ANALOG   1

void plcIOInit();

// Entradas
bool plcReadInput (int n);
int  plcReadAnalog(int n);

// Salidas digitales (respeta pines PWM)
void plcWriteOutput(int n, bool state);

// PWM
void plcRegisterPWM  (int pinIndex);  // configura LEDC (llamar en parseProgram)
void plcOutputsInhibit();     // E10-S2: solo marca STOP vigente (atómico); NO toca pines. Los pines los apaga plcOutputsForceOff() con el scan ya terminado
bool plcOutputsForceOff();    // E10-RC2: true = STOP CONFIRMADO; false = PENDIENTE (hay una escritura física en vuelo; se cierra sola)
void plcOutputsServicePending(); // loopTask: reintenta el apagado mientras el STOP esté pendiente
int  plcOutputsState();       // 0 RUN · 1 STOP confirmado · 2 STOP pendiente
bool plcDigitalApplied(int pinIndex);  // último nivel digital ordenado al GPIO (estado EFECTIVO digital)   // E10-S2: STOP ⇒ 4 salidas apagadas (digitales y PWM) e inhibe escrituras
void plcOutputsEnable();     // E10-S2: RUN las rehabilita
bool plcOutputsInhibited();
void plcWritePWM     (int pinIndex, int value); // value 0-4095
void plcMarkPinAsPWM  (int pinIndex); // bloquea digitalWrite en ese pin
void plcUnmarkPinAsPWM(int pinIndex); // libera el pin para salida digital
int  plcPwmApplied   (int pinIndex); // E10: último duty escrito al LEDC (0-4095); 0 si el canal no es PWM
bool plcPwmActive    (int pinIndex); // E10: true si el canal está bajo control PWM
void plcResetAllPWM  ();              // desmarca y detach todos (usar en plcReload)

// LEDs sistema
void plcSetStatusLed(bool s);
void plcSetWifiLed  (bool s);

#endif
