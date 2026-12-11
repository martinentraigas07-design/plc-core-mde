// E9.5-A — Persistencia del proyecto SCADA/HMI en SPIFFS: handlers HTTP REALES (WebServer 2.0.17 real) + lógica real de scada_proj.cpp
// + inyección de fallos en CADA paso (corte de energía, ENOSPC, rename/remove/close/open, escritura corta silenciosa).
// IMPORTANTE: verifica la LÓGICA de recuperación frente al modelo de host. NO demuestra el comportamiento del SPIFFS real ante cortes de energía
// (rename no es atómico garantizado en SPIFFS, ni la recolección de basura con alta ocupación): PENDIENTE en ESP32 físico.
#include "hostino.h"
#include "PLC_CORE_MDE.ino.cpp"
#include "auth_helper.h"
#include <cstdio>
#include <cstring>
#include <cstdlib>
#include <map>
#include <string>
static int pass = 0, fail = 0;
static void fdetail() {}
static void fdetail(const std::string& d) { printf(" [%s]", d.c_str()); }
static void fdetail(long d) { printf(" [%ld]", d); }
static void fdetail(int d) { printf(" [%d]", d); }
#define CHECK(n, c, ...) do { if (c) pass++; else { fail++; printf("  FALLA: %s (línea %d)", n, __LINE__); fdetail(__VA_ARGS__); printf("\n"); } } while (0)
// ── seguimiento de asignaciones (solo mientras g_track): pico simultáneo y mayor petición ──
extern "C" { void* __real_malloc(size_t); void* __real_calloc(size_t, size_t); void* __real_realloc(void*, size_t); void __real_free(void*); }
static bool g_track = false, g_in = false; static size_t g_live = 0, g_peak = 0, g_maxReq = 0; static std::map<void*, size_t>* g_map = nullptr;
static void note(void* p, size_t n) { if (!p || !g_track || g_in) return; g_in = true; if (!g_map) g_map = new std::map<void*, size_t>(); (*g_map)[p] = n; g_live += n; if (g_live > g_peak) g_peak = g_live; if (n > g_maxReq) g_maxReq = n; g_in = false; }
static void unnote(void* p) { if (!p || g_in || !g_map) return; g_in = true; auto it = g_map->find(p); if (it != g_map->end()) { g_live -= it->second; g_map->erase(it); } g_in = false; }
extern "C" {
void* __wrap_malloc(size_t n) { void* p = __real_malloc(n); note(p, n); return p; }
void* __wrap_calloc(size_t a, size_t b) { void* p = __real_calloc(a, b); note(p, a * b); return p; }
void* __wrap_realloc(void* q, size_t n) { if (q) unnote(q); void* p = __real_realloc(q, n); note(p, n); return p; }
void __wrap_free(void* p) { unnote(p); __real_free(p); }
}
using hostino::HttpResp;
static void scans(int n) { for (int i = 0; i < n; i++) { hostino::clockAdvance(10); plcScan(); } }
static HttpResp rq(const std::string& method, const std::string& path, const std::string& body = "", const std::string& extra = "") {
    std::string r = method + " " + path + " HTTP/1.1\r\nHost: plc\r\n" + extra;
    if (method == "POST" || !body.empty()) r += "Content-Type: application/octet-stream\r\nContent-Length: " + std::to_string(body.size()) + "\r\n";
    r += "\r\n" + body; hostino::netPush(authInj(r));
    for (int i = 0; i < 60; i++) { hostino::clockAdvance(1); server.handleClient(); projTick(hostino::clockGet()); }
    return hostino::netLast();
}
static const char* ACT = "X-PLC-Action: 1\r\n";
static bool has(const std::string& s, const char* k) { return s.find(k) != std::string::npos; }
static long jnum(const std::string& s, const char* key) { std::string k = std::string("\"") + key + "\":"; size_t p = s.find(k); if (p == std::string::npos) return -999999; return strtol(s.c_str() + p + k.size(), 0, 10); }
static uint32_t crcOf(const std::string& s) { return projCrc32(0, (const uint8_t*)s.data(), s.size()); }
static std::string mkBody(size_t n, unsigned seed) { std::string s; s.reserve(n); unsigned x = seed * 2654435761u + 1; s += "{\"hmi\":["; while (s.size() < n - 2) { x = x * 1664525u + 1013904223u; s += (char)('a' + (x >> 24) % 26); } return s.substr(0, n - 2) + "]}"; }
static std::string J(const char* fmt, ...) { char b[400]; va_list a; va_start(a, fmt); vsnprintf(b, sizeof b, fmt, a); va_end(a); return b; }
// flujo HTTP completo de guardado; devuelve el HttpResp del commit
struct Up { long tok = 0, sid = 0, ver = 0; HttpResp last; int chunks = 0; };
static std::string pad(const std::string& c) { size_t n = (c.size() + 1435) / 1436 * 1436; return c + std::string(n - c.size(), '\0'); }   // el WebServer crudo lee de a 1436 B: el cliente rellena
static HttpResp post(const std::string& path) { return rq("POST", path, "", ACT); }
static HttpResp chunkPost(long tok, long sid, unsigned seq, uint32_t crc, const std::string& c, size_t declared = (size_t)-1) { return rq("POST", J("/api/v1/proj/chunk/%ld/%ld/%u/%u/%zu", tok, sid, seq, crc, declared == (size_t)-1 ? c.size() : declared), pad(c), ACT); }
static HttpResp beginPost(long tok, const char* name, size_t len, uint32_t crc, long base, bool force = false) { return post(J("/api/v1/proj/begin/%ld/%zu/%u/%ld/%d/1700000000000/%s", tok, len, crc, base, force ? 1 : 0, name)); }
static long editHttp() { return jnum(post("/api/v1/proj/edit").body, "tok"); }
static HttpResp upload(const std::string& body, long tok, long base, bool force, Up* u = nullptr, size_t chunk = 4096, const char* name = "demo") {
    HttpResp b = beginPost(tok, name, body.size(), crcOf(body), base, force);
    if (b.status != 200) return b; long sid = jnum(b.body, "sid"); if (u) { u->tok = tok; u->sid = sid; u->ver = jnum(b.body, "ver"); }
    size_t off = 0; unsigned seq = 0;
    while (off < body.size()) {
        size_t n = std::min(chunk, body.size() - off); std::string c = body.substr(off, n);
        HttpResp r = chunkPost(tok, sid, seq, crcOf(c), c);
        if (r.status != 200) return r; off += n; seq++; if (u) u->chunks++;
    }
    return post(J("/api/v1/proj/commit/%ld/%ld", tok, sid));
}
static std::string getActive(HttpResp* h = nullptr) { HttpResp g = rq("GET", "/api/v1/proj/get"); if (h) *h = g; return g.body; }
static const char* PROG = "{\"drawflow\":{\"Home\":{\"data\":{\"1\":{\"id\":1,\"name\":\"vcmd1\",\"data\":{},\"class\":\"vcmd1\",\"html\":\"\",\"typenode\":false,\"inputs\":{},\"outputs\":{\"output_1\":{\"connections\":[{\"node\":\"2\",\"output\":\"input_1\"}]}},\"pos_x\":0,\"pos_y\":0},"
  "\"2\":{\"id\":2,\"name\":\"output1\",\"data\":{},\"class\":\"output1\",\"html\":\"\",\"typenode\":false,\"inputs\":{},\"outputs\":{\"output_1\":{\"connections\":[]}},\"pos_x\":0,\"pos_y\":0}}}}}";
static void fresh() { hostino::fsRemoveAll(); hostino::fsFaultsReset(); hostino::fsPutFile("program.json", PROG); projInit(); }
static std::string readFile(const char* n) { std::string s; hostino::fsGetFile(n, &s); return s; }
// estado de la «planta» (para comprobar que guardar proyectos nunca la toca)
static std::string plant() { std::string s = std::string(plcMode == PLC_RUN ? "R" : "S") + "|" + std::to_string(scadaCmdBits()) + "|"; for (int i = 0; i < SCADA_VSET_COUNT; i++) s += std::to_string(scadaVsetRead(i)) + ","; for (int i = 0; i < nodeCount; i++) s += std::to_string(nodes[i].state) + ":" + std::to_string(nodes[i].intValue) + ";"; return s; }
// invariantes tras un reinicio: el proyecto activo es EXACTAMENTE una de las versiones esperadas (nunca mezcla) y no queda temporal
static bool invariant(const std::string& oldB, const std::string& newB, const char* tag, bool allowNone, std::string* which = nullptr) {
    hostino::fsPowerCycle(); projInit(); std::string a = readFile("proj.json"); bool tmp = hostino::fsExists("proj.tmp");
    ProjHdr h; int r = projReadHeader("/proj.json", &h); std::string body; if (r == PJ_OK) body = a.substr(h.hdrBytes);
    bool isOld = !oldB.empty() && r == PJ_OK && body == oldB, isNew = r == PJ_OK && body == newB, none = r == PJ_NO_ACTIVE;
    if (which) *which = isOld ? "old" : isNew ? "new" : none ? "none" : "MIX";
    bool ok = (isOld || isNew || (allowNone && none)) && !tmp && (r != PJ_OK || projVerify("/proj.json") == PJ_OK);
    if (!ok) printf("  invariante rota (%s): r=%d old=%d new=%d tmp=%d len=%zu\n", tag, r, (int)isOld, (int)isNew, (int)tmp, a.size());
    return ok;
}
// operaciones por unidad (sin HTTP) para los barridos
static unsigned long NOW() { return (unsigned long)hostino::clockGet(); }
static int saveUnit(const std::string& body, uint32_t base, bool force, uint32_t* tokOut = nullptr) {
    uint32_t tok = 0; int r = projEditArm("", NOW(), &tok); if (r != PJ_OK) return r;
    uint32_t sid = 0, ver = 0; r = projBegin(tok, "demo", body.size(), crcOf(body), base, force, 1.7e12, NOW(), &sid, &ver); if (r != PJ_OK) return r;
    uint32_t seq = 0; for (size_t off = 0; off < body.size(); off += 4096, seq++) {
        size_t n = std::min<size_t>(4096, body.size() - off); const uint8_t* d = (const uint8_t*)body.data() + off;
        r = projChunkStart(tok, sid, seq, projCrc32(0, d, n), n, NOW()); if (r != PJ_OK) { projCancel(tok, sid); return r; }
        for (size_t o = 0; o < n; o += 1436) projChunkData(d + o, std::min<size_t>(1436, n - o));
        uint32_t nx; r = projChunkEnd(NOW(), &nx); if (r != PJ_OK) { projCancel(tok, sid); return r; }   // el cliente real cancela al abandonar
    }
    return projCommit(tok, sid, NOW(), &ver);
}
int main() {
    setvbuf(stdout, NULL, _IONBF, 0);
    hostino::fsMount("/tmp/hostino_fs_proj"); hostino::fsRemoveAll(); hostino::fsPutFile("program.json", PROG); hostino::clockSet(100000);
    setup(); scans(5);
    printf("== E9.5-A persistencia de proyectos (SCADA_COMMANDS_ENABLED=%d, SCADA_PROJ_WRITE_ENABLED=%d) ==\n", (int)SCADA_COMMANDS_ENABLED, (int)SCADA_PROJ_WRITE_ENABLED);
    // ── H: HTTP real ──
    HttpResp i0 = rq("GET", "/api/v1/proj/info");
    CHECK("H1 info sin proyecto: 200, habilitado, sin edición, active=null", i0.status == 200 && has(i0.body, "\"enabled\":1") && has(i0.body, "\"editing\":0") && has(i0.body, "\"active\":null") && has(i0.body, "\"chunk\":4096") && has(i0.body, "\"max\":196608"));
    CHECK("H2 guardar sin habilitar la edición: 401 not_editing", post("/api/v1/proj/begin/1/10/1/0/0/1700000000000/x").status == 401);
    CHECK("H3 habilitar edición sin X-PLC-Action: 405 (la cabecera NO es autenticación, solo evita disparos accidentales)", rq("POST", "/api/v1/proj/edit", "{\"pin\":\"\"}").status == 405);
    CHECK("H4 GET a un endpoint POST no responde 200", rq("GET", "/api/v1/proj/edit").status != 200 && rq("GET", "/api/v1/proj/commit").status != 200);
    std::string before = plant();
    long tok = editHttp(); CHECK("H5 habilitar edición devuelve token", tok > 0);
    std::string B1 = mkBody(100000, 1); Up u1; HttpResp c1 = upload(B1, tok, 0, false, &u1);
    CHECK("H6 guardado de 100 KB en fragmentos de 4 KiB: commit 200", c1.status == 200 && jnum(c1.body, "ver") == 1 && u1.chunks == 25);
    HttpResp gh; std::string g1 = getActive(&gh);
    CHECK("H7 GET devuelve EXACTAMENTE los bytes guardados con X-Proj-Ver/Len/Crc", g1 == B1 && has(gh.headers, "X-Proj-Ver: 1") && has(gh.headers, ("X-Proj-Crc: " + std::to_string(crcOf(B1))).c_str()) && has(gh.headers, "X-Proj-Len: 100000"));
    CHECK("H8 el archivo es autocontenido (encabezado + cuerpo) y se llama /proj.json", hostino::fsExists("proj.json") && !hostino::fsExists("proj.tmp") && !hostino::fsExists("proj.prev"));
    CHECK("H9 guardar un proyecto NO toca la planta (RUN/STOP, salidas, VCMD, consignas, nodos)", plant() == before, plant());
    std::string B2 = mkBody(60000, 2); HttpResp c2 = upload(B2, tok, 1, false);
    HttpResp i2 = rq("GET", "/api/v1/proj/info");
    CHECK("H10 segunda versión: ver 2; la anterior se conserva (ver 1)", c2.status == 200 && has(i2.body, "\"active\":{\"ver\":2") && has(i2.body, "\"prev\":{\"ver\":1"));
    CHECK("H11 con base desactualizada y sin force => 409 conflict con la versión vigente", post(J("/api/v1/proj/begin/%ld/10/1/1/0/1700000000000/x", tok)).status == 409);
    HttpResp cf = post(J("/api/v1/proj/begin/%ld/10/1/1/0/1700000000000/x", tok)); CHECK("H11b la respuesta informa la versión vigente", jnum(cf.body, "cur") == 2, cf.body);
    HttpResp rs = post(J("/api/v1/proj/restore/%ld/2/0", tok));
    CHECK("H12 restaurar la versión anterior crea la versión 3 con el contenido de la 1", rs.status == 200 && jnum(rs.body, "ver") == 3 && getActive() == B1);
    HttpResp gp = rq("GET", "/api/v1/proj/getprev"); CHECK("H13 tras restaurar, la anterior pasa a ser la versión 2", gp.body == B2 && has(gp.headers, "X-Proj-Ver: 2"));
    CHECK("H14 /verify informa activo y anterior íntegros", has(rq("GET", "/api/v1/proj/verify").body, "\"active\":\"ok\",\"prev\":\"ok\""));
    CHECK("H15 restaurar con base vieja => 409", post(J("/api/v1/proj/restore/%ld/1/0", tok)).status == 409);
    CHECK("H16 la planta sigue intacta tras guardar/restaurar", plant() == before);
    // ── H: protocolo de fragmentos ──
    { std::string B = mkBody(10000, 3); HttpResp b = post(J("/api/v1/proj/begin/%ld/%zu/%u/3/0/1700000000000/t", tok, B.size(), crcOf(B))); long sid = jnum(b.body, "sid");
      CHECK("P1 begin 200 con sid y tamaño de fragmento", b.status == 200 && sid > 0 && jnum(b.body, "chunk") == 4096);
      CHECK("P2 otra transferencia mientras hay una activa => 409 busy (exclusión de escrituras simultáneas)", post(J("/api/v1/proj/begin/%ld/10/1/3/0/1700000000000/u", tok)).status == 409);
      std::string c0 = B.substr(0, 4096), c1b = B.substr(4096, 4096), c2b = B.substr(8192);
      CHECK("P3 fragmento fuera de orden (seq 1 antes de 0) => 409", chunkPost(tok, sid, 1, crcOf(c1b), c1b).status == 409);
      CHECK("P4 fragmento con CRC erróneo => 400 y NO se escribe", chunkPost(tok, sid, 0, crcOf(c0) ^ 1u, c0).status == 400 && has(readFile("proj.tmp"), "") && readFile("proj.tmp").size() < 300);
      CHECK("P5 fragmento 0 correcto => 200 next=1", jnum(chunkPost(tok, sid, 0, crcOf(c0), c0).body, "next") == 1);
      size_t sz1 = readFile("proj.tmp").size();
      HttpResp dup = chunkPost(tok, sid, 0, crcOf(c0), c0);
      CHECK("P6 reintento IDEMPOTENTE del mismo fragmento => 200 duplicate y sin escribir de nuevo", dup.status == 200 && has(dup.body, "duplicate") && readFile("proj.tmp").size() == sz1);
      CHECK("P7 reintento del mismo seq con OTRO contenido => 409", chunkPost(tok, sid, 0, crcOf(c1b), c1b).status == 409);
      CHECK("P8 commit incompleto => 400 incomplete y la transferencia sigue viva", post(J("/api/v1/proj/commit/%ld/%ld", tok, sid)).status == 400);
      { HttpResp q9 = chunkPost(tok, sid, 1, crcOf(c1b), c1b, c1b.size() - 5); CHECK("P9 fragmento con Content-Length distinto de lo declarado => 400", q9.status == 400, q9.status); }
      CHECK("P10 fragmento de 4097 B => 413 (supera el máximo)", rq("POST", J("/api/v1/proj/chunk/%ld/%ld/1/1/4097", tok, sid), std::string(4097, 'a'), ACT).status == 413);
      CHECK("P11 cancelar borra el temporal y libera la sesión", post(J("/api/v1/proj/cancel/%ld/%ld", tok, sid)).status == 200 && !hostino::fsExists("proj.tmp"));
      CHECK("P12 tras cancelar, el proyecto activo sigue siendo la versión 3", getActive() == B1); }
    { std::string B = mkBody(5000, 4); HttpResp b = post(J("/api/v1/proj/begin/%ld/%zu/%u/3/0/1700000000000/v", tok, B.size(), crcOf(B))); long sid = jnum(b.body, "sid");
      hostino::clockAdvance(31000); projTick(hostino::clockGet());
      CHECK("P13 una transferencia inactiva vence a los 30 s: se borra el temporal y se libera el búfer", !hostino::fsExists("proj.tmp"));
      CHECK("P14 un fragmento de la sesión vencida es rechazado", chunkPost(tok, sid, 0, crcOf(B), B).status != 200);
      CHECK("P15 el lease de edición vence a los 120 s y exige habilitar de nuevo", (hostino::clockAdvance(125000), projTick(hostino::clockGet()), post(J("/api/v1/proj/begin/%ld/10/1/3/0/1700000000000/v", tok)).status == 401)); }
    tok = editHttp();
    CHECK("P16 bloquear la edición invalida el token", post(J("/api/v1/proj/lock/%ld", tok)).status == 200 && post(J("/api/v1/proj/begin/%ld/10/1/3/0/1700000000000/v", tok)).status == 401);
    tok = editHttp();
    CHECK("P17 token ajeno => 401", post(J("/api/v1/proj/begin/%ld/10/1/3/0/1700000000000/v", tok + 1)).status == 401);
    // ── H: entradas hostiles ──
    { int a = post(J("/api/v1/proj/begin/%ld/10/1/3/0/1700000000000/../x", tok)).status, b = post(J("/api/v1/proj/begin/%ld/10/1/3/0/1700000000000/a%%22b", tok)).status, c = post(J("/api/v1/proj/begin/%ld/10/1/3/0/1700000000000/a%%2Fb", tok)).status;
      CHECK("X1 nombre con caracteres peligrosos (../, comillas, %2F) => rechazado (400/404), nunca 200", (a == 400 || a == 404) && b == 400 && c == 400, a * 1000000 + b * 1000 + c); }
    CHECK("X2 longitud 0 => 400; > 192 KiB => 413", post(J("/api/v1/proj/begin/%ld/0/1/3/0/1700000000000/a", tok)).status == 400 && post(J("/api/v1/proj/begin/%ld/196609/1/3/0/1700000000000/a", tok)).status == 413);
    CHECK("X3 JSON inválido / tipos erróneos => 400", post("/api/v1/proj/begin/{{{").status == 400 && post(J("/api/v1/proj/begin/%ld/x/1/0/0/1/5",tok)).status == 400);
    CHECK("X4 cuerpo de control de 5000 B => 413 (sin reservar memoria proporcional)", rq("POST", "/api/v1/proj/begin/1/10/1/0/0/1/x", std::string(5000, '{'), ACT).status != 200);
    CHECK("X5 ruta de fragmento mal formada => 400", rq("POST", "/api/v1/proj/chunk/abc/1/2/3/4", "x", ACT).status == 400 && rq("POST", "/api/v1/proj/chunk/1/2/3", "x", ACT).status == 400 && rq("POST", "/api/v1/proj/chunk/99999999999/1/2/3/1", "x", ACT).status == 400);
    CHECK("X6 ruta desconocida del grupo => no 200", rq("POST", "/api/v1/proj/nada", "{}", ACT).status != 200);
    CHECK("X7 begin con datos que no son JSON de objeto (null/array) => 400", rq("POST", "/api/v1/proj/begin/1/10/1/0/0/1/x", "[1,2]", ACT).status != 200);
    CHECK("X8 la planta sigue intacta tras las entradas hostiles", plant() == before);
    CHECK("X9 el WebServer sigue respondiendo a /api/v1/snapshot", rq("GET", "/api/v1/snapshot").status == 200);
    // ── M: memoria durante un guardado de 192 KiB completo por HTTP ──
    { fresh(); long t2 = editHttp(); std::string BIG = mkBody(196608, 9); g_track = true; g_live = g_peak = g_maxReq = 0; if (g_map) g_map->clear();
      HttpResp c = upload(BIG, t2, 0, false); g_track = false; size_t peak = g_peak, mx = g_maxReq;
      printf("memoria: guardado de 192 KiB (48 fragmentos) por HTTP: pico simultáneo≈%zu B, mayor petición=%zu B\n", peak, mx);
      CHECK("M1 el guardado de 192 KiB termina OK", c.status == 200 && getActive() == BIG);
      CHECK("M2 mayor asignación individual ≤ 8 KiB (el cuerpo NO se reserva entero: antes arg(\"plain\") reservaba 2× el cuerpo)", mx <= 8192);
      CHECK("M3 pico de asignaciones simultáneas durante el guardado ≤ 24 KiB", peak <= 24576); }
    // ── F: barrido de CORTE DE ENERGÍA en cada operación mutante ──
    { std::string A = mkBody(9000, 11), Bn = mkBody(9000, 12);
      struct Sc { const char* name; bool preload; } scs[] = { {"guardar V2 sobre V1", true}, {"primer guardado (sin proyecto)", false} };
      for (auto& sc : scs) {
        long total = 0; { fresh(); if (sc.preload) saveUnit(A, 0, true); hostino::fsFaultsReset(); saveUnit(Bn, sc.preload ? 1 : 0, true); total = hostino::fsf.ops; }
        int nOld = 0, nNew = 0, nNone = 0, bad = 0;
        for (long N = 1; N <= total + 1; N++) {
          fresh(); if (sc.preload) saveUnit(A, 0, true); hostino::fsFaultsReset(); hostino::fsf.crashAfterOps = N; saveUnit(Bn, sc.preload ? 1 : 0, true);
          std::string w; bool ok = invariant(sc.preload ? A : std::string(), Bn, sc.name, !sc.preload, &w); if (!ok) bad++; else if (w == "old") nOld++; else if (w == "new") nNew++; else nNone++;
        }
        printf("corte de energía [%s]: %ld operaciones mutantes | quedó antigua=%d nueva=%d ninguna=%d INVÁLIDO=%d\n", sc.name, total, nOld, nNew, nNone, bad);
        char m[160]; snprintf(m, sizeof m, "F1 corte en cada operación [%s]: nunca queda una mezcla, un temporal ni un archivo dañado", sc.name); CHECK(m, bad == 0);
        snprintf(m, sizeof m, "F2 [%s]: sin corte, queda la versión nueva", sc.name); CHECK(m, nNew >= 1); }
      // restaurar
      { long total = 0; fresh(); saveUnit(A, 0, true); saveUnit(Bn, 1, true); hostino::fsFaultsReset(); { uint32_t t = 0, v = 0; projEditArm("", NOW(), &t); projRestorePrev(t, 2, true, NOW(), &v); total = hostino::fsf.ops; }
        int bad = 0; for (long N = 1; N <= total + 1; N++) {
          fresh(); saveUnit(A, 0, true); saveUnit(Bn, 1, true); hostino::fsFaultsReset(); hostino::fsf.crashAfterOps = N; uint32_t t = 0, v = 0; projEditArm("", NOW(), &t); projRestorePrev(t, 2, true, NOW(), &v);
          if (!invariant(A, Bn, "restaurar", false)) bad++; }
        printf("corte de energía [restaurar versión anterior]: %ld operaciones | INVÁLIDO=%d\n", total, bad); CHECK("F3 corte durante la restauración: queda la versión previa o la restaurada, nunca una mezcla", bad == 0); } }
    // ── F: fallos individuales: la versión previa debe sobrevivir intacta ──
    { std::string A = mkBody(9000, 21), Bn = mkBody(9000, 22);
      struct Fl { const char* n; void (*set)(); } fl[] = {
        {"open falla (1º)", []{ hostino::fsf.failOpenN = 1; }}, {"open falla (3º)", []{ hostino::fsf.failOpenN = 3; }},
        {"ENOSPC tras 5000 B", []{ hostino::fsf.failWriteAfterBytes = 5000; }}, {"ENOSPC tras 100 B", []{ hostino::fsf.failWriteAfterBytes = 100; }},
        {"close falla", []{ hostino::fsf.failCloseN = 1; }}, {"rename falla (1º)", []{ hostino::fsf.failRenameN = 1; }}, {"rename falla (2º)", []{ hostino::fsf.failRenameN = 2; }},
        {"remove falla (1º)", []{ hostino::fsf.failRemoveN = 1; }}, {"remove falla (2º)", []{ hostino::fsf.failRemoveN = 2; }},
        {"capacidad lógica 60 KB (sin espacio)", []{ hostino::fsf.capacityBytes = 60000; }} };
      for (auto& f : fl) {
        fresh(); saveUnit(A, 0, true); hostino::fsFaultsReset(); f.set(); int r = saveUnit(Bn, 1, true); bool orphan = hostino::fsExists("proj.tmp");
        std::string w; bool ok = invariant(A, Bn, f.n, false, &w);
        char m[200]; snprintf(m, sizeof m, "F4 fallo '%s': tras reinicio queda la versión previa o la nueva, íntegra (resultado=%s, guardado=%s)", f.n, w.c_str(), projResName(r)); CHECK(m, ok);
        if (r != PJ_OK) { snprintf(m, sizeof m, "F5 fallo '%s': guardado fallido => la versión previa sigue activa y no queda temporal", f.n); CHECK(m, w == "old" && !orphan, w + (orphan ? " +huerfano" : "") + " r=" + std::to_string(r)); } }
      // escritura corta SILENCIOSA (el medio informa éxito y persiste menos)
      for (long cut : {0L, 50L, 400L, 3000L}) {
        fresh(); saveUnit(A, 0, true); hostino::fsFaultsReset(); hostino::fsf.silentTruncateAt = cut; int r = saveUnit(Bn, 1, true); std::string w; bool ok = invariant(A, Bn, "silenciosa", false, &w);
        char m[160]; snprintf(m, sizeof m, "F6 escritura corta silenciosa (corte a %ld B): se detecta (%s) y la versión previa queda intacta", cut, projResName(r)); CHECK(m, r != PJ_OK && ok && w == "old"); }
      // reintento tras un fallo transitorio: el cliente puede reanudar el mismo fragmento
      { fresh(); saveUnit(A, 0, true); uint32_t tok2 = 0, sid = 0, ver = 0; projEditArm("", NOW(), &tok2); projBegin(tok2, "n", Bn.size(), crcOf(Bn), 1, false, 1e12, NOW(), &sid, &ver);
        std::string c0 = Bn.substr(0, 4096); hostino::fsFaultsReset(); hostino::fsf.failWriteAfterBytes = 100;
        int r1 = projChunkStart(tok2, sid, 0, crcOf(c0), c0.size(), NOW()); projChunkData((const uint8_t*)c0.data(), c0.size()); uint32_t nx = 0; int r2 = projChunkEnd(NOW(), &nx);
        hostino::fsFaultsReset(); int r3 = projChunkStart(tok2, sid, 0, crcOf(c0), c0.size(), NOW()); projChunkData((const uint8_t*)c0.data(), c0.size()); int r4 = projChunkEnd(NOW(), &nx);
        CHECK("F7 un fragmento que falló por ENOSPC puede REINTENTARSE (mismo seq) y la transferencia continúa", r1 == PJ_OK && r2 != PJ_OK && r3 == PJ_OK && r4 == PJ_OK && nx == 1, (r1 * 1000 + r2 * 100 + r3 * 10 + r4)); } }
    { std::string A = mkBody(9000, 51), Bn = mkBody(9000, 52); fresh(); saveUnit(A, 0, true); uint32_t t = 0, sid = 0, ver = 0; projEditArm("", NOW(), &t); projBegin(t, "n", Bn.size(), crcOf(Bn), 1, false, 1e12, NOW(), &sid, &ver);
      std::string c0 = Bn.substr(0, 4096); hostino::fsf.failWriteAfterBytes = 100; projChunkStart(t, sid, 0, crcOf(c0), c0.size(), NOW()); projChunkData((const uint8_t*)c0.data(), c0.size()); uint32_t nx; projChunkEnd(NOW(), &nx); hostino::fsFaultsReset();
      CHECK("F8a tras un fallo, el temporal sigue mientras la transferencia está viva", hostino::fsExists("proj.tmp"));
      hostino::clockAdvance(PROJ_SESSION_IDLE_MS + 1000); projTick(hostino::clockGet());
      CHECK("F8 una transferencia abandonada vence por inactividad y se borra el temporal; la versión activa sigue íntegra", !hostino::fsExists("proj.tmp") && readFile("proj.json").size() > 9000); }
    // ── R: recuperación al arrancar (archivos dañados / metadatos inconsistentes) ──
    { std::string A = mkBody(9000, 31), Bn = mkBody(9000, 32); fresh(); saveUnit(A, 0, true); saveUnit(Bn, 1, true);        // activo=V2(B), prev=V1(A)
      std::string act = readFile("proj.json"), prv = readFile("proj.prev");
      auto boot = [&](const char* what, const std::string& a, const std::string& p, const std::string& t, bool wantA, bool wantB, bool wantNone) {
        hostino::fsRemoveAll(); if (!a.empty()) hostino::fsPutFile("proj.json", a); if (!p.empty()) hostino::fsPutFile("proj.prev", p); if (!t.empty()) hostino::fsPutFile("proj.tmp", t); hostino::fsPowerCycle(); projInit();
        ProjHdr h; int r = projReadHeader("/proj.json", &h); std::string body = r == PJ_OK ? readFile("proj.json").substr(h.hdrBytes) : std::string();
        bool ok = (wantA && body == A) || (wantB && body == Bn) || (wantNone && (r == PJ_NO_ACTIVE || r == PJ_CORRUPT)); if (!ok) printf("  R: '%s' => r=%d len=%zu\n", what, r, body.size()); CHECK(what, ok && !hostino::fsExists("proj.tmp")); };
      boot("R1 activo truncado => se restaura la versión anterior", act.substr(0, act.size() / 2), prv, "", true, false, false);
      std::string flip = act; flip[flip.size() - 10] ^= 0x01; boot("R2 activo con 1 bit alterado (CRC) => se restaura la anterior", flip, prv, "", true, false, false);
      std::string hd = act; hd.replace(hd.find("\"len\":9000"), 10, "\"len\":9001"); boot("R3 metadatos inconsistentes (len del encabezado) => se restaura la anterior", hd, prv, "", true, false, false);
      boot("R4 activo ausente y anterior válida => se restaura la anterior", "", prv, "", true, false, false);
      boot("R5 activo vacío (0 B) => se restaura la anterior", std::string(), prv, "", true, false, true);
      boot("R6 activo y anterior dañados => sin proyecto (no se inventa nada)", act.substr(0, 20), prv.substr(0, 20), "", false, false, true);
      boot("R7 temporal VÁLIDO más nuevo y activo válido => se completa el commit (mayor versión)", prv, "", act, false, true, false);    // activo=V1(A) + tmp=V2(B)
      boot("R8 temporal INCOMPLETO => se descarta y el activo queda", act, prv, act.substr(0, act.size() - 30), false, true, false);
      boot("R9 temporal con CRC erróneo => se descarta", act, prv, flip, false, true, false);
      boot("R10 temporal válido pero MÁS VIEJO que el activo => se descarta", act, "", prv, false, true, false);
      boot("R11 basura binaria como activo y sin anterior => sin proyecto", std::string("\x00\x01\xff garbage\n", 12), "", "", false, false, true);
      boot("R12 encabezado con ver=0 / len negativo => archivo corrupto", "{\"f\":\"plcmde-scada\",\"fv\":1,\"ver\":0,\"len\":5,\"crc\":1,\"ts\":1,\"name\":\"a\"}\nhello", "", "", false, false, true); }
    // ── C: separación respecto del runtime y de los comandos ──
    { fresh(); scans(3); std::string p0 = plant(); long t3 = editHttp(); upload(mkBody(5000, 41), t3, 0, false); upload(mkBody(5000, 42), t3, 1, false); post(J("/api/v1/proj/restore/%ld/2/1", t3)); scans(3);
      CHECK("C1 guardar/restaurar proyectos no modifica salidas, VCMD, consignas ni el modo del PLC", plant() == p0);
      CHECK("C2 el programa PLC (/program.json) no se toca", readFile("program.json") == std::string(PROG));
      CHECK("C3 el PLC sigue en RUN", plcMode == PLC_RUN);
      CHECK("C4 la edición NO arma el canal de comandos (cmd_enabled y arm independientes)", !scadaCmdArmed(NOW())); }
    printf("PASS=%d FAIL=%d\n", pass, fail);
    return fail ? 1 : 0;
}
