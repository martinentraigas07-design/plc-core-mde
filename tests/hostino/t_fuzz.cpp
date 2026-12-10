// E9.1-C — Fuzz/estrés con oráculo independiente (tiempo de 64 bits en el oráculo; el firmware usa millis() de 32 bits).
// Ejecuta el runtime REAL (plcScan) y las funciones REALES de scada_cmd/scada_api. Semilla y recuentos reales por stdout.
#include "hostino.h"
#include "PLC_CORE_MDE.ino.cpp"
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <random>
static long g_fail = 0;
#define CHK(c, ...) do { if (!(c)) { if (g_fail++ < 20) { printf("  DIVERGENCIA seed=%u scan=%llu: ", g_seed, (unsigned long long)g_scans); printf(__VA_ARGS__); printf("\n"); } } } while (0)
static uint32_t g_seed; static unsigned long long g_scans = 0;
static const char* PROG = "{\"drawflow\":{\"Home\":{\"data\":{"
  "\"1\":{\"id\":1,\"name\":\"vcmd1\",\"data\":{},\"class\":\"vcmd1\",\"html\":\"\",\"typenode\":false,\"inputs\":{},\"outputs\":{\"output_1\":{\"connections\":[{\"node\":\"2\",\"output\":\"input_1\"}]}},\"pos_x\":0,\"pos_y\":0},"
  "\"2\":{\"id\":2,\"name\":\"output1\",\"data\":{},\"class\":\"output1\",\"html\":\"\",\"typenode\":false,\"inputs\":{},\"outputs\":{\"output_1\":{\"connections\":[]}},\"pos_x\":0,\"pos_y\":0}}}}}";
// ---- oráculo (especificación independiente, tiempo absoluto de 64 bits) ----
struct Model {
    bool armed = false; uint32_t tok = 0; uint64_t armUntil = 0; bool bit[16] = {}; uint64_t exp[16] = {}; int32_t vset[8] = {}; std::vector<uint32_t> ring; bool run = true;
    int fails = 0; bool locked = false; uint64_t lockUntil = 0;
    void tick(uint64_t t) { if (!run) return; if (armed && t >= armUntil) { armed = false; tok = 0; for (int i = 0; i < 16; i++) { bit[i] = 0; exp[i] = 0; } return; }
        for (int i = 0; i < 16; i++) if (bit[i] && exp[i] && t >= exp[i]) { bit[i] = 0; exp[i] = 0; } }
    bool live(uint64_t t) const { return armed && t < armUntil; }
    void endSession() { armed = false; tok = 0; ring.clear(); for (int i = 0; i < 16; i++) { bit[i] = 0; exp[i] = 0; } }
};
int main(int argc, char** argv) {
    g_seed = argc > 1 ? (uint32_t)strtoul(argv[1], 0, 10) : 12345; long NS = argc > 2 ? atol(argv[2]) : 100000;
    uint64_t startClk = argc > 3 ? strtoull(argv[3], 0, 10) : 0;        // p. ej. 4294960000 para cruzar el envolvimiento
    std::mt19937 rng(g_seed);
    hostino::fsMount("/tmp/hostino_fs_fuzz"); hostino::fsRemoveAll(); hostino::fsPutFile("program.json", PROG);
    hostino::clockSet(startClk ? startClk : 1000); setup();
    Model m; uint64_t t = hostino::clockGet(); uint32_t cid = 1; long ops = 0, accepted = 0, rejected = 0; long scansDone = 0;
    char out[160];
    auto R = [&](int n) { return (int)(rng() % (unsigned)n); };
    for (long k = 0; k < NS; k++) {
        // avance de tiempo: normal 10 ms; a veces saltos largos (para vencer lease/TTL) y a veces pequeños
        uint32_t step = (R(100) == 0) ? (uint32_t)(R(15000)) : 10; hostino::clockAdvance(step); t = hostino::clockGet();
        int op = R(14);
        std::string body; int code = -1;
        auto call = [&](int (*fn)(const char*, char*, size_t, unsigned long), const std::string& b) { ops++; return fn(b.c_str(), out, sizeof out, millis()); };
        if (m.locked && t >= m.lockUntil && (op == 0 || op == 1)) { /* el bloqueo vence al intentar de nuevo */ }
        if (op == 0 && !m.armed) { // arm correcto
            code = call(scadaApiArm, "{\"pin\":\"0000\"}");
            bool lockedNow = m.locked && t < m.lockUntil; if (m.locked && !lockedNow) { m.locked = false; m.fails = 0; }
            if (SCADA_COMMANDS_ENABLED && lockedNow) { CHK(code == 429, "arm bloqueado debía dar 429 got %d", code); }
            else if (SCADA_COMMANDS_ENABLED && !m.run) { m.fails = 0; CHK(code == 409, "arm en STOP debía dar 409 got %d", code); }
            else if (SCADA_COMMANDS_ENABLED && m.run) { m.fails = 0; CHK(code == 200, "arm esperado 200, got %d", code); if (code == 200) { const char* p = strstr(out, "\"tok\":"); m.tok = (uint32_t)strtoul(p + 6, 0, 10); m.armed = true; m.armUntil = t + 10000; m.ring.clear(); for (int i = 0; i < 16; i++) { m.bit[i] = 0; m.exp[i] = 0; } accepted++; } }
        } else if (op == 1) { // arm con PIN malo
            code = call(scadaApiArm, "{\"pin\":\"9999\"}"); CHK(code != 200, "PIN malo aceptado");
            if (SCADA_COMMANDS_ENABLED) { bool lockedNow = m.locked && t < m.lockUntil; if (m.locked && !lockedNow) { m.locked = false; m.fails = 0; }
                if (!lockedNow) { if (++m.fails >= 5) { m.locked = true; m.lockUntil = t + 30000; } } }
        } else if (op == 2 || op == 3 || op == 4 || op == 5) { // cmd
            int idx = R(20) - 2; int val = R(4) - 1; uint32_t ttl = R(3) == 0 ? 0 : (R(6) == 0 ? (uint32_t)R(20000) : 100 + (uint32_t)R(3000)); uint32_t id = R(5) == 0 && !m.ring.empty() ? m.ring[R(m.ring.size())] : ++cid;
            uint32_t tk = (R(10) == 0) ? (uint32_t)rng() : m.tok;
            body = "{\"tok\":" + std::to_string(tk) + ",\"id\":" + std::to_string(id) + ",\"idx\":" + std::to_string(idx) + ",\"val\":" + std::to_string(val) + ",\"ttl\":" + std::to_string(ttl) + "}";
            code = call(scadaApiCmd, body);
            bool argsOk = idx >= 0 && idx < 16 && (val == 0 || val == 1) && (ttl == 0 || (ttl >= 100 && ttl <= 10000));
            bool exp200 = SCADA_COMMANDS_ENABLED && argsOk && m.live(t) && tk == m.tok && tk != 0 && m.run;
            bool dup = false; for (auto r : m.ring) if (r == id) dup = true;
            if (exp200 && !dup) { CHK(code == 200, "cmd válido rechazado code=%d out=%s", code, out); if (code == 200) { m.ring.push_back(id); if (m.ring.size() > 8) m.ring.erase(m.ring.begin()); m.exp[idx] = (val && ttl) ? ((t + ttl) & 0xFFFFFFFFull ? t + ttl : t + ttl + 1) : 0; m.bit[idx] = val; m.armUntil = t + 10000; accepted++; } }
            else if (exp200 && dup) { CHK(code == 200 && strstr(out, "duplicate"), "dup no detectado code=%d %s", code, out); }
            else { CHK(code / 100 == 4 || code == 403, "cmd inválido aceptado code=%d (%s)", code, body.c_str()); rejected++; }
        } else if (op == 6 || op == 7) { // set
            int idx = R(11) - 1; long v = (long)R(80000) - 40000; uint32_t id = ++cid; uint32_t tk = (R(10) == 0) ? (uint32_t)rng() : m.tok;
            body = "{\"tok\":" + std::to_string(tk) + ",\"id\":" + std::to_string(id) + ",\"idx\":" + std::to_string(idx) + ",\"val\":" + std::to_string(v) + "}";
            code = call(scadaApiSet, body);
            bool exp200 = SCADA_COMMANDS_ENABLED && idx >= 0 && idx < 8 && m.live(t) && tk == m.tok && tk != 0 && m.run && v >= -32768 && v <= 32767;
            if (exp200) { CHK(code == 200, "set válido rechazado code=%d %s", code, out); if (code == 200) { m.ring.push_back(id); if (m.ring.size() > 8) m.ring.erase(m.ring.begin()); m.vset[idx] = (int32_t)v; m.armUntil = t + 10000; accepted++; } }
            else { CHK(code / 100 == 4 || code == 403, "set inválido aceptado code=%d (%s)", code, body.c_str()); rejected++; }
        } else if (op == 8 && m.armed) { code = call(scadaApiRenew, "{\"tok\":" + std::to_string(m.tok) + "}"); if (m.live(t) && m.run) { CHK(code == 200, "renew esperado 200 got %d", code); if (code == 200) m.armUntil = t + 10000; } }
        else if (op == 9) { code = call(scadaApiDisarm, "{\"tok\":" + std::to_string(m.tok) + "}"); if (m.armed) { CHK(code == 200, "disarm esperado 200"); m.endSession(); } }
        else if (op == 10 && R(8) == 0) { plcStop(); m.run = false; m.endSession(); }
        else if (op == 11 && !m.run) { plcRun(); m.run = true; }
        else if (op == 12 && R(40) == 0) { plcReload(); m.run = true; m.endSession(); for (int i = 0; i < 8; i++) m.vset[i] = 0; }
        else if (op == 13) { char b[640]; scadaBuildSnapshot(b, sizeof b, millis()); CHK(strlen(b) > 20 && b[0] == '{', "snapshot vacío"); }
        // scan REAL
        plcScan(); g_scans++; scansDone++; m.tick(t);
        if (m.run) m.tick(t);
        // comparación estado FW vs oráculo
        for (int i = 0; i < 16; i++) CHK(scadaCmdRead(i) == m.bit[i], "VCMD[%d] fw=%d oráculo=%d t=%llu", i, (int)scadaCmdRead(i), (int)m.bit[i], (unsigned long long)t);
        for (int i = 0; i < 8; i++) CHK(scadaVsetRead(i) == m.vset[i], "VSET[%d] fw=%ld oráculo=%ld", i, (long)scadaVsetRead(i), (long)m.vset[i]);
        CHK(scadaCmdArmed(millis()) == m.live(t) || !m.run, "armed fw=%d oráculo=%d t=%llu", (int)scadaCmdArmed(millis()), (int)m.live(t), (unsigned long long)t);
        // invariante: salida física = VCMD0 (programa vcmd1->output1) tras el scan
        bool o = false; for (int i = 0; i < nodeCount; i++) if (nodes[i].name == "output1") o = nodes[i].state;
        if (plcMode == PLC_RUN) CHK(o == (m.bit[0] != 0), "output1=%d vcmd1=%d", (int)o, (int)m.bit[0]);
        if (g_fail > 50) break;
    }
    printf("seed=%u scans=%ld ops=%ld aceptadas=%ld rechazadas=%ld reloj_ini=%llu reloj_fin=%llu (mod2^32=%lu) divergencias=%ld\n", g_seed, scansDone, ops, accepted, rejected,
           (unsigned long long)(startClk ? startClk : 1000), (unsigned long long)hostino::clockGet(), (unsigned long)millis(), g_fail);
    return g_fail ? 1 : 0;
}
