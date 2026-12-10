// Arduino.h (SHIM ESTRICTO de host) — NO es el Arduino.h real de Arduino-ESP32 2.0.17.
// Las firmas de esta cabecera se copian literalmente de las cabeceras reales vendorizadas y
// tests/hostino/check_shim_signatures.py las compara automáticamente contra ellas.
// Nada de plantillas "acepta todo": cada función tiene los tipos del núcleo real.
#ifndef Arduino_h
#define Arduino_h
#include <stdint.h>
#include <stddef.h>
#include <stdbool.h>
#include <stdlib.h>
#include <stdio.h>
#include <string.h>
#include <math.h>
#include <ctype.h>
#include <stdarg.h>
#include <algorithm>
#include <cmath>
#include "pgmspace.h"
#include "WString.h"
#include "Print.h"
#include "Stream.h"
#include "esp32-hal-log.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "freertos/semphr.h"   // igual que el esp32-hal.h real (task/queue/semphr/event_groups)
// ---- esp32-hal-gpio.h (reales) ----
#define LOW               0x0
#define HIGH              0x1
#define INPUT             0x01
#define OUTPUT            0x03
#define PULLUP            0x04
#define INPUT_PULLUP      0x05
#define PULLDOWN          0x08
#define INPUT_PULLDOWN    0x09
#define OUTPUT_OPEN_DRAIN 0x13
#ifdef __cplusplus
extern "C" {
#endif
void pinMode(uint8_t pin, uint8_t mode);
void digitalWrite(uint8_t pin, uint8_t val);
int digitalRead(uint8_t pin);
// ---- esp32-hal-adc.h (reales) ----
uint16_t analogRead(uint8_t pin);
uint32_t analogReadMilliVolts(uint8_t pin);
void analogReadResolution(uint8_t bits);
// ---- esp32-hal-ledc.h (reales) ----
uint32_t    ledcSetup(uint8_t channel, uint32_t freq, uint8_t resolution_bits);
void        ledcWrite(uint8_t channel, uint32_t duty);
void        ledcAttachPin(uint8_t pin, uint8_t channel);
void        ledcDetachPin(uint8_t pin);
// ---- tiempo (Arduino.h / esp32-hal-misc.c): unsigned long = 32 bits en el ESP32 ----
unsigned long micros();
unsigned long millis();
void delay(uint32_t);
void yield(void);
void delayMicroseconds(uint32_t us);
#ifdef __cplusplus
}
#endif
// ---- Arduino.h real: min/max son los de std (no macros) ----
#define constrain(amt,low,high) ((amt)<(low)?(low):((amt)>(high)?(high):(amt)))
#ifndef _NOP
#endif
using std::min;
using std::max;
using std::abs;
using std::isinf;
using std::isnan;
using std::round;
typedef bool boolean;
typedef uint8_t byte;
typedef unsigned int word;
#define PI 3.1415926535897932384626433832795
void setup(void);
void loop(void);
long random(long);
long random(long, long);
void randomSeed(unsigned long);
long map(long, long, long, long, long);
size_t getArduinoLoopTaskStackSize(void);
#define bitRead(value, bit) (((value) >> (bit)) & 0x01)
#define sq(x) ((x)*(x))
#include "WCharacter.h"
#include "Printable.h"
#include "IPAddress.h"
#include "Client.h"
#include "Server.h"
#include "HardwareSerial.h"
#endif
