#!/usr/bin/env python3
"""Regression of public root/subpath entry and shared navigation, no physical auth bypass."""
import functools, http.server, os, pathlib, sys, tempfile, threading
from playwright.sync_api import sync_playwright
root = pathlib.Path(__file__).resolve().parents[2]
with tempfile.TemporaryDirectory() as tmp:
    pathlib.Path(tmp,'plc-core-mde').symlink_to(root, target_is_directory=True)
    srv=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=tmp))
    threading.Thread(target=srv.serve_forever,daemon=True).start()
    base=f'http://127.0.0.1:{srv.server_port}/plc-core-mde/'
    with sync_playwright() as p:
        b=p.chromium.launch(executable_path=os.environ.get('CHROME_PATH','/usr/bin/chromium'),headless=True,args=['--no-sandbox'])
        page=b.new_page(viewport={'width':1366,'height':650})
        errors=[]; page.on('pageerror',lambda e: errors.append(str(e)))
        page.goto(base+'?public=1')
        frame=page.frame_locator('#frame')
        frame.locator('#go-hmi').wait_for(); frame.locator('#go-cfg').wait_for()
        print('PASS portal con dos accesos desde raíz de subdirectorio')
        frame.locator('#go-cfg').click()
        frame.locator('.menu-grid').wait_for()
        assert frame.locator('.menu-grid .menu-btn').count()==6
        assert frame.locator('#fu-gallery').is_visible()
        print('PASS seis tarjetas y galería visible, sin contraseña')
        page.locator('#nav-examples').click()
        frame.locator('#pj-gal .pj-card').first.wait_for(timeout=20000)
        assert frame.locator('#pj-gal .pj-card').count()==6
        print('PASS seis ejemplos desde barra global')
        page.locator('#nav button[data-page="hmi.html"]').click()
        frame.locator('#k-home').wait_for(); frame.locator('#k-home').click()
        frame.locator('#go-hmi').wait_for()
        print('PASS HMI Inicio vuelve al portal')
        assert page.evaluate('!!window.__PLC_SHELL')
        print('PASS runtime único preservado')
        page.close()
        page=b.new_page()
        page.goto(base+'config.html?public=1')
        page.frame_locator('#frame').locator('.menu-grid').wait_for()
        assert not page.locator('#plc-auth-ov').count()
        print('PASS acceso directo Configuración sin autenticación en simulador')
        page.close(); b.close()
    srv.shutdown()
print('PASS 6 FAIL 0')
