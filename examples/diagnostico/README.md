# Ejemplos de reglas de diagnóstico (E9.4)

| Ejemplo | Reglas | Qué demuestra |
|---|---|---|
| `tanque_bomba` | 6 | bomba sin respuesta, nivel que no evoluciona, ciclado excesivo, sensores en conflicto |
| `porton` | 4 | no llega al final de carrera, finales simultáneos, tiempo excesivo |
| `cinta` | 3 | motor sin confirmación, atasco, arranques repetidos |
| `semaforo` | 3 | secuencia incompleta, verdes simultáneos, etapa demasiado larga |
| `comunicaciones` | 3 | calidad de datos, TAGs inválidos, enlace intermitente |

Cada `<nombre>.json` es importable desde «Diagnóstico y TAGs → Importar». `<nombre>.tags.json` lista los TAGs que el ejemplo espera: créelos (o renómbrelos en las reglas) antes de importar; si faltan, las reglas quedan en «información insuficiente», no fallan. Son ilustrativos y no suponen qué es IN1/OUT1.
