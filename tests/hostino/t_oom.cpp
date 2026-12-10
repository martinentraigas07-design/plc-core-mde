// E9.1-C — Memoria: peor caso de TAGs (≈47 KB), inyección de fallos de asignación (malloc/calloc/realloc/operator new vía ld --wrap) y transaccionalidad.
// Mide asignaciones simultáneas en el host (bytes pico por malloc). NO es el heap del ESP32 (otro allocator, fragmentación y tamaño distintos).
#include "hostino.h"
#include "PLC_CORE_MDE.ino.cpp"
#include <cstdio>
#include <cstring>
#include <cstdlib>
static int pass = 0, fail = 0;
#define CHECK(n, c) do { if (c) pass++; else { fail++; printf("  FALLA: %s (línea %d)\n", n, __LINE__); } } while (0)
extern "C" {
void* __real_malloc(size_t); void* __real_calloc(size_t, size_t); void* __real_realloc(void*, size_t); void __real_free(void*);
static long g_failAt = 0, g_cnt = 0; static size_t g_live = 0, g_peak = 0, g_maxReq = 0; static bool g_track = false;
static bool failNow() { if (!g_track) return false; g_cnt++; return g_failAt && g_cnt == g_failAt; }
void* __wrap_malloc(size_t n) { if (failNow()) return nullptr; if (g_track) { if (n > g_maxReq) g_maxReq = n; g_live += n; if (g_live > g_peak) g_peak = g_live; } return __real_malloc(n); }
void* __wrap_calloc(size_t a, size_t b) { if (failNow()) return nullptr; if (g_track) { g_live += a * b; if (a * b > g_maxReq) g_maxReq = a * b; if (g_live > g_peak) g_peak = g_live; } return __real_calloc(a, b); }
void* __wrap_realloc(void* p, size_t n) { if (failNow()) return nullptr; if (g_track && n > g_maxReq) g_maxReq = n; return __real_realloc(p, n); }
}
struct Cap { std::string s; };
static bool capSink(const char* c, size_t n, void* ctx) { ((Cap*)ctx)->s.append(c, n); return true; }
int main() {
    hostino::fsMount("/tmp/hostino_fs_oom"); hostino::fsRemoveAll(); hostino::clockSet(1000); Serial.begin(115200); SPIFFS.begin(true); tagsInit();
    // Peor caso: todos los TAGs con nombre y comentario de longitud máxima, 100 % caracteres a escapar
    int set = 0;
    { static const struct { TagType t; int base, max; } TT[] = { {TAG_DI,0,MAX_TAGS_DI},{TAG_DO,16,MAX_TAGS_DO},{TAG_AI,32,MAX_TAGS_AI},{TAG_RDI,40,MAX_TAGS_RDI},{TAG_RDO,104,MAX_TAGS_RDO},{TAG_RAI,168,MAX_TAGS_RAI},{TAG_MEM,200,MAX_TAGS_MEM} };
      for (auto& x : TT) for (int k = 0; k < x.max; k++) { Tag& g = tags[x.base + k]; g.type = x.t; g.index = k; g.used = true; g.invert = true; } }   // los 232 slots, índices válidos
    for (int i = 0; i < MAX_TAGS_TOTAL; i++) if (tags[i].used) {
        memset(tags[i].name, '"', sizeof(tags[i].name) - 1); tags[i].name[sizeof(tags[i].name) - 1] = 0;           // 23 caracteres a escapar
        char u[8]; snprintf(u, sizeof u, "%04d", set); memcpy(tags[i].name + (TAG_NAME_LEN - 1 - 4), u, 4);     // únicos (los 4 últimos no se escapan)
        memset(tags[i].comment, '"', sizeof(tags[i].comment) - 1); tags[i].comment[sizeof(tags[i].comment) - 1] = 0; set++; }
    Cap c; bool ok = tagsStream(capSink, &c);
    printf("peor caso: %d TAGs, JSON=%zu B (tope de lectura %d B)\n", set, c.s.size(), TAGS_JSON_MAX_IN);
    CHECK("tagsStream completa", ok); CHECK("el peor caso entra en el tope de lectura (48 KiB)", c.s.size() <= (size_t)TAGS_JSON_MAX_IN);
    // Relectura: ida y vuelta con parser real (medir pico de asignación)
    g_track = true; g_live = g_peak = g_maxReq = 0; g_cnt = 0; g_failAt = 0;
    char msg[96]; TagsErr e = tagsFromJSONEx(c.s.c_str(), msg, sizeof msg, false);
    g_track = false; printf("tagsFromJSONEx(%zu B): err=%d, pico de asignaciones vivas≈%zu B, mayor petición=%zu B, nº de asignaciones=%ld\n", c.s.size(), (int)e, g_peak, g_maxReq, g_cnt);
    CHECK("peor caso se analiza (o se rechaza limpiamente)", e == TAGS_OK || e == TAGS_ERR_FIELD || e == TAGS_ERR_DUP);
    CHECK("E9.1-D R1: el análisis ya NO pide un bloque contiguo grande (mayor petición ≤ 4 KiB; antes ≈ 92 KB)", g_maxReq <= 4096);
    CHECK("E9.1-D R1: pico de asignaciones durante el análisis ≤ 4 KiB", g_peak <= 4096);
    // Barrido OOM: falla la asignación N-ésima (N=1..total) durante tagsFromJSONEx; el estado de TAGs NO debe cambiar y no debe haber fallo de memoria
    tagsInit(); tagSet(TAG_DO, 0, "BASE", "b"); std::string good; { Cap g; tagsStream(capSink, &g); good = g.s; }
    long total = 0; { g_track = true; g_cnt = 0; g_failAt = 0; tagsFromJSONEx(good.c_str(), msg, sizeof msg); total = g_cnt; g_track = false; }
    int clean = 0, nomem = 0, other = 0;
    for (long n = 1; n <= total + 1; n++) {
        tagsInit(); tagSet(TAG_DO, 0, "BASE", "b"); std::string before(tags[0].name);
        std::string modified = good; size_t p = modified.find("\"BASE\""); if (p != std::string::npos) modified.replace(p, 6, "\"CAMB\"");
        g_track = true; g_cnt = 0; g_failAt = n; TagsErr r = tagsFromJSONEx(modified.c_str(), msg, sizeof msg); g_track = false; g_failAt = 0;
        Tag* t0 = tagGet(TAG_DO, 0); std::string after = t0 ? t0->name : "<null>";
        if (r == TAGS_OK) { if (n <= total) other++; /* la asignación N-ésima no existió en esta ruta */ }
        else if (r == TAGS_ERR_NOMEM) { nomem++; if (after == "BASE") clean++; }
        else other++;
        if (r != TAGS_OK) CHECK("fallo de memoria => TAGs sin cambios (transaccional)", after == "BASE");
    }
    printf("barrido OOM sobre %ld asignaciones: NOMEM=%d (limpios=%d) otros=%d\n", total, nomem, clean, other);
    CHECK("al menos un punto de fallo produjo NOMEM controlado", nomem > 0 || total == 0);
    // OOM en carga de archivo grande (readAll) y en guardado
    hostino::fsRemoveAll(); tagsInit(); tagSet(TAG_DO, 0, "GUARDADO", "x"); CHECK("guardado normal", tagsSaveEx() == TAGS_OK);
    for (long n = 1; n <= 6; n++) { tagsInit(); g_track = true; g_cnt = 0; g_failAt = n; TagsLoadResult r = tagsLoadEx(); g_track = false; g_failAt = 0; (void)r; Tag* t0 = tagGet(TAG_DO, 0); CHECK("OOM durante carga: sin caída ni TAG nulo", t0 != nullptr); }
    // ── E9.1-D R1: semántica del lector progresivo (misma conducta observable que el DynamicJsonDocument anterior) ──
    { char m[96]; tagsInit();
      CHECK("raíz con claves desconocidas y 'tags' al final", tagsFromJSONEx("{\"x\":[1,{\"a\":2}],\"v\":\"s\",\"tags\":[{\"type\":\"DO\",\"index\":1,\"name\":\"A1\"}]}", m, sizeof m) == TAGS_OK && !strcmp(tagGet(TAG_DO,1)->name, "A1"));
      CHECK("AO/RAO se ignoran", tagsFromJSONEx("{\"tags\":[{\"type\":\"AO\",\"index\":0},{\"type\":\"RAO\",\"index\":3}]}", m, sizeof m) == TAGS_OK);
      CHECK("clave 'tags' repetida: vale la primera", tagsFromJSONEx("{\"tags\":[{\"type\":\"DO\",\"index\":2,\"name\":\"P1\"}],\"tags\":[{\"type\":\"ZZ\"}]}", m, sizeof m) == TAGS_OK && !strcmp(tagGet(TAG_DO,2)->name, "P1"));
      CHECK("arreglo vacío es válido", tagsFromJSONEx("{\"tags\":[]}", m, sizeof m) == TAGS_OK);
      CHECK("'tags' no es arreglo => FIELD", tagsFromJSONEx("{\"tags\":5}", m, sizeof m) == TAGS_ERR_FIELD);
      CHECK("raíz no objeto => FIELD", tagsFromJSONEx("[1,2]", m, sizeof m) == TAGS_ERR_FIELD);
      CHECK("vacío / blancos => JSON", tagsFromJSONEx("   ", m, sizeof m) == TAGS_ERR_JSON && tagsFromJSONEx("", m, sizeof m) == TAGS_ERR_JSON);
      CHECK("basura final => JSON", tagsFromJSONEx("{\"tags\":[]} x", m, sizeof m) == TAGS_ERR_JSON);
      CHECK("coma sobrante => JSON", tagsFromJSONEx("{\"tags\":[{\"type\":\"DO\",\"index\":0},]}", m, sizeof m) == TAGS_ERR_JSON);
      CHECK("cadena sin cerrar => JSON", tagsFromJSONEx("{\"tags\":[{\"name\":\"abc}]}", m, sizeof m) == TAGS_ERR_JSON);
      CHECK("escape inválido => JSON", tagsFromJSONEx("{\"tags\":[{\"name\":\"a\\q\"}]}", m, sizeof m) == TAGS_ERR_JSON);
      CHECK("anidamiento excesivo => JSON (sin desbordar la pila)", [&]{ std::string d = "{\"tags\":["; for (int i = 0; i < 5000; i++) d += "["; return tagsFromJSONEx(d.c_str(), m, sizeof m) == TAGS_ERR_JSON; }());
      // el JSON mal formado se detecta ANTES de validar campos (como con el documento completo): error de campo en el registro 0 + basura al final => JSON
      CHECK("orden de errores: JSON antes que campo", tagsFromJSONEx("{\"tags\":[{\"type\":\"DO\",\"index\":99},{\"type\":", m, sizeof m) == TAGS_ERR_JSON);
      CHECK("registro de 3000 B => CAP y sin cambios", [&]{ tagsInit(); std::string before = tagGet(TAG_DO,0)->name; std::string r = "{\"tags\":[{\"type\":\"DO\",\"index\":0,\"name\":\"" + std::string(3000, 'x') + "\"}]}"; TagsErr x = tagsFromJSONEx(r.c_str(), m, sizeof m); return x == TAGS_ERR_CAP && before == tagGet(TAG_DO,0)->name; }());
      CHECK("nombre largo (<1 KiB) se acepta y se trunca como antes", [&]{ tagsInit(); std::string r = "{\"tags\":[{\"type\":\"DO\",\"index\":0,\"name\":\"" + std::string(500, 'n') + "\"}]}"; return tagsFromJSONEx(r.c_str(), m, sizeof m) == TAGS_OK && strlen(tagGet(TAG_DO,0)->name) == TAG_NAME_LEN - 1; }());
      CHECK("más de MAX_TAGS_TOTAL elementos => CAP", [&]{ std::string r = "{\"tags\":["; for (int i = 0; i < MAX_TAGS_TOTAL + 1; i++) r += (i ? ",{}" : "{}"); r += "]}"; return tagsFromJSONEx(r.c_str(), m, sizeof m) == TAGS_ERR_CAP; }());
      // transaccionalidad: error en el último registro => ningún TAG cambia
      tagsInit(); tagSet(TAG_DO, 5, "ORIG", "");
      CHECK("transaccional: 2.º registro inválido => el 1.º no se aplica", tagsFromJSONEx("{\"tags\":[{\"type\":\"DO\",\"index\":5,\"name\":\"NUEVO\"},{\"type\":\"DI\",\"index\":99}]}", m, sizeof m) == TAGS_ERR_RANGE && !strcmp(tagGet(TAG_DO,5)->name, "ORIG"));
      CHECK("nombre repetido estricto => DUP y sin cambios", tagsFromJSONEx("{\"tags\":[{\"type\":\"DO\",\"index\":6,\"name\":\"ORIG\"}]}", m, sizeof m) == TAGS_ERR_DUP && strcmp(tagGet(TAG_DO,6)->name, "ORIG") != 0);
    }
    // ── E9.1-D R4 (mutante P05): un archivo sobredimensionado NO debe provocar una asignación del tamaño del archivo ──
    { hostino::fsRemoveAll(); tagsInit(); tagSet(TAG_DO, 0, "KEEP", ""); tagsSaveEx();
      std::string big(2 * 1024 * 1024, ' '); big.replace(0, 9, "{\"tags\":[");
      hostino::fsPutFile("/tags.json", big);
      g_track = true; g_maxReq = 0; g_peak = 0; g_cnt = 0; tagsInit(); TagsLoadResult r = tagsLoadEx(); g_track = false;
      CHECK("archivo de 2 MiB: no se asigna un búfer de ese tamaño (mayor petición ≤ tope + 1)", g_maxReq <= (size_t)TAGS_JSON_MAX_IN + 1);
      CHECK("archivo de 2 MiB: se descarta y se recupera el respaldo o defaults", r == TAGS_LOAD_RECOVERED_BAK || r == TAGS_LOAD_INVALID_DEFAULTS);
    }
    printf("PASS=%d FAIL=%d\n", pass, fail); return fail ? 1 : 0;
}
