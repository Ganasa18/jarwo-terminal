#!/usr/bin/env python3
"""A screen made layout first, through the agent's own tools, measured in a real page: the boxes
wait for the owner, a box that may leave the grid is not called a fault (its tilt, its overlap,
its edge), a tidy box that does the same is, and text too long for its box is reported.
Needs vite: npx vite --host 127.0.0.1 --port 5199 --strictPort"""
import argparse
from playwright.sync_api import sync_playwright
from test_draw_canvas import CSP, GUARD, SETUP

INTENT = {"type": "detail", "goal": "order a coffee", "primary": "Pesan", "priority": ["Gula Aren"]}


def boxes(free):
    cup = {"name": "Cup", "x": 150, "y": 190, "w": 300, "h": 320, "kind": "picture", "rank": 2}
    return [
        {"name": "Name", "x": 24, "y": 64, "w": 342, "h": 150, "kind": "text", "rank": 1},
        {**cup, **({"free": "tilt overlap edge", "rotate": -8} if free else {})},
        {"name": "Order", "x": 24, "y": 748, "w": 342, "h": 56, "kind": "action", "rank": 3, "radius": 28},
    ]


def fill(name):
    return {
        "Name": f'<Text size="44" weight="800" color="#2b0d05">{name}</Text>',
        "Cup": '<Col fill="#f3d9b8" pad="20" justify="end"><Text size="16" weight="600" color="#2b0d05">Panas atau dingin</Text></Col>',
        "Order": '<Row fill="#2b0d05" align="center" justify="center" role="primary"><Text size="17" weight="700" color="#ffffff">Pesan</Text></Row>',
    }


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
        ask = lambda tool, a: page.evaluate("([t, a]) => window.ask(t, a).catch((e) => ({ error: String(e.message || e) }))", [tool, a])
        write = lambda *ops: ask("kanvas_tulis", {"desain": "lay", "ops": list(ops)})

        r = write({"op": "layout", "screen": "Kopi", "boxes": boxes(True), "intent": INTENT})
        assert "call kanvas_referensi first" in r.get("error", ""), r
        ask("kanvas_referensi", {"desain": "lay", "produk": "food", "platform": "phone", "mood": "warm"})
        start = [{"op": "brief", "from": [], "skip": "-", "own": "-"}, {"op": "concept", "pick": "A"}]
        r = write(*start, {"op": "screen", "name": "Kopi", "w": 390, "h": 844, "markup": "<Col><Text>x</Text></Col>"})
        assert "lay the screen out first" in r.get("error", ""), r
        r = write(*start, {"op": "layout", "screen": "Kopi", "w": 390, "h": 844, "boxes": boxes(True), "intent": INTENT, "fill": "#fff6ea"})
        assert "error" not in r and "STOP" in r["text"], r
        print("PASS: a new design is laid out in boxes before anything is drawn, and the agent is told to stop")

        r = write({"op": "fill", "screen": "Kopi", "boxes": fill("Gula Aren")})
        assert "has not approved" in r.get("error", ""), r
        text = ask("kanvas_nilai", {"desain": "lay", "layar": "Kopi"})["text"]
        assert "FIX" not in text and "WAITING" in text, text
        seen = ask("kanvas_lihat", {"desain": "lay", "layar": "Kopi"})["html"]
        assert "dashed" in seen and "Cup" in seen, seen[:400]
        r = write({"op": "approve", "screen": "Kopi", "said": "ok"}, {"op": "fill", "screen": "Kopi", "boxes": fill("Gula Aren")})
        assert "error" not in r, r
        assert not any(w in r["text"] for w in ("OVERFLOW", "Cup")), r["text"]
        text = ask("kanvas_nilai", {"desain": "lay", "layar": "Kopi"})["text"]
        assert not any("Cup" in l and l.startswith("FIX") for l in text.splitlines()), text
        print("PASS: after the approval the boxes are filled; the cup's tilt, overlap and edge are no fault")

        r = write({"op": "layout", "screen": "Kaku", "w": 390, "h": 844, "boxes": boxes(False), "intent": INTENT})
        text = ask("kanvas_nilai", {"desain": "lay", "layar": "Kaku"})["text"]
        assert '"Cup" runs off the screen' in text and "run into each other" in text, text
        straight = [b if b["name"] != "Cup" else {**b, "x": 24, "y": 230, "w": 342} for b in boxes(False)]
        write({"op": "layout", "screen": "Kaku", "boxes": straight})
        text = ask("kanvas_nilai", {"desain": "lay", "layar": "Kaku"})["text"]
        assert "stiff" in text and "runs off" not in text, text
        print("PASS: a tidy box off the screen or over another is a fault, and only tidy boxes are called stiff")

        r = write({"op": "approve", "screen": "Kaku", "said": "ok"}, {"op": "fill", "screen": "Kaku", "boxes": fill("Kopi susu gula aren dengan krim keju dan taburan kacang mede")})
        assert "OVERFLOW" in r["text"] and '"Name"' in r["text"] and "shorten" in r["text"], r["text"]
        read = ask("kanvas_baca", {"desain": "lay", "layar": "Kaku"})["text"]
        assert 'name="Order"' in read and 'y="748"' in read and 'h="844"' in read, read
        print("PASS: text too long for its box is reported and nothing moved")
        assert not errors, errors
        browser.close()


if __name__ == "__main__":
    main()
