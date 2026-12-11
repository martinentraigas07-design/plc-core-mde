// plc_wifi.cpp — ver plc_wifi.h
#include <Arduino.h>
#include <SPIFFS.h>
#include <WiFi.h>
#include <ArduinoJson.h>
#include <string.h>
#include "plc_wifi.h"
#include "plc_store.h"

namespace {
uint8_t storedState = 0;   // 0 = íntegro o sin configuración · 1 = recuperada del respaldo · 2 = dañado (AP por defecto)
struct Cfg { uint8_t mode; char ssid[33]; char pass[65]; } C = { WM_AP, "", "" };
enum St { S_OFF, S_IDLE, S_CONNECTING, S_CONNECTED, S_WAIT };
St st = S_OFF; bool radio = false, apUp = false, applyPending = false, staOn = false;
unsigned long t0 = 0, since = 0, nextTry = 0, backoff = PLC_WIFI_RETRY_MIN_MS; unsigned attempts = 0; int lastStatus = 0;
const char* apSsid_ = "PLC_CORE_MDE"; const char* apPass_ = "12345678"; WifiRadioHook hook_ = nullptr;
const char* modeName(uint8_t m) { return m == WM_STA ? "sta" : (m == WM_APSTA ? "apsta" : "ap"); }
bool persist()   // registro recuperable (plc_store.h): la última configuración válida NO se borra hasta que la nueva esté completa y verificada
{
    StaticJsonDocument<256> d; d["v"] = 1; d["mode"] = modeName(C.mode); d["ssid"] = C.ssid; d["pass"] = C.pass;
    char js[PLC_STORE_MAX + 1]; size_t n = serializeJson(d, js, sizeof js - 1); if (n == 0 || n >= sizeof js - 1) return false;
    return storeSave("/wifi", js, n);
}
bool validSsid(const char* s) { if (!s) return false; size_t n = strlen(s); if (n < 1 || n > 32) return false; for (size_t i = 0; i < n; i++) if ((unsigned char)s[i] < 0x20 || s[i] == 0x7f) return false; return true; }
bool validPass(const char* p) { if (!p) return true; size_t n = strlen(p); if (n == 0) return true; return n >= 8 && n <= 63; }   // abierta o WPA2-PSK (8-63)
void apOn()
{
    WiFi.mode(staOn ? WIFI_AP_STA : WIFI_AP); WiFi.softAP(apSsid_, apPass_); apUp = true;
}
void staOff() { if (staOn) { WiFi.disconnect(false); staOn = false; } st = S_IDLE; }
void startAttempt(unsigned long now)
{
    if (!apUp) { staOn = true; apOn(); }                        // recuperabilidad: el AP está arriba durante el intento
    else { WiFi.mode(WIFI_AP_STA); staOn = true; }
    WiFi.setAutoReconnect(false); WiFi.begin(C.ssid, C.pass[0] ? C.pass : NULL);
    st = S_CONNECTING; t0 = now; attempts++;
}
}

void wifiMgrInit(const char* ap, const char* pass, WifiRadioHook hook)
{
    apSsid_ = ap; apPass_ = pass; hook_ = hook; C.mode = WM_AP; C.ssid[0] = 0; C.pass[0] = 0; st = S_OFF; radio = apUp = applyPending = staOn = false; backoff = PLC_WIFI_RETRY_MIN_MS; attempts = 0;
    storedState = 0;
    char buf[PLC_STORE_MAX + 1]; size_t bn = 0; int ss = storeLoad("/wifi", buf, sizeof buf, &bn);
    if (ss == STORE_NONE) return;                                                                        // nunca configurado ⇒ AP por defecto
    if (ss == STORE_DAMAGED) { storedState = 2; return; }                                                // ningún archivo íntegro ⇒ AP por defecto (el acceso NUNCA queda perdido); se informa
    if (ss == STORE_BACKUP) storedState = 1;                                                             // se recuperó la última configuración válida
    StaticJsonDocument<256> d; DeserializationError e = deserializeJson(d, buf); if (e) { storedState = 2; return; }
    const char* m = d["mode"] | "ap"; const char* s = d["ssid"] | ""; const char* p = d["pass"] | "";
    uint8_t mode = !strcmp(m, "sta") ? WM_STA : (!strcmp(m, "apsta") ? WM_APSTA : WM_AP);
    if (mode != WM_AP && !validSsid(s)) return;
    if (!validPass(p)) return;
    C.mode = mode; strncpy(C.ssid, s, 32); C.ssid[32] = 0; strncpy(C.pass, p, 64); C.pass[64] = 0;
}

int wifiCfgSet(const char* mode, const char* ssid, const char* pass, bool keepPass)
{
    uint8_t m; if (!mode) return WCFG_BAD_MODE; if (!strcmp(mode, "ap")) m = WM_AP; else if (!strcmp(mode, "sta")) m = WM_STA; else if (!strcmp(mode, "apsta")) m = WM_APSTA; else return WCFG_BAD_MODE;
    Cfg n = C; n.mode = m;
    if (m == WM_AP) { if (ssid && *ssid) { if (!validSsid(ssid)) return WCFG_BAD_SSID; strncpy(n.ssid, ssid, 32); n.ssid[32] = 0; } }   // en modo AP se puede dejar preconfigurada una red
    else { if (!validSsid(ssid)) return WCFG_BAD_SSID; strncpy(n.ssid, ssid, 32); n.ssid[32] = 0; }
    if (pass && *pass) { if (!validPass(pass)) return WCFG_BAD_PASS; strncpy(n.pass, pass, 64); n.pass[64] = 0; }
    else if (!keepPass || (ssid && strcmp(ssid, C.ssid) != 0)) { n.pass[0] = 0; }                     // red distinta ⇒ la contraseña anterior NO se arrastra
    Cfg old = C; C = n; if (!persist()) { C = old; return WCFG_IO; }
    applyPending = true; return WCFG_OK;
}

void wifiMgrTick(unsigned long now, bool wanted)
{
    if (applyPending) { applyPending = false; staOff(); backoff = PLC_WIFI_RETRY_MIN_MS; nextTry = now; attempts = 0; if (radio && !apUp) apOn(); }
    if (!wanted) {
        if (radio) { if (hook_) hook_(false); WiFi.disconnect(false); WiFi.softAPdisconnect(true); WiFi.mode(WIFI_OFF); radio = apUp = staOn = false; }
        st = S_OFF; return;
    }
    if (!radio) { staOn = false; apOn(); radio = true; st = S_IDLE; nextTry = now; if (hook_) hook_(true); }
    const bool wantSta = C.mode != WM_AP && C.ssid[0];
    if (!wantSta) { if (staOn) { staOff(); WiFi.mode(WIFI_AP); } if (!apUp) apOn(); st = S_IDLE; return; }
    switch (st) {
        case S_OFF: case S_IDLE: if ((long)(now - nextTry) >= 0) startAttempt(now); break;
        case S_CONNECTING: {
            lastStatus = (int)WiFi.status();
            if (lastStatus == WL_CONNECTED) { st = S_CONNECTED; since = now; backoff = PLC_WIFI_RETRY_MIN_MS; }
            else if ((now - t0) >= PLC_WIFI_CONNECT_TIMEOUT_MS) { WiFi.disconnect(false); st = S_WAIT; nextTry = now + backoff; backoff = backoff * 2 > PLC_WIFI_RETRY_MAX_MS ? PLC_WIFI_RETRY_MAX_MS : backoff * 2; }
        } break;
        case S_CONNECTED:
            if ((lastStatus = (int)WiFi.status()) != WL_CONNECTED) { st = S_WAIT; nextTry = now + PLC_WIFI_LOST_RETRY_MS; if (!apUp) apOn(); }   // se perdió la red ⇒ el AP vuelve YA
            else if (C.mode == WM_STA && apUp && (now - since) >= PLC_WIFI_AP_GRACE_MS) { WiFi.softAPdisconnect(false); WiFi.mode(WIFI_STA); apUp = false; }
            break;
        case S_WAIT: if ((long)(now - nextTry) >= 0) startAttempt(now); break;
    }
}
bool wifiRadioUp() { return radio; }
bool wifiApUp() { return apUp; }
const char* wifiCfgModeName() { return modeName(C.mode); }

size_t wifiStatusJson(char* buf, size_t cap, unsigned long now)
{
    const char* sn = st == S_CONNECTED ? "connected" : st == S_CONNECTING ? "connecting" : st == S_WAIT ? "retry" : st == S_OFF ? "off" : "idle";
    char ap[16], sta[16]; snprintf(ap, sizeof ap, "%s", apUp ? WiFi.softAPIP().toString().c_str() : "");
    snprintf(sta, sizeof sta, "%s", st == S_CONNECTED ? WiFi.localIP().toString().c_str() : "");
    long retry = st == S_WAIT ? (long)(nextTry - now) / 1000 : 0; if (retry < 0) retry = 0;
    // el SSID se escapa (comillas y barras) para que el JSON sea siempre válido
    char ss[70]; size_t k = 0; for (const char* p = C.ssid; *p && k < sizeof ss - 3; p++) { if (*p == '"' || *p == '\\') ss[k++] = '\\'; ss[k++] = (unsigned char)*p < 0x20 ? '?' : *p; } ss[k] = 0;
    int n = snprintf(buf, cap, "{\"on\":%d,\"mode\":\"%s\",\"ap\":{\"up\":%d,\"ssid\":\"%s\",\"ip\":\"%s\"},\"sta\":{\"configured\":%d,\"ssid\":\"%s\",\"has_pass\":%d,\"state\":\"%s\",\"ip\":\"%s\",\"rssi\":%d,\"attempts\":%u,\"retry_s\":%ld},\"store\":%d}",
        radio ? 1 : 0, modeName(C.mode), apUp ? 1 : 0, apSsid_, ap, C.ssid[0] ? 1 : 0, ss, C.pass[0] ? 1 : 0, sn, sta, st == S_CONNECTED ? (int)WiFi.RSSI() : 0, attempts, retry, (int)storedState);
    return (n > 0 && (size_t)n < cap) ? (size_t)n : 0;
}
