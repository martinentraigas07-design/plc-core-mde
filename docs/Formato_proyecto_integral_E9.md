# Formato de proyecto integral — `plc-core-mde.project`, versión 1 (E9.5-B)

> Documento de **diseño previo a la implementación** (se redactó antes de escribir `js/project/plc_integral.js`) y luego actualizado con lo implementado. Evidencia: [V] verificado en host · [P] por inspección · [E] estimado · [X] no verificado.

## 1. Qué es y qué no es
Un único archivo JSON (extensión sugerida `.mdeproj.json`) que reúne **todo lo que define una aplicación**: programa PLC, TAGs/alias, pantallas HMI y componentes, alarmas, configuración de tendencias, reglas de diagnóstico y —si existe— el **modelo físico de simulación** (E9.5-C). Sirve para llevar un proyecto entre el simulador, el ESP32 y el archivo, y para archivarlo.
**No es** un backup del estado de la planta: **no contiene** valores de entradas/salidas, timers, contadores, estado de comandos, historiales de tendencias ni eventos de alarma.

## 2. Estructura
```json
{
  "format": "plc-core-mde.project",
  "formatVersion": 1,
  "generator": { "name": "PLC-CORE-MDE", "toolVersion": "6.9.0-rc.1" },
  "meta": { "name": "Tanque con bomba", "description": "…" },
  "sections": {
    "plc":    { …archivo plc_project v1 completo… },        // opcional
    "hmi":    { …proyecto HMI (pantallas, componentes, TAGs de usuario, imágenes/SVG)… },   // opcional
    "alarms": { "version": 1, "alarms": [ … ] },            // opcional
    "trends": { "cfg": {…}, "series": [ { "tag", "intervalMs", "deadband", "heartbeatMs" } ] },  // opcional
    "diag":   { "kind": "plc-core-mde.diag.rules", "version": 1, "rules": [ … ] },   // opcional
    "sim":    { "kind": "plc-core-mde.sim.model", "version": 1, … }                    // opcional (E9.5-C)
  },
  "integrity": { "algorithm": "crc32", "covers": "sections", "value": "0a1b2c3d" }
}
```
* **Cada sección conserva su formato propio** (el mismo que ya exportan/importan los editores): el archivo integral solo los agrupa. Por eso los importadores existentes (`.plc`, `.hmi.json`, reglas de diagnóstico, configuración de alarmas, CSV) **siguen funcionando sin cambios** y un archivo integral puede descomponerse en esos archivos.
* **Los TAGs de usuario y sus alias viven en `sections.hmi.tags`** (única fuente de verdad; no se duplican).
* **Determinismo:** claves ordenadas, sin fechas ni identificadores aleatorios ⇒ exportar dos veces el mismo proyecto da el mismo archivo byte a byte [V].
* **`integrity.crc32`** detecta corrupción o edición manual. **No es firma ni protección contra un atacante.**

## 3. Qué se excluye SIEMPRE (por defecto y sin opción de incluirlo)
Contraseñas, PIN de edición, tokens de habilitación/edición, estado de comandos y de «armado», credenciales de WiFi, valores en ejecución (entradas, salidas, memorias, timers, contadores), historiales de tendencias, registro de eventos y reconocimientos de alarmas, sesiones y claves de IndexedDB. Si un archivo importado contiene claves con esos nombres se **ignoran y se avisa** (no se aplican nunca).

## 4. Importación (en este orden; cualquier error = rechazo total, sin cambios)
1. **Tamaño** ≤ 1 MiB (antes de interpretar), UTF-8 válido, sin BOM problemático.
2. **JSON válido**, objeto; se rechazan `__proto__`/`constructor`/`prototype` en cualquier nivel, anidamiento > 40, números no finitos, cadenas > límite.
3. **Identidad/versión:** `format`, `formatVersion` (una versión **mayor** se rechaza con mensaje; una **menor** se **migra** en memoria: hoy solo existe la v1 y se documenta el gancho `migrations[]`).
4. **Cada sección se valida con SU validador existente** sobre una **copia** (HMI `sanitizeProject`, `.plc` `PlcProject.parse`, alarmas `validateDef`, diagnóstico en un motor de **trabajo desechable**, tendencias con un historiador desechable, modelo de simulación con su validador). Lo no reconocido se descarta y se informa.
5. **Coherencia cruzada** (avisos, no rechazos): alarmas/tendencias/diagnóstico que usan TAGs inexistentes; widgets HMI que referencian TAGs ausentes; modelo de simulación que usa señales no declaradas.
6. **Suma de integridad** (si falta: aviso; si no coincide: rechazo o confirmación explícita «importar de todos modos», según la sección).
7. **Vista previa** (`preview`): qué secciones trae, cuántos objetos de cada tipo, qué se descartó, qué avisos hay, qué reemplazaría y **qué no se tocará**.
8. **Aplicación transaccional** solo tras confirmación explícita y **por secciones elegidas**: se guarda el estado previo de cada sección; si alguna falla, se **revierte todo** al estado previo. Nunca se aplica a medias.

## 5. Seguridad
* **Importar NO escribe en el PLC**: no guarda el programa, no envía comandos, no cambia salidas ni consignas (el programa del PLC solo cambia con «Guardar en PLC», paso explícito aparte). El módulo **no tiene acceso** a la API del PLC ni a `fetch`.
* **Sin `eval`/`new Function`** ni ejecución de código del archivo; las expresiones HMI/diagnóstico/modelo se validan y evalúan con el evaluador seguro existente (`HmiExpr`, lista cerrada de funciones, límites de nodos y de pasos).
* **Imágenes/SVG:** las imágenes e iconos del proyecto HMI pasan por el saneador HMI (lista blanca de elementos y atributos; sin `script`, `on*`, `href` externos, `foreignObject`, `style` con `url()`, `data:` no imagen). Lo no permitido se **descarta** (no se «limpia» parcialmente) y se informa.
* **Recursos:** límites por sección y total (pantallas ≤ 24, objetos ≤ 600, reglas ≤ 48, alarmas ≤ 200, series ≤ 64, etc.) para que un archivo hostil no agote la memoria del navegador.
* **PIN 0000 NO es seguridad; `X-PLC-Action` NO es autenticación** (se mantiene lo ya documentado). La importación no depende de ninguno de los dos porque no toca el PLC.

## 6. Compatibilidad
| Archivo | Estado |
|---|---|
| `.plc` (plc_project v1), `.hmi.json`, reglas de diagnóstico, configuración de alarmas de E9.4, CSV | **Siguen aceptándose** por sus importadores originales |
| `.mdeproj.json` de una versión **futura** | Rechazado con mensaje claro |
| `.mdeproj.json` v1 con secciones desconocidas | Se ignoran y se informa |

## 7. Qué se probó y qué no
Ver `Informe_tecnico_E9_5.md` y `resultados_E9_5.log`. Las pruebas son de **host** (Node + Chromium); **ninguna se hizo en ESP32 físico**.

## Anexo E9.5-D — identificadores de TAG en alarmas y tendencias; ejemplos publicados

* Las alarmas (`alarms[].tag`) y las series de tendencias (`trends.series[].tag`) se refieren al **id del TAG** (`T0001`, `T0002`…). El registro asigna esos ids **en el orden de `sections.hmi.tags`** (el primer TAG de la lista es `T0001`). Por eso el orden de esa lista es parte del contrato del archivo: si se reordena, hay que reasignar los ids. El importador comprueba, como **aviso**, que cada id exista en esa numeración (también acepta el nombre). Si el proyecto no trae TAGs de usuario no puede comprobarse y no se avisa.
* `sections.sim` se valida con el validador del motor de procesos (`SimProcess.integralValidator`), que **solo existe en el simulador web**. En el firmware o en una página sin motor, la sección se ignora con el aviso «este navegador no tiene el motor de simulación».
* Ejemplos publicados (generados por `tools/build_integral_examples.js`, reproducibles byte a byte; `--check` falla si el repositorio difiere): `examples/integrales/{tanque,porton,cinta,semaforo,maquina}.mdeproj.json`, junto con el programa de cada uno como `.plc` importable en el editor FBD. Cada archivo trae las seis secciones.
