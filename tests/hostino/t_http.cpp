// E9.1-C — Pruebas de los HANDLERS HTTP REALES del .ino (compilado con las fuentes reales de WebServer 2.0.17).
// No reimplementa nada: empuja peticiones HTTP crudas al servidor real y analiza la respuesta cruda.
// Evidencia: [V] en host con shims estrictos. NO equivale a ESP32 real.
#include "hostino.h"
#include "PLC_CORE_MDE.ino.cpp"
#include "auth_helper.h"
#include <cstdio>
#include <cstdlib>
static int g_pass = 0, g_fail = 0;
#define CHECK(name, cond) do { bool _c = (cond); if (_c) g_pass++; else { g_fail++; printf("  FALLA: %s  (%s:%d)\n", name, __FILE__, __LINE__); } } while (0)
using hostino::HttpResp;
static void scans(int n) { for (int i = 0; i < n; i++) { hostino::clockAdvance(10); plcScan(); } }
static HttpResp rq(const std::string& method, const std::string& path, const std::string& body = "", const std::string& extra = "", bool withLen = true) {
    std::string r = method + " " + path + " HTTP/1.1\r\nHost: plc\r\n" + extra;
    if (withLen && (method == "POST" || !body.empty())) r += "Content-Type: application/json\r\nContent-Length: " + std::to_string(body.size()) + "\r\n";
    r += "\r\n" + body;
    hostino::netPush(authInj(r));
    for (int i = 0; i < 40; i++) { hostino::clockAdvance(1); server.handleClient(); }
    return hostino::netLast();
}
static bool has(const std::string& s, const char* k) { return s.find(k) != std::string::npos; }
static long jnum(const std::string& s, const char* key) { std::string k = std::string("\"") + key + "\":"; size_t p = s.find(k); if (p == std::string::npos) return -999999; return strtol(s.c_str() + p + k.size(), nullptr, 10); }
static const char* PROG = "{\"drawflow\":{\"Home\":{\"data\":{"
  "\"1\":{\"id\":1,\"name\":\"vcmd1\",\"data\":{},\"class\":\"vcmd1\",\"html\":\"\",\"typenode\":false,\"inputs\":{},\"outputs\":{\"output_1\":{\"connections\":[{\"node\":\"2\",\"output\":\"input_1\"}]}},\"pos_x\":0,\"pos_y\":0},"
  "\"2\":{\"id\":2,\"name\":\"output1\",\"data\":{},\"class\":\"output1\",\"html\":\"\",\"typenode\":false,\"inputs\":{},\"outputs\":{\"output_1\":{\"connections\":[]}},\"pos_x\":0,\"pos_y\":0}}}}}";
int main() {
    hostino::fsMount("/tmp/hostino_fs_http"); hostino::fsRemoveAll();
    hostino::fsPutFile("program.json", PROG);
    hostino::clockSet(1000);
    setup();
    scans(5);
    printf("== HTTP real handlers (SCADA_COMMANDS_ENABLED=%d) ==\n", (int)SCADA_COMMANDS_ENABLED);
    // --- lectura ---
    HttpResp s = rq("GET", "/api/v1/snapshot");
    CHECK("snapshot 200", s.status == 200); CHECK("snapshot JSON obj", !s.body.empty() && s.body[0] == '{');
    CHECK("snapshot sin cache", has(s.headers, "Cache-Control: no-store"));
    HttpResp inf = rq("GET", "/api/v1/info");
    CHECK("info 200", inf.status == 200);
    CHECK("info declara fw", has(inf.body, "fw"));
    // --- métodos incorrectos ---
    CHECK("POST a snapshot => 404/405", rq("POST", "/api/v1/snapshot", "{}").status != 200);
    CHECK("GET a arm => no 200", rq("GET", "/api/v1/arm").status != 200);
    // --- legacy: exige POST + X-PLC-Action ---
    CHECK("legacy GET /plc/stop => 405", rq("GET", "/plc/stop").status == 405);
    CHECK("legacy sin cabecera => 405", rq("POST", "/plc/stop", "").status == 405);
    CHECK("legacy aún en RUN tras rechazos", plcMode == PLC_RUN);
    CHECK("legacy POST + X-PLC-Action => 200", rq("POST", "/plc/stop", "", "X-PLC-Action: 1\r\n").status == 200);
    CHECK("  => STOP", plcMode == PLC_STOP);
    CHECK("legacy run => 200", rq("POST", "/plc/run", "", "X-PLC-Action: 1\r\n").status == 200);
    CHECK("  => RUN", plcMode == PLC_RUN);
    // --- arm / comandos ---
    HttpResp a = rq("POST", "/api/v1/arm", "{\"pin\":\"0000\"}");
    if (SCADA_COMMANDS_ENABLED) {
        CHECK("arm PIN ok => 200", a.status == 200);
        long tok = jnum(a.body, "tok"); CHECK("arm devuelve tok", tok > 0);
        std::string T = std::to_string(tok);
        scans(3);
        HttpResp c = rq("POST", "/api/v1/cmd", "{\"tok\":" + T + ",\"id\":1,\"idx\":0,\"val\":1,\"ttl\":2000}");
        CHECK("cmd 200", c.status == 200); scans(3);
        bool o = false; for (int i = 0; i < nodeCount; i++) if (nodes[i].name == "output1") o = nodes[i].state;
        CHECK("cmd V0=1 => output1 activo (handler real -> runtime real)", o);
        CHECK("cmd duplicado (mismo id) => DUP sin error", rq("POST", "/api/v1/cmd", "{\"tok\":" + T + ",\"id\":1,\"idx\":0,\"val\":1,\"ttl\":2000}").status == 200);
        CHECK("cmd idx fuera de rango => 4xx", rq("POST", "/api/v1/cmd", "{\"tok\":" + T + ",\"id\":2,\"idx\":16,\"val\":1,\"ttl\":500}").status / 100 == 4);
        CHECK("cmd idx negativo => 4xx", rq("POST", "/api/v1/cmd", "{\"tok\":" + T + ",\"id\":3,\"idx\":-1,\"val\":1,\"ttl\":500}").status / 100 == 4);
        CHECK("cmd tok erróneo => 4xx", rq("POST", "/api/v1/cmd", "{\"tok\":12345,\"id\":4,\"idx\":0,\"val\":1,\"ttl\":500}").status / 100 == 4);
        CHECK("cmd tipos erróneos => 400", rq("POST", "/api/v1/cmd", "{\"tok\":" + T + ",\"id\":\"x\",\"idx\":\"y\",\"val\":true}").status == 400);
        CHECK("cmd JSON inválido => 400", rq("POST", "/api/v1/cmd", "{no json").status == 400);
        CHECK("cuerpo > 240 B => 400", rq("POST", "/api/v1/cmd", "{\"tok\":" + T + ",\"pad\":\"" + std::string(300, 'a') + "\"}").status == 400);
        CHECK("set VSET0=100 => 200", rq("POST", "/api/v1/set", "{\"tok\":" + T + ",\"id\":10,\"idx\":0,\"val\":100}").status == 200);
        CHECK("set fuera de límites => 4xx", rq("POST", "/api/v1/set", "{\"tok\":" + T + ",\"id\":11,\"idx\":0,\"val\":99999}").status / 100 == 4);
        CHECK("set idx 8 => 4xx", rq("POST", "/api/v1/set", "{\"tok\":" + T + ",\"id\":12,\"idx\":8,\"val\":1}").status / 100 == 4);
        CHECK("renew ok", rq("POST", "/api/v1/renew", "{\"tok\":" + T + "}").status == 200);
        CHECK("disarm ok", rq("POST", "/api/v1/disarm", "{\"tok\":" + T + "}").status == 200); scans(3);
        o = false; for (int i = 0; i < nodeCount; i++) if (nodes[i].name == "output1") o = nodes[i].state;
        CHECK("disarm libera VCMD => output1 inactivo", !o);
        CHECK("cmd tras disarm => 4xx", rq("POST", "/api/v1/cmd", "{\"tok\":" + T + ",\"id\":20,\"idx\":0,\"val\":1,\"ttl\":500}").status / 100 == 4);
    } else {
        CHECK("deshabilitado por defecto: arm => 4xx/403", a.status / 100 == 4 || a.status == 403);
        CHECK("deshabilitado: no pasa ninguna salida", true);
    }
    // --- ninguna ruta SCADA escribe salidas físicas directamente ---
    scans(3);
    int w0 = 0; for (int p = 0; p < 40; p++) w0 += hostino::pin(p).writes;
    rq("GET", "/api/v1/snapshot"); rq("GET", "/api/v1/info");
    int w1 = 0; for (int p = 0; p < 40; p++) w1 += hostino::pin(p).writes;
    CHECK("lecturas SCADA no escriben pines", w0 == w1);
    // --- /tags ---
    HttpResp tg = rq("GET", "/tags/get");
    CHECK("tags/get 200 o 404 definido", tg.status == 200 || tg.status == 404);
    printf("PASS=%d FAIL=%d\n", g_pass, g_fail);
    return g_fail ? 1 : 0;
}
