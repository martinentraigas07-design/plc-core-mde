// E9.1-C — Persistencia SPIFFS con inyección de fallos sobre tagsSaveEx/tagsLoadEx REALES (+ /save real vía HTTP).
// Modelo: VFS real sobre directorio de host; fallos por ld --wrap (open/write/close/rename/remove) y corte de energía tras N operaciones mutantes.
// IMPORTANTE: esto verifica la LÓGICA de recuperación del firmware frente a ese modelo. NO demuestra el comportamiento del SPIFFS real
// ante cortes de energía (rename no es atómico garantizado en SPIFFS): PENDIENTE en hardware.
#include "hostino.h"
#include "PLC_CORE_MDE.ino.cpp"
#include <cstdio>
#include <cstring>
static int pass = 0, fail = 0;
#define CHECK(n, c) do { if (c) pass++; else { fail++; printf("  FALLA: %s (línea %d)\n", n, __LINE__); } } while (0)
static std::string nameOf(TagType t, int i) { Tag* g = tagGet(t, i); return g ? std::string(g->name) : std::string("<null>"); }
static void setDO(int i, const char* nm) { tagSet(TAG_DO, i, nm, "c"); }
int main() {
    hostino::fsMount("/tmp/hostino_fs_pf"); hostino::fsRemoveAll(); hostino::clockSet(1000);
    Serial.begin(115200); SPIFFS.begin(true); tagsInit();
    // Estado inicial A guardado correctamente
    setDO(0, "ESTADO_A"); CHECK("guardado inicial OK", tagsSaveEx() == TAGS_OK);
    CHECK("archivo /tags.json existe", hostino::fsExists("tags.json"));
    std::string base; hostino::fsGetFile("tags.json", &base);
    // === Barrido de corte de energía: para cada N, se corta tras N operaciones mutantes durante el guardado de B ===
    int okOld = 0, okNew = 0, bad = 0, maxOps = 0;
    hostino::fsRemoveAll(); hostino::fsFaultsReset(); tagsInit(); setDO(0, "ESTADO_A"); tagsSaveEx(); hostino::fsFaultsReset(); setDO(0, "ESTADO_B"); tagsSaveEx();
    long totalOps = hostino::fsf.ops; printf("operaciones mutantes de un guardado completo (con respaldo): %ld\n", totalOps);
    for (long N = 1; N <= totalOps + 2; N++) {
        hostino::fsRemoveAll(); hostino::fsFaultsReset(); tagsInit(); setDO(0, "ESTADO_A"); tagsSaveEx();
        hostino::fsFaultsReset(); hostino::fsf.crashAfterOps = N;
        setDO(0, "ESTADO_B"); TagsErr e = tagsSaveEx();
        bool crashed = hostino::fsf.crashed; if (hostino::fsf.ops > maxOps) maxOps = (int)hostino::fsf.ops;
        hostino::fsPowerCycle();                    // "reinicio": se conservan los archivos tal como quedaron
        tagsInit(); TagsLoadResult r = tagsLoadEx();
        std::string nm = nameOf(TAG_DO, 0);
        bool isA = nm == "ESTADO_A", isB = nm == "ESTADO_B";
        if (isA) okOld++; else if (isB) okNew++; else { bad++; printf("  N=%ld: tras reinicio el tag es '%s' (load=%d, save=%d, crashed=%d) <- configuración perdida/corrupta\n", N, nm.c_str(), (int)r, (int)e, (int)crashed); }
        if (!crashed) { CHECK("sin corte: el guardado debe terminar OK", e == TAGS_OK); CHECK("sin corte: queda B", isB); }
    }
    printf("barrido corte de energía: ops máx por guardado=%d | quedó A=%d quedó B=%d INVÁLIDO=%d\n", maxOps, okOld, okNew, bad);
    CHECK("corte de energía: nunca se pierde la configuración (A o B)", bad == 0);
    // === Fallos individuales (la configuración previa debe sobrevivir) ===
    struct F { const char* n; void (*set)(); } fs[] = {
        {"open falla", []{ hostino::fsf.failOpenN = 1; }},
        {"escritura corta (ENOSPC) tras 50 B", []{ hostino::fsf.failWriteAfterBytes = 50; }},
        {"close falla", []{ hostino::fsf.failCloseN = 1; }},
        {"rename falla (1º)", []{ hostino::fsf.failRenameN = 1; }},
        {"rename falla (2º)", []{ hostino::fsf.failRenameN = 2; }},
        {"remove falla", []{ hostino::fsf.failRemoveN = 1; }},
        {"capacidad lógica 100 B", []{ hostino::fsf.capacityBytes = 100; }},
    };
    for (auto& f : fs) {
        hostino::fsRemoveAll(); hostino::fsFaultsReset(); tagsInit(); setDO(0, "ESTADO_A"); tagsSaveEx();
        hostino::fsFaultsReset(); f.set(); setDO(0, "ESTADO_B"); TagsErr e = tagsSaveEx(); bool orphan = hostino::fsExists("tags.tmp");
        hostino::fsPowerCycle(); tagsInit(); tagsLoadEx(); std::string nm = nameOf(TAG_DO, 0);
        char m[160]; snprintf(m, sizeof m, "fallo '%s': tras reinicio queda A o B (no defaults/vacío) -> '%s' save=%d", f.n, nm.c_str(), (int)e); CHECK(m, nm == "ESTADO_A" || nm == "ESTADO_B");
        if (e != TAGS_OK && std::string(f.n).find("escritura") != std::string::npos) { snprintf(m, sizeof m, "fallo '%s': no queda /tags.tmp huérfano", f.n); CHECK(m, !orphan); }
        if (e != TAGS_OK) { snprintf(m, sizeof m, "fallo '%s': guardado fallido => la configuración previa A sobrevive", f.n); CHECK(m, nm == "ESTADO_A"); }
    }
    // === Archivos dañados ===
    hostino::fsRemoveAll(); hostino::fsFaultsReset(); tagsInit(); setDO(0, "ESTADO_A"); tagsSaveEx(); setDO(0, "ESTADO_B"); tagsSaveEx();   // ahora: json=B, bak=A
    std::string good; hostino::fsGetFile("tags.json", &good);
    auto reload = [&](const char* what, const std::string& content, const char* expectName, bool expectDefaults) {
        hostino::fsPutFile("tags.json", content); tagsInit(); tagsLoadEx(); std::string nm = nameOf(TAG_DO, 0);
        char m[160]; snprintf(m, sizeof m, "%s: tras carga DO0='%s' esperado '%s'", what, nm.c_str(), expectDefaults ? "(defaults)" : expectName);
        if (expectDefaults) CHECK(m, nm != "ESTADO_A" && nm != "ESTADO_B"); else CHECK(m, nm == expectName);
    };
    reload("json vacío -> recupera .bak (A)", "", "ESTADO_A", false);
    reload("json truncado -> recupera .bak", good.substr(0, good.size() / 2), "ESTADO_A", false);
    hostino::fsPutFile("tags.bak", good);   // bak válido = B
    reload("json con basura binaria -> recupera .bak", std::string("\x00\x01\xff garbage", 10), "ESTADO_B", false);
    reload("json NUL embebido", good.substr(0, 20) + std::string(1, '\0') + good.substr(20), "ESTADO_B", false);
    { hostino::fsPutFile("tags.json", good); tagsInit(); tagsLoadEx(); setDO(0, "OTRO"); std::string o; tagsInit(); setDO(0, "NULTAG"); tagsSaveEx(); hostino::fsGetFile("tags.json", &o);
      hostino::fsPutFile("tags.bak", good); reload("json válido + NUL + basura (archivo corrupto) -> bak", o + std::string(1, '\0') + "basura", "ESTADO_B", false);
      std::string big = o; big.insert(big.size() - 2, std::string(60000, ' ')); hostino::fsPutFile("tags.bak", good);
      reload("json válido pero > 48 KiB -> se rechaza y se usa bak", big, "ESTADO_B", false); }
    reload("json de tipo erróneo ({\"tags\":5})", "{\"tags\":5}", "ESTADO_B", false);
    reload("json enorme (> 48 KiB) -> no se lee", std::string(60000, ' '), "ESTADO_B", false);
    // sin json ni bak ni tmp -> defaults
    hostino::fsRemoveAll(); tagsInit(); setDO(0, "X"); TagsLoadResult r = tagsLoadEx(); CHECK("sin archivos => defaults (NOFILE)", r == TAGS_LOAD_DEFAULTS_NOFILE);
    // /tags.tmp completo sin json => recuperación
    hostino::fsRemoveAll(); tagsInit(); setDO(0, "ESTADO_TMP"); tagsSaveEx(); std::string t; hostino::fsGetFile("tags.json", &t);
    hostino::fsRemoveAll(); hostino::fsPutFile("tags.tmp", t); tagsInit(); r = tagsLoadEx(); CHECK("json ausente + tmp completo => RECOVERED_TMP", r == TAGS_LOAD_RECOVERED_TMP && nameOf(TAG_DO, 0) == "ESTADO_TMP");
    // ── E9.1-D R4 (mutante P02): escritura corta SILENCIOSA (fwrite informa éxito, el medio persiste menos) ──
    for (long cut : {0L, 1L, 20L, 60L}) {
        hostino::fsRemoveAll(); hostino::fsFaultsReset(); tagsInit(); setDO(0, "ESTADO_A"); tagsSaveEx(); std::string antes; hostino::fsGetFile("tags.json", &antes);
        hostino::fsFaultsReset(); hostino::fsf.silentTruncateAt = cut; setDO(0, "ESTADO_B"); TagsErr e = tagsSaveEx();
        std::string despues; hostino::fsGetFile("tags.json", &despues);
        CHECK("escritura corta silenciosa => ERR_IO (la verificación de tamaño la detecta)", e == TAGS_ERR_IO);
        CHECK("escritura corta silenciosa => /tags.json anterior intacto y sin /tags.tmp", despues == antes && !hostino::fsExists("tags.tmp"));
        hostino::fsFaultsReset(); tagsInit(); TagsLoadResult r = tagsLoadEx(); CHECK("tras escritura corta silenciosa se recupera ESTADO_A", r == TAGS_LOAD_OK && nameOf(TAG_DO, 0) == "ESTADO_A");
    }
    printf("PASS=%d FAIL=%d\n", pass, fail);
    return fail ? 1 : 0;
}
