# Checklist E9.6 (6.9.0-rc.1)

Marcar con [x] lo verificado **en computadora**. Lo marcado «ESP32» **no** está hecho: requiere el equipo físico.

## A. Producto (host)
- [x] Proyecto integral: abrir (vista previa y confirmación), cargar sin ejecutar, ejecutar aparte, exportar, cambios sin guardar
- [x] Abrir NO envía escrituras ni órdenes al PLC
- [x] Reloj virtual: pausa, paso 10 ms, 0,1×–100×, velocidad efectiva informada
- [x] Ids persistentes de TAGs y migración v1→v2
- [x] Editor visual de modelos: crear, validar, vista previa aislada, aplicar, JSON avanzado
- [x] 8 páginas, panel flotante, 1440/1366/1024/768/390 px, claro/oscuro, sin desbordes
- [x] Guía de primer uso (9 pasos) y galería de 5 ejemplos
- [x] Cada ejemplo: operación normal, falla simulada, diagnóstico sin ver la falla, recuperación, 1×/10×/100×, captura claro y oscuro
- [x] Rendimiento medido y documentado (equipo y límites)
- [x] Almacenamiento: particiones y reservas sin modificar; informe
- [x] Manual integral (28 temas) web y PDF en español
- [x] README, CHANGELOG, VERSION, licencias, avisos de terceros, SECURITY, `.gitignore`
- [ ] `run_all.sh` y `verify_clean` desde el ZIP definitivo (ver `verify_clean_E9_6.log` entregado junto al ZIP)

## B. Antes de usar un ESP32 con alumnos
- [ ] ESP32 — renombrar `firmware/` a `PLC_CORE_MDE/`, compilar con Arduino IDE 1.8.19 + esp32 2.0.17 + ArduinoJson 6.x y **anotar** bytes del sketch y de variables globales
- [ ] ESP32 — cargar `data/` a SPIFFS y comprobar que la web abre
- [ ] ESP32 — **cambiar** `SCADA_PIN` (`0000`) y `AP_PASS` (`12345678`)
- [ ] ESP32 — medir RAM libre, tiempo de scan, tiempos de guardado/lectura de proyectos y SPIFFS cerca de lleno
- [ ] ESP32 — comprobar que los comandos remotos siguen **deshabilitados** salvo decisión expresa
- [ ] ESP32 — repetir `Checklist_pruebas_fisicas.md`

## C. Publicación (no hecha)
- [ ] Auditoría independiente y autorización del usuario
- [ ] Confirmar textos de licencias de terceros
- [ ] Publicar según `Preparacion_GitHub_E9_6.md`
