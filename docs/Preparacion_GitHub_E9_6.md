# Preparación para GitHub — E9.6 (6.9.0-rc.1)

**NO se publicó nada.** Este documento deja el repositorio listo para publicar **cuando el usuario lo autorice** tras la auditoría independiente.

## 1. Qué contiene el paquete
`README.md` · `CHANGELOG.md` · `VERSION` (6.9.0-rc.1) · `LICENSE` / `LICENSE.txt` / `NOTICE` (PLC-CORE-MDE Community License v1.0) · `THIRD_PARTY_NOTICES.md` · `SECURITY.md` · `.gitignore` · páginas web de la raíz · `js/`, `simulator/`, `firmware/` (+ `data/` generado) · `examples/` · `docs/` (incluye `docs/manual_integral/`) · `tests/` y `tools/`.

## 2. Revisión previa hecha
| Punto | Resultado |
|---|---|
| Búsqueda de secretos (claves privadas, tokens, API keys) | Ninguno real. Hay valores de PRUEBA públicos: PIN `0000` (`firmware/scada_config.h`) y contraseña WiFi de ejemplo `12345678` (`firmware/PLC_CORE_MDE.ino`). Documentado en `SECURITY.md`. |
| Archivos de entorno (`.env`) y ZIP | No hay. `.gitignore` excluye `*.zip`, logs, temporales. |
| Terceros | Inventariados en `THIRD_PARTY_NOTICES.md` (**confirmar los textos originales de licencia antes de publicar**). |
| Afirmaciones normativas | README y manual dicen «inspirado en IEC 61131-3, sin certificación». Nada declara cumplimiento. |
| Estado del firmware | README, manual y limitaciones repiten: **PENDIENTE DE COMPILACIÓN Y VALIDACIÓN EN ESP32 FÍSICO**. |
| Dependencia de Node.js para el usuario final | Ninguna: `firmware/data` ya viene generado; el simulador abre en el navegador. |

## 3. Pasos sugeridos (para cuando se autorice)
1. Crear el repositorio (o actualizar el existente) en una rama `release/6.9.0-rc.1`; **no** sobrescribir `main` sin revisión.
2. Subir el contenido del ZIP de entrega; verificar que `sh tests/run_all.sh` pasa en la máquina del autor.
3. Etiquetar `v6.9.0-rc.1` como **pre-lanzamiento** (no «release» estable), adjuntando el ZIP y su SHA-256.
4. Activar GitHub Pages solo para el simulador si se desea; recordar que la página del simulador usa una guía y ejemplos que **no** están en el firmware.
5. Abrir un issue «Validación en ESP32 físico» con la lista de `docs/Checklist_pruebas_fisicas.md`.

## 4. Pendiente antes de publicar
* Auditoría independiente y autorización explícita del usuario.
* Confirmar los textos de las licencias de terceros.
* Decidir si el repositorio público incluirá `tests/hostino/vendor/` (copia de fuentes de Arduino-ESP32, LGPL) o se documentará cómo obtenerla.
