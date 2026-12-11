"""Headless smoke test: python3 tests/smoke.py  (needs `pip install playwright` + chromium).
Serves the repo, loads the page, checks for console errors, then drives the mouse fallback."""
import http.server, threading, sys, functools, time
from playwright.sync_api import sync_playwright

PORT = 8765
handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory='.')
handler.log_message = lambda *a: None
srv = http.server.ThreadingHTTPServer(('127.0.0.1', PORT), handler)
threading.Thread(target=srv.serve_forever, daemon=True).start()
fake_cam = '--fake' in sys.argv
errors = []
with sync_playwright() as p:
    args = ['--autoplay-policy=no-user-gesture-required']
    if fake_cam:
        args += ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream']
    b = p.chromium.launch(args=args)
    ctx = b.new_context(viewport={'width': 1280, 'height': 720}, permissions=['camera'] if fake_cam else [])
    page = ctx.new_page()
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(f'http://127.0.0.1:{PORT}/index.html')
    page.wait_for_timeout(500)
    assert not errors, errors
    print('load: no console errors')
    page.click('#startBtn')
    page.wait_for_timeout(8000 if fake_cam else 1500)
    print('status:', page.inner_text('#status') or '(empty)')
    print('tracker loaded:', page.evaluate('!!window.airStrings.tracker.landmarker'), page.evaluate('window.airStrings.tracker.delegate'))
    # Draw two strings with the mouse, then sweep across them.
    for y, x2 in ((300, 900), (450, 600), (200, 1100), (550, 1000)):
        page.mouse.move(200, y); page.mouse.down(); page.mouse.move(x2, y + 60, steps=8); page.mouse.up()
    print('strings:', page.evaluate('window.airStrings.store.strings.length'))
    page.mouse.move(500, 150)
    for y in range(150, 620, 20):  # slow sweep so every frame sees the finger move
        page.mouse.move(500, y)
        page.wait_for_timeout(16)
    page.wait_for_timeout(100)
    plucked = page.evaluate('window.airStrings.store.strings.filter(s => s.pluckAt > 0 && s.amp > 0).length')
    print('plucked strings:', plucked, 'audio:', page.evaluate('window.airStrings.audio.ctx && window.airStrings.audio.ctx.state'))
    page.screenshot(path='docs/screenshot.png')
    page.keyboard.press('z')
    print('after undo:', page.evaluate('window.airStrings.store.strings.length'))
    page.keyboard.press('c')
    print('after clear:', page.evaluate('window.airStrings.store.strings.length'))
    assert not [e for e in errors if 'getUserMedia' not in e], errors
    print('errors during run:', errors)
    b.close()
