// host_wifi.cpp — WiFiClient/WiFiServer/WiFiClass de host. Las CLASES son las cabeceras REALES de Arduino-ESP32 2.0.17
// (WiFiClient.h, WiFiServer.h); aquí solo se implementan sus métodos sobre buffers en memoria. El WebServer es el REAL.
#include <Arduino.h>
#include "WiFi.h"
#include "hostino.h"
#include <deque>
#include <memory>
using namespace hostino;
struct WiFiClientSocketHandle { std::string rx; size_t pos = 0; std::string tx; bool open = true; int fd = 3; };
static long g_txLimit = -1;     // E9.2-B: si >= 0, el cliente "se desconecta" tras recibir ese número de bytes (transmisión interrumpida)
class WiFiClientRxBuffer {};
namespace hostino { bool wifiApUp = false; int wifiMode = WIFI_MODE_NULL; }
static std::deque<std::shared_ptr<WiFiClientSocketHandle>> g_pending;
static std::shared_ptr<WiFiClientSocketHandle> g_last;
static bool g_listening = false;
WiFiClient::WiFiClient() : next(nullptr), _connected(false), _timeout(5000) {}
WiFiClient::WiFiClient(int) : next(nullptr), _connected(false), _timeout(5000) {}
WiFiClient::~WiFiClient() {}
int WiFiClient::connect(IPAddress, uint16_t) { return 0; }
int WiFiClient::connect(IPAddress, uint16_t, int32_t) { return 0; }
int WiFiClient::connect(const char*, uint16_t) { return 0; }
int WiFiClient::connect(const char*, uint16_t, int32_t) { return 0; }
size_t WiFiClient::write(uint8_t d) { return write(&d, 1); }
size_t WiFiClient::write(const uint8_t* b, size_t n) {
    if (!clientSocketHandle || !clientSocketHandle->open) return 0;
    if (g_txLimit >= 0) { long room = g_txLimit - (long)clientSocketHandle->tx.size(); if (room < (long)n) { if (room > 0) clientSocketHandle->tx.append((const char*)b, (size_t)room); clientSocketHandle->open = false; _connected = false; return room > 0 ? (size_t)room : 0; } }
    clientSocketHandle->tx.append((const char*)b, n); return n; }
size_t WiFiClient::write_P(PGM_P b, size_t n) { return write((const uint8_t*)b, n); }
size_t WiFiClient::write(Stream& s) { size_t k = 0; int c; while ((c = s.read()) >= 0) { uint8_t b = (uint8_t)c; k += write(&b, 1); } return k; }
int WiFiClient::available() { if (!clientSocketHandle) return 0; return (int)(clientSocketHandle->rx.size() - clientSocketHandle->pos); }
// Stream::timedRead() sondea read() mientras corre el reloj real; en el host el reloj es virtual y estaría congelado => se avanza 1 ms por sondeo vacío (equivale al paso del tiempo real).
int WiFiClient::read() { uint8_t c; if (read(&c, 1) == 1) return c; hostino::clockAdvance(1); return -1; }
int WiFiClient::read(uint8_t* b, size_t n) { if (!clientSocketHandle) return -1; auto& h = *clientSocketHandle; size_t k = 0; while (k < n && h.pos < h.rx.size()) b[k++] = (uint8_t)h.rx[h.pos++]; return k ? (int)k : -1; }
int WiFiClient::peek() { if (!clientSocketHandle) return -1; auto& h = *clientSocketHandle; return h.pos < h.rx.size() ? (uint8_t)h.rx[h.pos] : -1; }
void WiFiClient::flush() {}
void WiFiClient::stop() { if (clientSocketHandle) clientSocketHandle->open = false; _connected = false; }
uint8_t WiFiClient::connected() { return clientSocketHandle && (clientSocketHandle->open || available() > 0); }
WiFiClient& WiFiClient::operator=(const WiFiClient& o) { clientSocketHandle = o.clientSocketHandle; _rxBuffer = o._rxBuffer; _connected = o._connected; _timeout = o._timeout; return *this; }
bool WiFiClient::operator==(const WiFiClient& o) { return clientSocketHandle == o.clientSocketHandle; }
int WiFiClient::fd() const { return clientSocketHandle ? clientSocketHandle->fd : -1; }
int WiFiClient::setSocketOption(int, char*, size_t) { return 0; }
int WiFiClient::setSocketOption(int, int, const void*, size_t) { return 0; }
int WiFiClient::setOption(int, int*) { return 0; }
int WiFiClient::getOption(int, int*) { return 0; }
int WiFiClient::setTimeout(uint32_t seconds) { _timeout = (int)seconds * 1000; return 0; }
int WiFiClient::setNoDelay(bool) { return 0; }
bool WiFiClient::getNoDelay() { return false; }
IPAddress WiFiClient::remoteIP() const { return IPAddress(192, 168, 4, 2); }
IPAddress WiFiClient::remoteIP(int) const { return IPAddress(192, 168, 4, 2); }
uint16_t WiFiClient::remotePort() const { return 40000; }
uint16_t WiFiClient::remotePort(int) const { return 40000; }
IPAddress WiFiClient::localIP() const { return IPAddress(192, 168, 4, 1); }
IPAddress WiFiClient::localIP(int) const { return IPAddress(192, 168, 4, 1); }
uint16_t WiFiClient::localPort() const { return 80; }
uint16_t WiFiClient::localPort(int) const { return 80; }
// ---- WiFiServer ----
// WiFiClient::clientSocketHandle es protected; se accede mediante un puntero a miembro de una clase derivada (no se modifica la cabecera real).
struct HostClientAccess : WiFiClient {
    static std::shared_ptr<WiFiClientSocketHandle>& handle(WiFiClient& c) { return c.*(&HostClientAccess::clientSocketHandle); }
    static bool& connectedFlag(WiFiClient& c) { return c.*(&HostClientAccess::_connected); }
};
WiFiClient WiFiServer::available() {
    WiFiClient c; if (!g_listening || g_pending.empty()) return c;
    auto h = g_pending.front(); g_pending.pop_front(); g_last = h;
    HostClientAccess::handle(c) = h; HostClientAccess::connectedFlag(c) = true; return c;
}
void WiFiServer::begin(uint16_t) { g_listening = true; _listening = true; }
void WiFiServer::begin(uint16_t, int) { g_listening = true; _listening = true; }
void WiFiServer::setNoDelay(bool) {}
bool WiFiServer::getNoDelay() { return false; }
bool WiFiServer::hasClient() { return g_listening && !g_pending.empty(); }
size_t WiFiServer::write(const uint8_t*, size_t) { return 0; }
void WiFiServer::end() { g_listening = false; _listening = false; }
void WiFiServer::close() { g_listening = false; _listening = false; }
void WiFiServer::stop() { end(); }
int WiFiServer::setTimeout(uint32_t) { return 0; }
void WiFiServer::stopAll() {}
// ---- WiFiClass ----
WiFiClass WiFi;
bool WiFiClass::mode(wifi_mode_t m) { wifiMode = m; if (m == WIFI_MODE_NULL) wifiApUp = false; return true; }
bool WiFiClass::softAP(const char* ssid, const char* pass, int, int, int, bool) {
    if (wifiMode != WIFI_MODE_AP && wifiMode != WIFI_MODE_APSTA) return false;       // el ESP32 exige modo AP antes de softAP
    if (!ssid || !*ssid || strlen(ssid) > 32) return false;
    if (pass && *pass && strlen(pass) < 8) return false;                              // WPA2 exige >= 8 caracteres
    wifiApUp = true; return true;
}
bool WiFiClass::softAPdisconnect(bool off) { wifiApUp = false; if (off) wifiMode = WIFI_MODE_NULL; return true; }
IPAddress WiFiClass::softAPIP() { return wifiApUp ? IPAddress(192, 168, 4, 1) : IPAddress(); }
// ---- STA (E10-S2) ----
// Modelo de red: una red visible con SSID y contraseña (hostino::staSetNetwork). begin() solo registra el objetivo; status() devuelve
// WL_CONNECTED únicamente si el modo incluye STA, la red existe, la contraseña coincide y no se ha «caído» (staNetworkDown).
namespace hostino { std::string staNetSsid, staNetPass; bool staNetUp = false; std::string staTgtSsid, staTgtPass; bool staBegun = false; int staBeginCalls = 0; }
wl_status_t WiFiClass::begin(const char* ssid, const char* pass, int32_t, const uint8_t*, bool) {
    if (wifiMode != WIFI_MODE_STA && wifiMode != WIFI_MODE_APSTA) return WL_NO_SHIELD;          // el ESP32 exige modo STA para begin()
    hostino::staTgtSsid = ssid ? ssid : ""; hostino::staTgtPass = pass ? pass : ""; hostino::staBegun = true; hostino::staBeginCalls++; return WL_DISCONNECTED;
}
bool WiFiClass::disconnect(bool off, bool) { hostino::staBegun = false; if (off) { if (wifiMode == WIFI_MODE_APSTA) wifiMode = WIFI_MODE_AP; else if (wifiMode == WIFI_MODE_STA) wifiMode = WIFI_MODE_NULL; } return true; }
bool WiFiClass::setAutoReconnect(bool) { return true; }
wl_status_t WiFiClass::status() {
    using namespace hostino;
    if (wifiMode != WIFI_MODE_STA && wifiMode != WIFI_MODE_APSTA) return WL_NO_SHIELD;
    if (!staBegun) return WL_DISCONNECTED;
    if (!staNetUp || staNetSsid != staTgtSsid) return WL_NO_SSID_AVAIL;
    if (staNetPass != staTgtPass) return WL_CONNECT_FAILED;
    return WL_CONNECTED;
}
IPAddress WiFiClass::localIP() { return status() == WL_CONNECTED ? IPAddress(192, 168, 1, 77) : IPAddress(); }
int8_t WiFiClass::RSSI() { return status() == WL_CONNECTED ? -55 : 0; }
void hostino::staSetNetwork(const std::string& ssid, const std::string& pass, bool up) { staNetSsid = ssid; staNetPass = pass; staNetUp = up; }
// ---- API de prueba ----
void hostino::netSetTxLimit(long n) { g_txLimit = n; }
void hostino::netReset() { staNetSsid.clear(); staNetPass.clear(); staNetUp = false; staBegun = false; staBeginCalls = 0; g_txLimit = -1; g_pending.clear(); g_last.reset(); g_listening = false; wifiApUp = false; wifiMode = WIFI_MODE_NULL; }
void hostino::netPush(const std::string& raw, bool keepOpen) { auto h = std::make_shared<WiFiClientSocketHandle>(); h->rx = raw; (void)keepOpen; g_pending.push_back(h); }
HttpResp hostino::parseResponse(const std::string& raw) {
    HttpResp r; r.raw = raw; size_t e = raw.find("\r\n\r\n"); if (e == std::string::npos) return r;
    std::string head = raw.substr(0, e); r.body = raw.substr(e + 4);
    size_t l = head.find("\r\n"); r.statusLine = head.substr(0, l); r.headers = l == std::string::npos ? "" : head.substr(l + 2);
    if (r.statusLine.size() > 12) r.status = atoi(r.statusLine.c_str() + 9);
    std::string lh = r.headers; for (auto& c : lh) c = (char)tolower((unsigned char)c);
    r.chunked = lh.find("transfer-encoding: chunked") != std::string::npos;
    if (r.chunked) { std::string out, in = r.body; size_t p = 0; bool ok = false;
        while (true) { size_t q = in.find("\r\n", p); if (q == std::string::npos) break; unsigned long n = strtoul(in.substr(p, q - p).c_str(), nullptr, 16); p = q + 2;
            if (n == 0) { ok = true; break; } if (p + n > in.size()) break; out += in.substr(p, n); p += n + 2; }
        r.body = out; r.complete = ok;
    } else r.complete = true;
    return r;
}
HttpResp hostino::netLast() { return g_last ? parseResponse(g_last->tx) : HttpResp(); }
