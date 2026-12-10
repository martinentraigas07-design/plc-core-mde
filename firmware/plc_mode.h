#pragma once
// E9.1-D (R3) — Acceso atómico a plcMode entre tareas (plc_state.* es base protegida E8 y no se modifica).
// `volatile` NO sincroniza tareas: solo impide que el compilador cachee el valor. Aquí se usan las primitivas
// atómicas de GCC (disponibles en el toolchain Xtensa para 32 bits): load-acquire / store-release.
// Garantía: lo que una tarea escribió ANTES de plcModeSet() es visible para la tarea que observa ese valor con plcModeGet().
// No sustituye a plcMutex: la exclusión de las salidas sigue dependiendo del mutex y de la guarda de la FASE 4.
#include "plc_state.h"
static inline PLC_MODE plcModeGet()          { return (PLC_MODE)__atomic_load_n((const int*)&plcMode, __ATOMIC_ACQUIRE); }
static inline void     plcModeSet(PLC_MODE m){ __atomic_store_n((int*)&plcMode, (int)m, __ATOMIC_RELEASE); }
