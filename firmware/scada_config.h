#ifndef SCADA_CONFIG_H
#define SCADA_CONFIG_H
// =============================================================
// scada_config.h — Configuración del canal de comandos SCADA (E9.1)
//
// IMPORTANTE (seguridad): el PIN NO es una autenticación robusta.
// Viaja en claro dentro de la red WiFi del PLC (protegida solo por la
// contraseña WPA2 del AP). Sirve para evitar comandos accidentales.
// CAMBIAR el PIN por defecto antes de usar el equipo con alumnos.
// Un PIN vacío ("") permite armar el canal sin clave (solo para pruebas).
//
// El SCADA NO sustituye una parada de emergencia física ni un circuito
// de seguridad independiente. PLC-CORE-MDE no es un PLC de seguridad.
// =============================================================
// E9.1-B: la operación remota (armar/comandar/consignas) viene DESHABILITADA de fábrica.
// Para habilitarla hay que editar este archivo (SCADA_COMMANDS_ENABLED 1), CAMBIAR el PIN y recompilar:
// es una decisión explícita de quien instala el equipo. Con 0 el firmware rechaza `arm` ("disabled"),
// pero la lectura (/api/v1/snapshot e /info) sigue funcionando.
#ifndef SCADA_COMMANDS_ENABLED
#define SCADA_COMMANDS_ENABLED  0
#endif
#ifndef SCADA_PIN
#define SCADA_PIN               "0000"   // PIN de PRUEBA. No es seguridad: ver docs/Seguridad_comandos_E9_1.md
#endif
#if SCADA_COMMANDS_ENABLED
#warning "SCADA_COMMANDS_ENABLED=1: cambie SCADA_PIN (el PIN por defecto es publico) y lea docs/Seguridad_comandos_E9_1.md"
#endif
#define SCADA_VCMD_COUNT        16       // bits V0..V15 (nodos vcmd1..vcmd16). E9.1 tenía 8; vcmd1..8 / V0..V7 no cambian
#define SCADA_VSET_COUNT        8        // consignas numéricas VSET0..VSET7 (nodos vset1..vset8), enteros de 32 bits
// Límites por registro (mín,máx) que el FIRMWARE hace cumplir; el SCADA puede imponer límites más estrechos por TAG.
// No se pueden ensanchar por red: cambiarlos exige recompilar. Se usan también como valor por defecto (0 recortado).
#define SCADA_VSET_LIMITS { {-32768,32767},{-32768,32767},{-32768,32767},{-32768,32767}, \
                            {-32768,32767},{-32768,32767},{-32768,32767},{-32768,32767} }
#define SCADA_LEASE_MS          10000UL  // el canal se desarma si no se renueva (latido ~3 s)
#define SCADA_TTL_MIN_MS        100UL    // comando momentáneo: mínimo
#define SCADA_TTL_MAX_MS        10000UL  // comando momentáneo: máximo (renovar mientras se mantiene)
#define SCADA_PIN_MAX_FAILS     5        // intentos de PIN erróneos antes de bloquear
#define SCADA_PIN_LOCK_MS       30000UL  // duración del bloqueo
#define SCADA_API_VERSION       1
#endif
