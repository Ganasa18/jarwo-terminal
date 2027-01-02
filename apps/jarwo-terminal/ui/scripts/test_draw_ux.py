#!/usr/bin/env python3
"""The usability checks of kanvas_nilai (docs/buddy/PERANCANGAN-UX.md §8): screens with one
planted mistake each must be caught, the same screen done right must pass that line. And a
screen that gets more content grows taller instead of losing parts, its tab bar staying at the
bottom. Needs vite: npx vite --host 127.0.0.1 --port 5199 --strictPort"""
import argparse
import re
from playwright.sync_api import sync_playwright
from test_draw_canvas import CSP, GUARD, SETUP

ITEMS = '<Col name="Items" w="fill" gap="12"><Row w="fill" justify="space-between"><Text size="15" color="#1d1f27">Es kopi susu ×2</Text><Text size="15" color="#1d1f27">Rp 56.000</Text></Row><Row w="fill" justify="space-between"><Text size="15" color="#1d1f27">Croissant</Text><Text size="15" color="#1d1f27">Rp 26.000</Text></Row></Col>'
TOTAL_BIG = '<Col name="Total" gap="4"><Text size="13" color="#6b6e7a">Total bayar</Text><Text size="30" weight="700" color="#1d1f27">Rp 80.400</Text></Col>'
TOTAL_SMALL = '<Col name="Total" gap="4"><Text size="12" color="#9a9ca5">Total bayar Rp 80.400</Text></Col>'
PAY = '<StickyAction label="Bayar sekarang" total="Rp 80.400" link="Lacak" color="#c2410c"/>'
SECURE = '<Text size="12" color="#6b6e7a">Pembayaran aman dan terenkripsi</Text>'
INTENT = {"type": "checkout", "goal": "bayar", "primary": "Bayar sekarang", "priority": ["Total bayar", "Es kopi susu"]}


def screen(name, body, intent=INTENT):
    # The small-total case pays from a bar without the total, or the bar would show it big.
    pay = PAY.replace(' total="Rp 80.400"', "") if name == "Small total" else PAY
    return {"op": "screen", "name": name, "w": 390, "h": 844, "intent": intent,
            "markup": f'<Frame name="{name}" w="390" h="844" fill="#ffffff"><Col x="0" y="0" w="390" pad="56 20 120 20" gap="20">{body}</Col>{pay}</Frame>'}


# (name, body, rule that must FIX, intent)
CASES = [
    ("Good", TOTAL_BIG + ITEMS + SECURE, None, INTENT),
    ("Small total", ITEMS + TOTAL_SMALL + SECURE, "Priority", INTENT),
    ("Loud banner", TOTAL_BIG + '<Col name="Promo" w="fill" h="220" radius="16" fill="#ff1f5a" pad="20"><Text size="24" weight="800" color="#ffffff">PROMO GAJIAN 50%</Text></Col>' + ITEMS + SECURE, "Main action", INTENT),
    ("Two primaries", TOTAL_BIG + ITEMS + '<Button kind="primary" label="Simpan dulu" color="#c2410c"/>' + SECURE, "Choices", INTENT),
    ("Vague label", TOTAL_BIG + ITEMS + '<Button kind="secondary" label="Submit"/>' + SECURE, "Labels", INTENT),
    ("Dead link", TOTAL_BIG + ITEMS + '<Button kind="secondary" label="Ubah alamat" link="Alamat"/>' + SECURE, "Flow", INTENT),
    ("No label", TOTAL_BIG + ITEMS + '<Row name="Input promo" role="input" w="fill" h="48" radius="12" stroke="#d8d9e0" pad="0 14" align="center"><Text size="15" color="#9a9ca5">Kode promo</Text></Row>' + SECURE, "Forms", INTENT),
    ("Tight targets", TOTAL_BIG + ITEMS + '<Row gap="2"><Button kind="secondary" label="Kurangi"/><Button kind="secondary" label="Tambah"/></Row>' + SECURE, "Targets", INTENT),
]


def lines(text):
    out = {}
    for l in text.splitlines():
        m = re.match(r"^(PASS|FIX |IDEA) (\w[\w ]*?):", l)
        if m:
            out.setdefault(m.group(2), set()).add(m.group(1).strip())
    return out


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
        # No concept: these screens are written whole (one that starts from a concept is laid out in
        # boxes first, scripts/test_draw_layout.py).
        r = ask("kanvas_tulis", {"desain": "ux", "ops": [{"op": "brief", "from": [], "skip": "-", "own": "-"}]})
        assert "error" not in r, r
        ops = [{"op": "screen", "name": "Lacak", "w": 390, "h": 844, "markup": '<Col w="390" h="844"><Text size="14">Lacak</Text></Col>'}]
        ops += [screen(n, b, i) for n, b, _, i in CASES]
        r = ask("kanvas_tulis", {"desain": "ux", "ops": ops})
        assert "error" not in r, r
        good = None
        failed = []
        for name, _, rule, _ in CASES:
            # A fresh review count per screen: each is reviewed once.
            text = ask("kanvas_nilai", {"desain": "ux", "layar": name})["text"]
            got = lines(text)
            if name == "Good":
                good = got
                # The rules the planted screens test (States is right to ask the good one for states too).
                tested = {r for _, _, r, _ in CASES if r}
                bad = [k for k, v in got.items() if "FIX" in v and k in tested]
                if bad:
                    failed.append(f"Good screen flagged: {bad}\n{text}")
                continue
            if "FIX" not in got.get(rule, set()):
                failed.append(f"{name}: expected FIX {rule}\n{text}")
            elif "FIX" in (good or {}).get(rule, set()):
                failed.append(f"{name}: {rule} also flags the good screen")
        if failed:
            raise SystemExit("\n\n".join(failed))
        print(f"PASS: {len(CASES) - 1} planted mistakes caught, the good screen passes every use check")

        # The generic AI look: purple-blue gradients twice and emoji as icons are flagged; the good screen has none.
        slop = '<Frame name="Slop" w="390" h="844" fill="#ffffff"><Col x="0" y="0" w="390" pad="56 20" gap="16"><Frame w="fill" h="120" radius="24" gradient="linear 135 #7c3aed #2563eb"><Text size="20" color="#ffffff">🚀 Boost</Text></Frame><Frame w="fill" h="120" radius="24" gradient="linear 135 #8b5cf6 #3b82f6"><Text size="16" color="#ffffff">Seamless sync</Text></Frame></Col></Frame>'
        ask("kanvas_tulis", {"desain": "ux", "ops": [{"op": "screen", "name": "Slop", "w": 390, "h": 844, "markup": slop}]})
        text = ask("kanvas_nilai", {"desain": "ux", "layar": "Slop"})["text"]
        assert "purple-to-blue" in text and "Emoji as icons" in text and "stock marketing words" in text, text
        good_text = ask("kanvas_nilai", {"desain": "ux", "layar": "Good"})["text"]
        assert "Generic look" not in good_text and "Emoji" not in good_text, good_text
        print("PASS: the generic AI look (purple-blue gradients, emoji icons, stock copy) is flagged; the good screen is not")

        # The screen scrolls: content added past its bottom makes it taller, the tab bar stays at the bottom.
        home = '<Frame name="Home" w="390" h="844" fill="#ffffff"><Col name="Body" x="0" y="0" w="390" pad="56 20 120 20" gap="20"><Col name="A" w="fill" h="300" fill="#eeeeee"><Text size="16">A</Text></Col><Col name="D" w="fill" h="300" fill="#dddddd"><Text size="16">D</Text></Col></Col><TabBar items="Home:house Diary:book-open Me:user"/></Frame>'
        r = ask("kanvas_tulis", {"desain": "ux", "ops": [{"op": "screen", "name": "Home", "w": 390, "h": 844, "markup": home}]})
        body = page.evaluate("() => null")
        read = ask("kanvas_baca", {"desain": "ux", "layar": "Home"})["text"]
        a_id = re.search(r'<Col id="(\w+)" name="Body"', read).group(1)
        r = ask("kanvas_tulis", {"desain": "ux", "ops": [{"op": "add", "parent": a_id, "index": 0, "markup": '<Col name="B" w="fill" h="400" fill="#cccccc"><Text size="16">B</Text></Col>'}]})
        assert "error" not in r, r
        assert re.search(r'"Home" grew from 844 to \d+ tall .*Tab bar stayed pinned to the bottom', r["text"]), r["text"]
        read = ask("kanvas_baca", {"desain": "ux", "layar": "Home"})["text"]
        h = int(re.search(r'name="Home" w="390" h="(\d+)"', read).group(1))
        tab_y = int(float(re.search(r'name="Tab bar"[^>]*? y="([\d.]+)"', read).group(1)))
        assert h > 844 and tab_y == h - 84, (h, tab_y)
        assert 'name="D"' in read
        print(f"PASS: content added above D grows the screen to {h} (D kept, the tab bar at {tab_y})")
        assert not errors, errors
        browser.close()


if __name__ == "__main__":
    main()
