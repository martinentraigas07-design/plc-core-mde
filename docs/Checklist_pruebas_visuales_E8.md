# Checklist de pruebas visuales y funcionales — E8 (tema claro/oscuro)

Marcar en cada página (Inicio, FBD, Ladder, Monitor, Manual, Acerca de) y en cada tema. Las casillas «auto» ya las ejecuta `tests/visual/visual_check.py` en Chrome; el resto es inspección humana (**pendiente de realizar por una persona**, ver Informe §Limitaciones).

## Funcional
- [ ] (auto) Sin preferencia guardada abre en oscuro.
- [ ] (auto) Clic sol/luna alterna al instante; F5 y navegar entre páginas lo conservan.
- [ ] (auto) Con FBD abierto, con Ladder abierto y con el PLC en RUN, cambiar de tema no altera nodos, conexiones, parámetros, programa guardado ni modo.
- [ ] (auto) El `.plc` exportado en claro y en oscuro es idéntico; un `.plc` de E7 importa igual.
- [ ] (auto) `localStorage` bloqueado: el botón sigue cambiando el tema, sin errores.
- [ ] (auto) Sin peticiones externas nuevas; sin errores JS.
- [ ] Tablet y teléfono real: el botón se ve y se toca (≥ 40 × 24 px) y la barra no se rompe.
- [ ] Servidor embebido en un ESP32 real por WiFi AP, sin Internet (**no ejecutado en este entorno**).

## Visual (comparar claro vs. oscuro, ver `docs/capturas_E8/`)
- [ ] Textos legibles; ningún texto «fantasma» sobre fondo claro (auto: contraste ≥ 4.5:1 sobre estilos resueltos).
- [ ] FBD: bloques con borde definido, texto oscuro, conexiones bien visibles, puertos reconocibles; texto auxiliar (#aaa) legible.
- [ ] FBD/Monitor con entradas activas: estado activo distinguible del inactivo sin depender solo del color (borde, texto, símbolo).
- [ ] Ladder: rieles, renglones, contactos NA/NC, bobinas, ramas, timers/contadores, nombres, energizado y selección.
- [ ] Monitor: DI/DO, analógicas, PWM, bits M, timers, contadores, RUN/STOP, diagnóstico, log.
- [ ] Panel flotante del simulador y panel de memoria en ambos temas.
- [ ] Modales, diálogos, formularios, tablas, menús, mensajes de estado, TAGs, configuración del sistema y Modbus RS485 (revisar a mano: no se capturaron todos).
- [ ] Logo: aparece sobre un recuadro oscuro en claro (el JPEG tiene fondo negro).
