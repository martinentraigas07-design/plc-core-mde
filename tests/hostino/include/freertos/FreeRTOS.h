// FreeRTOS (SHIM ESTRICTO de host): tipos y firmas de FreeRTOS 10.4 (IDF 4.4) con semántica real de mutex/tarea sobre hilos de host.
#ifndef FREERTOS_H
#define FREERTOS_H
#include <stdint.h>
#include <stddef.h>
typedef int32_t  BaseType_t;
typedef uint32_t UBaseType_t;
typedef uint32_t TickType_t;
#define pdFALSE ((BaseType_t)0)
#define pdTRUE  ((BaseType_t)1)
#define pdPASS  pdTRUE
#define portTICK_PERIOD_MS ((TickType_t)1)          // IDF: CONFIG_FREERTOS_HZ=1000
#define pdMS_TO_TICKS(xTimeInMs) ((TickType_t)(((TickType_t)(xTimeInMs) * (TickType_t)1000) / (TickType_t)1000))
#define portMAX_DELAY ((TickType_t)0xffffffffUL)
#endif
