#!/usr/bin/env python3
"""E9.1-C — Verifica que los shims de host declaren las funciones de Arduino-ESP32 con la MISMA firma que las cabeceras reales 2.0.17
(vendor/.../_ref/*.h). Método: se extraen las declaraciones `extern "C"` de las cabeceras reales para las funciones que usa el firmware y se
re-declaran DESPUÉS de incluir el shim; en C++ una firma distinta con enlace "C" es un ERROR de compilación (conflicting declaration).
Alcance: HAL (GPIO/ADC/LEDC/tiempo). FreeRTOS/WiFi/SPIFFS/esp_random: cabeceras ESP-IDF NO vendorizadas -> revisión manual [P] (ver Informe_compatibilidad)."""
import re, subprocess, sys, os, tempfile
HERE = os.path.dirname(os.path.abspath(__file__)); REF = os.path.join(HERE, 'vendor/arduino-esp32-2.0.17/_ref')
USED = ['pinMode','digitalWrite','digitalRead','analogRead','analogReadResolution','analogReadMilliVolts','ledcSetup','ledcWrite','ledcAttachPin','ledcDetachPin',
        'millis','micros','delay','delayMicroseconds','initArduino']
decl = {}
for fn in os.listdir(REF):
    if not fn.endswith('.h'): continue
    txt = re.sub(r'/\*.*?\*/', '', open(os.path.join(REF, fn), encoding='utf8', errors='replace').read(), flags=re.S); txt = re.sub(r'//.*', '', txt)
    for m in re.finditer(r'^\s*((?:unsigned\s+)?[A-Za-z_][\w\s\*]*?[\s\*])(\w+)\s*\(([^;{}]*)\)\s*;', txt, re.M):
        ret, name, params = m.group(1).strip(), m.group(2), m.group(3).strip()
        if name in USED and name not in decl and not ret.startswith(('return', 'extern')): decl[name] = (ret, params, fn)
missing = [n for n in USED if n not in decl]
src = ['#include <Arduino.h>', '#include <esp32-hal.h>', 'extern "C" {']
for n in USED:
    if n in decl: src.append(f'{decl[n][0]} {n}({decl[n][1]});   /* real: {decl[n][2]} */')
src.append('}')
d = tempfile.mkdtemp(); f = os.path.join(d, 'sigcheck.cpp'); open(f, 'w').write('\n'.join(src) + '\n')
r = subprocess.run(['g++', '-std=gnu++11', '-fsyntax-only', '-I', os.path.join(HERE, 'include'), '-I', os.path.join(HERE, 'src'),
                    '-I', os.path.join(HERE, 'vendor/arduino-esp32-2.0.17/cores/esp32'), '-DESP32', '-DARDUINO=10819', f], capture_output=True, text=True)
print(f'funciones comprobadas contra cabeceras reales: {len(decl)}/{len(USED)}', '| sin declaración real encontrada:', missing or 'ninguna')
if r.returncode != 0: print(r.stderr[:3000]); print('FIRMAS DISTINTAS: FALLA'); sys.exit(1)
print('FIRMAS COINCIDEN: OK'); sys.exit(1 if missing else 0)
