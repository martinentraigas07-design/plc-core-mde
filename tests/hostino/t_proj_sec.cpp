// E9.6-D — Seguridad de la persistencia/edición de proyectos SCADA/HMI (handlers HTTP REALES + scada_proj.cpp real), compilado con SCADA_PROJ_PIN="4321".
// Verifica lo que el firmware SÍ ofrece (PIN, bloqueo con retroceso, token aleatorio con vigencia, revocación, límite de tokens inválidos, rechazo de entradas hostiles,
// ausencia del PIN/token en respuestas). NO convierte el PIN ni la cabecera X-PLC-Action en autenticación: el modelo es RED LOCAL DE CONFIANZA (ver docs/Seguridad_persistencia_E9_6.md).
// NO es una prueba en ESP32 físico.
#include "hostino.h"
#include "PLC_CORE_MDE.ino.cpp"
#include "auth_helper.h"
#include <cstdio>
#include <cstring>
#include <cstdlib>
#include <string>
static int pass = 0, fail = 0;
#define CHECK(n, c) do { if (c) pass++; else { fail++; printf("  FALLA: %s (línea %d)\n", n, __LINE__); } } while (0)
using hostino::HttpResp;
static HttpResp rq(const std::string& method, const std::string& path, const std::string& body = "", const std::string& extra = "") {
    std::string r = method + " " + path + " HTTP/1.1\r\nHost: plc\r\n" + extra;
    if (method == "POST" || !body.empty()) r += "Content-Type: application/octet-stream\r\nContent-Length: " + std::to_string(body.size()) + "\r\n";
    r += "\r\n" + body; hostino::netPush(authInj(r));
    for (int i = 0; i < 60; i++) { hostino::clockAdvance(1); server.handleClient(); projTick(hostino::clockGet()); }
    return hostino::netLast();
}
static const char* ACT = "X-PLC-Action: 1\r\n";
static HttpResp post(const std::string& p) { return rq("POST", p, "", ACT); }
static bool has(const std::string& s, const char* k) { return s.find(k) != std::string::npos; }
static long jnum(const std::string& s, const char* key) { std::string k = std::string("\"") + key + "\":"; size_t p = s.find(k); if (p == std::string::npos) return -999999; return strtol(s.c_str() + p + k.size(), 0, 10); }
static unsigned long NOW() { return (unsigned long)hostino::clockGet(); }
static void reset() { hostino::fsRemoveAll(); hostino::fsFaultsReset(); projInit(); projEditLock(0); }
int main() {
    setvbuf(stdout, NULL, _IONBF, 0);
    hostino::fsMount("/tmp/hostino_fs_projsec"); hostino::fsRemoveAll(); hostino::clockSet(100000); setup();
    printf("== E9.6-D seguridad de persistencia (PIN=\"%s\") ==\n", SCADA_PROJ_PIN);
    CHECK("A0 la prueba se compiló con PIN no vacío", SCADA_PROJ_PIN[0] != 0);
    // ── A: PIN y bloqueo ──
    { reset(); uint32_t t = 0;
      CHECK("A1 PIN vacío => bad_pin", projEditArm("", NOW(), &t) == PJ_BAD_PIN);
      CHECK("A2 prefijo del PIN => bad_pin", projEditArm("432", NOW(), &t) == PJ_BAD_PIN);
      CHECK("A3 PIN más largo con el correcto como prefijo => bad_pin", projEditArm("43211", NOW(), &t) == PJ_BAD_PIN);
      CHECK("A4 PIN con minúsculas/otro => bad_pin", projEditArm("4322", NOW(), &t) == PJ_BAD_PIN);
      CHECK("A5 el PIN correcto tras 4 errores habilita (el contador se reinicia)", projEditArm("4321", NOW(), &t) == PJ_OK && t != 0);
      projEditLock(t); }
    { reset(); uint32_t t = 0; for (int i = 0; i < 5; i++) projEditArm("x", NOW(), &t);
      CHECK("A6 5 errores => bloqueo: ni el PIN correcto entra", projEditArm("4321", NOW(), &t) == PJ_LOCKED);
      hostino::clockAdvance(29000); CHECK("A7 a los 29 s sigue bloqueado", projEditArm("4321", NOW(), &t) == PJ_LOCKED);
      hostino::clockAdvance(2000); for (int i = 0; i < 5; i++) projEditArm("x", NOW(), &t);          // segundo bloqueo seguido
      hostino::clockAdvance(31000); CHECK("A8 el SEGUNDO bloqueo seguido dura más que el primero (retroceso): a los 31 s sigue bloqueado", projEditArm("4321", NOW(), &t) == PJ_LOCKED);
      hostino::clockAdvance(40000); uint32_t t2 = 0; CHECK("A9 pasado el bloqueo largo, el PIN correcto habilita", projEditArm("4321", NOW(), &t2) == PJ_OK);
      hostino::clockAdvance(1000); projEditLock(t2); for (int i = 0; i < 5; i++) projEditArm("x", NOW(), &t); hostino::clockAdvance(31000);
      CHECK("A10 tras un acierto el retroceso vuelve al valor inicial (30 s)", projEditArm("4321", NOW(), &t) == PJ_OK); projEditLock(t); }
    // ── B: token ──
    { reset(); uint32_t a = 0, b = 0; projEditArm("4321", NOW(), &a); projEditArm("4321", NOW(), &b);
      CHECK("B1 volver a habilitar entrega OTRO token", a != b);
      CHECK("B2 el token anterior queda REVOCADO", projEditRenew(a, NOW()) == PJ_BAD_TOKEN && projEditRenew(b, NOW()) == PJ_OK);
      CHECK("B3 el token 0 nunca vale", projEditRenew(0, NOW()) == PJ_BAD_TOKEN);
      CHECK("B4 bloquear invalida el token y no se puede reutilizar (anti-repetición)", projEditLock(b) == PJ_OK && projEditRenew(b, NOW()) != PJ_OK);
      projEditArm("4321", NOW(), &a); hostino::clockAdvance(119000); CHECK("B5 a los 119 s el token sigue vigente", projEditRenew(a, NOW()) == PJ_OK);
      hostino::clockAdvance(121000); projTick(NOW()); CHECK("B6 sin uso durante >120 s el token vence", projEditRenew(a, NOW()) == PJ_NOT_EDITING);
      projEditArm("4321", NOW(), &b); CHECK("B7 el token vencido no revive al habilitar de nuevo", projEditRenew(a, NOW()) == PJ_BAD_TOKEN); projEditLock(b); }
    { reset(); hostino::clockSet(4294967295UL - 50000UL); uint32_t t = 0; CHECK("B8 con millis() cerca del desbordamiento de 32 bits se habilita", projEditArm("4321", NOW(), &t) == PJ_OK);
      hostino::clockAdvance(60000); CHECK("B9 …y el token sigue vigente tras el desbordamiento", projEditRenew(t, NOW() & 0xFFFFFFFFUL) == PJ_OK);
      hostino::clockAdvance(130000); projTick(NOW() & 0xFFFFFFFFUL); CHECK("B10 …y vence a los 120 s sin uso también tras el desbordamiento", projEditRenew(t, NOW() & 0xFFFFFFFFUL) != PJ_OK); hostino::clockSet(100000); }
    // ── B': adivinar el token ──
    { reset(); uint32_t t = 0; projEditArm("4321", NOW(), &t); int bad = 0; for (uint32_t g = 1; g <= 9; g++) if (projEditRenew(t + g, NOW()) == PJ_BAD_TOKEN) bad++;
      CHECK("C1 9 tokens inválidos NO revocan al editor legítimo", bad == 9 && projEditRenew(t, NOW()) == PJ_OK);
      for (int i = 0; i < 10; i++) projEditRenew(t + 77 + i, NOW());
      CHECK("C2 10 tokens inválidos seguidos revocan la sesión (fuerza bruta)", !projEditing(NOW()) && projEditRenew(t, NOW()) != PJ_OK);
      uint32_t t2 = 0; CHECK("C3 …y el habilitar queda bloqueado un tiempo", projEditArm("4321", NOW(), &t2) == PJ_LOCKED);
      hostino::clockAdvance(31000); CHECK("C4 …y se recupera al vencer el bloqueo", projEditArm("4321", NOW(), &t2) == PJ_OK); projEditLock(t2); }
    { reset(); uint32_t t = 0; projEditArm("4321", NOW(), &t); for (int i = 0; i < 9; i++) projEditRenew(t + 1 + i, NOW()); projEditRenew(t, NOW()); for (int i = 0; i < 9; i++) projEditRenew(t + 100 + i, NOW());
      CHECK("C5 un acierto reinicia la cuenta de inválidos", projEditing(NOW())); projEditLock(t); }
    // ── H: HTTP real ──
    { reset(); HttpResp i = rq("GET", "/api/v1/proj/info");
      CHECK("H1 /info informa que hay PIN (pin:1) pero nunca lo muestra", jnum(i.body, "pin") == 1 && !has(i.body, "4321"));
      CHECK("H2 habilitar con PIN erróneo en la ruta => 401 y sin token", post("/api/v1/proj/edit/9999").status == 401);
      CHECK("H3 habilitar sin PIN => 401", post("/api/v1/proj/edit").status == 401);
      HttpResp ok = post("/api/v1/proj/edit/4321"); long tok = jnum(ok.body, "tok");
      CHECK("H4 PIN correcto => 200 con token y vigencia, sin repetir el PIN", ok.status == 200 && tok > 0 && !has(ok.body, "4321") && !has(ok.headers, "4321"));
      CHECK("H5 sin X-PLC-Action no habilita (aunque el PIN sea correcto)", rq("POST", "/api/v1/proj/edit/4321").status == 405);
      CHECK("H6 respuestas de error sin eco del PIN ni del token", !has(post("/api/v1/proj/edit/0000").body, "0000") && !has(post(std::string("/api/v1/proj/renew/") + std::to_string(tok + 1)).body, std::to_string(tok + 1).c_str()));
      CHECK("H7 las respuestas llevan Cache-Control: no-store", has(ok.headers, "no-store"));
      post(std::string("/api/v1/proj/lock/") + std::to_string(tok)); }
    // ── X: solicitudes mal formadas / transferencias excesivas ──
    { reset(); long tok = jnum(post("/api/v1/proj/edit/4321").body, "tok"); int worst = 0; const char* bad[] = {
        "/api/v1/proj/begin/-1/10/1/0/0/1/x", "/api/v1/proj/begin/99999999999999999999/10/1/0/0/1/x", "/api/v1/proj/begin/1/2/3", "/api/v1/proj/begin/1/2/3/4/5/6/7/8/9/10",
        "/api/v1/proj/chunk//////", "/api/v1/proj/edit/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "/api/v1/proj/edit/%00", "/api/v1/proj/edit/4321/extra",
        "/api/v1/proj/commit/abc/def", "/api/v1/proj/restore/1/2", "/api/v1/proj/renew/1.5", "/api/v1/proj/../program.json", "/api/v1/proj/begin/1/10/1/0/0/1/a%2e%2e" };
      for (const char* p : bad) { int s = post(p).status; if (s == 200) worst++; }
      CHECK("X1 solicitudes mal formadas nunca devuelven 200 (ni caen: ASan/UBSan activos)", worst == 0);
      std::string huge(5000, 'a'); CHECK("X2 ruta de 5000 caracteres no devuelve 200", rq("POST", "/api/v1/proj/begin/" + huge, "", ACT).status != 200);
      CHECK("X3 declarar un proyecto mayor que el máximo => 413 y sin temporal", post(std::string("/api/v1/proj/begin/") + std::to_string(tok) + "/196609/1/0/0/1700000000000/x").status == 413 && !hostino::fsExists("proj.tmp"));
      CHECK("X4 declarar longitud 0 => 400", post(std::string("/api/v1/proj/begin/") + std::to_string(tok) + "/0/1/0/0/1700000000000/x").status == 400);
      CHECK("X5 tras tantas solicitudes hostiles no quedó transferencia ni archivo temporal", !hostino::fsExists("proj.tmp") && jnum(rq("GET", "/api/v1/proj/info").body, "busy") == 0);
      post(std::string("/api/v1/proj/lock/") + std::to_string(tok)); }
    // ── S: el PLC sigue su ciclo con la persistencia activa ──
    { reset(); uint32_t before = 0; (void)before; for (int i = 0; i < 20; i++) { hostino::clockAdvance(10); plcScan(); } long tok = jnum(post("/api/v1/proj/edit/4321").body, "tok");
      CHECK("S1 habilitar la edición no cambia el modo del PLC ni arma comandos", plcMode == PLC_RUN && !scadaCmdArmed(NOW()));
      post(std::string("/api/v1/proj/lock/") + std::to_string(tok)); }
    printf("PASS=%d FAIL=%d\n", pass, fail);
    return fail ? 1 : 0;
}
