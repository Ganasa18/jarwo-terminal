#!/usr/bin/env python3
"""Desain → Kanvas tools with real mouse and keyboard, in Chromium with Buddy's
CSP: shapes, picking several, lining up, snap lines, Alt's distances, group, pen
and its anchors, boolean, comments, gradient and stroke, variants side by side,
the variables table.
Needs vite: npx vite --host 127.0.0.1 --port 5199 --strictPort"""
import argparse
import base64
from playwright.sync_api import sync_playwright
from test_draw_canvas import CSP, GUARD, SETUP

PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFElEQVR4nGP8z8DAwMDAwMDAAAANBAEB1bq2rQAAAABJRU5ErkJggg==")
KIT = [
    {"op": "tokens", "tokens": {"surface": ["#ffffff", "#1c1c22"], "brand": "#3d4bd6"}, "numbers": {"rad": [10, 16]}, "styles": {"judul": {"fontSize": 22, "fontWeight": 700}}},
    {"op": "component", "name": "Kartu", "markup": '<Col name="Kartu" w="300" gap="4" pad="12" radius="$rad" fill="$surface"><Text name="Judul" size="15" weight="600">Judul</Text><Text name="Status" size="12" color="#1f7a50">Dikirim</Text></Col>',
     "properties": [{"name": "Status", "type": "variant", "default": "Dikirim", "variants": {"Dikirim": {}, "Dikemas": {"Status": {"text": "Dikemas", "color": "#946812"}}}}]},
    {"op": "screen", "name": "Papan", "w": 700, "h": 600, "markup": '<Rect name="A" x="40" y="40" w="100" h="80" fill="#d9534f"/><Rect name="B" x="200" y="90" w="100" h="60" fill="#3d8bfd"/><Rect name="C" x="400" y="200" w="80" h="80" fill="#2f9e6e"/><Kartu x="40" y="400"/>'},
]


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
        ask("kanvas_referensi", {"desain": "alat"})  # a new design asks for references first
        r = ask("kanvas_tulis", {"desain": "alat", "ops": KIT})
        assert "error" not in r, r
        page.wait_for_selector(".dw-world .dw-rect")
        page.wait_for_timeout(300)
        page.wait_for_function("!document.querySelector('.dw-unbuilt') && !document.querySelector('.dw-cursor')", timeout=25000)
        page.locator('.dw-zoom').click()
        page.wait_for_timeout(300)

        def center(name):
            b = page.evaluate("""n => { const d = fixtureNode(n); const r = d.getBoundingClientRect(); return {x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height, left: r.x, top: r.y}; }""", name)
            return b
        page.evaluate("""() => { window.fixtureNode = fill => [...document.querySelectorAll('.dw-world .dw-n')].find(e => e.style.background === fill); }""")
        A, B, C = "rgb(217, 83, 79)", "rgb(61, 139, 253)", "rgb(47, 158, 110)"
        pos = lambda fill: page.evaluate("f => { const r = fixtureNode(f).getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]; }", fill)

        # Several picked: Shift+click, then line them up.
        a, b, c = center(A), center(B), center(C)
        page.mouse.click(a["x"], a["y"])
        page.keyboard.down("Shift")
        page.mouse.click(b["x"], b["y"])
        page.mouse.click(c["x"], c["y"])
        page.keyboard.up("Shift")
        page.wait_for_function("document.querySelector('.dwp')?.textContent.includes('3 selected')")
        assert page.locator(".dw-sel").count() == 3
        shot("alat-pilih-banyak")
        page.locator('.dwp-bar button[title="Align top"]').click()
        page.wait_for_timeout(100)
        assert pos(A)[1] == pos(B)[1] == pos(C)[1], (pos(A), pos(B), pos(C))
        page.locator('.dwp-bar button[title="Distribute horizontally"]').click()
        page.wait_for_timeout(100)
        gap1 = pos(B)[0] - pos(A)[0] - pos(A)[2]
        gap2 = pos(C)[0] - pos(B)[0] - pos(B)[2]
        assert abs(gap1 - gap2) <= 2, (gap1, gap2)
        page.keyboard.press("Control+z")
        page.keyboard.press("Control+z")
        page.wait_for_timeout(100)
        print("PASS: Shift+click picks several; line up and share out the space; undo")

        # Box on the screen's empty part, moving several together with a snap line.
        s = center(A)
        page.mouse.click(1000, 900)
        box_at = page.evaluate("(() => { const r = document.querySelector('.dw-world .dw-frame').getBoundingClientRect(); return [r.x + 8, r.y + 8, r.right - 8, r.y + r.height * 0.55]; })()")
        page.mouse.move(box_at[0], box_at[1])
        page.mouse.down()
        page.mouse.move(box_at[2], box_at[3], steps=4)
        page.wait_for_selector(".dw-marquee")
        page.mouse.up()
        page.wait_for_function("document.querySelector('.dwp')?.textContent.includes('selected')")
        assert page.locator(".dw-sel").count() >= 2
        page.mouse.click(1000, 900)
        a, b = center(A), center(B)
        page.mouse.click(b["x"], b["y"])
        before = pos(B)
        page.mouse.move(b["x"], b["y"])
        page.mouse.down()
        # B's top toward A's top: near enough to snap.
        page.mouse.move(b["x"] + 10, a["top"] + b["h"] / 2 + 3, steps=6)
        page.wait_for_selector(".dw-guide")
        shot("alat-garis-bantu")
        page.mouse.up()
        page.wait_for_timeout(100)
        assert pos(B)[1] == pos(A)[1], (pos(B), pos(A), before)
        print("PASS: a box picks what it touches; dragging snaps with a line")

        # Alt shows the distance.
        page.keyboard.down("Alt")
        a = center(A)
        page.mouse.move(a["x"], a["y"])
        page.wait_for_selector(".dw-dist")
        page.keyboard.up("Alt")
        print("PASS: Alt shows the distance to what is under the pointer")

        # Group and ungroup.
        b = center(B)
        page.mouse.click(a["x"], a["y"])
        page.keyboard.down("Shift")
        page.mouse.click(b["x"], b["y"])
        page.keyboard.up("Shift")
        pa, pb = pos(A), pos(B)
        page.keyboard.press("Control+g")
        page.wait_for_function("document.querySelector('.dwp-name')?.value === 'Group'")
        assert pos(A) == pa and pos(B) == pb
        page.keyboard.press("Control+Shift+g")
        page.wait_for_function("document.querySelector('.dwp')?.textContent.includes('2 selected')")
        assert pos(A) == pa
        print("PASS: group and ungroup keep everything in place")

        # Boolean.
        page.locator(".dwp-sec", has_text="selected").locator("select").select_option("union")
        page.wait_for_selector(".dw-world .dw-vector")
        assert page.evaluate("document.querySelector('.dwp-name').value") == "Union"
        page.keyboard.press("Control+z")
        page.wait_for_function("!document.querySelector('.dw-world .dw-vector')")
        print("PASS: boolean makes one vector; undo brings the shapes back")

        # Shapes from the menu.
        page.mouse.click(1000, 900)
        page.locator('.dw-chev[data-tip="Shapes"]').click()
        page.locator(".dw-menu button", has_text="Star").click()
        c = center(C)
        page.mouse.click(c["x"] - 150, c["y"] + 60)
        page.wait_for_selector(".dw-world .dw-star")
        assert "polygon" in page.evaluate("getComputedStyle(document.querySelector('.dw-world .dw-star')).clipPath")
        assert page.locator('.dwp-num input[data-k="sides"]').count() == 1
        assert page.locator('.dw-grp .dw-t[data-tip^="Star"]').count() == 1, "the star stays on the shapes button"
        print("PASS: the shapes menu draws a star, and its points can be set; the star stays on its button")

        # Pencil: a wobbly stroke kept as a few smooth curve points.
        page.keyboard.press("Shift+P")
        page.wait_for_selector('.dw-grp .dw-t.on[data-tip^="Pencil"]')
        sx, sy = c["x"] - 160, c["y"] + 200
        page.mouse.move(sx, sy)
        page.mouse.down()
        import math
        for i in range(1, 80):
            page.mouse.move(sx + i * 3, sy + math.sin(i / 8) * 30 + (i % 2) * 1.5)
        page.mouse.up()
        page.wait_for_function("[...document.querySelectorAll('.dw-world .dw-vector path')].some((p) => (p.getAttribute('d').match(/C/g) || []).length >= 2)")
        segs = page.evaluate("Math.max(...[...document.querySelectorAll('.dw-world .dw-vector path')].map((p) => (p.getAttribute('d').match(/C/g) || []).length))")
        assert 2 <= segs <= 12, segs
        assert page.evaluate("document.querySelector('.dwp-name').value") == "Pencil"
        assert page.locator(".dwp-sec .dwp-h b", has_text="Pencil").count() == 1, "smoothing lives in the Inspector"
        assert page.locator(".dw-menu-field").count() == 0, "the toolbar has no options"
        page.keyboard.press("Control+z")
        print(f"PASS: the pencil keeps a wobbly 80-sample stroke as {segs} smooth curves (Shift+P, on the pen button)")

        # Slice: S, drawn on a screen; dashed with its tag, the Inspector only offers its export.
        page.keyboard.press("s")
        page.mouse.move(c["x"] - 60, c["y"] - 40)
        page.mouse.down()
        page.mouse.move(c["x"] + 40, c["y"] + 30, steps=4)
        page.mouse.up()
        page.wait_for_selector(".dw-world .dw-slice[data-label='Slice · 2x · PNG']")
        assert page.locator(".dwp-sec .dwp-h b", has_text="Slice").count() == 1
        assert page.locator(".dwp-sec", has_text="Auto layout").count() == 0
        if args.shots:
            shot("slice")
        page.keyboard.press("Control+z")
        page.wait_for_function("!document.querySelector('.dw-world .dw-slice')")
        print("PASS: S draws a slice on a screen, dashed with its tag; the Inspector shows only its export")

        # Text on path: from the text button's list, a click puts text on an arc.
        page.locator('.dw-chev[data-tip="Text tools"]').click()
        page.locator(".dw-menu button", has_text="Text on path").click()
        page.mouse.click(c["x"] - 100, c["y"] + 260)
        page.wait_for_selector(".dw-world textPath")
        page.keyboard.press("Control+z")
        print("PASS: text on path from the text button sets text on an arc")

        # Pen: three points and a curve, closed on the first.
        page.keyboard.press("p")
        o = c["x"] - 40
        page.mouse.click(o, c["y"] + 110)
        page.mouse.move(o + 80, c["y"] + 110)
        page.mouse.down()
        page.mouse.move(o + 100, c["y"] + 130, steps=2)
        page.mouse.up()
        page.mouse.click(o + 40, c["y"] + 170)
        page.wait_for_selector(".dw-pen")
        page.mouse.click(o, c["y"] + 110)
        page.wait_for_selector(".dw-world .dw-vector path")
        d = page.evaluate("document.querySelector('.dw-world .dw-vector path').getAttribute('d')")
        assert "C" in d and d.endswith("Z"), d
        # A double click: its anchors can be moved.
        v = page.evaluate("(() => { const r = document.querySelector('.dw-world .dw-vector').getBoundingClientRect(); return [r.x + r.width * 0.4, r.y + r.height * 0.4]; })()")
        page.mouse.dblclick(v[0], v[1])
        page.wait_for_selector(".dw-anchor.live")
        before_d = d
        anchor = page.locator(".dw-anchor.live").nth(2).bounding_box()
        page.mouse.move(anchor["x"] + 4, anchor["y"] + 4)
        page.mouse.down()
        page.mouse.move(anchor["x"] + 24, anchor["y"] + 34, steps=3)
        page.mouse.up()
        page.wait_for_timeout(100)
        after = page.evaluate("document.querySelector('.dw-world .dw-vector path').getAttribute('d')")
        assert after != before_d
        shot("alat-pena")
        page.keyboard.press("Escape")
        print("PASS: the pen draws lines and curves, closes, and its anchors can be moved")

        # Comments.
        page.keyboard.press("c")
        page.mouse.click(c["x"], c["y"] - 100)
        page.wait_for_selector(".dw-note textarea")
        page.locator(".dw-note textarea").fill("Warna ini kurang kontras")
        page.locator(".dw-note .btn.pri").click()
        page.wait_for_selector(".dw-pin")
        read = ask("kanvas_baca", {"desain": "alat"})["text"]
        assert "Warna ini kurang kontras" in read, read
        page.locator(".dw-pin").click()
        page.locator(".dw-note .btn", has_text="Resolve").click()
        page.wait_for_function("!document.querySelector('.dw-pin')")
        print("PASS: a comment is pinned, the agent reads it, and it can be finished")

        # A Google font reaches the page, within Buddy's CSP.
        t = page.locator(".dw-world .dw-text").first
        t.dblclick()
        page.keyboard.press("Escape")
        page.locator(".dwp-sec").filter(has=page.locator('.dwp-h b:text-is("Text")')).locator("select", has=page.locator('option[value="Poppins"]')).select_option("Poppins")
        page.wait_for_function("[...document.querySelectorAll('.dw-world .dw-text')].some(e => e.style.fontFamily.includes('Poppins'))")
        page.wait_for_function("[...document.fonts].some(f => f.family.includes('Poppins') && f.status === 'loaded')", timeout=20000)
        print("PASS: a Google font is chosen and loaded")

        # Fill and stroke by hand.
        c = center(C)
        page.mouse.click(c["x"], c["y"])
        section = lambda title: page.locator(".dwp-sec").filter(has=page.locator(f'.dwp-h b:text-is("{title}")'))
        page.locator('.dwp-h:has(b:text-is("Fill"))').click()
        sec = section("Fill")
        sec.locator(".dwp-tabs button", has_text="Gradient").click()
        page.wait_for_selector(".dwp-grad")
        shot("alat-gradien")
        page.wait_for_function("[...document.querySelectorAll('.dw-world .dw-rect')].some(e => e.style.background.includes('linear-gradient'))")
        section("Stroke").locator(".dwp-a").click()
        page.locator('.dwp-num input[data-k="side0"]').fill("4")
        page.keyboard.press("Tab")
        page.wait_for_function("[...document.querySelectorAll('.dw-world .dw-rect')].some(e => e.style.borderWidth.startsWith('4px 1px'))")
        section("Stroke").locator("select").nth(1).select_option("dashed")
        page.wait_for_function("[...document.querySelectorAll('.dw-world .dw-rect')].some(e => e.style.borderStyle === 'dashed')")
        print("PASS: gradient, a stroke per side and dashes by hand")

        # A picture.
        with page.expect_file_chooser() as chooser:
            page.locator('.dw-t[aria-label="Image"]').click()
        chooser.value.set_files({"name": "x.png", "mimeType": "image/png", "buffer": PNG})
        page.wait_for_function("[...document.querySelectorAll('.dw-world .dw-rect')].some(e => e.style.background.includes('data:image'))")
        print("PASS: the image tool places a picture")

        # Variants side by side.
        page.locator(".dws-seg button", has_text="Components").click()
        page.locator(".dws-comp", has_text="Kartu").dblclick()
        page.wait_for_function("document.querySelectorAll('.dw-label').length === 2")
        page.wait_for_timeout(200)
        page.locator(".dwp-btn", has_text="Add variant").click()
        add = page.locator('input[data-k="addVariant"]')
        add.fill("Ukuran = Biasa, Kecil")
        add.press("Enter")
        page.wait_for_function("document.querySelectorAll('.dw-label').length === 4")
        shot("alat-varian")
        target = page.locator(".dw-world .dw-text", has_text="Dikemas").first
        target.click()
        page.wait_for_function("document.querySelector('.dwp-kind')?.textContent.includes('Saved on variant Status = Dikemas')")
        page.locator('.dwp-num input[data-k="size"]').fill("20")
        page.keyboard.press("Tab")
        page.wait_for_function("[...document.querySelectorAll('.dw-world .dw-text')].some(e => e.textContent === 'Dikemas' && e.style.fontSize === '20px')")
        page.locator('.dw-back').click()
        page.wait_for_function("document.querySelectorAll('.dw-label').length === 1")
        print("PASS: every variant is a board; a change stays on its variant")

        # Variables.
        page.locator('.dw-ic[aria-label^="Variables"]').click()
        page.wait_for_selector(".dv")
        page.locator(".dv-add").fill("merek")
        page.locator(".dv-add").press("Enter")
        page.wait_for_function("[...document.querySelectorAll('.dv-th')].some(e => e.textContent === 'merek')")
        num = page.locator('.dv-new[placeholder^="New number"]')
        num.fill("jarak")
        num.press("Enter")
        page.wait_for_function("[...document.querySelectorAll('.dv-table code')].some(e => e.textContent === 'jarak')")
        shot("alat-variabel")
        page.locator(".dx-head .btn", has_text="Close").click()
        read = ask("kanvas_baca", {"desain": "alat"})["text"]
        assert "$jarak" in read and "merek" in read, read
        print("PASS: the variables table adds a mode and a number; the agent sees them")

        # Pages: an agent's screen on another page, and only that page on the canvas.
        ask("kanvas_tulis", {"desain": "alat", "ops": [{"op": "screen", "name": "Seller home", "page": "Seller app", "markup": '<Col pad="20" fill="#ffffff"><Text size="20">Seller</Text></Col>'}]})
        page.wait_for_function("[...document.querySelectorAll('.vrow')].some(e => e.textContent.includes('Seller app'))")
        page.locator(".vrow", has_text="Seller app").click()
        page.wait_for_function("[...document.querySelectorAll('.dw-label b')].map(e => e.textContent).join() === 'Seller home'")
        page.locator(".vrow", has_text="Page 1").click()
        page.wait_for_function("![...document.querySelectorAll('.dw-label b')].some(e => e.textContent === 'Seller home')")
        print("PASS: pages: each shows only its screens; an agent can write to any")

        # Sections: drawn by an agent; moved by name with the screens inside.
        ask("kanvas_tulis", {"desain": "alat", "ops": [{"op": "screen", "name": "Dua", "markup": '<Col pad="20" fill="#ffffff"><Text size="20">Dua</Text></Col>'}, {"op": "section", "name": "Flow", "screens": ["Papan", "Dua"]}]})
        page.wait_for_selector(".dw-section-name")
        page.wait_for_function("!document.querySelector('.dw-unbuilt') && !document.querySelector('.dw-cursor')", timeout=25000)
        page.locator('.dw-zoom').click()
        page.wait_for_timeout(300)
        name = page.locator(".dw-section-name").bounding_box()
        label = lambda: page.locator(".dw-label").first.bounding_box()
        before = label()
        page.mouse.move(name["x"] + 8, name["y"] + 6)
        page.mouse.down()
        page.mouse.move(name["x"] + 68, name["y"] + 46, steps=4)
        page.mouse.up()
        page.wait_for_timeout(150)
        after = label()
        assert abs(after["x"] - before["x"] - 60) < 3 and abs(after["y"] - before["y"] - 40) < 3, (before, after)
        print("PASS: a section moves with the screens inside it")

        # The minimap: a small icon until opened, then it goes where it is clicked.
        assert not page.locator(".dw-mini canvas").is_visible()
        page.locator('.dw-mini button[title="Minimap"]').click()
        mini = page.locator(".dw-mini canvas").bounding_box()
        before = page.evaluate("document.querySelector('.dw-world').style.transform")
        page.mouse.click(mini["x"] + mini["width"] - 12, mini["y"] + 12)
        page.wait_for_function("t => document.querySelector('.dw-world').style.transform !== t", arg=before)
        shot("alat-modern")
        print("PASS: the minimap shows the page and moves the camera")

        # Ctrl+K.
        page.mouse.click(mini["x"] + 60, mini["y"] + 60)
        page.locator(".dw-canvas").click(position={"x": 400, "y": 700})
        page.keyboard.press("Control+k")
        page.wait_for_selector(".dw-cmd-in")
        page.keyboard.type("go to screen: dua")
        shot("alat-perintah")
        page.keyboard.press("Enter")
        page.wait_for_selector(".dw-cmd", state="detached")
        assert page.evaluate("document.querySelector('.dwp-name').value") == "Dua"
        print("PASS: Ctrl+K finds and runs actions, screens and pages")

        # Windows may name the workspace in its long form: still the canvas on screen.
        page.evaluate("([t, a, p]) => window.ask(t, a, p)", ["kanvas_tulis", {"desain": "alat", "ops": [{"op": "screen", "name": "Long path"}]}, "\\\\?\\"])
        page.wait_for_function("[...document.querySelectorAll('.dw-label b')].some(e => e.textContent === 'Long path')", timeout=8000)
        print("PASS: an agent's write through a long Windows path reaches the open canvas")

        # What sticks out is told to the agent; what fits, and cut decorations, are not.
        bad = ask("kanvas_tulis", {"desain": "alat", "ops": [{"op": "screen", "name": "Sempit", "markup": '<Col pad="20" gap="8" fill="#ffffff"><Col name="Kartu sempit" w="fill" h="30" pad="8"><Text name="Judul panjang" size="20">Judul</Text><Text name="Isi bawah" size="20">Isi yang keluar</Text></Col></Col>'}]})["text"]
        assert "OVERFLOW" in bad and '"Isi bawah" sticks out of "Kartu sempit"' in bad and "bottom" in bad, bad
        good = ask("kanvas_tulis", {"desain": "alat", "ops": [{"op": "screen", "name": "Sempit", "markup": '<Col pad="20" gap="8" fill="#ffffff"><Col name="Kartu sempit" w="fill" pad="8"><Text name="Judul panjang" size="20">Judul</Text><Text name="Isi bawah" size="20">Isi</Text></Col></Col>'}]})["text"]
        assert "OVERFLOW" not in good, good
        cut = ask("kanvas_tulis", {"desain": "alat", "ops": [{"op": "screen", "name": "Hiasan", "markup": '<Frame><Rect name="Hiasan pojok" x="350" y="-20" w="100" h="100" fill="#e0a33a"/></Frame>'}]})["text"]
        assert "OVERFLOW" not in cut, cut
        # Text covered by what is painted over it: a bar over the content.
        hidden = ask("kanvas_tulis", {"desain": "alat", "ops": [{"op": "screen", "name": "Tertutup", "w": 390, "h": 300, "markup": '<Col pad="20" fill="#ffffff"><Text name="Catatan" size="16">Catatan penting</Text><Row name="Bar bawah" absolute="true" x="0" y="10" w="390" h="60" fill="#1d1f27"/></Col>'}]})["text"]
        assert 'text "Catatan" is covered by "Bar bawah"' in hidden, hidden
        fine = ask("kanvas_tulis", {"desain": "alat", "ops": [{"op": "screen", "name": "Tertutup", "w": 390, "h": 300, "markup": '<Col pad="20" fill="#ffffff"><Text name="Catatan" size="16">Catatan penting</Text><Row name="Bar bawah" absolute="true" x="0" y="240" w="390" h="60" fill="#1d1f27"/></Col>'}]})["text"]
        assert "OVERLAP" not in fine, fine
        # An old problem on one screen is not reported when another is written.
        ask("kanvas_tulis", {"desain": "alat", "ops": [{"op": "screen", "name": "Sempit", "markup": '<Col pad="20" fill="#ffffff"><Col name="Kartu sempit" w="fill" h="30" pad="8"><Text name="Isi bawah" size="20">A</Text><Text size="20">B</Text></Col></Col>'}]})
        other = ask("kanvas_tulis", {"desain": "alat", "ops": [{"op": "screen", "name": "Lain lagi", "markup": '<Col pad="20" fill="#ffffff"><Text>Rapi</Text></Col>'}]})["text"]
        assert "OVERFLOW" not in other and "Sempit" not in other, other
        again = ask("kanvas_tulis", {"desain": "alat", "ops": [{"op": "component", "name": "Kartu", "markup": KIT[1]["markup"]}]})["text"]
        assert "Sempit" not in again, again
        assert "Check only" not in again
        look = ask("kanvas_lihat", {"desain": "alat", "layar": "Sempit"})["text"]
        assert "OVERFLOW" in look and "Sempit" in look, look
        print("PASS: overflow is measured and told to the agent; cut decorations are not")
        page.wait_for_function("!document.querySelector('.dw-unbuilt') && !document.querySelector('.dw-cursor')", timeout=30000)

        # A message says what it is about, carries it, and limits the agent to it.
        page.locator(".dw-label", has_text="Sempit").click()
        page.locator(".dw-send-fab .dw-ic").click()
        page.locator(".dw-send-note").fill("rapikan")
        page.locator(".dw-send-go").click()
        page.wait_for_function("window.toasts.includes('Sent to the agent.')")
        print("PASS: Send to agent still sends after the context changed")

        # Resizing what an agent drew, by its handles.
        ask("kanvas_tulis", {"desain": "alat", "ops": [
            {"op": "component", "name": "Ikon", "markup": '<Frame name="Ikon" w="60" h="60"><Vector name="Panah" x="10" y="10" w="40" h="40" viewBox="24 24" path="M4 4L20 12L4 20Z" fill="#d9534f"/></Frame>'},
            {"op": "screen", "name": "Ikon besar", "w": 600, "h": 500, "markup": '<Frame><Vector name="Lepas" x="40" y="60" w="100" h="100" viewBox="24 24" path="M4 4L20 12L4 20Z" fill="#3d8bfd"/><Ikon name="Dipakai" x="240" y="60"/></Frame>'},
        ]})
        page.wait_for_function("[...document.querySelectorAll('.dw-label b')].some(e => e.textContent === 'Ikon besar')")
        page.wait_for_timeout(300)
        page.wait_for_function("!document.querySelector('.dw-unbuilt') && !document.querySelector('.dw-cursor')", timeout=30000)
        page.locator(".dws-seg button", has_text="Layers").click()
        page.locator(".vrow", has_text="Ikon besar").click()
        page.wait_for_timeout(300)
        def drag_corner(by):
            h = page.locator(".dw-se").bounding_box()
            page.mouse.move(h["x"] + 3, h["y"] + 3)
            page.mouse.down()
            page.mouse.move(h["x"] + 3 + by, h["y"] + 3 + by, steps=4)
            page.mouse.up()
            page.wait_for_timeout(150)
        size = lambda sel: page.locator(sel).first.bounding_box()
        page.locator(".dw-world .dw-vector").first.click()
        before = size(".dw-world .dw-vector svg")
        drag_corner(60)
        after = size(".dw-world .dw-vector svg")
        assert after["width"] > before["width"] + 40, (before, after)
        print("PASS: a vector resizes by its handles and its drawing follows")
        # The icon inside a component: the instance, then the layer in it.
        used = '.dw-world .dw-frame .dw-frame:has(.dw-vector) svg'
        page.locator(".dw-world .dw-vector").nth(1).click()
        before = size(used)
        drag_corner(50)
        after = size(used)
        assert after["width"] > before["width"] + 20, (before, after)
        page.locator(".dw-world .dw-vector").nth(1).dblclick()
        page.wait_for_function("document.querySelector('.dwp-kind')?.textContent.includes('on this instance only')")
        assert page.locator(".dw-se").count() == 1, "a layer in an instance has handles too"
        page.locator('.dwp-num input[data-k="w"]').fill("30")
        page.keyboard.press("Tab")
        page.wait_for_timeout(150)
        print("PASS: an icon component resizes where used, and the layer inside it by hand")

        # The colour mode: on the canvas by its icon, on the exported page by its switch.
        ask("kanvas_tulis", {"desain": "alat", "ops": [{"op": "tokens", "tokens": {"latar": ["#ffffff", "#101018"]}}, {"op": "screen", "name": "Mode", "markup": '<Col pad="20" fill="$latar"><Text color="#1d1f27">Isi</Text></Col>'}]})
        page.wait_for_function("!document.querySelector('.dw-unbuilt') && !document.querySelector('.dw-cursor')", timeout=30000)
        page.locator(".vrow", has_text="Mode").click()
        page.wait_for_timeout(300)
        bg = "getComputedStyle([...document.querySelectorAll('.dw-world > .dw-frame')].at(-1)).backgroundColor"
        assert page.evaluate(bg) == "rgb(255, 255, 255)", page.evaluate(bg)
        page.locator('.dw-ic[aria-label^="Colour mode"]').click()
        page.wait_for_function(f"{bg} === 'rgb(16, 16, 24)'")
        shot("alat-mode-gelap")
        note = ask("kanvas_lihat", {"desain": "alat", "layar": "Mode"})["text"]
        assert "fixed hex" in note, note
        html = ask("kanvas_ekspor", {"desain": "alat", "format": "html"})
        exported = page.evaluate("fixture.backend.written.at(-1).files[0].content")
        other = browser.new_page()
        other.set_content(exported)
        section = "getComputedStyle(document.querySelector('[data-name=Mode]')).backgroundColor"
        assert other.evaluate(section) == "rgb(255, 255, 255)", other.evaluate(section)
        other.locator('.modes button[data-set="dark"]').click()
        assert other.evaluate(section) == "rgb(16, 16, 24)", other.evaluate(section)
        other.close()
        page.locator('.dw-ic[aria-label^="Colour mode"]').click()
        print("PASS: colour mode: a preview on the canvas, a switch on the exported page, a note about fixed colours")

        # Who is working.
        ask("kanvas_tulis", {"desain": "alat", "ops": [{"op": "screen", "name": "Tiga", "markup": '<Col pad="20" gap="8" fill="#ffffff"><Text>A</Text><Text>B</Text><Text>C</Text><Text>D</Text></Col>'}]})
        page.wait_for_selector(".dws-agent")
        page.wait_for_function("!document.querySelector('.dws-agent')", timeout=25000)
        print("PASS: the agents working list comes and goes")
        assert not errors, errors
        browser.close()


if __name__ == "__main__":
    main()
