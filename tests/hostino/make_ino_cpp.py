#!/usr/bin/env python3
"""Emula el preprocesado del arduino-builder para un .ino de un solo archivo:
   1) antepone #include <Arduino.h>; 2) genera prototipos de las funciones definidas en el .ino (como ctags) y los inserta antes de la
   primera definición; 3) restablece #line. Con --no-protos NO genera prototipos (para comprobar que el sketch no depende de ellos).
uso: make_ino_cpp.py PLC_CORE_MDE.ino salida.cpp [--no-protos]"""
import re, sys
src, out = sys.argv[1], sys.argv[2]
protos = '--no-protos' not in sys.argv
text = open(src, encoding='utf-8').read()
lines = text.split('\n')
# definiciones de función al nivel superior: línea que empieza en columna 0, con '(' y termina en ')' (o '{' aparte)
defre = re.compile(r'^(?!#|//|/\*| |\t|\}|typedef|using|struct|class|enum|namespace|extern|static\s+(const|volatile)?\s*\w+\s*\w+\s*(=|;))([A-Za-z_][\w\s\*&:<>,]*?)\b([A-Za-z_]\w*)\s*\(([^;{}]*)\)\s*(\{.*)?$')
found = []   # (indice de línea, prototipo)
for i, l in enumerate(lines):
    m = defre.match(l)
    if not m: continue
    head = l.strip()
    if head.startswith(('if', 'for', 'while', 'switch', 'return', 'else')): continue
    nxt = lines[i + 1].strip() if i + 1 < len(lines) else ''
    if not (head.endswith('{') or head.endswith(')') and nxt.startswith('{') or '{' in head): continue
    proto = re.sub(r'\s*\{.*$', '', head).strip() + ';'
    if proto.endswith(');') and ' = ' not in proto: found.append((i, proto))
res = ['#include <Arduino.h>']
first = found[0][0] if found else None
for i, l in enumerate(lines):
    if protos and i == first:
        res.append('#line 1 "prototipos_generados"')
        res += [p for _, p in found]
        res.append('#line %d "%s"' % (i + 1, src.split('/')[-1]))
    if i == 0: res.append('#line 1 "%s"' % src.split('/')[-1])
    res.append(l)
open(out, 'w', encoding='utf-8').write('\n'.join(res))
print('prototipos:', len(found) if protos else 0)
