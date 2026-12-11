// auth_helper.h — SOLO PRUEBAS DE HOST (E10-S2): los arneses antiguos hablan con endpoints que ahora exigen sesión de Ingeniería.
// authInj(raw) inicia sesión (contraseña de desarrollo) cuando hace falta e inserta la cookie en la petición cruda. No toca /api/auth/*.
// Las pruebas que verifican el rechazo SIN sesión usan sus propios helpers (t_auth.cpp), no este.
#pragma once
#include <string>
static std::string g_ahCk; static bool g_ahStatic = false;
static std::string authInj(const std::string& raw)
{
    if (raw.find(" /api/auth/") != std::string::npos) return raw;
    if (g_ahCk.empty() || (!g_ahStatic && !authValid(g_ahCk.c_str(), millis()))) {
        std::string b = "{\"pw\":\"123456\"}";
        hostino::netPush("POST /api/auth/login HTTP/1.1\r\nHost: plc\r\nX-PLC-Action: 1\r\nContent-Type: application/json\r\nContent-Length: " + std::to_string(b.size()) + "\r\n\r\n" + b);
        if (!g_ahStatic) for (int i = 0; i < 40; i++) { hostino::clockAdvance(1); server.handleClient(); }
        else for (int i = 0; i < 40; i++) server.handleClient();
        auto r = hostino::netLast(); size_t p = r.headers.find("Set-Cookie: plc_sid="); if (p != std::string::npos) { p += 20; g_ahCk = r.headers.substr(p, 32); }
    }
    size_t e = raw.find("\r\n"); if (e == std::string::npos || g_ahCk.empty()) return raw;
    return raw.substr(0, e + 2) + "Cookie: plc_sid=" + g_ahCk + "\r\n" + raw.substr(e + 2);
}
