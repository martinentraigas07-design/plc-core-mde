# Guía del editor HMI (E9.2) — para docentes, estudiantes e integradores

El editor HMI está en la pestaña **Editor HMI** de `scada.html` (simulador y ESP32). No necesita Internet, funciona sin conexión y usa los mismos TAGs que el resto del SCADA. Es una **herramienta universal de diseño**: no trae pantallas de máquinas «de fábrica»; usted dibuja lo que su planta o su proyecto necesite y lo enlaza a TAGs.

## 1. Primeros pasos (5 minutos)
1. Abra **Proyecto ▸ Ejemplos…** y elija «Panel de E/S»: es una pantalla ya hecha con el propio editor, editable.
2. Pulse **Vista previa** (arriba a la derecha): la pantalla se anima con los datos reales del simulador (o del ESP32). Cambie una entrada en el simulador y vea la lámpara.
3. Vuelva a **Diseño**. Arrastre un objeto desde la izquierda, selecciónelo y cambie su color en **Objeto**. Para animarlo, vaya a **Enlaces ▸ Nuevo enlace** y elija una plantilla («Cambiar color según un TAG (sí / no)»); escriba el TAG, por ejemplo `DI0`.
4. Sin PLC conectado: en **Datos** active «Simulación local en Diseño» y mueva los valores de prueba. **Nunca se envían al PLC.**

## 2. Los tres modos
| Modo | Para qué | Qué puede hacer |
|---|---|---|
| **Diseño** | construir | editar todo; simulación local opcional |
| **Vista previa** | probar con datos reales | solo lectura: tocar un interruptor **no** envía nada (avisa); «ir a pantalla» sí navega |
| **Operación** | manejar | envía comandos (VC) y consignas (VS) **solo** con operación remota habilitada y concesión armada con PIN, mediante el comandante del SCADA (confirmación leyendo de vuelta; rechazos con motivo) |

El selector «Modo» de la barra superior y el control segmentado del editor están sincronizados. Al salir de Operación se liberan los comandos mantenidos.

## 3. Dibujo y edición
- **Herramientas**: seleccionar (V), mano (H), rectángulo (R), elipse (E), línea (L), polilínea/tubería (P), polígono, texto (T), imagen (data:image locales).
- **Selección**: clic, Mayús+clic, arrastre en vacío (marco). Doble clic en un texto lo edita en el lugar.
- **Mover / cambiar tamaño / girar** con tiradores; con rotación el tamaño respeta el giro. Flechas = 1 unidad (Mayús = 10).
- **Rejilla e imán** (alterna con los botones): guías magenta de alineación con otros objetos y con el centro. **Alt** desactiva el imán.
- **Agrupar** (Ctrl+G) / desagrupar; **alinear** (izq., centro, der., arriba, medio, abajo), **distribuir**, igualar tamaño, orden Z, voltear, duplicar (Ctrl+D), copiar/cortar/pegar.
- **Capas** (pestaña izquierda): ocultar, bloquear, mover objetos entre capas.
- **Zoom** con rueda / pellizco, **ajustar** a la pantalla, **mano** o botón central para desplazar. **Deshacer / rehacer** (Ctrl+Z / Ctrl+Y) con agrupación de ediciones repetidas (hasta 80 pasos).
- **Varias pantallas**: pestañas arriba del lienzo; «+» agrega, el menú «⋯» renombra, duplica, elimina, marca la pantalla de inicio. Tamaño, fondo y rejilla por pantalla.
- **Táctil**: toque selecciona, arrastre mueve, dos dedos hacen zoom, **pulsación larga** abre el menú contextual. En pantallas angostas los paneles se abren con los botones de la barra.
- **Tema claro/oscuro**: sigue el selector de la barra superior. Los colores de los objetos son **tokens** (`@ok`, `@warn`, `@bad`, `@accent`, `@panel`…) que cambian con el tema; también acepta `#rrggbb`, `rgb()`.

## 4. Enlaces a TAGs (la parte importante)
Un **enlace** conecta una propiedad del objeto con una expresión sobre TAGs. Plantillas listas:
color sí/no · color por rangos · mostrar/ocultar · nivel de relleno · texto dinámico · mover en X / en Y · girar (aguja) · cambiar tamaño · giro continuo · flujo animado · parpadeo · opacidad. «Enlace en blanco» permite elegir cualquier propiedad animable.

Modos de conversión: **directo**, **sí/no** (verdadero/falso → dos valores), **lineal** (entrada → salida, saturada), **escalones** (umbrales) y **enumeración**.

**Expresiones** (un lenguaje propio y seguro, **sin `eval`**): números, `+ - * / % **`, comparaciones, `&& || !`, `si ? a : b`, y las funciones `abs min max clamp round floor ceil sqrt pow sin cos sign map between ok bit fmt if t blink`. Ejemplos: `DI0 && AI0 > 40`, `clamp(AI0/100,0,1)`, `fmt(AI0,1)+" %"`, `bit(VS0,2)`. Un TAG puede consultarse con `.v` (valor), `.q` (calidad), `.ok`, `.stale`, `.raw`, `.text`.

**Calidad del dato (nunca se inventa un cero):**
- *Sin dato / TAG inexistente / calidad mala* → el enlace **no se aplica** y el objeto se marca con **rayado** (inválido).
- *Dato viejo (STALE) o incierto* → se aplica el último valor, el objeto se **atenúa** y muestra un reloj ⏱.
- La lógica es de tres valores: `desconocido && falso` = falso; `desconocido && verdadero` = desconocido.

El campo del TAG tiene selector (lista de TAGs con tipo y unidad) y validación en vivo: «sin dato», «TAG inexistente», errores de sintaxis con el motivo.

## 5. Acciones (solo en Operación)
Por objeto: `vcmd` (alternar, activar, desactivar, **mantener** mientras se pulsa) sobre bits V0..V15; `vset` (escribir una consigna: valor fijo o «pedir al operador»); `goto` (ir a pantalla). Los widgets tienen acción propia: **interruptor** (alterna VC), **deslizador** (escribe VS al **soltar**), **entrada numérica** (pide el valor), **botón** (ejecuta su lista de acciones). Los TAGs críticos piden confirmación; un valor fuera de rango lo rechaza el comandante.

## 6. Componentes personalizados y biblioteca
- **Crear**: seleccione objetos ▸ botón «Crear componente». Cada TAG distinto pasa a ser un **parámetro** (`$tag1`, `$tag2`…); puede añadir parámetros numéricos, de texto, color o booleanos enlazados a propiedades.
- **Usar**: pestaña **Componentes** ▸ insertar; en **Objeto** cada copia elige sus propios TAGs y valores. Editar el componente («Editar») actualiza **todas** las copias. Un componente en uso no se puede eliminar.
- **Bloques de partida genéricos**: Depósito con nivel, Válvula, Motor/ventilador, Luz de alarma, Pulsador mantenido, Tubería con flujo. Son componentes normales: se pueden editar y duplicar.

## 7. TAGs propios
En **Datos ▸ Nuevo TAG…** cree un TAG con nombre (letras, números y `_`), referencia (p. ej. `AI:0`, `VS:3`), tipo, unidad. Se valida contra el simulador/ESP32 (nombre duplicado o referencia inexistente se rechazan) y se **guarda con el proyecto** y se vuelve a registrar al recargar.

## 8. Guardar, exportar, compartir
- Autoguardado en el navegador (clave `plc-core-mde.hmi.project`).
- **Proyecto ▸ Exportar** → `.hmi.json`; **Abrir** carga uno (se **valida y sanea**: un archivo malformado o hostil se rechaza con mensaje, nunca rompe el editor). **Exportar SVG** de la pantalla actual.
- **El proyecto HMI vive en el navegador y en archivos que usted exporta; el firmware aún no lo guarda** (ver limitaciones).

## 9. Atajos
V seleccionar · H mano · R/E/L/P/T herramientas · Ctrl+Z/Y deshacer/rehacer · Ctrl+C/X/V/D · Ctrl+G / Ctrl+Mayús+G · Supr · flechas · Ctrl+A · Ctrl+S exportar · `?` ayuda.

## 10. Ejemplos incluidos (`examples/hmi/`)
Construidos con este editor: **Panel de E/S**, **Depósito, bomba y válvula** (componentes con parámetros, tubería animada, consigna), **Consigna y medición** (aguja, rangos, nivel, texto dinámico, consigna), **Componente propio con parámetros** (un indicador usado 4 veces). Usan solo TAGs que existen en el simulador (DI0–1, DO0–3, AI0, V0–15, VS0–7).

> El editor no es un sistema de seguridad y **PLC-CORE-MDE no es un PLC de seguridad**: no use una pantalla HMI como parada de emergencia ni para funciones de protección de personas.

## Novedades E9.2-B
- **Dentro de un grupo**: doble clic entra al grupo y edita sus hijos (Esc sale). Al salir se descarta la rotación propia del grupo.
- **Selección múltiple girada**: el redimensionado aplica la escala en el marco de la selección; a 45° la escala es uniforme.
- **Tuberías**: los extremos se imantan a puertos de otros objetos (solo geométrico: no valida conexión hidráulica).
- **Alinear/distribuir**, aviso de etiquetas ilegibles, paneles plegables en pantallas pequeñas, **Operación a pantalla completa**, y distintivo de calidad (sin dato / desconectado) en los objetos enlazados.
- Ejemplos nuevos (tanque, portón, cinta, semáforo): animaciones **ilustrativas**; no son simulaciones físicas.
