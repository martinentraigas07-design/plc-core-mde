# Limitaciones y pendientes — E9.2 (editor HMI)

Evidencia: [V] verificado · [P] parcial · [E] estimado · [X] no verificado. Todas las limitaciones de `Limitaciones_y_pendientes_E9_1.md` siguen vigentes.

## Actualización E9.2-B
Resuelto: baterías de tamaño re-basadas (ver `Presupuesto_almacenamiento_E9.md`); edición dentro de grupos y multi-redimensionado girado implementados. Siguen: persistencia HMI en ESP32 (solo propuesta), grupo editado pierde su rotación propia, escalado uniforme a 45°, imán de tuberías solo geométrico, y todo lo [X] de validación en hardware.

## Hallazgo abierto (histórico, E9.2)
- **Presupuesto de tamaño de la web superado**: 4 baterías previas fallan (t_e7_web A11, t_e7_portable A5, t_e8_theme A4, t_e9_part ×3). No se relajaron. Detalle y salidas posibles en `Informe_tecnico_E9_2.md`. [V] (medida en host; la ocupación real de SPIFFS es [X])

## Del editor
1. **Persistencia solo en el navegador y en archivos `.hmi.json`.** El ESP32 no guarda ni sirve proyectos HMI (no se agregó endpoint ni se tocó el firmware). Limpiar los datos del navegador borra el autoguardado: exporte. [V]
2. **Varios objetos girados**: el cambio de tamaño de una selección múltiple ignora la rotación individual (un objeto girado se escala sobre sus ejes sin girar). Un solo objeto, girado o no, sí se redimensiona correctamente. [V]
3. **Sin edición dentro de un grupo** (hay que desagrupar); los componentes sí se editan. [V]
4. **Teléfonos** (390 px): el editor es utilizable pero el lienzo queda pequeño; está pensado para tablet/PC. Probado solo con emulación de Chromium. [P]
5. **Imágenes**: solo `data:image/*;base64` locales (≤ 90 000 caracteres por imagen); sin enlaces externos (offline). [V]
6. **Límites**: 24 pantallas, 600 objetos, 60 componentes, 12 enlaces/objeto, 6 acciones, 128 TAGs de usuario, JSON ≤ 700 000 caracteres, deshacer 80 pasos / 24 MB. [V]
7. **Cuadros de color**: para los colores de enlaces se usan tokens del tema; un `#rrggbb` fijo no cambia con el tema (diseño intencional). 
8. **Simulación local** (pestaña Datos) **no es un simulador de procesos**: son generadores (fijo/senoide/rampa/pulso) por TAG, sin dinámica física. El motor de simulación de procesos queda para otra etapa (solo existe su contrato de diseño). [X]
9. El mutante «lineal con i0==i1 sin guarda explícita» es **equivalente** (otra capa lo cubre); no es una debilidad de la prueba.

## De validación
- [X] Compilación para ESP32, arranque, SPIFFS real (la web ocupa 1 030 KiB; ≈ 76 % de la partición por defecto es **estimación**), heap, rendimiento del navegador del cliente contra el servidor de un hilo del ESP32 (sirve ~37 archivos: la primera carga será lenta; sin medir).
- [X] Safari/iOS, Firefox, Edge, pantallas táctiles reales, lectores de pantalla (se cuidaron roles/`aria-label`/foco, pero **no** se probó con tecnologías asistivas).
- [X] cppcheck, `-m32`, Arduino CLI (entorno).

## Pendientes (no autorizados en esta etapa)
- Almacenar el proyecto HMI en el ESP32 (endpoint con validación de tamaño y escritura atómica) — requiere tocar firmware y volver a validar.
- Motor de simulación de procesos (E9.x), alarmas y tendencias (E9.3).
- Publicación en GitHub (**no** realizada; a la espera de auditoría).
