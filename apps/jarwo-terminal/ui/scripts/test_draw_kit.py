#!/usr/bin/env python3
"""Desain → Kanvas, the agent's design kit and the precision tools, in Chromium
with Buddy's CSP: style directions, icons, charts, stand-ins and layered paint,
the review score, a copy for a variation, the reference board, the presentation;
then by hand: the new Inspector sections, export of a layer, rulers and guides,
layout grids, padding handles, the colour picker, the presentation export.
Needs vite: npx vite --host 127.0.0.1 --port 5199 --strictPort"""
import argparse
import base64
from playwright.sync_api import sync_playwright
from test_draw_canvas import CSP, GUARD, SETUP

PNG = "data:image/png;base64," + base64.b64encode(base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFElEQVR4nGP8z8DAwMDAwMDAAAANBAEB1bq2rQAAAABJRU5ErkJggg==")).decode()
HOME = ('<Col name="Home" fill="$bg" gap="16" pad="0 20 20 20"><StatusBar color="$ink"/>'
        '<Row name="Head" w="fill" align="center" justify="space-between"><Text style="title" color="$ink">Hello</Text><Icon name="bell" size="22" color="$ink"/></Row>'
        '<Frame name="Card" w="fill" h="180" radius="22" smooth="0.6" fill="$accent2" fills="noise 10% overlay; radial at 85 10 #ffffff55 #ffffff00 screen" clip="true"><Rect name="Photo" x="200" y="20" w="120" h="140" radius="16" art="portrait 2"/></Frame>'
        '<Chart type="donut" data="40 35 25" colors="$accent $accent2 $muted" size="140" value="Rp 2 jt" label="Okt"/>'
        '<Col name="Spaced" w="fill" gap="10" pad="16" radius="16" fill="$surface" layoutGrid="columns 4 12 16"><Text style="body" color="$ink">A row</Text><Text style="meta" color="$muted">Meta</Text></Col>'
        '</Col>')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:5199")
    parser.add_argument("--shots", default="")
    args = parser.parse_args()
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page(viewport={"width": 1600, "height": 1000})
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        shot = lambda name: args.shots and page.screenshot(path=f"{args.shots}/{name}.png")
        page.goto(args.url.rstrip("/") + "/tests/canvas.html")
        page.wait_for_function("window.canvasTestModules")
        page.evaluate(GUARD, CSP)
        page.evaluate(SETUP)
        ask = lambda tool, a: page.evaluate("([t, a]) => window.ask(t, a)", [tool, a])

        # Directions, then a screen from the kit.
        listed = ask("kanvas_gaya", {})["text"]
        assert "editorial" in listed and "fintech" in listed and "swiss" in listed, listed
        assert "Lora" in ask("kanvas_gaya", {"arah": "editorial"})["text"]
        ask("kanvas_referensi", {"desain": "kit"})  # a new design asks for references first
        r = ask("kanvas_tulis", {"desain": "kit", "ops": [{"op": "tokens", "direction": "editorial"}, {"op": "screen", "name": "Home", "w": 390, "h": 844, "markup": HOME}]})
        assert "error" not in r, r
        page.wait_for_function("!document.querySelector('.dw-unbuilt') && !document.querySelector('.dw-cursor')", timeout=30000)
        markup = ask("kanvas_baca", {"desain": "kit", "layar": "Home"})["text"]
        assert 'name="Icon bell"' in markup and 'art="portrait 2"' in markup and "fills=" in markup and 'name="Chart donut"' in markup, markup
        print("PASS: a direction fills the tokens; StatusBar, Icon, Chart, art and layered fills become layers")

        rev = ask("kanvas_nilai", {"desain": "kit", "layar": "Home"})["text"]
        assert rev.startswith("# Review of Home") and "Type sizes" in rev and "Spacing on the 4/8 grid" in rev and "Colours from tokens" in rev, rev
        bad = ask("kanvas_tulis", {"desain": "kit", "ops": [{"op": "screen", "name": "Loose", "w": 390, "h": 400, "markup": '<Col pad="13" gap="7" fill="#ffffff"><Text size="31" color="#222222">A</Text><Text size="11" color="#222222">b</Text><Text size="17" color="#222222">c</Text><Text size="21" color="#222222">d</Text><Text size="9" color="#222222">e</Text><Text size="25" color="#222222">f</Text><Text size="14" color="#222222">g</Text><Row name="Tiny" h="24" pad="0 8" fill="#eeeeee"><Text size="12" color="#222222">Go</Text></Row></Col>'}]})
        loose = ask("kanvas_nilai", {"desain": "kit", "layar": "Loose"})["text"]
        # Five fixes are shown at a time (use first); the tap-target one may wait for the next round.
        assert "FIX  Spacing" in loose and "FIX  Colours" in loose and "FIX  Type sizes" in loose and ("Tiny" in loose or "more FIX lines" in loose), loose
        print("PASS: kanvas_nilai passes a tidy screen and names what to fix on a loose one")

        r = ask("kanvas_tulis", {"desain": "kit", "ops": [{"op": "copy", "name": "Home"}]})
        assert "Home · B" in r["text"], r
        none = ask("kanvas_referensi", {"desain": "kit"})
        assert "No reference pictures" in none["text"] and not none.get("images"), none["text"]
        ask("kanvas_tulis", {"desain": "kit", "ops": [{"op": "screen", "name": "Board", "page": "References", "w": 600, "h": 400, "markup": f'<Frame fill="#ffffff"><Image name="Shot" x="20" y="20" w="200" h="150" image="{PNG}"/></Frame>'}]})
        refs = ask("kanvas_referensi", {"desain": "kit"})
        assert refs["images"] == [PNG], refs
        shown = ask("kanvas_ekspor", {"desain": "kit", "format": "presentasi", "tema": "gelap"})
        assert shown["presentation"].count('class="ph"') == 3 and "Board" not in shown["text"] and shown["dark"] and shown["width"] > 900, {k: v for k, v in shown.items() if k != "presentation"}
        print("PASS: a copy for a variation, the reference board's pictures, a presentation page without the board")

        # By hand: the card's Inspector.
        page.locator('.dw-zoom').click()
        page.wait_for_timeout(300)
        page.evaluate("""() => { const e = [...document.querySelectorAll('.dw-world .dw-frame')].find(x => getComputedStyle(x).backgroundImage.includes('svg')); const r = e.getBoundingClientRect(); window.cardAt = [r.x + 20, r.y + 20]; }""")
        x, y = page.evaluate("cardAt")
        page.mouse.click(x, y)
        page.wait_for_function("document.querySelector('.dwp')?.textContent.includes('Layer')")
        for title in ["Layer", "Picture", "Layout grid", "Export"]:
            assert page.locator(".dwp-sec .dwp-h", has_text=title).count() >= 1, title
        print("PASS: the Inspector has Layer, Picture, Layout grid and Export")
        if page.locator('.dwp-sec.off .dwp-h', has_text="Export").count():
            page.locator('.dwp-sec .dwp-h', has_text="Export").click()
        page.locator('.dwp-sec .btn', has_text="Export ").click()
        page.wait_for_function("fixture.backend.written.at(-1)?.name.endsWith('-layers')", timeout=10000)
        f = page.evaluate("fixture.backend.written.at(-1).files[0]")
        assert f["path"].endswith("@2x.png") and f["base64"] and len(f["content"]) > 100, {k: (v[:40] if isinstance(v, str) else v) for k, v in f.items()}
        print("PASS: a layer exports as a PNG at 2x")

        # The colour picker on the fill: hue moves the colour.
        if page.locator('.dwp-sec.off .dwp-h', has_text="Fill").count():
            page.locator('.dwp-sec .dwp-h', has_text="Fill").click()
        page.locator('.dwp-sec', has=page.locator('.dwp-h', has_text="Fill")).locator('.dwc-open').first.click()
        page.wait_for_selector(".dwc")
        if page.locator('.dwc .dwp-tabs button.on', has_text="Tokens").count():
            page.locator('.dwc .dwp-tabs button', has_text="Custom").click()
        hue = page.locator(".dwc-hue").bounding_box()
        before = page.locator(".dwc-line .vin").first.input_value()
        page.mouse.click(hue["x"] + hue["width"] * 0.6, hue["y"] + hue["height"] / 2)
        page.wait_for_timeout(100)
        after = page.locator(".dwc-line .vin").first.input_value()
        assert before != after, (before, after)
        shot("kit-picker")
        page.keyboard.press("Escape")
        assert not page.locator(".dwc").count()
        print("PASS: the colour picker changes the fill by its hue strip, Esc closes it")

        # Rulers and a guide out of them.
        page.locator(".dw-canvas").click(position={"x": 700, "y": 900})
        page.keyboard.press("Shift+R")
        page.wait_for_selector(".dw-ruler-top:not([hidden])")
        top = page.locator(".dw-ruler-top").bounding_box()
        page.mouse.move(top["x"] + 600, top["y"] + 10)
        page.mouse.down()
        page.mouse.move(top["x"] + 600, top["y"] + 300, steps=5)
        page.mouse.up()
        assert page.locator(".dw-guide-y").count() == 1
        g = page.locator(".dw-guide-y").bounding_box()
        page.mouse.move(g["x"] + 300, g["y"])
        page.mouse.down()
        page.mouse.move(g["x"] + 300, top["y"] + 8, steps=5)
        page.mouse.up()
        assert page.locator(".dw-guide-y").count() == 0
        shot("kit-rulers")
        print("PASS: Shift+R shows rulers; a guide is dragged out of one and back to remove it")

        # Layout grid shows; Shift+G hides it.
        assert page.locator(".dw-lgrid i").count() >= 4
        page.keyboard.press("Shift+G")
        page.wait_for_timeout(200)
        assert page.locator(".dw-lgrid").count() == 0
        page.keyboard.press("Shift+G")
        page.wait_for_timeout(200)
        print("PASS: layout grids show on their frame and Shift+G hides them")

        # Padding by hand: drag the top of the selected auto layout.
        page.evaluate("""() => { const e = document.querySelector('.dw-lgrid').parentElement; const r = e.getBoundingClientRect(); window.spacedAt = [r.x + r.width / 2, r.y + r.height / 2]; }""")
        sx, sy = page.evaluate("spacedAt")
        page.mouse.click(sx, sy)
        page.wait_for_selector(".dw-pad", timeout=5000)
        pad = page.locator('.dw-pad[data-pad="0"]').bounding_box()
        page.mouse.move(pad["x"] + pad["width"] / 2, pad["y"] + pad["height"] / 2)
        page.mouse.down()
        page.mouse.move(pad["x"] + pad["width"] / 2, pad["y"] + pad["height"] / 2 + 40, steps=6)
        page.mouse.up()
        markup = ask("kanvas_baca", {"desain": "kit", "layar": "Home"})["text"]
        line = next(l for l in markup.splitlines() if 'name="Spaced"' in l)
        assert 'pad="16 16 16 16"' not in line and 'pad="16"' not in line, line
        print("PASS: dragging a padding handle changes that padding")

        # The presentation from the Export dialog.
        page.locator('.dw-ic[aria-label^="Export"]').click()
        page.locator(".dx-seg button", has_text="Presentation").click()
        page.locator(".dx-foot .btn.pri", has_text="Export").click()
        page.wait_for_function("fixture.backend.presented.length === 2", timeout=10000)
        assert page.evaluate("fixture.backend.presented.map(p => p.dark)") == [False, True]
        print("PASS: the Export dialog makes the presentation, light and dark")
        assert not errors, errors
        browser.close()


if __name__ == "__main__":
    main()
