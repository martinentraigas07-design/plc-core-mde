#ifndef PLC_STORE_H
#define PLC_STORE_H
// plc_store.h — Registro persistente RECUPERABLE para pequeños archivos de configuración (credenciales, WiFi) en SPIFFS (E10 · RC2).
//
// Problema que resuelve: SPIFFS no permite renombrar sobre un archivo existente; el patrón «borrar el activo y renombrar el temporal» deja una ventana en la
// que, si falla el renombrado o se corta la energía, se pierde la ÚLTIMA configuración válida (y, para la contraseña, el PLC volvía a aceptar la de fábrica).
//
// Estrategia (tres archivos por registro, p. ej. stem="/auth"):  <stem>.json = ACTIVO · <stem>.bak = RESPALDO (último activo válido anterior) · <stem>.tmp = TEMPORAL.
//   Cada archivo es «PLCR1 <crc32 hex 8> <longitud>\n<carga>»: se detecta escritura parcial, vacío o corrupción por longitud y CRC-32.
//   Guardar: 1) escribe el temporal completo y lo RELEE y verifica; 2) si el activo es válido, lo rota a .bak (el activo anterior sigue existiendo como .bak);
//            3) renombra el temporal a activo. Si el paso 3 falla, se restaura el .bak al activo y se devuelve error: LA CONFIGURACIÓN ANTERIOR SIGUE VIGENTE.
//            El último registro válido NUNCA se borra antes de que el nuevo esté completo, verificado y a punto de renombrarse.
//   Cargar: activo válido → respaldo válido (se promueve a activo) → DAÑADO si existe algún archivo pero ninguno es válido → NINGUNO si no existe ninguno.
//   El temporal NO se adopta nunca al arrancar (puede ser un cambio sin confirmar).
#include <stddef.h>
enum { STORE_NONE = 0, STORE_ACTIVE, STORE_BACKUP, STORE_DAMAGED };
#define PLC_STORE_MAX 320                      // carga máxima (bytes)
int  storeLoad(const char* stem, char* out, size_t cap, size_t* n);   // devuelve STORE_*; out queda con la carga terminada en 0 si es ACTIVE/BACKUP
bool storeSave(const char* stem, const char* payload, size_t n);      // true solo si el activo nuevo quedó confirmado
bool storeAnyFile(const char* stem);                                  // existe algún archivo del registro (activo, respaldo o temporal)
void storeRemoveAll(const char* stem);                                // borra los tres (solo para el procedimiento local de recuperación)
#endif
