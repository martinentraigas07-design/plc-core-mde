// host_core.cpp — reloj virtual, GPIO/ADC/LEDC, Serial, esp_random, log. SOLO PRUEBAS DE HOST.
#include <Arduino.h>
#include "hostino.h"
#include <map>
#include <mutex>
#include <string>
#include <atomic>
int g_log_e_count = 0;
namespace hostino {
std::function<void(const char*)> schedHook;
static std::atomic<uint64_t> g_ms{0};
static std::atomic<uint64_t> g_us_extra{0};
void clockSet(uint64_t ms) { g_ms = ms; g_us_extra = 0; }
uint64_t clockGet() { return g_ms; }
void clockAdvance(uint64_t ms) { g_ms += ms; }
static std::mutex g_pm;
static std::map<int, PinState> g_pins;
static LedcCh g_ledc[16];
PinState& pin(int p) { std::lock_guard<std::mutex> l(g_pm); return g_pins[p]; }
void pinsReset() { std::lock_guard<std::mutex> l(g_pm); g_pins.clear(); for (auto& c : g_ledc) c = LedcCh(); }
LedcCh& ledc(int ch) { return g_ledc[ch & 15]; }
// lecturas SERIALIZADAS para pruebas con hilos reales (E10-RC2)
int pinLevelSafe(int p) { std::lock_guard<std::mutex> l(g_pm); return g_pins[p].level; }
uint32_t pinWritesSafe(int p) { std::lock_guard<std::mutex> l(g_pm); return g_pins[p].writes; }
uint32_t ledcDutySafe(int ch) { std::lock_guard<std::mutex> l(g_pm); return g_ledc[ch & 15].duty; }
uint64_t ledcWritesSafe(int ch) { std::lock_guard<std::mutex> l(g_pm); return g_ledc[ch & 15].writes; }
static uint32_t g_rs = 1;
void randSeed(uint32_t s) { g_rs = s ? s : 1; }
static std::string g_serial_out;
std::string serialTakeOutput() { std::string s; s.swap(g_serial_out); return s; }
int g_log_e_count_get() { return g_log_e_count; }
}
using namespace hostino;
// millis()/micros(): el valor es el reloj de 64 bits REDUCIDO A 32 BITS (como en el ESP32): desborda a los 49,71 días / 71,58 minutos.
extern "C" unsigned long millis() { if (schedHook) schedHook("millis"); return (unsigned long)(uint32_t)(uint64_t)g_ms; }
extern "C" unsigned long micros() { return (unsigned long)(uint32_t)((uint64_t)g_ms * 1000ull + g_us_extra); }
extern "C" void delay(uint32_t ms) { clockAdvance(ms); }
extern "C" void delayMicroseconds(uint32_t us) { g_us_extra += us; }
extern "C" void yield(void) { clockAdvance(1); }
extern "C" void pinMode(uint8_t p, uint8_t mode) { PinState& s = pin(p); s.mode = mode; s.modeSet = true; if (mode == INPUT_PULLUP) s.level = 1; }
extern "C" void digitalWrite(uint8_t p, uint8_t v) {
    if (schedHook) schedHook("digitalWrite");     // E10-RC2: punto de interceptación ANTES de la escritura física (inyección de fallos)
    std::lock_guard<std::mutex> l(g_pm); PinState& s = g_pins[p];     // E10-RC2: el acceso a los campos del pin simulado se serializa (así TSan solo informa carreras del firmware, no del shim)
    if (s.modeSet && (s.mode & 0x02) == 0) { /* escribir en pin no configurado como salida: en el ESP32 solo cambia el pull; se registra */ }
    s.level = v ? 1 : 0; s.writes++;
}
extern "C" int digitalRead(uint8_t p) { std::lock_guard<std::mutex> l(g_pm); return g_pins[p].level; }
extern "C" uint16_t analogRead(uint8_t p) { std::lock_guard<std::mutex> l(g_pm); return g_pins[p].adc & 0x0FFF; }          // ADC de 12 bits (0..4095)
extern "C" uint32_t analogReadMilliVolts(uint8_t p) { return (uint32_t)pin(p).adc * 3300u / 4095u; }
extern "C" void analogReadResolution(uint8_t) {}
extern "C" uint32_t ledcSetup(uint8_t ch, uint32_t freq, uint8_t bits) { if (ch > 15 || bits < 1 || bits > 16) return 0; LedcCh& c = ledc(ch); c.setup = true; c.freq = freq; c.bits = bits; return freq; }
extern "C" void ledcWrite(uint8_t ch, uint32_t duty) { if (schedHook) schedHook("ledcWrite"); if (ch > 15) return; std::lock_guard<std::mutex> l(g_pm); LedcCh& c = g_ledc[ch & 15]; if (c.setup && c.attachedPin >= 0) { c.duty = duty; c.writes++; } }
extern "C" void ledcAttachPin(uint8_t p, uint8_t ch) { if (ch > 15) return; ledc(ch).attachedPin = p; }
extern "C" void ledcDetachPin(uint8_t p) { for (auto& c : g_ledc) if (c.attachedPin == (int)p) { c.attachedPin = -1; c.duty = 0; } }
extern "C" uint32_t esp_random(void) { g_rs ^= g_rs << 13; g_rs ^= g_rs >> 17; g_rs ^= g_rs << 5; return g_rs; }
#include "esp_rom_md5.h"
extern "C" void esp_rom_md5_init(md5_context_t*) { abort(); }
extern "C" void esp_rom_md5_update(md5_context_t*, const void*, uint32_t) { abort(); }
extern "C" void esp_rom_md5_final(uint8_t*, md5_context_t*) { abort(); }
// ---- Serial ----
#include "HardwareSerial.h"
HardwareSerial::HardwareSerial(int n) : _uart(n) {}
HardwareSerial::~HardwareSerial() {}
void HardwareSerial::begin(unsigned long, uint32_t, int8_t, int8_t, bool, unsigned long, uint8_t) {}
void HardwareSerial::end() {}
static std::map<int, std::string> g_rx;
int HardwareSerial::available(void) { return (int)g_rx[_uart].size(); }
int HardwareSerial::availableForWrite(void) { return 256; }
int HardwareSerial::peek(void) { auto& r = g_rx[_uart]; return r.empty() ? -1 : (uint8_t)r[0]; }
int HardwareSerial::read(void) { auto& r = g_rx[_uart]; if (r.empty()) return -1; int c = (uint8_t)r[0]; r.erase(0, 1); return c; }
size_t HardwareSerial::read(uint8_t* b, size_t n) { size_t k = 0; while (k < n) { int c = read(); if (c < 0) break; b[k++] = (uint8_t)c; } return k; }
void HardwareSerial::flush(void) {}
size_t HardwareSerial::write(uint8_t c) { if (_uart == 0) g_serial_out.push_back((char)c); return 1; }
size_t HardwareSerial::write(const uint8_t* b, size_t n) { for (size_t i = 0; i < n; i++) write(b[i]); return n; }
HardwareSerial Serial(0);
HardwareSerial Serial1(1);
HardwareSerial Serial2(2);

long map(long x, long in_min, long in_max, long out_min, long out_max) { const long run = in_max - in_min; if (run == 0) { return -1; } const long rise = out_max - out_min; const long delta = x - in_min; return (delta * rise) / run + out_min; }
long random(long m) { return m <= 0 ? 0 : (long)(esp_random() % (uint32_t)m); }
long random(long a, long b) { return a >= b ? a : a + random(b - a); }
void randomSeed(unsigned long s) { hostino::randSeed((uint32_t)s); }
size_t getArduinoLoopTaskStackSize(void) { return 8192; }
extern "C" const char* pathToFileName(const char* path) { size_t i = 0, pos = 0; while (path[i]) { if (path[i] == '/') pos = i + 1; i++; } return path + pos; }
// ---- stdlib_noniso (newlib/ESP32): semántica de radix idéntica a la real ----
static char* host_utoa_impl(unsigned long long v, char* buf, int radix, bool neg) {
    if (radix < 2 || radix > 36) { buf[0] = 0; return buf; }
    char tmp[72]; int n = 0;
    do { int d = (int)(v % (unsigned)radix); tmp[n++] = (char)(d < 10 ? '0' + d : 'a' + d - 10); v /= (unsigned)radix; } while (v);
    int o = 0; if (neg) buf[o++] = '-';
    while (n) buf[o++] = tmp[--n];
    buf[o] = 0; return buf;
}
extern "C" char* itoa(int v, char* b, int r)            { bool n = (v < 0 && r == 10); return host_utoa_impl(n ? 0ull - (unsigned long long)(long long)v : (unsigned)v, b, r, n); }
extern "C" char* utoa(unsigned v, char* b, int r)       { return host_utoa_impl(v, b, r, false); }
