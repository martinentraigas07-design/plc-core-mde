# Limitaciones y pendientes — E9.3
- **Firmware:** PENDIENTE DE COMPILACIÓN Y VALIDACIÓN EN ESP32 FÍSICO (Arduino IDE 1.8.19, core ESP32 2.0.x). Nunca se compiló para el chip.
- **Adquisición:** únicamente del navegador con la página abierta. Sin adquisición autónoma en el PLC (futuro posible: búfer circular en RAM del ESP32 con marcas de tiempo relativas; no implementado ni prometido).
- **Reconocimiento:** local al navegador; no se propaga al PLC ni a otros clientes. El PIN 0000 no es seguridad; la operación remota sigue deshabilitada por defecto.
- **Reloj:** hora del navegador, origen «browser».
- **IndexedDB:** sujeto a cuota/purga del navegador; modo privado puede limitar o impedirlo (el sistema avisa y usa memoria). Safari/Firefox no probados [X].
- **Cuota agotada real:** simulada con un backend que falla; no se agotó una cuota real [X].
- **Rendimiento en móviles / jornadas largas (días):** no medido [X].
- **Widgets:** la tendencia HMI toma TAGs por nombre separados por coma; no hay selector gráfico. La barra de alarmas recorta etiquetas largas en cajas pequeñas.
- **Pendiente futuro (no E9.3):** persistencia de proyectos HMI en el PLC (E9.5), medición real de SPIFFS, exportación XLSX, notificaciones sonoras opcionales.
