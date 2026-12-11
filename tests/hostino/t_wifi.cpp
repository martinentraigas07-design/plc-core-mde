// E10-S2 (G) — Gestor WiFi AP / STA / AP+STA con el firmware REAL y un modelo de red simulado (hostino::staSetNetwork).
// Verifica: AP por defecto, configuración protegida, persistencia, conexión STA, credenciales erróneas, red fuera de alcance, retorno al AP,
// reintentos acotados, apagado/encendido, continuidad del runtime y que ningún archivo de credenciales se sirve por HTTP.
// NO es validación con un router/ESP32 real.
#include "hostino.h"
#include "PLC_CORE_MDE.ino.cpp"
#include "auth_helper.h"
#include <cstdio>
#include <cstring>
static int pass = 0, fail = 0;
#define CHECK(n, c) do { if (c) pass++; else { fail++; printf("  FALLA: %s (línea %d)\n", n, __LINE__); } } while (0)
using hostino::HttpResp;
static long g_scans = 0;
static HttpResp rq(const std::string& m, const std::string& path, const std::string& body = "", const std::string& extra = "", bool auth = true) {
    std::string r = m + " " + path + " HTTP/1.1\r\nHost: plc\r\n" + extra;
    if (m == "POST" || !body.empty()) r += "Content-Type: application/json\r\nContent-Length: " + std::to_string(body.size()) + "\r\n";
    r += "\r\n" + body; hostino::netPush(auth ? authInj(r) : r);
    for (int i = 0; i < 40; i++) { hostino::clockAdvance(1); server.handleClient(); }
    return hostino::netLast();
}
static const std::string ACT = "X-PLC-Action: 1\r\n";
static bool has(const std::string& s, const char* k) { return s.find(k) != std::string::npos; }
// «loop()» sin Modbus: el gestor WiFi, el servidor y el runtime avanzan juntos; ms de reloj virtual
static void run(unsigned long ms) { for (unsigned long t = 0; t < ms; t += 50) { hostino::clockAdvance(50); wifiSync(); server.handleClient(); if (t % 100 == 0) { plcScan(); g_scans++; } } }
static void boot() { hostino::netReset(); hostino::pinsReset(); g_ahCk.clear(); hostino::fsMount("/tmp/hostino_fs_wifi"); hostino::fsRemoveAll(); hostino::clockSet(100000); setup(); run(500); }
static void reboot() { hostino::netReset(); g_ahCk.clear(); hostino::pinsReset(); setup(); run(500); }
static std::string st() { return rq("GET", "/api/wifi/status", "", "", false).body; }
static bool cfg(const char* mode, const char* ssid, const char* pw, int* code = nullptr, bool keep = false) {
    std::string b = std::string("{\"mode\":\"") + mode + "\",\"ssid\":\"" + ssid + "\",\"pass\":\"" + pw + "\"" + (keep ? ",\"keep_pass\":true" : "") + "}";
    HttpResp r = rq("POST", "/api/wifi/config", b, ACT); if (code) *code = r.status; return r.status == 200; }
int main() {
    boot();
    // ── arranque: AP, como siempre ──
    CHECK("arranque: modo ap, radio y AP arriba, servidor atendiendo", wifiRadioUp() && wifiApUp() && hostino::wifiApUp && has(st(), "\"mode\":\"ap\"") && has(st(), "\"ip\":\"192.168.4.1\""));
    CHECK("estado AP sin STA configurada", has(st(), "\"configured\":0"));
    // ── protegido ──
    CHECK("configurar WiFi sin sesión ⇒ 401", rq("POST", "/api/wifi/config", "{\"mode\":\"sta\",\"ssid\":\"X\",\"pass\":\"12345678\"}", ACT, false).status == 401);
    CHECK("  y no cambió nada", has(st(), "\"mode\":\"ap\"") && !hostino::fsExists("wifi.json"));
    CHECK("configurar con sesión pero sin X-PLC-Action ⇒ 405", rq("POST", "/api/wifi/config", "{\"mode\":\"ap\"}").status == 405);
    // ── validación ──
    int c; CHECK("modo inválido ⇒ 400", !cfg("wan", "Red", "12345678", &c) && c == 400);
    CHECK("STA sin SSID ⇒ 400", !cfg("sta", "", "12345678", &c) && c == 400);
    CHECK("SSID de 33 caracteres ⇒ 400", !cfg("sta", std::string(33, 'a').c_str(), "12345678", &c) && c == 400);
    CHECK("contraseña de 7 caracteres ⇒ 400 (WPA2 exige ≥ 8)", !cfg("sta", "Red", "1234567", &c) && c == 400);
    CHECK("contraseña de 64 caracteres ⇒ 400", !cfg("sta", "Red", std::string(64, 'p').c_str(), &c) && c == 400);
    CHECK("JSON inválido ⇒ 400", rq("POST", "/api/wifi/config", "{no", ACT).status == 400);
    CHECK("nada de lo rechazado se guardó", !hostino::fsExists("wifi.json") && has(st(), "\"mode\":\"ap\""));
    // ── STA correcta: AP+STA ──
    hostino::staSetNetwork("TallerMDE", "claveWifi99", true);
    long scans0 = g_scans; CHECK("config AP+STA ⇒ 200", cfg("apsta", "TallerMDE", "claveWifi99"));
    std::string wj; CHECK("wifi.json guardado y sin temporal", hostino::fsGetFile("wifi.json", &wj) && !hostino::fsExists("wifi.tmp") && has(wj, "TallerMDE"));
    unsigned long t0 = hostino::clockGet(); wifiSync(); CHECK("wifiMgrTick no consume tiempo (no bloquea el lazo ni el scan)", hostino::clockGet() == t0);
    run(2000); std::string s = st();
    CHECK("AP+STA: conectada, IP de la STA informada y AP sigue arriba", has(s, "\"state\":\"connected\"") && has(s, "\"ip\":\"192.168.1.77\"") && has(s, "\"up\":1") && has(s, "\"rssi\":-55"));
    CHECK("el estado NUNCA incluye la contraseña de la red", !has(s, "claveWifi99") && has(s, "\"has_pass\":1"));
    CHECK("el servidor web responde estando conectada", rq("GET", "/status", "", "", false).status == 200);
    CHECK("el runtime siguió escaneando durante la conexión", g_scans > scans0 + 10 && plcMode == PLC_RUN);
    run(60000); CHECK("en apsta el AP NO se baja nunca", wifiApUp() && has(st(), "\"up\":1"));
    // ── modo sta: el AP se baja tras estabilidad y vuelve si se cae la red ──
    CHECK("config modo sta ⇒ 200", cfg("sta", "TallerMDE", "", nullptr, true)); run(3000);
    CHECK("keep_pass conservó la contraseña ⇒ conecta", has(st(), "\"state\":\"connected\""));
    CHECK("sta: durante la gracia (30 s) el AP sigue arriba", wifiApUp()); run(32000);
    CHECK("sta estable ≥ 30 s ⇒ AP bajado (la web sigue por la IP de la STA)", !wifiApUp() && has(st(), "\"up\":0") && has(st(), "\"state\":\"connected\"") && rq("GET", "/status", "", "", false).status == 200);
    hostino::staSetNetwork("TallerMDE", "claveWifi99", false); run(1500);
    CHECK("red perdida ⇒ el AP vuelve de inmediato y el estado pasa a reintento", wifiApUp() && has(st(), "\"state\":\"retry\"") && hostino::wifiApUp);
    CHECK("con la red perdida el PLC sigue en RUN y accesible por el AP", plcMode == PLC_RUN && rq("GET", "/status", "", "", false).status == 200);
    hostino::staSetNetwork("TallerMDE", "claveWifi99", true); run(9000);
    CHECK("la red vuelve ⇒ reconecta sola (reintento a los 5 s)", has(st(), "\"state\":\"connected\""));
    // ── credenciales erróneas / red inexistente: AP siempre disponible, reintentos acotados ──
    boot(); hostino::staSetNetwork("TallerMDE", "claveWifi99", true); CHECK("config sta con clave equivocada", cfg("sta", "TallerMDE", "claveMAL999"));
    int b0 = hostino::staBeginCalls; run(1000); CHECK("intento en curso: estado connecting y AP arriba", has(st(), "\"state\":\"connecting\"") && wifiApUp());
    run(16000); CHECK("antes del límite de 20 s sigue intentando", has(st(), "\"state\":\"connecting\""));
    run(5000); s = st(); CHECK("tras 20 s: timeout ⇒ estado retry, AP arriba, 1 intento", has(s, "\"state\":\"retry\"") && has(s, "\"attempts\":1") && wifiApUp());
    run(31000); CHECK("a los ~30 s se reintenta (2.º intento) con espera creciente", hostino::staBeginCalls >= b0 + 2);
    run(21000 + 61000); s = st(); CHECK("los intentos siguen espaciados (no hay tormenta de reintentos)", hostino::staBeginCalls <= b0 + 4);
    CHECK("durante todo el fallo el PLC sigue en RUN y el AP responde", plcMode == PLC_RUN && rq("GET", "/api/v1/snapshot", "", "", false).status == 200);
    CHECK("cambiar a la clave correcta se aplica sin reiniciar", cfg("sta", "TallerMDE", "claveWifi99")); run(2500); CHECK("  ⇒ conecta", has(st(), "\"state\":\"connected\""));
    // ── red inexistente ──
    CHECK("config sta a red inexistente", cfg("sta", "NoExiste", "12345678")); run(21000); CHECK("red inexistente ⇒ retry y AP arriba", has(st(), "\"state\":\"retry\"") && wifiApUp());
    CHECK("volver a modo ap deja el AP y apaga el intento STA", cfg("ap", "", "") && (run(1000), true) && has(st(), "\"mode\":\"ap\"") && wifiApUp() && !hostino::staBegun);
    // ── persistencia tras reinicio ──
    boot(); hostino::staSetNetwork("TallerMDE", "claveWifi99", true); cfg("apsta", "TallerMDE", "claveWifi99"); run(2000);
    reboot(); hostino::staSetNetwork("TallerMDE", "claveWifi99", true); run(3000);
    CHECK("tras reinicio: modo apsta persistido y reconecta sola", has(st(), "\"mode\":\"apsta\"") && has(st(), "\"state\":\"connected\""));
    hostino::fsPutFile("wifi.json", "{corrupto"); reboot(); run(1000); CHECK("wifi.json corrupto ⇒ AP por defecto (accesible, sin reflashear)", has(st(), "\"mode\":\"ap\"") && wifiApUp());
    hostino::fsPutFile("wifi.json", "{\"v\":1,\"mode\":\"sta\",\"ssid\":\"\",\"pass\":\"\"}"); reboot(); CHECK("modo sta sin SSID en el archivo ⇒ se ignora, AP por defecto", has(st(), "\"mode\":\"ap\""));
    // ── cambio de red: la clave anterior no se arrastra ──
    boot(); hostino::staSetNetwork("A", "claveAAAAAA", true); cfg("sta", "A", "claveAAAAAA"); run(2000);
    cfg("sta", "B", "", nullptr, true); std::string w2; hostino::fsGetFile("wifi.json", &w2); CHECK("red distinta con keep_pass: la clave de la red anterior NO se reutiliza", !has(w2, "claveAAAAAA"));
    // ── SSID con comillas ⇒ JSON válido ──
    boot(); cfg("apsta", "Ta\\\"ller", "12345678"); s = st(); CHECK("SSID con comillas se escapa (JSON válido)", has(s, "Ta\\\"ller") && s.back() == '}');
    // ── apagar y encender WiFi (botón/endpoint): el PLC sigue; al volver, reconecta ──
    boot(); hostino::staSetNetwork("TallerMDE", "claveWifi99", true); cfg("apsta", "TallerMDE", "claveWifi99"); run(2000);
    CHECK("toggle WiFi sin sesión ⇒ 401 y sigue encendida", rq("POST", "/wifi/toggle", "", ACT, false).status == 401 && wifiWanted());
    CHECK("toggle con GET (sesión + X-PLC-Action) ⇒ 405 y la WiFi sigue encendida (el método POST es obligatorio, no basta la cabecera)", rq("GET", "/wifi/toggle", "", ACT).status == 405 && wifiWanted());
    CHECK("toggle con sesión y POST ⇒ 200", rq("POST", "/wifi/toggle", "", ACT).status == 200); run(500);
    CHECK("WiFi apagada: radio y servidor abajo, PLC en RUN, scan sigue", !wifiRadioUp() && !wifiApUp() && !hostino::wifiApUp && plcMode == PLC_RUN);
    long sc = g_scans; run(2000); CHECK("  el scan continúa con la radio apagada", g_scans > sc + 10);
    wifiToggle(); run(3000); CHECK("encendida de nuevo (botón físico): AP y STA reconectan", wifiRadioUp() && wifiApUp() && has(st(), "\"state\":\"connected\""));
    // ── archivos de datos NUNCA se sirven por HTTP ──
    const char* pv[] = { "/auth.json", "/wifi.json", "/program.json", "/tags.json", "/proj.json", "/proj.prev", "/auth.tmp", "/program.tmp" };
    hostino::fsPutFile("tags.json", "{\"t\":1}"); hostino::fsPutFile("program.json", "{}"); int leaked = 0;
    for (auto p : pv) { HttpResp r = rq("GET", p, "", "", false); if (r.status == 200) { leaked++; printf("  se sirve %s\n", p); } HttpResp r2 = rq("GET", p, "", "", true); if (r2.status == 200) { leaked++; printf("  (con sesión) se sirve %s\n", p); } }
    CHECK("ninguno de los archivos de datos/credenciales se sirve como estático", leaked == 0);
    printf("PASS=%d FAIL=%d\n", pass, fail); return fail ? 1 : 0; }
