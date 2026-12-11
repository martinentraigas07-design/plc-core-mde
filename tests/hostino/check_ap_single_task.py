#!/usr/bin/env python3
# E9.1-D R2 (actualizado E10-S2) — invariante de código: SOLO loopTask toca el WiFi y el WebServer.
#   · .ino: server.begin()/server.stop() solo dentro de radioHook(); radioHook solo se pasa a wifiMgrInit(); wifiMgrTick()/wifiMgrInit() solo en wifiSync()/setup();
#           ninguna llamada WiFi.mode/softAP*/begin/disconnect en el .ino; ledTask no llama a wifiMgrTick/wifiCfgSet/radioHook.
#   · plc_wifi.cpp: las operaciones que CAMBIAN el estado de la radio (WiFi.mode/softAP/softAPdisconnect/begin/disconnect/setAutoReconnect) solo
#           aparecen en apOn/staOff/startAttempt/wifiMgrTick; los handlers (wifiCfgSet, wifiStatusJson) solo leen o guardan configuración.
import re, sys, os
fw = os.environ.get("FW_DIR") or os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "firmware")
def strip(t):
    t = re.sub(r"/\*.*?\*/", "", t, flags=re.S); return re.sub(r"//[^\n]*", "", t)
def func_at(code, pos):
    last = None
    for m in re.finditer(r"^(?:static\s+)?(?:inline\s+)?(?:void|bool|int|String|size_t|const\s+char\*|uint\w+)\s+(\w+)\s*\([^;{]*\)\s*\{?\s*$", code[:pos], flags=re.M): last = m.group(1)
    return last
bad = []; checks = 0
ino = strip(open(os.path.join(fw, "PLC_CORE_MDE.ino"), encoding="utf-8").read())
for pat in (r"server\.begin\s*\(", r"server\.stop\s*\("):
    for m in re.finditer(pat, ino):
        checks += 1
        if func_at(ino, m.start()) != "radioHook": bad.append("%s en %s (solo radioHook)" % (m.group(0), func_at(ino, m.start())))
for pat in (r"WiFi\.mode\s*\(", r"WiFi\.softAP(?:disconnect)?\s*\(", r"WiFi\.begin\s*\(", r"WiFi\.disconnect\s*\(", r"WiFi\.reconnect\s*\("):
    for m in re.finditer(pat, ino): checks += 1; bad.append("%s en el .ino (debe vivir en plc_wifi.cpp)" % m.group(0))
for name, allowed in (("wifiMgrTick", {"wifiSync", "setup"}), ("wifiMgrInit", {"setup"}), ("radioHook", {"setup"})):
    for m in re.finditer(r"\b%s\b" % name, ino):
        if re.search(r"(?:void|static void)\s+$", ino[max(0, m.start() - 14):m.start()]): continue          # definición
        f = func_at(ino, m.start()); checks += 1
        if f not in allowed: bad.append("%s usado desde %s" % (name, f))
led = re.search(r"static void ledTask\(void\*\)(.*?)\n}\n", ino, flags=re.S)
if led:
    for n in ("wifiMgrTick", "wifiCfgSet", "radioHook", "server.begin", "server.stop", "WiFi."):
        checks += 1
        if n in led.group(1): bad.append("ledTask usa %s" % n)
wf = strip(open(os.path.join(fw, "plc_wifi.cpp"), encoding="utf-8").read())
mut = r"WiFi\.(?:mode|softAP|softAPdisconnect|begin|disconnect|setAutoReconnect)\s*\("
for m in re.finditer(mut, wf):
    f = func_at(wf, m.start()); checks += 1
    if f not in ("apOn", "staOff", "startAttempt", "wifiMgrTick"): bad.append("%s en %s() de plc_wifi.cpp" % (m.group(0), f))
for fn in ("wifiCfgSet", "wifiMgrInit"):
    mm = re.search(r"\b%s\s*\([^)]*\)\s*\n\{(.*?)\n\}" % fn, wf, flags=re.S); checks += 1
    if not mm: bad.append("no se encontró %s" % fn)
    elif re.search(r"WiFi\.", mm.group(1)): bad.append("%s() toca WiFi.* (debe solo guardar/leer configuración)" % fn)
print("PASS=%d FAIL=%d" % (checks - len(bad), len(bad))); [print("  FALLA:", b) for b in bad]
sys.exit(1 if bad else 0)
