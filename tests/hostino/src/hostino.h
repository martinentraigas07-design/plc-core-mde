// API de control del entorno de host (solo pruebas). Nada de esto existe en el firmware.
#pragma once
#include <stdint.h>
#include <string>
#include <vector>
#include <functional>
#include <Arduino.h>
namespace hostino {
// ---- reloj virtual (ms de 64 bits; millis() devuelve su valor módulo 2^32 en un unsigned long, igual que el ESP32) ----
void     clockSet(uint64_t ms);
uint64_t clockGet();
void     clockAdvance(uint64_t ms);
// ---- pines ----
struct PinState { uint8_t mode = 0xFF; int level = 0; uint16_t adc = 0; uint32_t writes = 0; bool modeSet = false; };
PinState& pin(int p);
void      pinsReset();
struct LedcCh { bool setup=false; uint32_t freq=0; uint8_t bits=0; uint32_t duty=0; int attachedPin=-1; uint64_t writes=0; };
LedcCh& ledc(int ch);
int pinLevelSafe(int p); uint32_t pinWritesSafe(int p); uint32_t ledcDutySafe(int ch); uint64_t ledcWritesSafe(int ch);   // lecturas serializadas (hilos reales)
// ---- FreeRTOS ----
struct TaskRec { void (*fn)(void*); std::string name; uint32_t stack; void* arg; uint32_t prio; int core; };
extern std::vector<TaskRec> tasks;
extern bool threadsMode;           // false: tareas NO se ejecutan solas (arnés determinista); true: hilos reales
extern int  mutexHeldBy;           // diagnóstico
void rtosReset();
bool mutexIsHeld(void* h);
// ---- red ----
struct HttpResp { int status = 0; std::string statusLine, headers, body; bool chunked = false; bool complete = false; std::string raw; };
void   netReset();
void   netPush(const std::string& rawRequest, bool keepOpen=false);   // encola un cliente con la petición cruda
void   netSetTxLimit(long bytes);                                    // -1 = sin límite; N = el cliente se cae tras N bytes recibidos
HttpResp netLast();                                                  // respuesta del último cliente atendido
HttpResp parseResponse(const std::string& raw);
extern bool wifiApUp; extern int wifiMode;
extern std::string staNetSsid, staNetPass, staTgtSsid, staTgtPass; extern bool staNetUp, staBegun; extern int staBeginCalls;
void staSetNetwork(const std::string& ssid, const std::string& pass, bool up);   // E10-S2: red STA «visible» (up=false ⇒ fuera de alcance)
// ---- SPIFFS (VFS real sobre directorio de host) ----
struct FsFaults {
    long failOpenN=0;        // falla el open número N (1=siguiente) con ENOENT/EIO; 0=nunca
    long failWriteAfterBytes=-1; // tras escribir N bytes en total, fwrite devuelve corto (ENOSPC); -1=nunca
    long failCloseN=0, failRenameN=0, failRemoveN=0, failFlushN=0;
    long capacityBytes=-1;   // capacidad lógica (ENOSPC al excederla); -1=sin límite
    long crashAfterOps=-1;   // simula corte de energía: tras N operaciones mutantes (write/rename/remove/close) todo falla y se marca "crashed"
    bool renameOverwriteFails=true;  // SPIFFS no pisa destino existente (modelo)
    long silentTruncateAt=-1; // E9.1-D R4: fwrite INFORMA éxito pero solo persiste hasta N bytes en total (escritura corta silenciosa); -1=nunca
    long silentWritten=0;
    long ops=0, bytesWritten=0; bool crashed=false;
    long countOpen=0, countClose=0, countRename=0, countRemove=0, countFlush=0;
};
extern FsFaults fsf;
void   fsMount(const std::string& dir);   // define el directorio raíz de host
std::string fsDir();
void   fsFaultsReset();
void   fsPutFile(const std::string& name, const std::string& data);
bool   fsGetFile(const std::string& name, std::string* out);
bool   fsExists(const std::string& name);
void   fsRemoveAll();
std::vector<std::string> fsList();
void   fsPowerCycle();                    // "reinicio": limpia crashed y faults, conserva archivos
// ---- aleatorio ----
void   randSeed(uint32_t s);
// ---- Serial ----
std::string serialTakeOutput();
extern int  g_log_e_count_get();
// ---- hook de planificación (puntos de preempción para pruebas de concurrencia) ----
extern std::function<void(const char*)> schedHook;   // llamado en cada API de FreeRTOS/millis; puede cambiar de "tarea"
}
