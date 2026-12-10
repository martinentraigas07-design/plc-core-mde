#!/bin/sh
# Genera el manual integral (HTML autocontenido + PDF) desde docs/manual_integral/Manual_integral_E9_6.md.
# Requiere pandoc, Python con Playwright y Chrome/Chromium (CHROME_PATH). Solo para quien regenere el manual; NO hace falta para usar el simulador.
set -e
cd "$(dirname "$0")/.."
D=docs/manual_integral
pandoc "$D/Manual_integral_E9_6.md" -f markdown -t html5 --standalone --toc --toc-depth=2 --metadata toc-title="Contenido" --css "$D/manual.css" --embed-resources --resource-path="$D" -o "$D/Manual_integral_E9_6.html"
python3 - "$D" <<'PY'
import sys, os
from playwright.sync_api import sync_playwright
D = sys.argv[1]; src = os.path.abspath(D + '/Manual_integral_E9_6.html')
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get('CHROME_PATH', '/usr/bin/google-chrome'), args=['--no-sandbox'])
    pg = b.new_page(); pg.goto('file://' + src); pg.emulate_media(media='print', color_scheme='light')
    pg.pdf(path=D + '/Manual_integral_E9_6.pdf', format='A4', margin={'top': '16mm', 'bottom': '18mm', 'left': '14mm', 'right': '14mm'}, print_background=True, display_header_footer=True,
           header_template='<span></span>', footer_template='<div style="font-size:8px;width:100%;text-align:center">PLC-CORE-MDE · Manual integral 6.9.0-rc.1 · <span class="pageNumber"></span>/<span class="totalPages"></span></div>')
    b.close()
PY
ls -l "$D"/Manual_integral_E9_6.html "$D"/Manual_integral_E9_6.pdf
