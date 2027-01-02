// What the rules of the document cannot see: a screen as it really lays out. It is
// built out of sight and measured, and whatever sticks out of its parent is told
// to the agent that wrote it, so a card does not end up with its text outside; so
// is text that something painted later covers. A layer placed by hand in a frame
// that clips is a decoration: cropping is meant. Also told: text too faint to
// read against what is behind it (WCAG AA, in each mode), and a shape that has
// the colour of what is behind it, so it does not show (a button on its screen),
// and an edge made to be seen (a stamp's bites, a torn edge, dashes) too close to
// the colour around it to see.
import { motionOf, tracksFor } from "../model/motion/motion";
import { textPathHtml } from "../render/textpath";
import { resolved } from "../model/components";
import { fontsReady, fontsUsed } from "../render/fonts";
import { isFree } from "../model/boxes";
import { css, walk, shapeHtml, outlineOverlay, styleText, tokenVars, type DrawDoc, type DrawNode } from "../model/document";

const TOLERANCE = 1;
const MAX_REPORTED = 12;
const FONT_WAIT_MS = 3000;
/** Text this much covered is hidden, not merely close. */
const COVERED = 0.15;
/** Display text this big still reads under a cup that stands on it, where its box lets things overlap. */
const BIG_TEXT = 40;
const BIG_COVERED = 0.35;
/** WCAG AA: normal text, and large text (18px, or 14px bold). */
const AA = 4.5;
const AA_LARGE = 3;
/** From a circle's box to the square inside it, each side. */
const ROUND_IN = 0.146;
/** A shape this much smaller than its parent is meant to be seen on it. */
const SHOWN_AREA = 0.8;
/** An edge effect is the point of its layer: at least this against what is around it. */
const EDGE = 2;
const EDGE_KINDS = ["stamp", "torn", "wrinkled", "rough", "brush"];

interface Overflow {
  /** "overlap": `layer` is text, covered by `parent`, which is painted over it.
   *  "contrast": text too faint on `parent`; "hidden": `layer` has the colour of `parent`. */
  kind?: "overlap" | "contrast" | "hidden" | "edge" | "broken" | "touching" | "cut";
  /** Edge: what the edge is ("stamp edge", "dashes"). */
  what?: string;
  /** Contrast: the ratio, and the mode it was found in. */
  ratio?: number;
  mode?: string;
  screen: string;
  layer: string;
  parent: string;
  /** How far, in px, and on which sides. */
  by: number;
  side: string;
  /** Out of a box of the layout, which does not move for its content. */
  box?: boolean;
}

/** A box may be tilted: its content is judged as if it stood straight (a turned outline is
 *  bigger than the layer, so everything in it would seem to stick out). */
const straight = (n: DrawNode) => (n.box && n.rotation ? { ...n, rotation: undefined } : n);

function build(doc: DrawDoc, n: DrawNode, parent: DrawNode | null, pairs: { n: DrawNode; parent: DrawNode; e: HTMLElement; up: HTMLElement }[], mode = "light"): HTMLElement {
  const e = document.createElement("div");
  const vars = !parent || n.mode ? tokenVars(doc, n.mode ?? mode) : {};
  // Measured at the end state: an entering layer would still be faded or moved.
  e.setAttribute("style", styleText({ ...vars, ...css(straight(n), parent, doc), ...(parent ? {} : { left: "0", top: "0" }), animation: "none" }));
  if (n.type === "text" && n.onPath) e.innerHTML = textPathHtml(n);
  else if (n.type === "text") e.textContent = n.text ?? "";
  // Drawn outlines and drawings too: the edge rule reads the dashes' colour, and text can lie on a drawing.
  else if (outlineOverlay(n) || n.type === "vector") e.innerHTML = shapeHtml(n);
  for (const k of n.type === "text" ? [] : (n.children ?? []).filter((c) => !c.slice)) {
    const child = build(doc, k, n, pairs, mode);
    pairs.push({ n: k, parent: n, e: child, up: e });
    e.append(child);
  }
  return e;
}

/** An element's box; painted letters (background-clip: text) without the room given for
 * their descenders, which their margin gives back. */
function boxOf(e: HTMLElement): { left: number; top: number; right: number; bottom: number; width: number; height: number } {
  const r = e.getBoundingClientRect();
  const st = getComputedStyle(e);
  // One value per background layer: "text, text".
  if (!/\btext\b/.test(st.backgroundClip || st.getPropertyValue("-webkit-background-clip"))) return r;
  const [t, rt, b, l] = [st.paddingTop, st.paddingRight, st.paddingBottom, st.paddingLeft].map(parseFloat);
  const box = { left: r.left + l, top: r.top + t, right: r.right - rt, bottom: r.bottom - b };
  return { ...box, width: box.right - box.left, height: box.bottom - box.top };
}

/** What shows of an element: its box cut by every parent that clips. */
function visible(e: HTMLElement): { left: number; top: number; right: number; bottom: number } {
  const r = boxOf(e);
  let { left, top, right, bottom } = r;
  for (let up = e.parentElement; up && up !== document.body; up = up.parentElement) {
    if (getComputedStyle(up).overflow === "visible") continue;
    const c = up.getBoundingClientRect();
    left = Math.max(left, c.left);
    top = Math.max(top, c.top);
    right = Math.min(right, c.right);
    bottom = Math.min(bottom, c.bottom);
  }
  return { left, top, right, bottom };
}

/** The box of the layout an element is in (or is), when that box may leave the grid. */
export function freeBoxes(pairs: { n: DrawNode; e: HTMLElement }[]): (e: HTMLElement) => DrawNode | undefined {
  const free = new Map<HTMLElement, DrawNode>(pairs.filter((p) => isFree(p.n)).map((p) => [p.e, p.n]));
  return (e) => {
    if (!free.size) return undefined;
    for (let up: HTMLElement | null = e; up; up = up.parentElement) if (free.has(up)) return free.get(up);
    return undefined;
  };
}

/** Small text and buttons a screen's edge cuts, in a box that may run off it: the picture may, they may not. */
function cutOff(screen: DrawNode, page: HTMLElement, pairs: { n: DrawNode; e: HTMLElement }[]): Overflow[] {
  const boxOfLayout = freeBoxes(pairs);
  const p = page.getBoundingClientRect();
  return pairs.flatMap(({ n, e }): Overflow[] => {
    const words = n.type === "text" && !!n.text?.trim() && parseFloat(getComputedStyle(e).fontSize) < BIG_TEXT;
    if (n.hidden || !(words || n.link || n.role === "primary" || n.role === "secondary") || !boxOfLayout(e)?.box?.free?.includes("edge")) return [];
    const c = boxOf(e);
    const over = ([["left", p.left - c.left], ["right", c.right - p.right], ["top", p.top - c.top], ["bottom", c.bottom - p.bottom]] as [string, number][]).filter(([, v]) => v > TOLERANCE);
    return over.length && c.width ? [{ kind: "cut", screen: screen.name, layer: n.name, parent: screen.name, by: Math.round(Math.max(...over.map(([, v]) => v))), side: over.map(([k]) => k).join(", ") }] : [];
  });
}

/** Text with something opaque or more text painted over it. */
function overlaps(screen: string, pairs: { n: DrawNode; e: HTMLElement }[]): Overflow[] {
  const out: Overflow[] = [];
  const shown = pairs.filter(({ n }) => !n.hidden && (!n.rotation || n.box));
  const boxOfLayout = freeBoxes(pairs);
  const over = shown.filter(({ n }) => n.type === "text" || !!n.fill || !!n.gradient || !!n.image);
  for (const t of shown) {
    if (t.n.type !== "text") continue;
    const a = boxOf(t.e);
    if (!a.width || !a.height) continue;
    for (const o of over) {
      if (o === t || !(t.e.compareDocumentPosition(o.e) & Node.DOCUMENT_POSITION_FOLLOWING) || o.e.contains(t.e) || t.e.contains(o.e)) continue;
      const whole = visible(o.e);
      // A round thing (an ellipse, a 3D object with empty corners) covers the middle of its box.
      const round = o.n.type === "ellipse" || !!(o.n.image && photos.get(o.n.image)?.cutout);
      const [dx, dy] = round ? [(whole.right - whole.left) * ROUND_IN, (whole.bottom - whole.top) * ROUND_IN] : [0, 0];
      const b = { left: whole.left + dx, right: whole.right - dx, top: whole.top + dy, bottom: whole.bottom - dy };
      const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      // Text over text: measured against the smaller one (a caption over a big title).
      const area = o.n.type === "text" ? Math.min(a.width * a.height, (b.right - b.left) * (b.bottom - b.top)) : a.width * a.height;
      const meant = [t.e, o.e].some((x) => boxOfLayout(x)?.box?.free?.includes("overlap")) && parseFloat(getComputedStyle(t.e).fontSize) >= BIG_TEXT;
      if (w <= 0 || h <= 0 || (w * h) / area < (meant ? BIG_COVERED : COVERED)) continue;
      out.push({ kind: "overlap", screen, layer: t.n.name, parent: o.n.name, by: Math.round(h), side: "" });
      break;
    }
  }
  return out;
}

const hasText = (n: DrawNode): boolean => n.type === "text" || (n.children ?? []).some(hasText);

type Rgb = [number, number, number, number];
const rgbOf = (c: string): Rgb | null => {
  const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/.exec(c);
  return m ? [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]] : null;
};
const luminance = ([r, g, b]: Rgb) => {
  const f = (v: number) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const ratioOf = (a: Rgb, b: Rgb) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

/** The solid colour behind an element, and whose it is; a picture or gradient: unknown.
 *  Behind is the nearest parent's background, unless something painted inside that
 *  parent before the element covers it (text over a cover picture, a sibling). */
/** The colours a background paints, when they can be known: a gradient's stops (an art
 *  stand-in is gradients too) over its colour; grain and textures (SVG data) are left aside.
 *  A photo: unknown. */
/** A photo made small, read before a lint runs: text laid on a busy photo was unreadable and
 *  passed (2026-11-08). `cutout`: its corners are empty (a 3D object), so its box is not all picture. */
interface Photo { w: number; h: number; px: Uint8ClampedArray; full: [number, number]; cutout: boolean }
const photos = new Map<string, Photo>();

/** A photo's tones under a part of its layer (the darker quarter, middle and lighter quarter of it):
 *  dark letters on a bright sky are fine whatever the ground below looks like. */
function tonesAt(photo: Photo, layer: DOMRect, size: string, place: string, r: DOMRect): Rgb[] | null {
  const [iw, ih] = photo.full;
  const cover = Math.max(layer.width / iw, layer.height / ih), contain = Math.min(layer.width / iw, layer.height / ih);
  const wide = /^([\d.]+)%/.exec(size);
  const k = size === "contain" ? contain : wide ? (layer.width * Number(wide[1])) / 100 / iw : cover;
  const at = place.split(/\s+/).map((v) => (v.endsWith("%") ? parseFloat(v) / 100 : 0.5));
  const left = layer.left + (layer.width - iw * k) * (at[0] ?? 0.5), top = layer.top + (layer.height - ih * k) * (at[1] ?? 0.5);
  const col = (x: number) => Math.max(0, Math.min(photo.w - 1, Math.floor(((x - left) / (iw * k)) * photo.w)));
  const line = (y: number) => Math.max(0, Math.min(photo.h - 1, Math.floor(((y - top) / (ih * k)) * photo.h)));
  const list: Rgb[] = [];
  for (let y = line(Math.max(r.top, layer.top)); y <= line(Math.min(r.bottom, layer.bottom)); y++)
    for (let x = col(Math.max(r.left, layer.left)); x <= col(Math.min(r.right, layer.right)); x++) {
      const i = (y * photo.w + x) * 4;
      if (photo.px[i + 3] > 127) list.push([photo.px[i], photo.px[i + 1], photo.px[i + 2], 1]);
    }
  if (!list.length) return null;
  list.sort((a, b) => luminance(a) - luminance(b));
  return [0.25, 0.5, 0.75].map((q) => list[Math.min(list.length - 1, Math.floor(q * list.length))]);
}

async function measurePhoto(url: string): Promise<void> {
  if (photos.has(url)) return;
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, 96 / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(img.width * k));
    c.height = Math.max(1, Math.round(img.height * k));
    const g = c.getContext("2d", { willReadFrequently: true });
    if (!g) return;
    g.drawImage(img, 0, 0, c.width, c.height);
    const px = g.getImageData(0, 0, c.width, c.height).data;
    const empty = (x: number, y: number) => px[(y * c.width + x) * 4 + 3] < 32;
    photos.set(url, { w: c.width, h: c.height, px, full: [img.width, img.height], cutout: [[0, 0], [c.width - 1, 0], [0, c.height - 1], [c.width - 1, c.height - 1]].every(([x, y]) => empty(x, y)) });
  } catch {
    // Unreadable: the text over it is not judged.
  }
}

/** The photos on these screens, measured so text over them can be judged. */
async function measurePhotos(screens: DrawNode[]): Promise<void> {
  const urls = new Set<string>();
  walk(screens, (n) => {
    if (n.image && /^data:image\/(png|jpe?g|webp)/.test(n.image)) urls.add(n.image);
  });
  await Promise.all([...urls].map(measurePhoto));
}

function paintedColours(st: CSSStyleDeclaration, layer: DOMRect, r: DOMRect): Rgb[] | null {
  const img = st.backgroundImage;
  // A photo with no gradient over it in the same layer: its tones, if measured.
  const photo = /url\("?(data:image\/(?:png|jpe?g|webp)[^")]*)"?\)/.exec(img);
  const read = photo && photos.get(photo[1]);
  if (photo && !/gradient\(/.test(img)) return read ? tonesAt(read, layer, st.backgroundSize, st.backgroundPosition, r) : null;
  if (/url\((?!"?data:image\/svg)/.test(img) && !/gradient\(/.test(img)) return null;
  const all = [...img.matchAll(/rgba?\([^)]*\)/g)].map((m) => rgbOf(m[0])).filter((c): c is Rgb => !!c && c[3] >= 0.5);
  const bg = rgbOf(st.backgroundColor);
  if (bg && bg[3] === 1) all.push(bg);
  return all.length ? all : null;
}

/** What a Vector draws in its box: its path, and the colours it is filled with. */
const drawnPath = (el: HTMLElement): SVGPathElement | null => el.querySelector(":scope > svg > path");
function pathColours(p: SVGPathElement): Rgb[] | null {
  const fill = getComputedStyle(p).fill;
  if (fill.startsWith("url(")) return [...(p.parentElement?.querySelectorAll("stop") ?? [])].map((s) => rgbOf(getComputedStyle(s).stopColor)).filter((c): c is Rgb => !!c && c[3] >= 0.5);
  const c = rgbOf(fill);
  return c && c[3] >= 0.5 ? [c] : null;
}

/** Whether a layer shows at a point: a round one not in its corners, a drawing only inside its line. */
function showsAt(o: HTMLElement, x: number, y: number): boolean {
  const b = visible(o);
  if (x < b.left || x > b.right || y < b.top || y > b.bottom) return false;
  const path = drawnPath(o);
  if (path) {
    const m = path.getScreenCTM();
    return !!m && getComputedStyle(path).fill !== "none" && path.isPointInFill(new DOMPoint(x, y).matrixTransform(m.inverse()));
  }
  if (getComputedStyle(o).borderTopLeftRadius !== "50%") return true;
  const r = o.getBoundingClientRect();
  return ((x - r.left - r.width / 2) / (r.width / 2)) ** 2 + ((y - r.top - r.height / 2) / (r.height / 2)) ** 2 <= 1;
}

function behind(e: HTMLElement, names: Map<HTMLElement, string>, painted: HTMLElement[], base = false, stops = false): { rgb: Rgb; name: string; all?: Rgb[] } | null {
  const r = e.getBoundingClientRect();
  const x = r.left + r.width / 2;
  const y = r.top + r.height / 2;
  const before = painted.filter((o) => o !== e && !o.contains(e) && !e.contains(o) && o.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING);
  const colourOf = (el: HTMLElement): { rgb: Rgb; name: string; all?: Rgb[] } | null | undefined => {
    const path = drawnPath(el);
    if (path) {
      const all = pathColours(path);
      return all?.length ? { rgb: all[0], name: names.get(el) ?? "", all } : undefined;
    }
    const st = getComputedStyle(el);
    const rgb = rgbOf(st.backgroundColor);
    // `stops`: text over a gradient or an art stand-in is judged against its worst colour.
    if (st.backgroundImage !== "none" && stops) {
      const all = paintedColours(st, el.getBoundingClientRect(), r);
      return all ? { rgb: all[0], name: names.get(el) ?? "", all } : null;
    }
    // `base`: a pattern or grain over a solid colour counts as that colour (near enough for an edge).
    if (st.backgroundImage !== "none" && !(base && rgb && rgb[3] === 1)) return null;
    if (!rgb || rgb[3] === 0) return undefined;
    return rgb[3] < 1 ? null : { rgb, name: names.get(el) ?? "" };
  };
  for (let up = e.parentElement; up; up = up.parentElement) {
    // The last thing painted inside this parent under the middle of the element.
    const under = before.filter((o) => up!.contains(o) && showsAt(o, x, y));
    for (let i = under.length - 1; i >= 0; i--) {
      const c = colourOf(under[i]);
      if (c !== undefined) return c;
    }
    const own = colourOf(up);
    if (own !== undefined) return own;
    if (!names.has(up)) break;
  }
  return null;
}

/** Faint text, and shapes that have the colour of what is behind them. */
function looks(screen: string, root: HTMLElement, rootName: string, pairs: { n: DrawNode; e: HTMLElement; up: HTMLElement }[], mode: string): Overflow[] {
  const out: Overflow[] = [];
  const names = new Map<HTMLElement, string>([[root, rootName], ...pairs.map((p): [HTMLElement, string] => [p.e, p.n.name])]);
  const painted = pairs.filter((p) => !p.n.hidden && p.n.type !== "text").map((p) => p.e);
  for (const { n, e, up } of pairs) {
    if (n.hidden || (n.opacity ?? 1) < 1) continue;
    const st = getComputedStyle(e);
    if (n.type === "text") {
      // Text on a path sits at a different height letter by letter: not lines.
      const broken = n.onPath ? null : brokenWord(e, st, n.text ?? "");
      if (broken) out.push({ kind: "broken", screen, layer: n.name, parent: names.get(up) ?? "", by: 0, side: "", what: broken, mode });
      // Painted letters (gradient, pattern, picture): no one colour to measure.
      if (n.gradient || n.fills?.length || n.image) continue;
      const fg = rgbOf(st.color);
      const bg = behind(e, names, painted, false, true);
      if (!fg || !bg || !n.text?.trim()) continue;
      // See-through text: what shows is its colour mixed with what is behind.
      const size = parseFloat(st.fontSize);
      const large = size >= 18 || (size >= 14 && Number(st.fontWeight) >= 700);
      // Over a gradient: the stop it reads worst on.
      const ratio = Math.min(...(bg.all ?? [bg.rgb]).map((c) => ratioOf([0, 1, 2].map((i) => fg[i] * fg[3] + c[i] * (1 - fg[3])).concat(1) as Rgb, c)));
      if (ratio < (large ? AA_LARGE : AA)) out.push({ kind: "contrast", screen, layer: n.name, parent: bg.name, by: 0, side: "", ratio: Math.floor(ratio * 100) / 100, mode });
      continue;
    }
    const edge = edgeLook(screen, n, e, st, behind(e, names, painted, true), mode);
    if (edge) {
      out.push(edge);
      continue;
    }
    if (!n.fill || n.stroke || n.gradient || n.image || n.effects?.length || n.shadow || st.backgroundImage !== "none") continue;
    const own = rgbOf(st.backgroundColor);
    const bg = behind(e, names, painted);
    const a = e.getBoundingClientRect();
    const b = up.getBoundingClientRect();
    if (!own || own[3] < 1 || !bg || a.width * a.height > SHOWN_AREA * b.width * b.height) continue;
    // Over something painted before it (a sheet over a photo): it shows there.
    const covers = pairs.some((o) => o.e !== e && !o.e.contains(e) && !e.contains(o.e) && (o.e.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING) && (o.n.fill || o.n.gradient || o.n.image) && (() => {
      const r = o.e.getBoundingClientRect();
      return r.left < a.right && r.right > a.left && r.top < a.bottom && r.bottom > a.top;
    })());
    if (!covers && own.slice(0, 3).every((v, i) => Math.abs(v - bg.rgb[i]) < 3)) out.push({ kind: "hidden", screen, layer: n.name, parent: bg.name, by: 0, side: "", mode });
  }
  return out;
}

/** A word split across lines (a chip too narrow for "Makanan"): more lines than words can make.
 *  The longest word is named. overflow-wrap: anywhere breaks it instead of letting it stick out. */
function brokenWord(e: HTMLElement, st: CSSStyleDeclaration, text: string): string | null {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (!words.length || /\n/.test(text)) return null;
  // The line boxes the text really took (a fixed height or painted-letter padding would mislead).
  const range = document.createRange();
  range.selectNodeContents(e);
  const tops = new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top / Math.max(1, parseFloat(st.fontSize) * 0.5))));
  const lines = tops.size;
  if (lines <= words.length) return null;
  return words.reduce((a, b) => (b.length > a.length ? b : a));
}

/** An edge effect that does not show: its colours too close to what is around it. */
function edgeLook(screen: string, n: DrawNode, e: HTMLElement, st: CSSStyleDeclaration, bg: { rgb: Rgb; name: string } | null, mode: string): Overflow | null {
  const own = rgbOf(st.backgroundColor);
  const tex = n.effects?.find((x) => x.type === "texture" && EDGE_KINDS.includes(x.kind ?? "torn"));
  if (tex && own && own[3] === 1 && bg) {
    const ratio = ratioOf(own, bg.rgb);
    if (ratio < EDGE) return { kind: "edge", what: `${tex.kind ?? "torn"} edge`, screen, layer: n.name, parent: bg.name, by: 0, side: "", ratio: Math.floor(ratio * 100) / 100, mode };
  }
  if (n.strokeDash && n.stroke) {
    const line = e.querySelector(":scope > svg > *");
    const stroke = line ? rgbOf(getComputedStyle(line).stroke) : null;
    // Outside, the dashes sit on what is behind; inside, on the layer's own fill.
    const against = n.strokeAlign === "outside" ? bg : own && own[3] === 1 ? { rgb: own, name: n.name } : bg;
    if (stroke && against) {
      const ratio = ratioOf(stroke, against.rgb);
      if (ratio < EDGE) return { kind: "edge", what: "dashes", screen, layer: n.name, parent: against.name, by: 0, side: "", ratio: Math.floor(ratio * 100) / 100, mode };
    }
  }
  return null;
}

/** Texts side by side with no space between ("UKURANWajib", "Rp 28.000500+ terjual"): a gap of
 *  under 2px on the same line reads as one word. */
export function touching(screen: string, pairs: { n: DrawNode; e: HTMLElement; up: HTMLElement }[], mode: string): Overflow[] {
  const out: Overflow[] = [];
  const byParent = new Map<HTMLElement, { n: DrawNode; r: DOMRect }[]>();
  for (const { n, e, up } of pairs) {
    if (n.type !== "text" || n.hidden || n.rotation || n.onPath || !n.text?.trim()) continue;
    const list = byParent.get(up) ?? [];
    list.push({ n, r: e.getBoundingClientRect() });
    byParent.set(up, list);
  }
  for (const list of byParent.values()) {
    for (const a of list) for (const b of list) {
      if (a === b) continue;
      const gap = b.r.left - a.r.right;
      const overlap = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      if (gap > -1 && gap < 2 && overlap > 0.5 * Math.min(a.r.height, b.r.height)) out.push({ kind: "touching", screen, layer: a.n.name, parent: b.n.name, by: 0, side: "", mode });
    }
  }
  return out;
}

/** What sticks out on these screens. */
export async function lintScreens(doc: DrawDoc, screens: DrawNode[]): Promise<Overflow[]> {
  if (!screens.length) return [];
  await fontsReady(fontsUsed(doc), FONT_WAIT_MS);
  await measurePhotos(screens.map((s) => resolved(doc, s) as DrawNode));
  const holder = document.createElement("div");
  holder.style.cssText = "position:fixed;left:-20000px;top:0;visibility:hidden;font-family:'DM Sans',system-ui,sans-serif";
  document.body.append(holder);
  const out: Overflow[] = [];
  for (const s of screens) {
    const pairs: { n: DrawNode; parent: DrawNode; e: HTMLElement; up: HTMLElement }[] = [];
    const page = build(doc, resolved(doc, s), null, pairs);
    holder.replaceChildren(page);
    for (const { n, parent, e, up } of pairs) {
      if (n.hidden || (n.rotation && !n.box) || isFree(n, "edge")) continue;
      // Placed by hand without text (a portrait breaking out of its card, a paper behind it): a
      // decoration, out on purpose, cut or not. Text placed out of its frame is still told.
      if ((!parent.layout || n.absolute) && !hasText(n) && !n.box) continue;
      const c = boxOf(e);
      const p = up.getBoundingClientRect();
      if (!c.width && !c.height) continue;
      const sides: [string, number][] = [["left", p.left - c.left], ["right", c.right - p.right], ["top", p.top - c.top], ["bottom", c.bottom - p.bottom]];
      // A clipping auto layout scrolls along its axis (cards in a row): that overflow is meant.
      const carousel = parent.layout && parent.clip && parent.layout.dir !== "grid" && pairs.some((q) => q.n === parent) ? (parent.layout.dir === "row" ? ["left", "right"] : ["top", "bottom"]) : [];
      // A layer a motion slides inside a clipping frame (a carousel's row of slides): meant too.
      const moving = parent.clip ? slidesOn(doc, n) : [];
      const over = sides.filter(([k, v]) => v > TOLERANCE && !carousel.includes(k) && !moving.includes(k));
      if (!over.length) continue;
      // The deepest one tells: a parent's own overflow is reported for itself.
      out.push({ screen: s.name, layer: n.name, parent: parent.name, by: Math.round(Math.max(...over.map(([, v]) => v))), side: over.map(([k]) => k).join(", "), ...(parent.box ? { box: true } : {}) });
    }
    out.push(...cutOff(s, page, pairs));
    out.push(...overlaps(s.name, pairs));
    out.push(...looks(s.name, page, s.name, pairs, "light"), ...touching(s.name, pairs, "light"));
    // Dark too, when the colours have a dark value: the same text can fail there.
    if (Object.values(doc.tokens ?? {}).some((t) => t.dark && t.dark !== t.light)) {
      const dark: typeof pairs = [];
      const night = build(doc, resolved(doc, s), null, dark, "dark");
      holder.replaceChildren(night);
      const seen = new Set(out.map((o) => `${o.kind}\0${o.layer}`));
      out.push(...looks(s.name, night, s.name, dark, "dark").filter((o) => !seen.has(`${o.kind}\0${o.layer}`)));
    }
    holder.replaceChildren();
  }
  holder.remove();
  return out;
}

/** A screen built out of sight, for measuring (domains/design/review/review.ts); removed after `use`. */
export async function measured<T>(doc: DrawDoc, s: DrawNode, use: (page: HTMLElement, pairs: { n: DrawNode; parent: DrawNode; e: HTMLElement; up: HTMLElement }[]) => T): Promise<T> {
  await fontsReady(fontsUsed(doc), FONT_WAIT_MS);
  const holder = document.createElement("div");
  holder.style.cssText = "position:fixed;left:-20000px;top:0;visibility:hidden;font-family:'DM Sans',system-ui,sans-serif";
  document.body.append(holder);
  try {
    const pairs: { n: DrawNode; parent: DrawNode; e: HTMLElement; up: HTMLElement }[] = [];
    const page = build(doc, resolved(doc, s), null, pairs);
    holder.append(page);
    return use(page, pairs);
  } finally {
    holder.remove();
  }
}

/** What `after` has that `before` did not. */
export function newOverflows(before: Overflow[], after: Overflow[]): Overflow[] {
  const key = (o: Overflow) => `${o.kind ?? ""}\0${o.mode ?? ""}\0${o.screen}\0${o.layer}\0${o.parent}`;
  const old = new Set(before.map(key));
  return after.filter((o) => !old.has(key(o)));
}

/** For the agent: what to fix, and how. */
export function overflowText(list: Overflow[]): string {
  if (!list.length) return "";
  const line = (o: Overflow) => {
    const where = o.mode === "dark" ? " in dark mode" : "";
    if (o.kind === "overlap") return `- ${o.screen}: text "${o.layer}" is covered by "${o.parent}"`;
    if (o.kind === "contrast") return `- ${o.screen}: text "${o.layer}" is hard to read on "${o.parent}"${where}: contrast ${o.ratio}:1, needs 4.5:1 (3:1 from 18px or 14px bold); over a photo: a dark gradient scrim under the text`;
    if (o.kind === "touching") return `- ${o.screen}: text "${o.layer}" touches "${o.parent}" with no space between: give their row a gap (8 or more) or join them in one text`;
    if (o.kind === "broken") return `- ${o.screen}: text "${o.layer}" breaks the word "${o.what}" across lines${o.parent ? ` in "${o.parent}"` : ""}: give it room (w="hug" on the text and its parent, shorter words, or a smaller size)`;
    if (o.kind === "edge") return `- ${o.screen}: the ${o.what} of "${o.layer}" is barely visible on "${o.parent}"${where}: contrast ${o.ratio}:1, needs ${EDGE}:1 (a lighter or darker fill or stroke, or a darker table under it)`;
    if (o.kind === "hidden") return `- ${o.screen}: "${o.layer}" has the same colour as "${o.parent}" behind it${where}, so it does not show`;
    if (o.kind === "cut") return `- ${o.screen}: "${o.layer}" is cut by the screen's edge by ${o.by}px (${o.side}): a picture may run off the edge, small text and buttons may not; move them inside`;
    if (o.box) return `- ${o.screen}: "${o.layer}" does not fit its box "${o.parent}" by ${o.by}px (${o.side}): shorten the text or make the box bigger with op layout; the other boxes do not move`;
    return `- ${o.screen}: "${o.layer}" sticks out of "${o.parent}" by ${o.by}px (${o.side})`;
  };
  const lines = list.slice(0, MAX_REPORTED).map(line);
  if (list.length > MAX_REPORTED) lines.push(`- and ${list.length - MAX_REPORTED} more`);
  return `\n\nOVERFLOW, OVERLAP or LOOKS from this change, fix only these and leave other screens alone (overflow: give the parent h="hug", or make room, a screen can be taller; contrast: a darker or lighter colour token; same colour: another fill, or a stroke):\n${lines.join("\n")}`;
}

/** Colours written as hex stay the same in every mode: how many on these screens. */
export function fixedColours(doc: DrawDoc, s: DrawNode): number {
  let count = 0;
  const visit = (n: DrawNode) => {
    for (const c of [n.fill, n.stroke, n.color]) if (c && !c.startsWith("$") && c !== "transparent") count++;
    n.children?.forEach(visit);
  };
  visit(resolved(doc, s));
  return count;
}

/** The sides a layer's motion slides it out of its parent: x moves it left and right, y up and down. */
function slidesOn(doc: DrawDoc, n: DrawNode): string[] {
  const m = motionOf(doc, n.motion?.name);
  if (!m) return [];
  const props = new Set(tracksFor(m, n).map((t) => t.prop));
  return [...(props.has("x") ? ["left", "right"] : []), ...(props.has("y") ? ["top", "bottom"] : [])];
}

/** A screen whose content runs past its bottom grows taller instead (it scrolls), and what was
 *  pinned to its bottom (a tab bar, a pay bar) moves down with it. An agent asked to add a part
 *  above another removed a third to make room (2026-11-09): with the screen growing, nothing
 *  needs to go. Returns notes for the agent. Never shrinks a screen. */
export async function growScreens(doc: DrawDoc, screens: DrawNode[]): Promise<string[]> {
  const notes: string[] = [];
  for (const s of screens) {
    if (!doc.screens.includes(s)) continue;
    const pinned = (n: DrawNode) => !!n.constraints && n.constraints.v === "bottom" || Math.abs(n.y + n.h - s.h) <= 2 && (n.absolute || !s.layout);
    const bottom = await measured(doc, s, (page, pairs) => {
      const top = page.getBoundingClientRect().top;
      let low = 0;
      for (const { n, e, parent } of pairs) {
        if (n.hidden) continue;
        // Content: words, pictures and what can be pressed, not decorations bleeding off the edge
        // nor bars pinned to the bottom.
        let up: HTMLElement | null = e;
        let skip = false;
        while (up && up !== page) {
          const k = pairs.find((p) => p.e === up)?.n;
          if (k && (k.absolute || !s.layout) && pinned(k) && up.parentElement === page) skip = true;
          up = up.parentElement;
        }
        if (skip) continue;
        // Parts in an auto layout flow are content too (a card below another); shapes placed by hand are decoration.
        const content = n.type === "text" || !!n.link || !!n.role || !!n.image || !!n.src || (!!parent?.layout && !n.absolute);
        if (!content) continue;
        low = Math.max(low, e.getBoundingClientRect().bottom - top);
      }
      return low;
    });
    if (bottom <= s.h + 2) continue;
    // Room under the content: the screen's own bottom padding, and the height of a pinned bar.
    const bars = (s.children ?? []).filter((c) => (c.absolute || !s.layout) && pinned(c));
    const barH = bars.length ? Math.max(...bars.map((c) => c.h)) : 0;
    const pad = s.layout?.pad[2] ?? 24;
    const next = Math.ceil((bottom + Math.max(pad, 16) + barH) / 4) * 4;
    if (next <= s.h) continue;
    const grow = next - s.h;
    for (const c of bars) c.y += grow;
    notes.push(`"${s.name}" grew from ${Math.round(s.h)} to ${next} tall so nothing is cut off: the screen scrolls${bars.length ? `; ${bars.map((b) => b.name).join(", ")} stayed pinned to the bottom` : ""}. Do not remove or shorten other parts to make room.`);
    s.h = next;
    s.sizeH = undefined;
  }
  return notes;
}

/** For the usability checks (domains/design/review/ux-weight.ts): colours as numbers and the solid colour behind an element. */
export type { Rgb };
export const colourOf = (c: string): Rgb | null => rgbOf(c);
export const contrastOf = (a: Rgb, b: Rgb): number => ratioOf(a, b);
export function backdropOf(e: HTMLElement, page: HTMLElement, pairs: { n: DrawNode; e: HTMLElement }[]): Rgb | null {
  const names = new Map<HTMLElement, string>([[page, ""], ...pairs.map((p): [HTMLElement, string] => [p.e, p.n.name])]);
  const painted = pairs.filter((p) => !p.n.hidden && p.n.type !== "text").map((p) => p.e);
  return behind(e, names, painted, true, false)?.rgb ?? null;
}
