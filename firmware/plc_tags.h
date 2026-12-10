#ifndef PLC_TAGS_H
#define PLC_TAGS_H

// =============================================================
// plc_tags.h — Sistema de Tags PLC-CORE-MDE v5
//
// Un "tag" es el nombre simbólico de una señal de IO.
// Equivalente a la "Tabla de Variables" de Siemens TIA Portal
// o la "Tag Database" de Allen-Bradley Studio 5000.
//
// Ejemplo de uso en ladder / FBD:
//   En vez de IN1, el usuario escribe: M1_START, SENSOR_NIVEL
//   En vez de OUT1: BOMBA_1, CONTACTOR_K1
//
// Los tags se persisten en SPIFFS /tags.json
// El editor los consulta en /tags/get y los usa como nombre del nodo
// =============================================================

#include <Arduino.h>

// Tipos de canal
typedef enum {
    TAG_DI = 0,   // Entrada digital local
    TAG_DO,       // Salida digital local
    TAG_AI,       // Entrada analógica local
    TAG_AO,       // Salida analógica local (futuro)
    TAG_RDI,      // Entrada digital remota (Modbus)
    TAG_RDO,      // Salida digital remota (Modbus)
    TAG_RAI,      // Entrada analógica remota
    TAG_RAO,      // Salida analógica remota
    TAG_MEM,      // Variable interna / memoria
} TagType;

#define TAG_NAME_LEN  24
#define TAG_COMMENT_LEN 48

struct Tag {
    TagType type;
    int     index;          // índice físico (0-based)
    char    name[TAG_NAME_LEN];    // ej: "M1_START"
    char    comment[TAG_COMMENT_LEN]; // ej: "Pulsador arranque motor 1"
    bool    invert;         // lógica negada
    bool    used;           // slot ocupado
};

// Límites
#define MAX_TAGS_DI   16
#define MAX_TAGS_DO   16
#define MAX_TAGS_AI    8
#define MAX_TAGS_RDI  64
#define MAX_TAGS_RDO  64
#define MAX_TAGS_RAI  32
#define MAX_TAGS_MEM  32

#define MAX_TAGS_TOTAL (MAX_TAGS_DI + MAX_TAGS_DO + MAX_TAGS_AI + \
                        MAX_TAGS_RDI + MAX_TAGS_RDO + MAX_TAGS_RAI + MAX_TAGS_MEM)

extern Tag tags[MAX_TAGS_TOTAL];
extern int tagCount;

// ── E9.1-B: robustez ────────────────────────────────────────
// Códigos de error de validación / persistencia (negativos; 0 = OK)
typedef enum {
    TAGS_OK           =  0,
    TAGS_ERR_JSON     = -1,  // JSON mal formado
    TAGS_ERR_TOO_BIG  = -2,  // entrada mayor que TAGS_JSON_MAX_IN
    TAGS_ERR_NOMEM    = -3,  // sin memoria para analizar
    TAGS_ERR_FIELD    = -4,  // campo ausente, de tipo erróneo, UTF-8 inválido o con caracteres de control
    TAGS_ERR_RANGE    = -5,  // índice fuera de rango
    TAGS_ERR_TYPE     = -6,  // tipo de canal desconocido
    TAGS_ERR_DUP      = -7,  // (tipo,índice) o nombre repetido
    TAGS_ERR_IO       = -8,  // fallo de escritura/lectura/renombrado en SPIFFS
    TAGS_ERR_CAP      = -9   // no entra en el buffer / demasiados TAGs
} TagsErr;

#define TAGS_JSON_MAX_IN 49152   // bytes máximos al leer/recibir. Peor caso medido: 232 TAGs con nombre y comentario 100 % escapados = 47.230 B

// Resultado de tagsLoadEx()
typedef enum {
    TAGS_LOAD_DEFAULTS_NOFILE = 0,  // no había archivo: se usan los TAGs por defecto
    TAGS_LOAD_OK,                   // /tags.json válido
    TAGS_LOAD_RECOVERED_TMP,        // /tags.json faltaba; se recuperó /tags.tmp completo
    TAGS_LOAD_RECOVERED_BAK,        // /tags.json faltaba o era inválido; se usó /tags.bak
    TAGS_LOAD_INVALID_DEFAULTS      // todo inválido: defaults; el archivo dañado se conservó en /tags.bad
} TagsLoadResult;

// Salida en flujo: el sink recibe trozos (≤ 520 B) y devuelve false para abortar.
typedef bool (*TagsSink)(const char* chunk, size_t n, void* ctx);
bool     tagsStream(TagsSink sink, void* ctx);
// JSON en buffer acotado. Nunca escribe fuera de cap. Si no entra devuelve TAGS_ERR_CAP y deja
// {"tags":[],"error":"overflow"} (JSON válido) si cap lo permite, o "" si no.
TagsErr  tagsToJSONEx(char* buf, size_t cap, size_t* outLen);
// Valida TODO antes de aplicar (transaccional: si falla no cambia ningún TAG).
// strictNames=false (solo al cargar de SPIFFS) tolera nombres repetidos de configuraciones antiguas.
TagsErr  tagsFromJSONEx(const char* json, char* msg, size_t msgCap, bool strictNames = true);
TagsErr  tagsSaveEx();
TagsLoadResult tagsLoadEx();
size_t   tagsEscape(char* out, size_t cap, const char* in);   // longitud escrita, o (size_t)-1 si no entra

// API pública
void    tagsInit();
void    tagsLoad();             // leer desde /tags.json en SPIFFS
void    tagsSave();             // guardar en /tags.json
Tag*    tagGet(TagType type, int index);
Tag*    tagGetByName(const char* name);
bool    tagSet(TagType type, int index, const char* name, const char* comment = "");   // false si el índice/tipo es inválido
void    tagsToJSON(char* buf, size_t len);
bool    tagsFromJSON(const char* json);

// Nombres por defecto si no hay tag definido
const char* tagDefaultName(TagType type, int index);

#endif
