// E9.1-C — STOP durante un scan en curso (preempción determinista en el punto millis() de plcScan, DESPUÉS de tomar el mutex).
// Contrato exigido: tras plcStop() NINGUNA salida debe quedar energizada, aunque el scan ya hubiera empezado en RUN.
#include "hostino.h"
#include "PLC_CORE_MDE.ino.cpp"
#include <cstdio>
#include <cstring>
static int pass = 0, fail = 0;
#define CHECK(n, c) do { if (c) pass++; else { fail++; printf("  FALLA: %s (línea %d)\n", n, __LINE__); } } while (0)
static const char* PROG = "{\"drawflow\":{\"Home\":{\"data\":{\"1\":{\"id\":1,\"name\":\"input1\",\"data\":{},\"class\":\"input1\",\"html\":\"\",\"typenode\":false,\"inputs\":{},\"outputs\":{\"output_1\":{\"connections\":[{\"node\":\"2\",\"output\":\"input_1\"}]}},\"pos_x\":0,\"pos_y\":0},\"2\":{\"id\":2,\"name\":\"output1\",\"data\":{},\"class\":\"output1\",\"html\":\"\",\"typenode\":false,\"inputs\":{},\"outputs\":{\"output_1\":{\"connections\":[]}},\"pos_x\":0,\"pos_y\":0}}}}}";
static bool fired = false, armedHook = false; static const char* what = "";
int main() {
    hostino::fsMount("/tmp/hostino_fs_sr"); hostino::fsRemoveAll(); hostino::fsPutFile("program.json", PROG); hostino::clockSet(1000); setup();
    int inPin = -1; for (int p = 0; p < 40; p++) if (hostino::pin(p).mode == INPUT || hostino::pin(p).mode == INPUT_PULLUP || hostino::pin(p).mode == INPUT_PULLDOWN) { inPin = p; break; }
    printf("pin de entrada detectado (primer INPUT): %d\n", inPin);
    // entrada1 activa => salida1 energizada
    for (int p = 0; p < 40; p++) if (hostino::pin(p).mode == INPUT || hostino::pin(p).mode == INPUT_PULLUP || hostino::pin(p).mode == INPUT_PULLDOWN) hostino::pin(p).level = 1;
    for (int i = 0; i < 4; i++) { hostino::clockAdvance(10); plcScan(); }
    CHECK("RUN: salida1 (GPIO14) energizada por input1", hostino::pin(14).level == 1);
    // STOP "durante" un scan en curso
    hostino::schedHook = [](const char* w) { if (armedHook && !fired && !strcmp(w, "millis")) { fired = true; plcStop(); } };
    armedHook = true; hostino::clockAdvance(10); plcScan(); armedHook = false; hostino::schedHook = nullptr;
    CHECK("el STOP se ejecutó dentro del scan (preempción)", fired);
    CHECK("plcMode == STOP", plcMode == PLC_STOP);
    CHECK("tras STOP con scan en curso: salida1 APAGADA (no re-energizada por el scan interrumpido)", hostino::pin(14).level == 0);
    for (int i = 0; i < 4; i++) { hostino::clockAdvance(10); plcScan(); }
    CHECK("scans siguientes en STOP: salida1 sigue apagada", hostino::pin(14).level == 0);
    printf("PASS=%d FAIL=%d\n", pass, fail); return fail ? 1 : 0;
}
