// E10-S2 (A.1) — STOP apaga las 4 salidas locales, digitales y PWM, con el firmware REAL (plc_control.cpp, plc_io.cpp, plc_runtime.cpp) y GPIO/LEDC simulados.
// Se verifica tanto lo informado (plcPwmApplied/plcPwmActive) como el estado del hardware simulado (nivel del GPIO y duty del canal LEDC).
// NO es una parada de emergencia certificada y NO es una compilación para ESP32.
#include "hostino.h"
#include "PLC_CORE_MDE.ino.cpp"
#include <cstdio>
#include <cstring>
#include <string>
static int pass = 0, fail = 0;
#define CHECK(n, c) do { if (c) pass++; else { fail++; printf("  FALLA: %s (línea %d)\n", n, __LINE__); } } while (0)
static const int GPIO[4] = { 14, 27, 26, 25 };
static std::string node(int id, const char* name, const std::string& data, const std::string& conns) {
    char b[700]; snprintf(b, sizeof b, "\"%d\":{\"id\":%d,\"name\":\"%s\",\"data\":{%s},\"class\":\"%s\",\"html\":\"\",\"typenode\":false,\"inputs\":{},\"outputs\":{\"output_1\":{\"connections\":[%s]}},\"pos_x\":0,\"pos_y\":0}", id, id, name, data.c_str(), name, conns.c_str());
    return b; }
static std::string conn(int to) { char b[80]; snprintf(b, sizeof b, "{\"node\":\"%d\",\"output\":\"input_1\"}", to); return b; }
// mask = canales PWM (alimentados por analog1); digMask = canales digitales (alimentados por input1)
static std::string prog(int pwmMask, int digMask) {
    std::string nodes; int id = 10;
    nodes += node(1, "analog1", "", ""); std::string ac, ic;
    std::string rest;
    for (int c = 0; c < 4; c++) if (pwmMask >> c & 1) { int nid = id++; ac += (ac.empty() ? "" : ",") + conn(nid); rest += "," + node(nid, "pwm", "\"out\":\"" + std::to_string(c) + "\"", ""); }
    for (int c = 0; c < 4; c++) if (digMask >> c & 1) { int nid = id++; ic += (ic.empty() ? "" : ",") + conn(nid); rest += "," + node(nid, ("output" + std::to_string(c + 1)).c_str(), "", ""); }
    nodes = node(1, "analog1", "", ac) + "," + node(2, "input1", "", ic) + rest;
    return "{\"drawflow\":{\"Home\":{\"data\":{" + nodes + "}}}}"; }
static void setInput(bool on) { for (int p = 0; p < 40; p++) { auto& s = hostino::pin(p); if (s.mode == INPUT || s.mode == INPUT_PULLUP || s.mode == INPUT_PULLDOWN) if (p == 21) s.level = on; } }
static void scans(int n) { for (int i = 0; i < n; i++) { hostino::clockAdvance(10); plcScan(); } }
static void boot(const std::string& p) { hostino::pinsReset(); hostino::fsMount("/tmp/hostino_fs_sp"); hostino::fsRemoveAll(); hostino::fsPutFile("program.json", p); hostino::clockSet(1000); setup(); }
static bool allOff() { for (int c = 0; c < 4; c++) if (hostino::pin(GPIO[c]).level != 0 || hostino::ledc(c).duty != 0 || plcPwmApplied(c) != 0) return false; return true; }
int main() {
    const int LV[5] = { 0, 1024, 2048, 3072, 4095 };   // 0, 25, 50, 75, 100 %
    // 1) cada canal PWM individualmente, a 0/25/50/75/100 %: RUN aplica, STOP → 0 (GPIO, LEDC e informado), RUN retoma
    for (int c = 0; c < 4; c++) for (int k = 0; k < 5; k++) {
        boot(prog(1 << c, 0)); hostino::pin(36).adc = LV[k]; plcRun(); scans(4);
        char n[160];
        snprintf(n, sizeof n, "canal Y%d %d%%: RUN aplica duty %d (LEDC e informado)", c + 1, k * 25, LV[k]); CHECK(n, hostino::ledc(c).duty == (uint32_t)LV[k] && plcPwmApplied(c) == LV[k] && plcPwmActive(c));
        plcStop();
        snprintf(n, sizeof n, "canal Y%d %d%%: STOP ⇒ duty 0 en LEDC, informado 0 y GPIO bajo", c + 1, k * 25); CHECK(n, hostino::ledc(c).duty == 0 && plcPwmApplied(c) == 0 && hostino::pin(GPIO[c]).level == 0);
        snprintf(n, sizeof n, "canal Y%d %d%%: la configuración PWM se conserva (canal LEDC adjunto, marcado PWM)", c + 1, k * 25); CHECK(n, hostino::ledc(c).setup && hostino::ledc(c).attachedPin == GPIO[c] && plcPwmActive(c));
        scans(5); if(!allOff()) printf("dbg c=%d k=%d: lvl %d %d %d %d duty %u %u %u %u app %d\n",c,k,hostino::pin(14).level,hostino::pin(27).level,hostino::pin(26).level,hostino::pin(25).level,hostino::ledc(0).duty,hostino::ledc(1).duty,hostino::ledc(2).duty,hostino::ledc(3).duty,plcPwmApplied(c)), printf("  app %d %d %d %d\n",plcPwmApplied(0),plcPwmApplied(1),plcPwmApplied(2),plcPwmApplied(3)); CHECK("scans en STOP no reenergizan", allOff());
        plcRun(); scans(4);
        snprintf(n, sizeof n, "canal Y%d %d%%: RUN retoma el duty calculado", c + 1, k * 25); CHECK(n, hostino::ledc(c).duty == (uint32_t)LV[k] && plcPwmApplied(c) == LV[k]);
    }
    // 2) cuatro canales PWM simultáneos
    for (int k = 0; k < 5; k++) { boot(prog(15, 0)); hostino::pin(36).adc = LV[k]; plcRun(); scans(4);
        bool ok = true; for (int c = 0; c < 4; c++) ok &= hostino::ledc(c).duty == (uint32_t)LV[k]; CHECK("4 PWM simultáneos en RUN", ok);
        plcStop(); CHECK("4 PWM simultáneos: STOP ⇒ 0,0,0,0 en GPIO/LEDC/informado", allOff()); }
    // 3) programa mixto: Y1,Y2 PWM; Y3,Y4 digitales
    boot(prog(3, 12)); hostino::pin(36).adc = 3000; setInput(true); plcRun(); scans(4);
    CHECK("mixto RUN: Y1,Y2 duty 3000; Y3,Y4 nivel alto", hostino::ledc(0).duty == 3000 && hostino::ledc(1).duty == 3000 && hostino::pin(26).level == 1 && hostino::pin(25).level == 1);
    plcStop(); CHECK("mixto STOP: las 4 salidas apagadas (2 PWM + 2 digitales)", allOff());
    scans(5); CHECK("mixto: scans en STOP con entrada activa no reenergizan", allOff());
    plcStop(); plcStop(); CHECK("STOP repetido: idempotente", allOff());
    plcRun(); scans(4); CHECK("mixto RUN tras STOP: la lógica programada retoma", hostino::ledc(0).duty == 3000 && hostino::pin(26).level == 1);
    // 4) recarga de programa (plcReload): sin pulsos; el programa nuevo se aplica y RUN continúa
    plcStop(); hostino::fsPutFile("program.json", prog(4, 1)); plcReload(); scans(4);
    CHECK("recarga: canal Y3 PWM aplica 3000 y Y1 digital sigue la entrada", hostino::ledc(2).duty == 3000 && hostino::pin(14).level == 1);
    CHECK("recarga: Y2 (ya no PWM ni digital) en reposo", hostino::ledc(1).duty == 0 && hostino::pin(27).level == 0);
    plcStop(); CHECK("tras recarga: STOP apaga todo", allOff());
    // 5) STOP DURANTE un scan (preempción en millis() de plcScan, ya con el mutex): ninguna salida debe quedar energizada
    static bool fired = false, armed = false;
    boot(prog(3, 12)); hostino::pin(36).adc = 4095; setInput(true); plcRun(); scans(3);
    hostino::schedHook = [](const char* w) { if (armed && !fired && !strcmp(w, "millis")) { fired = true; plcStop(); } };
    armed = true; hostino::clockAdvance(10); plcScan(); armed = false; hostino::schedHook = nullptr;
    CHECK("STOP durante scan: se disparó dentro del scan", fired);
    CHECK("STOP durante scan: ninguna salida (digital ni PWM) quedó energizada", allOff());
    scans(5); CHECK("STOP durante scan: scans siguientes no reenergizan", allOff());
    // 6) STOP durante la aplicación de salidas (preempción en cada llamada de escritura de salidas de la FASE 4)
    int firedCount = 0;
    for (int phase = 0; phase < 12; phase++) {
        boot(prog(3, 12)); hostino::pin(36).adc = 4095; setInput(true); plcRun(); scans(3);
        static int cnt; cnt = 0; static int target; target = phase; static bool fired2; fired2 = false;
        // el 4.º+ millis() de un scan ocurre dentro de la lógica; se prueban tres puntos distintos del scan
        hostino::schedHook = [](const char* w) { if (!fired2) { (void)w; if (cnt++ >= target) { fired2 = true; plcStop(); } } };
        hostino::clockAdvance(10); plcScan(); hostino::schedHook = nullptr;
        if(!allOff()) printf("phase %d fired=%d lvl %d %d %d %d duty %u %u %u %u mode=%d\n",phase,(int)fired2,hostino::pin(14).level,hostino::pin(27).level,hostino::pin(26).level,hostino::pin(25).level,hostino::ledc(0).duty,hostino::ledc(1).duty,hostino::ledc(2).duty,hostino::ledc(3).duty,(int)plcMode);
        if (fired2) { firedCount++; CHECK("STOP en distintos puntos del scan: 4 salidas apagadas", allOff()); }
    }
    CHECK("el STOP se disparó en al menos 3 puntos distintos del scan", firedCount >= 3); printf("puntos de preempción alcanzados: %d de 12\n", firedCount);
    // 7) transición RUN→STOP→RUN: no hay pulsos inesperados en el STOP (el GPIO no vuelve a subir)
    boot(prog(3, 12)); hostino::pin(36).adc = 2048; setInput(true); plcRun(); scans(3);
    uint32_t w0 = 0; for (int c = 0; c < 4; c++) w0 += hostino::pin(GPIO[c]).writes;
    plcStop(); uint32_t w1 = 0; for (int c = 0; c < 4; c++) w1 += hostino::pin(GPIO[c]).writes; scans(10); uint32_t w2 = 0; for (int c = 0; c < 4; c++) w2 += hostino::pin(GPIO[c]).writes;
    CHECK("sin escrituras de pin tras el STOP (sin pulsos)", w2 == w1); (void)w0;
    printf("PASS=%d FAIL=%d\n", pass, fail); return fail ? 1 : 0;
}
