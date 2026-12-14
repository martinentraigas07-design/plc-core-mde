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
        # RC3-S2: el bloque «¿Primera vez?» (#fu-guide/#fu-gallery) se eliminó de forma permanente; la galería se alcanza desde la barra global (#nav-examples)
        assert frame.locator('#fu-guide').count()==0 and page.locator('#nav-examples').is_visible()
        print('PASS seis tarjetas, sin bloque «¿Primera vez?» y galería en la barra global, sin contraseña')
        page.locator('#nav-examples').click()
        frame.locator('#pj-gal .pj-card').first.wait_for(timeout=20000)
        assert frame.locator('#pj-gal .pj-card').count()==6
        print('PASS seis ejemplos desde barra global')
        page.locator('#nav button[data-page="hmi.html"]').click()
        # RC3-S2: dentro del contenedor la barra única del simulador ya trae «Inicio»; el enlace propio de la HMI (#k-home) se oculta para no duplicar barras de navegación.
        #         La ruta de retorno al portal se prueba por la barra del contenedor (que es la que ve el usuario) y se exige que #k-home NO esté visible en el contenedor.
        frame.locator('#k-home').wait_for(state='attached'); assert not frame.locator('#k-home').is_visible()
        # RC3.1: en la HMI hay UNA sola barra; el regreso al portal es por su menú ☰ (la barra del contenedor se funde con la de la HMI)
        assert not page.locator('#bar').is_visible(), 'RC3.1: la barra del contenedor debe ocultarse en la HMI (barra única)'
        frame.locator('#k-menu').click(); frame.locator('#k-menupop button', has_text='Inicio').first.click()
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
