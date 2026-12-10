#ifndef LEDC_H_SHIM
#define LEDC_H_SHIM
// plc_io.cpp incluye <driver/ledc.h> pero solo usa la API ledc* de Arduino. El shim no declara nada de IDF para que
// cualquier uso directo de ledc_* (no disponible aquí) se detecte como error de compilación.
#endif
