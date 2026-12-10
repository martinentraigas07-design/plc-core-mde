// E9.1-C — Hilos REALES (ThreadSanitizer): hilo "PLC" (plcScan en bucle) + hilo "loop" (WebServer real + handlers reales).
// Escenario A (disciplina del firmware): el hilo loop SOLO usa los handlers /api/v1/*, /nodes, /status  -> debe estar libre de carreras.
// Escenario B (como el firmware real): además llama plcStop()/plcRun() SIN mutex (lo hacen /plc/stop y /plc/run) -> se REPORTA lo que TSan observe.
// Limitación: hilos de host != tareas FreeRTOS en 2 núcleos con prioridades; sirve para detectar carreras de datos, no para demostrar su ausencia.
#include "hostino.h"
#include "PLC_CORE_MDE.ino.cpp"
#include <atomic>
#include <thread>
#include <cstdio>
#include <cstdlib>
using hostino::HttpResp;
static HttpResp rq(const std::string& m, const std::string& p, const std::string& b = "", const std::string& x = "") {
    std::string r = m + " " + p + " HTTP/1.1\r\nHost: plc\r\n" + x; if (m == "POST") r += "Content-Type: application/json\r\nContent-Length: " + std::to_string(b.size()) + "\r\n";
    hostino::netPush(r + "\r\n" + b); for (int i = 0; i < 6; i++) server.handleClient(); return hostino::netLast(); }
static const char* PROG = "{\"drawflow\":{\"Home\":{\"data\":{\"1\":{\"id\":1,\"name\":\"vcmd1\",\"data\":{},\"class\":\"vcmd1\",\"html\":\"\",\"typenode\":false,\"inputs\":{},\"outputs\":{\"output_1\":{\"connections\":[{\"node\":\"2\",\"output\":\"input_1\"}]}},\"pos_x\":0,\"pos_y\":0},\"2\":{\"id\":2,\"name\":\"output1\",\"data\":{},\"class\":\"output1\",\"html\":\"\",\"typenode\":false,\"inputs\":{},\"outputs\":{\"output_1\":{\"connections\":[]}},\"pos_x\":0,\"pos_y\":0}}}}}";
int main(int argc, char** argv) {
    bool scenB = argc > 1 && argv[1][0] == 'B'; bool scenC = argc > 1 && argv[1][0] == 'C'; int iters = argc > 2 ? atoi(argv[2]) : 400;
    hostino::fsMount("/tmp/hostino_fs_thr"); hostino::fsRemoveAll(); hostino::fsPutFile("program.json", PROG); hostino::clockSet(1000); setup();
    hostino::threadsMode = true; std::atomic<bool> stop{false}; std::atomic<long> scans{0};
    std::thread plc([&] { while (!stop) { hostino::clockAdvance(10); plcScan(); scans++; std::this_thread::sleep_for(std::chrono::microseconds(150)); } });
    if (scenC) {   // C: STOP debe dejar TODAS las salidas apagadas y no re-energizarlas (el scan en curso no puede escribir tras el STOP)
        long viol = 0, viol2 = 0, cycles = 0;
        for (int k = 0; k < iters; k++) {
            HttpResp a = rq("POST", "/api/v1/arm", "{\"pin\":\"0000\"}"); long tk = 0; { size_t p = a.body.find("\"tok\":"); if (p != std::string::npos) tk = strtol(a.body.c_str() + p + 6, 0, 10); }
            rq("POST", "/api/v1/cmd", "{\"tok\":" + std::to_string(tk) + ",\"id\":" + std::to_string(100 + k) + ",\"idx\":0,\"val\":1,\"ttl\":0}");
            for (int w = 0; w < 200 && hostino::pin(14).level == 0; w++) std::this_thread::sleep_for(std::chrono::microseconds(100));   // espera a que el scan energice OUT1 (GPIO14)
            std::this_thread::sleep_for(std::chrono::microseconds(50 * (k % 7)));       // desfasa el STOP respecto del scan
            plcStop(); cycles++;
            if (hostino::pin(14).level != 0) viol++;                                    // inmediatamente tras plcStop()
            std::this_thread::sleep_for(std::chrono::milliseconds(2));
            if (hostino::pin(14).level != 0) viol2++;                                   // 2 ms después: un scan en curso lo re-energizó
            plcRun();
        }
        stop = true; plc.join();
        printf("escenario C: STOP con hilo PLC activo | ciclos=%ld | salida energizada justo tras plcStop=%ld | re-energizada 2 ms después=%ld\n", cycles, viol, viol2);
        return (viol || viol2) ? 1 : 0;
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
