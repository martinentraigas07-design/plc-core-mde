#ifndef SCADA_PROJ_HTTP_H
#define SCADA_PROJ_HTTP_H
// scada_proj_http.h — Endpoints /api/v1/proj/* (E9.5-A). Un RequestHandler propio con carga CRUDA: el cuerpo de cada POST se procesa en piezas
// de ≤ 1436 B (HTTP_RAW_BUFLEN) sin construir jamás un String del cuerpo (WebServer::arg("plain") reservaría el cuerpo completo, y luego otra copia).
#include <WebServer.h>
void projHttpRegister(WebServer& server);
#endif
