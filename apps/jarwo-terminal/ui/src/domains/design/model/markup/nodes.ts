// Tags → layers: frames, text with its runs, component instances, repeaters,
// rings, pictures, and the built-in kit (kit/kit.ts).
import { assetPicture, isAssetSrc } from "../../references/assets";
import { REPEAT_ATTRS, repeatCopies, repeatSpec } from "../motion/repeat";
import { RING_ATTRS, ringLayout, ringSpec } from "../motion/ring";
import { settleMotion } from "../motion/motion";
import { componentOf } from "../components";
import { KIT_TAGS, kitMarkup } from "../../kit/kit";
import { type Paint } from "../../render/paint";
import { newId, pascal, resizeLayer, shape, walk, type DrawDoc, type DrawNode, type TextRun } from "../document";
import { BUILTIN, parseTags, number, type Tag } from "./tags";
import { gradientOf, layoutOf, setAttr, ATTRS } from "./attrs";
import { takeMotion } from "./serialize";

export function instanceOf(doc: DrawDoc, tag: Tag): DrawNode | null {
  const low = tag.name.toLowerCase();
  const c = (doc.components ?? []).find((x) => pascal(x.name).toLowerCase() === low);
  if (!c) return null;
  const n: DrawNode = { ...shape("instance", c.root.x, c.root.y, c.root.w, c.root.h), name: tag.attrs.name ?? c.name, component: c.id, sizeW: c.root.sizeW, sizeH: c.root.sizeH };
  applyInstanceAttrs(doc, n, tag.attrs);
  return n;
}

/** Layer.prop, a property of the component, or a plain attribute. */
export function applyInstanceAttrs(doc: DrawDoc, n: DrawNode, attrs: Record<string, string>): void {
  const c = componentOf(doc, n);
  for (const [key, v] of Object.entries(attrs)) {
    const dot = key.lastIndexOf(".");
    if (dot > 0) {
      const scratch: DrawNode = { id: "", type: "frame", name: "", x: 0, y: 0, w: 0, h: 0 };
      const prop = key.slice(dot + 1);
      if (!setAttr(scratch, prop, v)) throw new Error(`${key}: "${prop}" is unknown. Known: ${ATTRS}, text`);
      const { id: _id, type: _t, name: _n, x: _x, y: _y, w: _w, h: _h, ...changed } = scratch;
      const layer = key.slice(0, dot);
      n.over = { ...n.over, [layer]: { ...n.over?.[layer], ...changed } };
      continue;
    }
    const p = c?.props?.find((q) => q.name.toLowerCase() === key.toLowerCase());
    if (p) {
      if (p.type === "bool") (n.props ??= {})[p.name] = v !== "false";
      else {
        if (p.type === "variant" && !(v in (p.variants ?? {}))) throw new Error(`${key}="${v}": choose ${Object.keys(p.variants ?? {}).join(" / ")}`);
        (n.props ??= {})[p.name] = v;
      }
    } else if (c && textLayers(c.root).includes(key)) {
      // <Tombol Label="Pay"/>: the text of its layer "Label", as an agent writes it first.
      n.over = { ...n.over, [key]: { ...n.over?.[key], text: v } };
    } else if (!setAttr(n, key, v)) {
      const texts = c ? textLayers(c.root) : [];
      throw new Error(`<${c?.name ?? n.name}> has no "${key}". Its properties: ${(c?.props ?? []).map((q) => q.name).join(", ") || "none"}${texts.length ? `; its text layers: ${texts.join(", ")}` : ""}`);
    }
  }
}

/** The names of a component's text layers. */
export function textLayers(n: DrawNode): string[] {
  return [...(n.type === "text" ? [n.name] : []), ...(n.children ?? []).flatMap(textLayers)];
}

/** A meant line break while the markup's own white space is taken out (a private character: \s does not match it). */
const BREAK = String.fromCharCode(0xe000);

/** Text, or a <Span> in a <Text>; spaces around a span are kept as one. */
export function runOf(kid: Tag | string): TextRun {
  // A line that ends here: <br/>, or \n written out. The line breaks of the markup itself are only spaces.
  if (typeof kid === "string") return { text: kid.replace(/\s*\\n\s*/g, BREAK) };
  if (kid.name.toLowerCase() === "br") return { text: BREAK };
  if (kid.name.toLowerCase() !== "span") throw new Error(`<${kid.name}> cannot be inside <Text>: use <Span>`);
  const run: TextRun = { text: kid.kids.filter((k): k is string => typeof k === "string").join("").replace(/\s+/g, " ") };
  for (const [k, v] of Object.entries(kid.attrs)) {
    if (k === "weight") run.bold = Number(v) >= 600;
    else if (k === "bold") run.bold = v !== "false";
    else if (k === "italic") run.italic = v !== "false";
    else if (k === "color") run.color = v;
    else if (k === "size") run.size = number(k, v);
    else if (k === "family" || k === "fontFamily") run.family = v;
    else throw new Error(`<Span> has no "${k}". Known: bold italic color size family`);
  }
  return run;
}

const lines = (t: string) => t.replace(new RegExp(` *${BREAK} *`, "g"), "\n");

/** <Repeat> → a frame of copies of its one child (domains/design/model/motion/repeat.ts). */
export function repeatOf(doc: DrawDoc, tag: Tag): DrawNode {
  const kids = tag.kids.filter((k): k is Tag => typeof k !== "string");
  if (kids.length !== 1) throw new Error(`<Repeat> repeats one shape: put ${kids.length ? "them" : "it"} inside, one child (several: wrap them in a <Frame w h>)`);
  const spec = repeatSpec(tag.attrs);
  const { children, w, h } = repeatCopies(spec, () => nodeOf(doc, kids[0]), resizeLayer);
  const n = shape("frame", 0, 0, w, h);
  n.fill = undefined;
  n.name = "Repeat";
  n.children = children;
  for (const [k, v] of Object.entries(tag.attrs)) {
    if (REPEAT_ATTRS.includes(k)) continue;
    if (!setAttr(n, k, v)) throw new Error(`<Repeat> has no "${k}". Known: ${REPEAT_ATTRS.join(" ")}, and a frame's own (name x y fill …)`);
  }
  // A size given: the copies keep their places around its centre (radial) or from its corner.
  if (spec.mode === "radial" && (n.w !== w || n.h !== h)) for (const c of children) Object.assign(c, { x: Math.round((c.x + (n.w - w) / 2) * 100) / 100, y: Math.round((c.y + (n.h - h) / 2) * 100) / 100 });
  return n;
}

/** <Ring> → a frame with its children evenly round a circle, its ring and spokes (domains/design/model/motion/ring.ts). */
export function ringOf(doc: DrawDoc, tag: Tag): DrawNode {
  if (tag.kids.some((k) => typeof k === "string" && k.trim())) throw new Error("<Ring> cannot hold text: put each item in a tag (<Col><Icon/><Text>…</Text></Col>)");
  const kids = tag.kids.filter((k): k is Tag => typeof k !== "string");
  const spec = ringSpec(tag.attrs);
  const { children, w, h } = ringLayout(spec, kids.map((k) => nodeOf(doc, k)));
  const n = shape("frame", 0, 0, w, h);
  n.fill = undefined;
  n.name = "Ring";
  n.children = children;
  for (const [k, v] of Object.entries(tag.attrs)) {
    if (RING_ATTRS.includes(k)) continue;
    if (!setAttr(n, k, v)) throw new Error(`<Ring> has no "${k}". Known: ${RING_ATTRS.join(" ")}, and a frame's own (name x y w h fill …)`);
  }
  // A size given: the circle stays in its middle.
  if (n.w !== w || n.h !== h) for (const c of children) Object.assign(c, { x: Math.round((c.x + (n.w - w) / 2) * 100) / 100, y: Math.round((c.y + (n.h - h) / 2) * 100) / 100 });
  return n;
}

export function nodeOf(doc: DrawDoc, tag: Tag): DrawNode {
  const kind = BUILTIN[tag.name.toLowerCase()];
  if (tag.name.toLowerCase() === "repeat") return repeatOf(doc, tag);
  if (tag.name.toLowerCase() === "ring") return ringOf(doc, tag);
  if (!kind) {
    const inst = instanceOf(doc, tag);
    if (inst) return inst;
    const kit = KIT_TAGS.includes(tag.name.toLowerCase()) ? kitMarkup(tag.name, tag.attrs) : null;
    if (kit) {
      const made = parseTags(kit).map((t) => nodeOf(doc, t));
      if (made.length === 1) return made[0];
    }
    throw new Error(`<${tag.name}> is unknown. Use Frame, Row, Col, Grid, Group, Repeat, Ring, Rect, Image, Ellipse, Star, Polygon, Arrow, Vector, Line, Text, Icon, Chart, CategoryTile, Dots, Button, Field, EmptyState, StickyAction, TabBar, StatusBar, HomeIndicator${doc.components?.length ? `, or a component: ${doc.components.map((c) => pascal(c.name)).join(", ")}` : ""}`);
  }
  const n = shape(kind, 0, 0, 100, kind === "line" ? 0 : 100);
  if (kind === "frame") n.fill = undefined;
  if (kind === "rect" || kind === "ellipse") n.fill = undefined;
  const low = tag.name.toLowerCase();
  if (low === "row" || low === "col") layoutOf(n).dir = low === "row" ? "row" : "column";
  if (low === "grid") {
    layoutOf(n).dir = "grid";
    layoutOf(n).cols = 2;
  }
  if (low === "image") n.imageFit = "cover";
  if (low === "slice") Object.assign(n, { name: "Slice", slice: { format: "png", scale: 2 } });
  for (const [k, v] of Object.entries(tag.attrs)) {
    if (!setAttr(n, k, v)) throw new Error(`<${tag.name}> has no "${k}". Known: ${ATTRS}`);
  }
  settleMotion(n);
  // Text on a path is drawn in its box: it needs one.
  if (n.onPath && (tag.attrs.w === undefined || tag.attrs.h === undefined)) throw new Error(`<Text onPath="${n.onPath}"> needs w and h: the box the path is drawn in (a seal: w="160" h="160")`);
  // No size given: a frame with auto layout and text take the size of what is inside.
  if ((n.layout || kind === "text") && !n.onPath) {
    if (tag.attrs.w === undefined) n.sizeW = "hug";
    if (tag.attrs.h === undefined) n.sizeH = "hug";
  }
  // A row spreading its items to both ends means its parent's width: hugging, space-between does
  // nothing (a top bar stopped at 60% of a dashboard, 2026-11-07 bench).
  if (n.layout?.dir === "row" && n.layout.justify === "space-between" && tag.attrs.w === undefined) n.sizeW = "fill";
  if (kind === "text") {
    // <Text>words</Text>; small models also write <Text text="words"/>: both mean the same.
    if (tag.kids.length) {
      const runs = tag.kids.map(runOf).filter((r) => r.text !== "");
      if (runs.length) {
        runs[0].text = runs[0].text.trimStart();
        runs[runs.length - 1].text = runs[runs.length - 1].text.trimEnd();
      }
      const styled = runs.some((r) => Object.keys(r).length > 1);
      n.text = styled ? runs.map((r) => r.text).join("") : runs.map((r) => r.text).join("").replace(/\s+/g, " ").trim();
      if (styled) n.runs = runs.filter((r) => r.text !== "").map((r) => ({ ...r, text: lines(r.text) }));
      n.text = lines(n.text);
    } else if (tag.attrs.text === undefined) n.text = "";
    n.text ??= "";
    if (!n.text.trim() && !Object.keys(tag.attrs).some((k) => k.startsWith("$"))) throw new Error(`<${tag.name}${tag.attrs.name ? ` name="${tag.attrs.name}"` : ""}> is empty: put the words inside, <Text size="14">Kasir pagi</Text>`);
    if (tag.attrs.name === undefined) n.name = n.text.replace(/\n/g, " ").slice(0, 32) || "Text";
  } else {
    const kids = (tag.kids.filter((k) => typeof k !== "string") as Tag[]).filter((k) => !takeMotion(doc, k));
    if (tag.kids.some((k) => typeof k === "string")) throw new Error(`<${tag.name}> cannot hold text: use <Text>`);
    if (kids.length && kind !== "frame") throw new Error(`<${tag.name}> cannot have children: use Frame, Row or Col`);
    if (kind === "frame") n.children = kids.map((k) => nodeOf(doc, k));
    // stagger="80": the frame's animate plays on each child in turn, 80 ms apart (a list coming
    // in one row after another); the frame itself stays still. Written back on the children.
    if (kind === "frame" && n.stagger !== undefined) {
      const base = n.animate ?? { kind: "fade-up" as const, ms: 450 };
      (n.children ?? []).forEach((c, i) => {
        c.animate ??= { ...base, delay: (base.delay ?? 0) + i * n.stagger! };
      });
      n.animate = undefined;
      n.stagger = undefined;
    }
    // In a grid, what has no width fills its cell.
    if (n.layout?.dir === "grid") kids.forEach((k, i) => k.attrs.w === undefined && !k.attrs.absolute && (n.children![i].sizeW = "fill"));
    // A group is as big as what is in it.
    if (low === "group" && n.children?.length) {
      if (tag.attrs.w === undefined) n.w = Math.max(...n.children.map((c) => c.x + c.w));
      if (tag.attrs.h === undefined) n.h = Math.max(...n.children.map((c) => c.y + c.h));
    }
  }
  // Without a viewBox: the path was drawn at the layer's own size.
  if (n.path && !n.vb) n.vb = [n.w, n.h];
  // A picture by its source: the one the document already has (Buddy turns a
  // project file into the picture before it gets here).
  // A 3D object or a photo by name: fetched by kanvas_tulis before this (domains/design/references/assets.ts).
  if (n.src && !n.image && isAssetSrc(n.src)) {
    const a = assetPicture(n.src);
    if (!a) throw new Error(`src="${n.src}": the picture was not fetched (offline?); try again, or use art="…" as a stand-in`);
    n.image = a.url;
    if (a.credit) n.credit = a.credit;
    // A 3D object is shown whole, not cropped to fill.
    if (/^object:/i.test(n.src) && tag.attrs.fit === undefined) n.imageFit = "contain";
    // Text laid on a photo was unreadable again and again (2026-11-08): a scrim under it, unless
    // the agent painted something over the photo itself.
    if (/^photo:/i.test(n.src) && !n.fills?.length) {
      const scrim = photoScrim(n);
      if (scrim) n.fills = [scrim];
    }
  }
  if (n.src && !n.image) {
    const known = pictureOf(doc, n.src);
    if (!known) throw new Error(`src="${n.src}": no such picture. Use a path inside the workspace (e.g. assets/photo.jpg), or art="portrait 3" as a stand-in`);
    n.image = known;
  }
  n.id = newId();
  return n.type === "text" && n.layout ? chipOf(n) : n;
}

/** A Text with pad (and a fill or radius) is a chip: wrapped in a hugging Row that carries the
 *  box, so the padding shows. Text has no box of its own; "1J 24J 7H" ran together (2026-11-09). */
export function chipOf(t: DrawNode): DrawNode {
  const box = shape("frame", t.x, t.y, t.w, t.h);
  const pad = t.layout!.pad;
  Object.assign(box, { name: t.name, fill: t.fills?.length || t.gradient ? undefined : (t as { fill?: string }).fill, layout: { dir: "row" as const, gap: 0, pad, align: "center" as const, justify: "center" as const }, sizeW: "hug" as const, sizeH: "hug" as const });
  // What belongs to the box moves to it: its paint, edge, shape, place and what it does.
  for (const k of ["radius", "radii", "stroke", "strokeW", "strokeSides", "effects", "link", "transition", "hover", "press", "role", "absolute", "constraints", "rotation", "opacity", "motion", "animate"] as const) {
    if (t[k] !== undefined) {
      (box as unknown as Record<string, unknown>)[k] = t[k];
      delete (t as unknown as Record<string, unknown>)[k];
    }
  }
  delete (t as { fill?: string }).fill;
  t.layout = undefined;
  Object.assign(t, { x: 0, y: 0, sizeW: "hug", sizeH: "hug" });
  box.children = [t];
  return box;
}

/** Texts painted straight on a frame (not inside a card of their own), with where they sit. */
export function bareTexts(n: DrawNode, dy = 0): { t: DrawNode; y: number }[] {
  const out: { t: DrawNode; y: number }[] = [];
  for (const c of n.children ?? []) {
    if (c.hidden) continue;
    if (c.type === "text" && c.text?.trim()) out.push({ t: c, y: dy + c.y });
    // A card with its own fill protects what is in it; a plain group does not.
    else if (c.type === "frame" && !c.fill && !c.gradient && !c.image && !c.fills?.length) out.push(...bareTexts(c, dy + c.y));
  }
  return out;
}

/** Light text wants a dark scrim, dark text a light one; a token is taken as light (photos carry light text). */
export function isLightInk(c: string | undefined): boolean {
  const m = /^#([0-9a-f]{6})/i.exec(c ?? "");
  if (!m) return true;
  const v = parseInt(m[1], 16);
  const [r, g, b] = [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  return 0.299 * r + 0.587 * g + 0.114 * b > 140;
}

/** A gradient under the texts on a photo, from the side they sit on; null when there is no text. */
export function photoScrim(n: DrawNode): Paint | null {
  const texts = bareTexts(n);
  if (!texts.length) return null;
  const light = texts.filter((x) => isLightInk(x.t.color)).length * 2 >= texts.length;
  const ink = light ? "#000000" : "#ffffff";
  const h = n.h || 1;
  const top = Math.min(...texts.map((x) => x.y)) / h;
  const bottom = Math.max(...texts.map((x) => x.y + (x.t.h || 0))) / h;
  const pct = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 100);
  // Already about 60% dark where the text starts, 80% at the edge, faded out a third above it.
  let g: string;
  if (top > 0.45) g = `linear 180 ${ink}00 ${ink}00@${pct(top - 0.3)} ${ink}99@${pct(top)} ${ink}cc`;
  else if (bottom < 0.55) g = `linear 0 ${ink}00 ${ink}00@${pct(1 - bottom - 0.3)} ${ink}99@${pct(1 - bottom)} ${ink}cc`;
  else g = `linear 180 ${ink}80 ${ink}a6`;
  return { kind: "linear", gradient: gradientOf(g) };
}

/** A short, stable name for a picture that has no file: "picked/3f9a1c2b". */
export function pickedSrc(image: string): string {
  let h = 2166136261;
  for (let i = 0; i < image.length; i += Math.max(1, Math.floor(image.length / 4096))) h = Math.imul(h ^ image.charCodeAt(i), 16777619);
  return `picked/${(h >>> 0).toString(16).padStart(8, "0")}`;
}

export function pictureOf(doc: DrawDoc, src: string): string | undefined {
  let found: string | undefined;
  walk([...doc.screens, ...(doc.components ?? []).map((c) => c.root)], (n) => {
    if (!found && n.image && (n.src === src || pickedSrc(n.image) === src)) found = n.image;
  });
  return found;
}

/** Markup into layers. */
export function parseMarkup(doc: DrawDoc, src: string): DrawNode[] {
  return parseTags(src).filter((t) => !takeMotion(doc, t)).map((t) => nodeOf(doc, t));
}
