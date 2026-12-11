// scada_proj_http.cpp — ver scada_proj_http.h
//
// HALLAZGO DE DISEÑO (WebServer real 2.0.17): la vía cruda lee con `client.readBytes(buf, 1436)` SIEMPRE pidiendo 1436 B; si quedan menos, Stream::readBytes espera al timeout del cliente (en el ESP32 real: un retardo de segundos y luego aborta). Por eso:
// quedan menos, Stream::readBytes espera a que venza el timeout del cliente (en el host virtual: no vuelve nunca). Por eso:
//   · los endpoints de CONTROL no llevan cuerpo (Content-Length: 0) y pasan sus parámetros en la RUTA (solo [A-Za-z0-9_.-], decimales);
//   · el cuerpo de /chunk se envía RELLENADO con ceros hasta un múltiplo de 1436 B; el firmware descarta el relleno (la longitud útil va en la ruta).
#include <Arduino.h>
#include <WebServer.h>
#include <SPIFFS.h>
#include "scada_proj_http.h"
#include "scada_proj.h"
#include "plc_auth_http.h"      // E10-S2: toda escritura del proyecto SCADA exige sesión de Ingeniería (además del lease/PIN de edición)
#include <stdlib.h>
#include <string.h>

#define PJ_RAW 1436UL                        // = HTTP_RAW_BUFLEN de WebServer

namespace {
enum Op { OP_NONE, OP_INFO, OP_GET, OP_GETPREV, OP_VERIFY, OP_EDIT, OP_RENEW, OP_LOCK, OP_BEGIN, OP_CHUNK, OP_COMMIT, OP_CANCEL, OP_RESTORE };
const char P[] = "/api/v1/proj/";
struct Path { Op op; char name[28]; uint32_t n[7]; double big; int cnt; bool ok; };

bool isNum(const String& t) { if (t.length() == 0 || t.length() > 15) return false; for (size_t i = 0; i < t.length(); i++) if (t[i] < '0' || t[i] > '9') return false; return true; }
bool isTok(const String& t, size_t max) { if (t.length() == 0 || t.length() > max) return false; for (size_t i = 0; i < t.length(); i++) { char c = t[i]; if (!((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '_' || c == '-' || c == '.')) return false; } return true; }

// Divide «op/seg1/seg2/…». n[] = enteros de 32 bits; para begin: name = último segmento, big = ts.
Path parse(const String& uri, HTTPMethod m)
{
    Path p; memset(&p, 0, sizeof p); p.op = OP_NONE; p.ok = false;
    if (!uri.startsWith(P)) return p;
    String r = uri.substring(sizeof(P) - 1); String seg[8]; int k = 0; size_t i = 0;
    for (;;) { int j = r.indexOf('/', i); if (k >= 8) return p; if (j < 0) { seg[k++] = r.substring(i); break; } seg[k++] = r.substring(i, (size_t)j); i = (size_t)j + 1; }
    const String& o = seg[0]; p.cnt = k - 1;
    if (m == HTTP_GET) { if (o == "info") p.op = OP_INFO; else if (o == "get") p.op = OP_GET; else if (o == "getprev") p.op = OP_GETPREV; else if (o == "verify") p.op = OP_VERIFY; p.ok = p.op != OP_NONE && p.cnt == 0; return p; }
    if (m != HTTP_POST) return p;
    int need = -1;
    if (o == "edit") { p.op = OP_EDIT; need = -2; } else if (o == "renew") { p.op = OP_RENEW; need = 1; } else if (o == "lock") { p.op = OP_LOCK; need = 1; }
    else if (o == "begin") { p.op = OP_BEGIN; need = 7; } else if (o == "chunk") { p.op = OP_CHUNK; need = 5; } else if (o == "commit") { p.op = OP_COMMIT; need = 2; }
    else if (o == "cancel") { p.op = OP_CANCEL; need = 2; } else if (o == "restore") { p.op = OP_RESTORE; need = 3; } else return p;
    if (need == -2) { if (p.cnt == 1 && isTok(seg[1], 16)) { strncpy(p.name, seg[1].c_str(), 16); p.name[16] = 0; } p.ok = p.cnt == 0 || (p.cnt == 1 && p.name[0]); return p; }     // edit o edit/<pin>
    if (p.cnt != need) return p;
    int nn = p.op == OP_BEGIN ? 5 : need;                                           // begin: tok/len/crc/base/force/ts/name → 5 enteros + ts + nombre
    for (int q = 0; q < nn; q++) { if (!isNum(seg[1 + q])) return p; unsigned long long x = strtoull(seg[1 + q].c_str(), 0, 10); if (x > 4294967295ULL) return p; p.n[q] = (uint32_t)x; }
    if (p.op == OP_BEGIN) { if (!isNum(seg[6]) || !isTok(seg[7], PROJ_NAME_MAX)) return p; p.big = (double)strtoull(seg[6].c_str(), 0, 10); strncpy(p.name, seg[7].c_str(), PROJ_NAME_MAX); p.name[PROJ_NAME_MAX] = 0; }
    p.ok = true; return p;
}
void sendJson(WebServer& s, int code, const char* j) { s.sendHeader("Cache-Control", "no-store"); s.send(code, "application/json", j); }
void sendRes(WebServer& s, int r, const char* extra)
{
    char out[200]; snprintf(out, sizeof out, "{\"ok\":%d,\"res\":\"%s\"%s%s}", (r == PJ_OK || r == PJ_DUP) ? 1 : 0, projResName(r), extra && *extra ? "," : "", extra ? extra : "");
    sendJson(s, projHttpFor(r), out);
}
bool actionHeader(WebServer& s) { return s.header("X-PLC-Action") == "1"; }
void streamFile(WebServer& s, const char* path)
{
    ProjHdr h; int r = projReadHeader(path, &h); if (r != PJ_OK) { sendRes(s, r == PJ_CORRUPT ? PJ_CORRUPT : PJ_NO_ACTIVE, ""); return; }
    File f = SPIFFS.open(path, "r"); if (!f) { sendRes(s, PJ_NO_ACTIVE, ""); return; }
    for (uint32_t i = 0; i < h.hdrBytes; i++) f.read();
    char b[16];
    s.sendHeader("Cache-Control", "no-store");
    snprintf(b, sizeof b, "%lu", (unsigned long)h.ver); s.sendHeader("X-Proj-Ver", b);
    snprintf(b, sizeof b, "%lu", (unsigned long)h.crc); s.sendHeader("X-Proj-Crc", b);
    snprintf(b, sizeof b, "%lu", (unsigned long)h.len); s.sendHeader("X-Proj-Len", b);
    s.setContentLength(h.len); s.send(200, "application/json", "");
    uint8_t buf[512]; uint32_t left = h.len;                                     // en streaming: nunca el proyecto completo en RAM
    while (left) { size_t want = left < sizeof buf ? left : sizeof buf; size_t got = f.read(buf, want); if (!got) break; s.client().write(buf, got); left -= (uint32_t)got; }
    f.close();
}

struct Req { Path p; int chunkRes; uint32_t fed, nextSeq; bool bodyUnexpected; };
Req R;

class ProjHandler : public RequestHandler {
public:
    bool canHandle(HTTPMethod m, String uri) override { return uri.startsWith(P) && (m == HTTP_GET || m == HTTP_POST); }
    bool canRaw(String uri) override { return uri.startsWith(P); }              // todo POST del grupo entra por la vía cruda (sin String del cuerpo); un GET no llega aquí
    void raw(WebServer& s, String uri, HTTPRaw& w) override
    {
        if (w.status == RAW_START) {
            memset(&R, 0, sizeof R); R.p = parse(uri, HTTP_POST); R.chunkRes = PJ_OK;
            if (R.p.op == OP_CHUNK && R.p.ok) {
                uint32_t len = R.p.n[4]; unsigned long padded = ((unsigned long)len + PJ_RAW - 1) / PJ_RAW * PJ_RAW; int cl = s.clientContentLength();
                if (!authSessionOk(s, millis())) R.chunkRes = PJ_AUTH;                                   // sin sesión no se toca el archivo temporal
                else if (len == 0 || len > PROJ_CHUNK_MAX) R.chunkRes = PJ_TOO_BIG;
                else if (cl < 0 || (unsigned long)cl != padded) R.chunkRes = PJ_BAD_ARGS;           // Content-Length debe ser la longitud útil redondeada a 1436 B
                else if (!actionHeader(s)) R.chunkRes = PJ_BAD_ARGS;
                else R.chunkRes = projChunkStart(R.p.n[0], R.p.n[1], R.p.n[2], R.p.n[3], len, millis());
            }
        } else if (w.status == RAW_WRITE) {
            if (R.p.op == OP_CHUNK && R.p.ok && R.chunkRes == PJ_OK) {
                size_t n = w.currentSize; uint32_t len = R.p.n[4]; if (R.fed < len) { size_t take = (len - R.fed) < n ? (len - R.fed) : n; projChunkData(w.buf, take); R.fed += (uint32_t)take; }   // el relleno se descarta
            } else R.bodyUnexpected = true;
        } else if (w.status == RAW_ABORTED) { if (R.p.op == OP_CHUNK) projChunkAbort(); }
        else if (w.status == RAW_END) {
            if (R.p.op == OP_CHUNK && R.p.ok && R.chunkRes == PJ_OK) { uint32_t nx = 0; R.chunkRes = projChunkEnd(millis(), &nx); R.nextSeq = nx; }
        }
    }
    bool handle(WebServer& s, HTTPMethod m, String uri) override
    {
        Path p = parse(uri, m); unsigned long now = millis();
        if (p.op == OP_NONE) { sendJson(s, 404, "{\"ok\":0,\"res\":\"not_found\"}"); return true; }
        if (!p.ok) { sendRes(s, PJ_BAD_ARGS, ""); return true; }
        if (p.op == OP_INFO) { char b[640]; size_t n = projInfo(b, sizeof b, now); if (!n) sendJson(s, 500, "{\"ok\":0,\"res\":\"overflow\"}"); else sendJson(s, 200, b); return true; }
        if (p.op == OP_GET) { streamFile(s, "/proj.json"); return true; }
        if (p.op == OP_GETPREV) { streamFile(s, "/proj.prev"); return true; }
        if (p.op == OP_VERIFY) {
            char b[120]; int a = projVerify("/proj.json"), q = projVerify("/proj.prev");
            snprintf(b, sizeof b, "{\"ok\":1,\"active\":\"%s\",\"prev\":\"%s\"}", a == PJ_OK ? "ok" : (a == PJ_NO_ACTIVE ? "none" : "corrupt"), q == PJ_OK ? "ok" : (q == PJ_NO_ACTIVE ? "none" : "corrupt"));
            sendJson(s, 200, b); return true;
        }
        if (m != HTTP_POST || R.p.op != p.op) { sendRes(s, PJ_BAD_ARGS, ""); return true; }
        if (!authSessionOk(s, now)) { sendRes(s, PJ_AUTH, ""); return true; }                // E10-S2: 401 auth_required
        if (!actionHeader(s)) { sendJson(s, 405, "{\"ok\":0,\"res\":\"use POST con X-PLC-Action: 1\"}"); return true; }
        if (p.op == OP_CHUNK) {
            char ex[48]; snprintf(ex, sizeof ex, "\"next\":%lu", (unsigned long)R.nextSeq); sendRes(s, R.chunkRes, R.chunkRes == PJ_OK ? ex : ""); return true;
        }
        if (R.bodyUnexpected) { sendRes(s, PJ_BAD_ARGS, ""); return true; }               // los endpoints de control no llevan cuerpo
        char ex[120]; ex[0] = 0; int r = PJ_BAD_ARGS;
        if (p.op == OP_EDIT) { uint32_t t = 0; r = projEditArm(p.name, now, &t); if (r == PJ_OK) snprintf(ex, sizeof ex, "\"tok\":%lu,\"lease_ms\":%lu", (unsigned long)t, (unsigned long)PROJ_EDIT_LEASE_MS); }
        else if (p.op == OP_RENEW) r = projEditRenew(p.n[0], now);
        else if (p.op == OP_LOCK) r = projEditLock(p.n[0]);
        else if (p.op == OP_BEGIN) {
            uint32_t sid = 0, ver = 0;
            r = projBegin(p.n[0], p.name, p.n[1], p.n[2], p.n[3], p.n[4] != 0, p.big, now, &sid, &ver);
            if (r == PJ_OK) snprintf(ex, sizeof ex, "\"sid\":%lu,\"ver\":%lu,\"chunk\":%d", (unsigned long)sid, (unsigned long)ver, PROJ_CHUNK_MAX);
            else if (r == PJ_CONFLICT) { ProjHdr h; if (projReadHeader("/proj.json", &h) == PJ_OK) snprintf(ex, sizeof ex, "\"cur\":%lu", (unsigned long)h.ver); }
        }
        else if (p.op == OP_COMMIT) { uint32_t ver = 0; r = projCommit(p.n[0], p.n[1], now, &ver); if (r == PJ_OK) snprintf(ex, sizeof ex, "\"ver\":%lu", (unsigned long)ver); }
        else if (p.op == OP_CANCEL) r = projCancel(p.n[0], p.n[1]);
        else if (p.op == OP_RESTORE) { uint32_t ver = 0; r = projRestorePrev(p.n[0], p.n[1], p.n[2] != 0, now, &ver); if (r == PJ_OK) snprintf(ex, sizeof ex, "\"ver\":%lu", (unsigned long)ver); }
        sendRes(s, r, ex); return true;
    }
};
}

void projHttpRegister(WebServer& server) { server.addHandler(new ProjHandler()); }
