"""The tidy left panel (mockup kanvas-sidebar-rapi.png): screens by page with copies under
their original, headings that fold and stay folded, components by family with look-alikes
merged into one (undo brings them back), and kanvas_baca saying the same."""
import sys

from playwright.sync_api import sync_playwright

from test_draw_canvas import CSP, GUARD, SETUP


def main():
    with sync_playwright() as p:
        b = p.chromium.launch()
        page = b.new_page(viewport={"width": 1400, "height": 900})
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto("http://127.0.0.1:5199/tests/canvas.html")
        page.wait_for_function("window.canvasTestModules")
        page.evaluate(GUARD, CSP)
        page.evaluate(SETUP)
        ask = lambda t, a: page.evaluate("([t, a]) => window.ask(t, a)", [t, a])
        ask("kanvas_referensi", {"desain": "tidy"})
        btn = lambda n: {"op": "component", "name": n, "markup": f'<Row name="{n}" w="120" h="44" fill="#111"><Text size="14" color="#fff">{n}</Text></Row>'}
        ops = [btn("Button"), btn("Button 2"), btn("Primary button")]
        for pg, names in [("Onboarding", ["Welcome", "Welcome copy"]), ("Checkout", ["Cart", "Cart 2", "Done"])]:
            for s in names:
                ops.append({"op": "screen", "name": s, "page": pg, "w": 390, "h": 300, "markup": '<Col fill="#fff"><Button/><Button2/></Col>' if s == "Welcome" else '<Col fill="#fff"><Text size="14">x</Text></Col>'})
        ask("kanvas_tulis", {"desain": "tidy", "ops": ops})
        page.wait_for_selector(".dws-fold:has-text('Onboarding')")
        assert page.locator(".vrow.dws-in2", has_text="Welcome copy").count() == 1
        assert page.locator(".dws-fold.shut", has_text="Checkout").count() == 1, "another page starts folded"
        page.locator(".dws-fold", has_text="Checkout").click()
        page.wait_for_selector(".vrow.dws-in2:has-text('Cart 2')")
        page.locator(".dws-fold", has_text="Onboarding").click()
        page.wait_for_selector(".dws-fold.shut:has-text('Onboarding')")
        print("PASS: screens by page, copies under their original; pages fold open and shut")
        page.locator(".dws-chips button", has_text="Copies").click()
        assert page.locator(".vrow.dws-in", has_text="Cart").count() == 0 and page.locator(".vrow.dws-in2").count() >= 1
        print("PASS: the Copies filter shows only the copies")

        page.get_by_text("Components", exact=True).first.click()
        page.wait_for_selector(".dws-fold:has-text('Button')")
        assert page.locator(".dws-fold .dws-tag.am", has_text="look alike").count() == 1
        assert page.locator(".dws-row.unused").count() == 1, "Primary button is not used"
        page.once("dialog", lambda d: d.accept())
        page.locator(".dws-merge").click()
        page.wait_for_function("document.querySelectorAll('.dws-row').length === 1")
        text = ask("kanvas_baca", {"desain": "tidy"}).get("text", "")
        assert "look alike" not in text, text
        page.keyboard.press("Control+z")
        page.wait_for_function("document.querySelectorAll('.dws-row').length === 3")
        print("PASS: look-alike components merge into the most used one; undo brings them back")

        r = ask("kanvas_baca", {"desain": "tidy"}).get("text", "")
        assert "Tidy: 2 screen copies; components that look alike: Button ×3" in r, r
        print("PASS: kanvas_baca tells the agent the copies and look-alikes")
        assert not errors, errors
        b.close()


if __name__ == "__main__":
    sys.exit(main())
