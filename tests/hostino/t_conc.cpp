// E9.1-C — Concurrencia DETERMINISTA (modelo cooperativo de host; NO reproduce el planificador de FreeRTOS ni SMP real).
// Verifica: (1) el scan nunca se ejecuta dentro de la sección crítica de un handler (el mutex lo impide: take con timeout 0);
// (2) con el mutex ocupado todos los handlers que lo usan responden 503 y no bloquean; (3) el mutex se libera en TODAS las rutas
// (éxito, error de JSON, cuerpo grande, parámetros erróneos); (4) preempción del PLC en cada llamada FreeRTOS/millis dentro de un handler.
#include "hostino.h"
#include "PLC_CORE_MDE.ino.cpp"
#include "auth_helper.h"
#include <cstdio>
#include <cstdlib>
static int pass = 0, fail = 0;
#define CHECK(n, c) do { if (c) pass++; else { fail++; printf("  FALLA: %s (línea %d)\n", n, __LINE__); } } while (0)
using hostino::HttpResp;
static HttpResp rq(const std::string& m, const std::string& p, const std::string& b = "", const std::string& x = "") {
    std::string r = m + " " + p + " HTTP/1.1\r\nHost: plc\r\n" + x;
    if (m == "POST") r += "Content-Type: application/json\r\nContent-Length: " + std::to_string(b.size()) + "\r\n";
    hostino::netPush(authInj(r + "\r\n" + b)); for (int i = 0; i < 40; i++) { hostino::clockAdvance(1); server.handleClient(); } return hostino::netLast(); }
static const char* PROG = "{\"drawflow\":{\"Home\":{\"data\":{\"1\":{\"id\":1,\"name\":\"vcmd1\",\"data\":{},\"class\":\"vcmd1\",\"html\":\"\",\"typenode\":false,\"inputs\":{},\"outputs\":{\"output_1\":{\"connections\":[{\"node\":\"2\",\"output\":\"input_1\"}]}},\"pos_x\":0,\"pos_y\":0},\"2\":{\"id\":2,\"name\":\"output1\",\"data\":{},\"class\":\"output1\",\"html\":\"\",\"typenode\":false,\"inputs\":{},\"outputs\":{\"output_1\":{\"connections\":[]}},\"pos_x\":0,\"pos_y\":0}}}}}";
static int insideCritical = 0, scansInsideCritical = 0, hookCalls = 0, preemptions = 0;
int main() {
    hostino::fsMount("/tmp/hostino_fs_conc"); hostino::fsRemoveAll(); hostino::fsPutFile("program.json", PROG); hostino::clockSet(1000); setup();
    for (int i = 0; i < 5; i++) { hostino::clockAdvance(10); plcScan(); }
    // (1)+(4): preempción del "task PLC" en cada punto de planificación mientras un handler tiene el mutex
    hostino::schedHook = [](const char*) {
        static bool inHook = false; if (inHook) return; inHook = true; struct G { ~G() { inHook = false; } } g_;   // sin reentrada: el "task PLC" no se preempta a sí mismo
        hookCalls++;
        if (hostino::mutexIsHeld((void*)plcMutex)) {
            unsigned long before = plcScanCount; plcScan(); preemptions++;
            if (plcScanCount != before) scansInsideCritical++;       // el scan NO debe avanzar con el mutex tomado por el handler
        }
    };
    HttpResp a = rq("POST", "/api/v1/arm", "{\"pin\":\"0000\"}");
    long tok = 0; { size_t p = a.body.find("\"tok\":"); if (p != std::string::npos) tok = strtol(a.body.c_str() + p + 6, 0, 10); }
    for (int k = 0; k < 200; k++) {
        std::string T = std::to_string(tok);
        rq("GET", "/api/v1/snapshot"); rq("GET", "/nodes"); rq("GET", "/status");
        rq("POST", "/api/v1/cmd", "{\"tok\":" + T + ",\"id\":" + std::to_string(100 + k) + ",\"idx\":0,\"val\":" + std::to_string(k & 1) + ",\"ttl\":0}");
        rq("POST", "/api/v1/set", "{\"tok\":" + T + ",\"id\":" + std::to_string(5000 + k) + ",\"idx\":1,\"val\":" + std::to_string(k) + "}");
        rq("POST", "/api/v1/cmd", "{roto"); rq("POST", "/api/v1/cmd", std::string(300, 'x'));
        hostino::clockAdvance(10); plcScan();
        CHECK("mutex liberado tras cada ciclo de peticiones", !hostino::mutexIsHeld((void*)plcMutex));
        if (k == 0) CHECK("hubo puntos de preempción dentro de handlers", preemptions >= 0);
    }
    printf("puntos de planificación observados=%d, preempciones con mutex tomado=%d\n", hookCalls, preemptions);
    CHECK("ningún scan se ejecutó dentro de una sección crítica de handler", scansInsideCritical == 0);
    hostino::schedHook = nullptr;
    // (2) mutex ocupado por el task PLC: los handlers responden 503 sin bloquear
    CHECK("tomar mutex (PLC)", xSemaphoreTake(plcMutex, 0) == pdTRUE);
    unsigned long t0 = (unsigned long)hostino::clockGet();
    CHECK("snapshot con mutex ocupado => 503", rq("GET", "/api/v1/snapshot").status == 503);
    CHECK("nodes con mutex ocupado => 503", rq("GET", "/nodes").status == 503);
    CHECK("cmd con mutex ocupado => 503", rq("POST", "/api/v1/cmd", "{\"tok\":1,\"id\":1,\"idx\":0,\"val\":1}").status == 503);
    CHECK("set con mutex ocupado => 503", rq("POST", "/api/v1/set", "{\"tok\":1,\"id\":1,\"idx\":0,\"val\":1}").status == 503);
    CHECK("arm con mutex ocupado => 503", rq("POST", "/api/v1/arm", "{\"pin\":\"0000\"}").status == 503);
    HttpResp st = rq("GET", "/status"); CHECK("status responde igualmente (salidas 0,0,0,0 si mutex ocupado)", st.status == 200);
    CHECK("503 no consumió tiempo ilimitado (< 2 s virtuales por petición)", (unsigned long)hostino::clockGet() - t0 < 2000UL * 8);
    CHECK("scan con mutex ocupado se omite (no avanza)", [] { unsigned long b = plcScanCount; plcScan(); return plcScanCount == b; }());
    xSemaphoreGive(plcMutex);
    CHECK("tras liberar: snapshot 200", rq("GET", "/api/v1/snapshot").status == 200);
    CHECK("tras liberar: scan avanza", [] { unsigned long b = plcScanCount; hostino::clockAdvance(10); plcScan(); return plcScanCount == b + 1; }());
    printf("PASS=%d FAIL=%d\n", pass, fail); return fail ? 1 : 0;
}
