// plc_auth.cpp — ver plc_auth.h
#include <Arduino.h>
#include <SPIFFS.h>
#include "plc_store.h"
#include <esp_system.h>
#include <string.h>
#include <stdio.h>
#include "plc_auth.h"

// ───────────────────────── SHA-256 / HMAC / PBKDF2 (portables; sin mbedtls para poder probarlos en host) ─────────────────────────
namespace {
const uint32_t K[64] = {
 0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
 0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
 0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
 0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2 };
inline uint32_t ror(uint32_t x, int n) { return (x >> n) | (x << (32 - n)); }
struct Sha { uint32_t h[8]; uint8_t buf[64]; uint32_t blen; uint64_t total; };
void shaInit(Sha& s) { static const uint32_t I[8] = { 0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19 }; memcpy(s.h, I, sizeof I); s.blen = 0; s.total = 0; }
void shaBlock(Sha& s, const uint8_t* p)
{
    uint32_t w[64], a, b, c, d, e, f, g, h;
    for (int i = 0; i < 16; i++) w[i] = ((uint32_t)p[4*i] << 24) | ((uint32_t)p[4*i+1] << 16) | ((uint32_t)p[4*i+2] << 8) | p[4*i+3];
    for (int i = 16; i < 64; i++) { uint32_t s0 = ror(w[i-15], 7) ^ ror(w[i-15], 18) ^ (w[i-15] >> 3), s1 = ror(w[i-2], 17) ^ ror(w[i-2], 19) ^ (w[i-2] >> 10); w[i] = w[i-16] + s0 + w[i-7] + s1; }
    a = s.h[0]; b = s.h[1]; c = s.h[2]; d = s.h[3]; e = s.h[4]; f = s.h[5]; g = s.h[6]; h = s.h[7];
    for (int i = 0; i < 64; i++) {
        uint32_t S1 = ror(e, 6) ^ ror(e, 11) ^ ror(e, 25), ch = (e & f) ^ (~e & g), t1 = h + S1 + ch + K[i] + w[i];
        uint32_t S0 = ror(a, 2) ^ ror(a, 13) ^ ror(a, 22), mj = (a & b) ^ (a & c) ^ (b & c), t2 = S0 + mj;
        h = g; g = f; f = e; e = d + t1; d = c; c = b; b = a; a = t1 + t2;
    }
    s.h[0] += a; s.h[1] += b; s.h[2] += c; s.h[3] += d; s.h[4] += e; s.h[5] += f; s.h[6] += g; s.h[7] += h;
}
void shaUpdate(Sha& s, const uint8_t* d, size_t n)
{
    s.total += n;
    while (n) { size_t t = 64 - s.blen; if (t > n) t = n; memcpy(s.buf + s.blen, d, t); s.blen += (uint32_t)t; d += t; n -= t; if (s.blen == 64) { shaBlock(s, s.buf); s.blen = 0; } }
}
void shaFinal(Sha& s, uint8_t out[32])
{
    uint64_t bits = s.total * 8; uint8_t pad = 0x80; shaUpdate(s, &pad, 1); uint8_t z = 0; while (s.blen != 56) shaUpdate(s, &z, 1);
    uint8_t L[8]; for (int i = 0; i < 8; i++) L[i] = (uint8_t)(bits >> (56 - 8 * i)); shaUpdate(s, L, 8);
    for (int i = 0; i < 8; i++) { out[4*i] = (uint8_t)(s.h[i] >> 24); out[4*i+1] = (uint8_t)(s.h[i] >> 16); out[4*i+2] = (uint8_t)(s.h[i] >> 8); out[4*i+3] = (uint8_t)s.h[i]; }
}
}
void authSha256(const uint8_t* d, size_t n, uint8_t out[32]) { Sha s; shaInit(s); shaUpdate(s, d, n); shaFinal(s, out); }
void authHmacSha256(const uint8_t* key, size_t kn, const uint8_t* d, size_t n, uint8_t out[32])
{
    uint8_t k[64] = {0}, ip[64], op[64], in[32];
    if (kn > 64) authSha256(key, kn, k); else memcpy(k, key, kn);
    for (int i = 0; i < 64; i++) { ip[i] = k[i] ^ 0x36; op[i] = k[i] ^ 0x5c; }
    Sha s; shaInit(s); shaUpdate(s, ip, 64); shaUpdate(s, d, n); shaFinal(s, in);
    shaInit(s); shaUpdate(s, op, 64); shaUpdate(s, in, 32); shaFinal(s, out);
}
void authPbkdf2(const uint8_t* pw, size_t pn, const uint8_t* salt, size_t sn, uint32_t iter, uint8_t out[32])
{
    uint8_t blk[64 + 4]; if (sn > 64) sn = 64; memcpy(blk, salt, sn); blk[sn] = 0; blk[sn+1] = 0; blk[sn+2] = 0; blk[sn+3] = 1;   // bloque i = 1 (salida de 32 B)
    uint8_t u[32], t[32]; authHmacSha256(pw, pn, blk, sn + 4, u); memcpy(t, u, 32);
    for (uint32_t i = 1; i < iter; i++) { authHmacSha256(pw, pn, u, 32, u); for (int j = 0; j < 32; j++) t[j] ^= u[j]; }
    memcpy(out, t, 32);
}

// ───────────────────────── estado ─────────────────────────
namespace {
struct Sess { bool used; char tok[AUTH_TOKEN_LEN + 1]; unsigned long start, last; };
Sess S[AUTH_MAX_SESSIONS];
uint8_t g_salt[16], g_hash[32]; bool g_have = false;       // g_have=false ⇒ PLC NUNCA configurado (contraseña de fábrica solo para la configuración inicial)
bool g_damaged = false;                                    // E10-RC2: hubo configuración previa pero NINGÚN archivo es válido ⇒ NO se acepta la contraseña de fábrica
volatile bool g_recReq = false;                            // petición de recuperación local (SW1 largo), la atiende loopTask
uint32_t g_iter = AUTH_PBKDF2_ITER;
uint8_t g_fails = 0; uint8_t g_lockMul = 1; unsigned long g_lockUntil = 0; bool g_locked = false;
const char HEXD[] = "0123456789abcdef";
void toHex(const uint8_t* d, size_t n, char* o) { for (size_t i = 0; i < n; i++) { o[2*i] = HEXD[d[i] >> 4]; o[2*i+1] = HEXD[d[i] & 15]; } o[2*n] = 0; }
bool fromHex(const char* h, uint8_t* o, size_t n) { for (size_t i = 0; i < n; i++) { int v = 0; for (int k = 0; k < 2; k++) { char c = h[2*i+k]; int x = c >= '0' && c <= '9' ? c - '0' : (c >= 'a' && c <= 'f' ? c - 'a' + 10 : -1); if (x < 0) return false; v = v * 16 + x; } o[i] = (uint8_t)v; } return true; }
bool ctEq(const uint8_t* a, const uint8_t* b, size_t n) { uint8_t d = 0; for (size_t i = 0; i < n; i++) d |= a[i] ^ b[i]; return d == 0; }
bool ctEqStr(const char* a, const char* b) { size_t la = strlen(a), lb = strlen(b); uint8_t d = (uint8_t)(la ^ lb); for (size_t i = 0; i < la && i < lb; i++) d |= (uint8_t)(a[i] ^ b[i]); return d == 0; }
bool passOk(const char* p) { if (!p) return false; size_t n = strlen(p); return n >= AUTH_PASS_MIN && n <= AUTH_PASS_MAX; }
bool verify(const char* pw)                                   // comprueba la contraseña actual (tiempo constante respecto del contenido)
{
    if (!pw) return false;
    size_t n = strlen(pw); if (n > AUTH_PASS_MAX) return false;
    if (g_damaged) return false;                              // sin verificador íntegro no hay contraseña válida (ni la de fábrica)
    if (!g_have) return ctEqStr(pw, PLC_AUTH_DEFAULT_PASS);
    uint8_t h[32]; authPbkdf2((const uint8_t*)pw, n, g_salt, 16, g_iter, h); return ctEq(h, g_hash, 32);
}
bool persist()                                                // registro recuperable (activo + respaldo + CRC, ver plc_store.h); sin la contraseña
{
    char sh[33], hh[65]; toHex(g_salt, 16, sh); toHex(g_hash, 32, hh);
    char js[200]; int n = snprintf(js, sizeof js, "{\"v\":1,\"it\":%lu,\"salt\":\"%s\",\"h\":\"%s\"}", (unsigned long)g_iter, sh, hh); if (n <= 0 || n >= (int)sizeof js) return false;
    return storeSave("/auth", js, (size_t)n);
}
void randBytes(uint8_t* o, size_t n) { for (size_t i = 0; i < n; i += 4) { uint32_t r = esp_random(); for (size_t k = 0; k < 4 && i + k < n; k++) o[i+k] = (uint8_t)(r >> (8 * k)); } }
Sess* open(unsigned long now, char* tokOut)
{
    int slot = -1; unsigned long oldest = 0;
    for (int i = 0; i < AUTH_MAX_SESSIONS; i++) { if (!S[i].used) { slot = i; break; } unsigned long age = now - S[i].last; if (slot < 0 || age > oldest) { slot = i; oldest = age; } }   // llena: reemplaza la MÁS inactiva
    uint8_t r[16]; randBytes(r, 16); S[slot].used = true; toHex(r, 16, S[slot].tok); S[slot].start = S[slot].last = now; strcpy(tokOut, S[slot].tok); return &S[slot];
}
bool lockedNow(unsigned long now, unsigned long* left)
{
    if (!g_locked) return false;
    unsigned long rem = g_lockUntil - now; if ((long)rem <= 0) { g_locked = false; g_fails = 0; return false; } if (left) *left = rem; return true;
}
void failed(unsigned long now)
{
    if (++g_fails >= AUTH_MAX_FAILS) { g_locked = true; g_lockUntil = now + AUTH_LOCK_MS * g_lockMul; if (g_lockMul < 8) g_lockMul = (uint8_t)(g_lockMul * 2); g_fails = 0; }
}
}

const char* authResName(int r) { static const char* n[] = { "ok", "bad_password", "locked", "bad_args", "io", "no_session", "auth_damaged" }; return (r >= 0 && r <= AUTH_DAMAGED) ? n[r] : "?"; }

void authInit()
{
    memset(S, 0, sizeof S); g_have = false; g_damaged = false; g_recReq = false; g_fails = 0; g_lockMul = 1; g_locked = false; g_iter = AUTH_PBKDF2_ITER;
    char b[PLC_STORE_MAX + 1]; size_t n = 0; int st = storeLoad("/auth", b, sizeof b, &n);
    if (st == STORE_NONE) return;                                 // PLC nuevo, nunca configurado: contraseña de fábrica solo para la configuración inicial
    if (st == STORE_DAMAGED) { g_damaged = true; return; }        // existió configuración y no se puede leer: NO se vuelve a la contraseña de fábrica
    const char* p = strstr(b, "\"it\":"); const char* s = strstr(b, "\"salt\":\""); const char* h = strstr(b, "\"h\":\"");
    unsigned long it = p ? strtoul(p + 5, NULL, 10) : 0; uint8_t salt[16], hash[32];
    if (!p || !s || !h || it < 100 || it > 100000 || !fromHex(s + 8, salt, 16) || !fromHex(h + 5, hash, 32)) { g_damaged = true; return; }
    memcpy(g_salt, salt, 16); memcpy(g_hash, hash, 32); g_iter = (uint32_t)it; g_have = true;
}
bool authDamaged() { return g_damaged; }
// Recuperación LOCAL y controlada: SOLO con la configuración dañada y SOLO por una acción física (SW1 sostenido ≥ 10 s, ver ledTask). Borra el registro dañado y
// devuelve al estado «PLC nuevo» (contraseña de fábrica, con aviso permanente hasta cambiarla). No existe ninguna ruta HTTP para esto.
void authRecoveryRequest() { g_recReq = true; }
bool authRecoveryService()
{
    if (!g_recReq) return false;
    g_recReq = false;
    if (!g_damaged) return false;                                 // con configuración íntegra no hay restablecimiento por botón
    storeRemoveAll("/auth"); authLogoutAll(); g_damaged = false; g_have = false; g_fails = 0; g_lockMul = 1; g_locked = false;
    return true;
}
bool authIsDefault() { return !g_have && !g_damaged; }

int authLogin(const char* pw, unsigned long now, char* tokOut, unsigned long* retryMs)
{
    if (retryMs) *retryMs = 0;
    if (tokOut) tokOut[0] = 0;
    if (g_damaged) return AUTH_DAMAGED;                           // sin verificador íntegro nadie entra a Ingeniería (HMI/Monitor operativos siguen disponibles)
    unsigned long left = 0; if (lockedNow(now, &left)) { if (retryMs) *retryMs = left; return AUTH_LOCKED; }
    if (!pw || strlen(pw) > AUTH_PASS_MAX) { failed(now); return AUTH_BAD_PASS; }
    if (!verify(pw)) { failed(now); unsigned long l2 = 0; if (lockedNow(now, &l2) && retryMs) *retryMs = l2; return AUTH_BAD_PASS; }
    g_fails = 0; g_lockMul = 1; if (tokOut) open(now, tokOut); return AUTH_OK;
}
bool authValid(const char* tok, unsigned long now)
{
    if (!tok || strlen(tok) != AUTH_TOKEN_LEN) return false;
    for (int i = 0; i < AUTH_MAX_SESSIONS; i++) {
        if (!S[i].used) continue;
        if ((now - S[i].last) > AUTH_IDLE_MS || (now - S[i].start) > AUTH_ABS_MS) { S[i].used = false; continue; }   // caducada
        if (ctEqStr(tok, S[i].tok)) { S[i].last = now; return true; }
    }
    return false;
}
void authLogout(const char* tok) { if (!tok) return; for (int i = 0; i < AUTH_MAX_SESSIONS; i++) if (S[i].used && ctEqStr(tok, S[i].tok)) S[i].used = false; }
void authLogoutAll() { memset(S, 0, sizeof S); }
int authSessions(unsigned long now) { int n = 0; for (int i = 0; i < AUTH_MAX_SESSIONS; i++) if (S[i].used && (now - S[i].last) <= AUTH_IDLE_MS && (now - S[i].start) <= AUTH_ABS_MS) n++; return n; }
unsigned long authLockLeft(unsigned long now) { unsigned long l = 0; return lockedNow(now, &l) ? l : 0; }

int authChangePassword(const char* cur, const char* neu, unsigned long now, char* tokOut, unsigned long* retryMs)
{
    if (retryMs) *retryMs = 0;
    if (tokOut) tokOut[0] = 0;
    if (g_damaged) return AUTH_DAMAGED;
    if (!passOk(neu)) return AUTH_BAD_ARGS;
    unsigned long left = 0; if (lockedNow(now, &left)) { if (retryMs) *retryMs = left; return AUTH_LOCKED; }
    if (!cur || !verify(cur)) { failed(now); return AUTH_BAD_PASS; }
    // se calcula el verificador nuevo y se persiste ANTES de cambiar el estado: si falla la escritura, la contraseña anterior sigue vigente
    uint8_t salt[16], hash[32]; randBytes(salt, 16); authPbkdf2((const uint8_t*)neu, strlen(neu), salt, 16, AUTH_PBKDF2_ITER, hash);
    uint8_t os[16], oh[32]; uint32_t oi = g_iter; bool ob = g_have; memcpy(os, g_salt, 16); memcpy(oh, g_hash, 32);
    memcpy(g_salt, salt, 16); memcpy(g_hash, hash, 32); g_iter = AUTH_PBKDF2_ITER; g_have = true;
    if (!persist()) { memcpy(g_salt, os, 16); memcpy(g_hash, oh, 32); g_iter = oi; g_have = ob; return AUTH_IO; }
    g_fails = 0; g_lockMul = 1; authLogoutAll();           // el cambio invalida TODAS las sesiones (también las de otros navegadores)
    if (tokOut) open(now, tokOut);
    return AUTH_OK;
}
