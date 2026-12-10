// Pruebas del plc_tags.cpp REAL del firmware (compilado en host con shims de Arduino/SPIFFS) bajo ASan+UBSan.
#include <string>
#include <vector>
#include <cstdlib>
#include <sys/stat.h>
#include <ArduinoJson.h>
#include "plc_tags.h"
#include <SPIFFS.h>
unsigned long g_millis = 0; SerialT Serial; SpiffsFault g_fs; SPIFFSFS SPIFFS;
static int pass = 0, fails = 0;
static void ck(const char* n, bool ok, const std::string& d = "") { if (ok) { pass++; printf("PASS %s\n", n); } else { fails++; printf("FAIL %s  -> %s\n", n, d.c_str()); } }
static std::string dump() { static char b[70000]; size_t n = 0; TagsErr e = tagsToJSONEx(b, sizeof b, &n); return e == TAGS_OK ? std::string(b, n) : std::string("<ERR>"); }
static std::string rd(const char* p) { std::string path = g_fs.dir + p; FILE* f = fopen(path.c_str(), "rb"); if (!f) return "<none>"; std::string s; char c[512]; size_t n; while ((n = fread(c, 1, sizeof c, f)) > 0) s.append(c, n); fclose(f); return s; }
static void wr(const char* p, const std::string& s) { std::string path = g_fs.dir + p; FILE* f = fopen(path.c_str(), "wb"); fwrite(s.data(), 1, s.size(), f); fclose(f); }
static void rm(const char* p) { std::string path = g_fs.dir + p; remove(path.c_str()); }
static void cleanFs() { rm("/tags.json"); rm("/tags.tmp"); rm("/tags.bak"); rm("/tags.bad"); g_fs.ops = 0; g_fs.crashAt = -1; g_fs.writeQuota = -1; g_fs.failRename = false; g_fs.failOpenW = false; }
static bool validJson(const std::string& s) { DynamicJsonDocument d(80000); return deserializeJson(d, s.c_str()) == DeserializationError::Ok; }

int main() {
  mkdir(g_fs.dir.c_str(), 0777); cleanFs(); tagsInit();
  const std::string DEF = dump();
  ck("defaults: JSON válido con 40 TAGs", validJson(DEF) && DEF.find("\"IN1\"") != std::string::npos);

  // ── escape y ida y vuelta ──
  ck("tagSet con comillas y barra", tagSet(TAG_MEM, 0, "a\"b\\c", "x\"y\\z"));
  std::string j = dump(); ck("escapa comillas y barras invertidas (JSON válido)", validJson(j) && j.find("a\\\"b\\\\c") != std::string::npos, j.substr(j.find("MEM") - 12, 80));
  { DynamicJsonDocument d(80000); deserializeJson(d, j.c_str()); bool found = false; for (JsonObject o : d["tags"].as<JsonArray>()) if (!strcmp(o["type"] | "", "MEM")) found = !strcmp(o["name"] | "", "a\"b\\c") && !strcmp(o["comment"] | "", "x\"y\\z"); ck("ida y vuelta conserva el texto exacto", found); }
  ck("el texto escapado se acepta de vuelta", tagsFromJSONEx(j.c_str(), nullptr, 0) == TAGS_OK && dump() == j);
  char e[64]; ck("tagsEscape: caso simple", tagsEscape(e, sizeof e, "a\"\\\n") == 7 && !strcmp(e, "a\\\"\\\\\\n"), e);
  ck("tagsEscape: no entra => (size_t)-1 sin pasarse", tagsEscape(e, 4, "\"\"\"\"") == (size_t)-1);
  ck("tagsEscape: control => \\u00XX", tagsEscape(e, sizeof e, "\x01") == 6 && !strcmp(e, "\\u0001"));

  // ── entradas inválidas: errores explícitos y NINGÚN cambio ──
  tagsInit(); const std::string BASE = dump();
  struct Bad { const char* n; std::string js; TagsErr want; };
  std::string big(TAGS_JSON_MAX_IN + 10, ' ');
  std::vector<Bad> bad = {
    { "JSON mal formado", "{\"tags\":[", TAGS_ERR_JSON }, { "vacío", "", TAGS_ERR_JSON }, { "sin arreglo tags", "{\"x\":1}", TAGS_ERR_FIELD },
    { "tags no es arreglo", "{\"tags\":5}", TAGS_ERR_FIELD }, { "elemento no objeto", "{\"tags\":[1]}", TAGS_ERR_FIELD },
    { "demasiado grande", big, TAGS_ERR_TOO_BIG },
    { "index fuera de rango (DI 16)", "{\"tags\":[{\"type\":\"DI\",\"index\":16,\"name\":\"X\"}]}", TAGS_ERR_RANGE },
    { "index negativo", "{\"tags\":[{\"type\":\"DI\",\"index\":-1,\"name\":\"X\"}]}", TAGS_ERR_RANGE },
    { "index enorme (cabe en int)", "{\"tags\":[{\"type\":\"MEM\",\"index\":99999999,\"name\":\"X\"}]}", TAGS_ERR_RANGE },
    { "index enorme (no cabe en int)", "{\"tags\":[{\"type\":\"MEM\",\"index\":99999999999,\"name\":\"X\"}]}", TAGS_ERR_FIELD },
    { "index texto", "{\"tags\":[{\"type\":\"DI\",\"index\":\"3\",\"name\":\"X\"}]}", TAGS_ERR_FIELD },
    { "index decimal", "{\"tags\":[{\"type\":\"DI\",\"index\":1.5,\"name\":\"X\"}]}", TAGS_ERR_FIELD },
    { "tipo desconocido", "{\"tags\":[{\"type\":\"ZZ\",\"index\":0,\"name\":\"X\"}]}", TAGS_ERR_TYPE },
    { "tipo no texto", "{\"tags\":[{\"type\":3,\"index\":0}]}", TAGS_ERR_FIELD },
    { "name no texto", "{\"tags\":[{\"type\":\"DI\",\"index\":0,\"name\":7}]}", TAGS_ERR_FIELD },
    { "name con control", "{\"tags\":[{\"type\":\"DI\",\"index\":0,\"name\":\"a\\u0001b\"}]}", TAGS_ERR_FIELD },
    { "comment con salto de línea", "{\"tags\":[{\"type\":\"DI\",\"index\":0,\"comment\":\"a\\nb\"}]}", TAGS_ERR_FIELD },
    { "invert no booleano", "{\"tags\":[{\"type\":\"DI\",\"index\":0,\"invert\":\"si\"}]}", TAGS_ERR_FIELD },
    { "(tipo,index) repetido", "{\"tags\":[{\"type\":\"DI\",\"index\":0,\"name\":\"A\"},{\"type\":\"DI\",\"index\":0,\"name\":\"B\"}]}", TAGS_ERR_DUP },
    { "nombre repetido entre TAGs nuevos", "{\"tags\":[{\"type\":\"DI\",\"index\":0,\"name\":\"A\"},{\"type\":\"DO\",\"index\":0,\"name\":\"A\"}]}", TAGS_ERR_DUP },
    { "nombre repetido con uno existente (IN2)", "{\"tags\":[{\"type\":\"DI\",\"index\":0,\"name\":\"IN2\"}]}", TAGS_ERR_DUP },
    { "UTF-8 inválido", std::string("{\"tags\":[{\"type\":\"DI\",\"index\":0,\"name\":\"\xC3\x28\"}]}"), TAGS_ERR_FIELD },
    { "UTF-8 sobrelargo", std::string("{\"tags\":[{\"type\":\"DI\",\"index\":0,\"name\":\"\xC0\xAF\"}]}"), TAGS_ERR_FIELD },
    { "uno bueno y uno malo: nada se aplica", "{\"tags\":[{\"type\":\"DI\",\"index\":0,\"name\":\"BUENO\"},{\"type\":\"DI\",\"index\":99,\"name\":\"X\"}]}", TAGS_ERR_RANGE },
  };
  for (auto& b : bad) { char m[128] = ""; TagsErr r = tagsFromJSONEx(b.js.c_str(), m, sizeof m); ck((std::string("rechaza: ") + b.n).c_str(), r == b.want && dump() == BASE && m[0], std::string("r=") + std::to_string(r) + " msg=" + m); }
  { std::string many = "{\"tags\":["; for (int i = 0; i < 240; i++) many += std::string(i ? "," : "") + "{\"type\":\"RDI\",\"index\":" + std::to_string(i % 64) + "}"; many += "]}";
    TagsErr r = tagsFromJSONEx(many.c_str(), nullptr, 0); ck("más de 232 elementos => ERR_CAP/ERR_DUP sin cambios", (r == TAGS_ERR_CAP || r == TAGS_ERR_DUP) && dump() == BASE, std::to_string(r)); }
  ck("mensaje con msgCap=1 no desborda", [&]{ char m1[2] = {1,1}; return tagsFromJSONEx("{", m1, 1) == TAGS_ERR_JSON && m1[0] == 0 && m1[1] == 1; }());
  ck("nullptr => ERR_JSON", tagsFromJSONEx(nullptr, nullptr, 0) == TAGS_ERR_JSON);

  // ── compatibilidad con configuraciones anteriores ──
  const char* E8 = "{\"tags\":[{\"type\":\"DI\",\"index\":0,\"name\":\"M1_START\",\"comment\":\"Pulsador arranque\",\"invert\":false},"
                   "{\"type\":\"DO\",\"index\":0,\"name\":\"BOMBA_1\",\"comment\":\"\",\"invert\":true},{\"type\":\"AI\",\"index\":0,\"name\":\"SENSOR_NIVEL\",\"comment\":\"\",\"invert\":false}]}";
  tagsInit(); ck("archivo estilo E8 se carga", tagsFromJSONEx(E8, nullptr, 0) == TAGS_OK && !strcmp(tagGet(TAG_DI, 0)->name, "M1_START") && tagGet(TAG_DO, 0)->invert && !strcmp(tagGetByName("SENSOR_NIVEL")->name, "SENSOR_NIVEL"));
  ck("los demás TAGs conservan su valor (fusión, como en E8)", !strcmp(tagGet(TAG_DI, 1)->name, "IN2") && tagGet(TAG_DI, 1)->used);
  tagsInit(); ck("campos opcionales ausentes: type=DI, index=0, name=default (compat)", tagsFromJSONEx("{\"tags\":[{}]}", nullptr, 0) == TAGS_OK && !strcmp(tagGet(TAG_DI, 0)->name, "IN1"));
  tagsInit(); ck("AO/RAO se ignoran como antes", tagsFromJSONEx("{\"tags\":[{\"type\":\"AO\",\"index\":0,\"name\":\"X\"},{\"type\":\"RAO\",\"index\":3}]}", nullptr, 0) == TAGS_OK && dump() == DEF);
  tagsInit(); ck("claves desconocidas se ignoran", tagsFromJSONEx("{\"v\":2,\"tags\":[{\"type\":\"MEM\",\"index\":1,\"name\":\"Z\",\"futuro\":[1,2]}]}", nullptr, 0) == TAGS_OK && tagGet(TAG_MEM, 1)->used);
  std::string longName = "{\"tags\":[{\"type\":\"MEM\",\"index\":2,\"name\":\"" + std::string(40, 'N') + "\"}]}";
  tagsInit(); ck("nombre largo se trunca a 23 (como en E8), no se rechaza", tagsFromJSONEx(longName.c_str(), nullptr, 0) == TAGS_OK && strlen(tagGet(TAG_MEM, 2)->name) == TAG_NAME_LEN - 1);
  std::string utf; for (int i = 0; i < 20; i++) utf += "\xC3\xA1";                       // "á" x20 = 40 B
  std::string ju = "{\"tags\":[{\"type\":\"MEM\",\"index\":3,\"name\":\"" + utf + "\"}]}";
  tagsInit(); tagsFromJSONEx(ju.c_str(), nullptr, 0); { const char* nm = tagGet(TAG_MEM, 3)->name; size_t L = strlen(nm); ck("truncado en límite de carácter UTF-8 (22 B = 11 'á')", L == 22 && (nm[L - 1] & 0xFF) == 0xA1 && validJson(dump())); }
  tagsInit(); ck("tildes y ñ válidos (UTF-8)", tagsFromJSONEx("{\"tags\":[{\"type\":\"MEM\",\"index\":4,\"name\":\"Válvula_Ñ\",\"comment\":\"Posición ✓\"}]}", nullptr, 0) == TAGS_OK && validJson(dump()));
  const char* DUP = "{\"tags\":[{\"type\":\"DI\",\"index\":0,\"name\":\"X\"},{\"type\":\"DI\",\"index\":1,\"name\":\"X\"}]}";
  tagsInit(); ck("nombres repetidos: estricto rechaza", tagsFromJSONEx(DUP, nullptr, 0, true) == TAGS_ERR_DUP);
  tagsInit(); ck("nombres repetidos: tolerante (carga de archivos antiguos) acepta", tagsFromJSONEx(DUP, nullptr, 0, false) == TAGS_OK);

  // ── límites de tagSet / OOB ──
  tagsInit(); const std::string B2 = dump();
  ck("tagSet DI 16 => false", !tagSet(TAG_DI, 16, "x")); ck("tagSet DI -1 => false", !tagSet(TAG_DI, -1, "x"));
  ck("tagSet AO => false", !tagSet(TAG_AO, 0, "x")); ck("tagSet MEM 32 => false", !tagSet(TAG_MEM, 32, "x"));
  ck("tagSet fuera de rango no modifica nada", dump() == B2);
  ck("tagGet fuera de rango => nullptr", !tagGet(TAG_RDO, 64) && !tagGet(TAG_DO, -5) && !tagGetByName(nullptr));
  tagsInit(); tagSet(TAG_MEM, 5, "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789", "c"); ck("tagSet trunca con terminador", strlen(tagGet(TAG_MEM, 5)->name) == 23);
  tagSet(TAG_MEM, 5, "Z", ""); ck("tagSet corto limpia el resto (sin residuos)", tagGet(TAG_MEM, 5)->name[5] == 0 && !strcmp(tagGet(TAG_MEM, 5)->name, "Z"));

  // ── serialización: peor caso y buffers acotados (con guardas) ──
  { tagsInit(); std::string nm(23, '"'), cm(47, '\\');
    for (int t = 0; t < 7; t++) { TagType ty = (TagType[]){TAG_DI, TAG_DO, TAG_AI, TAG_RDI, TAG_RDO, TAG_RAI, TAG_MEM}[t]; int mx = (int[]){16, 16, 8, 64, 64, 32, 32}[t]; for (int i = 0; i < mx; i++) tagSet(ty, i, nm.c_str(), cm.c_str()); }
    static char big2[200000]; size_t n = 0; TagsErr r = tagsToJSONEx(big2, sizeof big2, &n);
    ck("peor caso (232 TAGs, todo escapado) cabe en el flujo y es JSON válido", r == TAGS_OK && validJson(std::string(big2, n)), std::to_string(r) + " n=" + std::to_string(n));
    size_t maxChunk = 0; bool ok = tagsStream([](const char*, size_t k, void* c) { if (k > *(size_t*)c) *(size_t*)c = k; return true; }, &maxChunk);
    ck("ningún trozo del flujo supera 520 B", ok && maxChunk <= 520, std::to_string(maxChunk));
    ck("el peor caso NO entra en 4096 B: se informa ERR_CAP (antes se desbordaba)", [&] { static char g[4096 + 16]; memset(g, 0x5A, sizeof g); TagsErr rr = tagsToJSONEx(g, 4096, nullptr); for (int i = 4096; i < 4112; i++) if ((unsigned char)g[i] != 0x5A) return false; return rr == TAGS_ERR_CAP && validJson(g); }());
    bool allOk = true; for (size_t cap = 0; cap <= 140; cap++) { static unsigned char g[160]; memset(g, 0xA5, sizeof g); size_t n2 = 99; TagsErr rr = tagsToJSONEx((char*)g, cap, &n2); for (size_t i = cap; i < sizeof g; i++) if (g[i] != 0xA5) allOk = false; if (rr == TAGS_OK) allOk = false; if (cap >= 31 && !validJson((char*)g)) allOk = false; if (cap < 31 && cap > 0 && g[0] != 0) allOk = false; }
    ck("capacidades 0..140: nunca escribe fuera, JSON válido o vacío", allOk);
    ck("cap exacta: len+1 entra, len no", [&] { std::string a = std::string(big2, n); std::vector<char> v(n + 1); TagsErr e1 = tagsToJSONEx(v.data(), n + 1, nullptr); TagsErr e2 = tagsToJSONEx(v.data(), n, nullptr); return e1 == TAGS_OK && e2 == TAGS_ERR_CAP; }());
    ck("buf nullptr => ERR_CAP sin caída", tagsToJSONEx(nullptr, 10, nullptr) == TAGS_ERR_CAP);
    ck("sink que falla aborta limpiamente", !tagsStream([](const char*, size_t, void*) { return false; }, nullptr));
    int calls = 0; ck("sink que falla a mitad aborta", !tagsStream([](const char*, size_t, void* c) { return ++*(int*)c < 5; }, &calls) && calls == 5);
    // el peor caso también se guarda y recarga con el tope de entrada
    cleanFs(); TagsErr s = tagsSaveEx(); size_t fsz = rd("/tags.json").size();
    ck("peor caso: guarda en archivo", s == TAGS_OK && fsz == n, std::to_string(s) + " " + std::to_string(fsz) + " vs " + std::to_string(n));
    ck("peor caso < TAGS_JSON_MAX_IN (se puede volver a leer)", n < TAGS_JSON_MAX_IN, std::to_string(n));
    tagsInit(); ck("peor caso: recarga idéntica", tagsLoadEx() == TAGS_LOAD_OK && dump() == std::string(big2, n));
  }

  // ── persistencia ──
  cleanFs(); tagsInit(); ck("sin archivo => defaults", tagsLoadEx() == TAGS_LOAD_DEFAULTS_NOFILE && dump() == DEF);
  tagSet(TAG_MEM, 0, "V1", "uno"); const std::string V1 = dump(); ck("guardar #1", tagsSaveEx() == TAGS_OK && rd("/tags.json") == V1 && rd("/tags.tmp") == "<none>");
  tagSet(TAG_MEM, 0, "V2", "dos"); const std::string V2 = dump(); ck("guardar #2 deja respaldo de #1", tagsSaveEx() == TAGS_OK && rd("/tags.json") == V2 && rd("/tags.bak") == V1);
  tagsInit(); ck("carga normal", tagsLoadEx() == TAGS_LOAD_OK && dump() == V2);
  g_fs.writeQuota = 100; tagSet(TAG_MEM, 0, "V3", "tres"); ck("SPIFFS llena => ERR_IO, V2 intacto y sin /tags.tmp", tagsSaveEx() == TAGS_ERR_IO && rd("/tags.json") == V2 && rd("/tags.tmp") == "<none>"); cleanFs(); wr("/tags.json", V2);
  g_fs.failOpenW = true; ck("no abre tmp => ERR_IO, V2 intacto", tagsSaveEx() == TAGS_ERR_IO && rd("/tags.json") == V2); g_fs.failOpenW = false;
  g_fs.failRename = true; ck("renombrado falla => ERR_IO y se conserva archivo válido", tagsSaveEx() == TAGS_ERR_IO && (rd("/tags.json") == V2 || rd("/tags.bak") == V2)); g_fs.failRename = false;
  // corte de energía en cada operación de un guardado
  { cleanFs(); tagsInit(); tagSet(TAG_MEM, 0, "OLD", ""); const std::string OLD = dump(); tagsSaveEx(); tagSet(TAG_MEM, 0, "NEW", "nuevo"); const std::string NEW = dump(); long total;
    { g_fs.ops = 0; g_fs.crashAt = -1; wr("/tags.json", OLD); rm("/tags.bak"); rm("/tags.tmp"); tagsSaveEx(); total = g_fs.ops; }
    int bad2 = 0, okOld = 0, okNew = 0; std::string why;
    for (long k = 0; k < total + 2; k++) {
      cleanFs(); wr("/tags.json", OLD); g_fs.ops = 0; g_fs.crashAt = k; tagsInit(); tagSet(TAG_MEM, 0, "NEW", "nuevo");
      try { tagsSaveEx(); } catch (CrashSim&) {}
      g_fs.crashAt = -1; tagsInit(); TagsLoadResult lr = tagsLoadEx(); std::string got = dump();
      if (got == OLD) okOld++; else if (got == NEW) okNew++; else { bad2++; why += " k=" + std::to_string(k) + "/lr=" + std::to_string(lr); }
    }
    ck("corte de energía en cada una de las operaciones del guardado: siempre queda OLD o NEW completo", bad2 == 0 && okOld > 0 && okNew > 0, why + " old=" + std::to_string(okOld) + " new=" + std::to_string(okNew) + " ops=" + std::to_string(total));
  }
  // archivos dañados
  cleanFs(); wr("/tags.json", "{\"tags\":[{\"type\":\"DI\",\"index\":0,\"name\":\"X\""); tagsInit(); ck("archivo truncado => defaults, copia en /tags.bad", tagsLoadEx() == TAGS_LOAD_INVALID_DEFAULTS && dump() == DEF && rd("/tags.bad").size() > 10 && rd("/tags.json") == "<none>");
  cleanFs(); wr("/tags.json", "basura"); wr("/tags.bak", V1); tagsInit(); ck("json inválido + bak válido => recupera bak", tagsLoadEx() == TAGS_LOAD_RECOVERED_BAK && dump() == V1);
  cleanFs(); wr("/tags.json", std::string("{\"tags\":[{\"type\":\"DI\",\"index\":0,\"name\":\"A\0B\"}]}", 47)); tagsInit(); ck("NUL embebido => inválido", tagsLoadEx() == TAGS_LOAD_INVALID_DEFAULTS && dump() == DEF);
  cleanFs(); wr("/tags.json", std::string(TAGS_JSON_MAX_IN + 1, 'x')); tagsInit(); ck("archivo demasiado grande => defaults sin leerlo", tagsLoadEx() == TAGS_LOAD_INVALID_DEFAULTS && dump() == DEF);
  cleanFs(); wr("/tags.json", ""); tagsInit(); ck("archivo vacío => defaults", tagsLoadEx() == TAGS_LOAD_INVALID_DEFAULTS && dump() == DEF);
  cleanFs(); wr("/tags.tmp", V2); tagsInit(); ck("solo /tags.tmp completo (corte tras respaldar) => recupera", tagsLoadEx() == TAGS_LOAD_RECOVERED_TMP && dump() == V2 && rd("/tags.json") == V2);
  cleanFs(); wr("/tags.tmp", V2.substr(0, V2.size() / 2)); wr("/tags.bak", V1); tagsInit(); ck("/tags.tmp a medias se descarta y se usa /tags.bak", tagsLoadEx() == TAGS_LOAD_RECOVERED_BAK && dump() == V1 && rd("/tags.tmp") == "<none>");
  cleanFs(); wr("/tags.json", V2); wr("/tags.tmp", "residuo"); tagsInit(); ck("tmp residual se elimina si el json es válido", tagsLoadEx() == TAGS_LOAD_OK && rd("/tags.tmp") == "<none>");
  cleanFs(); wr("/tags.json", DUP); tagsInit(); ck("archivo antiguo con nombres repetidos se carga (compat)", tagsLoadEx() == TAGS_LOAD_OK);
  cleanFs(); wr("/tags.json", "{\"tags\":[{\"type\":\"DI\",\"index\":0,\"name\":\"OK\"},{\"type\":\"DI\",\"index\":77}]}"); tagsInit(); ck("un solo elemento inválido invalida todo el archivo (no carga a medias)", tagsLoadEx() == TAGS_LOAD_INVALID_DEFAULTS && dump() == DEF);

  printf("\n%d PASS, %d FAIL\n", pass, fails); return fails ? 1 : 0;
}
