#!/usr/bin/env python3
"""Desain → Kanvas in Chromium with Buddy's CSP: an agent's batch arrives as a
request and is built on the canvas; a new screen leaves the others' DOM alone;
200 screens stay few DOM screens and pictures; the inspector edits by hand, one
undo step each; a layer's change stays on its instance; export writes files.
Needs vite: npx vite --host 127.0.0.1 --port 5199 --strictPort"""
import argparse
import json
import re
from playwright.sync_api import sync_playwright

CSP = "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; frame-src 'self' http://127.0.0.1:*"
GUARD = """csp => { const m = document.createElement('meta'); m.httpEquiv = 'Content-Security-Policy'; m.content = csp; document.head.append(m); }"""
SETUP = """() => {
    const {drawView, Store, sampleState, SampleBackend, Requests} = window.canvasTestModules;
    localStorage.clear();
    const backend = new SampleBackend();
    backend.drawStore.clear();
    backend.onAgentDesign = () => {};
    backend.onHook = () => {};
    const state = sampleState();
    state.sessions = [state.sessions[0]];
    state.focused = state.sessions[0].id;
    let version = 1;
    const items = Array.from({length: 60}, (_, i) => ({k: i % 2 ? 'agent' : 'user', text: `Message ${i}`}));
    backend.transcript = async (_, after) => after === String(version)
        ? {source: 'jsonl', version: String(version), unchanged: true}
        : {source: 'jsonl', version: String(version), items: [...items]};
    const store = new Store(state, backend);
    const view = drawView(store, new Requests(backend), t => { window.toasts.push(t); });
    window.toasts = [];
    document.body.style.cssText = 'display:flex;width:1600px;height:1000px;margin:0';
    view.side.style.cssText = 'width:264px;overflow:auto;padding:0 12px;box-sizing:border-box;background:var(--side)';
    view.main.style.cssText = 'display:flex;flex-direction:column;flex:1;min-width:0';
    document.body.append(view.side, view.main);
    view.enter();
    let id = 0;
    window.ask = async (tool, args, prefix = '') => {
        const n = ++id;
        backend.drawRequest({id: n, root: prefix + state.workspaces[0].path, session: state.sessions[0].id, tool, args});
        for (let i = 0; i < 400 && !backend.drawAnswers.has(n); i++) await new Promise(r => setTimeout(r, 10));
        return backend.drawAnswers.get(n);
    };
    window.fixture = {backend, view, store,
        append: () => { items.push({k: 'agent', text: `New message ${++version}`}); }};
}"""
KIT = [
    {"op": "tokens", "tokens": {"surface": ["#ffffff", "#1c1c22"], "bg": ["#f4f5f8", "#0f0f14"], "text": ["#1d1f27", "#ededf2"], "muted": ["#6b6f7c", "#9c9ca8"], "brand": "#3d4bd6"}},
    {"op": "component", "name": "Kartu pesanan",
     "markup": '<Col name="Kartu" w="fill" gap="3" pad="12" radius="10" fill="$surface" shadow="0 1 3 0 #0000001f"><Row name="Atas" w="fill" justify="space-between"><Text name="Judul" size="15" weight="600" color="$text">Judul</Text><Text name="Status" size="12" weight="600" color="#1f7a50">Dikirim</Text></Row><Text name="Harga" size="13" color="$muted">Rp 0</Text></Col>',
     "properties": [{"name": "Judul", "type": "text", "layer": "Judul", "default": "Judul"}, {"name": "Harga", "type": "text", "layer": "Harga", "default": "Rp 0"}, {"name": "Status", "type": "variant", "default": "Dikirim", "variants": {"Dikirim": {}, "Dikemas": {"Status": {"text": "Dikemas", "color": "#946812"}}}}]},
    {"op": "component", "name": "Tombol", "markup": '<Row name="Tombol" w="fill" h="46" align="center" justify="center" radius="10" fill="$brand"><Text name="Label" size="15" weight="600" color="#ffffff">Lanjut</Text></Row>', "properties": [{"name": "Label", "type": "text", "layer": "Label", "default": "Lanjut"}]},
]


def screen(name, cards=3):
    packed = ' status="Dikemas"'
    body = "".join(f'<KartuPesanan judul="Barang {i}" harga="Rp {i + 1}00.000"{packed if i == 1 else ""}/>' for i in range(cards))
    return {"op": "screen", "name": name, "w": 390, "h": 844, "markup": f'<Col gap="10" pad="20" fill="$bg"><Text size="24" weight="700" color="$text">{name}</Text>{body}<Tombol label="Lacak"/></Col>'}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:5199")
    parser.add_argument("--shots", default="")
    args = parser.parse_args()
    shot = lambda page, name: args.shots and page.screenshot(path=f"{args.shots}/{name}.png")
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

        ask("kanvas_referensi", {"desain": "toko"})  # a new design asks for references first
        r = ask("kanvas_tulis", {"desain": "toko", "ops": KIT + [screen("Beranda")]})
        assert "error" not in r, r
        page.wait_for_function("document.querySelector('.dw-label b')?.textContent === 'Beranda'")
        page.wait_for_function("[...document.querySelectorAll('.dw-world .dw-text')].some(e => e.textContent === 'Barang 1')")
        print("PASS: an agent's batch opens the design and draws the screen")

        bad = ask("kanvas_tulis", {"desain": "toko", "ops": [screen("Lain"), {"op": "add", "name": "Lain", "markup": "<Salah/>"}]})
        assert "Salah" in bad["error"] and "Nothing was changed" in bad["error"], bad
        assert page.locator(".dw-label").count() == 1
        print("PASS: a failing batch changes nothing and tells the agent why")

        read = ask("kanvas_baca", {"desain": "toko"})
        assert "<KartuPesanan>" in read["text"] and "Dikirim | Dikemas" in read["text"], read
        markup = ask("kanvas_baca", {"desain": "toko", "layar": "Beranda"})["text"]
        assert 'Status="Dikemas"' in markup and "<Tombol" in markup, markup
        look = ask("kanvas_lihat", {"desain": "toko", "layar": "Beranda", "tema": "gelap"})
        assert look["dark"] and "<!doctype html>" in look["html"] and look["width"] == 390
        print("PASS: the agent reads what it wrote, and gets a page to take a picture of")

        # A new screen builds only itself. The first screen is built from nothing too
        # (the design opened at kanvas_referensi): wait until it is done.
        page.wait_for_function("!document.querySelector('.dw-unbuilt') && !document.querySelector('.dw-cursor')", timeout=30000)
        page.wait_for_timeout(1200)
        page.evaluate("window.first = document.querySelector('.dw-world .dw-frame'); window.first.dataset.mark = '1'")
        ask("kanvas_tulis", {"desain": "toko", "ops": [screen("Riwayat")]})
        page.wait_for_function("document.querySelectorAll('.dw-label').length === 2")
        # One label, on the screen being built: the agent's name.
        page.wait_for_function("document.querySelectorAll('.dw-agent span').length === 1 && document.querySelector('.dw-agent span').textContent.trim().length > 0")
        # From nothing, step by step: the screen starts empty, layers come one by one.
        page.wait_for_selector(".dw-cursor", timeout=8000)
        assert page.locator(".dw-cursor").count() >= 2, "several layers: several cursors"
        assert page.locator(".dw-cursor span").inner_text() != ""
        built = "[...document.querySelectorAll('.dw-world > .dw-frame')].at(-1).querySelectorAll('.dw-n:not(.dw-unbuilt)').length"
        counts = []
        for _ in range(14):
            counts.append(page.evaluate(built))
            page.wait_for_timeout(250)
        assert counts[0] <= 3 and counts == sorted(counts) and counts[-1] > counts[0] + 3, counts
        label = page.evaluate("document.querySelector('.dw-agent span').textContent")
        assert re.search(r" · \d+/\d+$", label), label
        shot(page, "kanvas-swarm")
        page.wait_for_function("!document.querySelector('.dw-cursor') && !document.querySelector('.dw-unbuilt')", timeout=25000)
        print(f"PASS: a screen is built from nothing by a swarm, layer by layer: {counts}")
        page.wait_for_timeout(600)
        assert page.evaluate("document.contains(window.first) && window.first.dataset.mark === '1'"), "the other screen was built again"
        shot(page, "kanvas-agen")
        print("PASS: a new screen leaves the other screen's DOM alone; the agent's label shows")

        page.evaluate("[...document.querySelectorAll('.dw-world .dw-text')].find(e => e.textContent === 'Barang 0').scrollIntoView()")
        page.wait_for_function("!document.querySelector('.dw-unbuilt') && !document.querySelector('.dw-cursor')", timeout=25000)
        # Click takes the instance, the inspector shows its properties.
        click_text = lambda text: page.locator(".dw-world .dw-text", has_text=text).first.click()
        page.locator('.dw-zoom').click()
        page.wait_for_timeout(700)
        click_text("Barang 1")
        page.wait_for_function("document.querySelector('.dwp-kind')?.textContent.includes('instance')")
        assert page.locator(".dwp-field:has(> span:text-is('Status')) select").input_value() == "Dikemas"
        shot(page, "kanvas-inspector")
        page.locator(".dwp-field:has(> span:text-is('Status')) select").select_option("Dikirim")
        page.wait_for_function("![...document.querySelectorAll('.dw-world .dw-text')].slice(0, 12).some(e => e.textContent === 'Dikemas')")
        page.keyboard.press("Control+z")
        page.wait_for_function("[...document.querySelectorAll('.dw-world .dw-text')].some(e => e.textContent === 'Dikemas')")
        print("PASS: an instance's property changes by hand, and undo takes it back")

        # Send to agent: a small icon, a pop-up, the note kept until sent.
        page.locator('.dw-send-fab .dw-ic').click()
        page.wait_for_selector(".dw-send-note")
        shot(page, "kanvas-kirim")
        page.locator(".dw-send-note").click()
        page.keyboard.type("Make the")
        page.evaluate("fixture.store.upsert({...fixture.store.state.sessions[0], detail: 'typing test'})")
        page.keyboard.type(" cards tighter")
        assert page.locator(".dw-send-note").input_value() == "Make the cards tighter", "typing was lost when a session changed"
        page.mouse.click(700, 600)
        page.wait_for_selector(".dw-send-pop", state="hidden")
        assert page.locator(".dw-send-fab .dw-dot").count() == 1, "an unsent note shows on the icon"
        page.keyboard.press("Escape")
        click_text("Barang 1")
        page.locator('.dw-send-fab .dw-ic').click()
        assert page.locator(".dw-send-note").input_value() == "Make the cards tighter"
        page.locator(".dw-send-bar .dw-chip-face").click()
        page.wait_for_selector(".dw-chip .dw-menu-list")
        page.locator(".dw-send-bar .dw-chip-face").click()
        with page.expect_file_chooser():
            page.locator('.dw-send-bar .dw-ic[aria-label="Attach an image"]').click()
        page.locator(".dw-send-go").click()
        page.wait_for_function("window.toasts.includes('Sent to the agent.')")
        assert page.locator(".dw-send-fab .dw-dot").count() == 0
        print("PASS: Send to agent is a small icon; the note stays until sent; session and image in one row")

        # The right column and the top row.
        page.locator('.dw-ic[aria-label="Agent chat"]').click()
        page.wait_for_selector(".dchat-head .dw-chip-face")
        shot(page, "kanvas-chat")
        page.wait_for_selector(".dchat .thread .you")
        before = page.evaluate("""() => {
            const t = document.querySelector('.dchat .thread');
            t.scrollTop = 220;
            window.chatThread = t;
            return t.scrollTop;
        }""")
        assert before > 0
        page.evaluate("""() => {
            for (let i = 0; i < 30; i++) fixture.store.upsert({...fixture.store.state.sessions[0], detail: `update ${i}`});
            fixture.append();
        }""")
        page.wait_for_function("document.querySelector('.dchat .thread').textContent.includes('New message')", timeout=7000)
        after = page.evaluate("document.querySelector('.dchat .thread').scrollTop")
        assert abs(after - before) <= 1, (before, after)
        assert page.evaluate("chatThread === document.querySelector('.dchat .thread')")
        print("PASS: new messages keep the reading position in the chat")
        # Sessions changing: one chip, no bare picker, and the list stays open.
        page.evaluate("fixture.store.upsert({...fixture.store.state.sessions[0], detail: 'working'})")
        page.wait_for_timeout(100)
        assert page.locator(".dchat-head .dw-chip").count() == 1
        assert page.evaluate("[...document.querySelectorAll('.dchat-head select')].every(s => getComputedStyle(s).display === 'none')"), "a bare session picker shows"
        page.locator(".dchat-head .dw-chip-face").click()
        page.evaluate("fixture.store.upsert({...fixture.store.state.sessions[0], detail: 'still working'})")
        page.wait_for_timeout(100)
        assert page.locator(".dchat-head .dw-menu-list").count() == 1, "the list closed under the owner's hand"
        page.locator(".dchat-head .dw-chip-face").click()
        print("PASS: the session is one chip after sessions change; its list stays open")
        for item in page.evaluate("runChatMemoryTests()"):
            print("PASS:", item)
        page.locator('.dw-ic[aria-label="Agent chat"]').click()
        page.wait_for_selector(".dpanel", state="hidden")
        page.locator('.dw-ic[aria-label="Inspector"]').click()
        page.wait_for_selector(".dwp")
        page.locator(".dw-dd-face").click()
        page.wait_for_selector(".dw-dd .dw-menu-list button.on")
        page.locator(".dw-dd-face").click()
        print("PASS: the column toggles and hides by icons; designs and workspace are in one dropdown")

        # Numbers in the inspector.
        page.locator('.dwp-h:has(b:text-is("Appearance"))').click()
        page.locator('.dwp-num input[data-k="radius"]').fill("24")
        page.keyboard.press("Tab")
        page.wait_for_function("[...document.querySelectorAll('.dw-world .dw-frame')].some(e => e.style.borderRadius === '24px')")
        page.wait_for_function("document.querySelector('.dwp').contains(document.activeElement)", timeout=2000)
        page.locator('.dwp-sec:has(.dwp-h b:text-is("Effects")) .dwp-a').click()
        # "+" lists every effect, as Figma does (Shader included); one is picked.
        page.wait_for_selector(".dws-menu button")
        assert page.locator(".dws-menu button", has_text="Shader").count() == 1
        page.locator(".dws-menu button", has_text="Drop shadow").click()
        page.wait_for_selector(".dwp-effect")
        print("PASS: radius and effects edit by hand; the keyboard stays in the panel")

        # A double click: a layer inside, changed on this instance only.
        page.locator(".dw-world .dw-text", has_text="Barang 0").first.dblclick()
        page.wait_for_selector(".dw-editing")
        page.keyboard.press("Control+a")
        page.keyboard.type("Sepatu lari")
        page.keyboard.press("Control+Enter")
        page.wait_for_function("[...document.querySelectorAll('.dw-world .dw-text')].some(e => e.textContent === 'Sepatu lari')")
        assert page.locator(".dw-world .dw-text", has_text="Barang 0").count() >= 1, "the other screen's card must not change"
        print("PASS: a layer's text in one instance changes only there")

        # Changing a component reaches every screen.
        ask("kanvas_tulis", {"desain": "toko", "ops": [{**KIT[2], "markup": KIT[2]["markup"].replace('fill="$brand"', 'fill="#d9534f"')}]})
        page.wait_for_function("[...document.querySelectorAll('.dw-world .dw-text')].filter(e => e.textContent === 'Lacak').length === 2 && [...document.querySelectorAll('.dw-world .dw-text')].filter(e => e.textContent === 'Lacak').every(e => e.parentElement.style.background.includes('rgb(217, 83, 79)') || e.parentElement.style.background.includes('#d9534f'))")
        print("PASS: a component changed once, every screen follows")

        # Komponen tab.
        page.locator(".dws-seg button", has_text="Components").click()
        page.wait_for_function("[...document.querySelectorAll('.dws-thumb img')].length === 2 && [...document.querySelectorAll('.dws-thumb img')].every(i => i.naturalWidth > 0)")
        before = page.locator(".dw-world .dw-text", has_text="Lanjut").count()
        click_text("Riwayat")
        page.locator(".dws-comp", has_text="Tombol").click()
        page.wait_for_function(f"[...document.querySelectorAll('.dw-world .dw-text')].filter(e => e.textContent === 'Lanjut').length === {before + 1}")
        shot(page, "kanvas-komponen")
        print("PASS: the Komponen tab shows pictures and places an instance")

        # Export.
        page.locator('.dw-ic[aria-label^="Export"]').click()
        page.wait_for_selector(".dx")
        assert "KartuPesanan" in page.locator(".dx-code").inner_text()
        shot(page, "kanvas-ekspor")
        page.locator(".dx-foot .btn.pri").click()
        page.wait_for_function("document.querySelector('.dx')?.textContent.includes('Export finished')")
        written = page.evaluate("fixture.backend.written.at(-1)")
        assert written["name"] == "toko-react" and any(f["path"] == "screens/Beranda.tsx" for f in written["files"])
        page.locator(".dx-foot .btn", has_text="Close").click()
        html = ask("kanvas_ekspor", {"desain": "toko", "format": "html"})
        assert "toko.html" in html["text"], html
        print("PASS: export writes React from the card and one HTML from the agent's tool")

        # Hundreds of screens.
        many = [screen(f"Layar {i}") for i in range(200)]
        for i in range(0, 200, 50):
            ask("kanvas_tulis", {"desain": "toko", "ops": many[i:i + 50]})
        page.wait_for_function("document.querySelectorAll('.dw-label').length === 202")
        page.locator('.dw-ic[aria-label^="Tidy"]').click()
        page.wait_for_timeout(500)
        dom = page.evaluate("document.querySelectorAll('.dw-world > .dw-frame').length")
        nodes = page.evaluate("document.querySelectorAll('.dw-world *').length")
        assert dom <= 24, dom
        assert nodes < 8000, nodes
        assert page.locator(".dw-agent").count() <= 3
        assert page.locator(".dw-wait").count() <= 20, "screens must not stay hidden behind a long queue"
        page.wait_for_function("[...document.querySelectorAll('.dw-far img')].filter(i => i.naturalWidth > 0 && getComputedStyle(i).visibility === 'visible').length >= 20", timeout=60000)
        page.evaluate("""() => new Promise(done => {
            const t0 = performance.now(); let frames = 0;
            const c = document.querySelector('.dw-canvas');
            const step = () => { c.dispatchEvent(new WheelEvent('wheel', {deltaY: 40, bubbles: true, cancelable: true})); frames++;
                performance.now() - t0 < 1000 ? requestAnimationFrame(step) : (window.fps = frames, done()); };
            step();
        })""")
        fps = page.evaluate("window.fps")
        shot(page, "kanvas-200")
        print(f"PASS: 202 screens: {dom} as DOM, {nodes} elements, pictures for the rest; {fps} frames in 1 s while panning here")
        assert not errors, errors
        browser.close()


if __name__ == "__main__":
    main()
