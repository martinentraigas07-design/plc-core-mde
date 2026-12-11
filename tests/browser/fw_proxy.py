"""fw_proxy.py — Servidor HTTP real (127.0.0.1) que reenvía cada petición al FIRMWARE REAL compilado en host (tests/hostino/fwserver.cpp).
Así un Chromium REAL ejercita las páginas servidas por el firmware (SPIFFS con firmware/data, autenticación, cookies, /api/v1, WiFi, proyecto SCADA).
NO es un ESP32 ni un Raspberry Pi: el reloj, los GPIO/ADC/LEDC y el WiFi son simulaciones de host. SOLO PRUEBAS."""
import os, subprocess, threading, http.server, socketserver, shutil, tempfile, json, time, gzip
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
BIN = os.environ.get('FWSERVER_BIN', '/tmp/hb/plainfirmware/fwserver')
class FwProc:
    def __init__(self, program=None):
        self.dir = tempfile.mkdtemp(prefix='fwsrv_'); self.lock = threading.Lock(); self.run = True
        for f in os.listdir(os.path.join(ROOT, 'firmware', 'data')): shutil.copy(os.path.join(ROOT, 'firmware', 'data', f), os.path.join(self.dir, f))
        if program is not None:
            with open(os.path.join(self.dir, 'program.json'), 'w') as f: f.write(program)
        self.p = subprocess.Popen([BIN, self.dir], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, bufsize=0)
        assert self.line() == b'READY', 'fwserver no arrancó'
        self.last = time.time()
        threading.Thread(target=self._ticker, daemon=True).start()
    def line(self):
        b = b''
        while True:
            c = self.p.stdout.read(1)
            if not c: raise RuntimeError('fwserver terminó')
            if c == b'\n': return b
            b += c
    def _read(self, n):
        b = b''
        while len(b) < n:
            c = self.p.stdout.read(n - len(b))
            if not c: raise RuntimeError('fwserver terminó')
            b += c
        return b
    def _ticker(self):
        while self.run:
            time.sleep(0.02)
            try: self.tick()
            except Exception: return
    def tick(self):
        with self.lock:
            now = time.time(); ms = int((now - self.last) * 1000)
            if ms <= 0: return
            self.last = now; self.p.stdin.write(('T %d\n' % min(ms, 400)).encode()); assert self.line() == b'K'
    def cmd(self, text):
        with self.lock: self.p.stdin.write((text + '\n').encode()); r = self.line(); return r
    def raw(self, data):
        with self.lock:
            self.p.stdin.write(('R %d\n' % len(data)).encode() + data)
            h = self.line().split(); st, hl, bl = int(h[1]), int(h[2]), int(h[3])
            return st, self._read(hl).decode('latin1'), self._read(bl)
    def outputs(self):
        with self.lock:
            self.p.stdin.write(b'O\n'); h = self.line().split(); return json.loads(self._read(int(h[3])).decode())
    def close(self):
        self.run = False
        try: self.p.stdin.close(); self.p.terminate()
        except Exception: pass
        shutil.rmtree(self.dir, ignore_errors=True)
def serve(fw):
    class H(http.server.BaseHTTPRequestHandler):
        protocol_version = 'HTTP/1.1'
        def log_message(self, *a): pass
        def _do(self):
            if getattr(self.server, 'drop', False): self.close_connection = True; return      # simula pérdida de enlace: el navegador ve un fallo de red
            n = int(self.headers.get('Content-Length') or 0); body = self.rfile.read(n) if n else b''
            skip = ('host', 'connection', 'content-length', 'accept-encoding')
            hs = ''.join('%s: %s\r\n' % (k, v) for k, v in self.headers.items() if k.lower() not in skip)
            ae = self.headers.get('Accept-Encoding', 'gzip')
            req = ('%s %s HTTP/1.1\r\nHost: plc\r\nAccept-Encoding: %s\r\n%sContent-Length: %d\r\n\r\n' % (self.command, self.path, ae, hs, len(body))).encode('latin1') + body
            st, hd, bd = fw.raw(req)
            self.send_response(st)
            for l in hd.split('\r\n'):
                if ':' in l and l.split(':', 1)[0].lower() not in ('connection', 'content-length', 'transfer-encoding'): self.send_header(l.split(':', 1)[0], l.split(':', 1)[1].strip())
            self.send_header('Content-Length', str(len(bd))); self.end_headers()
            if self.command != 'HEAD': self.wfile.write(bd)
        do_GET = do_POST = do_HEAD = do_PUT = _do
    class S(socketserver.ThreadingTCPServer): daemon_threads = True; allow_reuse_address = True
    srv = S(('127.0.0.1', 0), H); threading.Thread(target=srv.serve_forever, daemon=True).start(); return srv, 'http://127.0.0.1:%d/' % srv.server_address[1]
