#!/usr/bin/env python3
"""Desain → Kanvas, references (mockups kanvas-referensi*.png), in Chromium with
Buddy's CSP: a pasted picture becomes a layer, Ctrl+Shift+F marks it, the label
and the References row show, the Inspector's Reference section; the agent may
not change a reference and must write a brief first; kanvas_referensi in its
order (marked, references/ folder, library by tags, the bank's licensed
pictures, Jarwo's examples, bank links); jev_putuskan off, unsure and sure; the
library's bank with Paste screenshot; exports leave references out.
Needs vite: npx vite --host 127.0.0.1 --port 5199 --strictPort"""
import argparse
from playwright.sync_api import sync_playwright
from test_draw_canvas import CSP, GUARD, SETUP

PASTE = """async ([x, y, w, h, color]) => {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); g.fillStyle = color; g.fillRect(0, 0, w, h);
  const blob = await new Promise(r => c.toBlob(r, 'image/png'));
  const dt = new DataTransfer(); dt.items.add(new File([blob], 'Dribbble shot.png', { type: 'image/png' }));
  const at = document.elementFromPoint(x, y);
  at.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: x, clientY: y }));
  document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true }));
}"""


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

        # A new design's first screen waits for kanvas_referensi.
        r = ask("kanvas_tulis", {"desain": "skipped", "ops": [{"op": "screen", "name": "A", "markup": "<Col/>"}]})
        assert "call kanvas_referensi first" in r.get("error", ""), r
        print("PASS: a new design's first screen is refused until kanvas_referensi was called")

        # A design that does not exist yet: kanvas_referensi makes it, so its first screen still needs a brief.
        first = ask("kanvas_referensi", {"desain": "fresh", "produk": "dashboard", "platform": "web"})
        assert first["images"], first
        saved = page.evaluate("(() => { const d = fixture.backend.drawStore.get('fresh'); return d && [!!d.needsBrief, (d.refThumbs || []).length]; })()")
        assert saved and saved[0] and saved[1] == len(first["images"]), saved
        r = ask("kanvas_tulis", {"desain": "fresh", "ops": [{"op": "screen", "name": "A", "markup": "<Col/>"}]})
        assert "write op brief first" in r.get("error", ""), r
        print("PASS: a new design keeps its reference pictures and asks for a brief before its first screen")

        # Nothing of the owner's: the bank's licensed pictures for a dashboard, links for laundry, Jarwo's examples last.
        r = ask("kanvas_tulis", {"desain": "refs", "ops": [{"op": "tokens", "tokens": {"bg": "#ffffff"}}]})
        assert "error" not in r, r
        dash = ask("kanvas_referensi", {"desain": "refs", "produk": "dashboard", "platform": "web", "mood": "minimal"})
        assert len(dash["images"]) >= 2 and "shadcn/ui dashboard" in dash["text"] and "MIT" in dash["text"] and "op brief" in dash["text"], dash["text"]
        laundry = ask("kanvas_referensi", {"desain": "refs", "produk": "services", "platform": "phone"})
        assert "No reference pictures" in laundry["text"] and "dribbble.com/shots/23331697" in laundry["text"] and not laundry.get("images"), laundry["text"]
        vague = ask("kanvas_referensi", {"desain": "refs", "produk": "laundry"})
        assert 'product "laundry"' in vague["text"] and "Pass produk" in vague["text"], vague["text"]
        # Pictures came from outside the design: a brief first.
        r = ask("kanvas_tulis", {"desain": "refs", "ops": [{"op": "screen", "name": "Home", "markup": "<Col/>"}]})
        assert "write op brief first" in r.get("error", ""), r
        print("PASS: kanvas_referensi falls back to bank pictures (MIT, credited), then no pictures (the bar in words) with bank links; unknown tags are named; a brief is required")

        # The owner's library wins over the bank.
        page.evaluate("""() => { fixture.backend.library.push({ id: 'ref1', name: 'Clean & Fold', tags: { product: ['services'], platform: ['phone'] }, source: 'owner', image: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFElEQVR4nGP8z8DAwMDAwMDAAAANBAEB1bq2rQAAAABJRU5ErkJggg==' }); }""")
        mine = ask("kanvas_referensi", {"desain": "refs", "produk": "services", "platform": "phone"})
        assert mine["images"][0].startswith("data:image/png;base64,iVBORw0KGgoAAAANSUhEUg") and "Clean & Fold: 0.80" in mine["text"] and "the owner's library" in mine["text"], mine["text"]
        tagged = ask("kanvas_referensi", {"desain": "refs", "beri_tag": [{"id": "ref1", "mood": "friendly", "style": "soft"}]})
        assert "ref1: mood: friendly; style: soft" in tagged["text"] and page.evaluate("fixture.backend.library[0].suggested.mood[0]") == "friendly", tagged
        print("PASS: the owner's library is picked by tag score before the bank; the agent's tags are kept as suggestions")

        # Jev: off for the design, then on: unsure is ignored, sure is told.
        off = ask("jev_putuskan", {"desain": "refs", "pertanyaan": "Which product?", "pilihan": ["services", "shopping"]})
        assert "Jev is off" in off.get("error", ""), off
        page.evaluate("() => { fixture.backend.jev = { choice: 'services', confidence: 0.42 }; }")
        # The owner switches it on in the Inspector's Design section of "refs" (nothing selected).
        page.locator(".dw-dd-face").click()
        page.locator(".dw-menu-list > button", has_text="refs").click()
        page.wait_for_timeout(500)
        page.wait_for_timeout(5200)
        page.mouse.click(1000, 900)
        page.keyboard.press("Escape")
        jev_box = page.locator(".dwp-chk", has_text="Use Jev decisions").locator("input")
        page.wait_for_function("!document.querySelector('.dwp-chk.dim')", timeout=8000)
        jev_box.check()
        page.wait_for_function("fixture.backend.drawStore.get('refs')?.useJev === true", timeout=5000)
        unsure = ask("jev_putuskan", {"desain": "refs", "pertanyaan": "Which product?", "pilihan": {"services": "a service done for you", "shopping": "buying goods"}, "konteks": "aplikasi laundry kiloan"})
        assert "Ignored" in unsure["text"], unsure
        page.evaluate("() => { fixture.backend.jev = { choice: 'services', confidence: 0.9 }; }")
        sure = ask("jev_putuskan", {"desain": "refs", "pertanyaan": "Which product?", "pilihan": ["services", "shopping"]})
        assert "Jev: services (confidence 0.90)" in sure["text"] and page.evaluate("fixture.backend.jevAsked.at(-1).choices.shopping") == "shopping", sure
        print("PASS: jev_putuskan is refused when the design has it off; an unsure answer is ignored; a sure one is told")

        # Any tool call on a design is shown over the canvas, with a way there.
        ask("kanvas_baca", {"desain": "elsewhere"})
        page.wait_for_selector(".dw-notice:not([hidden])", timeout=5000)
        line = page.locator(".dw-notice").inner_text()
        assert "is reading the design" in line and "elsewhere" in line and "Open" in line, line
        print("PASS: every canvas tool call shows who is doing what on which design, with Open")

        # By hand: a screen, then a picture pasted over empty canvas becomes its own frame.
        r = ask("kanvas_tulis", {"desain": "refs", "ops": [{"op": "brief", "from": [{"ref": "Clean & Fold", "take": "the airy density"}], "own": "a weight dial"}, {"op": "concept", "pick": "A"}, {"op": "screen", "name": "Home", "w": 390, "h": 600, "markup": '<Col fill="#ffffff" pad="24" gap="12"><Text size="20" color="#111111">Home</Text></Col>'}]})
        assert "error" not in r, r
        page.wait_for_function("!document.querySelector('.dw-unbuilt') && !document.querySelector('.dw-cursor')", timeout=30000)
        assert page.locator(".dw-brief").count() == 1 and "a weight dial" in page.locator(".dw-brief").inner_text()
        page.mouse.click(1000, 850)
        page.evaluate(PASTE, [1000, 850, 600, 400, "#0f2a20"])
        page.wait_for_function("fixture.backend.drawStore.get('refs')?.screens.some(s => s.name === 'Dribbble shot' && s.image)", timeout=10000)
        print("PASS: the brief shows as a note beside the screens; a pasted picture lands as its own frame")

        # Ctrl+Shift+F marks it: the label, the References row, the Inspector section.
        page.keyboard.press("Control+Shift+F")
        page.wait_for_selector(".dw-ref-tag")
        assert page.locator(".dws-refs").count() == 1
        assert page.locator(".dwp-ref-on input").is_checked()
        page.locator(".dwp-ref-note").fill("Take the palette only")
        page.locator(".dwp-ref-note").blur()
        page.wait_for_function("fixture.backend.drawStore.get('refs')?.screens.find(s => s.name === 'Dribbble shot')?.refNote === 'Take the palette only'", timeout=5000)
        shot("refs-marked")
        print("PASS: Ctrl+Shift+F marks the picture: amber label, References row in Layers, the Inspector switch and note")

        # The agent sees it first, with the note, and cannot change it.
        marked = ask("kanvas_referensi", {"desain": "refs"})
        assert "1 marked" in marked["text"] and "Take the palette only" in marked["text"] and marked["images"][0].startswith("data:image/"), marked["text"]
        shot_id = page.evaluate("fixture.backend.drawStore.get('refs').screens.find(s => s.name === 'Dribbble shot').id")
        r = ask("kanvas_tulis", {"desain": "refs", "ops": [{"op": "set", "id": shot_id, "props": {"opacity": "0.5"}}]})
        assert "reference the owner marked" in r.get("error", ""), r
        nil = ask("kanvas_nilai", {"desain": "refs", "layar": "Dribbble shot"})
        assert "not part of the design" in nil.get("error", ""), nil
        shown = ask("kanvas_ekspor", {"desain": "refs", "format": "presentasi"})
        assert "Dribbble shot" not in shown["text"] and shown["presentation"].count('class="ph"') == 1, shown["text"]
        print("PASS: marked first with the owner's note; the agent cannot change it; review and presentation leave it out")

        # Save to the library from the Inspector.
        page.locator(".dwp-lib-on input").check()
        page.wait_for_function("fixture.backend.library.length === 2", timeout=10000)
        page.wait_for_selector(".dwp-tags")
        print("PASS: Save to library keeps the picture on this PC and shows its tags")

        # The right-click menu unmarks it.
        page.keyboard.press("Escape")
        page.mouse.click(1000, 900)
        page.keyboard.press("Control+0")
        page.wait_for_timeout(400)
        box = page.evaluate("""() => { const e = document.querySelector('.dw-ref-ring'); const r = e.getBoundingClientRect(); return [r.x + 20, r.y + 20]; }""")
        page.mouse.click(box[0], box[1], button="right")
        page.wait_for_selector(".dw-ctx")
        assert page.locator(".dw-ctx button", has_text="Unmark reference").count() == 1
        page.locator(".dw-ctx button", has_text="Unmark reference").click()
        page.wait_for_function("!document.querySelector('.dw-ref-tag')")
        print("PASS: right-click offers Unmark reference")

        # The library: the bank with pictures and links; a screenshot pasted for a link goes to the library with its tags.
        page.mouse.click(1000, 900)
        page.keyboard.press("Escape")
        page.locator(".dwp .btn", has_text="Library").click()
        page.wait_for_selector(".dl")
        page.locator(".dl-f", has_text="Reference bank").click()
        assert page.locator(".dl-tiles img").count() >= 9
        scroll = page.evaluate("""() => { const t = document.querySelector('.dl-tiles'); const dl = document.querySelector('.dl').getBoundingClientRect(); const r = t.getBoundingClientRect(); return { fits: r.bottom <= dl.bottom + 1, more: t.scrollHeight > t.clientHeight, wide: t.scrollWidth > t.clientWidth }; }""")
        assert scroll["fits"] and scroll["more"] and not scroll["wide"], scroll
        box = page.locator(".dl-tiles").bounding_box()
        page.mouse.move(box["x"] + 100, box["y"] + 100)
        page.mouse.wheel(0, 400)
        page.wait_for_function("document.querySelector('.dl-tiles').scrollTop > 0")
        link = page.locator(".dl-linktile", has_text="Swiftwash laundry booking")
        link.locator("button", has_text="Open").click()
        page.wait_for_function("fixture.backend.opened.at(-1)?.includes('23331697')")
        link.locator("button", has_text="Paste screenshot").click()
        page.evaluate(PASTE, [800, 500, 300, 600, "#e9e4da"])
        page.wait_for_function("fixture.backend.library.some(x => x.name === 'Swiftwash laundry booking' && x.tags.product[0] === 'services' && x.note.includes('23331697'))", timeout=10000)
        shot("refs-bank")
        assert not page.evaluate("fixture.backend.drawStore.get('refs').screens.some(s => s.name === 'Dribbble shot' && s.id !== '%s')" % shot_id)
        print("PASS: the bank shows licensed pictures and links; Open goes to the browser; Paste screenshot saves to the library with the link's tags")
        # A library picture: viewed full size, then dragged onto the canvas as a reference.
        page.locator(".dl-f", has_text="Yours").click()
        page.locator(".dl-tile", has_text="Clean & Fold").dblclick()
        page.wait_for_selector(".dl-lightbox img")
        page.keyboard.press("Escape")
        assert page.locator(".dl-lightbox").count() == 0 and page.locator(".dl").count() == 1
        before = page.evaluate("fixture.backend.drawStore.get('refs').screens.length")
        page.evaluate("""() => {
          const tile = [...document.querySelectorAll('.dl-tile')].find(t => t.textContent.includes('Clean & Fold'));
          const dt = new DataTransfer();
          tile.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
          const canvas = document.querySelector('.dw-canvas'); const r = canvas.getBoundingClientRect();
          const at = { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.right - 120, clientY: r.top + 120 };
          canvas.dispatchEvent(new DragEvent('dragover', at));
          canvas.dispatchEvent(new DragEvent('drop', at));
          tile.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: dt }));
        }""")
        page.wait_for_function("fixture.backend.drawStore.get('refs').screens.length > %d" % before, timeout=10000)
        added = page.evaluate("(() => { const d = fixture.backend.drawStore.get('refs'); const s = d.screens.at(-1); return [s.name, !!s.ref, s.lib, !!s.image]; })()")
        assert added == ["Clean & Fold", True, "ref1", True], added
        assert page.locator(".dl").count() == 0, "the library closes after the drop"
        print("PASS: a library picture opens full size (Esc closes) and drags onto the canvas as a marked reference")

        # The design menu has no sideways scroll.
        page.keyboard.press("Escape")
        page.locator(".dw-dd-face").click()
        page.wait_for_selector(".dw-menu-list")
        over = page.evaluate("(() => { const m = document.querySelector('.dw-menu-list'); return m.scrollWidth - m.clientWidth; })()")
        assert over <= 0, over
        print("PASS: the library list scrolls with the wheel inside its dialog; the design menu has no sideways scroll")
        # Right-click a design in the menu: confirm, then it is gone.
        names = page.evaluate("[...fixture.backend.drawStore.keys()]")
        assert "refs" in names, names
        page.locator(".dw-menu-list > button", has_text="refs").click(button="right")
        page.locator(".dw-menu-ask button.danger").click()
        page.wait_for_function("!fixture.backend.drawStore.has('refs')", timeout=5000)
        print("PASS: right-click on a design in the menu deletes it after a confirm")
        assert not errors, errors
        browser.close()


if __name__ == "__main__":
    main()
