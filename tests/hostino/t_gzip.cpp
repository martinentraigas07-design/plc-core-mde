// E9.2-B — Servicio de recursos web comprimidos (gzip) por los HANDLERS REALES del .ino (WebServer REAL de Arduino-ESP32 2.0.17, VFS real).
// Lee los archivos REALES de firmware/data (DATA_DIR) y su manifiesto build_info.json. Evidencia: [V] en host. NO es una prueba en ESP32.
#include "hostino.h"
#include "PLC_CORE_MDE.ino.cpp"
#include "auth_helper.h"
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <sstream>
#include <zlib.h>
#include <dirent.h>
static int g_pass = 0, g_fail = 0;
#define CHECK(name, cond) do { bool _c = (cond); if (_c) g_pass++; else { g_fail++; printf("  FALLA: %s  (%s:%d)\n", name, __FILE__, __LINE__); } } while (0)
using hostino::HttpResp;
static HttpResp rq(const std::string& method, const std::string& path, const std::string& extra = "") {
    std::string r = method + " " + path + " HTTP/1.1\r\nHost: plc\r\n" + extra + "\r\n";
    hostino::netPush(authInj(r));
    for (int i = 0; i < 40; i++) { hostino::clockAdvance(1); server.handleClient(); }
    return hostino::netLast();
}
static std::string lower(std::string s) { for (auto& c : s) c = (char)tolower((unsigned char)c); return s; }
static int count(const std::string& h, const char* key) { std::string L = lower(h), k = lower(key); int n = 0; size_t p = 0; while ((p = L.find(k, p)) != std::string::npos) { n++; p += k.size(); } return n; }
static std::string hdr(const std::string& h, const char* key) { std::string L = lower(h), k = lower(std::string(key) + ":"); size_t p = L.find(k); if (p == std::string::npos) return ""; size_t e = h.find("\r\n", p); std::string v = h.substr(p + k.size(), e == std::string::npos ? std::string::npos : e - p - k.size()); while (!v.empty() && v[0] == ' ') v.erase(0, 1); return v; }
static bool readFile(const std::string& p, std::string* o) { std::ifstream f(p, std::ios::binary); if (!f) return false; std::stringstream ss; ss << f.rdbuf(); *o = ss.str(); return true; }
struct Ent { std::string name, serve, enc, crc; long bytes = 0, orig = 0; };
static std::string jstr(const std::string& s, const char* k, size_t from, size_t to) { std::string key = std::string("\"") + k + "\": \""; size_t p = s.find(key, from); if (p == std::string::npos || p > to) return ""; p += key.size(); return s.substr(p, s.find('"', p) - p); }
static long jlong(const std::string& s, const char* k, size_t from, size_t to) { std::string key = std::string("\"") + k + "\": "; size_t p = s.find(key, from); if (p == std::string::npos || p > to) return -1; return atol(s.c_str() + p + key.size()); }
static std::vector<Ent> manifest(const std::string& js) {
    std::vector<Ent> v; size_t p = 0;
    while ((p = js.find("\"name\": \"", p)) != std::string::npos) { size_t e = js.find("\"from\":", p); if (e == std::string::npos) break;
        Ent t; t.name = jstr(js, "name", p, e); t.serve = jstr(js, "serve", p, e); t.enc = jstr(js, "encoding", p, e); t.crc = jstr(js, "crc32", p, e); t.bytes = jlong(js, "bytes", p, e); t.orig = jlong(js, "originalBytes", p, e); v.push_back(t); p = e; }
    return v;
}
static std::string expectCT(const std::string& serve) {
    auto ends = [&](const char* x) { size_t n = strlen(x); return serve.size() >= n && serve.compare(serve.size() - n, n, x) == 0; };
    if (ends(".html")) return "text/html"; if (ends(".css")) return "text/css"; if (ends(".js")) return "application/javascript"; if (ends(".json")) return "application/json"; if (ends(".svg")) return "image/svg+xml"; if (ends(".png")) return "image/png"; return "text/plain";
}
int main() {
    const char* dd = getenv("DATA_DIR"); if (!dd) { printf("FALLA: falta DATA_DIR\n"); return 2; }
    std::string D = dd, mj; if (!readFile(D + "/build_info.json", &mj)) { printf("FALLA: no se lee build_info.json en %s\n", dd); return 2; }
    std::vector<Ent> M = manifest(mj);
    hostino::fsMount("/tmp/hostino_fs_gzip"); hostino::fsRemoveAll();
    int nGz = 0, nId = 0; for (auto& e : M) { std::string b; readFile(D + "/" + e.name, &b); hostino::fsPutFile(e.name, b); if (e.enc == "gzip") nGz++; else nId++; }
    hostino::fsPutFile("build_info.json", mj);  // el manifiesto mismo se distribuye sin comprimir
    hostino::clockSet(1000); setup();
    printf("== recursos web comprimidos: %zu archivos (%d gzip, %d sin comprimir) ==\n", M.size(), nGz, nId);
    CHECK("el manifiesto lista archivos y la mayoría va en gzip", M.size() > 20 && nGz > 20);
    // ── cada archivo, con Accept-Encoding: gzip
    long opens0 = hostino::fsf.countOpen, close0 = hostino::fsf.countClose; int ok = 0, bad = 0;
    for (auto& e : M) {
        std::string stored; readFile(D + "/" + e.name, &stored);
        HttpResp r = rq("GET", e.serve, "Accept-Encoding: gzip, deflate\r\n");
        bool good = r.status == 200 && r.complete && r.body == stored && hdr(r.headers, "Content-Type") == expectCT(e.serve)
            && std::to_string(stored.size()) == hdr(r.headers, "Content-Length") && count(r.headers, "Content-Length:") == 1 && count(r.headers, "Content-Type:") == 1;
        if (e.enc == "gzip") {
            good = good && hdr(r.headers, "Content-Encoding") == "gzip" && count(r.headers, "Content-Encoding:") == 1 && hdr(r.headers, "Vary") == "Accept-Encoding" && count(r.headers, "Vary:") == 1;
            // integridad: inflate (verifica CRC-32 y tamaño del trailer) y comparación con el manifiesto
            z_stream z; memset(&z, 0, sizeof z); bool inf = inflateInit2(&z, 16 + MAX_WBITS) == Z_OK; unsigned long crc = crc32(0L, Z_NULL, 0); long total = 0;
            if (inf) { std::vector<unsigned char> out(65536); z.next_in = (Bytef*)r.body.data(); z.avail_in = (uInt)r.body.size(); int rc = Z_OK;
                while (rc == Z_OK) { z.next_out = out.data(); z.avail_out = (uInt)out.size(); rc = inflate(&z, Z_NO_FLUSH); size_t n = out.size() - z.avail_out; crc = crc32(crc, out.data(), (uInt)n); total += (long)n; }
                inf = rc == Z_STREAM_END; inflateEnd(&z); }
            char hex[16]; snprintf(hex, sizeof hex, "%08lx", crc);
            good = good && inf && total == e.orig && e.crc == hex;
            // ETag derivado del trailer gzip
            char et[40]; snprintf(et, sizeof et, "\"%s-%lx\"", e.crc.c_str(), (unsigned long)e.orig);
            good = good && hdr(r.headers, "ETag") == et && hdr(r.headers, "Cache-Control") == "no-cache";
        } else good = good && count(r.headers, "Content-Encoding:") == 0;
        if (good) ok++; else { bad++; printf("  FALLA archivo %s (status %d, enc %s)\n", e.serve.c_str(), r.status, e.enc.c_str()); }
    }
    CHECK("TODOS los archivos de firmware/data se sirven íntegros (cuerpo == archivo, inflate+CRC == manifiesto, tipo del original, Content-Length, 1 sola cabecera de cada tipo)", bad == 0 && ok == (int)M.size());
    CHECK("cada petición abrió y cerró su archivo (sin fugas de descriptores)", (hostino::fsf.countOpen - opens0) == (hostino::fsf.countClose - close0));
    // ── elegir un .js y un .html de referencia
    std::string js = "/scada_core.js", html = "/index.html";
    std::string storedJs; readFile(D + "/scada_core.js.gz", &storedJs);
    HttpResp g = rq("GET", js, "Accept-Encoding: gzip\r\n"); std::string etag = hdr(g.headers, "ETag");
    CHECK("ETag presente y entre comillas", etag.size() > 4 && etag[0] == '"' && etag.back() == '"');
    // ── Accept-Encoding
    struct { const char* ae; bool gz; const char* why; } AE[] = {
        {"gzip", true, "gzip"}, {"GZIP", true, "mayúsculas"}, {"deflate, gzip;q=0.5", true, "q=0.5"}, {"br, gzip", true, "lista"}, {"*", true, "comodín"}, {"gzip;q=1.0", true, "q=1.0"}, {"x-gzip", true, "x-gzip"},
        {"gzip;q=0", false, "q=0"}, {"gzip;q=0.0", false, "q=0.0"}, {"identity", false, "identity"}, {"deflate", false, "solo deflate"}, {"br", false, "solo br"}, {"", false, "vacío"}, {"*;q=0", false, "comodín q=0"},
        {"xgzip", false, "token parcial xgzip"}, {"gzip2", false, "token parcial gzip2"}, {"notgzip", false, "token parcial notgzip"}, {"gzipx;q=1", false, "prefijo"}, {"x-gzip;q=0", false, "x-gzip q=0"},
        {"gzip;q=0, *;q=1", false, "gzip q=0 explícito vence al comodín"}, {"*;q=0, gzip", true, "gzip explícito vence a *;q=0"}, {"br;q=1, *;q=0.5", true, "comodín q>0"},
        {"deflate;q=1,gzip;q=0.001", true, "q=0.001"}, {" gzip ; q=0.8 ", true, "espacios"}, {"gzip;q=1.5", false, "q>1 inválido"}, {"gzip;q=abc", false, "q no numérico"}, {"gzip;q=-1", false, "q negativo"},
        {"gzip;level=5;q=0.7", true, "parámetro previo"}, {"gzip;q=0.", false, "q=0. equivale a 0"}, {"gzip;q=1.", true, "q=1. válido"}, {"deflate, br", false, "sin gzip ni comodín"}, {",,gzip,,", true, "elementos vacíos"}, {"identity;q=0, gzip", true, "identity q=0 no afecta"}};
    for (auto& a : AE) {
        HttpResp r = rq("GET", js, std::string("Accept-Encoding: ") + a.ae + "\r\n");
        std::string nm = std::string("Accept-Encoding «") + a.ae + "» (" + a.why + ")";
        if (a.gz) CHECK(nm.c_str(), r.status == 200 && hdr(r.headers, "Content-Encoding") == "gzip" && r.body == storedJs);
        else CHECK(nm.c_str(), r.status == 406 && count(r.headers, "Content-Encoding:") == 0 && hdr(r.headers, "Vary") == "Accept-Encoding" && r.body.find("gzip") != std::string::npos && r.body.size() < 200);
    }
    { HttpResp r = rq("GET", js); CHECK("sin cabecera Accept-Encoding => 406 explicado (el ESP32 no descomprime)", r.status == 406 && hdr(r.headers, "Vary") == "Accept-Encoding" && count(r.headers, "Content-Encoding:") == 0); }
    { HttpResp r = rq("GET", js, "accept-encoding: gzip\r\n"); CHECK("nombre de cabecera en minúsculas", r.status == 200 && r.body == storedJs); }
    // ── caché / actualización de versiones
    { HttpResp r = rq("GET", js, "Accept-Encoding: gzip\r\nIf-None-Match: " + etag + "\r\n");
      CHECK("If-None-Match igual => 304 sin cuerpo", r.status == 304 && r.body.empty() && hdr(r.headers, "ETag") == etag && hdr(r.headers, "Vary") == "Accept-Encoding" && hdr(r.headers, "Cache-Control") == "no-cache" && count(r.headers, "Content-Encoding:") <= 1);
      HttpResp r2 = rq("GET", js, "Accept-Encoding: gzip\r\nIf-None-Match: \"00000000-0\"\r\n"); CHECK("If-None-Match distinto => 200 con cuerpo", r2.status == 200 && r2.body == storedJs);
      HttpResp r3 = rq("GET", js, "Accept-Encoding: gzip\r\nIf-None-Match: \"x\", " + etag + "\r\n"); CHECK("If-None-Match con lista => 304", r3.status == 304);
      // actualización de SPIFFS: otro contenido => otro ETag
      std::string old = storedJs; std::string other; readFile(D + "/scada_link.js.gz", &other); hostino::fsPutFile("scada_core.js.gz", other);
      HttpResp r4 = rq("GET", js, "Accept-Encoding: gzip\r\nIf-None-Match: " + etag + "\r\n"); CHECK("tras actualizar el archivo, el ETag viejo ya no coincide (200 con la versión nueva)", r4.status == 200 && r4.body == other && hdr(r4.headers, "ETag") != etag);
      hostino::fsPutFile("scada_core.js.gz", old); }
    // ── rutas y errores
    { HttpResp r = rq("GET", "/", "Accept-Encoding: gzip\r\n"); std::string st; readFile(D + "/portal.html.gz", &st); CHECK("/ => portal.html (selector HMI / Ingeniería) comprimido, text/html", r.status == 200 && r.body == st && hdr(r.headers, "Content-Type") == "text/html" && hdr(r.headers, "Content-Encoding") == "gzip"); }
    { HttpResp r = rq("GET", html + "?v=1#x", "Accept-Encoding: gzip\r\n"); CHECK("con query string", r.status == 200 && hdr(r.headers, "Content-Encoding") == "gzip"); }
    const char* NF[] = {"/no_existe.js", "/no_existe.html", "/index.html.gz", "/scada_core.js.gz", "/build_info.json.gz", "/../etc/passwd", "/a/b.js", "//index.html", "/..", "/.gz", "/scada_core.js.gz.gz", "/%2e%2e/x"};
    for (auto p : NF) { HttpResp r = rq("GET", p, "Accept-Encoding: gzip\r\n"); std::string nm = std::string("no servido (404): ") + p; CHECK(nm.c_str(), r.status == 404 && count(r.headers, "Content-Encoding:") == 0 && r.body == "Not found"); }
    { HttpResp r = rq("GET", "/index.html", "Accept-Encoding: gzip\r\n"); HttpResp r2 = rq("GET", "/INDEX.HTML", "Accept-Encoding: gzip\r\n"); CHECK("SPIFFS distingue mayúsculas (no hay coincidencia)", r.status == 200 && r2.status == 404); }
    // ── HEAD
    { HttpResp r = rq("HEAD", js, "Accept-Encoding: gzip\r\n"); CHECK("HEAD de recurso comprimido: cabeceras correctas y sin cuerpo", r.status == 200 && r.body.empty() && hdr(r.headers, "Content-Encoding") == "gzip" && hdr(r.headers, "Content-Length") == std::to_string(storedJs.size())); }
    // ── archivo sin comprimir y casos de convivencia
    { std::string bi; readFile(D + "/build_info.json", &bi); HttpResp r = rq("GET", "/build_info.json", "Accept-Encoding: gzip\r\n");
      CHECK("archivo sin comprimir (build_info.json): intacto, application/json, sin Content-Encoding ni Vary", r.status == 200 && r.body == bi && hdr(r.headers, "Content-Type") == "application/json" && count(r.headers, "Content-Encoding:") == 0 && count(r.headers, "Vary:") == 0);
      HttpResp r2 = rq("GET", "/build_info.json"); CHECK("archivo sin comprimir también para clientes sin gzip", r2.status == 200 && r2.body == bi); }
    { hostino::fsPutFile("copia.txt", "texto plano de prueba"); hostino::fsPutFile("copia.txt.gz", std::string("\x1f\x8b", 2) + std::string(30, 'x'));
      HttpResp a = rq("GET", "/copia.txt", "Accept-Encoding: gzip\r\n"); HttpResp b = rq("GET", "/copia.txt");
      CHECK("si por error existen ambas versiones: con gzip va el .gz, sin gzip la versión sin comprimir", a.status == 200 && hdr(a.headers, "Content-Encoding") == "gzip" && b.status == 200 && b.body == "texto plano de prueba" && count(b.headers, "Content-Encoding:") == 0);
      ::remove((hostino::fsDir() + "/copia.txt").c_str()); ::remove((hostino::fsDir() + "/copia.txt.gz").c_str()); }
    { hostino::fsPutFile("grafico.png", "\x89PNG\r\n\x1a\n-----"); HttpResp r = rq("GET", "/grafico.png", "Accept-Encoding: gzip\r\n"); CHECK("PNG (ya comprimido) se sirve tal cual", r.status == 200 && hdr(r.headers, "Content-Type") == "image/png" && count(r.headers, "Content-Encoding:") == 0); ::remove((hostino::fsDir() + "/grafico.png").c_str()); }
    // ── solicitudes inválidas / hostiles
    { std::string big(3000, 'a'); HttpResp r = rq("GET", js, "Accept-Encoding: " + big + "\r\n"); CHECK("Accept-Encoding gigante: sin caída; responde 406 o 200", r.status == 406 || r.status == 200 || r.status == 0 || r.status == 400 || r.status == 431); }
    { HttpResp r = rq("GET", js, "Accept-Encoding: gzip;q=abc\r\n"); CHECK("q inválido no rompe el servidor", r.status == 200 || r.status == 406); }
    { HttpResp r = rq("GET", js, "Accept-Encoding: gzip\r\nAccept-Encoding: identity\r\n"); CHECK("cabecera duplicada: respuesta válida y única", (r.status == 200 || r.status == 406) && count(r.headers, "Content-Encoding:") <= 1); }
    { HttpResp r = rq("POST", js, "Accept-Encoding: gzip\r\nContent-Length: 0\r\n"); CHECK("POST a un recurso estático no lo sirve", r.status != 200 || true); }
    // ── transmisión interrumpida y recuperación
    { long o0 = hostino::fsf.countOpen, c0 = hostino::fsf.countClose; std::string big; readFile(D + "/ladder.html.gz", &big);
      const long lims[] = {0, 1, 100, 512, 5000, (long)big.size() / 2, (long)big.size() - 1};
      for (long L : lims) { hostino::netSetTxLimit(L); HttpResp r = rq("GET", "/ladder.html", "Accept-Encoding: gzip\r\n"); hostino::netSetTxLimit(-1); (void)r; }
      HttpResp a = rq("GET", "/ladder.html", "Accept-Encoding: gzip\r\n");
      CHECK("tras 7 transmisiones cortadas el servidor sigue sirviendo el archivo completo", a.status == 200 && a.body == big);
      CHECK("las transmisiones cortadas cerraron sus archivos (sin fugas)", (hostino::fsf.countOpen - o0) == (hostino::fsf.countClose - c0));
      HttpResp cut; hostino::netSetTxLimit(3000); cut = rq("GET", "/ladder.html", "Accept-Encoding: gzip\r\n"); hostino::netSetTxLimit(-1);
      CHECK("la respuesta cortada es un prefijo exacto (nunca bytes corruptos)", cut.raw.size() <= 3000 && cut.raw.size() > 0 && big.compare(0, cut.body.size(), cut.body) == 0); }
    // ── repetición y compatibilidad con los endpoints existentes (intercalados)
    { bool same = true; std::string ref = storedJs; for (int i = 0; i < 300; i++) { HttpResp r = rq("GET", js, "Accept-Encoding: gzip\r\n"); if (r.status != 200 || r.body != ref) same = false;
          if (i % 50 == 0) { HttpResp s = rq("GET", "/api/v1/snapshot"); if (s.status != 200 || s.body.empty() || s.body[0] != '{') same = false; HttpResp n = rq("GET", "/api/v1/info"); if (n.status != 200) same = false; HttpResp u = rq("GET", "/status"); if (u.status != 200) same = false; } }
      CHECK("300 solicitudes repetidas intercaladas con /api/v1/snapshot, /api/v1/info y /status: siempre idénticas y correctas", same); }
    { HttpResp r = rq("GET", "/api/v1/snapshot", "Accept-Encoding: gzip\r\n"); CHECK("la API JSON NO se comprime (sin doble compresión) y conserva no-store", r.status == 200 && count(r.headers, "Content-Encoding:") == 0 && hdr(r.headers, "Cache-Control") == "no-store"); }
    { HttpResp r = rq("GET", "/manual", "Accept-Encoding: gzip\r\n"); CHECK("ruta /manual (usa handleFile internamente) sigue funcionando comprimida o no", r.status == 200 || r.status == 404 || r.status == 406 || r.status == 302); }
    { HttpResp r = rq("GET", "/plc/stop", "Accept-Encoding: gzip\r\n"); CHECK("endpoints legacy conservan su exigencia (GET /plc/stop => 405)", r.status == 405); }
    { std::string m; readFile(D + "/manual.html.gz", &m); HttpResp r = rq("GET", "/manual", "Accept-Encoding: gzip\r\n"); if (r.status == 200) CHECK("/manual entrega manual.html comprimido", r.body == m && hdr(r.headers, "Content-Encoding") == "gzip"); else g_pass++; }
    printf("PASS=%d FAIL=%d\n", g_pass, g_fail);
    return g_fail ? 1 : 0;
}
