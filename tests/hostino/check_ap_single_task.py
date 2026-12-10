#!/usr/bin/env python3
# E9.1-D R2 — invariante de código: apStart()/apStop() solo se invocan desde wifiSync() y setup() (ambos en loopTask);
# NUNCA desde ledTask ni desde handlers. Además server.begin()/server.stop()/WiFi.softAP*/WiFi.mode solo dentro de apStart/apStop.
import re, sys, os
fw = os.environ.get("FW_DIR") or os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "firmware")
src = open(os.path.join(fw, "PLC_CORE_MDE.ino"), encoding="utf-8").read()
code = re.sub(r"//[^\n]*", "", src); code = re.sub(r"/\*.*?\*/", "", code, flags=re.S)
def func_at(pos):
    last = None
    for m in re.finditer(r"^(?:static\s+)?(?:inline\s+)?(?:void|bool|int|String|uint\w+)\s+(\w+)\s*\([^;{]*\)\s*\{?\s*$", code[:pos], flags=re.M): last = m.group(1)
    return last
bad = []
for name, allowed in (("apStart", {"apStart", "wifiSync", "setup"}), ("apStop", {"apStop", "wifiSync"})):
    for m in re.finditer(r"\b%s\s*\(" % name, code):
        if re.search(r"void\s+$", code[max(0, m.start() - 12):m.start()]): continue      # es la definición
        f = func_at(m.start())
        if f not in allowed: bad.append("%s() llamada desde %s" % (name, f))
for pat in (r"server\.begin\s*\(", r"server\.stop\s*\(", r"WiFi\.softAP(?:disconnect)?\s*\(", r"WiFi\.mode\s*\("):
    for m in re.finditer(pat, code):
        f = func_at(m.start())
        if f not in ("apStart", "apStop"): bad.append("%s en %s" % (m.group(0), f))
n = len(re.findall(r"\bapStart\s*\(|\bapStop\s*\(", code))
print("PASS=%d FAIL=%d" % (0 if bad else 1, len(bad))); [print("  FALLA:", b) for b in bad]
sys.exit(1 if bad else 0)
