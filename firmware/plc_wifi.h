#ifndef PLC_WIFI_H
#define PLC_WIFI_H
// plc_wifi.h — Conectividad WiFi del PLC físico (E10 · Sesión 2): AP (por defecto), STA configurable y AP+STA, con retorno a AP.
//
// Reglas de diseño (conservan la arquitectura E9.1-D R2):
//  · TODA operación sobre WiFi.* y server.begin()/stop() ocurre en loopTask, desde wifiMgrTick(). Los handlers HTTP solo guardan la
//    configuración (wifiCfgSet) y piden aplicarla; la aplicación real ocurre en la iteración siguiente de loop(), con la respuesta ya enviada.
//  · NADA bloquea el scan: wifiMgrTick() no espera (WiFi.begin() no bloqueante, estados con tiempos, sin delay()).
//  · Una configuración STA incorrecta NO deja inaccesible al PLC: el AP permanece levantado mientras la STA no esté CONECTADA; solo en modo
//    «sta» (no «apsta») el AP se baja tras PLC_WIFI_AP_GRACE_MS de STA estable y vuelve a subir en cuanto la STA se cae.
//  · Funciona sin Internet: no se usa NTP, DNS externo ni ningún servicio remoto.
//  · Las credenciales STA se guardan en SPIFFS (/wifi.json) en TEXTO PLANO (el ESP32 las necesita en claro para asociarse); nunca se devuelven por la
//    API ni se incluyen en proyectos exportados. El archivo no se sirve por HTTP.
#include <stddef.h>
#include <stdint.h>
enum { WM_AP = 0, WM_STA = 1, WM_APSTA = 2 };
#define PLC_WIFI_CONNECT_TIMEOUT_MS  20000UL    // límite de cada intento de asociación
#define PLC_WIFI_RETRY_MIN_MS        30000UL    // espera tras un intento fallido (se duplica hasta el tope)
#define PLC_WIFI_RETRY_MAX_MS        300000UL
#define PLC_WIFI_LOST_RETRY_MS       5000UL     // reintento tras perder una conexión que estaba establecida
#define PLC_WIFI_AP_GRACE_MS         30000UL    // en modo «sta»: STA estable este tiempo ⇒ se baja el AP
enum { WCFG_OK = 0, WCFG_BAD_MODE, WCFG_BAD_SSID, WCFG_BAD_PASS, WCFG_IO };
typedef void (*WifiRadioHook)(bool up);         // se llama cuando la radio (y el servidor web) se enciende o apaga
void wifiMgrInit(const char* apSsid, const char* apPass, WifiRadioHook hook);   // lee /wifi.json
int  wifiCfgSet(const char* mode, const char* ssid, const char* pass, bool keepPass);   // valida + persiste; keepPass=true conserva la contraseña guardada si pass==NULL/""
void wifiMgrTick(unsigned long now, bool wanted);                                // SOLO loopTask
bool wifiRadioUp();
bool wifiApUp();
size_t wifiStatusJson(char* buf, size_t cap, unsigned long now);                // sin contraseñas
const char* wifiCfgModeName();
#endif
