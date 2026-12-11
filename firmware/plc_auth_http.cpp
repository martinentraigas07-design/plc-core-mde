// plc_auth_http.cpp — ver plc_auth_http.h
#include <Arduino.h>
#include <WebServer.h>
#include <ArduinoJson.h>
#include "plc_auth_http.h"
#include "plc_auth.h"
#include <string.h>

const char* const AUTH_HTTP_HEADERS[AUTH_HTTP_HEADERS_N] = { "Cookie", "X-PLC-Session", "X-PLC-Action" };

namespace {
void send(WebServer& s, int code, const char* json) { s.sendHeader("Cache-Control", "no-store"); s.send(code, "application/json", json); }
// extrae el token (32 hex) de la cabecera Cookie o de X-PLC-Session. Devuelve false si no hay.
bool tokenOf(WebServer& s, char* out)
{
    out[0] = 0;
    if (s.hasHeader("X-PLC-Session")) { String v = s.header("X-PLC-Session"); if (v.length() == AUTH_TOKEN_LEN) { strcpy(out, v.c_str()); return true; } }
    if (s.hasHeader("Cookie")) {
        String c = s.header("Cookie"); int i = 0;
        while (i < (int)c.length()) {
            int e = c.indexOf(';', i); if (e < 0) e = c.length(); String kv = c.substring(i, e); kv.trim();
            if (kv.startsWith("plc_sid=")) { String v = kv.substring(8); if (v.length() == AUTH_TOKEN_LEN) { strcpy(out, v.c_str()); return true; } return false; }
            i = e + 1;
        }
    }
    return false;
}
bool actionOk(WebServer& s) { return s.header("X-PLC-Action") == "1"; }
bool postOk(WebServer& s) { return s.method() == HTTP_POST && actionOk(s); }   // E10-RC2: el método HTTP previsto es obligatorio; la cabecera sola no basta
void setCookie(WebServer& s, const char* tok) { char b[96]; snprintf(b, sizeof b, "plc_sid=%s; Path=/; HttpOnly; SameSite=Strict", tok); s.sendHeader("Set-Cookie", b); }
void clearCookie(WebServer& s) { s.sendHeader("Set-Cookie", "plc_sid=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0"); }

// POST con cuerpo JSON pequeño: {"pw":"…"} / {"cur":"…","new":"…"}
bool body(WebServer& s, JsonDocument& d)
{
    const String& b = s.arg("plain"); if (b.length() == 0 || b.length() > 220) return false;
    return deserializeJson(d, b.c_str()) == DeserializationError::Ok;
}
}

extern WebServer server;

static void hLogin()
{
    WebServer& s = server;
    if (!postOk(s)) { s.sendHeader("Allow", "POST"); send(s, 405, "{\"ok\":0,\"res\":\"usar POST con X-PLC-Action: 1\"}"); return; }
    StaticJsonDocument<256> d; if (!body(s, d) || !d["pw"].is<const char*>()) { send(s, 400, "{\"ok\":0,\"res\":\"bad_args\"}"); return; }
    char tok[AUTH_TOKEN_LEN + 1]; unsigned long retry = 0;
    int r = authLogin(d["pw"].as<const char*>(), millis(), tok, &retry);
    if (r == AUTH_OK) { setCookie(s, tok); char o[64]; snprintf(o, sizeof o, "{\"ok\":1,\"res\":\"ok\",\"default\":%d}", authIsDefault() ? 1 : 0); send(s, 200, o); return; }
    char o[96]; snprintf(o, sizeof o, "{\"ok\":0,\"res\":\"%s\",\"retry_ms\":%lu}", authResName(r), retry);
    if (r == AUTH_LOCKED) { char ra[24]; snprintf(ra, sizeof ra, "%lu", (retry + 999) / 1000); s.sendHeader("Retry-After", ra); send(s, 429, o); }
    else send(s, r == AUTH_DAMAGED ? 423 : 401, o);   // 423 Locked: configuración dañada (recuperación local)
}
static void hLogout()
{
    WebServer& s = server;
    if (!postOk(s)) { s.sendHeader("Allow", "POST"); send(s, 405, "{\"ok\":0,\"res\":\"usar POST con X-PLC-Action: 1\"}"); return; }
    char tok[AUTH_TOKEN_LEN + 1]; if (tokenOf(s, tok)) authLogout(tok);
    clearCookie(s); send(s, 200, "{\"ok\":1,\"res\":\"ok\"}");
}
static void hPasswd()
{
    WebServer& s = server;
    if (!authRequire(s, true)) return;
    StaticJsonDocument<256> d; if (!body(s, d) || !d["cur"].is<const char*>() || !d["new"].is<const char*>()) { send(s, 400, "{\"ok\":0,\"res\":\"bad_args\"}"); return; }
    char tok[AUTH_TOKEN_LEN + 1]; unsigned long retry = 0;
    int r = authChangePassword(d["cur"].as<const char*>(), d["new"].as<const char*>(), millis(), tok, &retry);
    if (r == AUTH_OK) { setCookie(s, tok); send(s, 200, "{\"ok\":1,\"res\":\"ok\",\"sessions_closed\":1}"); return; }
    char o[96]; snprintf(o, sizeof o, "{\"ok\":0,\"res\":\"%s\",\"retry_ms\":%lu}", authResName(r), retry);
    send(s, r == AUTH_LOCKED ? 429 : (r == AUTH_BAD_ARGS ? 400 : (r == AUTH_IO ? 500 : (r == AUTH_DAMAGED ? 423 : 401))), o);
}
static void hStatus()
{
    WebServer& s = server; unsigned long now = millis(); bool ok = authSessionOk(s, now);
    char o[160];
    // «default» (contraseña de desarrollo sin cambiar) solo se informa a quien ya tiene sesión
    snprintf(o, sizeof o, "{\"auth\":1,\"role\":\"%s\",\"locked_ms\":%lu,\"damaged\":%d%s}", ok ? "eng" : "hmi", authLockLeft(now), authDamaged() ? 1 : 0, ok ? (authIsDefault() ? ",\"default\":1" : ",\"default\":0") : "");
    send(s, 200, o);
}

bool authSessionOk(WebServer& s, unsigned long now) { char tok[AUTH_TOKEN_LEN + 1]; return tokenOf(s, tok) && authValid(tok, now); }

bool authRequire(WebServer& s, bool needAction)
{
    if (!authSessionOk(s, millis())) { send(s, 401, "{\"ok\":0,\"res\":\"auth_required\"}"); return false; }
    if (needAction && !postOk(s)) { s.sendHeader("Allow", "POST"); send(s, 405, "{\"ok\":0,\"res\":\"usar POST con X-PLC-Action: 1\"}"); return false; }
    return true;
}

void authHttpRegister(WebServer& s)
{
    s.on("/api/auth/login",  HTTP_ANY, hLogin);
    s.on("/api/auth/logout", HTTP_ANY, hLogout);
    s.on("/api/auth/passwd", HTTP_ANY, hPasswd);
    s.on("/api/auth/status", HTTP_GET, hStatus);
}
