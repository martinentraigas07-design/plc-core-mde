#include "plc_tags.h"
#include <SPIFFS.h>
#include <ArduinoJson.h>
#include <string.h>
#include <stdlib.h>

// =============================================================
// plc_tags.cpp — E9.1-B: serialización/validación/persistencia robustas
//  - Ningún snprintf acumulativo: todo pasa por un escritor acotado (Jw) que nunca excede su capacidad.
//  - Escape JSON de comillas, barras invertidas y caracteres de control; UTF-8 validado.
//  - Entrada transaccional (validar todo, luego aplicar).
//  - Persistencia: /tags.tmp → verificación → /tags.json (copia previa en /tags.bak); recuperación al arrancar.
// =============================================================

Tag tags[MAX_TAGS_TOTAL];
int tagCount = 0;

struct TypeInfo { TagType t; const char* s; int max; int base; };
static const TypeInfo TYPES[] = {
    { TAG_DI,  "DI",  MAX_TAGS_DI,  0   },
    { TAG_DO,  "DO",  MAX_TAGS_DO,  16  },
    { TAG_AI,  "AI",  MAX_TAGS_AI,  32  },
    { TAG_RDI, "RDI", MAX_TAGS_RDI, 40  },
    { TAG_RDO, "RDO", MAX_TAGS_RDO, 104 },
    { TAG_RAI, "RAI", MAX_TAGS_RAI, 168 },
    { TAG_MEM, "MEM", MAX_TAGS_MEM, 200 },
};
#define NTYPES ((int)(sizeof(TYPES)/sizeof(TYPES[0])))
static const TypeInfo* typeInfo(TagType t) { for (int i=0;i<NTYPES;i++) if (TYPES[i].t==t) return &TYPES[i]; return nullptr; }
static const TypeInfo* typeByName(const char* s) { for (int i=0;i<NTYPES;i++) if (strcmp(TYPES[i].s,s)==0) return &TYPES[i]; return nullptr; }

static int tagSlot(TagType type, int index) {
    const TypeInfo* ti = typeInfo(type);
    if (!ti || index < 0 || index >= ti->max) return -1;
    return ti->base + index;
}

// ── Cadenas ──────────────────────────────────────────────
// Copia acotada con terminador y relleno de ceros; corta en límite de carácter UTF-8.
static void copyStr(char* dst, size_t cap, const char* src) {
    memset(dst, 0, cap);
    if (!src || cap == 0) return;
    size_t n = strlen(src);
    if (n > cap - 1) {
        n = cap - 1;
        while (n > 0 && (((unsigned char)src[n]) & 0xC0) == 0x80) n--;   // no partir un carácter multibyte
    }
    memcpy(dst, src, n);
}
// UTF-8 estricto (sin sobrelargos ni sustitutos) y sin controles C0/DEL.
static bool validText(const char* s) {
    const unsigned char* p = (const unsigned char*)s;
    while (*p) {
        unsigned char c = *p;
        if (c < 0x20 || c == 0x7F) return false;
        if (c < 0x80) { p++; continue; }
        int n; unsigned cp;
        if      ((c & 0xE0) == 0xC0) { n = 1; cp = c & 0x1F; if (c < 0xC2) return false; }
        else if ((c & 0xF0) == 0xE0) { n = 2; cp = c & 0x0F; }
        else if ((c & 0xF8) == 0xF0) { n = 3; cp = c & 0x07; if (c > 0xF4) return false; }
        else return false;
        for (int i = 1; i <= n; i++) { if ((p[i] & 0xC0) != 0x80) return false; cp = (cp << 6) | (p[i] & 0x3F); }
        if ((n == 2 && (cp < 0x800 || (cp >= 0xD800 && cp <= 0xDFFF))) || (n == 3 && (cp < 0x10000 || cp > 0x10FFFF))) return false;
        p += n + 1;
    }
    return true;
}

// ── Escritor JSON acotado ────────────────────────────────
struct Jw { char* b; size_t cap, len; bool ovf; };
static void jwInit(Jw& w, char* b, size_t cap) { w.b = b; w.cap = cap; w.len = 0; w.ovf = false; if (cap) b[0] = 0; }
static void jwRaw(Jw& w, const char* s) {
    size_t n = strlen(s);
    if (w.ovf || w.len + n + 1 > w.cap) { w.ovf = true; return; }
    memcpy(w.b + w.len, s, n); w.len += n; w.b[w.len] = 0;
}
static void jwChar(Jw& w, char c) { char t[2] = { c, 0 }; jwRaw(w, t); }
static void jwInt(Jw& w, int v) { char t[16]; snprintf(t, sizeof t, "%d", v); jwRaw(w, t); }   // t siempre basta para un int
static void jwEsc(Jw& w, const char* s) {
    static const char* kHexDigits = "0123456789abcdef";
    for (const unsigned char* p = (const unsigned char*)s; *p; p++) {
        unsigned char c = *p;
        if (c == '"') jwRaw(w, "\\\"");
        else if (c == '\\') jwRaw(w, "\\\\");
        else if (c == '\n') jwRaw(w, "\\n");
        else if (c == '\r') jwRaw(w, "\\r");
        else if (c == '\t') jwRaw(w, "\\t");
        else if (c < 0x20 || c == 0x7F) { char t[7] = { '\\','u','0','0', kHexDigits[c >> 4], kHexDigits[c & 15], 0 }; jwRaw(w, t); }
        else jwChar(w, (char)c);
    }
}
size_t tagsEscape(char* out, size_t cap, const char* in) {
    Jw w; jwInit(w, out, cap); jwEsc(w, in ? in : "");
    return w.ovf ? (size_t)-1 : w.len;
}

// ── Valores por defecto ──────────────────────────────────
const char* tagDefaultName(TagType type, int index) {
    static char buf[16];
    switch(type){
        case TAG_DI:  snprintf(buf,sizeof buf,"IN%d",index+1); break;
        case TAG_DO:  snprintf(buf,sizeof buf,"OUT%d",index+1); break;
        case TAG_AI:  snprintf(buf,sizeof buf,"AI%d",index+1); break;
        case TAG_RDI: snprintf(buf,sizeof buf,"RDI%d",index+1); break;
        case TAG_RDO: snprintf(buf,sizeof buf,"RDO%d",index+1); break;
        case TAG_RAI: snprintf(buf,sizeof buf,"RAI%d",index+1); break;
        case TAG_MEM: snprintf(buf,sizeof buf,"M%d",index+1); break;
        default:      snprintf(buf,sizeof buf,"SIG%d",index+1); break;
    }
    return buf;
}

void tagsInit() {
    memset(tags, 0, sizeof(tags));
    tagCount = 0;
    const TagType def[] = { TAG_DI, TAG_DO, TAG_AI };
    for (int k = 0; k < 3; k++) {
        const TypeInfo* ti = typeInfo(def[k]);
        for (int i = 0; i < ti->max; i++) {
            Tag& g = tags[ti->base + i];
            g.type = def[k]; g.index = i; g.used = true; g.invert = false;
            copyStr(g.name, TAG_NAME_LEN, tagDefaultName(def[k], i));
            g.comment[0] = 0;
        }
    }
}

Tag* tagGet(TagType type, int index) {
    int s = tagSlot(type, index);
    return s < 0 ? nullptr : &tags[s];
}

Tag* tagGetByName(const char* name) {
    if (!name) return nullptr;
    for (int i=0;i<MAX_TAGS_TOTAL;i++)
        if (tags[i].used && strcmp(tags[i].name,name)==0)
            return &tags[i];
    return nullptr;
}

bool tagSet(TagType type, int index, const char* name, const char* comment) {
    int s = tagSlot(type, index);
    if (s < 0) return false;
    tags[s].type = type; tags[s].index = index; tags[s].used = true;
    copyStr(tags[s].name, TAG_NAME_LEN, (name && name[0]) ? name : tagDefaultName(type, index));
    copyStr(tags[s].comment, TAG_COMMENT_LEN, comment ? comment : "");
    return true;
}

// ── Serialización ────────────────────────────────────────
// Cada entrada se arma en un buffer local acotado (peor caso: nombre y comentario con todo escapado
// ≈ 24*6 + 48*6 + 60 B < 512 B) y se entrega al sink; si no entrara, se informa el error en vez de truncar.
bool tagsStream(TagsSink sink, void* ctx) {
    static const char HEAD[] = "{\"tags\":[";
    if (!sink(HEAD, sizeof(HEAD) - 1, ctx)) return false;
    bool first = true;
    for (int t = 0; t < NTYPES; t++) {
        for (int i = 0; i < TYPES[t].max; i++) {
            const Tag* tg = &tags[TYPES[t].base + i];
            if (!tg->used) continue;
            char e[512]; Jw w; jwInit(w, e, sizeof e);
            if (!first) jwChar(w, ',');
            jwRaw(w, "{\"type\":\""); jwRaw(w, TYPES[t].s);
            jwRaw(w, "\",\"index\":"); jwInt(w, i);
            jwRaw(w, ",\"name\":\""); jwEsc(w, tg->name);
            jwRaw(w, "\",\"comment\":\""); jwEsc(w, tg->comment);
            jwRaw(w, "\",\"invert\":"); jwRaw(w, tg->invert ? "true" : "false");
            jwChar(w, '}');
            if (w.ovf) return false;                    // no ocurre con los límites actuales (lo verifica la prueba de peor caso)
            if (!sink(e, w.len, ctx)) return false;
            first = false;
        }
    }
    static const char TAIL[] = "]}";
    return sink(TAIL, sizeof(TAIL) - 1, ctx);
}

struct BufSink { char* b; size_t cap, len; bool ovf; };
static bool bufSink(const char* c, size_t n, void* ctx) {
    BufSink* s = (BufSink*)ctx;
    if (s->ovf || s->len + n + 1 > s->cap) { s->ovf = true; return false; }
    memcpy(s->b + s->len, c, n); s->len += n; s->b[s->len] = 0;
    return true;
}
TagsErr tagsToJSONEx(char* buf, size_t cap, size_t* outLen) {
    if (outLen) *outLen = 0;
    if (!buf || cap == 0) return TAGS_ERR_CAP;
    BufSink s = { buf, cap, 0, false }; buf[0] = 0;
    bool ok = tagsStream(bufSink, &s);
    if (ok && !s.ovf) { if (outLen) *outLen = s.len; return TAGS_OK; }
    static const char ERRJ[] = "{\"tags\":[],\"error\":\"overflow\"}";
    if (cap >= sizeof(ERRJ)) { memcpy(buf, ERRJ, sizeof(ERRJ)); if (outLen) *outLen = sizeof(ERRJ) - 1; }
    else buf[0] = 0;
    return TAGS_ERR_CAP;
}
// Compatibilidad con el prototipo anterior (void). Nunca desborda.
void tagsToJSON(char* buf, size_t len) { tagsToJSONEx(buf, len, nullptr); }

// ── Entrada ──────────────────────────────────────────────
static void setMsg(char* msg, size_t cap, const char* fmt, int a, int b = 0) {
    if (msg && cap) snprintf(msg, cap, fmt, a, b);          // snprintf con cap>0 siempre termina en NUL
}
static void setMsgS(char* msg, size_t cap, const char* fmt, int a, const char* s) {
    if (msg && cap) snprintf(msg, cap, fmt, a, s);
}

// ── Lectura progresiva (E9.1-D, revisión R1) ─────────────────────────────────
// Antes: DynamicJsonDocument de ~92 KB (un único bloque contiguo) para todo el documento.
// Ahora: (0) validación estructural sin asignar memoria, (1) validación registro por registro con un
// documento fijo pequeño, (2) aplicación registro por registro. La entrada se recorre 3 veces; no se
// guardan copias de los registros, por lo que la RAM extra es constante (≈ 3 KB estáticos) e independiente
// de la cantidad de TAGs. Sigue siendo transaccional: la fase 2 solo corre si la 0 y la 1 terminaron sin error.
// OJO: esto es RAM (heap/BSS). No tiene relación con la capacidad de la partición SPIFFS.
#define TAGS_REC_MAX 1024                                    // bytes máximos de UN registro (el serializador emite ≤ ~500 B)
#define TAGS_JS_DEPTH 10

static const char* jsWs(const char* p) { while (*p == ' ' || *p == '\t' || *p == '\r' || *p == '\n') p++; return p; }
static const char* jsStr(const char* p) {                    // p en la comilla de apertura; devuelve puntero tras el cierre o nullptr
    if (*p != '"') return nullptr;
    p++;
    while (*p) {
        unsigned char c = (unsigned char)*p;
        if (c == '"') return p + 1;
        if (c < 0x20) return nullptr;
        if (c == '\\') {
            p++;
            char e = *p;
            if (e == 'u') {
                for (int i = 1; i <= 4; i++) { char h = p[i]; if (!((h >= '0' && h <= '9') || (h >= 'a' && h <= 'f') || (h >= 'A' && h <= 'F'))) return nullptr; }
                p += 5; continue;
            }
            if (!e || !strchr("\"\\/bfnrt", e)) return nullptr;
        }
        p++;
    }
    return nullptr;
}
static const char* jsVal(const char* p, int d) {             // valida y salta un valor JSON completo
    p = jsWs(p);
    if (d > TAGS_JS_DEPTH) return nullptr;
    char c = *p;
    if (c == '"') return jsStr(p);
    if (c == '{') {
        p = jsWs(p + 1);
        if (*p == '}') return p + 1;
        for (;;) {
            p = jsWs(p); p = jsStr(p); if (!p) return nullptr;
            p = jsWs(p); if (*p != ':') return nullptr;
            p = jsVal(p + 1, d + 1); if (!p) return nullptr;
            p = jsWs(p);
            if (*p == ',') { p++; continue; }
            return (*p == '}') ? p + 1 : nullptr;
        }
    }
    if (c == '[') {
        p = jsWs(p + 1);
        if (*p == ']') return p + 1;
        for (;;) {
            p = jsVal(p, d + 1); if (!p) return nullptr;
            p = jsWs(p);
            if (*p == ',') { p++; continue; }
            return (*p == ']') ? p + 1 : nullptr;
        }
    }
    if (!strncmp(p, "true", 4)) return p + 4;
    if (!strncmp(p, "false", 5)) return p + 5;
    if (!strncmp(p, "null", 4)) return p + 4;
    if (c == '-') p++;
    if (*p < '0' || *p > '9') return nullptr;
    if (*p == '0') p++; else while (*p >= '0' && *p <= '9') p++;
    if (*p == '.') { p++; if (*p < '0' || *p > '9') return nullptr; while (*p >= '0' && *p <= '9') p++; }
    if (*p == 'e' || *p == 'E') { p++; if (*p == '+' || *p == '-') p++; if (*p < '0' || *p > '9') return nullptr; while (*p >= '0' && *p <= '9') p++; }
    return p;
}

typedef TagsErr (*RecFn)(int pos, const char* rec, size_t len, void* ctx);
// Recorre el objeto raíz (ya validado) y entrega cada elemento de "tags". Si la clave "tags" se repite vale la primera.
static TagsErr walkTags(const char* json, RecFn fn, void* ctx, bool* found, int* count) {
    *found = false; *count = 0;
    const char* p = jsWs(json);
    if (*p != '{') return TAGS_OK;
    p = jsWs(p + 1);
    if (*p == '}') return TAGS_OK;
    for (;;) {
        const char* ks = jsWs(p);
        const char* ke = jsStr(ks);
        bool isTags = ke && (size_t)(ke - ks) == 6 && !memcmp(ks, "\"tags\"", 6);
        p = jsWs(ke); p = jsWs(p + 1);                       // ':' y espacios
        if (isTags && !*found && *p == '[') {
            *found = true;
            p = jsWs(p + 1);
            if (*p == ']') p++;
            else for (;;) {
                p = jsWs(p);
                const char* e = jsVal(p, 2);
                if (fn) { TagsErr er = fn(*count, p, (size_t)(e - p), ctx); if (er != TAGS_OK) return er; }
                (*count)++;
                p = jsWs(e);
                if (*p == ',') { p++; continue; }
                p++; break;
            }
        } else {
            p = jsVal(p, 1);
        }
        p = jsWs(p);
        if (*p == ',') { p++; continue; }
        break;
    }
    return TAGS_OK;
}

struct Ctx {
    bool apply, strict;
    char* msg; size_t msgCap;
};
static bool g_seen[MAX_TAGS_TOTAL];
static bool g_used[MAX_TAGS_TOTAL];
static char g_eff[MAX_TAGS_TOTAL][TAG_NAME_LEN];             // solo se usa con strictNames
static char g_rec[TAGS_REC_MAX + 1];
static StaticJsonDocument<TAGS_REC_MAX + 256> g_doc;         // 1280 B: 5 miembros + copia de cadenas del registro

static TagsErr recFn(int pos, const char* rec, size_t len, void* vctx) {
    Ctx* c = (Ctx*)vctx; char* msg = c->msg; size_t msgCap = c->msgCap;
    if (len > TAGS_REC_MAX) { setMsg(msg, msgCap, "tags[%d]: registro demasiado largo", pos); return TAGS_ERR_CAP; }
    memcpy(g_rec, rec, len); g_rec[len] = 0;
    DeserializationError er = deserializeJson(g_doc, g_rec);
    if (er == DeserializationError::NoMemory) { setMsg(msg, msgCap, "tags[%d]: registro demasiado complejo", pos); return TAGS_ERR_CAP; }
    if (er != DeserializationError::Ok) { setMsg(msg, msgCap, "JSON mal formado", 0); return TAGS_ERR_JSON; }
    if (!g_doc.is<JsonObject>()) { setMsg(msg, msgCap, "tags[%d]: debe ser un objeto", pos); return TAGS_ERR_FIELD; }
    JsonObject o = g_doc.as<JsonObject>();
    const TypeInfo* ti = typeByName("DI");
    if (o.containsKey("type")) {
        if (!o["type"].is<const char*>()) { setMsg(msg, msgCap, "tags[%d]: type debe ser texto", pos); return TAGS_ERR_FIELD; }
        const char* ts = o["type"].as<const char*>();
        ti = typeByName(ts);
        if (!ti) {
            if (!strcmp(ts, "AO") || !strcmp(ts, "RAO")) return TAGS_OK;   // canales aún no soportados: se ignoran (como antes)
            setMsg(msg, msgCap, "tags[%d]: tipo desconocido", pos); return TAGS_ERR_TYPE;
        }
    }
    int idx = 0;
    if (o.containsKey("index")) {
        if (!o["index"].is<int>()) { setMsg(msg, msgCap, "tags[%d]: index debe ser entero", pos); return TAGS_ERR_FIELD; }
        idx = o["index"].as<int>();
    }
    if (idx < 0 || idx >= ti->max) { setMsg(msg, msgCap, "tags[%d]: index fuera de rango (0..%d)", pos, ti->max - 1); return TAGS_ERR_RANGE; }
    int slot = ti->base + idx;
    if (!c->apply) {
        if (g_seen[slot]) { setMsg(msg, msgCap, "tags[%d]: (tipo,index) repetido", pos); return TAGS_ERR_DUP; }
        g_seen[slot] = true;
    }
    const char* name = "";
    if (o.containsKey("name")) {
        if (!o["name"].is<const char*>()) { setMsg(msg, msgCap, "tags[%d]: name debe ser texto", pos); return TAGS_ERR_FIELD; }
        name = o["name"].as<const char*>();
        if (!validText(name)) { setMsg(msg, msgCap, "tags[%d]: name con UTF-8 inválido o caracteres de control", pos); return TAGS_ERR_FIELD; }
    }
    const char* comment = "";
    if (o.containsKey("comment")) {
        if (!o["comment"].is<const char*>()) { setMsg(msg, msgCap, "tags[%d]: comment debe ser texto", pos); return TAGS_ERR_FIELD; }
        comment = o["comment"].as<const char*>();
        if (!validText(comment)) { setMsg(msg, msgCap, "tags[%d]: comment con UTF-8 inválido o caracteres de control", pos); return TAGS_ERR_FIELD; }
    }
    bool inv = false;
    if (o.containsKey("invert")) {
        if (!o["invert"].is<bool>()) { setMsg(msg, msgCap, "tags[%d]: invert debe ser booleano", pos); return TAGS_ERR_FIELD; }
        inv = o["invert"].as<bool>();
    }
    if (c->apply) {
        tagSet(ti->t, idx, name, comment);
        tags[slot].invert = inv;
    } else if (c->strict) {
        g_used[slot] = true;
        copyStr(g_eff[slot], TAG_NAME_LEN, name[0] ? name : tagDefaultName(ti->t, idx));
    }
    return TAGS_OK;
}

TagsErr tagsFromJSONEx(const char* json, char* msg, size_t msgCap, bool strictNames) {
    if (msg && msgCap) msg[0] = 0;
    if (!json) { setMsg(msg, msgCap, "sin datos", 0); return TAGS_ERR_JSON; }
    size_t len = strlen(json);
    if (len > TAGS_JSON_MAX_IN) { setMsg(msg, msgCap, "entrada demasiado grande (%d B)", (int)len); return TAGS_ERR_TOO_BIG; }
    // Fase 0: estructura completa del documento, sin asignar memoria
    const char* end = jsVal(json, 0);
    if (!end || *jsWs(end)) { setMsg(msg, msgCap, "JSON mal formado", 0); return TAGS_ERR_JSON; }
    bool found; int count;
    walkTags(json, nullptr, nullptr, &found, &count);
    if (!found) { setMsg(msg, msgCap, "falta el arreglo \"tags\"", 0); return TAGS_ERR_FIELD; }
    if (count > MAX_TAGS_TOTAL) { setMsg(msg, msgCap, "más de %d TAGs", MAX_TAGS_TOTAL); return TAGS_ERR_CAP; }

    // Fase 1: validar TODO registro por registro sin tocar los TAGs
    memset(g_seen, 0, sizeof g_seen);
    Ctx c = { false, strictNames, msg, msgCap };
    if (strictNames) for (int i = 0; i < MAX_TAGS_TOTAL; i++) { g_used[i] = tags[i].used; copyStr(g_eff[i], TAG_NAME_LEN, tags[i].name); }
    TagsErr er = walkTags(json, recFn, &c, &found, &count);
    if (er != TAGS_OK) return er;
    if (strictNames) {
        for (int a = 0; a < MAX_TAGS_TOTAL; a++) {
            if (!g_used[a] || !g_eff[a][0]) continue;
            for (int b = a + 1; b < MAX_TAGS_TOTAL; b++)
                if (g_used[b] && strcmp(g_eff[a], g_eff[b]) == 0) { setMsgS(msg, msgCap, "nombre repetido: %d \"%s\"", a, g_eff[a]); return TAGS_ERR_DUP; }
        }
    }
    // Fase 2: aplicar (mismos bytes, mismo analizador determinista: no puede fallar)
    c.apply = true;
    return walkTags(json, recFn, &c, &found, &count);
}
bool tagsFromJSON(const char* json) { return tagsFromJSONEx(json, nullptr, 0, true) == TAGS_OK; }

// ── Persistencia ─────────────────────────────────────────
#define F_JSON "/tags.json"
#define F_TMP  "/tags.tmp"
#define F_BAK  "/tags.bak"
#define F_BAD  "/tags.bad"

struct FileSink { File* f; size_t total; bool fail; };
static bool fileSink(const char* c, size_t n, void* ctx) {
    FileSink* s = (FileSink*)ctx;
    if (s->fail) return false;
    size_t w = s->f->write((const uint8_t*)c, n);
    if (w != n) { s->fail = true; return false; }
    s->total += n;
    return true;
}

TagsErr tagsSaveEx() {
    File f = SPIFFS.open(F_TMP, "w");
    if (!f) { Serial.println("[Tags] Error: no se pudo abrir /tags.tmp"); return TAGS_ERR_IO; }
    FileSink fs = { &f, 0, false };
    bool ok = tagsStream(fileSink, &fs);
    f.close();
    if (!ok || fs.fail) { SPIFFS.remove(F_TMP); Serial.println("[Tags] Error: escritura incompleta (¿SPIFFS llena?)"); return TAGS_ERR_IO; }
    File c = SPIFFS.open(F_TMP, "r");                        // verificación: el tamaño en disco coincide con lo escrito
    size_t sz = c ? c.size() : 0; if (c) c.close();
    if (sz != fs.total) { SPIFFS.remove(F_TMP); Serial.println("[Tags] Error: verificación de tamaño"); return TAGS_ERR_IO; }
    if (SPIFFS.exists(F_JSON)) {
        SPIFFS.remove(F_BAK);
        if (!SPIFFS.rename(F_JSON, F_BAK)) { SPIFFS.remove(F_TMP); Serial.println("[Tags] Error: no se pudo respaldar"); return TAGS_ERR_IO; }
    }
    if (!SPIFFS.rename(F_TMP, F_JSON)) {
        if (SPIFFS.exists(F_BAK)) SPIFFS.rename(F_BAK, F_JSON);   // restaura la versión previa
        Serial.println("[Tags] Error: renombrado");
        return TAGS_ERR_IO;
    }
    Serial.println("[Tags] Guardado OK");
    return TAGS_OK;
}
void tagsSave() { tagsSaveEx(); }

// Lee un archivo completo con tope; el llamador libera con free(). nullptr si falta, es muy grande o hay error.
static char* readAll(const char* path, bool* tooBig) {
    if (tooBig) *tooBig = false;
    File f = SPIFFS.open(path, "r");
    if (!f) return nullptr;
    size_t sz = f.size();
    if (sz == 0) { f.close(); return nullptr; }
    if (sz > TAGS_JSON_MAX_IN) { f.close(); if (tooBig) *tooBig = true; return nullptr; }
    char* b = (char*)malloc(sz + 1);
    if (!b) { f.close(); return nullptr; }
    size_t r = f.read((uint8_t*)b, sz);
    f.close();
    if (r != sz) { free(b); return nullptr; }
    b[sz] = 0;
    if (strlen(b) != sz) { free(b); return nullptr; }       // NUL embebido: archivo corrupto
    return b;
}
// Intenta aplicar un archivo; true si era válido (y quedó aplicado).
static bool tryApply(const char* path) {
    char* b = readAll(path, nullptr);
    if (!b) return false;
    TagsErr e = tagsFromJSONEx(b, nullptr, 0, false);        // tolera nombres repetidos de configuraciones antiguas
    free(b);
    return e == TAGS_OK;
}

TagsLoadResult tagsLoadEx() {
    tagsInit();                                              // partir siempre de los valores por defecto
    bool hasJson = SPIFFS.exists(F_JSON);
    if (hasJson) {
        if (tryApply(F_JSON)) { SPIFFS.remove(F_TMP); Serial.println("[Tags] Tags cargados"); return TAGS_LOAD_OK; }
        // inválido: se conserva para análisis y se intenta el respaldo
        SPIFFS.remove(F_BAD);
        SPIFFS.rename(F_JSON, F_BAD);
        tagsInit();
    } else if (SPIFFS.exists(F_TMP)) {
        if (tryApply(F_TMP)) {                               // corte entre "respaldar" y "renombrar": el tmp está completo y válido
            SPIFFS.rename(F_TMP, F_JSON); Serial.println("[Tags] Recuperado desde /tags.tmp");
            return TAGS_LOAD_RECOVERED_TMP;
        }
        tagsInit();
    }
    SPIFFS.remove(F_TMP);
    if (SPIFFS.exists(F_BAK)) {
        if (tryApply(F_BAK)) { Serial.println("[Tags] Recuperado desde /tags.bak"); return TAGS_LOAD_RECOVERED_BAK; }
        tagsInit();
    }
    if (hasJson) { Serial.println("[Tags] Archivo inválido: defaults (copia en /tags.bad)"); return TAGS_LOAD_INVALID_DEFAULTS; }
    Serial.println("[Tags] Sin archivo, usando defaults");
    return TAGS_LOAD_DEFAULTS_NOFILE;
}
void tagsLoad() { tagsLoadEx(); }
