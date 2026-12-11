// E10-RC2 — Persistencia RECUPERABLE de credenciales de Ingeniería y de la configuración WiFi, con inyección de fallos de almacenamiento sobre el firmware REAL
// (plc_store.cpp + plc_auth.cpp + plc_wifi.cpp) y un SPIFFS simulado que NO pisa destinos en rename y puede fallar/cortarse en cada operación.
// Defecto corregido: «borrar /auth.json y luego renombrar» dejaba al PLC sin archivo si el renombrado fallaba ⇒ tras reiniciar volvía a valer 123456.
// Invariantes verificados tras CADA situación y reinicio:  (1) un PLC ya configurado NUNCA acepta la contraseña de fábrica; (2) vale la contraseña anterior o la nueva (nunca ninguna);
// (3) si el cambio se informó como fallido, vale la anterior; (4) un archivo ausente/vacío/corrupto NO habilita 123456 salvo PLC nuevo; (5) el AP WiFi nunca se pierde.
// Evidencia: [V] host; NO es el SPIFFS real del ESP32 (modelo documentado en host_spiffs.cpp).
#include "hostino.h"
#include "PLC_CORE_MDE.ino.cpp"
#include "auth_helper.h"
#include <cstdio>
#include <cstring>
static int pass = 0, fail = 0;
#define CHECK(n, c) do { if (c) pass++; else { fail++; printf("  FALLA: %s (línea %d)\n", n, __LINE__); } } while (0)
using hostino::HttpResp;
static const std::string ACT = "X-PLC-Action: 1\r\n";
static bool has(const std::string& s, const char* k) { return s.find(k) != std::string::npos; }
static HttpResp rq(const std::string& m, const std::string& path, const std::string& body = "", const std::string& extra = "", bool auth = false) {
    std::string r = m + " " + path + " HTTP/1.1\r\nHost: plc\r\n" + extra;
    if (m == "POST" || !body.empty()) r += "Content-Type: application/json\r\nContent-Length: " + std::to_string(body.size()) + "\r\n";
    r += "\r\n" + body; hostino::netPush(auth ? authInj(r) : r);
    for (int i = 0; i < 40; i++) { hostino::clockAdvance(1); server.handleClient(); }
    return hostino::netLast(); }
static std::string cookieOf(const HttpResp& r) { size_t p = r.headers.find("Set-Cookie: plc_sid="); if (p == std::string::npos) return ""; p += 20; size_t e = r.headers.find(';', p); return r.headers.substr(p, e - p); }
static HttpResp login(const std::string& pw) { return rq("POST", "/api/auth/login", "{\"pw\":\"" + pw + "\"}", ACT); }
static bool loginOk(const std::string& pw) { return login(pw).status == 200; }
static void boot() { hostino::netReset(); hostino::pinsReset(); g_ahCk.clear(); hostino::fsMount("/tmp/hostino_fs_ap"); hostino::fsRemoveAll(); hostino::fsFaultsReset(); hostino::clockSet(100000); setup(); }
static void reboot() { hostino::fsPowerCycle(); hostino::netReset(); hostino::pinsReset(); g_ahCk.clear(); hostino::clockAdvance(5000); setup(); }
static std::string P1 = "clave-uno-1", P2 = "clave-dos-2";
static bool direct(const char* cur, const char* neu) { char tk[40]; unsigned long r = 0; return authChangePassword(cur, neu, millis(), tk, &r) == AUTH_OK; }
// estado coherente tras un reinicio: devuelve 1 si vale P1, 2 si vale P2, 0 si ninguna; y comprueba que 123456 NO vale
static int whichPass(bool* defaultOk, bool* damaged) { char tk[40]; unsigned long r = 0; int w = 0;
    // sin bloqueos por intentos: se reinicia el estado en memoria con setup() entre pruebas, aquí se usa el API directo
    if (authLogin(P1.c_str(), millis(), tk, &r) == AUTH_OK) w = 1; else if (authLogin(P2.c_str(), millis(), tk, &r) == AUTH_OK) w = 2;
    *defaultOk = (authLogin("123456", millis(), tk, &r) == AUTH_OK); *damaged = authDamaged(); return w; }
// PLC configurado con P1 (con respaldo si bak=true: segundo cambio P2→P1)
static void configured(bool withBackup) { boot(); direct("123456", "tmp-clave-0"); if (withBackup) { direct("tmp-clave-0", P1.c_str()); } else { /* un solo guardado: la «P1» es tmp-clave-0 */ } }
int main() {
    // ───── 0. PLC nuevo vs. configurado ─────
    boot();
    { HttpResp s = rq("GET", "/api/auth/status"); CHECK("PLC nuevo: estado público sin «damaged»", has(s.body, "\"damaged\":0")); }
    CHECK("PLC nuevo: 123456 sirve SOLO para la configuración inicial", loginOk("123456") && authIsDefault() && !authDamaged());
    CHECK("PLC nuevo: no existe ningún archivo de credenciales", !hostino::fsExists("auth.json") && !hostino::fsExists("auth.bak") && !hostino::fsExists("auth.tmp"));
    std::string T = cookieOf(login("123456"));
    HttpResp ch = rq("POST", "/api/auth/passwd", "{\"cur\":\"123456\",\"new\":\"" + P1 + "\"}", "Cookie: plc_sid=" + T + "\r\n" + ACT);
    CHECK("primer cambio de contraseña ⇒ 200 y la sesión anterior queda invalidada", ch.status == 200 && rq("GET", "/tags/get", "", "Cookie: plc_sid=" + T + "\r\n").status == 401);
    { std::string a; CHECK("el registro guardado tiene cabecera PLCR1 con CRC y no contiene la contraseña", hostino::fsGetFile("auth.json", &a) && a.rfind("PLCR1 ", 0) == 0 && !has(a, P1.c_str())); }
    reboot(); CHECK("tras reiniciar: la nueva vale y 123456 NO", loginOk(P1) && !loginOk("123456") && !authIsDefault());

    // ───── 1. fallo de apertura (cada open posible) en un cambio P1→P2 ─────
    for (int n = 1; n <= 8; n++) { configured(true); hostino::fsFaultsReset(); hostino::fsf.failOpenN = n; bool ok = direct(P1.c_str(), P2.c_str()); hostino::fsFaultsReset(); reboot();
        bool d, dm; int w = whichPass(&d, &dm); char nm[160]; snprintf(nm, sizeof nm, "fallo de open #%d: tras reinicio vale P1 o P2, nunca 123456, no dañado, y si falló vale P1", n);
        CHECK(nm, !d && !dm && (w == 1 || w == 2) && (ok || w == 1)); }
    // ───── 2. escritura parcial: falla/corta tras N bytes, y escritura corta SILENCIOSA ─────
    long cuts[] = { 0, 5, 12, 20, 40, 60, 90, 120 };
    for (long c : cuts) { configured(true); hostino::fsFaultsReset(); hostino::fsf.failWriteAfterBytes = c; bool ok = direct(P1.c_str(), P2.c_str()); hostino::fsFaultsReset(); reboot();
        bool d, dm; int w = whichPass(&d, &dm); char nm[160]; snprintf(nm, sizeof nm, "escritura parcial (error a los %ld B): se conserva P1, sin 123456", c);
        CHECK(nm, !ok && !d && !dm && w == 1); }
    for (long c : cuts) { configured(true); hostino::fsFaultsReset(); hostino::fsf.silentTruncateAt = c; hostino::fsf.silentWritten = 0; bool ok = direct(P1.c_str(), P2.c_str()); hostino::fsFaultsReset(); reboot();
        bool d, dm; int w = whichPass(&d, &dm); char nm[170]; snprintf(nm, sizeof nm, "escritura corta SILENCIOSA (persiste solo %ld B): la verificación por relectura la detecta; sigue P1, sin 123456", c);
        CHECK(nm, !ok && !d && !dm && w == 1); }
    // ───── 3. fallo de renombrado / borrado / cierre / vaciado ─────
    for (int n = 1; n <= 2; n++) { configured(true); hostino::fsFaultsReset(); hostino::fsf.failRenameN = n; bool ok = direct(P1.c_str(), P2.c_str()); hostino::fsFaultsReset(); reboot();
        bool d, dm; int w = whichPass(&d, &dm); char nm[150]; snprintf(nm, sizeof nm, "fallo de rename #%d (el defecto original): se conserva P1 y NO vuelve 123456", n); CHECK(nm, !ok && !d && !dm && w == 1); }
    for (int n = 1; n <= 4; n++) { configured(true); hostino::fsFaultsReset(); hostino::fsf.failRemoveN = n; bool ok = direct(P1.c_str(), P2.c_str()); hostino::fsFaultsReset(); reboot();
        bool d, dm; int w = whichPass(&d, &dm); char nm[150]; snprintf(nm, sizeof nm, "fallo de remove #%d: P1 o P2 válida, nunca 123456, y si falló vale P1", n); CHECK(nm, !d && !dm && (w == 1 || w == 2) && (ok || w == 1)); }
    for (int n = 1; n <= 2; n++) { configured(true); hostino::fsFaultsReset(); hostino::fsf.failCloseN = n; bool ok = direct(P1.c_str(), P2.c_str()); hostino::fsFaultsReset(); reboot();
        bool d, dm; int w = whichPass(&d, &dm); char nm[150]; snprintf(nm, sizeof nm, "fallo de close #%d: P1 o P2 válida, nunca 123456", n); CHECK(nm, !d && !dm && (w == 1 || w == 2) && (ok || w == 1)); }
    { configured(true); hostino::fsFaultsReset(); hostino::fsf.capacityBytes = 0; bool ok = direct(P1.c_str(), P2.c_str()); hostino::fsFaultsReset(); reboot(); bool d, dm; int w = whichPass(&d, &dm);
      CHECK("sin espacio (ENOSPC): falla el cambio y se conserva P1", !ok && !d && !dm && w == 1); }
    // ───── 4. interrupción de energía en CADA operación del cambio (barrido completo) ─────
    int maxOps = 0; bool allOk = true; int sawP1 = 0, sawP2 = 0;
    for (int n = 0; n <= 40; n++) { configured(true); hostino::fsFaultsReset(); hostino::fsf.ops = 0; hostino::fsf.crashAfterOps = n; direct(P1.c_str(), P2.c_str());
        bool crashed = hostino::fsf.crashed; hostino::fsFaultsReset(); reboot(); bool d, dm; int w = whichPass(&d, &dm);
        if (d || dm || (w != 1 && w != 2)) { allOk = false; printf("  corte tras %d ops: w=%d default=%d dañado=%d\n", n, w, d, dm); }
        if (w == 1) sawP1++; else if (w == 2) sawP2++; if (crashed) maxOps = n; }
    CHECK("corte de energía tras cada una de las 41 operaciones: SIEMPRE vale P1 o P2, nunca 123456, nunca dañado", allOk);
    CHECK("el barrido observó ambos resultados legítimos (cambio no confirmado ⇒ P1; confirmado ⇒ P2)", sawP1 > 0 && sawP2 > 0);
    // y el PRIMER guardado (PLC nuevo → P1) con cortes: nunca queda «dañado»
    bool firstOk = true; for (int n = 0; n <= 20; n++) { boot(); hostino::fsFaultsReset(); hostino::fsf.ops = 0; hostino::fsf.crashAfterOps = n; direct("123456", P1.c_str()); hostino::fsFaultsReset(); reboot();
        char tk[40]; unsigned long r = 0; bool p1 = authLogin(P1.c_str(), millis(), tk, &r) == AUTH_OK, d = authLogin("123456", millis(), tk, &r) == AUTH_OK;
        if (authDamaged() || (p1 == d)) { firstOk = false; printf("  primer guardado, corte tras %d ops: p1=%d def=%d damaged=%d\n", n, p1, d, authDamaged()); } }
    CHECK("primer guardado con corte en cada operación: o queda P1, o sigue siendo PLC nuevo (123456), nunca dañado ni ambas", firstOk);

    // ───── 5. archivo ausente / vacío / corrupto en un PLC YA configurado ─────
    struct Case { const char* name; int act; } cases[] = { {"activo vacío (0 B)", 0}, {"activo con basura", 1}, {"activo truncado a la mitad", 2}, {"activo con CRC alterado", 3}, {"activo borrado", 4}, {"activo con basura al final", 5} };
    for (auto& c : cases) {   // SIN respaldo (un solo guardado) ⇒ DAÑADO: 123456 NO vale
        configured(false); std::string a; hostino::fsGetFile("auth.json", &a);
        if (c.act == 0) hostino::fsPutFile("auth.json", ""); else if (c.act == 1) hostino::fsPutFile("auth.json", "{basura"); else if (c.act == 2) hostino::fsPutFile("auth.json", a.substr(0, a.size() / 2));
        else if (c.act == 3) { std::string b = a; b[8] = (b[8] == 'a') ? 'b' : 'a'; hostino::fsPutFile("auth.json", b); } else if (c.act == 4) hostino::fsRemoveAll(); else hostino::fsPutFile("auth.json", a + "XX");
        reboot(); char nm[170];
        if (c.act == 4) { snprintf(nm, sizeof nm, "%s con todos los archivos borrados (como un SPIFFS vacío): equivale a PLC nuevo", c.name); CHECK(nm, authIsDefault() && !authDamaged() && loginOk("123456")); }
        else { snprintf(nm, sizeof nm, "%s SIN respaldo ⇒ DAÑADO: 123456 NO vale y Ingeniería queda bloqueada", c.name);
               HttpResp r = login("123456"); CHECK(nm, authDamaged() && !authIsDefault() && r.status == 423 && has(r.body, "auth_damaged") && cookieOf(r).empty()); } }
    for (auto& c : cases) {   // CON respaldo válido ⇒ se recupera la última configuración válida
        if (c.act == 4) continue;
        configured(true); std::string a; hostino::fsGetFile("auth.json", &a); std::string bk; bool hasBak = hostino::fsGetFile("auth.bak", &bk);
        if (c.act == 0) hostino::fsPutFile("auth.json", ""); else if (c.act == 1) hostino::fsPutFile("auth.json", "{basura"); else if (c.act == 2) hostino::fsPutFile("auth.json", a.substr(0, a.size() / 2));
        else if (c.act == 3) { std::string b = a; b[8] = (b[8] == 'a') ? 'b' : 'a'; hostino::fsPutFile("auth.json", b); } else hostino::fsPutFile("auth.json", a + "XX");
        reboot(); char nm[170]; snprintf(nm, sizeof nm, "%s CON respaldo: se recupera la última configuración válida; 123456 NO vale", c.name);
        // el respaldo es la contraseña ANTERIOR a la última (tmp-clave-0)
        char tk[40]; unsigned long r = 0; bool back = authLogin("tmp-clave-0", millis(), tk, &r) == AUTH_OK; bool d = authLogin("123456", millis(), tk, &r) == AUTH_OK;
        CHECK(nm, hasBak && back && !d && !authDamaged()); }
    { configured(true); hostino::fsPutFile("auth.json", "x"); hostino::fsPutFile("auth.bak", "y"); reboot(); HttpResp r = login("123456");
      CHECK("activo y respaldo corruptos ⇒ DAÑADO (423), 123456 NO vale", authDamaged() && r.status == 423);
      CHECK("dañado: /api/auth/status lo informa; HMI pública sigue operativa; Ingeniería sigue protegida", has(rq("GET", "/api/auth/status").body, "\"damaged\":1") && rq("GET", "/api/v1/snapshot").status == 200 && rq("GET", "/tags/get").status == 401 && rq("POST", "/plc/stop", "", ACT).status == 401);
      CHECK("dañado: un cambio de contraseña no es posible sin sesión (no hay puerta trasera HTTP)", rq("POST", "/api/auth/passwd", "{\"cur\":\"123456\",\"new\":\"intruso-99\"}", ACT).status == 401 && !loginOk("intruso-99")); }
    // ───── 6. procedimiento local de recuperación (SW1 ≥ 10 s) ─────
    { configured(true); hostino::fsPutFile("auth.json", "x"); hostino::fsPutFile("auth.bak", "y"); reboot();
      CHECK("recuperación: sin petición física no ocurre nada", !authRecoveryService() && authDamaged());
      authRecoveryRequest(); CHECK("recuperación: con SW1 sostenido y configuración dañada ⇒ vuelve a «PLC nuevo»", authRecoveryService() && !authDamaged() && authIsDefault() && !hostino::fsExists("auth.json") && !hostino::fsExists("auth.bak"));
      reboot(); CHECK("tras recuperar y reiniciar: 123456 vale SOLO para configurar de nuevo", loginOk("123456") && authIsDefault());
      { std::string t2 = cookieOf(login("123456")); CHECK("y se puede fijar una contraseña nueva", rq("POST", "/api/auth/passwd", "{\"cur\":\"123456\",\"new\":\"nueva-clave-5\"}", "Cookie: plc_sid=" + t2 + "\r\n" + ACT).status == 200); }
      configured(true); authRecoveryRequest(); CHECK("recuperación con configuración ÍNTEGRA: se ignora (no hay restablecimiento por botón de un PLC sano)", !authRecoveryService());
      reboot(); CHECK("  y la contraseña vigente sigue valiendo", loginOk(P1) && !loginOk("123456")); }
    // ───── 7. sesiones invalidadas por un cambio EXITOSO (y no por uno fallido) ─────
    { configured(true); std::string s1 = cookieOf(login(P1)), s2 = cookieOf(login(P1));
      hostino::fsFaultsReset(); hostino::fsf.failRenameN = 1; HttpResp f = rq("POST", "/api/auth/passwd", "{\"cur\":\"" + P1 + "\",\"new\":\"" + P2 + "\"}", "Cookie: plc_sid=" + s1 + "\r\n" + ACT); hostino::fsFaultsReset();
      CHECK("cambio FALLIDO ⇒ 500, las sesiones siguen vigentes y la contraseña anterior vale", f.status == 500 && rq("GET", "/tags/get", "", "Cookie: plc_sid=" + s2 + "\r\n").status == 200 && loginOk(P1));
      HttpResp g = rq("POST", "/api/auth/passwd", "{\"cur\":\"" + P1 + "\",\"new\":\"" + P2 + "\"}", "Cookie: plc_sid=" + s1 + "\r\n" + ACT);
      CHECK("cambio EXITOSO ⇒ 200 y TODAS las demás sesiones invalidadas", g.status == 200 && rq("GET", "/tags/get", "", "Cookie: plc_sid=" + s2 + "\r\n").status == 401 && rq("GET", "/tags/get", "", "Cookie: plc_sid=" + s1 + "\r\n").status == 401);
      CHECK("la sesión nueva entregada por el cambio sí vale", rq("GET", "/tags/get", "", "Cookie: plc_sid=" + cookieOf(g) + "\r\n").status == 200); }
    // ───── 8. el método HTTP previsto es obligatorio: sesión + X-PLC-Action NO bastan con GET/PUT ─────
    { boot(); std::string S = "Cookie: plc_sid=" + cookieOf(login("123456")) + "\r\n";
      struct Ep { const char* path; const char* body; } eps[] = { {"/api/auth/passwd", "{\"cur\":\"123456\",\"new\":\"zzzzzz-1\"}"}, {"/api/wifi/config", "{\"mode\":\"sta\",\"ssid\":\"X\",\"pass\":\"\"}"}, {"/wifi/toggle", ""},
          {"/save", "{}"}, {"/plc/stop", ""}, {"/plc/run", ""}, {"/plc/reload", ""}, {"/tags/save", "{\"tags\":[]}"}, {"/modbus/discover", ""}, {"/api/auth/logout", ""}, {"/api/v1/proj/save", "{}"}, {"/api/v1/proj/begin", "{}"} };
      bool ok = true; int tested = 0; for (auto& e : eps) for (const char* m : { "GET", "PUT", "DELETE" }) {
          HttpResp r = rq(m, e.path, e.body, S + ACT); tested++;
          if (r.status != 404 && r.status != 405 && r.status != 501) { ok = false; printf("  %s %s ⇒ %d (esperado 404/405)\n", m, e.path, r.status); } }
      CHECK("36 combinaciones endpoint×método (GET/PUT/DELETE) con sesión válida y X-PLC-Action ⇒ 404/405, sin efecto", ok && tested == 36);
      CHECK("sin efecto: el PLC sigue en RUN, la WiFi encendida, la sesión vigente, la contraseña intacta", plcMode == PLC_RUN && wifiWanted() && rq("GET", "/tags/get", "", S).status == 200 && authIsDefault()); }

    // ───── 9. WiFi: última configuración válida conservada ─────
    { auto cfg = [](const char* mode, const char* ssid, const char* pw) { return rq("POST", "/api/wifi/config", std::string("{\"mode\":\"") + mode + "\",\"ssid\":\"" + ssid + "\",\"pass\":\"" + pw + "\"}", ACT, true).status == 200; };
      auto mode = []() { return rq("GET", "/api/wifi/status").body; };
      boot(); CHECK("WiFi: primer guardado A", cfg("apsta", "RedA", "claveA-1234")); CHECK("WiFi: segundo guardado B (A pasa a respaldo)", cfg("apsta", "RedB", "claveB-1234")); reboot();
      CHECK("WiFi: tras reiniciar rige B, status sin contraseñas", has(mode(), "\"ssid\":\"RedB\"") && !has(mode(), "claveB") && has(mode(), "\"store\":0") && wifiApUp() == true);
      bool allw = true; for (int n = 0; n <= 30; n++) { boot(); cfg("apsta", "RedA", "claveA-1234"); hostino::fsFaultsReset(); hostino::fsf.ops = 0; hostino::fsf.crashAfterOps = n; cfg("apsta", "RedB", "claveB-1234"); hostino::fsFaultsReset(); reboot();
          std::string s = mode(); bool isA = has(s, "\"ssid\":\"RedA\""), isB = has(s, "\"ssid\":\"RedB\""); if (!(isA || isB) || !wifiRadioUp() || !wifiApUp()) { allw = false; printf("  WiFi corte tras %d ops: %s\n", n, s.c_str()); } }
      CHECK("WiFi: corte de energía en cada operación del guardado ⇒ rige A o B (nunca se pierde) y el AP siempre arriba", allw);
      for (int n = 1; n <= 2; n++) { boot(); cfg("apsta", "RedA", "claveA-1234"); hostino::fsFaultsReset(); hostino::fsf.failRenameN = n; bool ok = cfg("apsta", "RedB", "claveB-1234"); hostino::fsFaultsReset(); reboot();
          char nm[130]; snprintf(nm, sizeof nm, "WiFi: fallo de rename #%d ⇒ error informado y sigue rigiendo A tras reiniciar", n); CHECK(nm, !ok && has(mode(), "\"ssid\":\"RedA\"") && wifiApUp()); }
      { boot(); cfg("apsta", "RedA", "claveA-1234"); cfg("apsta", "RedB", "claveB-1234"); hostino::fsPutFile("wifi.json", "{corrupto"); reboot(); CHECK("WiFi: activo corrupto con respaldo ⇒ se recupera A y se informa store=1", has(mode(), "\"ssid\":\"RedA\"") && has(mode(), "\"store\":1") && wifiApUp()); }
      { boot(); cfg("apsta", "RedA", "claveA-1234"); hostino::fsPutFile("wifi.json", ""); reboot(); CHECK("WiFi: activo vacío sin respaldo ⇒ AP por defecto accesible y store=2", has(mode(), "\"mode\":\"ap\"") && has(mode(), "\"store\":2") && wifiApUp() && wifiRadioUp()); }
      { boot(); cfg("apsta", "RedA", "claveA-1234"); cfg("apsta", "RedB", "claveB-1234"); hostino::fsPutFile("wifi.json", "x"); hostino::fsPutFile("wifi.bak", "y"); reboot(); CHECK("WiFi: todo corrupto ⇒ AP por defecto (acceso recuperable)", has(mode(), "\"mode\":\"ap\"") && wifiApUp()); }
      { boot(); const char* pv[] = { "/auth.json", "/auth.bak", "/auth.tmp", "/wifi.json", "/wifi.bak", "/wifi.tmp" }; cfg("apsta", "RedA", "claveA-1234"); cfg("apsta", "RedB", "claveB-1234"); direct("123456", P1.c_str()); direct(P1.c_str(), P2.c_str());
        bool none = true; for (auto p : pv) { HttpResp r = rq("GET", p); if (r.status == 200) { none = false; printf("  servido: %s\n", p); } }
        CHECK("ninguno de los archivos de credenciales/WiFi (activo, respaldo, temporal) se sirve por HTTP", none); } }

    // ───── 10. SW1 (GPIO 18) real: la pulsación sostenida llega a la lógica del firmware (ledTask) ─────
    { struct Stop {}; auto hold = [&](unsigned long ms) { int n = 0; unsigned long t0 = millis(); hostino::schedHook = [&](const char* w) { if (!strcmp(w, "delay") && millis() - t0 >= ms) throw Stop(); (void)n; };
          hostino::pinsReset(); try { ledTask(nullptr); } catch (Stop&) {} hostino::schedHook = nullptr; };
      // la pulsación a nivel LOW se fija ANTES de entrar (pinMode(INPUT_PULLUP) no la pisa en el modelo de host si ya hay nivel LOW forzado)
      auto holdLow = [&](unsigned long ms) { hostino::clockAdvance(200); hostino::pin(18).level = 0; hostino::pin(18).mode = 0xFE; int d = 0; unsigned long t0 = millis(); hostino::schedHook = [&](const char* w) { if (!strcmp(w, "delay")) { hostino::pin(18).level = 0; if (millis() - t0 >= ms) throw Stop(); } };
          try { ledTask(nullptr); } catch (Stop&) {} hostino::schedHook = nullptr; (void)d; };
      (void)hold;
      configured(true); hostino::fsPutFile("auth.json", "x"); hostino::fsPutFile("auth.bak", "y"); reboot(); bool wifiBefore = wifiWanted();
      holdLow(4000); authRecoveryService(); CHECK("SW1 sostenido 4 s: NO se solicita la recuperación (sigue dañado)", authDamaged());
      reboot(); wifiBefore = wifiWanted(); holdLow(12000); bool rec = authRecoveryService();
      CHECK("SW1 sostenido 12 s con configuración dañada: ledTask solicita y loop() ejecuta la recuperación ⇒ PLC nuevo", rec && !authDamaged() && authIsDefault());
      CHECK("la WiFi queda como estaba (la pulsación larga no la deja conmutada)", wifiWanted() == wifiBefore);
      configured(true); reboot(); holdLow(12000); bool rec2 = authRecoveryService();
      CHECK("SW1 sostenido 12 s con configuración SANA: no restablece nada", !rec2 && !authDamaged() && !authIsDefault() && loginOk(P1)); }
    printf("PASS=%d FAIL=%d\n", pass, fail); return fail ? 1 : 0;
}
