// E10-RC2 (prioridad crítica) — STOP concurrente con una escritura de salida YA EN VUELO (PWM o digital), con el firmware REAL y GPIO/LEDC simulados.
// Inyección de fallos: el gancho schedHook("ledcWrite"/"digitalWrite") se dispara ANTES de la escritura física; ahí se ejecuta plcStop()/plcReload() (como si el
// contexto del scan fuese interrumpido justo antes de escribir). Se comprueba el HARDWARE simulado (nivel GPIO y duty LEDC), no solo las variables internas.
// Reproduce la secuencia de la auditoría independiente: after_scan debe ser 0 (no 2048). NO es una parada de emergencia certificada ni una compilación ESP32.
#include "hostino.h"
#include "PLC_CORE_MDE.ino.cpp"
#include <cstdio>
#include <cstring>
#include <string>
#ifdef REPRO_OLD
static int plcOutputsState() { return plcOutputsInhibited() ? 1 : 0; }   // solo para reproducir el defecto sobre el código RC1
#endif
static int pass = 0, fail = 0;
#define CHECK(n, c) do { if (c) pass++; else { fail++; printf("  FALLA: %s (línea %d)\n", n, __LINE__); } } while (0)
static const int GPIO[4] = { 14, 27, 26, 25 };
static std::string node(int id, const char* name, const std::string& data, const std::string& conns) {
    char b[700]; snprintf(b, sizeof b, "\"%d\":{\"id\":%d,\"name\":\"%s\",\"data\":{%s},\"class\":\"%s\",\"html\":\"\",\"typenode\":false,\"inputs\":{},\"outputs\":{\"output_1\":{\"connections\":[%s]}},\"pos_x\":0,\"pos_y\":0}", id, id, name, data.c_str(), name, conns.c_str());
    return b; }
static std::string conn(int to) { char b[80]; snprintf(b, sizeof b, "{\"node\":\"%d\",\"output\":\"input_1\"}", to); return b; }
static std::string prog(int pwmMask, int digMask) {
    std::string ac, ic, rest; int id = 10;
    for (int c = 0; c < 4; c++) if (pwmMask >> c & 1) { int nid = id++; ac += (ac.empty() ? "" : ",") + conn(nid); rest += "," + node(nid, "pwm", "\"out\":\"" + std::to_string(c) + "\"", ""); }
    for (int c = 0; c < 4; c++) if (digMask >> c & 1) { int nid = id++; ic += (ic.empty() ? "" : ",") + conn(nid); rest += "," + node(nid, ("output" + std::to_string(c + 1)).c_str(), "", ""); }
    return "{\"drawflow\":{\"Home\":{\"data\":{" + node(1, "analog1", "", ac) + "," + node(2, "input1", "", ic) + rest + "}}}}"; }
static void setInput(bool on) { hostino::pin(21).level = on; }
static void scans(int n) { for (int i = 0; i < n; i++) { hostino::clockAdvance(10); plcScan(); } }
static void boot(const std::string& p) { hostino::schedHook = nullptr; hostino::pinsReset(); hostino::fsMount("/tmp/hostino_fs_sa"); hostino::fsRemoveAll(); hostino::fsPutFile("program.json", p); hostino::clockSet(1000); setup(); }
static bool hwOff() { for (int c = 0; c < 4; c++) if (hostino::pin(GPIO[c]).level != 0 || hostino::ledc(c).duty != 0) return false; return true; }
static bool repOff() { for (int c = 0; c < 4; c++) if (plcPwmApplied(c) != 0) return false; return true; }
static std::string snap() { char b[2048]; size_t n = scadaBuildSnapshot(b, sizeof b, millis()); return std::string(b, n); }
static bool fired; static const char* trig; static int skipN; static int act;   // act: 0 = plcStop, 1 = plcReload, 2 = plcStop con plcMutex ocupado (no aplica aquí)
static bool confirmedInHook; static std::string snapInHook;
static void arm(const char* what, int skip, int action) { fired = false; trig = what; skipN = skip; act = action; confirmedInHook = true;
    hostino::schedHook = [](const char* w) { if (fired || !trig || strcmp(w, trig)) return; if (skipN-- > 0) return; fired = true;
        if (act == 0) { plcStop(); confirmedInHook = (plcOutputsState() == 1); snapInHook = snap(); } else if (act == 1) plcReload(); }; }
static void disarm() { hostino::schedHook = nullptr; trig = nullptr; }
int main() {
    // 1) STOP durante una escritura PWM pendiente (la secuencia de la auditoría): plcWritePWM(0,2048) atraviesa la comprobación y se interrumpe antes de ledcWrite
    for (int c = 0; c < 4; c++) { boot(prog(1 << c, 0)); hostino::pin(36).adc = 2048; plcRun(); scans(3);
        CHECK("PWM: RUN previo con duty 2048", hostino::ledc(c).duty == 2048);
        arm("ledcWrite", 0, 0); hostino::clockAdvance(10); plcScan(); disarm();
        CHECK("PWM pendiente: el STOP se ejecutó dentro de la escritura", fired);
        CHECK("PWM pendiente: STOP con la escritura en vuelo NO se informa como confirmado (estado pendiente explícito dentro del gancho)", !confirmedInHook);
        CHECK("PWM pendiente: dentro del gancho el snapshot informa os=2 (STOP PENDIENTE), no «confirmado»", snapInHook.find("\"os\":2") != std::string::npos);
        CHECK("PWM pendiente: tras terminar el scan el HARDWARE queda en 0 (GPIO bajo, duty LEDC 0)", hwOff());
        CHECK("PWM pendiente: lo informado coincide con el hardware (applied=0)", repOff());
        CHECK("PWM pendiente: el estado final es STOP CONFIRMADO", plcOutputsState() == 1);
        std::string s = snap(); CHECK("PWM pendiente: snapshot ef=0 y os=1", s.find("\"ef\":0") != std::string::npos && s.find("\"os\":1") != std::string::npos);
        scans(5); CHECK("PWM pendiente: scans posteriores no reenergizan", hwOff() && repOff()); }
    // 2) STOP durante una escritura digital pendiente
    for (int c = 0; c < 4; c++) { boot(prog(0, 1 << c)); setInput(true); plcRun(); scans(3);
        CHECK("digital: RUN previo con la salida alta", hostino::pin(GPIO[c]).level == 1);
        arm("digitalWrite", 0, 0); hostino::clockAdvance(10); plcScan(); disarm();
        CHECK("digital pendiente: el STOP se ejecutó dentro de la escritura", fired);
        CHECK("digital pendiente: hardware en 0", hwOff());
        CHECK("digital pendiente: estado final STOP CONFIRMADO y snapshot ef=0", plcOutputsState() == 1 && snap().find("\"ef\":0") != std::string::npos);
        scans(5); CHECK("digital pendiente: scans posteriores no reenergizan", hwOff()); }
    // 3) STOP interrumpiendo en cada una de las escrituras (mixto 2 PWM + 2 digitales): 4 posiciones de interrupción × ambos tipos
    for (int skip = 0; skip < 4; skip++) for (int kind = 0; kind < 2; kind++) {
        boot(prog(3, 12)); hostino::pin(36).adc = 4095; setInput(true); plcRun(); scans(3);
        arm(kind ? "ledcWrite" : "digitalWrite", skip % 2, 0); hostino::clockAdvance(10); plcScan(); disarm();
        CHECK("mixto: STOP en medio de las escrituras ⇒ las 4 salidas en 0 en el hardware", hwOff() && repOff() && plcOutputsState() == 1);
        scans(4); CHECK("mixto: sin reenergización posterior", hwOff()); }
    // 4) STOP con cuatro canales PWM activos y con el mutex del PLC ocupado más de 50 ms (el scan lo tiene tomado: gancho en millis() dentro del scan)
    boot(prog(15, 0)); hostino::pin(36).adc = 3000; plcRun(); scans(3);
    { static bool f4; f4 = false; hostino::schedHook = [](const char* w) { if (!f4 && !strcmp(w, "millis")) { f4 = true; plcStop(); } };
      hostino::clockAdvance(10); plcScan(); hostino::schedHook = nullptr; CHECK("4 PWM + mutex ocupado: STOP ejecutado durante el scan", f4); }
    CHECK("4 PWM + mutex ocupado >50 ms: las 4 salidas en 0 en el hardware", hwOff() && repOff());
    CHECK("el mutex del PLC no quedó retenido", !hostino::mutexIsHeld((void*)plcMutex));
    scans(5); CHECK("4 PWM: sin reenergización", hwOff());
    // 5) RUN posterior, STOP repetido, y RUN→STOP→RUN
    plcStop(); plcStop(); plcStop(); CHECK("STOP repetido: idempotente y confirmado", hwOff() && plcOutputsState() == 1);
    plcRun(); scans(4); CHECK("RUN posterior: duty calculado de nuevo (3000) y estado RUN", hostino::ledc(0).duty == 3000 && hostino::ledc(3).duty == 3000 && plcOutputsState() == 0);
    CHECK("RUN posterior: snapshot ef=15 y os=0", snap().find("\"ef\":15") != std::string::npos && snap().find("\"os\":0") != std::string::npos);
    // 6) recarga de programa con PWM activo. (El plcReload() real toma plcMutex: en un solo hilo no puede ejecutarse DENTRO de un scan; la carrera real recarga-vs-scan
    //    se prueba con hilos reales en t_threads, escenario E.) Aquí: STOP en medio de una escritura PWM y, a continuación, la recarga con el programa nuevo.
    boot(prog(15, 0)); hostino::pin(36).adc = 2500; plcRun(); scans(3);
    hostino::fsPutFile("program.json", prog(5, 2)); setInput(true);
    arm("ledcWrite", 1, 0); hostino::clockAdvance(10); plcScan(); disarm();
    CHECK("recarga: el STOP previo en medio de la escritura PWM dejó el hardware en 0", fired && hwOff() && repOff());
    plcReload(); scans(4);
    CHECK("recarga: el programa nuevo se aplica (Y1,Y3 PWM; Y2 digital) y RUN continúa", plcModeGet() == PLC_RUN && plcOutputsState() == 0 && hostino::ledc(0).duty == 2500 && hostino::ledc(2).duty == 2500 && hostino::pin(27).level == 1);
    CHECK("recarga: Y4 (antes PWM) quedó en reposo", hostino::ledc(3).duty == 0 && hostino::pin(25).level == 0);
    plcStop(); CHECK("tras la recarga, STOP apaga todo", hwOff() && repOff());
    // 7) escrituras tras STOP CONFIRMADO: ninguna (contador de escrituras físicas congelado)
    boot(prog(15, 0)); hostino::pin(36).adc = 3500; plcRun(); scans(3); plcStop();
    uint64_t w0 = 0; for (int c = 0; c < 4; c++) w0 += hostino::ledc(c).writes; uint64_t g0 = 0; for (int c = 0; c < 4; c++) g0 += hostino::pin(GPIO[c]).writes;
    scans(20); uint64_t w1 = 0; for (int c = 0; c < 4; c++) w1 += hostino::ledc(c).writes; uint64_t g1 = 0; for (int c = 0; c < 4; c++) g1 += hostino::pin(GPIO[c]).writes;
    CHECK("tras STOP confirmado no hay NINGUNA escritura física posterior (LEDC ni GPIO)", w0 == w1 && g0 == g1);
    printf("PASS=%d FAIL=%d\n", pass, fail); return fail ? 1 : 0;
}
