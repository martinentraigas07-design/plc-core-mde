// fwserver.cpp — el firmware REAL (PLC_CORE_MDE.ino + todos los .cpp, WebServer 2.0.17 real) detrás de un canal por tuberías, para que un navegador
// Chromium REAL pueda hablar con él a través de tests/browser/fw_proxy.py. SOLO PRUEBAS DE HOST. No es un ESP32: el reloj es virtual (sincronizado
// con el reloj real en cada paso), los GPIO/ADC/LEDC y el WiFi son mocks. Protocolo por stdin/stdout (binario con prefijo de longitud):
//   "R <n>\n" + n bytes de petición HTTP cruda  ->  "S <status> <hlen> <blen>\n" + cabeceras + cuerpo (ya sin chunked)
//   "T <ms_reales>\n"          avanza el reloj virtual, ejecuta scans (100 Hz), wifiSync, projTick  ->  "K\n"
//   "P <pin> <nivel>\n"        fija un pin de entrada digital      ->  "K\n"      "A <pin> <adc>\n"  fija una entrada analógica -> "K\n"
//   "W <ssid> <clave> <0|1>\n" modela una red WiFi visible/no visible -> "K\n"
//   "O\n"                       estado de los pines/LEDC/modo del PLC (JSON)
#include "hostino.h"
#include "PLC_CORE_MDE.ino.cpp"
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
static std::string rd(size_t n) { std::string s(n, 0); size_t g = 0; while (g < n) { size_t k = fread(&s[g], 1, n - g, stdin); if (!k) exit(0); g += k; } return s; }
static std::string line() { std::string s; int c; while ((c = fgetc(stdin)) != EOF && c != '\n') s += (char)c; if (c == EOF) exit(0); return s; }
static void pump(unsigned long ms) {
    static unsigned long acc = 0; acc += ms;
    while (acc >= 10) { hostino::clockAdvance(10); acc -= 10; plcScan(); wifiSync(); server.handleClient(); projTick(millis()); }
}
int main(int argc, char** argv) {
    const char* dir = argc > 1 ? argv[1] : "/tmp/fwserver_fs";
    hostino::fsMount(dir); hostino::clockSet(100000); setup(); setvbuf(stdout, nullptr, _IOFBF, 1 << 16);
    printf("READY\n"); fflush(stdout);
    for (;;) {
        std::string l = line(); if (l.empty()) continue; char c = l[0]; const char* a = l.c_str() + 1;
        if (c == 'R') {
            std::string raw = rd((size_t)atol(a)); std::string prev = hostino::netLast().raw; hostino::netPush(raw);
            for (int i = 0; i < 60; i++) { hostino::clockAdvance(1); server.handleClient(); hostino::HttpResp r = hostino::netLast(); if (r.status && r.complete && r.raw != prev) break; }
            hostino::HttpResp r = hostino::netLast(); std::string h = r.headers;
            printf("S %d %zu %zu\n", r.status, h.size(), r.body.size()); fwrite(h.data(), 1, h.size(), stdout); fwrite(r.body.data(), 1, r.body.size(), stdout); fflush(stdout);
        } else if (c == 'T') { pump((unsigned long)atol(a)); printf("K\n"); fflush(stdout); }
        else if (c == 'P') { int p, v; sscanf(a, "%d %d", &p, &v); hostino::pin(p).level = v; printf("K\n"); fflush(stdout); }
        else if (c == 'A') { int p, v; sscanf(a, "%d %d", &p, &v); hostino::pin(p).adc = (uint16_t)v; printf("K\n"); fflush(stdout); }
        else if (c == 'W') { char s[80], k[80]; int up; sscanf(a, "%79s %79s %d", s, k, &up); hostino::staSetNetwork(s, strcmp(k, "-") ? k : "", up != 0); printf("K\n"); fflush(stdout); }
        else if (c == 'O') {
            static const int G[4] = { 14, 27, 26, 25 }; char b[400];
            snprintf(b, sizeof b, "{\"mode\":\"%s\",\"pin\":[%d,%d,%d,%d],\"duty\":[%u,%u,%u,%u],\"applied\":[%d,%d,%d,%d],\"ap\":%d}", plcMode == PLC_RUN ? "RUN" : "STOP",
                hostino::pin(G[0]).level, hostino::pin(G[1]).level, hostino::pin(G[2]).level, hostino::pin(G[3]).level, hostino::ledc(0).duty, hostino::ledc(1).duty, hostino::ledc(2).duty, hostino::ledc(3).duty,
                plcPwmApplied(0), plcPwmApplied(1), plcPwmApplied(2), plcPwmApplied(3), (int)wifiApUp());
            printf("S 200 0 %zu\n%s", strlen(b), b); fflush(stdout);
        }
    }
}
