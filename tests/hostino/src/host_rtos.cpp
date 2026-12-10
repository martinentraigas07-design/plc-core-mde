// host_rtos.cpp — FreeRTOS de host: mutex NO recursivo con semántica de take/give y timeout; tareas registradas (modo determinista)
// o hilos reales (threadsMode=true, para ThreadSanitizer). Esto NO reproduce el planificador de FreeRTOS (prioridades, núcleos, inversión).
#include <Arduino.h>
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "hostino.h"
#include <mutex>
#include <condition_variable>
#include <chrono>
#include <thread>
#include <vector>
using namespace hostino;
namespace hostino { std::vector<TaskRec> tasks; bool threadsMode = false; int mutexHeldBy = 0; }
struct HostSem { std::mutex m; std::condition_variable cv; bool held = false; std::thread::id owner; long takes=0, gives=0, failedTakes=0, badGives=0; };
static std::vector<HostSem*> g_sems;
extern "C" SemaphoreHandle_t xSemaphoreCreateMutex(void) { HostSem* s = new HostSem(); g_sems.push_back(s); return s; }
bool hostino::mutexIsHeld(void* h) { HostSem* s = (HostSem*)h; std::lock_guard<std::mutex> l(s->m); return s->held; }
extern "C" BaseType_t xSemaphoreTake(SemaphoreHandle_t h, TickType_t ticks) {
    if (schedHook) schedHook("take");
    if (!h) abort();                                   // en FreeRTOS, un handle nulo es un error de programación (assert)
    std::unique_lock<std::mutex> l(h->m);
    if (!h->held) { h->held = true; h->owner = std::this_thread::get_id(); h->takes++; return pdTRUE; }
    if (!threadsMode) {                                // un solo hilo: nadie puede liberarlo mientras esperamos -> agota el timeout
        h->failedTakes++; clockAdvance(ticks == portMAX_DELAY ? 0 : ticks);
        if (ticks == portMAX_DELAY) abort();           // deadlock real: espera infinita con mutex tomado por el mismo hilo
        return pdFALSE;
    }
    if (h->owner == std::this_thread::get_id()) { h->failedTakes++; if (ticks == portMAX_DELAY) abort(); return pdFALSE; }  // mutex no recursivo
    bool ok = h->cv.wait_for(l, std::chrono::milliseconds(ticks), [&] { return !h->held; });
    if (!ok) { h->failedTakes++; return pdFALSE; }
    h->held = true; h->owner = std::this_thread::get_id(); h->takes++; return pdTRUE;
}
extern "C" BaseType_t xSemaphoreGive(SemaphoreHandle_t h) {
    if (!h) abort();
    { std::lock_guard<std::mutex> l(h->m);
      if (!h->held) { h->badGives++; return pdFALSE; }   // liberar un mutex libre: FreeRTOS devuelve pdFALSE
      h->held = false; h->gives++; }
    h->cv.notify_one();
    if (schedHook) schedHook("give");
    return pdTRUE;
}
extern "C" void vTaskDelay(const TickType_t t) {
    if (schedHook) schedHook("delay");
    if (threadsMode) std::this_thread::sleep_for(std::chrono::microseconds(100)); else clockAdvance(t);
}
extern "C" BaseType_t xTaskCreatePinnedToCore(TaskFunction_t fn, const char* const name, const uint32_t stack, void* const arg, UBaseType_t prio, TaskHandle_t* const out, const BaseType_t core) {
    if (core < 0 || core > 1) return pdFALSE;           // en el ESP32: 0, 1 o tskNO_AFFINITY
    tasks.push_back({fn, name ? name : "", stack, arg, (uint32_t)prio, (int)core});
    if (out) *out = nullptr;
    return pdPASS;
}
void hostino::rtosReset() { tasks.clear(); for (auto* s : g_sems) { std::lock_guard<std::mutex> l(s->m); s->held = false; } }
