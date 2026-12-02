#!/usr/bin/env python3
"""Browser regression checks against local Vite, using installed Playwright.

In ui/: npm run dev -- --host 127.0.0.1 --port 5199 --strictPort
Then: <playwright-venv>/bin/python scripts/test_terminal_performance.py
No real CLI is launched. The test page is excluded from the production build.
"""
import argparse

from playwright.sync_api import sync_playwright


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:5199")
    args = parser.parse_args()
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page(viewport={"width": 1440, "height": 1000})
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(args.url.rstrip("/") + "/tests/terminal-performance.html")
        page.wait_for_function('typeof window.runTerminalTests === "function"')
        passed = page.evaluate("window.runTerminalTests()")
        for item in passed:
            print("PASS:", item)

        page.keyboard.type("before-status")
        page.evaluate("""() => {
            const f = window.keyboardFixture;
            for (let i = 0; i < 100; i++)
                f.store.upsert({...f.store.session('s1'), detail: `typing ${i}`});
        }""")
        page.keyboard.type("after-status")
        page.wait_for_timeout(100)
        writes = page.evaluate('window.keyboardFixture.writes.join("")')
        expected = "".join("s1:" + char for char in "before-statusafter-status")
        assert writes == expected, writes
        print("PASS: real keyboard typing continues across 100 status updates")

        page.locator(".tab:not(.plus)").nth(1).click()
        page.keyboard.type("tab-selected")
        page.wait_for_timeout(100)
        writes = page.evaluate('window.keyboardFixture.writes.join("")')
        assert writes == expected + "".join("s2:" + char for char in "tab-selected"), writes
        print("PASS: clicking a tab immediately accepts real keyboard input")

        assert not errors, errors
        page.evaluate("window.keyboardFixture.dispose()")
        browser.close()
        print(f"{len(passed) + 2} browser checks passed; no page errors")


if __name__ == "__main__":
    main()
