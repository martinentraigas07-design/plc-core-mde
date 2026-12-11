#ifndef PLC_AUTH_H
#define PLC_AUTH_H
// plc_auth.h — Autenticación de INGENIERÍA del PLC físico (E10 · Sesión 2). Lógica pura (sin WebServer): se prueba en host.
//
// Qué es:   una contraseña de ingeniería con verificador PBKDF2-HMAC-SHA256 (sal aleatoria de 16 B, 2000 iteraciones) guardado en /auth.json,
//           sesiones en RAM con token aleatorio de 128 bits, caducidad por inactividad y absoluta, y bloqueo por intentos repetidos.
// Qué NO es: no es el PIN de comandos SCADA (scada_cmd.*, que autoriza ÓRDENES de operación) ni los permisos de visualización de la HMI.
//           Con HTTP sin TLS la contraseña y la cookie de sesión viajan SIN cifrar: está pensado para redes locales controladas,
//           no para exposición directa a Internet. No es una certificación de seguridad.
// Contraseña inicial de DESARROLLO: "123456" (PLC_AUTH_DEFAULT_PASS). Debe cambiarse; mientras no se cambie, authIsDefault() es true.
#include <stddef.h>
#include <stdint.h>

#ifndef PLC_AUTH_DEFAULT_PASS
#define PLC_AUTH_DEFAULT_PASS   "123456"
#endif
#define AUTH_PASS_MIN            6
#define AUTH_PASS_MAX            64
#define AUTH_PBKDF2_ITER         2000UL
#define AUTH_MAX_SESSIONS        4
#define AUTH_IDLE_MS             900000UL     // 15 min sin actividad
#define AUTH_ABS_MS              28800000UL   // 8 h máximo aunque haya actividad
#define AUTH_MAX_FAILS           5
#define AUTH_LOCK_MS             30000UL      // primer bloqueo; se duplica en cada bloqueo seguido (tope ×8)
#define AUTH_TOKEN_LEN           32           // caracteres hex (128 bits); el buffer de salida necesita AUTH_TOKEN_LEN + 1

enum { AUTH_OK = 0, AUTH_BAD_PASS, AUTH_LOCKED, AUTH_BAD_ARGS, AUTH_IO, AUTH_NO_SESSION, AUTH_DAMAGED };
const char* authResName(int r);

void authInit();                                              // E10-RC2: registro recuperable /auth.{json,bak,tmp} (plc_store.h). Ninguno ⇒ PLC nuevo (123456 SOLO para la configuración inicial).
                                                              // Existe alguno pero ninguno es íntegro ⇒ DAÑADO: NO se acepta 123456; se exige la recuperación local (authRecoveryRequest).
bool authDamaged();                                           // true = configuración previa ilegible (Ingeniería bloqueada; HMI/Monitor operativos siguen)
void authRecoveryRequest();                                   // pulsación larga de SW1 (≥ 10 s): solo marca la petición (no toca archivos)
bool authRecoveryService();                                   // loopTask: ejecuta la petición SOLO si la configuración está dañada; true = se restableció a «PLC nuevo»
bool authIsDefault();                                         // true mientras no se haya cambiado la contraseña de desarrollo
int  authLogin(const char* pw, unsigned long now, char* tokOut, unsigned long* retryMs);
bool authValid(const char* tok, unsigned long now);           // valida y renueva la inactividad
void authLogout(const char* tok);
void authLogoutAll();
int  authChangePassword(const char* cur, const char* neu, unsigned long now, char* tokOut, unsigned long* retryMs);   // invalida TODAS las sesiones y abre una nueva
int  authSessions(unsigned long now);                         // sesiones vigentes
unsigned long authLockLeft(unsigned long now);

// primitivas (expuestas para las pruebas con vectores conocidos)
void authSha256(const uint8_t* d, size_t n, uint8_t out[32]);
void authHmacSha256(const uint8_t* key, size_t kn, const uint8_t* d, size_t n, uint8_t out[32]);
void authPbkdf2(const uint8_t* pw, size_t pn, const uint8_t* salt, size_t sn, uint32_t iter, uint8_t out[32]);
#endif
