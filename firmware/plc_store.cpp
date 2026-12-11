// plc_store.cpp — ver plc_store.h
#include <Arduino.h>
#include <SPIFFS.h>
#include <string.h>
#include <stdio.h>
#include <stdlib.h>
#include "plc_store.h"

namespace {
uint32_t crc32(const uint8_t* d, size_t n) { uint32_t c = 0xFFFFFFFFu; for (size_t i = 0; i < n; i++) { c ^= d[i]; for (int k = 0; k < 8; k++) c = (c >> 1) ^ (0xEDB88320u & (uint32_t)(-(int32_t)(c & 1))); } return ~c; }
void path(const char* stem, const char* ext, char* o) { snprintf(o, 32, "%s.%s", stem, ext); }
// lee y valida un archivo; true = íntegro (cabecera, longitud y CRC correctos). La carga se copia a out (si cap alcanza).
bool readRec(const char* p, char* out, size_t cap, size_t* n)
{
    if (!SPIFFS.exists(p)) return false;
    File f = SPIFFS.open(p, "r"); if (!f) return false;                       // fallo al abrir ⇒ no válido
    char b[PLC_STORE_MAX + 48]; size_t len = f.readBytes(b, sizeof b - 1); f.close(); b[len] = 0;
    if (len < 16 || strncmp(b, "PLCR1 ", 6) != 0) return false;
    char* e = NULL; unsigned long crc = strtoul(b + 6, &e, 16); if (e != b + 14 || *e != ' ') return false;     // exactamente 8 dígitos hex
    char* e2 = NULL; unsigned long pl = strtoul(e + 1, &e2, 10); if (e2 == e + 1 || *e2 != '\n') return false;
    const char* body = e2 + 1; size_t have = len - (size_t)(body - b);
    if (pl == 0 || pl > PLC_STORE_MAX || have != pl) return false;           // escritura parcial o con basura final
    if (crc32((const uint8_t*)body, pl) != (uint32_t)crc) return false;
    if (out) { if (pl + 1 > cap) return false; memcpy(out, body, pl); out[pl] = 0; if (n) *n = pl; }
    return true;
}
}

bool storeAnyFile(const char* stem) { char a[32], b[32], t[32]; path(stem, "json", a); path(stem, "bak", b); path(stem, "tmp", t); return SPIFFS.exists(a) || SPIFFS.exists(b) || SPIFFS.exists(t); }

void storeRemoveAll(const char* stem) { char a[32], b[32], t[32]; path(stem, "json", a); path(stem, "bak", b); path(stem, "tmp", t); SPIFFS.remove(a); SPIFFS.remove(b); SPIFFS.remove(t); }

int storeLoad(const char* stem, char* out, size_t cap, size_t* n)
{
    char a[32], b[32], t[32]; path(stem, "json", a); path(stem, "bak", b); path(stem, "tmp", t);
    const bool anyBefore = SPIFFS.exists(a) || SPIFFS.exists(b);              // un temporal SOLO (corte durante el primer guardado) NO prueba que hubiera configuración previa: nunca se adopta
    if (readRec(a, out, cap, n)) { if (SPIFFS.exists(t)) SPIFFS.remove(t); return STORE_ACTIVE; }
    if (readRec(b, out, cap, n)) {                                            // el activo falta o está dañado: se recupera el último válido
        if (SPIFFS.exists(a)) SPIFFS.remove(a);
        SPIFFS.rename(b, a);                                                  // promoción (si falla, el respaldo sigue sirviendo en el siguiente arranque)
        if (SPIFFS.exists(t)) SPIFFS.remove(t);
        return STORE_BACKUP;
    }
    if (SPIFFS.exists(t)) SPIFFS.remove(t);
    return anyBefore ? STORE_DAMAGED : STORE_NONE;
}

bool storeSave(const char* stem, const char* payload, size_t n)
{
    if (!payload || n == 0 || n > PLC_STORE_MAX) return false;
    char a[32], b[32], t[32]; path(stem, "json", a); path(stem, "bak", b); path(stem, "tmp", t);
    char hdr[32]; int hn = snprintf(hdr, sizeof hdr, "PLCR1 %08lx %u\n", (unsigned long)crc32((const uint8_t*)payload, n), (unsigned)n); if (hn <= 0) return false;
    // 1) temporal completo + verificación por relectura
    if (SPIFFS.exists(t)) SPIFFS.remove(t);
    File f = SPIFFS.open(t, "w"); if (!f) return false;
    size_t w1 = f.write((const uint8_t*)hdr, (size_t)hn), w2 = f.write((const uint8_t*)payload, n); f.close();
    if (w1 != (size_t)hn || w2 != n) { SPIFFS.remove(t); return false; }
    char chk[PLC_STORE_MAX + 1]; size_t cn = 0;
    if (!readRec(t, chk, sizeof chk, &cn) || cn != n || memcmp(chk, payload, n) != 0) { SPIFFS.remove(t); return false; }
    // 2) rotación: el activo válido pasa a respaldo (NO se borra); un activo corrupto se descarta conservando el respaldo
    bool rotated = false;
    if (SPIFFS.exists(a)) {
        if (readRec(a, NULL, 0, NULL)) {
            if (SPIFFS.exists(b) && !SPIFFS.remove(b)) { SPIFFS.remove(t); return false; }
            if (!SPIFFS.rename(a, b)) { SPIFFS.remove(t); return false; }     // el activo sigue intacto
            rotated = true;
        } else if (!SPIFFS.remove(a)) { SPIFFS.remove(t); return false; }
    }
    // 3) confirmación
    if (!SPIFFS.rename(t, a)) {
        if (rotated) SPIFFS.rename(b, a);                                      // restaura el activo anterior; si esto falla, el respaldo sigue siendo recuperable
        SPIFFS.remove(t);
        return false;
    }
    return true;
}
