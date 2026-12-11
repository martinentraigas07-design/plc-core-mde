#ifndef PLC_AUTH_HTTP_H
#define PLC_AUTH_HTTP_H
// plc_auth_http.h — Capa HTTP de la autenticación de Ingeniería (E10 · Sesión 2). La lógica vive en plc_auth.*.
// Sesión = cookie «plc_sid» (HttpOnly; SameSite=Strict) o cabecera X-PLC-Session. Las operaciones que CAMBIAN algo además exigen
// la cabecera X-PLC-Action: 1 (una cabecera propia fuerza el preflight CORS, que este servidor no contesta ⇒ otra web no puede emitirla).
// Endpoints: POST /api/auth/login · POST /api/auth/logout · POST /api/auth/passwd · GET /api/auth/status
class WebServer;
void authHttpRegister(WebServer& s);
// true si la petición trae una sesión de Ingeniería válida (renueva su inactividad). No envía respuesta.
bool authSessionOk(WebServer& s, unsigned long now);
// Exige sesión de Ingeniería. needAction=true ⇒ además POST/…con X-PLC-Action: 1. Si falla ENVÍA la respuesta (401/403) y devuelve false.
bool authRequire(WebServer& s, bool needAction);
// Cabeceras que WebServer debe recolectar (collectHeaders): Cookie, X-PLC-Session, X-PLC-Action.
#define AUTH_HTTP_HEADERS_N 3
extern const char* const AUTH_HTTP_HEADERS[AUTH_HTTP_HEADERS_N];
#endif
