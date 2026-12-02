import assert from "node:assert/strict";
import { test } from "node:test";
import ts from "typescript";
import { expand, innerNode, resolved, usage } from "../src/terminal/draw-components.ts";
import { toPrototypePage, toSinglePage, toReact, toScreenPage } from "../src/terminal/draw-export.ts";
import { parseMarkup, parseTags, toMarkup } from "../src/terminal/draw-markup.ts";
import { alignBoxes, distances, distributeBoxes, group, snapBox, ungroup } from "../src/terminal/draw-arrange.ts";
import { css, emptyDoc, find, normalize, overHtml, textHtml, resizeLayer, shape, shapeHtml, tokenVars, vectorHtml, type DrawDoc, type DrawNode } from "../src/terminal/draw-model.ts";
import { summary } from "../src/terminal/draw-agent.ts";
import { fontsUrl, fontsUsed } from "../src/terminal/draw-fonts.ts";
import { sliceView } from "../src/terminal/draw-picture.ts";
import { resmooth } from "../src/terminal/draw-pencil.ts";
import { families, mergeComponents, screenGroups, tidyText, words } from "../src/terminal/draw-side-groups.ts";
import { ICON_PATHS } from "../src/terminal/draw-icons.ts";
import { clearAssets, relevance, resolveAssets } from "../src/terminal/draw-assets.ts";
import { findObject } from "../src/terminal/draw-objects.ts";
import { readPalette } from "../src/terminal/draw-ref-palette.ts";
import { gradientText } from "../src/terminal/draw-paint.ts";
import type { Backend } from "../src/terminal/api.ts";
import { booleanOf, refit, vectorFrom } from "../src/terminal/draw-path.ts";
import { combinations, variantBoards, variantNode } from "../src/terminal/draw-variants.ts";
import { applyOps, type Op } from "../src/terminal/draw-ops.ts";
import { cleanTags, matches, protectedIds, referenceNodes, score, unknownTags, withoutReferences } from "../src/terminal/draw-refs.ts";

const KARTU: Op = {
  op: "component",
  name: "Kartu pesanan",
  markup: `<Col name="Kartu" w="fill" gap="4" pad="10" radius="8" fill="$surface" shadow="0 1 3 0 #0000001f">
    <Text name="Judul" size="14" weight="600" color="$text">Judul</Text>
    <Text name="Harga" size="12" color="$muted">Rp 0</Text>
    <Text name="Status" size="11" color="#1f7a50">Dikirim</Text>
  </Col>`,
  properties: [
    { name: "Judul", type: "text", layer: "Judul", default: "Judul" },
    { name: "Tampilkan harga", type: "bool", layer: "Harga", default: true },
    { name: "Status", type: "variant", default: "Dikirim", variants: { Dikirim: {}, Dikemas: { Status: { text: "Dikemas", color: "#946812" } } } },
  ],
};
const TOKENS: Op = { op: "tokens", tokens: { surface: ["#ffffff", "#1c1c22"], text: ["#1d1f27", "#ededf2"], muted: "#6b6f7c" } };
const BERANDA: Op = {
  op: "screen",
  name: "Beranda",
  markup: `<Col gap="8" pad="12" fill="#f4f5f8">
    <Text size="20" weight="700">Pesanan</Text>
    <KartuPesanan judul="Sepatu lari"/>
    <KartuPesanan judul="Tas kerja" status="Dikemas" tampilkan harga="false"/>
  </Col>`,
};
const built = (extra: Op[] = []) => applyOps(emptyDoc(), [TOKENS, KARTU, { ...BERANDA, markup: BERANDA.markup!.replace('tampilkan harga="false"', 'tampilkan_harga="x"').replace(' tampilkan_harga="x"', "") }, ...extra]);
const kartu = (doc: DrawDoc, i = 0) => doc.screens[0].children!.filter((n) => n.type === "instance")[i];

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

const transpile = (file: { path: string; content: string }) => {
  const out = ts.transpileModule(file.content, { fileName: file.path, reportDiagnostics: true, compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS } });
  assert.deepEqual(out.diagnostics!.map((d) => ts.flattenDiagnosticMessageText(d.messageText, "\n")), [], `${file.path}:\n${file.content}`);
  return out.outputText;
};

/** Runs what was exported with a small stand-in for React, classes kept as they are. */
function renderExport(files: { path: string; content: string }[], entry: string, name: string): string {
  const cache = new Map<string, Record<string, unknown>>();
  const load = (path: string): Record<string, unknown> => {
    if (cache.has(path)) return cache.get(path)!;
    const exports: Record<string, unknown> = {};
    cache.set(path, exports);
    const file = files.find((f) => f.path === path);
    assert.ok(file, `missing file ${path}`);
    const React = { createElement: (tag: unknown, props: Record<string, unknown> | null, ...kids: unknown[]) => (typeof tag === "function" ? tag({ ...props, children: kids }) : `<${tag}${Object.entries(props ?? {}).filter(([, v]) => v !== undefined).map(([k, v]) => ` ${k}="${typeof v === "object" ? JSON.stringify(v) : v}"`).join("")}>${kids.flat().filter((k) => k !== false && k != null).join("")}</${tag}>`) };
    const require = (spec: string) => {
      if (spec.endsWith(".module.css")) {
        const dir = path.split("/").slice(0, -1).join("/");
        assert.ok(files.some((f) => f.path === `${dir}/${spec.slice(2)}`), `missing ${spec}`);
        return { default: new Proxy({}, { get: (_t, k) => String(k) }) };
      }
      const dir = path.split("/").slice(0, -1);
      for (const part of spec.split("/")) if (part === "..") dir.pop(); else if (part !== ".") dir.push(part);
      return load(`${dir.join("/")}.tsx`);
    };
    new Function("exports", "require", "React", transpile(file!))(exports, require, React);
    return exports;
  };
  return (load(entry)[name] as (p: object) => string)({});
}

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
  for (const m of ["light", "dark", "merek"]) assert.match(page, new RegExp(`data-set="${m}"`));
  assert.match(page, /\[data-mode=dark\]\{--t-bg:#000000/);
});

test("from the first real run: line height in px, absolute in a layout, an instance keeps its component's place", () => {
  const { doc } = applyOps(emptyDoc(), [
    { op: "component", name: "Nav", markup: '<Row name="Nav" x="0" y="790" w="390" h="54"><Text>x</Text></Row>' },
    { op: "screen", name: "A", w: 390, h: 844, markup: '<Frame><Nav/><Nav y="10"/></Frame>' },
    { op: "screen", name: "B", w: 390, h: 844, markup: '<Col pad="20"><Text name="T" lineHeight="28">a</Text><Text name="U" lineHeight="1.4">b</Text><Rect name="R" absolute="true" x="300" y="-10" w="50" h="50" rotation="12"/></Col>' },
  ]);
  const [nav, other] = doc.screens[0].children!;
  assert.deepEqual([nav.x, nav.y], [0, 790]);
  assert.equal(other.y, 10);
  const b = doc.screens[1];
  const of = (name: string) => css(b.children!.find((n) => n.name === name)!, b, doc);
  assert.equal(of("T")["line-height"], "28px");
  assert.equal(of("U")["line-height"], "1.4");
  const r = of("R");
  assert.deepEqual([r.position, r.left, r.top], ["absolute", "300px", "-10px"]);
  assert.match(toMarkup(doc, b), /absolute="true"/);
});

test("what agents write first: style, a text layer by name, overlap by a negative gap, rings, groups and grids that fit", () => {
  const { doc } = applyOps(emptyDoc(), [
    { op: "tokens", styles: { h1: { fontSize: 30 } } },
    { op: "component", name: "Tombol", markup: '<Row name="Tombol" w="200" h="48"><Text name="Label">Pay</Text></Row>' },
    { op: "screen", name: "A", w: 390, h: 844, markup: '<Col pad="20"><Text name="T" style="h1">Hi</Text><Tombol Label="Bayar"/><Row name="Stack" gap="-8"><Ellipse name="A1" w="32" h="32" fill="#f00"/><Ellipse name="A2" w="32" h="32" fill="#0f0"/></Row><Ellipse name="Ring" w="100" h="100" gradient="angular 0 #f00@0 #f00@40 #00f@40 #00f@100"/><Group name="G"><Rect x="0" y="0" w="12" h="12"/><Rect x="20" y="6" w="12" h="12"/></Group><Grid name="Grid" cols="2"><Col name="Cell"><Text>a</Text></Col></Grid><Col name="Hug"><Text>long</Text></Col></Col>' },
  ]);
  const root = doc.screens[0];
  const by = (name: string, list = root.children!): DrawNode | undefined => {
    for (const n of list) {
      if (n.name === name) return n;
      const hit = n.children && by(name, n.children);
      if (hit) return hit;
    }
  };
  assert.equal(by("T")!.textStyle, "h1");
  const button = root.children!.find((n) => n.type === "instance")!;
  assert.equal(button.over?.Label?.text, "Bayar");
  const stack = by("Stack")!;
  assert.equal(css(stack, root, doc).gap, "0px");
  assert.equal(css(by("A2")!, stack, doc)["margin-left"], "-8px");
  assert.match(css(by("Ring")!, root, doc).background, /^conic-gradient\(from 0deg,#f00 0%,#f00 40%,#00f 40%,#00f 100%\)$/);
  assert.match(toMarkup(doc, by("Ring")!), /gradient="angular 0 #f00@0 #f00@40 #00f@40 #00f@100"/);
  assert.deepEqual([by("G")!.w, by("G")!.h], [32, 18]);
  assert.equal(by("Cell")!.sizeW, "fill");
  assert.equal(css(by("Hug")!, root, doc)["max-width"], "100%");
});

test("the kit: icons by name, a status bar, charts from data, and a wrong icon names close ones", () => {
  const { doc } = applyOps(emptyDoc(), [{ op: "screen", name: "K", w: 390, h: 844, markup: '<Frame><StatusBar color="#111"/><Icon name="bell" size="20" color="$ink" x="10" y="60"/><Chart type="donut" data="50 30 20" size="120" x="10" y="100" value="Rp 2 jt"/><Chart type="bar" data="2 4 8" labels="S M T" highlight="2" x="10" y="240" w="200"/><Chart type="line" data="1 3 2 5" x="10" y="400" dot="3"/><Chart type="ring" data="72" size="60" x="200" y="100"/><Chart type="progress" data="40" w="200" x="10" y="560"/></Frame>' }]);
  const [bar, bell, donut, bars, line, ring, progress] = doc.screens[0].children!;
  assert.equal(bar.name, "StatusBar");
  assert.equal(bar.children!.length, 2);
  assert.equal(bell.type, "vector");
  assert.deepEqual([bell.w, bell.vb, bell.stroke], [20, [24, 24], "$ink"]);
  assert.ok(bell.path!.startsWith("M"));
  assert.equal(donut.children!.filter((c) => c.type === "vector").length, 3);
  assert.equal(donut.children!.at(-1)!.name, "Centre");
  assert.equal(bars.children!.length, 3);
  assert.equal(bars.children![2].children![0].h > bars.children![0].children![0].h, true);
  assert.deepEqual(line.children!.map((c) => c.name), ["Line", "Dot"]);
  assert.equal(ring.children!.length, 2);
  assert.equal(progress.children![0].w, 80);
  assert.throws(() => applyOps(emptyDoc(), [{ op: "screen", name: "X", markup: '<Frame><Icon name="notification-bell"/></Frame>' }]), /close: .*bell/);
});

test("layered paint: fills with blend, strokes as rings, texture, art, glass, smooth corners, a mask, read back as markup", () => {
  const { doc } = applyOps(emptyDoc(), [{ op: "screen", name: "P", w: 390, h: 844, markup: '<Frame><Rect name="Card" x="20" y="20" w="300" h="180" radius="24" smooth="0.6" fill="#183a2c" fills="noise 12% overlay; radial at 80 10 #d4f36b66 #d4f36b00 screen" strokes="#ffffff40 1 inside; #000 2 outside" texture="lines 120 #d4f36b 12%" blend="multiply"/><Rect name="Glass" x="40" y="220" w="200" h="100" glass="16"/><Rect name="Photo" x="20" y="340" w="160" h="160" art="portrait 3"/><Ellipse name="M" x="200" y="340" w="100" h="100" mask="true"/><Rect name="Under" x="190" y="330" w="140" h="140" fill="#f00"/></Frame>' }]);
  const s = doc.screens[0];
  const by = (name: string) => s.children!.find((n) => n.name === name)!;
  const card = css(by("Card"), s, doc);
  assert.match(card["background-image"], /^repeating-linear-gradient.*url\("data:image\/svg\+xml.*radial-gradient\(circle at 80% 10%/);
  assert.match(card["background-blend-mode"], /normal, overlay, screen/);
  assert.equal(card["background-color"], "#183a2c");
  assert.match(card["box-shadow"], /inset 0 0 0 1px #ffffff40, 0 0 0 2px #000/);
  assert.equal(card["mix-blend-mode"], "multiply");
  assert.match(card["corner-shape"], /superellipse\(1\.72\)/);
  assert.match(css(by("Glass"), s, doc)["backdrop-filter"], /blur\(16px\)/);
  assert.match(css(by("Photo"), s, doc)["background-image"], /radial-gradient\(ellipse 19% 16%/);
  assert.equal(css(by("M"), s, doc).visibility, "hidden");
  assert.equal(css(by("Under"), s, doc)["clip-path"], "ellipse(50px 50px at 60px 60px)");
  const back = toMarkup(doc, by("Card"));
  assert.match(back, /fills="noise 12% overlay; radial at 80 10 #d4f36b66@0 #d4f36b00@100 screen"/);
  assert.match(back, /strokes="#ffffff40 1; #000 2 outside"/);
  assert.match(back, /smooth="0.6"/);
  const again = applyOps(doc, [{ op: "replace", id: by("Card").id, markup: back }]).doc;
  assert.deepEqual(again.screens[0].children![0].fills, by("Card").fills);
});

test("a picture by its source: the document's own, or an error that says what to do", () => {
  const url = "data:image/png;base64,iVBORw0KGgo=";
  const { doc } = applyOps(emptyDoc(), [{ op: "screen", name: "I", markup: `<Frame><Image name="A" src="assets/a.png" image="${url}" w="100" h="80" focus="60 35"/></Frame>` }]);
  const a = doc.screens[0].children![0];
  assert.deepEqual([a.src, a.image, a.focus], ["assets/a.png", url, [60, 35]]);
  assert.match(css(a, doc.screens[0], doc).background, /60% 35%\/cover/);
  const again = applyOps(doc, [{ op: "add", parent: doc.screens[0].id, markup: '<Image name="B" src="assets/a.png" w="50" h="50"/>' }]).doc;
  assert.equal(again.screens[0].children![1].image, url);
  assert.throws(() => applyOps(doc, [{ op: "add", parent: doc.screens[0].id, markup: '<Image src="assets/none.png"/>' }]), /art="portrait 3"/);
  assert.match(toMarkup(doc, a), /src="assets\/a.png"/);
});

test("a style direction fills the tokens; a copy of a screen sits beside it for a variation", () => {
  const { doc } = applyOps(emptyDoc(), [
    { op: "tokens", direction: "editorial" },
    { op: "screen", name: "Home", w: 390, h: 844, markup: '<Col fill="$bg"><Text style="title">Hi</Text></Col>' },
    { op: "copy", name: "Home" },
    { op: "copy", name: "Home", as: "Home dark" },
  ]);
  assert.deepEqual(doc.tokens!.accent, { light: "#9f4724", dark: "#e08158" });
  assert.equal(doc.styles!.title.fontFamily, "Lora");
  assert.deepEqual(doc.screens.map((s) => s.name), ["Home", "Home · B", "Home dark"]);
  assert.ok(doc.screens[1].x > doc.screens[0].x + 389);
  assert.notEqual(doc.screens[1].children![0].id, doc.screens[0].children![0].id);
  assert.throws(() => applyOps(doc, [{ op: "tokens", direction: "vaporwave" }]), /no direction/);
});

test("library pictures are scored by shared tags: product 0.5, platform 0.3, mood 0.2; under 0.6 is not picked", () => {
  const wanted = cleanTags({ product: "services", platform: ["phone"], mood: "friendly, calm", style: "vaporwave" });
  assert.deepEqual(wanted, { product: ["services"], platform: ["phone"], mood: ["friendly", "calm"] });
  assert.deepEqual(unknownTags({ product: "laundry", mood: "calm" }), ['product "laundry"']);
  assert.deepEqual(score({ product: ["services"], platform: ["phone"] }, wanted), { total: 0.8, parts: { product: 0.5, platform: 0.3, mood: 0 } });
  const items = [
    { id: "a", tags: { product: ["finance"], platform: ["phone"], mood: ["calm"] } },
    { id: "b", tags: { product: ["services"], platform: ["web"], mood: ["friendly"] } },
    { id: "c", tags: { product: ["services"], platform: ["phone"], mood: ["calm"] } },
  ];
  assert.deepEqual(matches(items, wanted).map((m) => [m.id, m.score.total]), [["c", 1], ["b", 0.7]]);
});

test("references the owner marked are read-only to the agent and need a brief before new screens", () => {
  const base = applyOps(emptyDoc(), [{ op: "screen", name: "Shot", w: 400, h: 300, markup: '<Frame fill="#eee"><Rect name="Pic" w="100" h="100"/></Frame>' }]).doc;
  base.screens[0].ref = true;
  base.screens[0].refNote = "palette only";
  const pic = base.screens[0].children![0].id;
  assert.deepEqual(referenceNodes(base).map((r) => r.node.name), ["Shot"]);
  assert.ok(protectedIds(base).has(pic));
  assert.throws(() => applyOps(base, [{ op: "set", id: pic, props: { fill: "#000" } }]), /reference the owner marked/);
  assert.throws(() => applyOps(base, [{ op: "copy", name: "Shot" }]), /reference the owner marked/);
  assert.throws(() => applyOps(base, [{ op: "screen", name: "Home", markup: "<Col/>" }]), /write op brief first/);
  assert.throws(() => applyOps(base, [{ op: "brief", own: "x" }]), /brief needs from/);
  const { doc } = applyOps(base, [
    { op: "brief", from: [{ ref: "Shot", take: "the palette" }], skip: "its layout", own: "a weight dial" },
    { op: "screen", name: "Home", markup: '<Col><Rect name="Mine" w="10" h="10" fill="#f00"/></Col>' },
  ]);
  assert.deepEqual(doc.brief, { from: [{ ref: "Shot", take: "the palette" }], skip: "its layout", own: "a weight dial" });
  // A marked layer inside a design screen: kept out of what is exported.
  doc.screens[1].children![0].ref = true;
  const clean = withoutReferences(doc);
  assert.deepEqual(clean.screens.map((s) => s.name), ["Home"]);
  assert.equal(clean.screens[0].children!.length, 0);
  assert.equal(doc.screens.length, 2);
  // Pictures from outside the design (library, folder) also ask for a brief.
  const fresh = { ...emptyDoc(), needsBrief: true };
  assert.throws(() => applyOps(fresh, [{ op: "screen", name: "A" }]), /write op brief first/);
  assert.equal(applyOps(fresh, [{ op: "brief", from: [{ ref: "Library 1", take: "density" }], own: "y" }, { op: "screen", name: "A" }]).doc.needsBrief, undefined);
  assert.equal(normalize({ ...doc, useJev: true }).useJev, true);
});

test("a whole screen is never replaced to make a version; a copy goes to another page", () => {
  const { doc } = applyOps(emptyDoc(), [{ op: "screen", name: "Pendaftaran", markup: '<Col><Text>Form</Text></Col>' }]);
  const id = doc.screens[0].id;
  assert.throws(() => applyOps(doc, [{ op: "replace", id, markup: '<Col name="Beranda"/>' }]), /is a whole screen/);
  assert.throws(() => applyOps(doc, [{ op: "screen", name: "Pendaftaran", page: "Versi 2", markup: "<Col/>" }]), /use \{op:"copy"/);
  const two = applyOps(doc, [{ op: "copy", name: "Pendaftaran", as: "Pendaftaran B", page: "Versi 2" }]).doc;
  assert.deepEqual(two.screens.map((s) => [s.name, s.page ?? "Page 1"]), [["Pendaftaran", "Page 1"], ["Pendaftaran B", "Versi 2"]]);
  assert.deepEqual(two.pages, ["Page 1", "Versi 2"]);
  const again = applyOps(doc, [{ op: "screen", name: "Pendaftaran", markup: "<Col/>" }]);
  assert.match(again.notes.join(" "), /replaced in place/);
});

test("hand-made effects: torn edges, noise, brushes, progressive blur and refracting glass read, write and draw", () => {
  const doc = emptyDoc();
  const [n] = parseMarkup(doc, '<Frame w="200" h="100"><Rect name="Paper" w="100" h="60" fill="#fff" texture="torn 22 18 clip"/><Rect name="Grain" w="60" h="60" noise="duo #f5a341 0.8 55%"/><Line name="Under" w="100" stroke="#c4552d" strokeW="6" brush="honky-tonk 3"/><Rect name="Photo" w="80" h="80" blur="progressive 0 14 35% 180"/><Rect name="Glass" w="80" h="40" glass="refract 40 frost 6 disperse 0.3 light 45"/><Rect name="Dots" w="20" h="20" texture="grain 12%"/></Frame>');
  const [paper, grain, under, photo, glass, dots] = n.children!;
  assert.deepEqual([paper.effects![0].type, paper.effects![0].kind, paper.effects![0].size, paper.effects![0].radius, paper.effects![0].clip], ["texture", "torn", 22, 18, true]);
  assert.equal(dots.texture, "grain 12%", "a pattern stays a fill");
  assert.deepEqual([grain.effects![0].mode, grain.effects![0].color, grain.effects![0].density], ["duo", "#f5a341", 55]);
  assert.deepEqual(under.brush, { kind: "honky-tonk", seed: 3 });
  assert.deepEqual([photo.effects![0].progressive, photo.effects![0].end, photo.effects![0].from], [true, 14, 35]);
  assert.deepEqual([glass.effects![0].refract, glass.effects![0].frost, glass.effects![0].light], [40, 6, 45]);
  const out = toMarkup(doc, n, 3);
  for (const piece of ['texture="torn 22 18 clip"', 'noise="duo #f5a341 0.8 55%"', 'brush="honky-tonk 3"', 'blur="progressive 0 14 35% 180"', 'glass="refract 40 frost 6 disperse 0.3 light 45"', 'texture="grain 12%"']) assert.ok(out.includes(piece), piece);
  for (const x of [paper, grain, under, photo]) assert.match(css(x, n, doc).filter ?? "", /url\("data:image\/svg\+xml,/);
  assert.match(css(glass, n, doc)["backdrop-filter"] ?? "", /^url\("data:image\/svg\+xml,.*blur\(6px\) saturate\(1\.4\)$/);
  assert.match(css(glass, n, doc)["box-shadow"] ?? "", /inset/);
  assert.throws(() => parseMarkup(doc, '<Line brush="crayon"/>'), /brush="crayon"/);
});

test("a golden scale: type on steps of 1.618, spacing on Fibonacci", () => {
  const a = applyOps(emptyDoc(), [{ op: "tokens", direction: "editorial", scale: "golden 16" }]);
  const st = a.doc.styles!;
  assert.deepEqual(["meta", "body", "subtitle", "title", "headline", "display"].map((k) => st[k].fontSize), [13, 16, 20, 26, 33, 42]);
  assert.equal(st.title.fontFamily, "Lora", "the direction's family stays");
  assert.deepEqual(Object.values(a.doc.numbers!).filter((_, i, all) => i >= all.length - 7).map((v) => v.light), [3, 5, 8, 13, 21, 34, 55]);
  assert.deepEqual(a.doc.scale, { kind: "golden", base: 16 });
  assert.match(a.notes.join(" "), /Golden scale: text styles meta 13/);
  assert.throws(() => applyOps(emptyDoc(), [{ op: "tokens", scale: "silver" }]), /golden 16/);
});

test("a pattern fill: a watercolour tile repeated at a scale and spacing, with a blend", () => {
  const doc = emptyDoc();
  const [n] = parseMarkup(doc, '<Rect w="200" h="200" fill="#f8d7e0" fills="pattern watercolor #f06595 scale 150 gap 10 0 align center seed 3 80% soft-light"/>');
  const f = n.fills![0];
  assert.deepEqual([f.kind, f.pattern, f.color, f.scale, f.gap, f.align, f.seed, f.opacity, f.blend], ["pattern", "watercolor", "#f06595", 150, [10, 0], "center", 3, 0.8, "soft-light"]);
  assert.match(toMarkup(doc, n, 1), /fills="pattern watercolor #f06595 scale 150 gap 10 0 align center seed 3 80% soft-light"/);
  const s = css(n, null, doc);
  assert.match(s["background-image"] ?? "", /url\("data:image\/svg\+xml,/);
  assert.match(s["background-size"] ?? "", /^198px 180px/);
  assert.match(s["background-repeat"] ?? "", /^repeat/);
  assert.throws(() => parseMarkup(doc, '<Rect fills="pattern plaid"/>'), /one of watercolor/);
});

test("dynamic stroke: the outline wobbles by frequency, wiggle and smoothen; written back as markup", () => {
  const doc = emptyDoc();
  const [n] = parseMarkup(doc, '<Ellipse w="200" h="200" fill="#f5b041" stroke="#f5b041" strokeW="8" dynamic="7 30 50 4"/>');
  assert.deepEqual(n.strokeDynamic, { freq: 7, wiggle: 30, smooth: 50, seed: 4 });
  assert.match(toMarkup(doc, n, 1), /dynamic="7 30 50 4"/);
  assert.match(css(n, null, doc).filter ?? "", /url\("data:image\/svg\+xml,/);
});

test("shaders: flowing colour and halftone dots read and write back", () => {
  const doc = emptyDoc();
  const [n] = parseMarkup(doc, '<Frame w="300" h="200"><Rect name="Liquid" w="100" h="100" shader="liquid #ff6b6b #845ef7 #339af0 scale 1.5 seed 2"/><Rect name="Dots" w="120" h="120" art="portrait 2" shader="halftone #1d3557 on #f1faee dot 8 angle 30 contrast 130 square invert"/><Line name="L" w="100" stroke="#000" strokeW="4" profile="taper" reverse="true"/><Vector name="V" w="10" h="10" path="M0 0L10 10" viewBox="10 10" stroke="#000" join="bevel"/></Frame>');
  const [liquid, dots, line, vec] = n.children!;
  assert.deepEqual([liquid.effects![0].kind, liquid.effects![0].colors, liquid.effects![0].size, liquid.effects![0].seed], ["liquid", ["#ff6b6b", "#845ef7", "#339af0"], 1.5, 2]);
  const d = dots.effects![0];
  assert.deepEqual([d.kind, d.color, d.colors, d.size, d.angle, d.contrast, d.dotShape, d.invert], ["halftone", "#1d3557", ["#f1faee"], 8, 30, 130, "square", true]);
  const out = toMarkup(doc, n, 2);
  for (const piece of ['shader="liquid #ff6b6b #845ef7 #339af0 scale 1.5 seed 2"', 'shader="halftone #1d3557 on #f1faee dot 8 angle 30 contrast 130 square invert"', 'profile="taper"', 'reverse="true"', 'join="bevel"']) assert.ok(out.includes(piece), piece);
  assert.match(css(dots, n, doc).filter ?? "", /url\("data:image\/svg\+xml,/);
  assert.match(css(line, n, doc)["mask-image"] ?? "", /linear-gradient/);
  assert.match(vectorHtml(vec), /stroke-linejoin="bevel"/);
});

test("a picture's mode and adjustments: crop, tile, exposure … shadows", () => {
  const doc = emptyDoc();
  const png = "data:image/png;base64,iVBORw0KGgo=";
  const [n] = parseMarkup(doc, `<Frame w="300" h="200"><Rect name="Crop" w="100" h="100" image="${png}" fit="crop 180" focus="60 30" adjust="exposure 20 contrast 15 saturation -30 temperature 40 shadows 25"/><Rect name="Tile" w="100" h="100" image="${png}" fit="tile 25"/></Frame>`);
  const [crop, tile] = n.children!;
  assert.deepEqual([crop.imageFit, crop.imageScale, crop.adjust], ["crop", 180, { exposure: 20, contrast: 15, saturation: -30, temperature: 40, shadows: 25 }]);
  const out = toMarkup(doc, n, 2);
  assert.ok(out.includes('fit="crop 180"') && out.includes('fit="tile 25"') && out.includes('adjust="exposure 20 contrast 15 saturation -30 temperature 40 shadows 25"'), out);
  const c = css(crop, n, doc);
  assert.match(c.background ?? c["background-size"] ?? "", /180%/);
  assert.match(c.filter ?? "", /^url\("data:image\/svg\+xml,/);
  const t = css(tile, n, doc);
  assert.match((t.background ?? "") + (t["background-repeat"] ?? ""), /repeat/);
  assert.match(t.background ?? t["background-size"] ?? "", /25% auto/);
});

test("a custom dash spreads evenly round a closed shape and draws in SVG, not a border", () => {
  const doc = emptyDoc();
  const [n] = parseMarkup(doc, `<Frame w="300" h="300"><Ellipse name="Ticks" w="200" h="200" stroke="$ink" strokeW="24" dash="14 10"/><Rect name="Card" w="100" h="60" radius="12" stroke="#222" strokeW="2" dash="2 6 round"/><Vector name="V" w="10" h="10" path="M0 0 L10 10" stroke="#222" dash="4 2 square"/></Frame>`);
  const [ring, card, vec] = n.children!;
  assert.deepEqual(ring.strokeDash, { dash: 14, gap: 10 });
  assert.deepEqual(card.strokeDash, { dash: 2, gap: 6, cap: "round" });
  const out = toMarkup(doc, n, 2);
  assert.ok(out.includes('dash="14 10"') && out.includes('dash="2 6 round"') && out.includes('dash="4 2 square"'), out);
  assert.equal(css(ring, n, doc).border, undefined);
  // 24 wide inside a 200 circle: centre line r=88, about 553 px → 23 dashes of 24.
  const svg = shapeHtml(ring);
  assert.match(svg, /<ellipse pathLength="552"[^>]*style="cx:50%;cy:50%;rx:calc\(50% - 12px\)/);
  assert.match(svg, /;stroke:var\(--t-ink\)"/);
  assert.match(shapeHtml(card), /<rect pathLength="[^"]+"[^>]*stroke-linecap="round"[^>]*style="x:1px;y:1px;width:calc\(100% - 2px\);height:calc\(100% - 2px\);rx:11px/);
  // A frame that hugs: its outline follows the laid-out box, without an exact spread.
  const [hug] = parseMarkup(doc, `<Row h="hug" stroke="#222" strokeW="6" strokeAlign="outside" dash="0 12 round"><Text>Back</Text></Row>`);
  assert.doesNotMatch(shapeHtml(hug), /pathLength/);
  assert.match(shapeHtml(hug), /x:-3px;y:-3px;width:calc\(100% \+ 6px\)/);
  assert.match(vectorHtml(vec), /stroke-linecap="square"/);
  assert.match(vectorHtml(vec), /stroke-dasharray="4 2"/);
  assert.throws(() => parseMarkup(doc, `<Rect w="10" h="10" stroke="#000" dash="4 2 zigzag"/>`), /butt \| round \| square/);
});

test("display fonts ask Google only for what they have; a gradient written as fill is taken as one", () => {
  const url = fontsUrl(["Cinzel", "Bebas Neue", "DM Serif Display", "Cormorant Garamond"]);
  assert.match(url, /family=Cinzel:wght@400;500;600;700&family=Bebas\+Neue&family=DM\+Serif\+Display:ital@0;1&family=Cormorant\+Garamond:ital,wght@/);
  const doc = emptyDoc();
  assert.equal(parseMarkup(doc, `<Rect w="10" h="10" fill="radial at 50 50 #fff #fff0"/>`)[0].gradient?.kind, "radial");
  assert.throws(() => parseMarkup(doc, `<Rect w="10" h="10" fill="pattern grid #000"/>`), /fills= for a pattern/);
});

test("a pattern fill made from a group of the design, also painted into text", () => {
  const ops: Op[] = [
    { op: "tokens", tokens: { line: "#ffffff" } },
    { op: "component", name: "Scratches", markup: `<Frame name="Scratches" w="200" h="100"><Ellipse x="10" y="20" w="160" h="50" rotation="-20" stroke="$line" strokeW="1"/><Star x="150" y="10" w="20" h="20" fill="#ffffff"/></Frame>` },
    { op: "screen", name: "T", w: 400, h: 200, markup: `<Frame fill="#111"><Text size="80" gradient="linear 180 #ffffff #a090ff" fills="pattern source Scratches scale 50 40% screen">Liyue</Text></Frame>` },
  ];
  const { doc } = applyOps(emptyDoc(), ops);
  const t = doc.screens[0].children![0];
  const f = t.fills![0];
  assert.equal(f.source, "Scratches");
  assert.match(f.tile ?? "", /<ellipse transform="translate\(10 20\) rotate\(-20 80 25\)"[^>]*stroke="#ffffff"/);
  assert.match(f.tile ?? "", /<polygon/);
  assert.deepEqual(f.tileSize, [200, 100]);
  const c = css(t, doc.screens[0], doc);
  assert.equal(c["background-clip"], "text");
  assert.equal(c.color, "transparent");
  assert.match(c["background-size"] ?? "", /^100px 50px/);
  assert.match(toMarkup(doc, t, 0), /fills="pattern source Scratches scale 50 40% screen"/);
  const gone = applyOps(doc, [{ op: "screen", name: "U", w: 100, h: 100, markup: `<Rect w="100" h="100" fills="pattern source Nowhere"/>` }]);
  assert.match(gone.notes.join("\n"), /Pattern source not found \(or empty\): Nowhere/);
});

test("<Text text=\"…\"/> means the same as words inside; an empty Text is refused", () => {
  const doc = emptyDoc();
  const [f] = parseMarkup(doc, `<Col><Text size="13" text="Warung Bu Wati"/><Text size="13">Kasir pagi</Text></Col>`);
  assert.deepEqual(f.children!.map((c) => c.text), ["Warung Bu Wati", "Kasir pagi"]);
  assert.throws(() => parseMarkup(doc, `<Col><Text size="13"/></Col>`), /is empty: put the words inside/);
});

test("a Text glows along its letters: stacked shadows become drop-shadows, not a box shadow", () => {
  const doc = emptyDoc();
  const [f] = parseMarkup(doc, `<Col><Text size="80" gradient="linear 180 #fff #a090ff" shadow="0 0 32 0 #7c5cffcc, 0 0 6 0 #ffffff99">Liyue</Text><Rect w="10" h="10" shadow="0 4 14 0 #00000033"/></Col>`);
  const [t, r] = f.children!;
  const c = css(t, f, doc);
  assert.equal(c["box-shadow"], undefined);
  assert.match(c.filter ?? "", /drop-shadow\(0px 0px 16px #7c5cffcc\) drop-shadow\(0px 0px 3px #ffffff99\)/);
  assert.match(css(r, f, doc)["box-shadow"] ?? "", /0px 4px 14px/);
  assert.match(toMarkup(doc, t, 0), /shadow="0 0 32 0 #7c5cffcc, 0 0 6 0 #ffffff99"/);
});

test("ends cut a bar into a ribbon, a pointed button or a flag, in px at any width", () => {
  const doc = emptyDoc();
  const [f] = parseMarkup(doc, `<Col><Row name="Ribbon" h="56" pad="0 40" fill="#4b4aa8" ends="notch 18" align="center"><Text size="24" color="#fff">Hunter</Text></Row><Rect name="Pro" w="200" h="48" stroke="#ddd" ends="point 14"/></Col>`);
  const [ribbon, pro] = f.children!;
  assert.deepEqual(ribbon.ends, { kind: "notch", size: 18 });
  assert.equal(css(ribbon, f, doc)["clip-path"], "polygon(0 0, 100% 0, calc(100% - 18px) 50%, 100% 100%, 0 100%, 18px 50%)");
  assert.match(css(pro, f, doc)["clip-path"] ?? "", /^polygon\(14px 0, calc\(100% - 14px\) 0, 100% 50%/);
  assert.match(toMarkup(doc, f, 2), /ends="notch 18"[\s\S]*ends="point 14"/);
  assert.throws(() => parseMarkup(doc, `<Rect w="10" h="10" ends="wave 4"/>`), /notch \| point \| flag/);
});

test("ambient light lies over a frame's children and fades inside it; colour may be a token", () => {
  const doc = emptyDoc();
  doc.tokens!.lamp = { light: "#ffe4b0", dark: "#ffd080" };
  const [f] = parseMarkup(doc, `<Frame w="400" h="300" fill="#2a1d14" light="$lamp 70% at 35 0 size 85 vignette 45"><Rect w="100" h="100" fill="#fff"/></Frame>`);
  assert.deepEqual(f.light, { color: "$lamp", intensity: 70, at: [35, 0], size: 85, vignette: 45 });
  const over = overHtml(f);
  assert.match(over, /radial-gradient\(circle at 35% 0%, color-mix\(in srgb, var\(--t-lamp\) 70%, transparent\) 0,[^;]*transparent 85%\);mix-blend-mode:screen/);
  assert.match(over, /rgb\(0 0 0 \/ 0.45\) 100%\);mix-blend-mode:multiply/);
  // The exported page draws the light after the children, so it lies over them.
  const { doc: d2 } = applyOps(emptyDoc(), [{ op: "screen", name: "L", w: 200, h: 200, markup: `<Frame fill="#222" light="#ffe4b0 60%"><Rect w="50" h="50" fill="#fff"/></Frame>` }]);
  const page = toSinglePage(d2, "Light");
  assert.ok(page.indexOf("mix-blend-mode:screen") > page.indexOf("data-name=\"Rectangle\""), "light after the children");
  assert.match(toMarkup(doc, f, 0), /light="\$lamp 70% at 35 0 size 85 vignette 45"/);
  assert.throws(() => parseMarkup(doc, `<Frame w="10" h="10" light="#fff bright"/>`), /"bright" is not one of them/);
});

test("a brush edge frays only the edge; torn and rough move the edge, not the text inside", () => {
  const doc = emptyDoc();
  const [f] = parseMarkup(doc, `<Frame w="300" h="300"><Rect name="P" w="200" h="200" art="portrait 2" texture="brush 22 seed 4"/><Frame name="Card" w="200" h="100" fill="#fff" texture="rough 5 2"><Text size="20">Hunt</Text></Frame></Frame>`);
  const [p, card] = f.children!;
  const fp = decodeURIComponent(css(p, f, doc).filter ?? "");
  assert.match(fp, /feGaussianBlur in="SourceAlpha" stdDeviation="8.8"/);
  assert.match(fp, /seed="4"/);
  assert.match(fp, /<feComposite in="SourceGraphic" in2="cut" operator="in"\/>/);
  assert.match(decodeURIComponent(css(card, f, doc).filter ?? ""), /feDisplacementMap in="SourceAlpha"[^>]*result="edge"\/><feComposite in="SourceGraphic" in2="edge" operator="in"/);
  assert.match(toMarkup(doc, p, 0), /texture="brush 22 seed 4"/);
});

test("<Repeat> copies one shape round a circle, along a line or in a grid, stepping size and opacity", () => {
  const doc = emptyDoc();
  const [f] = parseMarkup(doc, `<Frame w="400" h="400"><Repeat name="Ticks" x="20" y="20" count="4" radius="100" scale="1 0.5" opacity="1 0.4"><Rect w="10" h="20" fill="#c8a24a"/></Repeat><Repeat name="Bars" mode="linear" count="3" dx="20"><Rect w="10" h="40" fill="#333"/></Repeat><Repeat name="Dots" cols="3" count="6" gap="4 4"><Ellipse w="8" h="8" fill="#333"/></Repeat></Frame>`);
  const [ticks, bars, dots] = f.children!;
  assert.equal(ticks.name, "Ticks");
  assert.deepEqual([ticks.x, ticks.y, ticks.w, ticks.h], [20, 20, 220, 220]);
  assert.equal(ticks.children!.length, 4);
  const [top, right] = ticks.children!;
  // First at the top, upright; the next a quarter turn on, facing out.
  assert.deepEqual([top.x, top.y, top.rotation], [105, 0, undefined]);
  assert.equal(right.rotation, 90);
  assert.deepEqual([ticks.children![3].w, ticks.children![3].opacity], [5, 0.4]);
  assert.deepEqual(bars.children!.map((c) => c.x), [0, 20, 40]);
  assert.deepEqual([bars.w, bars.h], [50, 40]);
  assert.deepEqual(dots.children!.map((c) => [c.x, c.y]), [[0, 0], [12, 0], [24, 0], [0, 12], [12, 12], [24, 12]]);
  assert.throws(() => parseMarkup(doc, `<Repeat count="3"><Rect w="1" h="1"/><Rect w="1" h="1"/></Repeat>`), /repeats one shape/);
  assert.throws(() => parseMarkup(doc, `<Repeat count="999"><Rect w="1" h="1"/></Repeat>`), /1\.\.360/);
});

test("animate and sprite move in the canvas and exported pages, and are still in pictures", () => {
  const { doc } = applyOps(emptyDoc(), [{ op: "screen", name: "A", w: 300, h: 300, markup: `<Col fill="#111"><Text size="20" color="#fff" animate="fade-up 400 delay 120">Hi</Text><Rect name="Coin" w="64" h="64" image="data:image/png;base64,iVBORw0KGgo=" sprite="8 frames 12 fps" animate="float"/></Col>` }]);
  const [t, coin] = doc.screens[0].children!;
  assert.deepEqual(t.animate, { kind: "fade-up", ms: 400, delay: 120 });
  assert.equal(css(t, doc.screens[0], doc).animation, "dw-fade-up 400ms cubic-bezier(.2,.7,.2,1) 120ms both");
  const c = css(coin, doc.screens[0], doc);
  assert.equal(c["background-size"], "800% 100%");
  assert.equal(c.animation, "dw-float 2400ms ease-in-out 0ms infinite, dw-sprite 667ms steps(8, jump-none) infinite");
  assert.match(toSinglePage(doc, "x"), /@keyframes dw-fade-up/);
  assert.match(toScreenPage(doc, doc.screens[0]), /\*\{animation:none!important\}/);
  assert.match(toReact(doc).find((f) => f.path === "tokens.css")!.content, /@keyframes dw-sprite/);
  assert.match(toMarkup(doc, coin, 0), /animate="float 2400" sprite="8 frames 12 fps"|sprite="8 frames 12 fps"[^>]*animate="float 2400"/);
  assert.throws(() => parseMarkup(doc, `<Rect w="1" h="1" animate="bounce"/>`), /fade \| fade-up/);
  assert.throws(() => parseMarkup(doc, `<Rect w="1" h="1" sprite="1 frames"/>`), /picture strip/);
});

test("text on a path: a seal round a circle, a title on an arc, a wave; it needs a box", () => {
  const doc = emptyDoc();
  const [f] = parseMarkup(doc, `<Frame w="400" h="300"><Text w="200" h="200" onPath="circle" size="16" letterSpacing="4" color="#fff">GUILD OF HUNTERS</Text><Text w="300" h="100" onPath="arc 200" size="40">Mistwood</Text></Frame>`);
  const [seal, arc] = f.children!;
  const html = textHtml(seal);
  assert.match(html, /<path id="dwtp\d+" d="M100 181.6 A81.6 81.6 0 0 1 100 18.4 A81.6 81.6 0 0 1 100 181.6"/);
  assert.match(html, /<textPath href="#dwtp\d+" startOffset="50%" text-anchor="middle">GUILD OF HUNTERS<\/textPath>/);
  assert.match(textHtml(arc), /d="M0 [\d.]+ A200 200 0 0 1 300 [\d.]+"/);
  assert.match(toMarkup(doc, seal, 0), /onPath="circle"/);
  assert.throws(() => parseMarkup(doc, `<Text onPath="circle" size="12">x</Text>`), /needs w and h/);
  assert.throws(() => parseMarkup(doc, `<Text w="10" h="10" onPath="spiral">x</Text>`), /"arc 140"/);
});

test("hover and press go to exported pages and React as data attributes with one sheet", () => {
  const { doc } = applyOps(emptyDoc(), [{ op: "screen", name: "H", w: 300, h: 200, markup: `<Col fill="#fff"><Row name="Buy" h="48" pad="0 24" radius="24" fill="#111" align="center" hover="lift" press="shrink"><Text size="16" color="#fff">Buy now</Text></Row></Col>` }]);
  const page = toSinglePage(doc, "x");
  assert.match(page, /data-name="Buy" data-hover="lift" data-press="shrink"/);
  assert.match(page, /\[data-hover=lift\]:hover\{translate:0 -3px/);
  const react = toReact(doc);
  assert.match(react.map((f) => f.content).join("\n"), /data-hover="lift" data-press="shrink"/);
  assert.match(react.find((f) => f.path === "tokens.css")!.content, /\[data-press=shrink\]:active/);
  assert.match(toMarkup(doc, doc.screens[0].children![0], 0), /hover="lift" press="shrink"/);
  assert.doesNotMatch(toSinglePage(applyOps(emptyDoc(), [{ op: "screen", name: "P", w: 10, h: 10, markup: `<Rect w="10" h="10" fill="#000"/>` }]).doc, "y"), /data-hover/);
  assert.throws(() => parseMarkup(doc, `<Rect w="1" h="1" hover="wobble"/>`), /lift \| glow/);
});

test("an operation without op but with markup and a size is a screen; otherwise the error lists the ops", () => {
  const { doc } = applyOps(emptyDoc(), [{ name: "Kasir", w: 390, h: 844, markup: `<Col fill="#fff"><Text size="14">Kasir</Text></Col>` } as unknown as Op]);
  assert.equal(doc.screens[0].name, "Kasir");
  assert.throws(() => applyOps(emptyDoc(), [{ name: "x" } as unknown as Op]), /each operation needs "op": screen, component/);
});

test("op pencil: points become a few smooth curves in the parent, like the pencil tool", () => {
  const wobble = Array.from({ length: 60 }, (_, i) => [10 + i * 4, 100 + Math.sin(i / 6) * 30 + (i % 2)] as [number, number]);
  const { doc } = applyOps(emptyDoc(), [
    { op: "screen", name: "S", w: 300, h: 200, markup: `<Col fill="#fff" pad="16"><Text size="14">Tap here</Text></Col>` },
    { op: "pencil", name: "S", points: wobble, stroke: "#c2553a", width: 4 },
  ]);
  const v = doc.screens[0].children!.at(-1)!;
  assert.equal(v.type, "vector");
  assert.equal(v.absolute, true, "over an auto layout it is placed by hand");
  assert.deepEqual([v.stroke, v.strokeW], ["#c2553a", 4]);
  const curves = (v.path!.match(/C/g) ?? []).length;
  assert.ok(curves >= 2 && curves <= 12, String(curves));
  assert.throws(() => applyOps(doc, [{ op: "pencil", name: "S", points: [[1, 1]] }]), /at least 2/);
});

test("a slice marks an area to export: kept in markup, left out of pages, its view is its screen's area", () => {
  const { doc } = applyOps(emptyDoc(), [{ op: "screen", name: "Quest", w: 300, h: 400, markup: `<Frame fill="#f4f1ea"><Rect name="Hero" x="20" y="60" w="260" h="160" fill="#8a6440"/><Slice name="hero" x="20" y="60" w="260" h="160" export="png 3"/></Frame>` }]);
  const s = doc.screens[0];
  const slice = s.children!.find((c) => c.slice)!;
  assert.deepEqual(slice.slice, { format: "png", scale: 3 });
  assert.match(toMarkup(doc, s, 2), /<Slice id="[^"]+" name="hero" w="260" h="160" x="20" y="60" export="png 3"\/>/);
  assert.doesNotMatch(toSinglePage(doc, "x"), /data-name="hero"/);
  assert.match(toSinglePage(doc, "x"), /data-name="Hero"/);
  const view = sliceView(doc, slice)!;
  assert.deepEqual([view.w, view.h, view.clip], [260, 160, true]);
  assert.deepEqual([view.children![0].x, view.children![0].y], [-20, -60]);
  assert.throws(() => parseMarkup(doc, `<Rect w="1" h="1" export="png"/>`), /for a <Slice>/);
});

test("a pencil stroke keeps its samples, so the Inspector can smooth it again in place", () => {
  const wobble = Array.from({ length: 60 }, (_, i) => [10 + i * 4, 100 + Math.sin(i / 6) * 30 + (i % 2) * 2] as [number, number]);
  const { doc } = applyOps(emptyDoc(), [
    { op: "screen", name: "S", w: 300, h: 200, markup: `<Frame fill="#fff"/>` },
    { op: "pencil", name: "S", points: wobble, smooth: 60 },
  ]);
  const v = doc.screens[0].children![0];
  assert.equal(v.pencil!.samples.length, 60);
  const smooth = (v.path!.match(/C/g) ?? []).length;
  const before = [v.x, v.y];
  resmooth(v, 0);
  const rough = (v.path!.match(/[CL]/g) ?? []).length;
  assert.ok(rough > smooth, `${rough} > ${smooth}`);
  assert.equal(v.pencil!.smooth, 0);
  assert.ok(Math.abs(v.x - before[0]) < 3 && Math.abs(v.y - before[1]) < 5, "stays where it was");
});

test("tidy panel: copies sit under their screen, components group by family, look-alikes merge", () => {
  const btn = (n: string, w = 120) => ({ op: "component", name: n, markup: `<Row name="${n}" w="${w}" h="44" fill="#111"><Text size="14" color="#fff">${n}</Text></Row>` }) as Op;
  const scr = (n: string, more = "") => ({ op: "screen", name: n, w: 200, h: 200, markup: `<Col fill="#fff">${more}</Col>` }) as Op;
  const { doc } = applyOps(emptyDoc(), [
    btn("Button"), btn("Primary button"), btn("Button 2"), btn("Card", 300), btn("Product card", 300), btn("Chip", 60),
    scr("Welcome", "<Button/><Button/><PrimaryButton/>"), scr("Welcome copy"), scr("Cart"), scr("Cart 2"), scr("Done"),
  ]);
  const groups = screenGroups(doc.screens);
  assert.deepEqual(groups.map((g) => [g.screen.name, g.copies.map((c) => c.name)]), [["Welcome", ["Welcome copy"]], ["Cart", ["Cart 2"]], ["Done", []]]);
  const uses = usage(doc);
  const { groups: fams, others } = families(doc.components!, uses);
  assert.deepEqual(fams.map((f) => [f.name, f.members.map((m) => m.c.name)]), [["Button", ["Button", "Primary button", "Button 2"]], ["Card", ["Card", "Product card"]]]);
  assert.ok(fams[0].alike && fams[0].members.find((m) => m.c.name === "Button 2")!.alike);
  assert.deepEqual(others!.members.map((m) => m.c.name), ["Chip"]);
  assert.match(tidyText(doc, uses), /2 screen copies; components that look alike: Button ×3, Card ×2; 4 components unused/);
  const keep = doc.components!.find((c) => c.name === "Button")!.id;
  const drop = doc.components!.filter((c) => c.name !== "Button" && words(c.name).includes("button")).map((c) => c.id);
  assert.equal(mergeComponents(doc, keep, drop), 1);
  assert.equal(usage(doc).get(keep), 3);
  assert.equal(doc.components!.filter((c) => words(c.name).includes("button")).length, 1);
});

test("spaces beside a span are kept; CSS-style attribute names are understood", () => {
  const doc = emptyDoc();
  const [t] = parseMarkup(doc, `<Text size="30">Mau seduh <Span italic="true">apa</Span> hari ini?</Text>`);
  assert.equal(t.text, "Mau seduh apa hari ini?");
  assert.deepEqual(t.runs!.map((r) => r.text), ["Mau seduh ", "apa", " hari ini?"]);
  const [u] = parseMarkup(doc, `<Text fontFamily="Lora" fontSize="18" fontWeight="700">\n  Hello   world\n</Text>`);
  assert.deepEqual([u.text, u.fontFamily, u.fontSize, u.fontWeight], ["Hello world", "Lora", 18, 700]);
});

test("drink and food stand-ins: a cup and a plate from above, on a warm table", () => {
  const doc = emptyDoc();
  const [f] = parseMarkup(doc, `<Col><Rect name="Cup" w="160" h="160" art="drink 2"/><Rect name="Plate" w="160" h="160" art="food 1"/></Col>`);
  const [cup, plate] = f.children!;
  assert.deepEqual(cup.art, { kind: "drink", seed: 2 });
  const bg = css(cup, f, doc)["background-image"] ?? "";
  assert.match(bg, /#fbfaf7 0 27%/);
  assert.match(bg, /linear-gradient\(\d+deg, #f1ebe1, #d9c8ac\)$/);
  assert.match(css(plate, f, doc)["background-image"] ?? "", /#fbfaf7 0 33%/);
});

test("icons: each Lucide shape starts where it should, and its pairs stay relative", () => {
  // A joined relative "m" moved arrow heads off their shafts; an "M" in its place turned the
  // following pairs into absolute lines (search got crossed out). "M0 0m…" is both right.
  assert.equal(ICON_PATHS["arrow-right"], "M5 12h14M0 0m12 5 7 7-7 7");
  assert.equal(ICON_PATHS["search"], "M3 11a8 8 0 1 0 16 0a8 8 0 1 0 -16 0M0 0m21 21-4.3-4.3");
  // Every shape after the first that moves relatively starts from the origin.
  const bad = Object.entries(ICON_PATHS).filter(([, d]) => /(?<!M0 0)(?<=[\d.zZ])m-?[\d.]/.test(d));
  assert.ok(bad.length < 25, `${bad.length} icons join a relative move: ${bad.slice(0, 3).map(([k]) => k).join(", ")}`);
});

test("a row with space-between and no width fills its parent, so its ends can spread", () => {
  const doc = emptyDoc();
  const [f] = parseMarkup(doc, `<Col w="900"><Row justify="space-between"><Text size="12">Left</Text><Text size="12">Right</Text></Row><Row w="200" justify="space-between"><Text size="12">a</Text></Row><Row gap="8"><Text size="12">b</Text></Row></Col>`);
  assert.deepEqual(f.children!.map((c) => c.sizeW), ["fill", "fixed", "hug"]);
});

test("objects and photos by name: fetched once before the markup, the credit kept on the layer", async () => {
  clearAssets();
  const asked: string[] = [];
  const backend = {
    assetObject: async (path: string) => (asked.push(`object ${path}`), "data:image/png;base64,iVBORw0KGgo="),
    assetPhotos: async (q: string) => (asked.push(`photos ${q}`), [{ id: "de441509-2e6d-425a-8fe9-042c9847ce81", title: "latte art", creator: "Phil Denton", license: "by-sa", license_version: "2.0" }]),
    assetPhoto: async (id: string) => (asked.push(`photo ${id}`), "data:image/jpeg;base64,/9j/4AAQ"),
  } as unknown as Backend;
  assert.equal(findObject("coffee"), "hot beverage");
  assert.equal(findObject("Croissant"), "croissant");
  assert.equal(findObject("zzzz"), null);
  const ops = [{ op: "screen", name: "S", w: 390, h: 400, markup: `<Col><Image w="60" h="60" src="object:coffee"/><Frame w="fill" h="200" src="photo:Latte  Art"/><Image w="60" h="60" src="object:coffee"/></Col>` }] as Op[];
  const credits = await resolveAssets(backend, ops);
  assert.deepEqual(asked, ["object Hot beverage/3D/hot_beverage_3d.png", "photos latte art", "photo de441509-2e6d-425a-8fe9-042c9847ce81"]);
  assert.match(credits[0], /"latte art" by Phil Denton, BY-SA 2\.0 \(Openverse\)/);
  const { doc } = applyOps(emptyDoc(), ops);
  const [obj, photo] = doc.screens[0].children!;
  assert.equal(obj.imageFit, "contain");
  assert.match(photo.credit ?? "", /Phil Denton/);
  assert.match(toMarkup(doc, obj, 0), /src="object:coffee"/);
  await assert.rejects(resolveAssets(backend, [{ op: "screen", name: "T", w: 10, h: 10, markup: `<Image w="9" h="9" src="object:qwertyuiop"/>` }]), /no such 3D object/);
});

test("forms small models write are understood instead of costing a turn", () => {
  const doc = emptyDoc();
  const [f] = parseMarkup(doc, `<Col pad="34 20 55" fill="linear 180 #2a211b00 #2a211be0"><Frame name="Sheet" w="390" h="200" radius="26 26 0 0" fill="#fff"/><Row strokeW="1" stroke="#ddd" strokeSides="b"><Text size="14" textAlign="end">Rp 26.000</Text></Row><Text size="16">Kopi <Span family="Lora" italic="true">susu</Span></Text></Col>`);
  assert.deepEqual(f.layout!.pad, [34, 20, 55, 20]);
  assert.equal(f.gradient?.kind, "linear");
  const [sheet, row, t] = f.children!;
  assert.deepEqual(sheet.radii, [26, 26, 0, 0]);
  assert.equal(css(sheet, f, doc)["border-radius"], "26px 26px 0px 0px");
  assert.match(toMarkup(doc, sheet, 0), /radius="26 26 0 0"/);
  assert.deepEqual(row.strokeSides, [0, 0, 1, 0]);
  assert.equal(row.children![0].textAlign, "right");
  assert.equal(t.runs![1].family, "Lora");
  assert.throws(() => applyOps(emptyDoc(), [{ op: "screen", name: "S", w: 100, h: 100, markup: `<Col fill="#fff"><Frame name="Isi" w="10" h="10"/></Col>` }, { op: "add", parent: "Konten", markup: `<Rect w="1" h="1"/>` }]), /Frames: S \(.*\), Isi \(/);
});

test("a photo is taken only when its title or tags show the thing asked for", async () => {
  clearAssets();
  assert.equal(relevance({ id: "x", title: "Princeton Inc magazine", tags: ["poster"] }, ["kintamani", "honey"]), 0);
  assert.equal(relevance({ id: "x", title: "Coffee beans close up", tags: ["roast", "arabica"] }, ["roasted", "coffee", "beans"]), 4);
  // One shared word is not enough (a shop got cadets and a razor blade, 2026-11-09).
  assert.equal(relevance({ id: "x", title: "Cadets at the breakfast table", tags: ["military", "school"] }, ["ceramic", "bowls", "breakfast", "table"]), 0);
  assert.equal(relevance({ id: "x", title: "Gillette blade", tags: ["razor", "plate", "metal"] }, ["ceramic", "serving", "plate"]), 0);
  assert.equal(relevance({ id: "x", title: "Handmade ceramic plates", tags: ["pottery", "serving"] }, ["ceramic", "serving", "plate"]), 5);
  assert.equal(relevance({ id: "x", title: "Comfortable chair", tags: [] }, ["table"]), 0);
  const backend = {
    assetPhotos: async () => [{ id: "de441509-2e6d-425a-8fe9-042c9847ce81", title: "Old portrait", tags: ["woman"] }],
    assetPhoto: async () => "data:image/jpeg;base64,/9j/4AAQ",
  } as unknown as Backend;
  await assert.rejects(resolveAssets(backend, [{ op: "screen", name: "S", w: 10, h: 10, markup: `<Frame w="9" h="9" src="photo:oat milk barista"/>` }]), /no photo that shows it; use src="object:/);
});

test("a reference read out in words: background, ink and the brand accent from the pixels", () => {
  // 100 pixels: 70 off-white, 12 dark brown text, 10 orange, 8 teal.
  const px = new Uint8ClampedArray(400);
  const put = (from: number, to: number, c: number[]) => { for (let i = from; i < to; i++) px.set([...c, 255], i * 4); };
  put(0, 70, [252, 250, 247]);
  put(70, 82, [55, 23, 3]);
  put(82, 92, [242, 101, 34]);
  put(92, 100, [41, 189, 236]);
  const words = readPalette(px);
  assert.match(words, /background #fcfaf7/);
  assert.match(words, /ink #371703/);
  assert.match(words, /accent #f26522 \(orange\), second accent #29bdec \(teal\)/);
  assert.match(words, /light, warm, saturated/);
});

test("text laid on a photo gets a scrim under it, from the side it sits on, unless the agent painted one", async () => {
  clearAssets();
  const backend = {
    assetPhotos: async () => [{ id: "de441509-2e6d-425a-8fe9-042c9847ce81", title: "salad bowl", tags: ["salad"] }],
    assetPhoto: async () => "data:image/jpeg;base64,/9j/4AAQ",
  } as unknown as Backend;
  const ops = [{ op: "screen", name: "S", w: 390, h: 300, markup: `<Col><Frame name="Low" w="350" h="220" src="photo:salad bowl"><Text x="20" y="150" size="24" color="#ffffff">Sambal ijo</Text></Frame><Frame name="Mine" w="350" h="220" src="photo:salad bowl" fills="#00000080"><Text x="20" y="150" size="24" color="#ffffff">x</Text></Frame><Frame name="Bare" w="350" h="220" src="photo:salad bowl"/></Col>` }] as Op[];
  await resolveAssets(backend, ops);
  const { doc } = applyOps(emptyDoc(), ops);
  const [low, mine, bare] = doc.screens[0].children!;
  assert.match(gradientText(low.fills![0].gradient!), /^linear 180 #00000000@0 #00000000@38 #00000099@68 #000000cc@100$/);
  assert.equal(mine.fills!.length, 1, "the agent's own paint is kept");
  assert.equal(bare.fills, undefined, "no text, no scrim");
});

test("<CategoryTile> is a 3D object on a soft tile with its label, fetched like src=object", async () => {
  clearAssets();
  const asked: string[] = [];
  const backend = { assetObject: async (p: string) => (asked.push(p), "data:image/png;base64,iVBORw0KGgo=") } as unknown as Backend;
  const ops = [{ op: "screen", name: "S", w: 390, h: 200, markup: `<Row gap="16"><CategoryTile object="pizza" label="Pizza"/><CategoryTile object="coffee" label="Kopi" shape="circle" tint="#f6e3cf" size="64"/></Row>` }] as Op[];
  await resolveAssets(backend, ops);
  assert.deepEqual(asked, ["Pizza/3D/pizza_3d.png", "Hot beverage/3D/hot_beverage_3d.png"]);
  const { doc } = applyOps(emptyDoc(), ops);
  const [pizza, kopi] = doc.screens[0].children!;
  const [tile, label] = pizza.children!;
  assert.deepEqual([tile.w, tile.radius, label.text], [72, 20, "Pizza"]);
  assert.equal(tile.children![0].imageFit, "contain");
  assert.deepEqual([kopi.children![0].radius, kopi.children![0].fill], [32, "#f6e3cf"]);
  assert.throws(() => parseMarkup(doc, `<CategoryTile label="x"/>`), /needs object=/);
});

test("a clickable prototype: link and transition kept in markup, the page shows one screen and taps go", () => {
  const { doc } = applyOps(emptyDoc(), [
    { op: "screen", name: "Beranda", w: 390, h: 400, markup: `<Col fill="#fff"><Row name="Kartu" h="60" fill="#e8744f" link="Detail" transition="fade"><Text size="14">Sate</Text></Row></Col>` },
    { op: "screen", name: "Detail", w: 390, h: 400, markup: `<Col fill="#fff"><Row name="Kembali" w="44" h="44" fill="#eee" link="back"><Text size="14">x</Text></Row></Col>` },
  ]);
  const card = doc.screens[0].children![0];
  assert.deepEqual([card.link, card.transition], ["Detail", "fade"]);
  assert.match(toMarkup(doc, card, 0), /link="Detail" transition="fade"/);
  const page = toPrototypePage(doc, "P");
  assert.match(page, /<section class="proto on" data-screen="Beranda"/);
  assert.match(page, /<section class="proto" data-screen="Detail"/);
  assert.match(page, /data-link="Detail" data-transition="fade"/);
  assert.match(page, /data-link="back" data-transition="slide"/);
  assert.throws(() => parseMarkup(doc, `<Rect w="1" h="1" transition="zoom"/>`), /slide \/ fade \/ none/);
});

test("stagger plays a frame's animate on each child in turn", () => {
  const doc = emptyDoc();
  const [f] = parseMarkup(doc, `<Col stagger="80" animate="fade-up 400 delay 100"><Text size="14">a</Text><Text size="14">b</Text><Text size="14" animate="pop 300">c</Text></Col>`);
  assert.equal(f.animate, undefined);
  assert.deepEqual(f.children!.map((c) => [c.animate?.kind, c.animate?.delay ?? 0]), [["fade-up", 100], ["fade-up", 180], ["pop", 0]]);
  assert.match(toMarkup(doc, f, 2), /animate="fade-up 400 delay 180"/);
});

test("variant changes are read like markup: a stand-in by name draws, a wrong layer is told", () => {
  const variants = { Satu: { Foto: { art: "landscape 1" } }, Dua: { Foto: { art: "landscape 2", fill: "#ffffff" } } };
  const out = applyOps(emptyDoc(), [
    { op: "component", name: "Kartu", markup: `<Col name="Kartu" w="200"><Image name="Foto" w="200" h="100" art="landscape 1"/></Col>`, properties: [{ name: "gambar", type: "variant", default: "Satu", variants } as never] },
    { op: "screen", name: "S", w: 400, h: 400, markup: `<Col w="400" h="400"><Kartu gambar="Dua"/></Col>` },
  ]);
  const photo = resolved(out.doc, out.doc.screens[0]).children![0].children![0];
  assert.deepEqual(photo.art, { kind: "landscape", seed: 2 });
  assert.equal(photo.fill, "#ffffff");
  assert.ok(toSinglePage(out.doc, "x").length > 0);
  assert.throws(() => applyOps(emptyDoc(), [{ op: "component", name: "K", markup: `<Col name="K" w="20"><Rect name="A" w="10" h="10"/></Col>`, properties: [{ name: "v", type: "variant", default: "x", variants: { x: { B: { fill: "#000" } } } } as never] }]), /no layer "B" in K\. Its layers: K, A/);
});

test("Ring puts different items evenly round a circle, the leading shape on the line, spokes to each", () => {
  const doc = emptyDoc();
  const item = (t: string) => `<Col gap="10" align="center"><Frame w="96" h="96" radius="48"/><Text size="12">${t}</Text></Col>`;
  const [ring] = parseMarkup(doc, `<Ring radius="200" ring="#e8c07a 1" spokes="#e8c07a 1 from 100">${["A", "B", "C", "D", "E", "F", "G"].map(item).join("")}</Ring>`);
  const kids = ring.children!;
  assert.equal(kids.filter((k) => k.name === "Circle").length, 1);
  assert.equal(kids.filter((k) => k.name === "Spoke").length, 7);
  const cells = kids.filter((k) => k.layout);
  assert.equal(cells.length, 7);
  const c = ring.w / 2;
  // Each disc's centre: the cell's centre moved up by the label below it.
  const label = 12 * 1.35, drop = (96 + 10 + label) / 2 - 48;
  const dist = cells.map((k) => Math.hypot(k.x + k.w / 2 - c, k.y + k.h / 2 - drop - c));
  for (const d of dist) assert.ok(Math.abs(d - 200) < 0.1, `distance ${d}`);
  assert.ok(Math.abs(cells[0].x + cells[0].w / 2 - c) < 0.01, "the first item at the top");
  assert.throws(() => parseMarkup(doc, `<Ring radius="10"><Rect w="4" h="4"/></Ring>`), /20\.\.2000/);
  assert.throws(() => parseMarkup(doc, `<Ring spokes="1 2"><Rect w="4" h="4"/></Ring>`), /a colour first/);
});

test("a bare attribute reads as true, as in HTML", () => {
  const [t] = parseTags('<Text size="14" underline italic="false">Kenapa tiap Selasa?</Text>');
  assert.deepEqual(t.attrs, { size: "14", underline: "true", italic: "false" });
  assert.equal(t.kids[0], "Kenapa tiap Selasa?");
});

test("Alt inside a screen measures the four gaps to its edges", () => {
  const gaps = distances({ id: "a", x: 20, y: 100, w: 300, h: 40 }, { id: "s", x: 0, y: 0, w: 390, h: 844 });
  assert.deepEqual(gaps.map((g) => g.value), [20, 70, 100, 704]);
});
