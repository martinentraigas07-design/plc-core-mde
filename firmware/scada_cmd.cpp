// scada_cmd.cpp — ver scada_cmd.h
#include "scada_cmd.h"
#include "plc_state.h"
#include "plc_mode.h"
#include <string.h>
#include <Arduino.h>
#ifdef ARDUINO_ARCH_ESP32
#include <esp_system.h>
#endif

static volatile uint8_t       s_bits[SCADA_VCMD_COUNT];
static volatile uint32_t      s_expiry[SCADA_VCMD_COUNT];   // 0 = sin vencimiento (latched)
static volatile int32_t       s_vset[SCADA_VSET_COUNT];
static const int32_t          s_vlim[SCADA_VSET_COUNT][2] = SCADA_VSET_LIMITS;
static volatile bool          s_armed = false;
static volatile uint32_t      s_armUntil = 0;
static volatile uint32_t      s_token = 0;
static uint32_t               s_recent[8];
static uint8_t                s_recentN = 0, s_recentHead = 0;
static uint8_t                s_pinFails = 0;
static uint32_t               s_lockUntil = 0;
static bool                   s_locked = false;
static uint32_t               s_rndState = 0x9E3779B9u;

// E9.1-C: aritmética de tiempo de ANCHO EXPLÍCITO (32 bits). millis() del ESP32 es de 32 bits; en un host de 64 bits
// "unsigned long" tendría otro ancho y el envolvimiento (~49,7 días) no se comportaría igual.
static bool timeReached(uint32_t now, uint32_t t) { return (int32_t)(now - t) >= 0; }

static uint32_t rnd32(unsigned long now)
{
#ifdef ARDUINO_ARCH_ESP32
    return esp_random();
#else
    s_rndState ^= (uint32_t)now + 0x7F4A7C15u; s_rndState *= 1664525u; s_rndState += 1013904223u;
    return s_rndState;
#endif
}

bool scadaCmdEnabled() { return SCADA_COMMANDS_ENABLED != 0; }

static int32_t clampVset(int idx, int32_t v)
{
    if (v < s_vlim[idx][0]) v = s_vlim[idx][0];
    if (v > s_vlim[idx][1]) v = s_vlim[idx][1];
    return v;
}
void scadaVsetReset() { for (int i = 0; i < SCADA_VSET_COUNT; i++) s_vset[i] = clampVset(i, 0); }
int32_t scadaVsetRead(int idx) { return (idx < 0 || idx >= SCADA_VSET_COUNT) ? 0 : s_vset[idx]; }
void scadaVsetLimits(int idx, int32_t* lo, int32_t* hi)
{
    if (idx < 0 || idx >= SCADA_VSET_COUNT) { *lo = 0; *hi = 0; return; }
    *lo = s_vlim[idx][0]; *hi = s_vlim[idx][1];
}

void scadaCmdInit() { scadaCmdClearAll(); scadaVsetReset(); s_armed = false; s_token = 0; s_recentN = s_recentHead = 0; }

// E9.1-C: fin de sesión (STOP/reload). Un token no debe sobrevivir a un STOP: el scan no corre en STOP, así que el lease no
// vencería y, tras ~24,8 días, un token viejo volvería a parecer vigente.
void scadaCmdEndSession() { s_armed = false; s_token = 0; s_recentN = s_recentHead = 0; scadaCmdClearAll(); }

void scadaCmdClearAll()
{
    for (int i = 0; i < SCADA_VCMD_COUNT; i++) { s_expiry[i] = 0; s_bits[i] = 0; }
}

bool scadaCmdRead(int idx)
{
    if (idx < 0 || idx >= SCADA_VCMD_COUNT) return false;
    return s_bits[idx] != 0;
}

void scadaCmdTick(unsigned long now32)
{
    const uint32_t now = (uint32_t)now32;
    if (s_armed && timeReached(now, s_armUntil)) { s_armed = false; s_token = 0; scadaCmdClearAll(); return; }
    for (int i = 0; i < SCADA_VCMD_COUNT; i++)
        if (s_bits[i] && s_expiry[i] != 0 && timeReached(now, s_expiry[i])) { s_bits[i] = 0; s_expiry[i] = 0; }
}

bool scadaCmdArmed(unsigned long now) { return s_armed && !timeReached((uint32_t)now, s_armUntil); }
long scadaCmdLeaseLeft(unsigned long now) { return scadaCmdArmed(now) ? (long)(int32_t)(s_armUntil - (uint32_t)now) : 0; }

uint16_t scadaCmdBits()
{
    uint16_t m = 0; for (int i = 0; i < SCADA_VCMD_COUNT; i++) if (s_bits[i]) m |= (uint16_t)(1u << i); return m;
}

int scadaCmdArm(const char* pin, unsigned long now, uint32_t* tokenOut)
{
    if (!scadaCmdEnabled()) return SC_DISABLED;     // deshabilitado de fábrica: ni siquiera cuenta intentos de PIN
    if (s_locked) { if (!timeReached((uint32_t)now, s_lockUntil)) return SC_LOCKED; s_locked = false; s_pinFails = 0; }
    const char* want = SCADA_PIN;
    if (!pin) pin = "";
    if (strcmp(pin, want) != 0) {
        if (++s_pinFails >= SCADA_PIN_MAX_FAILS) { s_locked = true; s_lockUntil = (uint32_t)now + (uint32_t)SCADA_PIN_LOCK_MS; }
        return SC_BAD_PIN;
    }
    s_pinFails = 0;
    if (plcModeGet() != PLC_RUN) return SC_STOPPED;
    scadaCmdClearAll();                       // sesión nueva: parte de cero
    uint32_t t; do { t = rnd32(now); } while (t == 0);
    s_token = t; s_armUntil = (uint32_t)now + (uint32_t)SCADA_LEASE_MS; s_armed = true;
    s_recentN = s_recentHead = 0;
    if (tokenOut) *tokenOut = t;
    return SC_OK;
}

int scadaCmdRenew(uint32_t token, unsigned long now)
{
    if (!scadaCmdArmed(now)) return SC_NOT_ARMED;
    if (token == 0 || token != s_token) return SC_BAD_TOKEN;
    if (plcModeGet() != PLC_RUN) return SC_STOPPED;
    s_armUntil = (uint32_t)now + (uint32_t)SCADA_LEASE_MS;
    return SC_OK;
}

int scadaCmdDisarm(uint32_t token)
{
    if (!s_armed) return SC_NOT_ARMED;
    if (token == 0 || token != s_token) return SC_BAD_TOKEN;
    s_armed = false; s_token = 0; scadaCmdClearAll();
    return SC_OK;
}

int scadaCmdSet(uint32_t token, uint32_t cmdId, int idx, int val, unsigned long ttlMs, unsigned long now)
{
    if (idx < 0 || idx >= SCADA_VCMD_COUNT || (val != 0 && val != 1)) return SC_BAD_ARGS;
    if (ttlMs != 0 && (ttlMs < SCADA_TTL_MIN_MS || ttlMs > SCADA_TTL_MAX_MS)) return SC_BAD_ARGS;
    if (!scadaCmdEnabled()) return SC_DISABLED;
    if (!scadaCmdArmed(now)) return SC_NOT_ARMED;
    if (token == 0 || token != s_token) return SC_BAD_TOKEN;
    if (plcModeGet() != PLC_RUN) return SC_STOPPED;
    for (uint8_t k = 0; k < s_recentN; k++) if (s_recent[k] == cmdId) return SC_DUP;
    s_recent[s_recentHead] = cmdId; s_recentHead = (s_recentHead + 1) & 7; if (s_recentN < 8) s_recentN++;
    // ttl solo tiene sentido al activar; val=0 libera el bit de inmediato
    s_expiry[idx] = (val && ttlMs) ? ((uint32_t)now + (uint32_t)ttlMs) : 0;
    if (val && ttlMs && s_expiry[idx] == 0) s_expiry[idx] = 1;
    s_bits[idx] = (uint8_t)val;
    s_armUntil = (uint32_t)now + (uint32_t)SCADA_LEASE_MS;        // un comando aceptado también renueva la concesión
    return SC_OK;
}

int scadaVsetSet(uint32_t token, uint32_t cmdId, int idx, int32_t val, unsigned long now)
{
    if (idx < 0 || idx >= SCADA_VSET_COUNT) return SC_BAD_ARGS;
    if (!scadaCmdEnabled()) return SC_DISABLED;
    if (!scadaCmdArmed(now)) return SC_NOT_ARMED;
    if (token == 0 || token != s_token) return SC_BAD_TOKEN;
    if (plcModeGet() != PLC_RUN) return SC_STOPPED;
    for (uint8_t k = 0; k < s_recentN; k++) if (s_recent[k] == cmdId) return SC_DUP;
    if (val < s_vlim[idx][0] || val > s_vlim[idx][1]) return SC_RANGE;      // no registra el id: un rechazo no consume el id
    s_recent[s_recentHead] = cmdId; s_recentHead = (s_recentHead + 1) & 7; if (s_recentN < 8) s_recentN++;
    s_vset[idx] = val;
    s_armUntil = (uint32_t)now + (uint32_t)SCADA_LEASE_MS;
    return SC_OK;
}

const char* scadaCmdResName(int r)
{
    switch (r) {
        case SC_OK: return "accepted"; case SC_DUP: return "duplicate";
        case SC_BAD_ARGS: return "bad_args"; case SC_NOT_ARMED: return "not_armed";
        case SC_BAD_TOKEN: return "bad_token"; case SC_BAD_PIN: return "bad_pin";
        case SC_STOPPED: return "plc_stopped"; case SC_LOCKED: return "locked";
        case SC_RANGE: return "out_of_range"; case SC_DISABLED: return "disabled";
        default: return "error";
    }
}
