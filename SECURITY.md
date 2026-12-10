# Seguridad — PLC-CORE-MDE 6.9.0-rc.1

PLC-CORE-MDE es una plataforma **educativa y experimental**. **No es un PLC de seguridad** y no declara cumplimiento de normas (IEC 61508, ISO 13849, etc.).

* Modelo de confianza: la red del PLC se considera **de confianza**. No hay HTTPS.
* El PIN, el CRC-32 y la cabecera `X-PLC-Action` son **frenos contra errores, no autenticación**.
* Los comandos remotos están **deshabilitados por defecto** (`SCADA_COMMANDS_ENABLED 0`). Cambie el PIN por defecto (`0000`) antes de usar el equipo con alumnos.
* Medidas del firmware (solo verificadas en computadora): comparación de PIN en tiempo constante, bloqueo creciente (30 a 240 s), revocación de sesión tras 10 tokens inválidos seguidos, sesión de 120 s sin uso. Ver `docs/Seguridad_persistencia_E9_6.md`.
* **Credenciales por defecto públicas:** la red WiFi del PLC usa la contraseña de ejemplo `12345678` (`firmware/PLC_CORE_MDE.ino`, `AP_PASS`) y el PIN `0000`. Son valores de PRUEBA conocidos por cualquiera que lea el repositorio: **cámbielos antes de usar el equipo con alumnos**.
* El firmware continúa **pendiente de compilación y validación en ESP32 físico**.

Para informar un problema de seguridad escriba al autor (ver `README.md`, sección Autor) en lugar de abrir un issue público.
