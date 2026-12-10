#ifndef SCADA_CMD_H
#define SCADA_CMD_H
// =============================================================
// scada_cmd.h — Bits de comando SCADA (V0..V15) y consignas VSET0..VSET7 — PLC-CORE-MDE E9.1/E9.1-B
//
// Flujo: OPERADOR -> comando HTTP -> bit VCMD (autorizado) -> lógica PLC
//        (nodos vcmd1..vcmd16 en FBD / contactos V0..V15 en Ladder) -> salida.
// El SCADA NUNCA escribe salidas físicas: solo estos bits.
//
// Seguridad por diseño (a prueba de fallos):
//   * Canal "armado" con PIN y concesión (lease) que debe renovarse; si el
//     navegador desaparece, la concesión vence y TODOS los bits vuelven a 0.
//   * Comandos momentáneos con TTL: si no se renuevan, el bit vuelve a 0
//     (no se confía en el evento de "soltar" del navegador).
//   * Al pasar a STOP o recargar el programa, todos los bits se ponen en 0.
//   * Comandos rechazados con el PLC en STOP.
//
// CONSIGNAS (VSET0..VSET7): valores enteros MANTENIDOS (no expiran). Comportamiento definido:
//   RUN: se conservan hasta nueva escritura. STOP->RUN: se conservan (RAM). Pérdida de concesión o de
//   comunicación: se CONSERVAN (la lógica del PLC decide qué hacer; use un bit VCMD de "latido" si necesita
//   un valor seguro). plcReload (programa nuevo) y reinicio del equipo: vuelven al valor por defecto.
//   Escritura: exige canal habilitado, concesión vigente, token, PLC en RUN y valor dentro de los límites
//   del firmware (SCADA_VSET_LIMITS); el id repetido es idempotente.
//
// Hilos: scadaCmdRead/Tick se llaman desde plcScan() (Core 1, con plcMutex);
// el resto desde el servidor web (Core 0). Los datos compartidos son bytes y
// enteros de 32 bits alineados (accesos atómicos en Xtensa); se escribe el
// vencimiento ANTES que el bit para que Tick nunca vea un bit sin vencimiento.
// =============================================================
#include <stdint.h>
#include "scada_config.h"

enum ScadaCmdRes {
    SC_OK         =  0,
    SC_DUP        =  1,   // id repetido: idempotente, no se reaplica
    SC_BAD_ARGS   = -1,
    SC_NOT_ARMED  = -2,
    SC_BAD_TOKEN  = -3,
    SC_BAD_PIN    = -4,
    SC_STOPPED    = -5,
    SC_LOCKED     = -6,   // demasiados PIN erróneos
    SC_RANGE      = -7,   // consigna fuera de los límites del firmware
    SC_DISABLED   = -8    // operación remota deshabilitada (SCADA_COMMANDS_ENABLED=0)
};

void     scadaCmdInit();
bool     scadaCmdRead(int idx);                    // desde plcScan (bajo plcMutex)
void     scadaCmdTick(unsigned long now);          // desde plcScan: vence TTL y lease
void     scadaCmdEndSession();                     // E9.1-C: STOP/reload: cierra la sesión (token, lease, ids) y limpia VCMD
void     scadaCmdClearAll();                       // plcStop / plcReload / desarme
int      scadaCmdArm(const char* pin, unsigned long now, uint32_t* tokenOut);
int      scadaCmdRenew(uint32_t token, unsigned long now);
int      scadaCmdDisarm(uint32_t token);
int      scadaCmdSet(uint32_t token, uint32_t cmdId, int idx, int val,
                     unsigned long ttlMs, unsigned long now);
bool     scadaCmdArmed(unsigned long now);
long     scadaCmdLeaseLeft(unsigned long now);     // ms, 0 si no está armado
uint16_t scadaCmdBits();                           // máscara V15..V0 (lectura de estado)
bool     scadaCmdEnabled();                        // ¿está habilitada la operación remota?

// Consignas numéricas mantenidas
int32_t  scadaVsetRead(int idx);                   // desde plcScan (bajo plcMutex)
void     scadaVsetReset();                         // plcReload / init: valores por defecto
void     scadaVsetLimits(int idx, int32_t* lo, int32_t* hi);
int      scadaVsetSet(uint32_t token, uint32_t cmdId, int idx, int32_t val, unsigned long now);
const char* scadaCmdResName(int res);

#endif
