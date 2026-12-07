// Design operations: batches, components and instances, markup round trips,
// arranging, paths, pages and the exports they make.
import assert from "node:assert/strict";
import { test } from "node:test";
import { expand, innerNode, resolved, usage } from "../src/domains/design/model/components.ts";
import { toSinglePage, toReact, toScreenPage } from "../src/domains/design/export/export.ts";
import { parseMarkup, toMarkup } from "../src/domains/design/model/markup/markup.ts";
import { alignBoxes, distances, distributeBoxes, group, snapBox, ungroup } from "../src/domains/design/model/arrange.ts";
import { css, emptyDoc, find, normalize, resizeLayer, shape, tokenVars, type DrawNode } from "../src/domains/design/model/document.ts";
import { summary } from "../src/domains/design/agent/agent.ts";
import { fontsUsed } from "../src/domains/design/render/fonts.ts";
import { booleanOf, refit, vectorFrom } from "../src/domains/design/model/path.ts";
import { combinations, variantBoards, variantNode } from "../src/domains/design/model/variants.ts";
import { applyOps, type Op } from "../src/domains/design/model/ops.ts";
import { KARTU, TOKENS, BERANDA, built, kartu, transpile, renderExport } from "./support/design-fixtures.ts";

test("a batch makes tokens, a component, a screen; instances hold only what differs", () => {
  const { doc, fresh, screens } = built();
  assert.equal(doc.components!.length, 1);
  assert.equal(doc.screens[0].name, "Beranda");
  assert.equal(screens.length, 1);
  assert.ok(fresh.length >= 3);
  assert.equal(usage(doc).get(doc.components![0].id), 2);
  const stored = kartu(doc);
  assert.equal(stored.children, undefined, "an instance does not copy the component's layers");
  assert.deepEqual(stored.props, { Judul: "Sepatu lari" });
});

test("expanded: properties and variants apply; changing the component changes every instance", () => {
  const { doc } = built();
  const texts = (n: DrawNode) => n.children!.map((c) => c.text);
  assert.deepEqual(texts(expand(doc, kartu(doc, 0))), ["Sepatu lari", "Rp 0", "Dikirim"]);
  const second = expand(doc, kartu(doc, 1));
  assert.deepEqual(texts(second), ["Tas kerja", "Rp 0", "Dikemas"]);
  assert.equal(second.children![2].color, "#946812");
  const next = applyOps(doc, [{ ...KARTU, markup: KARTU.markup!.replace('radius="8"', 'radius="20"') }]);
  assert.equal(expand(next.doc, kartu(next.doc, 0)).radius, 20);
  assert.equal(expand(next.doc, kartu(next.doc, 1)).radius, 20);
});

test("a failing batch changes nothing and says which op, and what is known", () => {
  const { doc } = built();
  const before = JSON.stringify(doc);
  assert.throws(() => applyOps(doc, [{ op: "screen", name: "Baru" }, { op: "add", name: "Baru", markup: "<Bukan/>" }]), /ops\[1\].*Bukan.*KartuPesanan.*Nothing was changed/s);
  assert.throws(() => applyOps(doc, [{ op: "add", name: "Beranda", markup: '<KartuPesanan status="Hilang"/>' }]), /choose Dikirim \/ Dikemas/);
  assert.throws(() => applyOps(doc, [{ op: "add", name: "Beranda", markup: '<Rect warna="x"/>' }]), /has no "warna"/);
  assert.throws(() => parseMarkup(doc, "<Col><Text>a</Col>"), /has no opening tag/);
  assert.equal(JSON.stringify(doc), before);
});

test("writing to a layer inside an instance is that instance's change, not the component's", () => {
  const { doc } = built();
  const inst = kartu(doc);
  const main = doc.components![0].root.children![0];
  const inner = innerNode(doc, `${inst.id}/${main.id}`)!;
  inner.fontSize = 22;
  inner.text = "Diubah di sini";
  assert.deepEqual(inst.over, { Judul: { fontSize: 22, text: "Diubah di sini" } });
  assert.equal(expand(doc, inst).children![0].fontSize, 22);
  assert.equal(expand(doc, kartu(doc, 1)).children![0].fontSize, 14, "the other instance is untouched");
  assert.equal(main.fontSize, 14);
});

test("markup round trip: what the agent reads can be written back", () => {
  const { doc } = built();
  const text = toMarkup(doc, doc.screens[0]);
  assert.match(text, /<KartuPesanan id="[^"]+" Judul="Tas kerja" Status="Dikemas"/);
  const again = applyOps(emptyDoc(), [TOKENS, KARTU, { op: "screen", name: "Beranda", markup: text.replace(/ id="[^"]+"/g, "") }]);
  assert.deepEqual(resolved(again.doc, again.doc.screens[0]).children!.map((c) => c.type), resolved(doc, doc.screens[0]).children!.map((c) => c.type));
});

test("a screen written again keeps its place and id; old documents still open", () => {
  const { doc } = built([{ op: "screen", name: "Kedua" }]);
  const s = doc.screens[0];
  const next = applyOps(doc, [{ ...BERANDA, markup: "<Col><Text>baru</Text></Col>" }]);
  assert.equal(next.doc.screens[0].id, s.id);
  assert.equal(next.doc.screens.length, 2);
  assert.ok(doc.screens[1].x > 0);
  assert.deepEqual(normalize({ screens: [] }), emptyDoc());
});

test("single page: all screens, dark mode, shared styles keep a hundred screens small", () => {
  const ops: Op[] = Array.from({ length: 100 }, (_, i) => ({ ...BERANDA, name: `Layar ${i}`, markup: BERANDA.markup!.replace(' tampilkan harga="false"', "") }));
  const { doc } = applyOps(emptyDoc(), [TOKENS, KARTU, ...ops]);
  const page = toSinglePage(doc, "Uji");
  assert.equal(page.match(/<section/g)!.length, 100);
  assert.match(page, /\[data-mode=dark\]\{--t-surface:#1c1c22/);
  assert.ok(new Set(page.match(/\.n\d+\{/g)).size < 20, "styles are shared between screens");
  assert.ok(page.length < 500_000, String(page.length));
  assert.match(toScreenPage(doc, doc.screens[0]), /Sepatu lari/);
});

test("React: components take properties, screens use them, and it runs", () => {
  const { doc } = built();
  const files = toReact(doc);
  const paths = files.map((f) => f.path);
  for (const p of ["tokens.css", "index.ts", "components/KartuPesanan.tsx", "components/KartuPesanan.module.css", "screens/Beranda.tsx"]) assert.ok(paths.includes(p), p);
  const comp = files.find((f) => f.path === "components/KartuPesanan.tsx")!.content;
  assert.match(comp, /judul\?: string/);
  assert.match(comp, /tampilkanHarga\?: boolean/);
  assert.match(comp, /status\?: "Dikirim" \| "Dikemas"/);
  const screen = files.find((f) => f.path === "screens/Beranda.tsx")!.content;
  assert.match(screen, /import \{ KartuPesanan \}/);
  assert.match(screen, /<KartuPesanan judul="Tas kerja" status="Dikemas"/);
  assert.equal(screen.includes("Dikirim"), false, "defaults are not repeated");
  const html = renderExport(files, "screens/Beranda.tsx", "Beranda");
  assert.match(html, /Sepatu lari/);
  assert.match(html, /Tas kerja/);
  assert.match(html, />Dikemas</);
  assert.match(html, /data-status="Dikemas"/);
  assert.match(files.find((f) => f.path === "components/KartuPesanan.module.css")!.content, /:global\(\[data-status="Dikemas"\]/);
  assert.match(renderExport(files, "components/KartuPesanan.tsx", "KartuPesanan"), /Rp 0/);
});

test("React: an instance with changes a property cannot carry is written out, and names stay valid", () => {
  const { doc } = built([{ op: "set", id: "", props: {} } as Op].slice(1));
  kartu(doc).over = { Judul: { fontSize: 30 } };
  doc.screens[0].name = "2 Beranda & <Akun>";
  doc.components![0].name = "kartu-pesanan";
  const files = toReact(doc);
  files.filter((f) => f.path.endsWith(".tsx") || f.path === "index.ts").forEach(transpile);
  const screen = files.find((f) => f.path.startsWith("screens/") && f.path.endsWith(".tsx"))!;
  assert.match(screen.path, /screens\/Screen2BerandaAkun\.tsx/);
  assert.match(screen.content, /Sepatu lari/, "written out in place");
  assert.ok(find(doc, kartu(doc).id));
});

test("new shapes, gradient, image, stroke sides, grid and constraints become CSS", () => {
  const { doc } = applyOps(emptyDoc(), [{ op: "screen", name: "A", w: 300, h: 300, markup: `<Frame>
    <Star name="B" w="40" h="40" sides="5" fill="#ff0"/>
    <Arrow name="P" w="100" h="16"/>
    <Rect name="G" x="10" y="20" w="100" h="50" gradient="linear 135 $brand #f06595" strokeSides="0 1 1 0" stroke="#000" strokeStyle="dashed" constraints="both top" minW="50"/>
    <Grid name="T" cols="3" gap="8"><Rect w="fill" h="20"/></Grid>
    <Text name="K" family="Lora" italic="true" case="upper">Halo <Span bold="true" color="$brand">dunia</Span></Text>
  </Frame>` }]);
  const s = doc.screens[0].children!;
  const of = (name: string) => css(s.find((n) => n.name === name)!, doc.screens[0], doc);
  assert.match(of("B")["clip-path"], /^polygon\(/);
  assert.match(of("P")["clip-path"], /^polygon\(/);
  const g = of("G");
  assert.match(g.background, /linear-gradient\(135deg,var\(--t-brand\) 0%,#f06595 100%\)/);
  assert.equal(g["border-width"], "0px 1px 1px 0px");
  assert.equal(g["border-style"], "dashed");
  assert.equal(g.right, "190px", "left and right kept when the parent resizes");
  assert.equal(g.width, undefined);
  assert.equal(g["min-width"], "50px");
  const t = of("T");
  assert.equal(t.display, "grid");
  assert.match(t["grid-template-columns"], /repeat\(3,/);
  const text = s.find((n) => n.name === "K")!;
  assert.equal(text.runs!.length, 2);
  assert.equal(text.runs![1].bold, true);
  assert.equal(of("K")["text-transform"], "uppercase");
  assert.match(toSinglePage(doc, "x"), /<span style="[^"]*font-weight:700/);
  assert.match(toMarkup(doc, text), /<Span bold="true" color="\$brand">dunia<\/Span>/);
});

test("variables: numbers, modes and text styles reach CSS and exports", () => {
  const { doc } = applyOps(emptyDoc(), [
    { op: "tokens", tokens: { surface: { light: "#fff", dark: "#111", merek: "#fde" } }, numbers: { rad: [10, 16], jarak: 20 }, styles: { judul: { fontSize: 24, fontWeight: 700 } }, modes: ["merek"] },
    { op: "screen", name: "A", mode: "merek", markup: '<Col gap="$jarak" pad="$jarak" radius="$rad" fill="$surface"><Text textStyle="judul">x</Text></Col>' },
  ]);
  const s = doc.screens[0];
  const style = css(s, null, doc);
  assert.match(style.gap, /var\(--n-jarak/);
  assert.equal(style.padding, "var(--n-jarak)");
  assert.match(style["border-radius"], /var\(--n-rad/);
  assert.equal(tokenVars(doc, "merek")["--t-surface"], "#fde");
  assert.equal(tokenVars(doc, "merek")["--n-rad"], "10px", "a mode without its own value takes the light one");
  assert.equal(tokenVars(doc, "dark")["--n-rad"], "16px");
  const t = css(s.children![0], s, doc);
  assert.equal(t["font-size"], "24px");
  assert.equal(t["font-weight"], "700");
  const page = toSinglePage(doc, "x");
  assert.match(page, /\[data-mode=merek\]\{--t-surface:#fde/);
  assert.match(toReact(doc).find((f) => f.path === "tokens.css")!.content, /\[data-mode=dark\]/);
});

test("arranging: lined up, equal gaps, snapping, distances", () => {
  const boxes = [{ id: "a", x: 0, y: 0, w: 10, h: 10 }, { id: "b", x: 40, y: 30, w: 20, h: 10 }, { id: "c", x: 100, y: 60, w: 10, h: 40 }];
  assert.equal(alignBoxes(boxes, "right").get("a")!.x, 100);
  assert.equal(alignBoxes(boxes, "vcenter").get("c")!.y, 30);
  const d = distributeBoxes(boxes, "h");
  assert.equal(d.get("a")!.x, 0);
  assert.equal(d.get("b")!.x, 45);
  assert.equal(d.get("c")!.x, 100);
  const snap = snapBox({ id: "m", x: 97, y: 200, w: 10, h: 10 }, [boxes[2]], 5);
  assert.equal(snap.dx, -2, "the nearest of edges and centres");
  assert.ok(snap.lines.length > 0);
  assert.equal(snapBox({ id: "m", x: 500, y: 500, w: 1, h: 1 }, boxes, 5).dx, 0);
  assert.deepEqual(distances(boxes[0], boxes[1]).map((x) => x.value), [30, 20]);
});

test("group and ungroup keep layers where they are", () => {
  const { doc } = applyOps(emptyDoc(), [{ op: "screen", name: "A", markup: '<Frame w="300" h="300"><Rect name="a" x="10" y="20" w="10" h="10"/><Rect name="b" x="50" y="60" w="10" h="10"/></Frame>' }]);
  const frame = doc.screens[0];
  const [a, b] = frame.children!;
  const g = group(doc, [a.id, b.id], [{ id: a.id, x: 10, y: 20, w: 10, h: 10 }, { id: b.id, x: 50, y: 60, w: 10, h: 10 }])!;
  assert.equal(frame.children!.length, 1);
  assert.deepEqual([g.x, g.y, g.w, g.h], [10, 20, 50, 50]);
  assert.deepEqual([g.children![1].x, g.children![1].y], [40, 40]);
  ungroup(doc, g.id);
  assert.deepEqual(frame.children!.map((n) => [n.name, n.x, n.y]), [["a", 10, 20], ["b", 50, 60]]);
});

test("variants side by side: every combination, a change is stored on that variant", () => {
  const { doc } = applyOps(emptyDoc(), [{ op: "component", name: "Kartu", markup: '<Col name="Kartu" w="100" h="50"><Text name="Status">Dikirim</Text></Col>', properties: [
    { name: "Status", type: "variant", default: "Dikirim", variants: { Dikirim: {}, Dikemas: {} } },
    { name: "Ukuran", type: "variant", default: "Biasa", variants: { Biasa: {}, Kecil: {} } },
  ] }]);
  const c = doc.components![0];
  assert.equal(combinations(c).length, 4);
  const boards = variantBoards(c);
  assert.equal(boards.length, 3);
  const packed = boards.find((b) => b.props!.Status === "Dikemas" && b.props!.Ukuran === "Biasa")!;
  const shown = expand(doc, packed);
  const inner = variantNode(doc, shown.children![0].id)!;
  inner.text = "Dikemas";
  assert.deepEqual(c.props![0].variants!.Dikemas, { Status: { text: "Dikemas" } });
  assert.equal(c.root.children![0].text, "Dikirim", "the component itself is not changed");
  assert.equal(expand(doc, { ...packed }).children![0].text, "Dikemas");
  const small = boards.find((b) => b.props!.Status === "Dikirim" && b.props!.Ukuran === "Kecil")!;
  variantNode(doc, small.id)!.h = 30;
  assert.deepEqual(c.props![1].variants!.Kecil, { Kartu: { h: 30 } });
});

test("pen: anchors become a path; its box fits, and moving an anchor keeps the rest in place", () => {
  const n = vectorFrom([{ x: 110, y: 120 }, { x: 150, y: 120 }, { x: 150, y: 180, hx: 10, hy: 0 }], false, { x: 100, y: 100 }, "#000");
  assert.deepEqual([n.x, n.y, n.w, n.h], [10, 20, 40, 60]);
  assert.match(n.path!, /^M0 0 L40 0 C40 0 30 60 40 60$/);
  n.points![0].x = -10;
  refit(n);
  assert.deepEqual([n.x, n.w], [0, 50]);
  assert.equal(n.points![1].x, 50, "the other anchors stay where they were on the canvas");
  const { doc } = applyOps(emptyDoc(), [{ op: "screen", name: "A", markup: '<Frame w="100" h="100"><Vector name="V" w="10" h="10" path="M0 0L10 10Z" fill="#000"/></Frame>' }]);
  assert.match(toSinglePage(doc, "x"), /<path d="M0 0L10 10Z"/);
  assert.throws(() => applyOps(doc, [{ op: "add", name: "A", markup: '<Vector path="M0 0&quot; onload=&quot;x"/>' }]), /path must be/);
});

test("boolean: combines shapes into one vector, and refuses what has no outline", () => {
  const a = shape("rect", 0, 0, 100, 100);
  const b = shape("rect", 50, 0, 100, 100);
  const area = (n: DrawNode) => n.w * n.h;
  assert.equal(area(booleanOf([a, b], "union")!), 15000);
  const cut = booleanOf([a, b], "subtract")!;
  assert.deepEqual([cut.x, cut.w, cut.h], [0, 50, 100]);
  const over = booleanOf([a, b], "intersect")!;
  assert.deepEqual([over.x, over.w], [50, 50]);
  assert.equal(booleanOf([a, b], "exclude")!.polys!.length, 2);
  assert.equal(booleanOf([a, shape("rect", 500, 500, 10, 10)], "intersect"), null);
  assert.equal(booleanOf([a, shape("text", 0, 0, 10, 10)], "union"), null);
  // A result can be combined again, also after it was resized.
  const twice = booleanOf([{ ...cut, w: 25 }, shape("rect", 0, 0, 10, 10)], "union")!;
  assert.deepEqual([twice.x, twice.w], [0, 25]);
});

test("comments: written by an agent, read back, resolved", () => {
  const { doc } = applyOps(emptyDoc(), [{ op: "screen", name: "A" }, { op: "comment", name: "A", x: 5, y: 6, text: "Perbaiki judul", author: "Claude" }]);
  const c = doc.comments![0];
  assert.deepEqual([c.screen, c.x, c.text, c.author], [doc.screens[0].id, 5, "Perbaiki judul", "Claude"]);
  assert.match(summary(doc, "x"), /Perbaiki judul/);
  const done = applyOps(doc, [{ op: "resolve", id: c.id }]).doc;
  assert.equal(summary(done, "x").includes("Perbaiki judul"), false);
  assert.throws(() => applyOps(doc, [{ op: "comment", name: "A", text: " " }]), /needs text/);
});

test("fonts: only Google Fonts, loaded in the page and in React", () => {
  const { doc } = applyOps(emptyDoc(), [{ op: "screen", name: "A", markup: '<Col><Text family="Poppins">x</Text></Col>' }]);
  assert.throws(() => applyOps(doc, [{ op: "add", name: "A", markup: '<Text family="Comic Sans">x</Text>' }]), /choose DM Sans/);
  assert.deepEqual(fontsUsed(doc), ["DM Sans", "Poppins"]);
  assert.match(toSinglePage(doc, "x"), /fonts\.googleapis\.com\/css2\?family=DM\+Sans:[^&]*&amp;family=Poppins/);
  assert.match(toReact(doc).find((f) => f.path === "tokens.css")!.content, /@import url\("https:\/\/fonts\.googleapis\.com/);
});

test("pages and sections: an agent files a screen on a page and draws a section around screens", () => {
  const { doc } = applyOps(emptyDoc(), [
    { op: "screen", name: "A" },
    { op: "screen", name: "B", page: "Seller" },
    { op: "screen", name: "C", page: "Seller" },
    { op: "section", name: "Flow", screens: ["B", "C"] },
  ]);
  assert.deepEqual(doc.pages, ["Page 1", "Seller"]);
  const [, b, c] = doc.screens;
  assert.equal(b.x, 0, "each page has its own rows");
  assert.ok(c.x > b.x);
  const s = doc.sections![0];
  assert.equal(s.page, "Seller");
  assert.ok(s.x < b.x && s.y < b.y && s.x + s.w > c.x + c.w && s.y + s.h > c.y + c.h);
  assert.equal(applyOps(doc, [{ op: "section", name: "Flow" }]).doc.sections!.length, 0);
  assert.throws(() => applyOps(doc, [{ op: "section", name: "X", screens: ["Nope"] }]), /does not exist/);
  assert.match(summary(doc, "x"), /Page Seller:/);
});

test("drawings resize: a vector by its viewBox, a frame of shapes with its contents, an icon component where used", () => {
  const { doc } = applyOps(emptyDoc(), [
    { op: "component", name: "Icon", markup: '<Frame name="Icon" w="24" h="24"><Vector name="P" x="4" y="6" w="16" h="12" path="M0 0L24 24" viewBox="24 24" fill="#000"/></Frame>' },
    { op: "screen", name: "A", w: 300, h: 300, markup: '<Frame><Vector name="V" path="M0 0L10 10Z" w="20" h="20"/><Frame name="G" x="0" y="50" w="40" h="40"><Rect name="R" x="10" y="10" w="20" h="20"/></Frame><Frame name="T" x="0" y="100" w="40" h="40"><Text name="L">x</Text></Frame><Icon name="I" x="0" y="150" w="48" h="48"/></Frame>' },
  ]);
  const of = (name: string) => doc.screens[0].children!.find((n) => n.name === name)!;
  assert.deepEqual(of("V").vb, [20, 20], "attribute order does not matter");
  assert.deepEqual(doc.components![0].root.children![0].vb, [24, 24]);
  const g = of("G");
  resizeLayer(g, 80, 80);
  assert.deepEqual([g.children![0].x, g.children![0].w], [20, 40]);
  const t = of("T");
  resizeLayer(t, 80, 80);
  assert.equal(t.children![0].x, 0, "a frame with text is laid out, not stretched");
  const icon = expand(doc, of("I")).children![0];
  assert.deepEqual([icon.x, icon.y, icon.w, icon.h], [8, 12, 32, 24]);
  assert.match(toMarkup(doc, of("V")), /viewBox="20 20"/);
  assert.throws(() => applyOps(doc, [{ op: "add", name: "A", markup: '<Vector path="M0 0" viewBox="0 0"/>' }]), /viewBox/);
  const screen = toReact(doc).find((f) => f.path === "screens/A.tsx")!.content;
  assert.equal(screen.includes("<Icon "), false, "an icon at another size is written out");
});

test("single page: a switch for each mode, starting light", () => {
  const { doc } = applyOps(emptyDoc(), [{ op: "tokens", tokens: { bg: ["#ffffff", "#000000"] }, modes: ["merek"] }, { op: "screen", name: "A", markup: '<Col fill="$bg"><Text>x</Text></Col>' }]);
  const page = toSinglePage(doc, "x");
  assert.match(page, /<html lang="id" data-mode="light">/);
  for (const m of ["light", "merek"]) assert.match(page, new RegExp(`data-set="${m}"`));
  // Dark is never a switch: a dark version is a screen of its own (switchModes).
  assert.doesNotMatch(page, /data-set="dark"/);
  assert.match(page, /\[data-mode=dark\]\{--t-bg:#000000/);
});
