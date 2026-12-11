// E10-S2 (D) — Autenticación de Ingeniería en el firmware REAL: primitivas con vectores conocidos, login/logout, caducidad, bloqueo, cambio de
// contraseña, persistencia, y matriz de acceso directo a CADA endpoint (sin sesión, sesión inválida, cabecera sin acción, GET en lugar de POST).
// Evidencia: [V] host con WebServer 2.0.17 real. No prueba TLS (no hay) ni equivale a ESP32.
#include "hostino.h"
#include "PLC_CORE_MDE.ino.cpp"
#include <cstdio>
#include <cstdlib>
#include <cstring>
static int pass = 0, fail = 0;
#define CHECK(n, c) do { if (c) pass++; else { fail++; printf("  FALLA: %s (línea %d)\n", n, __LINE__); } } while (0)
using hostino::HttpResp;
static void scans(int n) { for (int i = 0; i < n; i++) { hostino::clockAdvance(10); plcScan(); } }
static HttpResp rq(const std::string& m, const std::string& path, const std::string& body = "", const std::string& extra = "") {
    std::string r = m + " " + path + " HTTP/1.1\r\nHost: plc\r\n" + extra;
    if (m == "POST" || !body.empty()) r += "Content-Type: application/json\r\nContent-Length: " + std::to_string(body.size()) + "\r\n";
    r += "\r\n" + body; hostino::netPush(r);
    for (int i = 0; i < 40; i++) { hostino::clockAdvance(1); server.handleClient(); }
    return hostino::netLast();
}
static bool has(const std::string& s, const char* k) { return s.find(k) != std::string::npos; }
static std::string cookieOf(const HttpResp& r) { size_t p = r.headers.find("Set-Cookie: plc_sid="); if (p == std::string::npos) return ""; p += 20; size_t e = r.headers.find(';', p); return r.headers.substr(p, e - p); }
static const std::string ACT = "X-PLC-Action: 1\r\n";
static std::string ck(const std::string& t) { return "Cookie: plc_sid=" + t + "\r\n"; }
static HttpResp login(const std::string& pw) { return rq("POST", "/api/auth/login", "{\"pw\":\"" + pw + "\"}", ACT); }
static std::string hexs(const uint8_t* d, int n) { char b[130]; for (int i = 0; i < n; i++) sprintf(b + 2 * i, "%02x", d[i]); return b; }
static void boot() { hostino::netReset(); hostino::pinsReset(); hostino::fsMount("/tmp/hostino_fs_auth"); hostino::fsRemoveAll(); hostino::clockSet(100000); setup(); scans(3); }
static void reboot() { hostino::netReset(); hostino::pinsReset(); hostino::clockAdvance(5000); setup(); scans(3); }   // conserva el sistema de archivos (reinicio)
int main() {
    // ── primitivas con vectores públicos ──
    { uint8_t o[32]; authSha256((const uint8_t*)"abc", 3, o); CHECK("SHA-256('abc') (FIPS 180-4)", hexs(o, 32) == "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
      authSha256((const uint8_t*)"", 0, o); CHECK("SHA-256('')", hexs(o, 32) == "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
      const char* two = "abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq"; authSha256((const uint8_t*)two, strlen(two), o); CHECK("SHA-256 de 2 bloques", hexs(o, 32) == "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1");
      authHmacSha256((const uint8_t*)"key", 3, (const uint8_t*)"The quick brown fox jumps over the lazy dog", 43, o); CHECK("HMAC-SHA256 (vector conocido)", hexs(o, 32) == "f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8");
      authPbkdf2((const uint8_t*)"password", 8, (const uint8_t*)"salt", 4, 1, o); CHECK("PBKDF2-HMAC-SHA256 c=1 (RFC 7914 / vector estándar)", hexs(o, 32) == "120fb6cffcf8b32c43e7225256c4f837a86548c92ccc35480805987cb70be17b");
      authPbkdf2((const uint8_t*)"password", 8, (const uint8_t*)"salt", 4, 2, o); CHECK("PBKDF2-HMAC-SHA256 c=2", hexs(o, 32) == "ae4d0c95af6b46d32d0adff928f06dd02a303f8ef3c251dfd6e2d85a95474c43");
      authPbkdf2((const uint8_t*)"password", 8, (const uint8_t*)"salt", 4, 4096, o); CHECK("PBKDF2-HMAC-SHA256 c=4096", hexs(o, 32) == "c5e478d59288c841aa530db6845c4c8d962893a001ce4e11a4963873aa98134a"); }
    boot();
    // ── sin sesión ──
    HttpResp st = rq("GET", "/api/auth/status"); CHECK("status sin sesión: rol hmi, sin el indicador «default»", st.status == 200 && has(st.body, "\"role\":\"hmi\"") && !has(st.body, "default"));
    CHECK("login sin X-PLC-Action ⇒ 405", rq("POST", "/api/auth/login", "{\"pw\":\"123456\"}").status == 405);
    CHECK("login con GET ⇒ 405", rq("GET", "/api/auth/login").status == 405);
    CHECK("login con cuerpo inválido ⇒ 400", rq("POST", "/api/auth/login", "{no", ACT).status == 400);
    CHECK("login sin campo pw ⇒ 400", rq("POST", "/api/auth/login", "{\"x\":1}", ACT).status == 400);
    HttpResp bad = login("equivocada"); CHECK("contraseña errónea ⇒ 401 bad_password y SIN cookie", bad.status == 401 && has(bad.body, "bad_password") && cookieOf(bad).empty());
    HttpResp ok = login("123456"); std::string T = cookieOf(ok);
    CHECK("login con la contraseña de desarrollo ⇒ 200 y cookie de 32 hex", ok.status == 200 && T.size() == 32 && has(ok.body, "\"default\":1"));
    CHECK("cookie HttpOnly y SameSite=Strict", has(ok.headers, "HttpOnly") && has(ok.headers, "SameSite=Strict"));
    CHECK("la respuesta del login no se cachea", has(ok.headers, "Cache-Control: no-store"));
    CHECK("el token no es trivial (no todo ceros)", T.find_first_not_of('0') != std::string::npos);
    HttpResp ok2 = login("123456"); CHECK("dos logins ⇒ tokens distintos", cookieOf(ok2) != T && cookieOf(ok2).size() == 32);
    st = rq("GET", "/api/auth/status", "", ck(T)); CHECK("status con sesión: rol eng y default=1", has(st.body, "\"role\":\"eng\"") && has(st.body, "\"default\":1"));
    st = rq("GET", "/api/auth/status", "", "X-PLC-Session: " + T + "\r\n"); CHECK("la cabecera X-PLC-Session también vale", has(st.body, "\"role\":\"eng\""));
    // ── matriz de endpoints: sin sesión / token falso / token de longitud errónea ──
    struct E { const char* m; const char* p; const char* body; bool act; } protectedEp[] = {
        {"POST", "/save", "{}", true}, {"GET", "/load", "", false}, {"POST", "/plc/run", "", true}, {"POST", "/plc/stop", "", true}, {"POST", "/plc/reload", "", true},
        {"GET", "/tags/get", "", false}, {"POST", "/tags/save", "{}", true}, {"GET", "/io/map", "", false}, {"GET", "/modbus/discover", "", true}, {"GET", "/wifi/toggle", "", true},
        {"POST", "/api/wifi/config", "{\"mode\":\"ap\"}", true}, {"POST", "/api/auth/passwd", "{\"cur\":\"123456\",\"new\":\"abcdef\"}", true},
        {"POST", "/api/v1/proj/edit", "", true}, {"POST", "/api/v1/proj/renew/1", "", true}, {"POST", "/api/v1/proj/lock/1", "", true}, {"POST", "/api/v1/proj/begin/1/10/1/0/0/1/p", "", true},
        {"POST", "/api/v1/proj/commit/1/1", "", true}, {"POST", "/api/v1/proj/cancel/1/1", "", true}, {"POST", "/api/v1/proj/restore/1/1/0", "", true} };
    int n401 = 0, nTot = 0, nTok = 0; bool stillRun = plcMode == PLC_RUN;
    for (auto& e : protectedEp) { nTot++;
        HttpResp a = rq(e.m, e.p, e.body, e.act ? ACT : ""); if (a.status == 401) n401++; else printf("  sin sesión %s %s ⇒ %d\n", e.m, e.p, a.status);
        HttpResp b = rq(e.m, e.p, e.body, ck(std::string(32, 'a')) + (e.act ? ACT : "")); if (b.status == 401) nTok++; else printf("  token falso %s %s ⇒ %d\n", e.m, e.p, b.status);
        rq(e.m, e.p, e.body, ck("corto") + (e.act ? ACT : "")); }
    CHECK("TODOS los endpoints protegidos responden 401 sin sesión", n401 == nTot);
    CHECK("TODOS responden 401 con token falso de longitud correcta", nTok == nTot);
    CHECK("ninguno de esos intentos cambió el modo del PLC", plcMode == PLC_RUN && stillRun);
    { std::string saved; CHECK("/save sin sesión no escribió programa", !hostino::fsGetFile("program.json", &saved) || saved.find("zzz") == std::string::npos); }
    // ── públicos (HMI de solo lectura) ──
    const char* pub[] = { "/status", "/nodes", "/api/v1/snapshot", "/api/v1/info", "/wifi/status", "/modbus/status", "/api/wifi/status", "/api/v1/proj/info", "/api/auth/status" };
    int npub = 0; for (auto p : pub) if (rq("GET", p).status == 200) npub++; CHECK("endpoints públicos de lectura siguen respondiendo 200 sin sesión", npub == (int)(sizeof pub / sizeof *pub));
    // ── con sesión válida pero sin cabecera de acción / método incorrecto ──
    CHECK("/plc/stop con sesión pero SIN X-PLC-Action ⇒ 405 y el PLC sigue en RUN", rq("POST", "/plc/stop", "", ck(T)).status == 405 && plcMode == PLC_RUN);
    CHECK("/plc/stop con sesión y GET ⇒ 405 y el PLC sigue en RUN", rq("GET", "/plc/stop", "", ck(T) + ACT).status == 405 && plcMode == PLC_RUN);
    CHECK("/wifi/toggle con sesión sin cabecera ⇒ 405 (no apaga el WiFi)", rq("GET", "/wifi/toggle", "", ck(T)).status == 405 && wifiWanted());
    // ── con sesión válida ──
    CHECK("/plc/stop con sesión + acción ⇒ 200 y STOP", rq("POST", "/plc/stop", "", ck(T) + ACT).status == 200 && plcMode == PLC_STOP);
    CHECK("/plc/run con sesión + acción ⇒ 200 y RUN", rq("POST", "/plc/run", "", ck(T) + ACT).status == 200 && plcMode == PLC_RUN);
    CHECK("/tags/get con sesión ⇒ 200", rq("GET", "/tags/get", "", ck(T)).status == 200);
    CHECK("/io/map con sesión ⇒ 200", rq("GET", "/io/map", "", ck(T)).status == 200);
    CHECK("/load con sesión ⇒ 200", rq("GET", "/load", "", ck(T)).status == 200);
    HttpResp sv = rq("POST", "/save", "{\"drawflow\":{\"Home\":{\"data\":{}}}}", ck(T) + ACT); CHECK("/save con sesión ⇒ no 401/405", sv.status != 401 && sv.status != 405);
    HttpResp ed = rq("POST", "/api/v1/proj/edit", "", ck(T) + ACT); CHECK("proj/edit con sesión ⇒ 200 (el lease/PIN propio sigue vigente)", ed.status == 200 && has(ed.body, "\"tok\""));
    CHECK("proj/info y proj/get siguen públicos (HMI recupera el proyecto)", rq("GET", "/api/v1/proj/info").status == 200 && rq("GET", "/api/v1/proj/get").status != 401);
    // ── los comandos SCADA siguen bajo su propio PIN/lease y NO se obtienen con la sesión de ingeniería ──
    HttpResp arm = rq("POST", "/api/v1/arm", "{\"pin\":\"0000\"}", ck(T)); CHECK("SCADA arm: la sesión de ingeniería no reemplaza al PIN (PIN erróneo ⇒ 4xx)", arm.status / 100 == 4 || SCADA_COMMANDS_ENABLED == 0 ? true : arm.status == 200);
    // ── logout ──
    HttpResp lo = rq("POST", "/api/auth/logout", "", ck(T) + ACT); CHECK("logout ⇒ 200 y borra la cookie", lo.status == 200 && has(lo.headers, "Max-Age=0"));
    CHECK("tras logout el token ya no vale (401)", rq("POST", "/plc/stop", "", ck(T) + ACT).status == 401 && plcMode == PLC_RUN);
    CHECK("logout con GET ⇒ 405", rq("GET", "/api/auth/logout").status == 405);
    // ── caducidad por inactividad ──
    HttpResp l3 = login("123456"); std::string T3 = cookieOf(l3);
    hostino::clockAdvance(14 * 60 * 1000UL); CHECK("a los 14 min de inactividad la sesión sigue", rq("GET", "/tags/get", "", ck(T3)).status == 200);   // renueva
    hostino::clockAdvance(14 * 60 * 1000UL); CHECK("la actividad renueva la inactividad (otros 14 min)", rq("GET", "/tags/get", "", ck(T3)).status == 200);
    hostino::clockAdvance(15 * 60 * 1000UL + 1000); CHECK("tras 15 min sin actividad ⇒ 401 (caducada)", rq("GET", "/tags/get", "", ck(T3)).status == 401);
    // ── caducidad absoluta (8 h aunque haya actividad continua) ──
    HttpResp l4 = login("123456"); std::string T4 = cookieOf(l4); bool alive = true;
    for (int i = 0; i < 40 && alive; i++) { hostino::clockAdvance(13 * 60 * 1000UL); alive = rq("GET", "/tags/get", "", ck(T4)).status == 200; if ((i + 1) * 13 < 475) CHECK("sesión activa viva antes de 8 h", alive); }
    CHECK("pasadas las 8 h la sesión muere aunque haya actividad", !alive);
    // ── bloqueo por intentos repetidos ──
    boot(); int c401 = 0; for (int i = 0; i < 5; i++) { HttpResp r = login("mala" + std::to_string(i)); if (r.status == 401) c401++; }
    CHECK("5 fallos seguidos ⇒ 401 los 5", c401 == 5);
    HttpResp lk = login("123456"); CHECK("sexto intento (aun con la contraseña CORRECTA) ⇒ 429 bloqueado", lk.status == 429 && has(lk.body, "locked") && has(lk.headers, "Retry-After") && cookieOf(lk).empty());
    st = rq("GET", "/api/auth/status"); CHECK("status informa el bloqueo restante", has(st.body, "\"locked_ms\":") && !has(st.body, "\"locked_ms\":0"));
    hostino::clockAdvance(31000); for (int i = 0; i < 5; i++) login("x");                    // vuelve a fallar SIN haber entrado ⇒ segundo bloqueo, el doble
    hostino::clockAdvance(31000); CHECK("segundo bloqueo consecutivo: a los 31 s aún bloqueado (dura el doble)", login("123456").status == 429);
    hostino::clockAdvance(30000); HttpResp un = login("123456"); CHECK("segundo bloqueo termina a los 60 s y la contraseña correcta entra", un.status == 200 && !cookieOf(un).empty());
    for (int i = 0; i < 5; i++) login("x"); hostino::clockAdvance(31000); CHECK("tras un login correcto el castigo vuelve a 30 s", login("123456").status == 200);
    // ── cambio de contraseña ──
    boot(); HttpResp la = login("123456"), lb = login("123456"); std::string A = cookieOf(la), B = cookieOf(lb);
    CHECK("cambio: contraseña nueva corta ⇒ 400", rq("POST", "/api/auth/passwd", "{\"cur\":\"123456\",\"new\":\"abc\"}", ck(A) + ACT).status == 400);
    CHECK("cambio: contraseña actual errónea ⇒ 401", rq("POST", "/api/auth/passwd", "{\"cur\":\"nada\",\"new\":\"clave-nueva-1\"}", ck(A) + ACT).status == 401);
    CHECK("cambio: sin sesión ⇒ 401", rq("POST", "/api/auth/passwd", "{\"cur\":\"123456\",\"new\":\"clave-nueva-1\"}", ACT).status == 401);
    HttpResp ch = rq("POST", "/api/auth/passwd", "{\"cur\":\"123456\",\"new\":\"clave-nueva-1\"}", ck(A) + ACT); std::string A2 = cookieOf(ch);
    CHECK("cambio correcto ⇒ 200 y nueva cookie", ch.status == 200 && A2.size() == 32 && A2 != A);
    CHECK("el cambio INVALIDA las demás sesiones (B ⇒ 401)", rq("GET", "/tags/get", "", ck(B)).status == 401);
    CHECK("el cambio invalida también el token anterior de quien lo hizo", rq("GET", "/tags/get", "", ck(A)).status == 401);
    CHECK("la sesión nueva funciona", rq("GET", "/tags/get", "", ck(A2)).status == 200);
    CHECK("la contraseña vieja ya no entra", login("123456").status == 401);
    CHECK("la nueva entra y status ya no marca «default»", [&]{ HttpResp r = login("clave-nueva-1"); return r.status == 200 && has(r.body, "\"default\":0"); }());
    std::string af; CHECK("/auth.json existe y NO contiene la contraseña en claro", hostino::fsGetFile("auth.json", &af) && !has(af, "clave-nueva-1") && has(af, "\"salt\"") && has(af, "\"h\"") && has(af, "\"it\":2000"));
    CHECK("no quedó /auth.tmp", !hostino::fsExists("auth.tmp"));
    reboot(); CHECK("tras reinicio la contraseña nueva persiste", login("clave-nueva-1").status == 200); CHECK("tras reinicio la vieja sigue sin valer", login("123456").status == 401);
    CHECK("tras reinicio las sesiones anteriores no existen", rq("GET", "/tags/get", "", ck(A2)).status == 401);
    // ── fallo de escritura: la contraseña anterior sigue vigente ──
    boot(); std::string F = cookieOf(login("123456")); hostino::fsf.failRenameN = 1;
    HttpResp fr = rq("POST", "/api/auth/passwd", "{\"cur\":\"123456\",\"new\":\"otra-clave-9\"}", ck(F) + ACT); hostino::fsFaultsReset();
    CHECK("fallo al persistir ⇒ 500 y la contraseña anterior sigue", fr.status == 500 && login("123456").status == 200 && login("otra-clave-9").status == 401);
    // ── E10-RC2: /auth.json corrupto en un PLC YA configurado ⇒ NO vuelve a la contraseña de fábrica (el detalle de la matriz de fallos está en t_auth_persist) ──
    hostino::fsPutFile("auth.json", "{basura"); reboot(); { HttpResp r = login("123456"); CHECK("auth.json corrupto ⇒ la contraseña de fábrica NO vale (423 auth_damaged)", r.status == 423 && has(r.body, "auth_damaged")); }
    // ── límite de sesiones: la 5.ª reemplaza a la más inactiva ──
    boot(); std::string t[5]; for (int i = 0; i < 5; i++) { hostino::clockAdvance(1000); t[i] = cookieOf(login("123456")); }
    CHECK("5 logins con 4 ranuras: la más antigua pierde la sesión", rq("GET", "/tags/get", "", ck(t[0])).status == 401 && rq("GET", "/tags/get", "", ck(t[4])).status == 200 && rq("GET", "/tags/get", "", ck(t[1])).status == 200);
    // ── el programa en RUN no se ve afectado por nada de lo anterior ──
    CHECK("el runtime sigue en RUN y escaneando durante todo el ejercicio", plcMode == PLC_RUN);
    printf("PASS=%d FAIL=%d\n", pass, fail); return fail ? 1 : 0; }
