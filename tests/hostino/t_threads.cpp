// E9.1-C — Hilos REALES (ThreadSanitizer): hilo "PLC" (plcScan en bucle) + hilo "loop" (WebServer real + handlers reales).
// Escenario A (disciplina del firmware): el hilo loop SOLO usa los handlers /api/v1/*, /nodes, /status  -> debe estar libre de carreras.
// Escenario B (como el firmware real): además llama plcStop()/plcRun() SIN mutex (lo hacen /plc/stop y /plc/run) -> se REPORTA lo que TSan observe.
// Limitación: hilos de host != tareas FreeRTOS en 2 núcleos con prioridades; sirve para detectar carreras de datos, no para demostrar su ausencia.
#include "hostino.h"
#include "PLC_CORE_MDE.ino.cpp"
#include "auth_helper.h"
#include <atomic>
#include <thread>
#include <cstdio>
#include <cstdlib>
using hostino::HttpResp;
static HttpResp rq(const std::string& m, const std::string& p, const std::string& b = "", const std::string& x = "") {
    std::string r = m + " " + p + " HTTP/1.1\r\nHost: plc\r\n" + x; if (m == "POST") r += "Content-Type: application/json\r\nContent-Length: " + std::to_string(b.size()) + "\r\n";
    hostino::netPush(authInj(r + "\r\n" + b)); for (int i = 0; i < 6; i++) server.handleClient(); return hostino::netLast(); }
static const int GP[4] = { 14, 27, 26, 25 };
static const char* PROG = "{\"drawflow\":{\"Home\":{\"data\":{\"1\":{\"id\":1,\"name\":\"vcmd1\",\"data\":{},\"class\":\"vcmd1\",\"html\":\"\",\"typenode\":false,\"inputs\":{},\"outputs\":{\"output_1\":{\"connections\":[{\"node\":\"2\",\"output\":\"input_1\"}]}},\"pos_x\":0,\"pos_y\":0},\"2\":{\"id\":2,\"name\":\"output1\",\"data\":{},\"class\":\"output1\",\"html\":\"\",\"typenode\":false,\"inputs\":{},\"outputs\":{\"output_1\":{\"connections\":[]}},\"pos_x\":0,\"pos_y\":0}}}}}";
static std::string nodeJ(int id, const char* name, const std::string& data, const std::string& conns) {
    char b[700]; snprintf(b, sizeof b, "\"%d\":{\"id\":%d,\"name\":\"%s\",\"data\":{%s},\"class\":\"%s\",\"html\":\"\",\"typenode\":false,\"inputs\":{},\"outputs\":{\"output_1\":{\"connections\":[%s]}},\"pos_x\":0,\"pos_y\":0}", id, id, name, data.c_str(), name, conns.c_str());
    return b; }
static std::string progE(int pwmMask, int digMask) {   // PWM por analog1 (canales en pwmMask), salidas digitales por input1 (digMask)
    std::string ac, ic, rest; int id = 10;
    for (int c = 0; c < 4; c++) if (pwmMask >> c & 1) { int n = id++; char cb[80]; snprintf(cb, sizeof cb, "{\"node\":\"%d\",\"output\":\"input_1\"}", n); ac += (ac.empty() ? "" : ",") + std::string(cb); rest += "," + nodeJ(n, "pwm", "\"out\":\"" + std::to_string(c) + "\"", ""); }
    for (int c = 0; c < 4; c++) if (digMask >> c & 1) { int n = id++; char cb[80]; snprintf(cb, sizeof cb, "{\"node\":\"%d\",\"output\":\"input_1\"}", n); ic += (ic.empty() ? "" : ",") + std::string(cb); rest += "," + nodeJ(n, ("output" + std::to_string(c + 1)).c_str(), "", ""); }
    return "{\"drawflow\":{\"Home\":{\"data\":{" + nodeJ(1, "analog1", "", ac) + "," + nodeJ(2, "input1", "", ic) + rest + "}}}}"; }
int main(int argc, char** argv) {
    bool scenB = argc > 1 && argv[1][0] == 'B'; bool scenC = argc > 1 && argv[1][0] == 'C'; int iters = argc > 2 ? atoi(argv[2]) : 400;
    hostino::fsMount("/tmp/hostino_fs_thr"); hostino::fsRemoveAll(); hostino::fsPutFile("program.json", (argc > 1 && argv[1][0] == 'E') ? progE(15, 0) : std::string(PROG)); hostino::clockSet(1000); setup();
    if (argc > 1 && argv[1][0] == 'E') { hostino::pin(36).adc = 3000; hostino::pin(21).level = 1; }   // entradas fijas ANTES de crear el hilo (el shim de pines no sincroniza accesos cruzados)
    hostino::threadsMode = true; std::atomic<bool> stop{false}; std::atomic<long> scans{0};
    std::thread plc([&] { while (!stop) { hostino::clockAdvance(10); plcScan(); scans++; std::this_thread::sleep_for(std::chrono::microseconds(150)); } });
    if (scenC) {   // C: STOP debe dejar TODAS las salidas apagadas y no re-energizarlas (el scan en curso no puede escribir tras el STOP)
        long viol = 0, viol2 = 0, cycles = 0;
        for (int k = 0; k < iters; k++) {
            HttpResp a = rq("POST", "/api/v1/arm", "{\"pin\":\"0000\"}"); long tk = 0; { size_t p = a.body.find("\"tok\":"); if (p != std::string::npos) tk = strtol(a.body.c_str() + p + 6, 0, 10); }
            rq("POST", "/api/v1/cmd", "{\"tok\":" + std::to_string(tk) + ",\"id\":" + std::to_string(100 + k) + ",\"idx\":0,\"val\":1,\"ttl\":0}");
            for (int w = 0; w < 200 && hostino::pinLevelSafe(14) == 0; w++) std::this_thread::sleep_for(std::chrono::microseconds(100));   // espera a que el scan energice OUT1 (GPIO14)
            std::this_thread::sleep_for(std::chrono::microseconds(50 * (k % 7)));       // desfasa el STOP respecto del scan
            plcStop(); cycles++;
            if (hostino::pinLevelSafe(14) != 0) viol++;                                    // inmediatamente tras plcStop()
            std::this_thread::sleep_for(std::chrono::milliseconds(2));
            if (hostino::pinLevelSafe(14) != 0) viol2++;                                   // 2 ms después: un scan en curso lo re-energizó
            plcRun();
        }
        stop = true; plc.join();
        printf("escenario C: STOP con hilo PLC activo | ciclos=%ld | salida energizada justo tras plcStop=%ld | re-energizada 2 ms después=%ld\n", cycles, viol, viol2);
        return (viol || viol2) ? 1 : 0;
    }
    if (argc > 1 && argv[1][0] == 'E') {   // E (E10-RC2): STOP/RUN/recarga CONCURRENTES con escrituras PWM + digitales reales. Tras un STOP CONFIRMADO no puede haber NINGUNA escritura física posterior.
        long cycles = 0, confirmed = 0, pend = 0, writesAfter = 0, hwBad = 0, reloads = 0;
        for (int k = 0; k < iters; k++) {
            for (int w = 0; w < 100 && hostino::ledcWritesSafe(k & 3) == 0; w++) std::this_thread::sleep_for(std::chrono::microseconds(100));
            std::this_thread::sleep_for(std::chrono::microseconds(40 * (k % 9)));
            plcStop(); cycles++;
            if (plcOutputsState() == 1) { confirmed++;
                uint64_t w0 = 0, g0 = 0; for (int c = 0; c < 4; c++) { w0 += hostino::ledcWritesSafe(c); g0 += hostino::pinWritesSafe(GP[c]); }
                std::this_thread::sleep_for(std::chrono::milliseconds(2));
                uint64_t w1 = 0, g1 = 0; for (int c = 0; c < 4; c++) { w1 += hostino::ledcWritesSafe(c); g1 += hostino::pinWritesSafe(GP[c]); }
                if (w1 != w0 || g1 != g0) writesAfter++;
                for (int c = 0; c < 4; c++) if (hostino::ledcDutySafe(c) != 0 || hostino::pinLevelSafe(GP[c]) != 0) hwBad++; }
            else { pend++; for (int w = 0; w < 50 && plcOutputsState() != 1; w++) { plcOutputsServicePending(); std::this_thread::sleep_for(std::chrono::microseconds(200)); } }
            if (k % 40 == 20) { hostino::fsPutFile("program.json", progE(5 + (k / 40 % 3), 2)); plcReload(); reloads++; } else plcRun();
        }
        stop = true; plc.join(); plcStop();
        printf("escenario E: STOP/RUN/recarga concurrentes con PWM | ciclos=%ld confirmados=%ld pendientes=%ld recargas=%ld | escrituras físicas tras STOP confirmado=%ld | hardware≠0 tras confirmar=%ld\n", cycles, confirmed, pend, reloads, writesAfter, hwBad);
        return (writesAfter == 0 && hwBad == 0 && plcOutputsState() == 1) ? 0 : 1;
    }
    if (argc > 1 && argv[1][0] == 'D') {   // D (E9.1-D R2): "led" cambia la intención WiFi y lee estado mientras "loop" (único dueño de WebServer/WiFi) atiende y concilia el AP
        std::thread led([&] { long n = 0; while (!stop) { if (++n % 20 == 0) wifiToggle(); volatile bool up = apIsUp(); volatile int m = (int)plcModeGet(); (void)up; (void)m; std::this_thread::sleep_for(std::chrono::microseconds(80)); } });
        long up = 0, down = 0;
        for (int k = 0; k < iters; k++) { rq("GET", "/status"); loop(); if (apIsUp()) up++; else down++; if (k % 97 == 50) { plcStop(); plcRun(); } }
        stop = true; led.join(); plc.join();
        if (!wifiWanted()) wifiToggle(); loop(); bool recovered = apIsUp();
        if (wifiWanted()) { wifiToggle(); loop(); } bool off = !apIsUp(); if (!wifiWanted()) { wifiToggle(); loop(); }
        printf("escenario D: AP centralizado en loop() | iteraciones=%d | con AP=%ld sin AP=%ld | vuelve a levantar=%d | baja a pedido=%d | mutex libre=%d\n", iters, up, down, (int)recovered, (int)off, (int)!hostino::mutexIsHeld((void*)plcMutex));
        return (recovered && off && !hostino::mutexIsHeld((void*)plcMutex) && up > 0 && down > 0) ? 0 : 1;
    }
    long ok = 0, busy = 0, other = 0;
    HttpResp a = rq("POST", "/api/v1/arm", "{\"pin\":\"0000\"}"); long tok = 0; { size_t p = a.body.find("\"tok\":"); if (p != std::string::npos) tok = strtol(a.body.c_str() + p + 6, 0, 10); }
    for (int k = 0; k < iters; k++) {
        std::string T = std::to_string(tok); HttpResp r;
        switch (k % 6) {
            case 0: r = rq("GET", "/api/v1/snapshot"); break;
            case 1: r = rq("POST", "/api/v1/cmd", "{\"tok\":" + T + ",\"id\":" + std::to_string(10 + k) + ",\"idx\":0,\"val\":" + std::to_string(k & 1) + ",\"ttl\":0}"); break;
            case 2: r = rq("POST", "/api/v1/set", "{\"tok\":" + T + ",\"id\":" + std::to_string(5000 + k) + ",\"idx\":2,\"val\":" + std::to_string(k) + "}"); break;
            case 3: r = rq("GET", "/nodes"); break;
            case 4: r = rq("GET", "/status"); break;
            default: r = rq("POST", "/api/v1/renew", "{\"tok\":" + T + "}"); break; }
        if (r.status == 200) ok++; else if (r.status == 503) busy++; else other++;
        if (scenB && k % 50 == 25) { plcStop(); std::this_thread::sleep_for(std::chrono::microseconds(300)); plcRun(); HttpResp a2 = rq("POST", "/api/v1/arm", "{\"pin\":\"0000\"}"); size_t p = a2.body.find("\"tok\":"); if (p != std::string::npos) tok = strtol(a2.body.c_str() + p + 6, 0, 10); }
    }
    stop = true; plc.join();
    printf("escenario %c: hilos reales | scans=%ld | respuestas 200=%ld 503(busy)=%ld otras=%ld | mutex libre al final=%d\n", scenB ? 'B' : 'A', (long)scans, ok, busy, other, (int)!hostino::mutexIsHeld((void*)plcMutex));
    return hostino::mutexIsHeld((void*)plcMutex) ? 1 : 0;
}
