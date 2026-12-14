"""Real-browser checks, with an ephemeral local server and no app dependencies.

Run: python tests/browser_test.py
Install test tooling only: python -m pip install --target .tools/python playwright
Uses an installed Chrome/Edge, or Playwright Chromium if neither is installed.
"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import json
import os
import re
import sys
import threading
from urllib.parse import urlsplit, parse_qs

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / '.tools' / 'python'))
from playwright.sync_api import expect, sync_playwright


class Handler(SimpleHTTPRequestHandler):
    requests = []

    def send_text(self, text, mime, cache='no-store'):
        body = text.encode('utf-8')
        self.send_response(200)
        self.send_header('Content-Type', f'{mime}; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', cache)
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        # Emulate GitHub project Pages, where the site lives under /PiLab/.
        if self.path.startswith('/PiLab/'):
            self.path = self.path[len('/PiLab'):]
        self.requests.append(self.path)
        if self.path == '/cache-prime.html':
            # Simulate a tab whose old discovery module is cached for a year.
            html = (ROOT / 'index.html').read_text(encoding='utf-8')
            html = re.sub(r'<script type="module" src="[^"]+"></script>', '', html)
            bootstrap = """<script type="module">
              import {createDiscovery} from './src/discovery.js';
              const discovery=createDiscovery({getRecords:()=>[],onContinue(){}});
              discovery.update(3); discovery.open();
            </script>"""
            self.send_text(html.replace('</body>', bootstrap + '</body>'), 'text/html')
            return
        if self.path == '/src/discovery.js':
            source = (ROOT / 'src' / 'discovery.js').read_text(encoding='utf-8')
            legacy = '''<svg class="ratio-diagram" viewBox="0 0 420 150">
              <path d="M74 30H164" class="diagram-diameter"/>
              <path d="M74 89H356.74" class="diagram-circumference"/>
              <path d="M74 79V99M164 79V99M254 79V99M344 79V99M356.74 79V99" class="diagram-ticks"/>
            </svg><details class="measurement-explanation" open>
              <summary>내가 계산한 값은 왜 조금 다를까요?</summary>
              <p>10 ÷ 3.18 ≈ 3.14465</p>
            </details>'''
            source = re.sub(r'<svg class="ratio-diagram"[\s\S]*?</svg>', lambda _: legacy, source)
            self.send_text(source, 'text/javascript', 'public, max-age=31536000')
            return
        super().do_GET()

    def log_message(self, *_):
        pass


server = ThreadingHTTPServer(('127.0.0.1', 0), partial(Handler, directory=str(ROOT)))
threading.Thread(target=server.serve_forever, daemon=True).start()
URL = f'http://127.0.0.1:{server.server_port}/PiLab/'
RESULTS = ROOT / 'test-results'
RESULTS.mkdir(exist_ok=True)
checks = []


def check(condition, description):
    assert condition, description
    checks.append(description)
    print(f'PASS: {description}', flush=True)


def scene_point(page, x, y):
    return page.locator('#experiment-svg').evaluate(
        '(svg, p) => { const a = new DOMPoint(p[0],p[1]).matrixTransform(svg.getScreenCTM()); return {x:a.x,y:a.y}; }', [x, y])


def drag_scene(page, start, end):
    a, b = scene_point(page, *start), scene_point(page, *end)
    page.mouse.move(a['x'], a['y'])
    page.mouse.down()
    page.mouse.move(b['x'], b['y'], steps=12)
    page.mouse.up()


def fill_row(page, row, values):
    inputs = page.locator('#observations tr').nth(row).locator('input')
    for index, value in enumerate(values):
        inputs.nth(index).fill(value)


def drag_ruler(page, start, end):
    def point(local):
        return page.locator('#ruler-layer').evaluate('(g,p)=>{const a=new DOMPoint(...p).matrixTransform(g.getScreenCTM());return {x:a.x,y:a.y};}', list(local))
    a, b = point(start), point(end)
    page.mouse.move(a['x'], a['y'])
    page.mouse.down()
    page.mouse.move(b['x'], b['y'], steps=12)
    page.mouse.up()


def place_ruler_on_circle(page, length, touch_session=None):
    # Approach with small errors on both axes; the app must do the final alignment.
    origin = page.locator('#ruler-layer').evaluate('(g)=>{const p=new DOMPoint(0,0).matrixTransform(g.transform.baseVal.consolidate().matrix);return {x:p.x,y:p.y};}')
    delta_x = 500 - length / (2 * 3.141592653589793) * 24 + 3 - origin['x']
    delta_y = 252 + 3 - origin['y']
    if touch_session:
        points = page.locator('#ruler-layer').evaluate('(g,delta)=>[[125,40],[125+delta[0],40+delta[1]]].map(p=>{const q=new DOMPoint(...p).matrixTransform(g.getScreenCTM());return {x:q.x,y:q.y};})', [delta_x, delta_y])
        touch_session.send('Input.dispatchTouchEvent', {'type':'touchStart', 'touchPoints':[points[0]]})
        touch_session.send('Input.dispatchTouchEvent', {'type':'touchMove', 'touchPoints':[points[1]]})
        touch_session.send('Input.dispatchTouchEvent', {'type':'touchEnd', 'touchPoints':[]})
    else:
        drag_ruler(page, (125,40), (125+delta_x,40+delta_y))


try:
    with sync_playwright() as playwright:
        candidates = [os.environ.get('PILAB_BROWSER', ''), r'C:\Program Files\Google\Chrome\Application\chrome.exe', r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe']
        executable = next((path for path in candidates if path and Path(path).exists()), None)
        browser = playwright.chromium.launch(headless=True, executable_path=executable)
        context = browser.new_context(viewport={'width': 1440, 'height': 900}, device_scale_factor=1)
        cached = context.new_page()
        cached.goto(URL + 'cache-prime.html')
        cached.locator('#reveal-rule').click()
        check(cached.locator('path.diagram-diameter').count() == 1 and cached.locator('.measurement-explanation').count() == 1, 'Cache fixture runs the previous diagram and explanation markup')
        check(cached.locator('path.diagram-diameter').evaluate('(p)=>getComputedStyle(p).stroke !== "none"') and cached.locator('path.diagram-circumference').evaluate('(p)=>getComputedStyle(p).stroke !== "none"'), 'Older cached path diagrams still have visible strokes with the updated stylesheet')
        check(cached.locator('.measurement-explanation').is_hidden(), 'Removed explanation stays hidden even if an older cached script creates it')
        cached.screenshot(path=str(RESULTS / 'cache-compatibility.png'), full_page=True)
        old_requests = Handler.requests.count('/src/discovery.js')
        cached.goto(URL)
        cached.wait_for_selector('#observations tr')
        for row, values in enumerate([['10','3.18','3.14'],['20','6.37','3.14'],['30','9.55','3.14']]):
            fill_row(cached, row, values)
        cached.locator('#open-discovery').click()
        cached.locator('#reveal-rule').click()
        check(cached.locator('rect.diagram-diameter').count() == 1 and cached.locator('rect.diagram-circumference').count() == 1, 'Ordinary navigation loads the current rectangles despite the cached old script')
        check(cached.locator('.measurement-explanation').count() == 0 and '내가 계산한 값은 왜' not in cached.locator('#rule-reveal').inner_text(), 'Current discovery creates no removed explanation markup or text')
        cached.evaluate("import('./src/discovery.js')")
        check(Handler.requests.count('/src/discovery.js') == old_requests, 'Regression scenario really retains the old module in the browser HTTP cache')
        requested = [urlsplit(url) for url in Handler.requests]
        resources = {'/styles.css', *('/src/' + name + '.js' for name in ['app','thread','ruler','calculator','notebook','discovery','math','animation'])}
        versions = {parse_qs(url.query)['v'][0] for url in requested if url.path in resources and 'v' in parse_qs(url.query)}
        versioned = {url.path for url in requested if 'v' in parse_qs(url.query)}
        check(resources <= versioned and len(versions) == 1, 'Stylesheet and the complete module graph are requested with one consistent release version')
        cached.screenshot(path=str(RESULTS / 'cache-updated.png'), full_page=True)
        cached.evaluate('localStorage.clear()')
        cached.close()
        page = context.new_page()
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        response = page.goto(URL)
        page.wait_for_selector('#observations tr')
        check(response.status == 200, 'Site loads at a GitHub Pages-style subpath')
        check(page.locator('h1').inner_text() == 'Pi 발견하기', 'Updated activity title is visible')
        check(page.locator('#thread-length').input_value() == '10', 'First experiment starts at 10 cm')
        check(page.locator('#main-action .next-word').inner_text() == '다음', 'Persistent Next button has a clear action label')
        check(page.locator('#observations tr').count() == 3, 'Three empty observations on first load')
        check(page.locator('#observations input').evaluate_all('(items) => items.every(input => input.value === "")'), 'No answers prefilled')
        check('3.14159' not in page.locator('body').inner_text() and '원주율' not in page.locator('body').inner_text(), 'Discovery answer is not visible before explicit reveal')
        check(page.evaluate('document.documentElement.scrollHeight <= innerHeight'), 'Desktop experiment fits one viewport without page scrolling')
        page.screenshot(path=str(RESULTS / 'desktop-initial.png'), full_page=True)
        record_step = page.locator('[data-step="4"]').bounding_box()
        pi_button = page.locator('#open-pi').bounding_box()
        check(pi_button['x'] >= record_step['x'] + record_step['width'] and abs(pi_button['y'] - record_step['y']) < 8, 'Pi button sits beside the recording step')
        page.locator('#open-pi').focus()
        page.keyboard.press('Enter')
        check(page.locator('#pi-dialog').is_visible() and '무리수' in page.locator('#pi-dialog').inner_text(), 'Keyboard opens an elementary explanation of irrational pi')
        pi_digits = page.locator('#pi-digits').inner_text()
        expected_pi = '3.1415926535897932384626433832795028841971693993751058209749445923078164062862089986280348253421170679'
        check(pi_digits == expected_pi + '…' and len(pi_digits.split('.')[1][:-1]) == 100, 'Pi shows exactly the first 100 decimal digits followed by an ellipsis')
        page.screenshot(path=str(RESULTS / 'pi-desktop.png'), full_page=True)
        page.locator('#pi-close').click()
        page.wait_for_function('document.activeElement.id === "open-pi"')
        check(page.locator('#pi-dialog').is_hidden() and '3.14159' not in page.locator('body').inner_text(), 'Closing pi returns focus to its button and hides the number again')
        page.locator('#open-discovery').click()
        check(page.locator('#discovery-pending').is_visible() and page.locator('#rule-reveal').is_hidden(), 'Visible discovery button explains missing observations without revealing the rule')
        page.locator('#discovery-continue').click()

        math_result = page.evaluate('''async () => {
          const m = await import('./src/math.js');
          const failures = [];
          const assert = (condition, label) => { if (!condition) failures.push(label); };
          for (const length of [5, 5.1, 12.7, 18, 29.9, 30]) {
            assert(Math.abs(m.radiusFromLength(length) * 2 * Math.PI / m.PX_PER_CM - length) < 1e-10, 'radius scale');
            for (const t of [0, .001, .1, .25, .5, .75, .99, 1]) {
              const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
              path.setAttribute('d', m.threadArc(length, t));
              assert(Math.abs(path.getTotalLength() / m.PX_PER_CM - length) < .01, `arc length ${length} at ${t}`);
            }
          }
          for (const [expression, expected] of [['2+3*4',14],['(2+3)*4',20],['-4+8/2',0],['.5+.25',.75],['18÷5.7',18/5.7],['1--2',3],['0.1+0.2',.3]]) {
            assert(Math.abs(m.calculate(expression)-expected)<1e-10, expression);
          }
          assert(m.calculate('1e+21/1e+20') === 10, 'chain scientific-notation results');
          const circle = {...m.CIRCLE_CENTER, radius: m.radiusFromLength(10)};
          const ruler = {x:305, y:252, angle:0};
          const ends = m.rulerCircleIntersections(ruler, circle);
          assert(Math.abs(ends[1]-ends[0]-10/Math.PI)<1e-10, 'intersection measurement matches rendered circle');
          assert(m.snapMarkerToCircle(ends[0]+.04, ruler, circle, 5) === ends[0], 'nearby marker attaches to visible line');
          assert(m.snapMarkerToCircle(1, ruler, circle, 5) === 1, 'distant marker never reveals correct endpoint');
          const offCenter = {...ruler, y:272};
          const chord = m.rulerCircleIntersections(offCenter, circle);
          assert(chord[1]-chord[0]<ends[1]-ends[0], 'off-center chord retains real measurement error');
          const aligned = m.snapRulerToCenter({...ruler,y:254},circle,5);
          assert(Math.abs(m.toRulerLocal(circle,aligned).y)<1e-10, 'near-center ruler aligns');
          assert(m.snapRulerToCenter(offCenter,circle,5).y === 272, 'distant ruler does not move itself');
          const nearZero = m.snapRulerToCenter({x:circle.x-circle.radius-3,y:circle.y+3,angle:0},circle,5);
          assert(Math.abs(nearZero.x-(circle.x-circle.radius))<1e-10 && nearZero.y===circle.y, 'nearby ruler snaps both its zero and center line');
          for (const angle of [-180, -90, -45, 0, 45, 90, 180]) {
            for (const x of [-1000, 2000]) {
              const r = m.constrainRuler({x, y: 2000, angle});
              for (const [lx, ly] of [[-18,-37],[m.cmToPx(m.RULER_LENGTH)+58,-37],[-18,50],[m.cmToPx(m.RULER_LENGTH)+58,50]]) {
                const a = angle*Math.PI/180;
                const px = r.x + lx*Math.cos(a)-ly*Math.sin(a);
                const py = r.y + lx*Math.sin(a)+ly*Math.cos(a);
                assert(px>=11.99 && px<=988.01 && py>=13.99 && py<=516.01, 'rotated ruler stays in bounds');
              }
            }
          }
          for (const length of [5, 10, 18, 30]) {
            const circle = {...m.CIRCLE_CENTER, radius:m.radiusFromLength(length)};
            const pose = m.constrainRuler({x:circle.x-circle.radius,y:circle.y,angle:0},{x:230,y:15,width:570,height:480});
            assert(Math.abs(pose.x-(circle.x-circle.radius))<1e-8, 'zero alignment fits visible scene');
            const ends = m.rulerCircleIntersections(pose,circle);
            assert(ends.length === 2 && Math.abs(ends[0])<1e-8, 'zero endpoint tolerates floating-point rounding');
            assert(Math.abs(ends[1]-length/Math.PI)<1e-8, 'right endpoint lies within 10 cm ruler');
          }
          for (const expression of ['', '1/0', '0/0', '2+', '3..2', 'alert(1)', '2(3)', '1e309']) {
            let threw = false; try { m.calculate(expression); } catch { threw = true; }
            assert(threw, 'reject ' + expression);
          }
          assert(m.validObservation('3.14') && m.validObservation('.5'), 'valid decimals');
          for (const value of ['', '0', '-1', 'NaN', 'Infinity', '1,2', '10001']) assert(!m.validObservation(value), 'reject observation '+value);
          return failures;
        }''')
        check(not math_result, f'Mathematics, arc-length conservation, parser and boundary checks: {math_result}')

        accuracy = page.evaluate('''async () => {
          const m = await import('./src/math.js');
          let maxError = 0, maxDisplayError = 0, cases = 0;
          for (let tenths = 50; tenths <= 300; tenths++) {
            const length = tenths / 10;
            const circle = {...m.CIRCLE_CENTER, radius:m.radiusFromLength(length)};
            for (const angle of [-180, -90, -43, 0, 27, 90, 180]) {
              const radians = angle * Math.PI / 180;
              const pose = {x:circle.x-circle.radius*Math.cos(radians), y:circle.y-circle.radius*Math.sin(radians), angle};
              const [a,b] = m.rulerCircleIntersections(pose,circle);
              const measured = Math.abs(b-a);
              maxError = Math.max(maxError,Math.abs(m.calculate(`${length}/${measured}`)-Math.PI));
              maxDisplayError = Math.max(maxDisplayError,Math.abs(length/Number(m.formatMeasurement(measured))-Math.PI));
              cases++;
            }
          }
          return {cases,maxError,maxDisplayError};
        }''')
        check(accuracy['maxError'] < 2e-14 and accuracy['maxDisplayError'] < 1e-6, f'Accuracy across every supported length and seven rotations: {accuracy}')

        drag_scene(page, (170 + 10 * 24, 252), (170 + 24.3 * 24, 252))
        check(page.locator('#thread-length').input_value() == '24.3', 'Mouse drag adjusts thread to decimal centimeters')
        page.locator('#thread-end').focus()
        page.keyboard.press('Home')
        check(page.locator('#thread-length').input_value() == '5', 'Thread keyboard lower boundary is 5 cm')
        page.keyboard.press('End')
        page.keyboard.press('ArrowRight')
        check(page.locator('#thread-length').input_value() == '30', 'Thread keyboard upper boundary is 30 cm')
        page.locator('#thread-length').fill('18')
        page.locator('[data-tool="scissors"]').click()
        check(page.locator('#cut-length-output').inner_text() == '18.0 cm', 'Scissors preserves cut length')
        check(page.locator('#thread-end').is_hidden(), 'Cut thread endpoint cannot be edited')
        page.locator('#main-action').click()
        page.wait_for_timeout(350)
        check(page.locator('#stage-badge').inner_text() == '원을 만드는 중', 'Circle uses an observable bending transition')
        page.wait_for_function('document.querySelector("#stage-badge").textContent === "지름 재기"')
        bounds = page.locator('#thread-path').evaluate('(path)=>({width:path.getBBox().width,height:path.getBBox().height,length:path.getTotalLength()})')
        check(abs(bounds['width'] - 18 / 3.141592653589793 * 24) < .05 and abs(bounds['height'] - bounds['width']) < .05, 'Finished circle has the correct physical diameter and scale')
        check(page.locator('#observations input').evaluate_all('(items)=>items.every(input=>input.value === "")'), 'Cutting and forming a circle never fill the notebook')

        check(page.locator('#ruler-panel').is_visible(), 'Ruler opens automatically after forming the circle')
        circle_box = page.locator('#thread-path').bounding_box()
        ruler_box = page.locator('.ruler-body').bounding_box()
        check(ruler_box['y'] > circle_box['y'] + circle_box['height'], 'Ruler starts below the circle and must be brought into position')
        page.screenshot(path=str(RESULTS / 'ruler-starts-below.png'), full_page=True)
        place_ruler_on_circle(page, 18)
        check(page.locator('#measurement-bubble').is_visible(), 'Live measurement appears next to the ruler')
        check(page.locator('#measurement-output').evaluate('(node)=>parseFloat(getComputedStyle(node).fontSize) >= 24'), 'Live measurement stays at a readable screen size')
        check(page.locator('#marker-a').input_value() == '0', 'Left measuring marker starts at zero')
        drag_ruler(page, (125, 40), (125, 80))
        drag_ruler(page, (125, 40), (125, 2))
        check('0은 맞췄어요' in page.locator('#ruler-guidance').inner_text(), 'Dragging ruler near center retains zero-based alignment')
        drag_ruler(page, (24, -23), (7 * 24, -23))
        check(abs(float(page.locator('#marker-b').input_value()) - 7) < .05, 'Measurement marker can be dragged independently')
        page.locator('#ruler-settings summary').click()
        page.locator('#marker-a').fill('1.25')
        page.locator('#marker-b').fill('6.95')
        check('5.70 cm' in page.locator('#measurement-output').inner_text(), 'Manual marker difference supports measurement error')
        page.locator('#ruler-angle').fill('90')
        check('rotate(90)' in page.locator('#ruler-layer').get_attribute('transform'), 'Ruler rotates from its accessible angle control')
        check(page.locator('#measurement-bubble').evaluate('(node)=>getComputedStyle(node).transform === "none"'), 'Measurement readout stays upright when ruler rotates')
        bubble_box = page.locator('#measurement-bubble').bounding_box()
        canvas_box = page.locator('#canvas-wrap').bounding_box()
        check(bubble_box['x'] >= canvas_box['x'] and bubble_box['x'] + bubble_box['width'] <= canvas_box['x'] + canvas_box['width'] + 1, 'Live measurement stays inside the workbench after rotating')
        page.locator('#ruler-angle').fill('0')
        rotation_handle = page.locator('#ruler-layer [aria-label^="자 회전"]')
        rotation_handle.focus()
        page.keyboard.press('ArrowRight')
        check(page.locator('#ruler-angle').input_value() == '1', 'Ruler rotation has a keyboard alternative')
        page.locator('#marker-b').fill('16')
        check(page.locator('#marker-b').get_attribute('aria-invalid') == 'true', 'Out-of-range measurement is marked invalid')
        page.locator('#marker-b').blur()
        page.locator('#ruler-angle').fill('0')
        # Check the physical rotation handle as well as its keyboard alternative.
        handle_center = rotation_handle.evaluate('(g)=>{const p=new DOMPoint(0,0).matrixTransform(g.getScreenCTM());return {x:p.x,y:p.y};}')
        origin = page.locator('#ruler-layer').evaluate('(g)=>{const p=new DOMPoint(0,0).matrixTransform(g.getScreenCTM());return {x:p.x,y:p.y};}')
        page.mouse.move(handle_center['x'], handle_center['y'])
        page.mouse.down()
        page.mouse.move(origin['x']+140, origin['y']+140, steps=8)
        page.mouse.up()
        check(abs(float(page.locator('#ruler-angle').input_value()) - 45) <= 1, 'Ruler rotation handle responds to pointer dragging')
        page.locator('#ruler-angle').fill('0')
        page.locator('#ruler-settings summary').click()
        page.screenshot(path=str(RESULTS / 'desktop-measuring.png'), full_page=True)

        page.locator('[data-tool="calculator"]').click()
        check(page.locator('#use-measurement').is_disabled(), 'Off-center measurements cannot be inserted as a precise diameter')
        page.keyboard.type('18/5.7')
        page.keyboard.press('Enter')
        check(page.locator('#calculator-result').inner_text().startswith('3.15789'), 'Calculator supports keyboard entry and division')
        page.keyboard.press('Delete')
        page.keyboard.type('8/0')
        page.keyboard.press('Enter')
        check('0으로' in page.locator('#calculator-result').inner_text(), 'Calculator handles division by zero')
        page.locator('[data-key="C"]').click()
        for key in ['7', '+', '2', '=']:
            page.locator(f'[data-key="{key}"]').click()
        check(page.locator('#calculator-result').inner_text() == '9', 'Calculator number and operation buttons work')
        old_box = page.locator('#calculator').bounding_box()
        header = page.locator('#calculator-drag').bounding_box()
        page.mouse.move(header['x']+40, header['y']+20)
        page.mouse.down()
        page.mouse.move(header['x']-80, header['y']+20, steps=8)
        page.mouse.up()
        new_box = page.locator('#calculator').bounding_box()
        check(new_box['x'] < old_box['x'] - 50, 'Floating calculator can be repositioned')
        page.screenshot(path=str(RESULTS / 'desktop-calculator.png'), full_page=True)
        snapshot = '''() => ({path:document.querySelector('#thread-path').getAttribute('d'),
          ruler:document.querySelector('#ruler-layer').getAttribute('transform'),
          measurement:document.querySelector('#measurement-output').textContent,
          calculation:document.querySelector('#calculator-result').textContent,
          stage:document.querySelector('#stage-badge').textContent,
          records:Array.from(document.querySelectorAll('#observations input'), input => input.value)})'''
        before_pi = page.evaluate(snapshot)
        page.locator('#open-pi').click()
        page.keyboard.press('Escape')
        page.wait_for_function('!document.querySelector("#pi-dialog").open && document.activeElement.id === "open-pi"')
        check(page.evaluate(snapshot) == before_pi and page.locator('#calculator').is_visible(), 'Escape closes pi without changing the running experiment, calculator, or saved observations')
        page.locator('#calculator-close').click()
        check(page.locator('#calculator').is_hidden(), 'Calculator closes')
        page.locator('#help-button').click()
        check(page.locator('#help-dialog').is_visible(), 'Usage instructions open accessibly')
        page.keyboard.press('Escape')
        check(page.locator('#help-dialog').is_hidden(), 'Usage instructions close with Escape')

        fill_row(page, 0, ['18', '5.7', '3.16'])
        page.locator('#new-experiment').click()
        check(page.locator('#observations tr').nth(0).locator('input').nth(0).input_value() == '18', 'New experiments preserve previous observations')
        check(page.locator('#stage-badge').inner_text() == '실 뽑기', 'New experiment resets thread and tools')
        fill_row(page, 1, ['24', '7.6', '3.16'])
        fill_row(page, 2, ['30', '9.6', '3.13'])
        check(page.locator('#open-discovery').is_enabled(), 'Three complete observations unlock discovery questions')
        page.locator('#open-discovery').click()
        check(page.locator('#discovery-questions').is_visible(), 'Discovery opens inside the same page')
        check(page.locator('#discovery-records tr').count() == 3 and '3.16' in page.locator('#discovery-records tr').first.inner_text(), 'Discovery compares the student records without replacing them')
        page.screenshot(path=str(RESULTS / 'discovery-comparison.png'), full_page=True)
        check(page.locator('#rule-reveal').is_hidden(), 'Questions do not automatically reveal the rule')
        page.locator('#reflection').fill('원이 커져도 나눈 값이 비슷해요.')
        page.locator('#reveal-rule').click()
        check('3.14159265' in page.locator('#rule-reveal').inner_text(), 'Only explicit reveal displays the mathematical rule')
        check(page.locator('.ratio-diagram').is_visible(), 'Rule explanation illustrates three diameters and a little more')
        page.screenshot(path=str(RESULTS / 'discovery-explanation.png'), full_page=True)
        page.locator('#discovery-close').click()
        page.locator('#observations input').first.fill('-2')
        check(page.locator('#observations input').first.get_attribute('aria-invalid') == 'true', 'Invalid notebook entry is explained without erasing it')
        check(page.locator('#completion-count').inner_text() == '2 / 3', 'Invalid rows do not count as completed experiments')
        page.locator('#observations input').first.fill('18.2')
        page.locator('#add-row').click()
        check(page.locator('#observations tr').count() == 4, 'Observation rows can be added')
        page.locator('.delete-row').last.click()
        check(page.locator('#observations tr').count() == 3, 'Individual observation rows can be deleted')
        page.locator('#clear-observations').click()
        page.locator('#confirm-dialog [value="cancel"]').click()
        check(page.locator('#observations input').first.input_value() == '18.2', 'Cancelling clear preserves observations')
        page.locator('#thread-length').fill('20')
        page.locator('#main-action').click()
        page.locator('#main-action').click()
        page.wait_for_function('document.querySelector("#stage-badge").textContent === "지름 재기"')
        page.locator('#ruler-settings summary').click()
        page.locator('#ruler-snap').uncheck()
        page.locator('#marker-b').fill('6')
        page.locator('[data-tool="calculator"]').click()
        page.keyboard.type('20/6')
        page.keyboard.press('Enter')
        page.locator('[data-tool="reset"]').click()
        page.locator('#confirm-dialog [value="cancel"]').click()
        check(page.locator('#observations input').first.input_value() == '18.2' and page.locator('#calculator').is_visible(), 'Cancelling the experiment reset preserves the notebook and active tools')
        page.locator('[data-tool="reset"]').click()
        page.locator('#confirm-action').click()
        expect(page.locator('#completion-count')).to_have_text('0 / 3')
        check(page.locator('#observations tr').count() == 3 and page.locator('#observations input').evaluate_all('(items)=>items.every(input=>input.value === "")'), 'Experiment reset restores the notebook to three empty rows')
        check(page.locator('#completion-count').inner_text() == '0 / 3' and page.locator('#reflection').input_value() == '' and page.locator('#discovery-records tr').count() == 0, 'Experiment reset clears progress, reflection and comparison records')
        check(page.locator('#thread-length').input_value() == '10' and page.locator('#experiment-number').inner_text() == '01' and page.locator('#circle-center').is_hidden() and page.locator('#thread-end').is_visible(), 'Experiment reset restores the initial thread and experiment number')
        check(page.locator('#ruler-panel').is_hidden() and page.locator('#measurement-output').text_content() == '— cm' and page.locator('#ruler-snap').is_checked() and page.locator('#calculator').is_hidden() and page.locator('#calculator-result').text_content() == '0', 'Experiment reset restores the ruler and calculator')
        fill_row(page, 0, ['18', '5.7', '3.16'])
        page.locator('#clear-observations').click()
        page.locator('#confirm-action').click()
        expect(page.locator('#observations input').first).to_have_value('')
        check(page.locator('#observations input').evaluate_all('(items)=>items.every(input=>input.value === "")'), 'Confirmed clear resets observations to three empty rows')

        # Cancelling a running animation must not bring a stale circle back.
        page.locator('#main-action').click()
        page.locator('#main-action').click()
        page.locator('#new-experiment').click()
        page.wait_for_timeout(2000)
        check(page.locator('#stage-badge').inner_text() == '실 뽑기' and page.locator('#thread-end').is_visible(), 'Starting a new experiment cancels an in-flight bending animation')

        # Reproduce the user's 10 cm / 3.23 cm case with actual pointer input.
        page.locator('#thread-length').fill('10')
        page.locator('#main-action').click()
        page.locator('#main-action').click()
        page.wait_for_function('document.querySelector("#stage-badge").textContent === "지름 재기"')
        check(page.locator('#measurement-output').inner_text() == '— cm', 'Forming a 10 cm circle does not reveal its diameter')
        page.locator('#ruler-hide').click()
        page.locator('[data-tool="calculator"]').click()
        page.locator('#calculator-close').click()
        check(page.locator('#ruler-panel').is_visible() and page.locator('#stage-badge').inner_text() == '지름 재기', 'Closing an unfinished calculator restores the ruler instead of leaving an empty calculation stage')
        place_ruler_on_circle(page, 10)
        zero = page.locator('#ruler-layer').evaluate('(g)=>new DOMPoint(0,0).matrixTransform(g.transform.baseVal.consolidate().matrix).x')
        # Rendered SVG transforms may have less precision than JS geometry.
        check(abs(zero - (500-10/(2*3.141592653589793)*24)) < .001, f'Dragging nearby aligns ruler zero exactly with the circle left edge ({zero:.6f})')
        page.locator('#main-action').click()
        check(page.locator('#calculator').is_hidden() and '먼저' in page.locator('#guide-title').inner_text(), 'Next guides measurement before proceeding to calculation')
        drag_ruler(page, (24,-23), (3.20*24,-23))
        check(page.locator('#ruler-layer .snapped').count() == 2, 'Moving only the right endpoint completes a zero-based measurement')
        check(page.locator('#measurement-output').inner_text() == '3.183099 cm', '10 cm diameter displays six decimal places without pixel-perfect dragging')
        circle_box = page.locator('#thread-path').bounding_box()
        bubble_box = page.locator('#measurement-bubble').bounding_box()
        overlap = max(0, min(circle_box['x']+circle_box['width'],bubble_box['x']+bubble_box['width'])-max(circle_box['x'],bubble_box['x'])) * max(0, min(circle_box['y']+circle_box['height'],bubble_box['y']+bubble_box['height'])-max(circle_box['y'],bubble_box['y']))
        check(overlap == 0, 'Measurement badge does not obscure the measured circle')
        page.locator('#ruler-settings summary').click()
        page.locator('#ruler-snap').uncheck()
        page.locator('#ruler-settings summary').click()
        marker_a = float(page.locator('#marker-a').input_value())
        marker_b = float(page.locator('#marker-b').input_value())
        drag_ruler(page, (marker_b*24,-23), ((marker_a+3.23)*24,-23))
        free_measurement = page.locator('#measurement-output').inner_text()
        check(abs(float(free_measurement.split()[0]) - 3.23) < 2e-5, 'Optional alignment can be disabled to retain free measurement')
        page.locator('#ruler-settings summary').click()
        page.locator('#ruler-snap').check()
        page.locator('#ruler-settings summary').click()
        check(page.locator('#measurement-output').inner_text() == free_measurement, 'Enabling alignment does not silently change existing measurements')
        page.locator('#main-action').click()
        check(page.locator('#calculator').is_hidden() and '초록색' in page.locator('#guide-title').inner_text(), 'Next asks for aligned endpoints before precise calculation')
        marker_b = float(page.locator('#marker-b').input_value())
        drag_ruler(page, (marker_b*24,-23), (marker_b*24+1,-23))
        page.locator('#main-action').click()
        check(page.locator('#calculator').is_visible() and page.locator('#main-action .next-label').inner_text() == '계산하기', 'Next opens the calculator without claiming an unfinished calculation is ready to record')
        page.locator('#main-action').click()
        check(page.locator('#calculator').is_visible() and page.locator('main').get_attribute('data-panel') == 'experiment' and '식을' in page.locator('#calculator-result').inner_text(), 'Next with an empty expression shows a visible explanation and keeps the calculator open')
        page.locator('.calculator-display').focus()
        page.keyboard.type('10/3.23')
        page.keyboard.press('Enter')
        check(page.locator('#calculator-result').inner_text().startswith('3.095975'), 'Original 10 / 3.23 calculation stays mathematically correct')
        page.keyboard.press('Delete')
        page.keyboard.type('10/3.18')
        page.keyboard.press('Enter')
        check(page.locator('#calculator-result').inner_text().startswith('3.14465'), 'Manually entered rounded measurement produces the expected approximate ratio')
        page.keyboard.press('Delete')
        page.keyboard.type('10/')
        page.locator('#use-measurement').click()
        inserted_expression = page.locator('#calculator-result').inner_text()
        check(abs(float(inserted_expression.split('÷')[1])-10/3.141592653589793) < 1e-14 and '=' not in page.locator('#calculator-expression').inner_text(), 'Measured-value button transfers full precision without calculating automatically')
        page.keyboard.press('Enter')
        check(abs(float(page.locator('#calculator-result').inner_text())-3.141592653589793) < 1e-14, '10 cm measurement calculates pi to floating-point precision')
        page.keyboard.press('Delete')
        page.keyboard.type('10/3.18')
        page.locator('#use-measurement').click()
        page.keyboard.press('Enter')
        check(abs(float(page.locator('#calculator-result').inner_text())-3.141592653589793) < 1e-14, 'Measured-value button replaces a rounded operand instead of concatenating it')
        page.screenshot(path=str(RESULTS / 'measurement-10cm.png'), full_page=True)
        page.keyboard.press('Delete')
        page.keyboard.type('1/3')
        page.keyboard.press('Enter')
        page.keyboard.type('*3')
        page.keyboard.press('Enter')
        check(page.locator('#calculator-result').inner_text() == '1', 'Chained calculation preserves unrounded intermediate results')
        page.keyboard.press('Delete')
        page.keyboard.type('10/')
        page.locator('#use-measurement').click()
        check(page.locator('#observations input').evaluate_all('(items)=>items.every(input=>input.value === "")'), 'Alignment never autofills the notebook')
        page.locator('#main-action').click()
        check(page.locator('#calculator').is_visible() and page.locator('#workbench').is_visible(), 'Next records the result while keeping the experiment and calculator visible')
        check(page.locator('#record-reference').count() == 0 and page.locator('#return-experiment').count() == 0, 'The separate recording screen and return navigation are removed')
        check(abs(float(page.locator('#observations tr').first.locator('[data-field="ratio"]').input_value())-3.141592653589793) < 1e-14, 'Next evaluates a complete expression and saves its result directly to the existing table')
        check(page.locator('#notebook').bounding_box()['width'] < page.locator('#workbench').bounding_box()['width'], 'Recording keeps the desktop table in its compact sidebar')
        page.screenshot(path=str(RESULTS / 'desktop-recording.png'), full_page=True)
        check(page.locator('#main-action .next-label').inner_text() == '새로운 실험', 'After recording, the next experiment is offered on the same workbench')
        page.locator('#ruler-hide').click()
        page.locator('#calculator-close').click()
        check(page.locator('#ruler-panel').is_visible(), 'Closing a completed calculator also preserves a useful measurement view')
        check(page.locator('#main-action').evaluate('(button)=>button===document.activeElement'), 'Closing the calculator returns keyboard focus to the visible Next button')
        page.locator('#main-action').click()
        check(page.locator('#workbench').is_visible() and page.locator('#observations tr').first.locator('[data-field="ratio"]').input_value() != '', 'Continuing after closing tools keeps the experiment visible and preserves the recorded result')
        check(page.locator('#thread-length').input_value() == '10', 'Next begins another 10 cm experiment while preserving records')
        page.locator('[data-tool="calculator"]').click()
        check(page.locator('#use-measurement').is_disabled() and page.locator('#calculator-result').inner_text() == '0', 'A new experiment clears the prior measurement and calculation')
        page.locator('#calculator-close').click()

        # Keyboard input must be able to both reach and leave a snapped endpoint.
        page.locator('#thread-length').fill('30')
        page.locator('#main-action').click()
        page.locator('#main-action').click()
        page.wait_for_function('document.querySelector("#stage-badge").textContent === "지름 재기"')
        ruler_body = page.locator('#ruler-layer [aria-label^="자 몸통"]')
        ruler_body.focus()
        page.keyboard.press('Shift+ArrowRight')
        for _ in range(7):
            page.keyboard.press('Shift+ArrowUp')
        check('0은 맞췄어요' in page.locator('#ruler-guidance').inner_text(), 'Keyboard movement also snaps the ruler from below onto the center and zero point')
        end_marker = page.locator('#ruler-layer [aria-label="두 번째 측정 표시"]')
        end_marker.focus()
        for _ in range(8):
            page.keyboard.press('Shift+ArrowRight')
        for _ in range(5):
            page.keyboard.press('ArrowRight')
        check(page.locator('#ruler-layer .snapped').count() == 2, 'Keyboard measurement reaches the 30 cm circle endpoint precisely')
        for _ in range(8):
            page.keyboard.press('ArrowLeft')
        check(abs(float(page.locator('#marker-b').input_value())-8.7) < 1e-7, 'Keyboard measurement can leave a snapped endpoint')
        for _ in range(8):
            page.keyboard.press('ArrowRight')
        page.locator('#main-action').click()
        page.keyboard.type('30/')
        page.locator('#use-measurement').click()
        page.keyboard.press('Enter')
        check(abs(float(page.locator('#calculator-result').inner_text())-3.141592653589793) < 1e-14, 'Largest circle also transfers and calculates its actual precise measurement')
        page.locator('#calculator-close').click()

        recording_context = browser.new_context(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
        recording = recording_context.new_page()
        recording.on('pageerror', lambda error: errors.append(str(error)))
        recording.goto(URL)
        recording.locator('#main-action').click()
        recording.locator('#record-circumference-button').click()
        record_inputs = recording.locator('#observations tr').first.locator('input')
        check(record_inputs.nth(0).input_value() == '10' and record_inputs.nth(1).input_value() == '' and record_inputs.nth(2).input_value() == '', 'Circumference button records only the chosen value')
        recording.locator('#record-circumference-button').click()
        check(recording.locator('#observations tr').count() == 3 and recording.locator('#observations tr').nth(1).locator('input').first.input_value() == '', 'Repeated recording updates the same experiment without creating duplicate rows')
        recording.locator('#main-action').click()
        recording.wait_for_function('document.querySelector("#stage-badge").textContent === "지름 재기"')
        check(recording.locator('#record-measurement').is_hidden(), 'Diameter recording is unavailable before an actual measurement')
        place_ruler_on_circle(recording, 10)
        check(recording.locator('#measurement-output').inner_text() == '— cm', 'Placing the ruler alone does not automatically measure the diameter')
        drag_ruler(recording, (24,-23), (3.2*24,-23))
        recording.locator('#record-measurement').click()
        check(abs(float(record_inputs.nth(1).input_value())-10/3.141592653589793) < 1e-14 and record_inputs.nth(2).input_value() == '', 'Diameter button preserves the full measured precision and leaves the result empty')
        check(recording.locator('#record-measurement').inner_text() == '기록됨 ✓', 'Recording feedback is visible beside the measured value')
        recording.screenshot(path=str(RESULTS / 'record-diameter-button.png'), full_page=True)
        recording.locator('#main-action').click()
        recording.locator('#use-circumference').click()
        recording.locator('[data-key="÷"]').click()
        recording.locator('#use-measurement').click()
        recording.locator('[data-key="="]').click()
        check(abs(float(recording.locator('#calculator-result').inner_text())-3.141592653589793) < 1e-14, 'Both calculator operands can be inserted using buttons without retyping')
        check(record_inputs.nth(2).input_value() == '', 'Calculating does not save a result until the user chooses to record it')
        recording.locator('#record-calculation').click()
        check(recording.locator('#workbench').is_visible() and recording.locator('#calculator').is_visible() and recording.locator('#completion-count').inner_text() == '1 / 3', 'Recording a calculator result updates the sidebar without leaving the experiment')
        check(recording.locator('#record-calculation').evaluate('(button)=>button===document.activeElement'), 'Recording a result keeps keyboard focus on the chosen button')
        check(abs(float(record_inputs.nth(2).input_value())-3.141592653589793) < 1e-14, 'Result recording preserves precision')
        recording.locator('#record-calculation').click()
        check(recording.locator('#completion-count').inner_text() == '1 / 3', 'Repeated result recording does not count as a new experiment')
        record_inputs.nth(1).fill('3.18')
        check(recording.locator('#record-measurement').inner_text() == '기록에 넣기', 'Manual edits remain possible and update recording feedback')
        recording.locator('#record-measurement').click()
        check(abs(float(record_inputs.nth(1).input_value())-10/3.141592653589793) < 1e-14, 'A chosen measurement can be restored to the same edited row')
        recording.screenshot(path=str(RESULTS / 'recorded-experiment.png'), full_page=True)
        recording.locator('#open-discovery').click()
        recording.locator('#discovery-continue').click()
        check(recording.locator('#workbench').is_visible() and recording.locator('main').get_attribute('data-panel') == 'experiment', 'Continuing an incomplete discovery returns to the experiment without a recording screen')
        recording.locator('#new-experiment').click()
        recording.locator('#thread-length').fill('20')
        recording.locator('#main-action').click()
        recording.locator('#record-circumference-button').click()
        check(recording.locator('#observations tr').nth(1).locator('input').first.input_value() == '20' and record_inputs.nth(0).input_value() == '10', 'The next experiment records into a new row and preserves the previous one')
        recording.locator('#new-experiment').click()
        recording.locator('#thread-length').fill('25')
        recording.locator('#main-action').click()
        recording.locator('#record-circumference-button').click()
        check(recording.locator('#observations tr').nth(1).locator('input').first.input_value() == '20' and recording.locator('#observations tr').nth(2).locator('input').first.input_value() == '25', 'Starting another experiment also preserves an incomplete previous row')
        check(recording.evaluate("localStorage.getItem('pilab.notebook.v1') === null"), 'Experiments never write to the legacy notebook store')
        fresh = recording_context.new_page()
        fresh.goto(URL)
        check(fresh.locator('#observations input').first.input_value() == '' and recording.locator('#observations input').first.input_value() == '10', 'Opening another page starts a separate session without changing the first page')
        fresh.close()
        recording.locator('#reflection').evaluate('(field) => { field.value = "Session reflection"; field.dispatchEvent(new Event("input")); }')
        recording.evaluate("localStorage.setItem('pilab.notebook.v1', JSON.stringify({rows: [{circumference: '30', diameter: '10', ratio: '3'}], reflection: 'Legacy reflection'}))")
        recording.reload()
        check(recording.locator('#observations tr').count() == 3 and recording.locator('#observations input').evaluate_all('(items)=>items.every(input=>input.value === "")') and recording.locator('#reflection').input_value() == '', 'Reload starts with an empty notebook and reflection even when legacy records exist')
        check(recording.evaluate("localStorage.getItem('pilab.notebook.v1') === null") and recording.locator('#experiment-number').inner_text() == '01' and recording.locator('#thread-length').input_value() == '10', 'Reload removes the legacy store and restores the initial experiment')
        recording_context.close()

        mobile = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=1, is_mobile=True, has_touch=True, reduced_motion='reduce')
        phone = mobile.new_page()
        phone.on('pageerror', lambda error: errors.append(str(error)))
        phone.goto(URL)
        phone.wait_for_selector('#observations tr', state='attached')
        check(phone.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'Mobile layout has no page-level horizontal overflow')
        check(phone.evaluate('document.documentElement.scrollHeight <= innerHeight'), 'Mobile experiment fits one viewport')
        phone.screenshot(path=str(RESULTS / 'mobile-initial.png'), full_page=True)
        phone.locator('#open-pi-mobile').tap()
        check(phone.locator('#pi-dialog').is_visible() and phone.locator('#pi-digits').inner_text() == expected_pi + '…', 'Mobile pi button opens the same complete number using touch')
        phone.screenshot(path=str(RESULTS / 'pi-mobile.png'), full_page=True)
        phone.locator('#pi-close').tap()
        check(phone.locator('#workbench').is_visible() and phone.locator('#notebook').is_hidden(), 'Closing pi on mobile keeps the experiment tab selected')
        phone.locator('#thread-length').fill('5')
        phone.locator('#main-action').click()
        phone.locator('#main-action').click()
        phone.wait_for_function('document.querySelector("#stage-badge").textContent === "지름 재기"')
        check(phone.locator('#circle-center').is_visible(), 'Minimum-length experiment works with reduced motion on mobile')
        check(phone.locator('#measurement-bubble').is_visible(), 'Measurement readout is visible on mobile')
        # Measure the smallest circle with touch, including a small overshoot.
        cdp = mobile.new_cdp_session(phone)
        place_ruler_on_circle(phone, 5, cdp)
        check('0은 맞췄어요' in phone.locator('#ruler-guidance').inner_text(), 'Touch drag brings the ruler up from below and snaps it into place')
        touch_points = phone.locator('#ruler-layer').evaluate('(g)=>[24,1.65*24].map(x=>{const p=new DOMPoint(x,-23).matrixTransform(g.getScreenCTM());return {x:p.x,y:p.y};})')
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [touch_points[0]]})
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [touch_points[1]]})
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
        check(phone.locator('#ruler-layer .snapped').count() == 2, 'Touch measurement snaps precisely on the smallest circle')
        phone.locator('[data-tool="calculator"]').click()
        phone.keyboard.type('5/')
        phone.locator('#use-measurement').click()
        phone.keyboard.press('Enter')
        check(abs(float(phone.locator('#calculator-result').inner_text())-3.141592653589793) < 1e-14, 'Mobile touch measurement transfers its unrounded value')
        calc_box = phone.locator('#calculator').bounding_box()
        canvas_box = phone.locator('#canvas-wrap').bounding_box()
        check(calc_box['x'] >= canvas_box['x'] and calc_box['x'] + calc_box['width'] <= canvas_box['x'] + canvas_box['width'] + 1, 'Floating calculator stays inside narrow workbench')
        check(calc_box['y'] + calc_box['height'] <= canvas_box['y'] + canvas_box['height'] + 1, 'All calculator buttons fit vertically in the workbench')
        phone.evaluate('window.scrollTo(0, 0)')
        phone.screenshot(path=str(RESULTS / 'mobile-calculator.png'), full_page=True)
        phone.locator('#calculator-close').click()
        phone.locator('#main-action').click()
        check(phone.locator('#workbench').is_visible() and phone.locator('#notebook').is_hidden(), 'Next records on mobile without automatically opening the notebook tab')
        check(abs(float(phone.locator('#observations tr').first.locator('[data-field="ratio"]').input_value())-3.141592653589793) < 1e-14, 'Mobile Next saves the result even while the optional table is hidden')
        phone.locator('[data-tool="calculator"]').click()
        phone.locator('#record-calculation').click()
        check(phone.locator('#calculator').is_visible() and phone.locator('#workbench').is_visible() and phone.locator('#notebook').is_hidden(), 'The mobile result-recording button also leaves the calculator and experiment in place')
        phone.screenshot(path=str(RESULTS / 'mobile-recording.png'), full_page=True)
        phone.locator('#notebook-tab').click()
        check(phone.locator('#observations').is_visible() and phone.locator('#workbench').is_hidden(), 'Mobile notebook tab switches panels in place')
        fill_row(phone, 0, ['18', '5.7', '3.16'])
        check(phone.locator('#mobile-count').inner_text() == '1', 'Mobile tab shows completed observation count')
        phone.locator('#new-experiment').click()
        check(phone.locator('#workbench').is_visible(), 'New experiment returns directly to the experiment tab')
        phone.get_by_role('button', name='실험 초기화').tap()
        phone.locator('#confirm-action').tap()
        expect(phone.locator('#mobile-count')).to_have_text('0')
        check(phone.locator('#thread-length').input_value() == '10', 'Touch reset clears the mobile notebook count and restores the thread')
        # Real touch events through Chromium, with the fitted SVG coordinate map.
        phone.locator('#experiment-svg').scroll_into_view_if_needed()
        phone.evaluate("window.cancelledDrags = 0; document.querySelector('#thread-end').addEventListener('pointercancel', () => window.cancelledDrags++)")
        a = scene_point(phone, 170 + 10 * 24, 252)
        b = scene_point(phone, 170 + 22 * 24, 252)
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': a['x'], 'y': a['y']}]})
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': b['x'], 'y': b['y']}]})
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
        check(phone.locator('#thread-length').count() == 1 and phone.evaluate('window.cancelledDrags === 0'), 'Browser gestures do not cancel a mobile measurement drag')
        check(abs(float(phone.locator('#thread-length').input_value()) - 22) < .2, 'Touch drag uses the fitted scene scale on mobile')
        for width in [320, 768, 1024]:
            responsive = browser.new_page(viewport={'width': width, 'height': 1000})
            responsive.goto(URL)
            responsive.wait_for_selector('#observations tr', state='attached')
            check(responsive.evaluate('document.documentElement.scrollWidth <= innerWidth'), f'No horizontal page overflow at {width}px')
            check(responsive.evaluate('document.documentElement.scrollHeight <= innerHeight'), f'One-page layout at {width}px')
            if width == 768:
                responsive.screenshot(path=str(RESULTS / 'tablet-initial.png'), full_page=True)
            responsive.locator('[data-open-pi]:visible').click()
            check(responsive.locator('#pi-dialog').evaluate('(dialog)=>dialog.scrollWidth <= dialog.clientWidth && dialog.getBoundingClientRect().right <= innerWidth') and responsive.locator('#pi-digits').evaluate('(p)=>p.scrollWidth <= p.clientWidth'), f'Pi explanation and all digits wrap without horizontal scrolling at {width}px')
            if width == 320:
                responsive.screenshot(path=str(RESULTS / 'pi-small-mobile.png'), full_page=True)
            responsive.locator('#pi-close').click()
            responsive.close()
        check(not errors, f'No browser runtime errors: {errors}')
        browser.close()
finally:
    server.shutdown()
    server.server_close()
    (RESULTS / 'summary.json').write_text(json.dumps({'passed': len(checks), 'checks': checks, 'accuracy': locals().get('accuracy')}, ensure_ascii=False, indent=2), encoding='utf-8')

print(f'Completed {len(checks)} checks. Screenshots: {RESULTS}', flush=True)
