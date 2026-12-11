/*
 PLC-CORE-MDE Project
 Copyright (c) 2026 Martín Entraigas / PLC-CORE-MDE
 Argentina

 Licensed under PLC-CORE-MDE License v1.0
 See LICENSE file for details
*/
// =============================================================
// PLC_CORE_MDE.ino — v5
// Cambios v5:
//   - Botón SW1 (GPIO18): alterna WiFi ON/OFF con debounce 50ms
//   - WiFi siempre activa al arrancar (necesaria para servidor)
//   - Con PCB: botón apaga/enciende WiFi para reducir temperatura
//   - Sin PCB (protoboard): WiFi siempre ON por defecto
//   - LED Verde (GPIO2): encendido fijo = WiFi activa
//   - LED Amarillo (GPIO5): parpadeo 1Hz=RUN, 5Hz=STOP
//   - El scan PLC nunca se interrumpe al operar el botón WiFi
// =============================================================

#include <Arduino.h>
#include <SPIFFS.h>
#include <WiFi.h>
#include <WebServer.h>
#include <ArduinoJson.h>

#include "plc_runtime.h"
#include "plc_io.h"
#include "web_server.h"
#include "storage.h"
#include "plc_control.h"
#include "scada_api.h"   // E9.1: contrato /api/v1
#include "scada_cmd.h"
#include "scada_proj.h"        // E9.5-A: persistencia del proyecto SCADA/HMI (solo almacenamiento; no ejecuta comandos de planta)
#include "scada_proj_http.h"
#include "plc_state.h"
#include "plc_modbus.h"
#include "plc_tags.h"
#include "plc_mode.h"
#include "plc_auth.h"        // E10-S2: contraseña de Ingeniería, sesiones, bloqueo
#include "plc_auth_http.h"
#include "plc_wifi.h"             // E10-S2: AP / STA / AP+STA con retorno a AP

// -----------------------------------------------------------
// Configuración red
// -----------------------------------------------------------
// Debe estar ANTES de la primera función: el IDE inserta los prototipos allí (hallazgo E9.1-C).
typedef int (*ScadaPostFn)(const char*, char*, size_t, unsigned long);

const char* AP_SSID = "PLC_CORE_MDE";
const char* AP_PASS = "12345678";

// -----------------------------------------------------------
// Control de WiFi por botón (GPIO18 = SW1 en el PCB)
// WiFi siempre activa al arrancar — el botón la puede apagar
// para reducir temperatura y liberar recursos del ESP32.
// En protoboard sin PCB: este comportamiento es idéntico,
// WiFi arranca activa y el botón en GPIO18 puede apagarla
// si está conectado; si no hay botón, WiFi permanece siempre ON.
// -----------------------------------------------------------
#define BTN_WIFI_PIN    18          // GPIO18 = SW1
#define BTN_DEBOUNCE_MS 50          // tiempo de debounce en ms

static bool wifiEnabled = true;           // WiFi deseado. Se accede SOLO con wifiWanted()/wifiToggle() (atómicos; E9.1-D R2)
static bool apRunning = false;            // AP levantado o no. Lo escribe SOLO wifiSync()/setup() (loopTask); ledTask solo lo lee (atómico)
static inline bool wifiWanted()  { return __atomic_load_n(&wifiEnabled, __ATOMIC_ACQUIRE); }
static inline void wifiToggle()  { bool e = __atomic_load_n(&wifiEnabled, __ATOMIC_RELAXED); while (!__atomic_compare_exchange_n(&wifiEnabled, &e, !e, false, __ATOMIC_ACQ_REL, __ATOMIC_RELAXED)) {} }
static inline bool apIsUp()      { return __atomic_load_n(&apRunning, __ATOMIC_ACQUIRE); }

WebServer server(80);

// -----------------------------------------------------------
// MIME / archivos SPIFFS
// -----------------------------------------------------------
static String getContentType(String f)
{
    if (f.endsWith(".gz")) f.remove(f.length() - 3);        // E9.2-B: el tipo es el del recurso ORIGINAL (NOMBRE.js.gz -> application/javascript)
    if (f.endsWith(".html")) return "text/html";
    if (f.endsWith(".css"))  return "text/css";
    if (f.endsWith(".js"))   return "application/javascript";
    if (f.endsWith(".json")) return "application/json";
    if (f.endsWith(".svg"))  return "image/svg+xml";
    if (f.endsWith(".png"))  return "image/png";
    return "text/plain";
}

// E9.2-B — recursos web comprimidos. tools/build_web.js deja NOMBRE.gz en SPIFFS (nunca las dos versiones). Se sirven SIN descomprimir:
// streamFile() copia el archivo al cliente y WebServer (Arduino-ESP32 2.0.17, _streamFileCore) añade por sí mismo Content-Length y
// Content-Encoding: gzip cuando el nombre termina en ".gz" y el tipo no es gzip/octet-stream; por eso el tipo debe ser el del original.
// El Accept-Encoding del cliente se evalúa: sin gzip aceptado => 406 con explicación (el ESP32 no puede descomprimir).
// ETag = CRC-32 + tamaño del contenido original, leídos del trailer gzip (últimos 8 bytes): sin buffers ni cálculo; permite 304 y
// detecta una web nueva tras actualizar SPIFFS. Cache-Control: no-cache (revalidar siempre; el cuerpo solo viaja si cambió).
// RFC 9110 §12.5.3: lista separada por comas; cada elemento "token[;q=valor]". Se compara el TOKEN COMPLETO (sin coincidencias parciales como
// "xgzip" o "gzip2"); "x-gzip" es alias de gzip; "*" cubre lo no nombrado; un elemento explícito prevalece sobre "*"; q=0 lo rechaza.
// q mal formado (no numérico, <0 o >1) => se ignora ese elemento. Cabecera vacía o sin coincidencia => false (el ESP32 no descomprime: 406).
static bool qParse(const String& params, float* q)                        // params: texto tras el primer ';' (puede traer más parámetros)
{
    *q = 1.0f; int from = 0;
    while (from <= (int)params.length()) {
        int e = params.indexOf(';', from); String p = e < 0 ? params.substring(from) : params.substring(from, e); p.trim();
        if ((p.charAt(0) == 'q' || p.charAt(0) == 'Q') && p.indexOf('=') > 0) {
            String key = p.substring(0, p.indexOf('=')); key.trim(); if (key.length() != 1) return false;
            String v = p.substring(p.indexOf('=') + 1); v.trim(); if (v.length() == 0 || v.length() > 5) return false;
            int dots = 0; for (unsigned i = 0; i < v.length(); i++) { char c = v.charAt(i); if (c == '.') dots++; else if (c < '0' || c > '9') return false; }
            if (dots > 1) return false;
            float f = v.toFloat(); if (f < 0.0f || f > 1.0f) return false; *q = f; return true;
        }
        if (e < 0) break; from = e + 1;
    }
    return true;                                                           // sin q => 1
}
static bool codingAllowed(const String& hdr, const char* coding)
{
    bool haveExp = false, expOk = false, haveStar = false, starOk = false; int from = 0;
    while (from <= (int)hdr.length()) {
        int e = hdr.indexOf(',', from); String it = e < 0 ? hdr.substring(from) : hdr.substring(from, e); it.trim();
        if (it.length()) {
            int sc = it.indexOf(';'); String name = sc < 0 ? it : it.substring(0, sc); name.trim(); name.toLowerCase();
            float q; bool qok = qParse(sc < 0 ? String("") : it.substring(sc + 1), &q);
            if (qok) {
                if (name == coding || (strcmp(coding, "gzip") == 0 && name == "x-gzip")) { haveExp = true; expOk = q > 0.0f; }
                else if (name == "*") { haveStar = true; starOk = q > 0.0f; }
            }
        }
        if (e < 0) break; from = e + 1;
    }
    if (haveExp) return expOk;
    return haveStar && starOk;
}

static bool etagOf(File& f, char* out, size_t cap)                           // "crc32-tamaño" del original, desde el trailer gzip
{
    size_t sz = f.size(); if (sz < 18 || cap < 24) return false;
    uint8_t t[8]; if (!f.seek(sz - 8)) return false;
    if (f.read(t, 8) != 8) { f.seek(0); return false; }
    f.seek(0);
    uint32_t crc = (uint32_t)t[0] | ((uint32_t)t[1] << 8) | ((uint32_t)t[2] << 16) | ((uint32_t)t[3] << 24);
    uint32_t isz = (uint32_t)t[4] | ((uint32_t)t[5] << 8) | ((uint32_t)t[6] << 16) | ((uint32_t)t[7] << 24);
    snprintf(out, cap, "\"%08lx-%lx\"", (unsigned long)crc, (unsigned long)isz);
    return true;
}

// E10-S2: archivos de DATOS del PLC (credenciales, red WiFi, programa, tags, proyecto SCADA y sus temporales). Nunca se sirven como estáticos:
// llegan solo por sus endpoints (con la autenticación que corresponda). Antes cualquier SPIFFS.open() podía descargarse por GET /<archivo>.
static bool privateFile(const String& p)
{
    static const char* const pre[] = { "/auth.", "/wifi.json", "/wifi.bak", "/wifi.tmp", "/program.json", "/program.tmp", "/tags.", "/proj." };
    for (size_t i = 0; i < sizeof pre / sizeof *pre; i++) if (p.startsWith(pre[i])) return true;
    return false;
}

static bool handleFile(String path)
{
    if (path.endsWith("/")) path += "index.html";
    if (privateFile(path)) return false;
    // SPIFFS es plano: una sola barra inicial; sin ".." y sin pedir directamente un .gz (no se expone el almacenamiento comprimido)
    if (path.length() < 2 || path.charAt(0) != '/' || path.lastIndexOf('/') > 0 || path.indexOf("..") >= 0 || path.endsWith(".gz")) return false;
    String gzPath = path + ".gz";
    bool gzOk = server.hasHeader("Accept-Encoding") && codingAllowed(server.header("Accept-Encoding"), "gzip");
    if (SPIFFS.exists(gzPath)) {
        server.sendHeader("Vary", "Accept-Encoding");
        if (!gzOk) {
            File f0 = SPIFFS.open(path, "r");                                   // ¿hay además una copia sin comprimir? (no la genera build_web)
            if (f0) { server.streamFile(f0, getContentType(path)); f0.close(); return true; }
            server.send(406, "text/plain", "Este recurso solo esta disponible comprimido (Content-Encoding: gzip). Use un navegador que acepte gzip.");
            return true;
        }
        File f = SPIFFS.open(gzPath, "r");
        if (!f) return false;
        char et[28]; server.sendHeader("Cache-Control", "no-cache");
        if (etagOf(f, et, sizeof et)) {
            server.sendHeader("ETag", et);
            if (server.hasHeader("If-None-Match") && server.header("If-None-Match").indexOf(et) >= 0) { f.close(); server.send(304, "text/plain", ""); return true; }
        }
        if (server.method() == HTTP_HEAD) { server.setContentLength(f.size()); server.sendHeader("Content-Encoding", "gzip"); server.send(200, getContentType(path), ""); f.close(); return true; }
        server.streamFile(f, getContentType(path));
        f.close();
        return true;
    }
    File f = SPIFFS.open(path, "r");
    if (!f) return false;
    server.streamFile(f, getContentType(path));
    f.close();
    return true;
}

static void handleNotFound()
{
    // E10-S2: rutas limpias. «/» = portal (selector HMI / Ingeniería); «/hmi» = HMI de operación; «/config» = Ingeniería (la página pide sesión).
    // /index.html sigue siendo el «Inicio» de Ingeniería (se muestra dentro de /config).
    const String& u = server.uri(); String alias = u == "/" ? "/portal.html" : (u == "/hmi" ? "/hmi.html" : (u == "/config" ? "/config.html" : String()));
    if (alias.length() ? handleFile(alias) : handleFile(u)) return;
    server.send(404, "text/plain", "Not found");
}

// -----------------------------------------------------------
// Endpoint: estado del PLC (para monitor.html)
// -----------------------------------------------------------
static void handleStatus()
{
    // Lee estado IO físico en tiempo real
    String json = "{";
    json += "\"mode\":\"" + String(plcModeGet() == PLC_RUN ? "RUN" : "STOP") + "\",";
    json += "\"nodes\":" + String(nodeCount) + ",";
    json += "\"wifi\":" + String(wifiWanted() ? "true" : "false") + ",";

    // Entradas digitales
    json += "\"io\":{\"in\":[";
    for (int i = 0; i < NUM_INPUTS; i++) {
        json += String(plcReadInput(i) ? 1 : 0);
        if (i < NUM_INPUTS-1) json += ",";
    }
    // Entradas analógicas
    json += "],\"ai\":[";
    for (int i = 0; i < NUM_ANALOG; i++) {
        json += String(plcReadAnalog(i));
        if (i < NUM_ANALOG-1) json += ",";
    }
    // Salidas: nodes[i].state ya está actualizado en FASE 5 del scan
    json += "],\"out\":[";
    if (xSemaphoreTake(plcMutex, pdMS_TO_TICKS(20)) == pdTRUE) {
        bool outState[4] = {false,false,false,false};
        const char* outNames[4] = {"output1","output2","output3","output4"};
        for (int ni = 0; ni < nodeCount; ni++) {
            for (int oi = 0; oi < 4; oi++) {
                if (nodes[ni].name == outNames[oi])
                    outState[oi] = nodes[ni].state; // directo, ya propagado
            }
        }
        xSemaphoreGive(plcMutex);
        for (int oi = 0; oi < 4; oi++) {
            json += String(outState[oi] ? 1 : 0);
            if (oi < 3) json += ",";
        }
    } else {
        json += "0,0,0,0";
    }
    json += "]}}";
    server.send(200, "application/json", json);
}

// Endpoint /nodes: estado completo de todos los nodos runtime
static void handleNodes()
{
    if (xSemaphoreTake(plcMutex, pdMS_TO_TICKS(50)) != pdTRUE) {
        server.send(503, "application/json", "{\"error\":\"busy\"}");
        return;
    }
    String json = "{\"nodes\":[";
    for (int i = 0; i < nodeCount; i++) {
        if (i > 0) json += ",";
        json += "{";
        json += "\"id\":" + String(nodes[i].id) + ",";
        json += "\"name\":\"" + nodes[i].name + "\",";
        json += "\"state\":" + String(nodes[i].state ? "true" : "false") + ",";
        json += "\"intValue\":" + String(nodes[i].intValue) + ",";
        json += "\"input1\":" + String(nodes[i].input1) + ",";
        json += "\"input2\":" + String(nodes[i].input2) + ",";
        json += "\"preset\":" + String(nodes[i].preset) + ",";
        json += "\"timerRunning\":" + String(nodes[i].timerRunning ? "true" : "false");
        json += "}";
    }
    json += "]}";
    xSemaphoreGive(plcMutex);
    server.send(200, "application/json", json);
}


// -----------------------------------------------------------
// E9.1 — /api/v1 (SCADA). Buffers fijos (el cuerpo POST usa un String acotado a 240 B).
// El cuerpo POST llega en server.arg("plain") (Arduino-ESP32 2.0.17) y se limita a 240 B.
// Estado de compilación: NO compilado con Arduino-ESP32 en este entorno (solo la lógica
// scada_*.cpp se compiló y probó en host). Verificar al compilar con el IDE 1.8.19.
// -----------------------------------------------------------
static void scadaSend(int code, const char* json)
{
    server.sendHeader("Cache-Control", "no-store");
    server.send(code, "application/json", json);
}

static void handleApiSnapshot()
{
    static char buf[SCADA_SNAPSHOT_BUF];                  // estática: no ocupa la pila de loopTask
    if (xSemaphoreTake(plcMutex, pdMS_TO_TICKS(50)) != pdTRUE) { scadaSend(503, "{\"ok\":0,\"res\":\"busy\"}"); return; }
    size_t n = scadaBuildSnapshot(buf, sizeof buf, millis());
    xSemaphoreGive(plcMutex);
    if (n == 0) { scadaSend(500, "{\"ok\":0,\"res\":\"overflow\"}"); return; }
    scadaSend(200, buf);
}

static void handleApiInfo()
{
    char buf[512];
    size_t n = scadaBuildInfo(buf, sizeof buf);
    if (n == 0) { scadaSend(500, "{\"ok\":0,\"res\":\"overflow\"}"); return; }
    scadaSend(200, buf);
}

static void scadaPost(ScadaPostFn fn)
{
    char out[160];
    String body = server.arg("plain");
    if (body.length() > 240) { scadaSend(400, "{\"ok\":0,\"res\":\"bad_json\"}"); return; }
    if (xSemaphoreTake(plcMutex, pdMS_TO_TICKS(50)) != pdTRUE) { scadaSend(503, "{\"ok\":0,\"res\":\"busy\"}"); return; }
    int code = fn(body.c_str(), out, sizeof out, millis());
    xSemaphoreGive(plcMutex);
    scadaSend(code, out);
}
static void handleApiArm()    { scadaPost(scadaApiArm); }
static void handleApiRenew()  { scadaPost(scadaApiRenew); }
static void handleApiDisarm() { scadaPost(scadaApiDisarm); }
static void handleApiCmd()    { scadaPost(scadaApiCmd); }
static void handleApiSet()    { scadaPost(scadaApiSet); }       // consignas VSET

// -----------------------------------------------------------
// Task PLC — Core 1
// -----------------------------------------------------------
static void plcTask(void*)
{
    while (true)
    {
        plcScan();
        vTaskDelay(10 / portTICK_PERIOD_MS); // scan cada 10ms = 100Hz
    }
}

// -----------------------------------------------------------
// apStart / apStop — levantar o bajar el Access Point WiFi
// -----------------------------------------------------------
// E10-S2: el ciclo de vida del WiFi lo gobierna plc_wifi (AP por defecto; STA y AP+STA configurables desde Ingeniería; AP de
// respaldo mientras la STA no esté conectada). Sigue valiendo la regla E9.1-D R2: SOLO loopTask toca WiFi.* y server.begin()/stop().
// El gestor avisa por este gancho cuando la radio (y con ella el servidor web) se enciende o se apaga.
static void radioHook(bool up)
{
    if (up) {
        static const char* hk[] = { "X-PLC-Action", "Accept-Encoding", "If-None-Match", "Cookie", "X-PLC-Session" };   // E9.1-B + E10-S2 (sesión de Ingeniería)
        server.collectHeaders(hk, 5);
        server.begin();
        __atomic_store_n(&apRunning, true, __ATOMIC_RELEASE);
        Serial.println("[WIFI] radio encendida");
    } else {
        server.stop();
        __atomic_store_n(&apRunning, false, __ATOMIC_RELEASE);
        Serial.println("[WIFI] radio apagada — PLC sigue en RUN");
    }
}

// Concilia el AP con la intención (botón físico u /wifi/toggle). Se llama SOLO desde loop() (loopTask), la misma tarea que
// ejecuta server.handleClient(): así server.begin()/stop() y WiFi.* nunca corren en paralelo con una petición en curso
// ni con otra tarea. Ver docs/Revision_focalizada_E9_1D.md (R2).
static void wifiSync()
{
    wifiMgrTick(millis(), wifiWanted());     // no bloquea: máquina de estados con tiempos (sin delay ni esperas de conexión)
}

// -----------------------------------------------------------
// Task LEDs + Botón WiFi — Core 0
//
// Responsabilidades:
//   1. Leer SW1 (GPIO18) con debounce de 50ms
//      → cada pulsación alterna WiFi ON/OFF
//   2. LED Verde (GPIO2):  encendido fijo = WiFi activa
//   3. LED Amarillo (GPIO5): parpadeo 1Hz = RUN, 5Hz = STOP
//
// El scan PLC (Core 1) NO se afecta en ningún caso.
// -----------------------------------------------------------
static void ledTask(void*)
{
    // Configurar botón con pull-up interno
    // (el PCB tiene R5=10K pull-up externo, pero el interno no daña)
    pinMode(BTN_WIFI_PIN, INPUT_PULLUP);

    bool statusLedState  = false;
    bool lastBtnRaw      = HIGH;   // HIGH = no presionado (pull-up)
    bool btnStable       = HIGH;
    unsigned long btnLastChange = 0;
    unsigned long btnLowSince   = 0;   // E10-RC2: inicio de la pulsación sostenida (recuperación local de credenciales dañadas)
    bool recoverySent = false;

    while (true)
    {
        unsigned long now = millis();

        // ── Debounce del botón ──────────────────────────────
        bool btnRaw = digitalRead(BTN_WIFI_PIN);

        if (btnRaw != lastBtnRaw)
        {
            // Hubo cambio: reiniciar contador de debounce
            btnLastChange = now;
            lastBtnRaw = btnRaw;
        }

        if ((now - btnLastChange) >= BTN_DEBOUNCE_MS)
        {
            // Estado estabilizado
            if (btnStable == HIGH && btnRaw == LOW)
            {
                // Flanco descendente confirmado → alternar WiFi
                wifiToggle();
            }
            btnStable = btnRaw;
        }
        // E10-RC2: SW1 sostenido ≥ 10 s ⇒ SOLO marca la petición; loopTask la atiende y únicamente actúa si la configuración de autenticación está dañada.
        if (btnStable == LOW) { if (btnLowSince == 0) btnLowSince = now ? now : 1; else if (!recoverySent && (now - btnLowSince) >= 10000UL) { authRecoveryRequest(); recoverySent = true; wifiToggle(); /* el flanco de pulsación ya conmutó la WiFi: se deja como estaba */ } }
        else { btnLowSince = 0; recoverySent = false; }

        // E9.1-D R2: ledTask YA NO llama apStart()/apStop(). Solo registra la intención (wifiEnabled);
        // loopTask (wifiSync) es la única tarea que toca WebServer y WiFi.

        // ── LED Verde: estado WiFi ──────────────────────────
        plcSetWifiLed(apIsUp());

        // ── LED Amarillo: estado PLC ────────────────────────
        // 1Hz en RUN (toggle cada 500ms), 5Hz en STOP (toggle cada 100ms)
        uint32_t blinkMs = (plcModeGet() == PLC_RUN) ? 500 : 100;
        statusLedState = !statusLedState;
        plcSetStatusLed(statusLedState);

        vTaskDelay(blinkMs / portTICK_PERIOD_MS);
    }
}

// -----------------------------------------------------------
// SETUP
// -----------------------------------------------------------
void setup()
{
    Serial.begin(115200);
    Serial.println("\n[PLC-CORE-MDE v5]");

    // SPIFFS
    if (!SPIFFS.begin(true))
    {
        Serial.println("[ERROR] SPIFFS mount failed");
        while(1) vTaskDelay(1000 / portTICK_PERIOD_MS);
    }

    // IO físico
    plcIOInit();

    // Sistema de tags
    scadaCmdInit();   // E9.1-B: bits y consignas en estado inicial conocido (antes dependía de la inicialización a cero)
    tagsInit();
    projInit();                // E9.5-A: recuperación del proyecto SCADA ante cortes (elige la mayor versión válida)
    tagsLoad();

    // RS485 / Modbus RTU
    modbusInit();
    modbusStartDiscovery(); // Auto-discovery al arrancar
    // Para forzar un módulo específico (descomentar):
    // modbusRegisterSlave(1, MOD_DI8);  // Dirección 1: 8 DI
    // modbusRegisterSlave(2, MOD_DO8);  // Dirección 2: 8 DO
    // modbusRegisterSlave(3, MOD_AI4);  // Dirección 3: 4 AI
    // modbusRegisterSlave(4, MOD_AO4);  // Dirección 4: 4 AO

    // Mutex + parse programa guardado
    plcMutex = xSemaphoreCreateMutex();
    String json = loadProgram();
    parseProgram(json);

    // Arrancar en RUN automáticamente
    plcRun();

    // WiFi AP — siempre activo al arrancar
    // El botón SW1 (GPIO18) puede apagarlo después del boot
    authInit();                                   // E10-S2: verificador de la contraseña de Ingeniería (/auth.json) o la de desarrollo
    wifiMgrInit(AP_SSID, AP_PASS, radioHook);     // lee /wifi.json (modo y red STA)
    wifiMgrTick(millis(), true);                  // levanta el AP (y el servidor) como antes
    Serial.printf("[WIFI] AP: %s  IP: %s\n", AP_SSID,
                  WiFi.softAPIP().toString().c_str());

    // Rutas web
    server.onNotFound(handleNotFound);
    server.on("/status",      HTTP_GET, handleStatus);
    server.on("/wifi/status", HTTP_GET, []() {
        String j = String("{\"wifi\":") + (wifiWanted() ? "true" : "false") + "}";
        server.send(200, "application/json", j);
    });
    authHttpRegister(server);                                      // E10-S2: /api/auth/*
    server.on("/api/wifi/status", HTTP_GET, []() {                 // E10-S2: modo, estado AP/STA, IP, RSSI. NUNCA devuelve contraseñas
        char b[480]; size_t n = wifiStatusJson(b, sizeof b, millis());
        server.sendHeader("Cache-Control", "no-store");
        server.send(n ? 200 : 500, "application/json", n ? b : "{\"ok\":0}");
    });
    server.on("/api/wifi/config", HTTP_ANY, []() {                 // E10-S2: configurar WiFi = Ingeniería autenticada + X-PLC-Action. Se aplica en loop() ya enviada la respuesta
        if (!authRequire(server, true)) return;
        StaticJsonDocument<320> d; const String& body = server.arg("plain");
        if (body.length() == 0 || body.length() > 300 || deserializeJson(d, body.c_str()) != DeserializationError::Ok) { server.send(400, "application/json", "{\"ok\":0,\"res\":\"bad_args\"}"); return; }
        int r = wifiCfgSet(d["mode"] | "", d["ssid"] | "", d["pass"] | "", d["keep_pass"] | false);
        static const char* nm[] = { "ok", "bad_mode", "bad_ssid", "bad_pass", "io" };
        char o[64]; snprintf(o, sizeof o, "{\"ok\":%d,\"res\":\"%s\"}", r == WCFG_OK ? 1 : 0, nm[r]);
        server.send(r == WCFG_OK ? 200 : (r == WCFG_IO ? 500 : 400), "application/json", o);
    });
    server.on("/wifi/toggle", HTTP_ANY, []() {
        if (!authRequire(server, true)) return;                    // E10-S2: apagar el WiFi exige sesión de Ingeniería
        // Nota: apStop() no se puede llamar aquí porque cortaría
        // la conexión antes de enviar la respuesta.
        // wifiSync() (loopTask) detecta el cambio en la iteración siguiente de loop(), ya enviada la respuesta.
        wifiToggle();
        String j = String("{\"wifi\":") + (wifiWanted() ? "true" : "false") + "}";
        server.send(200, "application/json", j);
    });
    server.on("/nodes",  HTTP_GET, handleNodes);
    server.on("/api/v1/snapshot", HTTP_GET,  handleApiSnapshot);   // E9.1
    server.on("/api/v1/info",     HTTP_GET,  handleApiInfo);
    server.on("/api/v1/arm",      HTTP_POST, handleApiArm);
    server.on("/api/v1/renew",    HTTP_POST, handleApiRenew);
    server.on("/api/v1/disarm",   HTTP_POST, handleApiDisarm);
    server.on("/api/v1/cmd",      HTTP_POST, handleApiCmd);
    server.on("/api/v1/set",      HTTP_POST, handleApiSet);

    projHttpRegister(server);                                      // E9.5-A: /api/v1/proj/*
    server.on("/save", HTTP_POST, []() { if (!authRequire(server, true)) return; handleSave(); });

    server.on("/load", HTTP_GET, []() {
        if (!authRequire(server, false)) return;
        File f = SPIFFS.open("/program.json", "r");
        if (!f) { server.send(200, "application/json", "{}"); return; }
        // streamFile no copia el programa a RAM (un envelope grande llega a ~77 KB)
        server.streamFile(f, "application/json");
        f.close();
    });

    server.on("/modbus/status", HTTP_GET, []() {
        char buf[1024];
        modbusGetStatus(buf, sizeof(buf));
        server.send(200, "application/json", buf);
    });

    server.on("/modbus/discover", HTTP_ANY, []() {
        if (!authRequire(server, true)) return;
        modbusStartDiscovery();
        server.send(200, "application/json", "{\"status\":\"discovery_started\"}");
    });

    server.on("/manual", HTTP_GET, []() {
        handleFile("/manual.html");
    });

    // E9.1-B: RUN/STOP/RELOAD de ingeniería. Antes eran GET sin ninguna comprobación (una imagen <img src=...>, un
    // enlace o un prefetch en cualquier página abierta por alguien conectado al AP podía detener el PLC).
    // Ahora: solo POST + cabecera "X-PLC-Action: 1" (una cabecera propia fuerza el preflight CORS, que este servidor
    // no contesta, así que otra página web no puede emitirla). GET responde 405. NO es autenticación: quien esté en la
    // red WiFi del PLC y sepa la URL sigue pudiendo parar el PLC (ver docs/Seguridad_comandos_E9_1.md §Endpoints heredados).
    // No pasa por el canal /api/v1 (lease/PIN): es el canal del ingeniero, y la API SCADA nunca lo usa.
    auto legacyOk = []() -> bool {
        if (!authRequire(server, false)) return false;            // E10-S2: sesión de Ingeniería real (antes de comprobar el método)
        if (server.method() != HTTP_POST || server.header("X-PLC-Action") != "1") {
            server.sendHeader("Allow", "POST");
            server.send(405, "text/plain", "usar POST con cabecera X-PLC-Action: 1");
            return false;
        }
        return true;
    };
    server.on("/plc/run",    HTTP_ANY, [legacyOk]() { if (legacyOk()) { plcRun();    server.send(200,"text/plain","RUN");    } });
    server.on("/plc/stop",   HTTP_ANY, [legacyOk]() { if (legacyOk()) { plcStop();   server.send(200,"text/plain","STOP");   } });
    server.on("/plc/reload", HTTP_ANY, [legacyOk]() { if (legacyOk()) { plcReload(); server.send(200,"text/plain","RELOAD"); } });

    // Tags endpoints
    server.on("/tags/get", HTTP_GET, []() {
        if (!authRequire(server, false)) return;
        // E9.1-B: respuesta en trozos (sin buffer de 4 KB); el JSON siempre está escapado y es válido.
        server.setContentLength(CONTENT_LENGTH_UNKNOWN);
        server.send(200, "application/json", "");
        bool ok = tagsStream([](const char* c, size_t n, void*) { server.sendContent(c, n); return true; }, nullptr);
        server.sendContent("");
        if (!ok) Serial.println("[Tags] Error serializando /tags/get");
    });
    server.on("/tags/save", HTTP_POST, []() {
        if (!authRequire(server, true)) return;
        const String& body = server.arg("plain");
        char msg[96];
        TagsErr e = tagsFromJSONEx(body.c_str(), msg, sizeof msg, true);
        if (e != TAGS_OK) {
            int code = (e == TAGS_ERR_TOO_BIG) ? 413 : (e == TAGS_ERR_NOMEM ? 503 : 400);
            char out[160]; snprintf(out, sizeof out, "Error tags (%d): %s", (int)e, msg);
            server.send(code, "text/plain", out);
            return;
        }
        if (tagsSaveEx() != TAGS_OK) { server.send(500, "text/plain", "Tags aplicados pero NO guardados (SPIFFS)"); return; }
        server.send(200, "text/plain", "Tags OK");
    });

    // IO map: devuelve mapa completo de IO (local + remota) con tags
    // El editor llama esto para construir los botones dinámicamente
    server.on("/io/map", HTTP_GET, []() {
        if (!authRequire(server, false)) return;
        String json = "{";
        json += "\"local\":{\"DI\":2,\"DO\":4,\"AI\":1},";
        json += "\"remote\":[";
        bool first = true;
        for (int i=0; i<mbSlaveCount; i++) {
            if (!first) json += ",";
            first = false;
            json += "{\"label\":\"" + String(mbSlaves[i].label) + "\",";
            json += "\"di\":" + String(mbSlaves[i].numDI) + ",";
            json += "\"do\":" + String(mbSlaves[i].numDO) + ",";
            json += "\"ai\":" + String(mbSlaves[i].numAI) + ",";
            json += "\"rdiOff\":" + String(mbSlaves[i].rdiOff) + ",";
            json += "\"rdoOff\":" + String(mbSlaves[i].rdoOff) + ",";
            json += "\"raiOff\":" + String(mbSlaves[i].raiOff) + "}";
        }
        json += "]}";
        server.send(200, "application/json", json);
    });

    // server.begin() lo llama radioHook() cuando el gestor WiFi enciende la radio
    Serial.println("[WEB] Servidor OK");

    // Task PLC: Core 1, prio 2
    xTaskCreatePinnedToCore(plcTask, "PLC_SCAN", 8192, NULL, 2, NULL, 1);

    // Task LEDs: Core 0, prio 1 (no bloquea al servidor)
    xTaskCreatePinnedToCore(ledTask, "PLC_LEDS", 2048, NULL, 1, NULL, 0);
}

// -----------------------------------------------------------
// LOOP — solo atiende el servidor web (loopTask: corre en el núcleo ARDUINO_RUNNING_CORE del menú del IDE; por defecto Core 1, el MISMO que el task PLC; el diseño debe ser seguro con Core 0 o 1)
// -----------------------------------------------------------
void loop()
{
    authRecoveryService();         // E10-RC2: recuperación LOCAL de credenciales (solo si la configuración está dañada y SW1 se mantuvo ≥ 10 s)
    plcOutputsServicePending();   // E10-RC2: si un STOP quedó PENDIENTE (escritura física en vuelo) lo cierra aquí, sin bloquear
    wifiSync();            // E9.1-D R2: único punto que levanta/baja el AP y el WebServer
    server.handleClient();
    projTick(millis());
    modbusPoll(); // polling RS485 no bloqueante
}
