// WiFi.h (SHIM ESTRICTO): clase WiFiClass con las firmas REALES de WiFiAP.h / WiFiGeneric.h 2.0.17 que usa el firmware.
// WiFiClient.h, WiFiServer.h y WiFiType.h son los REALES (vendorizados).
#ifndef WiFi_h
#define WiFi_h
#include <stdint.h>
#include "Print.h"
#include "IPAddress.h"
#include "WiFiType.h"
#include "WiFiClient.h"
#include "WiFiServer.h"
class WiFiClass
{
public:
    static bool mode(wifi_mode_t);
    bool softAP(const char* ssid, const char* passphrase = NULL, int channel = 1, int ssid_hidden = 0, int max_connection = 4, bool ftm_responder = false);
    bool softAP(const String& ssid, const String& passphrase = emptyString, int channel = 1, int ssid_hidden = 0, int max_connection = 4, bool ftm_responder = false) {
       return softAP(ssid.c_str(), passphrase.c_str(), channel, ssid_hidden, max_connection, ftm_responder);
    }
    bool softAPdisconnect(bool wifioff = false);
    IPAddress softAPIP();
};
extern WiFiClass WiFi;
#endif
