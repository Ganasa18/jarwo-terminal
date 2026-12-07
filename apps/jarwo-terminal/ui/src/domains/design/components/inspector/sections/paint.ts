// Inspector sections for layered paint and hand-off (mockup kanvas-alat-lanjut.png):
// fills and strokes beyond the first, blend, smooth corners, texture, mask, the
// picture's stand-in and focus, a frame's layout grid, and exporting a layer.
import { el } from "@shared/helpers/dom";
import { ALIGNS, PATTERNS } from "../../../render/pattern/pattern";
import { ADJUSTS } from "../../../model/adjust";
import { BLENDS, ART_KINDS, type Paint, type StrokeLayer } from "../../../render/paint";
import type { DrawDoc, DrawNode, LayoutGrid } from "../../../model/document";
import { button, num, pair, section, select } from "../fields/fields";

export interface PaintHost {
  change(run: () => void): void;
  color(value: string, key: string, set: (v: string) => void, drop?: () => void): HTMLElement;
  doc(): DrawDoc;
  /** Writes a picture or an SVG of the layer to jarwo-export/. */
  exportLayer(n: DrawNode, format: "png" | "jpg" | "webp" | "svg", scale: number): void;
}

const BLEND_OPTIONS = BLENDS.map((b) => [b, b === "normal" ? "Normal" : b.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase())] as const);
const KINDS: [Paint["kind"], string][] = [["solid", "Solid"], ["linear", "Linear"], ["radial", "Radial"], ["angular", "Angular"], ["noise", "Noise"], ["pattern", "Pattern"]];
const TEXTURES: [string, string][] = [["", "None"], ["grain 10%", "Grain"], ["dots 10 #ffffff 20%", "Dots"], ["lines 120 #ffffff 15%", "Lines"], ["mesh #ff9a8b #a18cd1 #fbc2eb", "Mesh"]];

function x(title: string, run: () => void): HTMLButtonElement {
  const b = el("button", "dwp-x", "−");
  b.type = "button";
  b.title = title;
  b.addEventListener("click", run);
  return b;
}

/** Rows of the fills over the base fill, top first, for the Fill section. */
export function extraFills(h: PaintHost, n: DrawNode, shown: DrawNode): HTMLElement[] {
  const list = shown.fills ?? [];
  const write = (next: Paint[]) => h.change(() => (n.fills = next.length ? next : undefined));
  const rows: HTMLElement[] = list.map((p, i) => {
    const update = (patch: Partial<Paint>) => write(list.map((q, k) => (k === i ? { ...q, ...patch } : q)));
    const box = el("div", "dwp-effect");
    const head = el("div", "dwp-paint");
    head.append(select(KINDS, p.kind, (kind) => update({
      kind,
      gradient: kind === "linear" || kind === "radial" || kind === "angular" ? { kind, angle: 135, stops: [{ at: 0, color: p.color ?? "#ffffff" }, { at: 100, color: "#ffffff00" }] } : undefined,
      color: kind === "solid" || kind === "pattern" ? (kind === "pattern" ? "#f06595" : p.color ?? p.gradient?.stops[0]?.color ?? "#ffffff") : undefined,
      ...(kind === "pattern" ? { pattern: "watercolor", scale: 100, blend: "soft-light" } : { pattern: undefined }),
    })), x("Delete fill", () => write(list.filter((_, k) => k !== i))));
    box.append(head);
    if (p.kind === "solid") box.append(h.color(p.color ?? "#ffffff", `fill${i}c`, (v) => v && update({ color: v })));
    if (p.kind === "pattern") box.append(...patternRows(h, p, i, update));
    if (p.gradient) p.gradient.stops.forEach((s, k) => box.append(h.color(s.color, `fill${i}s${k}`, (v) => v && update({ gradient: { ...p.gradient!, stops: p.gradient!.stops.map((q, j) => (j === k ? { ...q, color: v } : q)) } }))));
    box.append(pair(num("%", Math.round((p.opacity ?? 1) * 100), `fill${i}o`, (v) => update({ opacity: Math.max(0, Math.min(100, v)) / 100 })), select(BLEND_OPTIONS, (p.blend ?? "normal") as (typeof BLENDS)[number], (v) => update({ blend: v === "normal" ? undefined : v }))));
    return box;
  });
  rows.push(button("Add fill on top", () => write([{ kind: "solid", color: "#ffffff", opacity: 0.2 }, ...list])));
  return rows;
}

/** Rows of the strokes after the first, for the Stroke section. */
export function extraStrokes(h: PaintHost, n: DrawNode, shown: DrawNode): HTMLElement[] {
  if (shown.type === "line" || shown.type === "vector" || shown.type === "text") return [];
  const list = shown.strokes ?? [];
  const write = (next: StrokeLayer[]) => h.change(() => (n.strokes = next.length ? next : undefined));
  const rows: HTMLElement[] = list.map((s, i) => {
    const update = (patch: Partial<StrokeLayer>) => write(list.map((q, k) => (k === i ? { ...q, ...patch } : q)));
    const box = el("div", "dwp-effect");
    box.append(h.color(s.color, `stroke${i}c`, (v) => v && update({ color: v }), () => write(list.filter((_, k) => k !== i))));
    box.append(pair(num("Weight", s.w, `stroke${i}w`, (v) => update({ w: Math.max(0, v) })), select([["inside", "Inside"], ["outside", "Outside"]], s.align ?? "inside", (v) => update({ align: v === "inside" ? undefined : v }))));
    return box;
  });
  if (shown.stroke) rows.push(button("Add stroke", () => write([...list, { color: "#ffffff66", w: 1 }])));
  return rows;
}

/** Blend, smooth corners, texture, mask. */
export function layerSection(h: PaintHost, n: DrawNode, shown: DrawNode): HTMLElement {
  const rows: HTMLElement[] = [];
  rows.push(pair(select(BLEND_OPTIONS, (shown.blend ?? "normal") as (typeof BLENDS)[number], (v) => h.change(() => (n.blend = v === "normal" ? undefined : v))), num("Smooth %", Math.round((shown.smooth ?? 0) * 100), "smooth", (v) => h.change(() => (n.smooth = Math.max(0, Math.min(100, v)) / 100 || undefined)))));
  if (shown.type !== "text" && shown.type !== "line" && shown.type !== "vector") {
    const known = TEXTURES.find(([v]) => v.split(" ")[0] === (shown.texture ?? "").split(" ")[0])?.[0] ?? "";
    rows.push(select(TEXTURES, known, (v) => h.change(() => (n.texture = v || undefined))));
  }
  const mask = el("label", "dwp-chk");
  const box = el("input");
  box.type = "checkbox";
  box.checked = !!shown.mask;
  box.addEventListener("change", () => h.change(() => (n.mask = box.checked || undefined)));
  mask.append(box, el("span", "", "Mask the layers above it"));
  rows.push(mask);
  const summary = [shown.blend, shown.smooth ? `smooth ${Math.round(shown.smooth * 100)}%` : "", shown.texture?.split(" ")[0], shown.mask ? "mask" : ""].filter(Boolean).join(" · ") || "Normal";
  return section("Layer", rows, undefined, summary);
}

/** The stand-in art, and where the picture is focused. */
export function pictureSection(h: PaintHost, n: DrawNode, shown: DrawNode): HTMLElement | null {
  if (shown.type === "text" || shown.type === "line" || shown.type === "vector") return null;
  const rows: HTMLElement[] = [];
  const art = shown.art;
  rows.push(pair(
    select([["", "No stand-in"], ...ART_KINDS.map((k) => [k, k[0].toUpperCase() + k.slice(1)] as const)] as [string, string][], art?.kind ?? "", (v) => h.change(() => (n.art = v ? { kind: v as (typeof ART_KINDS)[number], seed: art?.seed ?? 1 } : undefined))),
    num("Seed", art?.seed ?? 1, "artSeed", (v) => art && h.change(() => (n.art = { ...art, seed: Math.round(v) }))),
  ));
  if (shown.image) {
    if (shown.src) rows.push(el("span", "dwp-note", shown.src));
    const f = shown.focus ?? [50, 50];
    rows.push(pair(num("Focus X", f[0], "focusX", (v) => h.change(() => (n.focus = [v, f[1]]))), num("Focus Y", f[1], "focusY", (v) => h.change(() => (n.focus = [f[0], v])))));
    // Exposure … Shadows, two to a row, -100..100.
    const a = shown.adjust ?? {};
    const field = (k: (typeof ADJUSTS)[number]) => num(k[0].toUpperCase() + k.slice(1), a[k] ?? 0, `adj-${k}`, (v) => h.change(() => {
      const next = { ...(n.adjust ?? {}), [k]: Math.max(-100, Math.min(100, Math.round(v))) || undefined };
      n.adjust = Object.values(next).some(Boolean) ? next : undefined;
    }));
    for (let i = 0; i < ADJUSTS.length; i += 2) rows.push(pair(field(ADJUSTS[i]), ADJUSTS[i + 1] ? field(ADJUSTS[i + 1]) : el("span")));
    if (shown.adjust) rows.push(button("Reset adjustments", () => h.change(() => (n.adjust = undefined))));
  }
  return section("Picture", rows, undefined, shown.image ? shown.src ?? "Image" : art ? `${art.kind} ${art.seed}` : "None");
}

/** A frame's layout grid: columns, rows or squares, shown on the canvas. */
export function gridSection(h: PaintHost, n: DrawNode, shown: DrawNode): HTMLElement | null {
  if (shown.type !== "frame") return null;
  const g = shown.grids?.[0];
  if (!g) return section("Layout grid", [], { label: "+", run: () => h.change(() => (n.grids = [{ kind: "columns", count: 4, gutter: 16, margin: 16 }])) });
  const set = (patch: Partial<LayoutGrid>) => h.change(() => (n.grids = [{ ...g, ...patch }]));
  const head = el("div", "dwp-paint");
  head.append(select([["columns", "Columns"], ["rows", "Rows"], ["square", "Grid"]], g.kind, (kind) => set({ kind, size: kind === "square" ? g.size ?? 8 : g.size })), x("Delete grid", () => h.change(() => (n.grids = undefined))));
  const rows: HTMLElement[] = [head];
  if (g.kind === "square") rows.push(pair(num("Size", g.size ?? 8, "gridSize", (v) => set({ size: Math.max(2, v) })), el("span")));
  else rows.push(pair(num("Count", g.count, "gridCount", (v) => set({ count: Math.max(1, Math.round(v)) })), num("Gutter", g.gutter, "gridGutter", (v) => set({ gutter: Math.max(0, v) }))), pair(num("Margin", g.margin, "gridMargin", (v) => set({ margin: Math.max(0, v) })), el("span")));
  return section("Layout grid", rows, undefined, g.kind === "square" ? `Grid ${g.size}` : `${g.count} ${g.kind}`);
}

let exportFormat: "png" | "jpg" | "webp" | "svg" = "png";
let exportScale = 2;

/** Export this layer: format, scale, write. */
export function exportSection(h: PaintHost, n: DrawNode): HTMLElement {
  const fmt = el("div", "seg dwp-tabs");
  for (const [f, label] of [["png", "PNG"], ["jpg", "JPG"], ["webp", "WebP"], ["svg", "SVG"]] as const) {
    const b = el("button", f === exportFormat ? "on" : "", label);
    b.type = "button";
    b.addEventListener("click", () => {
      exportFormat = f;
      fmt.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
    });
    fmt.append(b);
  }
  const scale = select([["1", "1x"], ["2", "2x"], ["3", "3x"], ["4", "4x"]], String(exportScale) as "1" | "2" | "3" | "4", (v) => (exportScale = Number(v)));
  const go = button(`Export ${n.name}`, () => h.exportLayer(n, exportFormat, exportScale));
  go.classList.add("pri");
  return section("Export", [fmt, pair(scale, go)], undefined, `${exportFormat.toUpperCase()} ${exportScale}x`);
}

/** A slice (mockup kanvas-toolbar-grup.png, C): its picture's format and size, and the export. */
export function sliceSection(h: PaintHost, n: DrawNode): HTMLElement {
  const sl = n.slice!;
  const seg = <T extends string | number>(items: [T, string][], on: T, set: (v: T) => void) => {
    const g = el("div", "seg dwp-tabs");
    for (const [v, label] of items) {
      const b = el("button", v === on ? "on" : "", label);
      b.type = "button";
      b.addEventListener("click", () => h.change(() => set(v)));
      g.append(b);
    }
    return g;
  };
  const fmt = seg<"png" | "jpg" | "svg">([["png", "PNG"], ["jpg", "JPG"], ["svg", "SVG"]], sl.format, (v) => (n.slice = { ...sl, format: v }));
  const scale = seg<number>([[1, "1x"], [2, "2x"], [3, "3x"]], sl.scale, (v) => (n.slice = { ...sl, scale: v }));
  const go = button("Export slice", () => h.exportLayer(n, sl.format, sl.scale));
  go.classList.add("pri");
  return section("Slice", [fmt, scale, go], undefined, `${sl.format.toUpperCase()} ${sl.scale}x`);
}

/** A pattern fill: the tile, its colour, scale, spacing, alignment. */
function patternRows(h: PaintHost, p: Paint, i: number, update: (patch: Partial<Paint>) => void): HTMLElement[] {
  const gap = p.gap ?? [0, 0];
  return [
    pair(select(PATTERNS.map((k) => [k, k[0].toUpperCase() + k.slice(1)] as [string, string]), p.pattern ?? "watercolor", (v) => update({ pattern: v })), num("Seed", p.seed ?? 1, `fill${i}seed`, (v) => update({ seed: Math.max(0, Math.round(v)) }))),
    h.color(p.color ?? "#1d1f27", `fill${i}pc`, (v) => v && update({ color: v })),
    pair(num("Scale %", p.scale ?? 100, `fill${i}sc`, (v) => update({ scale: Math.max(5, v) })), select(ALIGNS.map((a) => [a, a.replace("-", " ")] as [string, string]), (p.align ?? "top-left") as (typeof ALIGNS)[number], (v) => update({ align: v === "top-left" ? undefined : v }))),
    pair(num("Spacing X %", gap[0], `fill${i}gx`, (v) => update({ gap: [Math.max(0, v), gap[1]] })), num("Y %", gap[1], `fill${i}gy`, (v) => update({ gap: [gap[0], Math.max(0, v)] }))),
  ];
}
