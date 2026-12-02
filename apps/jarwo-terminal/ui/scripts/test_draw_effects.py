#!/usr/bin/env python3
"""Desain → Kanvas, the hand-made effects (mockup kanvas-efek-lanjut.png), in
Chromium with Buddy's CSP: an agent writes torn and wrinkled edges, noise,
brushes, a progressive blur and refracting glass; the canvas draws them with
SVG filters; the Inspector shows their fields and changes them.
Needs vite: npx vite --host 127.0.0.1 --port 5199 --strictPort"""
import argparse
from playwright.sync_api import sync_playwright
from test_draw_canvas import CSP, GUARD, SETUP

SCREEN = ('<Frame fill="#e9e3d6">'
          '<Rect name="Paper" x="20" y="20" w="300" h="100" fill="#fbf7ee" texture="torn 22 18"/>'
          '<Rect name="Grain" x="20" y="140" w="120" h="120" radius="16" fill="#2b1d12" noise="duo #f5a341 0.8 55%"/>'
          '<Rect name="Photo" x="160" y="140" w="160" h="200" radius="20" art="portrait 3" blur="progressive 0 14 35% 180"/>'
          '<Line name="Under" x="20" y="300" w="120" stroke="#c4552d" strokeW="6" brush="honky-tonk 3"/>'
          '<Frame name="Behind" x="20" y="360" w="300" h="120" radius="18" fill="#0f2a20" clip="true"><Ellipse x="20" y="10" w="90" h="90" fill="#d4f36b"/>'
          '<Rect name="Glass" x="40" y="30" w="200" h="60" radius="16" fill="#ffffff22" glass="refract 40 frost 6 disperse 0.3 light 45"/></Frame>'
          '</Frame>')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:5199")
    args = parser.parse_args()
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page(viewport={"width": 1600, "height": 1000})
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(args.url.rstrip("/") + "/tests/canvas.html")
        page.wait_for_function("window.canvasTestModules")
        page.evaluate(GUARD, CSP)
        page.evaluate(SETUP)
        ask = lambda tool, a: page.evaluate("([t, a]) => window.ask(t, a)", [tool, a])

        ask("kanvas_referensi", {"desain": "fx"})
        r = ask("kanvas_tulis", {"desain": "fx", "ops": [{"op": "screen", "name": "FX", "w": 340, "h": 500, "markup": SCREEN}]})
        assert "error" not in r, r
        page.wait_for_function("!document.querySelector('.dw-unbuilt') && !document.querySelector('.dw-cursor')", timeout=60000)
        drawn = page.evaluate("""() => Object.fromEntries(['Paper', 'Grain', 'Photo', 'Under', 'Glass'].map(name => {
          const d = fixture.backend.drawStore.get('fx'); let id = '';
          (function walk(list) { for (const n of list) { if (n.name === name) id = n.id; walk(n.children || []); } })(d.screens);
          const e = document.querySelector(`.dw-world [data-id="${id}"]`); const s = getComputedStyle(e);
          return [name, [s.filter.startsWith('url("data:image/svg+xml'), s.backdropFilter.startsWith('url("data:image/svg+xml')]];
        }))""")
        assert drawn["Paper"][0] and drawn["Grain"][0] and drawn["Photo"][0] and drawn["Under"][0] and drawn["Glass"][1], drawn
        print("PASS: torn edges, duo noise, progressive blur, a brushed line and refracting glass are drawn with SVG filters on the canvas")

        look = ask("kanvas_lihat", {"desain": "fx", "layar": "FX"})
        assert look["html"].count("data:image/svg+xml") >= 5, "the page an export or picture is made from carries them too"
        markup = ask("kanvas_baca", {"desain": "fx", "layar": "FX"})["text"]
        assert 'texture="torn 22 18"' in markup and 'brush="honky-tonk 3"' in markup and 'glass="refract 40' in markup, markup
        print("PASS: the screen's page and its markup keep every effect")

        # By hand: the paper's Texture fields, then switched to Wrinkled.
        page.keyboard.press("Control+0")
        page.wait_for_timeout(500)
        box = page.evaluate("""() => { const d = fixture.backend.drawStore.get('fx'); const id = d.screens.at(-1).children.find(n => n.name === 'Paper').id; const r = document.querySelector(`.dw-world [data-id="${id}"]`).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }""")
        page.mouse.click(box[0], box[1])
        page.mouse.click(box[0], box[1])
        page.wait_for_function("document.querySelector('.dwp-name')?.value === 'Paper'", timeout=5000)
        if page.locator('.dwp-sec.off .dwp-h', has_text="Effects").count():
            page.locator('.dwp-sec .dwp-h', has_text="Effects").click()
        effects = page.locator('.dwp-sec', has=page.locator('.dwp-h', has_text="Effects"))
        assert effects.locator(".dwp-seg button.on", has_text="Torn").count() == 1
        effects.locator(".dwp-seg button", has_text="Wrinkled").click()
        page.wait_for_function("""(() => { const d = fixture.backend.drawStore.get('fx'); const p = d.screens.at(-1).children.find(n => n.name === 'Paper'); return p.effects[0].kind === 'wrinkled' && p.effects[0].size === 88; })()""", timeout=5000)
        print("PASS: the Inspector shows Texture with Torn/Wrinkled/Rough and switching it rewrites the edge")
        assert not errors, errors
        browser.close()


if __name__ == "__main__":
    main()
