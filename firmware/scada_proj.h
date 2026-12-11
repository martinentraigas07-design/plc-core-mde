#ifndef SCADA_PROJ_H
#define SCADA_PROJ_H
// scada_proj.h — Persistencia del PROYECTO SCADA/HMI en SPIFFS (E9.5-A). Lógica pura (sin WebServer): testeable en el host.
//
// El ESP32 NO interpreta el proyecto: lo guarda como bytes opacos. Nunca construye un documento ArduinoJson del proyecto, nunca lo carga
// entero en RAM: se recibe por FRAGMENTOS acotados (≤ PROJ_CHUNK_MAX) y se escribe directamente al archivo temporal, con CRC-32 en streaming.
// Guardar un proyecto NO ejecuta comandos de planta: no toca salidas, consignas, VCMD ni el modo RUN/STOP del PLC.
//
// Archivos (SPIFFS plano, nombres ≤ 15 caracteres):   /proj.json  activo · /proj.prev  versión anterior (una) · /proj.tmp  transferencia en curso
// Cada archivo es AUTOCONTENIDO: primera línea = encabezado JSON {f,fv,ver,len,crc,ts,name}, luego el cuerpo (len bytes). No hay un archivo de
// metadatos aparte que pueda quedar inconsistente: la versión y la integridad viajan con los bytes.
// Integridad: CRC-32 (IEEE, igual que zlib/PNG). Detecta corrupción ACCIDENTAL; NO es una firma criptográfica ni autenticación.
#include <stddef.h>
#include <stdint.h>

#ifndef SCADA_PROJ_WRITE_ENABLED
#define SCADA_PROJ_WRITE_ENABLED   1          // 0: el firmware rechaza toda escritura de proyectos (solo lectura)
#endif
#ifndef SCADA_PROJ_PIN
#define SCADA_PROJ_PIN             ""         // PIN opcional para habilitar la edición ("" = sin PIN). NO es seguridad: ver docs/Arquitectura_persistencia_SCADA_E9.md
#endif
#define PROJ_MAX_BYTES        196608UL        // cuerpo máximo (192 KiB), provisional hasta medir en ESP32 físico
#define PROJ_CHUNK_MAX        4096            // fragmento máximo (4 KiB)
#define PROJ_HDR_MAX          256             // encabezado máximo
#define PROJ_RESERVE_BYTES    32768UL         // espacio libre que debe QUEDAR tras reservar la transferencia (SPIFFS necesita holgura)
#define PROJ_SESSION_IDLE_MS  30000UL         // una transferencia sin actividad vence
#define PROJ_EDIT_LEASE_MS    120000UL        // la edición habilitada vence si no se usa
#define PROJ_PIN_MAX_FAILS    5
#define PROJ_PIN_LOCK_MS      30000UL        // primer bloqueo; se duplica en cada bloqueo seguido (tope ×8 = 240 s)
#define PROJ_TOKEN_MAX_FAILS  10             // tokens inválidos seguidos que revocan la sesión de edición
#define PROJ_NAME_MAX         24

enum {
  PJ_OK = 0, PJ_DUP, PJ_BAD_ARGS, PJ_DISABLED, PJ_NOT_EDITING, PJ_BAD_TOKEN, PJ_BAD_PIN, PJ_LOCKED, PJ_BUSY, PJ_NO_SESSION, PJ_BAD_SEQ,
  PJ_BAD_CRC, PJ_TOO_BIG, PJ_NO_SPACE, PJ_IO, PJ_CONFLICT, PJ_INCOMPLETE, PJ_HASH, PJ_NO_PREV, PJ_NO_ACTIVE, PJ_EXPIRED, PJ_CORRUPT, PJ_AUTH
};
const char* projResName(int r);
int         projHttpFor(int r);

uint32_t projCrc32(uint32_t crc, const uint8_t* d, size_t n);   // estilo zlib: projCrc32(0, ...) y se puede encadenar

struct ProjHdr { bool ok; uint32_t ver, len, crc; uint32_t hdrBytes; double ts; char name[PROJ_NAME_MAX + 1]; };

void projInit();                                      // arranque: recuperación ante cortes (ver projRecoveryNote)
const char* projRecoveryNote();
void projTick(unsigned long now);                     // vence transferencias y la edición habilitada
bool projWriteEnabled();

// ── permiso de edición (distinto de los comandos de planta; no depende de SCADA_COMMANDS_ENABLED) ──
int  projEditArm(const char* pin, unsigned long now, uint32_t* tokenOut);
int  projEditRenew(uint32_t token, unsigned long now);
int  projEditLock(uint32_t token);
bool projEditing(unsigned long now);

// ── transferencia ──
int  projBegin(uint32_t token, const char* name, uint32_t len, uint32_t crc, uint32_t base, bool force, double ts, unsigned long now, uint32_t* sidOut, uint32_t* verOut);
// El fragmento se recibe en piezas (el WebServer entrega ≤ 1436 B por vez): Start → Data* → End. Nada se escribe en SPIFFS hasta End y solo si el fragmento está completo y su CRC coincide.
int  projChunkStart(uint32_t token, uint32_t sid, uint32_t seq, uint32_t crc, uint32_t declaredLen, unsigned long now);
void projChunkData(const uint8_t* d, size_t n);
int  projChunkEnd(unsigned long now, uint32_t* nextSeq);
void projChunkAbort();                                // el cliente se cayó a mitad del fragmento
int  projCommit(uint32_t token, uint32_t sid, unsigned long now, uint32_t* verOut);
int  projCancel(uint32_t token, uint32_t sid);
int  projRestorePrev(uint32_t token, uint32_t base, bool force, unsigned long now, uint32_t* verOut);

// ── lectura ──
size_t projInfo(char* buf, size_t cap, unsigned long now);
int    projReadHeader(const char* path, ProjHdr* h);  // PJ_OK/PJ_NO_ACTIVE/PJ_CORRUPT: lee solo el encabezado y comprueba el tamaño
int    projVerify(const char* path);                  // recorre el archivo en streaming y compara CRC y longitud
#endif
