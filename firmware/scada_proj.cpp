// scada_proj.cpp — ver scada_proj.h
#include <Arduino.h>
#include <SPIFFS.h>
#include "scada_proj.h"
#include <string.h>
#include <stdio.h>
#include <stdlib.h>
#ifdef ARDUINO_ARCH_ESP32
#include <esp_system.h>
#endif

#define F_ACT "/proj.json"
#define F_PRV "/proj.prev"
#define F_TMP "/proj.tmp"

static bool timeReached(uint32_t now, uint32_t t) { return (int32_t)(now - t) >= 0; }

// ── CRC-32 IEEE con tabla de 16 entradas (64 B de flash; sin tabla de 1 KiB) ──
uint32_t projCrc32(uint32_t crc, const uint8_t* d, size_t n)
{
    static const uint32_t T[16] = { 0x00000000, 0x1DB71064, 0x3B6E20C8, 0x26D930AC, 0x76DC4190, 0x6B6B51F4, 0x4DB26158, 0x5005713C,
                                    0xEDB88320, 0xF00F9344, 0xD6D6A3E8, 0xCB61B38C, 0x9B64C2B0, 0x86D3D2D4, 0xA00AE278, 0xBDBDF21C };
    crc = ~crc;
    for (size_t i = 0; i < n; i++) { crc ^= d[i]; crc = (crc >> 4) ^ T[crc & 15]; crc = (crc >> 4) ^ T[crc & 15]; }
    return ~crc;
}

const char* projResName(int r)
{
    switch (r) {
        case PJ_OK: return "ok"; case PJ_DUP: return "duplicate"; case PJ_BAD_ARGS: return "bad_args"; case PJ_DISABLED: return "disabled";
        case PJ_NOT_EDITING: return "not_editing"; case PJ_BAD_TOKEN: return "bad_token"; case PJ_BAD_PIN: return "bad_pin"; case PJ_LOCKED: return "locked";
        case PJ_BUSY: return "busy"; case PJ_NO_SESSION: return "no_session"; case PJ_BAD_SEQ: return "bad_seq"; case PJ_BAD_CRC: return "bad_crc";
        case PJ_TOO_BIG: return "too_big"; case PJ_NO_SPACE: return "no_space"; case PJ_IO: return "io_error"; case PJ_CONFLICT: return "conflict";
        case PJ_INCOMPLETE: return "incomplete"; case PJ_HASH: return "hash_mismatch"; case PJ_NO_PREV: return "no_previous"; case PJ_NO_ACTIVE: return "no_project";
        case PJ_EXPIRED: return "expired"; case PJ_CORRUPT: return "corrupt"; case PJ_AUTH: return "auth_required"; default: return "error";
    }
}
int projHttpFor(int r)
{
    switch (r) {
        case PJ_OK: case PJ_DUP: return 200;
        case PJ_BAD_ARGS: case PJ_BAD_CRC: case PJ_INCOMPLETE: case PJ_HASH: return 400;
        case PJ_BAD_TOKEN: case PJ_BAD_PIN: case PJ_NOT_EDITING: case PJ_AUTH: return 401;
        case PJ_DISABLED: return 403;
        case PJ_NO_ACTIVE: case PJ_NO_PREV: case PJ_NO_SESSION: return 404;
        case PJ_BUSY: case PJ_BAD_SEQ: case PJ_CONFLICT: case PJ_EXPIRED: return 409;
        case PJ_TOO_BIG: return 413;
        case PJ_LOCKED: return 429;
        case PJ_NO_SPACE: return 507;
        default: return 500;
    }
}

// ── estado en RAM (pequeño: la transferencia vive en el archivo temporal, no en memoria) ──
struct Sess { bool on; uint32_t sid, lastMs, len, written, crc, declCrc, base, ver, nextSeq, lastChunkCrc, lastChunkLen; bool haveLast; };
static Sess      S;
static uint8_t*  s_cb = 0;                    // búfer del fragmento en curso (PROJ_CHUNK_MAX), reservado SOLO durante una transferencia
static uint32_t  s_cbN = 0, s_cbDecl = 0, s_cbCrc = 0, s_cbSeq = 0; static bool s_cbOpen = false, s_cbOver = false;
static bool      s_editing = false; static uint32_t s_editTok = 0, s_editUntil = 0, s_rnd = 0x9E3779B9u;
static uint8_t   s_pinFails = 0; static bool s_locked = false; static uint32_t s_lockUntil = 0;
static uint8_t   s_lockLevel = 0, s_badTok = 0; static uint32_t s_nowHint = 0;   // retroceso del bloqueo (E9.6) y cuenta de tokens inválidos seguidos
static char      s_note[160] = "";

bool projWriteEnabled() { return SCADA_PROJ_WRITE_ENABLED != 0; }
const char* projRecoveryNote() { return s_note; }
static uint32_t rnd32(unsigned long now)
{
#ifdef ARDUINO_ARCH_ESP32
    return esp_random();
#else
    s_rnd ^= (uint32_t)now + 0x7F4A7C15u; s_rnd *= 1664525u; s_rnd += 1013904223u; return s_rnd;
#endif
}
static void freeBuf() { if (s_cb) { free(s_cb); s_cb = 0; } s_cbOpen = false; s_cbN = 0; }
static void endSession(bool removeTmp) { S.on = false; freeBuf(); if (removeTmp && SPIFFS.exists(F_TMP)) SPIFFS.remove(F_TMP); }

// ── encabezado ──
static bool numAfter(const char* h, const char* key, double* out)
{
    const char* p = strstr(h, key); if (!p) return false; p += strlen(key);
    char* e = 0; double v = strtod(p, &e); if (e == p) return false; *out = v; return true;
}
int projReadHeader(const char* path, ProjHdr* h)
{
    memset(h, 0, sizeof *h);
    File f = SPIFFS.open(path, "r"); if (!f) return PJ_NO_ACTIVE;
    char b[PROJ_HDR_MAX + 1]; size_t n = 0; int c; bool nl = false;
    while (n < PROJ_HDR_MAX && (c = f.read()) >= 0) { if (c == '\n') { nl = true; break; } b[n++] = (char)c; }
    size_t total = f.size(); f.close(); b[n] = 0;
    if (!nl || strncmp(b, "{\"f\":\"plcmde-scada\"", 19) != 0) return PJ_CORRUPT;
    double ver, len, crc, ts = 0; if (!numAfter(b, "\"ver\":", &ver) || !numAfter(b, "\"len\":", &len) || !numAfter(b, "\"crc\":", &crc)) return PJ_CORRUPT;
    numAfter(b, "\"ts\":", &ts);
    if (ver < 1 || len < 0 || len > PROJ_MAX_BYTES || crc < 0 || crc > 4294967295.0) return PJ_CORRUPT;
    h->ver = (uint32_t)ver; h->len = (uint32_t)len; h->crc = (uint32_t)crc; h->ts = ts; h->hdrBytes = (uint32_t)(n + 1);
    const char* q = strstr(b, "\"name\":\""); if (q) { q += 8; size_t k = 0; while (*q && *q != '"' && k < PROJ_NAME_MAX) h->name[k++] = *q++; h->name[k] = 0; }
    if (total != (size_t)h->hdrBytes + h->len) return PJ_CORRUPT;                 // tamaño inconsistente (escritura parcial / corte)
    h->ok = true; return PJ_OK;
}
int projVerify(const char* path)
{
    ProjHdr h; int r = projReadHeader(path, &h); if (r != PJ_OK) return r;
    File f = SPIFFS.open(path, "r"); if (!f) return PJ_NO_ACTIVE;
    uint8_t b[256]; for (uint32_t i = 0; i < h.hdrBytes; i++) f.read();
    uint32_t crc = 0, left = h.len;
    while (left) { size_t want = left < sizeof b ? left : sizeof b; size_t got = f.read(b, want); if (got == 0) { f.close(); return PJ_CORRUPT; } crc = projCrc32(crc, b, got); left -= (uint32_t)got; }
    f.close(); return crc == h.crc ? PJ_OK : PJ_CORRUPT;
}
static void sanitizeName(const char* in, char* out)      // solo [A-Za-z0-9 _.-]; cualquier otro carácter invalida el nombre (out vacío)
{
    size_t k = 0; if (!in) in = "";
    for (; *in; in++) {
        char c = *in; bool okc = (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '_' || c == '-' || c == '.' || c == ' ';
        if (!okc || k >= PROJ_NAME_MAX) { out[0] = 0; return; }
        out[k++] = c;
    }
    out[k] = 0;
}
static int writeHeader(const char* path, uint32_t ver, uint32_t len, uint32_t crc, double ts, const char* name)
{
    char h[PROJ_HDR_MAX]; int n = snprintf(h, sizeof h, "{\"f\":\"plcmde-scada\",\"fv\":1,\"ver\":%lu,\"len\":%lu,\"crc\":%lu,\"ts\":%.0f,\"name\":\"%s\"}\n",
                                          (unsigned long)ver, (unsigned long)len, (unsigned long)crc, ts, name);
    if (n <= 0 || n >= (int)sizeof h) return PJ_BAD_ARGS;
    File f = SPIFFS.open(path, "w"); if (!f) return PJ_IO;
    size_t w = f.write((const uint8_t*)h, (size_t)n); f.close();
    return w == (size_t)n ? PJ_OK : PJ_IO;
}
static size_t sizeOf(const char* path) { File f = SPIFFS.open(path, "r"); if (!f) return (size_t)-1; size_t s = f.size(); f.close(); return s; }

// ── commit transaccional (ver docs/Arquitectura_persistencia_SCADA_E9.md §5) ──
// Orden: 1) verificar tmp por completo; 2) borrar prev; 3) activo → prev; 4) tmp → activo (con vuelta atrás si falla).
// En cualquier corte quedan los archivos {activo, prev, tmp} de los que projInit() elige la MAYOR versión válida: nunca una mezcla.
static int promoteTmp()
{
    if (SPIFFS.exists(F_PRV) && !SPIFFS.remove(F_PRV)) return PJ_IO;
    bool hadAct = SPIFFS.exists(F_ACT);
    if (hadAct && !SPIFFS.rename(F_ACT, F_PRV)) return PJ_IO;                       // activo intacto
    if (!SPIFFS.rename(F_TMP, F_ACT)) {
        if (hadAct) SPIFFS.rename(F_PRV, F_ACT);                                    // vuelta atrás
        return PJ_IO;
    }
    return PJ_OK;
}

void projInit()
{
    s_pinFails = 0; s_locked = false; s_lockLevel = 0; s_badTok = 0;
    memset(&S, 0, sizeof S); freeBuf(); s_editing = false; s_editTok = 0; s_note[0] = 0;
    ProjHdr a, p, t; memset(&t, 0, sizeof t); int ra = projReadHeader(F_ACT, &a), rt = SPIFFS.exists(F_TMP) ? projReadHeader(F_TMP, &t) : PJ_NO_ACTIVE, rp = projReadHeader(F_PRV, &p);
    bool tmpValid = rt == PJ_OK && projVerify(F_TMP) == PJ_OK;
    bool actValid = ra == PJ_OK && projVerify(F_ACT) == PJ_OK;                      // el activo se relee completo en cada arranque (CRC): detecta bit-rot y escrituras parciales
    if (SPIFFS.exists(F_TMP)) {
        if (tmpValid && (!actValid || t.ver > a.ver)) {
            if (promoteTmp() == PJ_OK) snprintf(s_note, sizeof s_note, "recuperado: se completó la versión %lu interrumpida durante el commit", (unsigned long)t.ver);
            else snprintf(s_note, sizeof s_note, "advertencia: no se pudo completar la versión %lu pendiente", (unsigned long)t.ver);
        } else { SPIFFS.remove(F_TMP); snprintf(s_note, sizeof s_note, "se descartó una transferencia incompleta"); }
        ra = projReadHeader(F_ACT, &a); rp = projReadHeader(F_PRV, &p); actValid = ra == PJ_OK && projVerify(F_ACT) == PJ_OK;
    }
    if (!actValid && SPIFFS.exists(F_ACT)) {                         // activo dañado: vuelta atrás a la anterior
        if (rp == PJ_OK && projVerify(F_PRV) == PJ_OK) {
            SPIFFS.remove(F_ACT);
            if (SPIFFS.rename(F_PRV, F_ACT)) snprintf(s_note, sizeof s_note, "recuperado: el proyecto activo estaba dañado; se restauró la versión %lu", (unsigned long)p.ver);
        } else snprintf(s_note, sizeof s_note, "advertencia: el proyecto activo está dañado y no hay versión anterior válida");
    } else if (!SPIFFS.exists(F_ACT) && rp == PJ_OK && projVerify(F_PRV) == PJ_OK) {
        if (SPIFFS.rename(F_PRV, F_ACT)) snprintf(s_note, sizeof s_note, "recuperado: faltaba el proyecto activo; se restauró la versión %lu", (unsigned long)p.ver);
    }
}

void projTick(unsigned long now32)
{
    uint32_t now = (uint32_t)now32; s_nowHint = now;
    if (s_editing && timeReached(now, s_editUntil)) { s_editing = false; s_editTok = 0; if (S.on) endSession(true); }
    if (S.on && timeReached(now, S.lastMs + (uint32_t)PROJ_SESSION_IDLE_MS)) endSession(true);        // transferencia abandonada: libera búfer y borra el temporal
}

// ── permiso de edición ──
// E9.6-D: comparación del PIN en tiempo CONSTANTE respecto del contenido (no corta en el primer byte distinto) — reduce una fuga por temporización, sin pretender ser autenticación.
static bool pinEquals(const char* a, const char* b)
{
    size_t la = strlen(a), lb = strlen(b); uint8_t d = (uint8_t)(la != lb); size_t n = la > lb ? la : lb;
    for (size_t i = 0; i < n; i++) { uint8_t x = i < la ? (uint8_t)a[i] : 0, y = i < lb ? (uint8_t)b[i] : 0; d |= (uint8_t)(x ^ y); }
    return d == 0;
}
// Bloqueo con RETROCESO: 30 s, 60 s, 120 s, 240 s (tope) mientras no haya un acierto; un acierto lo reinicia.
static void startLock(uint32_t now)
{
    uint32_t ms = (uint32_t)PROJ_PIN_LOCK_MS << (s_lockLevel > 3 ? 3 : s_lockLevel); if (s_lockLevel < 255) s_lockLevel++;
    s_locked = true; s_lockUntil = now + ms; s_pinFails = 0;
}
// Token inválido: tras PROJ_TOKEN_MAX_FAILS seguidos se REVOCA la sesión de edición y se bloquea el habilitar (contra adivinar el token de 32 bits).
static void badToken(uint32_t now)
{
    if (++s_badTok < PROJ_TOKEN_MAX_FAILS) return;
    s_badTok = 0; s_editing = false; s_editTok = 0; if (S.on) endSession(true); startLock(now);
}
bool projEditing(unsigned long now) { return s_editing && !timeReached((uint32_t)now, s_editUntil); }
int projEditArm(const char* pin, unsigned long now, uint32_t* tokenOut)
{
    if (!projWriteEnabled()) return PJ_DISABLED;
    if (s_locked) { if (!timeReached((uint32_t)now, s_lockUntil)) return PJ_LOCKED; s_locked = false; s_pinFails = 0; s_badTok = 0; }
    if (!pin) pin = "";
    s_nowHint = (uint32_t)now;
    if (!pinEquals(pin, SCADA_PROJ_PIN)) { if (++s_pinFails >= PROJ_PIN_MAX_FAILS) startLock((uint32_t)now); return PJ_BAD_PIN; }
    s_pinFails = 0; s_lockLevel = 0; s_badTok = 0; uint32_t t; do { t = rnd32(now); } while (t == 0);
    s_editTok = t; s_editing = true; s_editUntil = (uint32_t)now + (uint32_t)PROJ_EDIT_LEASE_MS; if (tokenOut) *tokenOut = t;
    return PJ_OK;
}
static int auth(uint32_t token, unsigned long now)
{
    if (!projWriteEnabled()) return PJ_DISABLED;
    if (!projEditing(now)) return PJ_NOT_EDITING;
    s_nowHint = (uint32_t)now;
    if (token == 0 || token != s_editTok) { badToken((uint32_t)now); return PJ_BAD_TOKEN; }
    s_badTok = 0; s_editUntil = (uint32_t)now + (uint32_t)PROJ_EDIT_LEASE_MS; return PJ_OK;
}
int projEditRenew(uint32_t token, unsigned long now) { return auth(token, now); }
int projEditLock(uint32_t token)
{
    if (!s_editing) return PJ_NOT_EDITING; if (token == 0 || token != s_editTok) { badToken(s_nowHint); return PJ_BAD_TOKEN; }
    s_editing = false; s_editTok = 0; if (S.on) endSession(true); return PJ_OK;
}

// ── transferencia ──
static uint32_t nextVer() { ProjHdr a, p; int ra = projReadHeader(F_ACT, &a), rp = projReadHeader(F_PRV, &p); uint32_t v = 0; if (ra == PJ_OK && a.ver > v) v = a.ver; if (rp == PJ_OK && p.ver > v) v = p.ver; return v + 1; }
static bool spaceFor(uint32_t bytes)
{
    size_t tot = SPIFFS.totalBytes(), used = SPIFFS.usedBytes(); if (used > tot) return false;
    return (tot - used) >= (size_t)bytes + PROJ_HDR_MAX + PROJ_RESERVE_BYTES;
}
int projBegin(uint32_t token, const char* name, uint32_t len, uint32_t crc, uint32_t base, bool force, double ts, unsigned long now, uint32_t* sidOut, uint32_t* verOut)
{
    int a = auth(token, now); if (a != PJ_OK) return a;
    char nm[PROJ_NAME_MAX + 1]; sanitizeName(name, nm); if (!nm[0]) return PJ_BAD_ARGS;
    if (len == 0 || ts < 0 || ts > 9.0e15) return PJ_BAD_ARGS; if (len > PROJ_MAX_BYTES) return PJ_TOO_BIG;
    if (S.on) { if (!timeReached((uint32_t)now, S.lastMs + (uint32_t)PROJ_SESSION_IDLE_MS)) return PJ_BUSY; endSession(true); }   // una sola transferencia a la vez
    ProjHdr cur; int rc = projReadHeader(F_ACT, &cur);
    if (rc == PJ_OK && !force && base != cur.ver) return PJ_CONFLICT;                // alguien guardó otra versión: exige confirmar la sobrescritura
    if (!spaceFor(len)) return PJ_NO_SPACE;
    uint32_t ver = nextVer();
    if (SPIFFS.exists(F_TMP)) SPIFFS.remove(F_TMP);
    if (writeHeader(F_TMP, ver, len, crc, ts, nm) != PJ_OK) { SPIFFS.remove(F_TMP); return PJ_IO; }
    s_cb = (uint8_t*)malloc(PROJ_CHUNK_MAX); if (!s_cb) { SPIFFS.remove(F_TMP); return PJ_NO_SPACE; }
    memset(&S, 0, sizeof S); S.on = true; S.lastMs = (uint32_t)now; S.len = len; S.declCrc = crc; S.base = base; S.ver = ver; S.sid = rnd32(now); if (S.sid == 0) S.sid = 1;
    if (sidOut) *sidOut = S.sid; if (verOut) *verOut = ver; return PJ_OK;
}
int projChunkStart(uint32_t token, uint32_t sid, uint32_t seq, uint32_t crc, uint32_t declaredLen, unsigned long now)
{
    s_cbOpen = false; s_cbOver = false; s_cbN = 0;
    int a = auth(token, now); if (a != PJ_OK) return a;
    if (!S.on) return PJ_NO_SESSION; if (timeReached((uint32_t)now, S.lastMs + (uint32_t)PROJ_SESSION_IDLE_MS)) { endSession(true); return PJ_EXPIRED; }
    if (sid != S.sid) return PJ_NO_SESSION;
    if (declaredLen == 0 || declaredLen > PROJ_CHUNK_MAX) return PJ_TOO_BIG;
    if (S.haveLast && seq == S.nextSeq - 1) {                                         // reintento idempotente del último fragmento aceptado
        if (crc == S.lastChunkCrc && declaredLen == S.lastChunkLen) { S.lastMs = (uint32_t)now; return PJ_DUP; }
        return PJ_BAD_SEQ;
    }
    if (seq != S.nextSeq) return PJ_BAD_SEQ;
    if (S.written + declaredLen > S.len) return PJ_TOO_BIG;
    s_cbDecl = declaredLen; s_cbCrc = crc; s_cbSeq = seq; s_cbOpen = true; S.lastMs = (uint32_t)now; return PJ_OK;
}
void projChunkData(const uint8_t* d, size_t n)
{
    if (!s_cbOpen || !s_cb) return;
    if (s_cbN + n > s_cbDecl) { s_cbOver = true; return; }                           // más bytes que los declarados: se descartan (el End lo rechaza)
    memcpy(s_cb + s_cbN, d, n); s_cbN += (uint32_t)n;
}
void projChunkAbort() { s_cbOpen = false; s_cbN = 0; }
int projChunkEnd(unsigned long now, uint32_t* nextSeq)
{
    if (!s_cbOpen || !S.on) return PJ_NO_SESSION;
    s_cbOpen = false;
    if (s_cbOver || s_cbN != s_cbDecl) return PJ_INCOMPLETE;
    if (projCrc32(0, s_cb, s_cbN) != s_cbCrc) return PJ_BAD_CRC;
    size_t before = sizeOf(F_TMP); if (before == (size_t)-1) { endSession(false); return PJ_IO; }
    File f = SPIFFS.open(F_TMP, "a"); if (!f) return PJ_IO;
    size_t w = f.write(s_cb, s_cbN); f.close();
    if (w != s_cbN || sizeOf(F_TMP) != before + s_cbN) return PJ_IO;                  // escritura corta (también la silenciosa): el fragmento NO cuenta; el cliente puede reintentarlo
    S.crc = projCrc32(S.crc, s_cb, s_cbN); S.written += s_cbN; S.lastChunkCrc = s_cbCrc; S.lastChunkLen = s_cbN; S.haveLast = true; S.nextSeq = s_cbSeq + 1; S.lastMs = (uint32_t)now;
    if (nextSeq) *nextSeq = S.nextSeq; return PJ_OK;
}
int projCommit(uint32_t token, uint32_t sid, unsigned long now, uint32_t* verOut)
{
    int a = auth(token, now); if (a != PJ_OK) return a;
    if (!S.on || sid != S.sid) return PJ_NO_SESSION;
    if (S.written != S.len) return PJ_INCOMPLETE;
    if (S.crc != S.declCrc) { endSession(true); return PJ_HASH; }
    if (projVerify(F_TMP) != PJ_OK) { endSession(true); return PJ_HASH; }            // relee del medio: detecta escrituras cortas silenciosas
    uint32_t ver = S.ver; freeBuf(); int r = promoteTmp();
    S.on = false;
    if (r != PJ_OK) { if (SPIFFS.exists(F_TMP)) SPIFFS.remove(F_TMP); return PJ_IO; }
    if (verOut) *verOut = ver; return PJ_OK;
}
int projCancel(uint32_t token, uint32_t sid)
{
    if (!projWriteEnabled()) return PJ_DISABLED; if (token == 0 || token != s_editTok) { badToken(s_nowHint); return PJ_BAD_TOKEN; }
    if (!S.on || sid != S.sid) return PJ_NO_SESSION; endSession(true); return PJ_OK;
}
// Restaurar = copiar la versión anterior como una versión NUEVA (la numeración nunca retrocede) y confirmarla con el mismo protocolo.
int projRestorePrev(uint32_t token, uint32_t base, bool force, unsigned long now, uint32_t* verOut)
{
    int a = auth(token, now); if (a != PJ_OK) return a;
    if (S.on) return PJ_BUSY;
    ProjHdr p, cur; if (projReadHeader(F_PRV, &p) != PJ_OK || projVerify(F_PRV) != PJ_OK) return PJ_NO_PREV;
    int rc = projReadHeader(F_ACT, &cur); if (rc == PJ_OK && !force && base != cur.ver) return PJ_CONFLICT;
    if (!spaceFor(p.len)) return PJ_NO_SPACE;
    uint32_t ver = nextVer(); if (SPIFFS.exists(F_TMP)) SPIFFS.remove(F_TMP);
    if (writeHeader(F_TMP, ver, p.len, p.crc, p.ts, p.name) != PJ_OK) { SPIFFS.remove(F_TMP); return PJ_IO; }
    File in = SPIFFS.open(F_PRV, "r"); if (!in) { SPIFFS.remove(F_TMP); return PJ_IO; }
    for (uint32_t i = 0; i < p.hdrBytes; i++) in.read();
    uint8_t b[256]; uint32_t left = p.len; File out = SPIFFS.open(F_TMP, "a"); if (!out) { in.close(); SPIFFS.remove(F_TMP); return PJ_IO; }
    bool ok = true;
    while (left && ok) { size_t want = left < sizeof b ? left : sizeof b; size_t got = in.read(b, want); if (got == 0 || out.write(b, got) != got) ok = false; else left -= (uint32_t)got; }
    in.close(); out.close();
    if (!ok || projVerify(F_TMP) != PJ_OK) { SPIFFS.remove(F_TMP); return PJ_IO; }
    int r = promoteTmp(); if (r != PJ_OK) { if (SPIFFS.exists(F_TMP)) SPIFFS.remove(F_TMP); return PJ_IO; }
    if (verOut) *verOut = ver; return PJ_OK;
}

size_t projInfo(char* buf, size_t cap, unsigned long now)
{
    ProjHdr a, p; int ra = projReadHeader(F_ACT, &a), rp = projReadHeader(F_PRV, &p);
    size_t tot = SPIFFS.totalBytes(), used = SPIFFS.usedBytes();
    char as[120] = "null", ps[120] = "null";
    if (ra == PJ_OK) snprintf(as, sizeof as, "{\"ver\":%lu,\"len\":%lu,\"crc\":%lu,\"ts\":%.0f,\"name\":\"%s\"}", (unsigned long)a.ver, (unsigned long)a.len, (unsigned long)a.crc, a.ts, a.name);
    else if (ra == PJ_CORRUPT) strcpy(as, "{\"corrupt\":1}");
    if (rp == PJ_OK) snprintf(ps, sizeof ps, "{\"ver\":%lu,\"len\":%lu,\"crc\":%lu,\"ts\":%.0f,\"name\":\"%s\"}", (unsigned long)p.ver, (unsigned long)p.len, (unsigned long)p.crc, p.ts, p.name);
    else if (rp == PJ_CORRUPT) strcpy(ps, "{\"corrupt\":1}");
    int n = snprintf(buf, cap, "{\"ok\":1,\"enabled\":%d,\"editing\":%d,\"busy\":%d,\"active\":%s,\"prev\":%s,\"max\":%lu,\"chunk\":%d,\"free\":%lu,\"reserve\":%lu,\"idle_ms\":%lu,\"lease_ms\":%lu,\"pin\":%d,\"note\":\"%s\"}",
        projWriteEnabled() ? 1 : 0, projEditing(now) ? 1 : 0, S.on ? 1 : 0, as, ps, (unsigned long)PROJ_MAX_BYTES, PROJ_CHUNK_MAX,
        (unsigned long)(tot > used ? tot - used : 0), (unsigned long)PROJ_RESERVE_BYTES, (unsigned long)PROJ_SESSION_IDLE_MS, (unsigned long)PROJ_EDIT_LEASE_MS,
        SCADA_PROJ_PIN[0] ? 1 : 0, s_note);
    return (n > 0 && (size_t)n < cap) ? (size_t)n : 0;
}
