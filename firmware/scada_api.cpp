// scada_api.cpp — ver scada_api.h
#include "scada_api.h"
#include "scada_cmd.h"
#include "plc_runtime.h"
#include "plc_io.h"
#include "plc_state.h"
#include <ArduinoJson.h>
#include <stdio.h>
#include <string.h>
#include "plc_mode.h"

static uint32_t s_seq = 0;

// Agrega con límite: devuelve false si no entra (y deja la cadena terminada).
static bool app(char* buf, size_t cap, size_t* pos, const char* fmt, ...)
{
    if (*pos >= cap) return false;
    va_list a; va_start(a, fmt);
    int n = vsnprintf(buf + *pos, cap - *pos, fmt, a);
    va_end(a);
    if (n < 0 || (size_t)n >= cap - *pos) { buf[*pos] = 0; return false; }
    *pos += (size_t)n; return true;
}

size_t scadaBuildSnapshot(char* buf, size_t cap, unsigned long now)
{
    size_t p = 0; bool ok = true;
    ok &= app(buf, cap, &p, "{\"v\":%d,\"seq\":%lu,\"up\":%lu,\"run\":%d,\"scan\":%lu,\"in\":[",
              SCADA_API_VERSION, (unsigned long)++s_seq, now, plcModeGet() == PLC_RUN ? 1 : 0, (unsigned long)plcScanCount);
    for (int i = 0; i < NUM_INPUTS; i++) ok &= app(buf, cap, &p, "%s%d", i ? "," : "", plcReadInput(i) ? 1 : 0);
    ok &= app(buf, cap, &p, "],\"ai\":[");
    for (int i = 0; i < NUM_ANALOG; i++) ok &= app(buf, cap, &p, "%s%d", i ? "," : "", plcReadAnalog(i));
    bool outs[NUM_OUTPUTS] = {false};
    for (int i = 0; i < nodeCount; i++)
        if (nodes[i].type == NT_OUTPUT && nodes[i].phys >= 0 && nodes[i].phys < NUM_OUTPUTS) outs[nodes[i].phys] = nodes[i].state;
    ok &= app(buf, cap, &p, "],\"out\":[");
    for (int i = 0; i < NUM_OUTPUTS; i++) ok &= app(buf, cap, &p, "%s%d", i ? "," : "", outs[i] ? 1 : 0);
    // E10 (aditivo, API v1): pwm[i] = salida EFECTIVA del canal en cuentas 0-4095 (duty escrito al LEDC si el canal es PWM;
    // 0/4095 según out[i] si es digital). pm = máscara de canales bajo control PWM (bit i). out[] no cambia.
    ok &= app(buf, cap, &p, "],\"pwm\":[");
    int pm = 0;
    for (int i = 0; i < NUM_OUTPUTS; i++) {
        const bool isPwm = plcPwmActive(i);
        if (isPwm) pm |= (1 << i);
        ok &= app(buf, cap, &p, "%s%d", i ? "," : "", isPwm ? plcPwmApplied(i) : (plcDigitalApplied(i) ? 4095 : 0));
    }
    // E10-S2 (aditivo): ef = máscara de salidas EFECTIVAS ordenadas al hardware (bit i = el pin Yi+1 está energizado: duty>0). En STOP es 0.
    // Distingue el estado LÓGICO (out[], calculado por el programa) del EFECTIVO (ef/pwm[]). No es realimentación medida del proceso.
    int ef = 0;
    for (int i = 0; i < NUM_OUTPUTS; i++) { const bool isPwm = plcPwmActive(i); if ((isPwm ? plcPwmApplied(i) : (plcDigitalApplied(i) ? 4095 : 0)) > 0) ef |= (1 << i); }
    // os = estado de las salidas locales: 0 RUN · 1 STOP CONFIRMADO (las 4 en 0 con la escritura física serializada) · 2 STOP PENDIENTE (no se afirma que estén en 0)
    ok &= app(buf, cap, &p, "],\"pm\":%d,\"ef\":%d,\"os\":%d,\"vc\":[", pm, ef, plcOutputsState());
    for (int i = 0; i < SCADA_VCMD_COUNT; i++) ok &= app(buf, cap, &p, "%s%d", i ? "," : "", scadaCmdRead(i) ? 1 : 0);
    ok &= app(buf, cap, &p, "],\"vs\":[");
    for (int i = 0; i < SCADA_VSET_COUNT; i++) ok &= app(buf, cap, &p, "%s%ld", i ? "," : "", (long)scadaVsetRead(i));
    ok &= app(buf, cap, &p, "],\"arm\":%d,\"lease\":%ld,\"n\":[", scadaCmdArmed(now) ? 1 : 0, scadaCmdLeaseLeft(now));
    int trunc = 0;
    for (int i = 0; i < nodeCount; i++) {
        // Reserva para el cierre ("],\"trunc\":0}" = 14 B)
        char tmp[40];
        int n = snprintf(tmp, sizeof(tmp), "%s[%d,%d,%d]", i ? "," : "", nodes[i].id, nodes[i].state ? 1 : 0, nodes[i].intValue);
        if (n < 0 || p + (size_t)n + 16 >= cap) { trunc = 1; break; }
        memcpy(buf + p, tmp, (size_t)n); p += (size_t)n; buf[p] = 0;
    }
    ok &= app(buf, cap, &p, "],\"trunc\":%d}", trunc);
    return ok ? p : 0;
}

size_t scadaBuildInfo(char* buf, size_t cap)
{
    size_t p = 0; bool ok = true;
    ok &= app(buf, cap, &p,
        "{\"api\":%d,\"fw\":\"6.10.0-rc.3.1 — E10 RC3.1\",\"embedded\":1,\"cmd_enabled\":%d,\"io\":{\"in\":%d,\"ai\":%d,\"out\":%d,\"vc\":%d,\"vs\":%d,\"pw\":%d},"
        "\"lease_ms\":%lu,\"ttl_min\":%lu,\"ttl_max\":%lu,\"max_nodes\":%d,\"vs_lim\":[",
        SCADA_API_VERSION, scadaCmdEnabled() ? 1 : 0, NUM_INPUTS, NUM_ANALOG, NUM_OUTPUTS, SCADA_VCMD_COUNT, SCADA_VSET_COUNT, NUM_OUTPUTS,
        (unsigned long)SCADA_LEASE_MS, (unsigned long)SCADA_TTL_MIN_MS, (unsigned long)SCADA_TTL_MAX_MS, MAX_NODES);
    for (int i = 0; i < SCADA_VSET_COUNT; i++) { int32_t lo, hi; scadaVsetLimits(i, &lo, &hi); ok &= app(buf, cap, &p, "%s[%ld,%ld]", i ? "," : "", (long)lo, (long)hi); }
    ok &= app(buf, cap, &p, "]}");
    return ok ? p : 0;
}

static int reply(char* out, size_t cap, int http, const char* res, int ok, const char* extra)
{
    snprintf(out, cap, "{\"ok\":%d,\"res\":\"%s\"%s%s}", ok, res, extra && *extra ? "," : "", extra ? extra : "");
    return http;
}
static int httpFor(int r)
{
    switch (r) {
        case SC_OK: case SC_DUP: return 200;
        case SC_BAD_ARGS: case SC_RANGE: return 400;
        case SC_BAD_PIN: case SC_BAD_TOKEN: case SC_DISABLED: return 403;
        case SC_LOCKED: return 429;
        default: return 409;           // not_armed, plc_stopped
    }
}
static bool parse(const char* body, StaticJsonDocument<256>& d)
{
    if (!body || !*body || strlen(body) > 240) return false;
    return deserializeJson(d, body) == DeserializationError::Ok;
}

int scadaApiArm(const char* body, char* out, size_t cap, unsigned long now)
{
    StaticJsonDocument<256> d; if (!parse(body, d)) return reply(out, cap, 400, "bad_json", 0, "");
    uint32_t tok = 0;
    int r = scadaCmdArm(d["pin"] | "", now, &tok);
    if (r != SC_OK) return reply(out, cap, httpFor(r), scadaCmdResName(r), 0, "");
    char ex[64]; snprintf(ex, sizeof(ex), "\"tok\":%lu,\"lease\":%lu", (unsigned long)tok, (unsigned long)SCADA_LEASE_MS);
    return reply(out, cap, 200, "armed", 1, ex);
}
int scadaApiRenew(const char* body, char* out, size_t cap, unsigned long now)
{
    StaticJsonDocument<256> d; if (!parse(body, d)) return reply(out, cap, 400, "bad_json", 0, "");
    int r = scadaCmdRenew((uint32_t)(d["tok"] | 0UL), now);
    char ex[32]; snprintf(ex, sizeof(ex), "\"lease\":%ld", scadaCmdLeaseLeft(now));
    return reply(out, cap, httpFor(r), r == SC_OK ? "renewed" : scadaCmdResName(r), r == SC_OK, r == SC_OK ? ex : "");
}
int scadaApiDisarm(const char* body, char* out, size_t cap, unsigned long now)
{
    (void)now; StaticJsonDocument<256> d; if (!parse(body, d)) return reply(out, cap, 400, "bad_json", 0, "");
    int r = scadaCmdDisarm((uint32_t)(d["tok"] | 0UL));
    return reply(out, cap, httpFor(r), r == SC_OK ? "disarmed" : scadaCmdResName(r), r == SC_OK, "");
}
int scadaApiCmd(const char* body, char* out, size_t cap, unsigned long now)
{
    StaticJsonDocument<256> d; if (!parse(body, d)) return reply(out, cap, 400, "bad_json", 0, "");
    if (!d["idx"].is<int>() || !d["val"].is<int>() || !d["id"].is<unsigned long>()) return reply(out, cap, 400, "bad_args", 0, "");
    int r = scadaCmdSet((uint32_t)(d["tok"] | 0UL), (uint32_t)(unsigned long)d["id"], d["idx"].as<int>(), d["val"].as<int>(),
                        (unsigned long)(d["ttl"] | 0UL), now);
    char ex[48]; snprintf(ex, sizeof(ex), "\"id\":%lu,\"idx\":%d", (unsigned long)(d["id"] | 0UL), (int)(d["idx"] | -1));
    return reply(out, cap, httpFor(r), scadaCmdResName(r), r == SC_OK || r == SC_DUP, ex);
}
int scadaApiSet(const char* body, char* out, size_t cap, unsigned long now)
{
    StaticJsonDocument<256> d; if (!parse(body, d)) return reply(out, cap, 400, "bad_json", 0, "");
    if (!d["idx"].is<int>() || !d["val"].is<long>() || !d["id"].is<unsigned long>()) return reply(out, cap, 400, "bad_args", 0, "");
    long v = d["val"].as<long>();
    if (v < -2147483647L || v > 2147483647L) return reply(out, cap, 400, "bad_args", 0, "");
    int r = scadaVsetSet((uint32_t)(d["tok"] | 0UL), (uint32_t)(unsigned long)d["id"], d["idx"].as<int>(), (int32_t)v, now);
    char ex[64]; snprintf(ex, sizeof(ex), "\"id\":%lu,\"idx\":%d,\"val\":%ld", (unsigned long)(d["id"] | 0UL), (int)(d["idx"] | -1), v);
    return reply(out, cap, httpFor(r), scadaCmdResName(r), r == SC_OK || r == SC_DUP, ex);
}
