#ifndef SCADA_API_H
#define SCADA_API_H
// scada_api.h — Contrato /api/v1 (E9.1). Lógica pura (sin WebServer): testeable en el host.
#include <stddef.h>
#define SCADA_SNAPSHOT_BUF 2560
// El llamador debe tener tomado plcMutex. Devuelve bytes escritos (0 si no entra).
size_t scadaBuildSnapshot(char* buf, size_t cap, unsigned long now);
size_t scadaBuildInfo(char* buf, size_t cap);
// Cada función escribe el JSON de respuesta en out y devuelve el código HTTP.
int scadaApiArm   (const char* body, char* out, size_t cap, unsigned long now);
int scadaApiRenew (const char* body, char* out, size_t cap, unsigned long now);
int scadaApiDisarm(const char* body, char* out, size_t cap, unsigned long now);
int scadaApiCmd   (const char* body, char* out, size_t cap, unsigned long now);
int scadaApiSet   (const char* body, char* out, size_t cap, unsigned long now);   // consignas VSET
#endif
