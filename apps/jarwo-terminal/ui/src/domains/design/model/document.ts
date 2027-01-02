// The design document of the Desain view's "Gambar" mode (Figma-like),
// saved as `.jarwo/designs/<name>.jdsgn`. After Koma's UI designer
// (aula-id/koma, Apache-2.0): screens are top-level frames on a canvas, a
// frame either places its children freely or lays them out (auto layout =
// CSS flex), and the agent is handed one screen, not the file. The CSS a
// node gets here is the same on the canvas and in the HTML an agent is
// given, so what the owner draws is what the agent sees. Version 2 (after
// FigCraft, MIT/Apache-2.0, feature ideas only): components used by many
// screens as instances (domains/design/model/components.ts), colour tokens with a light and
// a dark value, effects. An agent writes here too (domains/design/model/ops.ts).

import type { BoxMark } from "./boxes";
import { uniqueId } from "@shared/helpers/id";
import { type Ends, endsClip, endsOutline } from "../render/ends";
import { type Light, lightHtml } from "../render/light";
import { type Anim, type Hover, type Press, type Sprite, animCss } from "./motion/anim";
import { motionCss, type Motion, type MotionUse } from "./motion/motion";
import { textPathHtml } from "../render/textpath";
import { type StrokeDash, dashArray, dashHtml, dashOverlay } from "../render/dash";
import { fontStack } from "../render/fonts";
import type { Brief, RefThumb } from "../references/refs";
import type { Concept, ConceptOffer } from "../agent/concepts";
import { effectCss, profileMask } from "../render/effects";
import type { Scale } from "./scale";
import { adjustFilter, type Adjust } from "./adjust";
import { backgroundCss, maskCss, ringShadows, smoothCss, svgGradient, type Art, type Paint, type StrokeLayer } from "../render/paint";

export type DrawType = "frame" | "rect" | "ellipse" | "text" | "line" | "instance" | "star" | "polygon" | "arrow" | "vector";
export type Sizing = "fixed" | "fill" | "hug";

export interface Layout {
  dir: "row" | "column" | "grid";
  /** Grid: how many equal columns. */
  cols?: number;
  gap: number;
  /** Top, right, bottom, left. */
  pad: [number, number, number, number];
  /** Along the cross axis. */
  align: "start" | "center" | "end" | "stretch";
  /** Along the main axis. */
  justify: "start" | "center" | "end" | "space-between";
  wrap?: boolean;
}

export interface DrawNode {
  id: string;
  type: DrawType;
  name: string;
  /** In the parent (a screen: on the canvas). Ignored inside auto layout. */
  x: number;
  y: number;
  w: number;
  h: number;
  sizeW?: Sizing;
  sizeH?: Sizing;
  fill?: string;
  /** Over the fill. */
  gradient?: Gradient;
  /** A picture filling the layer, as a data: URL. */
  image?: string;
  imageFit?: "cover" | "contain" | "crop" | "tile";
  /** Crop: zoom %; Tile: tile size, % of the layer's width. */
  imageScale?: number;
  /** Exposure, contrast, saturation, temperature, tint, highlights, shadows: -100..100 (domains/design/model/adjust.ts). */
  adjust?: Adjust;
  stroke?: string;
  strokeW?: number;
  /** Top, right, bottom, left widths, when they differ. */
  strokeSides?: [number, number, number, number];
  strokeStyle?: "solid" | "dashed" | "dotted";
  /** Custom dashes (length, gap, cap): spread evenly round a rect or ellipse (domains/design/render/dash.ts). */
  strokeDash?: StrokeDash;
  /** Text set along a path: "arc 140", "circle", "wave 12" or SVG path data (domains/design/render/textpath.ts). */
  onPath?: string;
  /** How the layer comes in or keeps moving, and a picture strip played as a sprite (domains/design/model/motion/anim.ts). */
  animate?: Anim;
  sprite?: Sprite;
  /** A motion of the design's list played on this layer (domains/design/model/motion/motion.ts). */
  motion?: MotionUse;
  /** What the layer is for, so checks can judge it (domains/design/review/ux.ts): the main action, the key info… */
  role?: Role;
  /** A screen's purpose: who, what for, its main action and what must be seen first (domains/design/review/ux.ts). */
  intent?: ScreenIntent;
  /** A box of the screen's layout, and a screen whose boxes wait for the owner (domains/design/model/boxes.ts). */
  box?: BoxMark;
  waiting?: boolean;
  /** Who made a photo and its licence, from an outside source (domains/design/references/assets.ts). */
  credit?: string;
  /** A pencil stroke: its samples (in the vector's own box when drawn) and smoothing 0..100,
   *  so the Inspector can smooth it again (domains/design/components/canvas/tools/pencil.ts). */
  pencil?: { samples: [number, number][]; smooth: number };
  /** A slice: an area of a screen exported as a picture; drawn dashed on the canvas, never in a page. */
  slice?: { format: "png" | "jpg" | "svg"; scale: number };
  /** While markup is read: ms between children playing this frame's animate (domains/design/model/markup/markup.ts). */
  stagger?: number;
  /** Prototype: the screen a tap goes to ("back" for the one before), and how it moves there. */
  link?: string;
  transition?: "slide" | "fade" | "none";
  /** How it answers the pointer in the product: hover and press (exported pages only). */
  hover?: Hover;
  press?: Press;
  /** Ambient light over a frame, on top of what is in it (domains/design/render/light.ts). */
  light?: Light;
  /** A bar's ends cut into a ribbon, a pointed button or a flag (domains/design/render/ends.ts). */
  ends?: Ends;
  strokeAlign?: "inside" | "outside";
  /** Vector: drawn with the pen (points) or the result of a boolean (polys); `path` in the box vb. */
  path?: string;
  vb?: [number, number];
  points?: PenPoint[];
  closed?: boolean;
  polys?: number[][][][];
  /** Star: points; polygon: sides. */
  sides?: number;
  minW?: number;
  maxW?: number;
  minH?: number;
  maxH?: number;
  /** Outside auto layout: what it keeps when its parent changes size. */
  constraints?: { h: "left" | "right" | "both" | "center"; v: "top" | "bottom" | "both" | "center" };
  /** Number variables by property: radius, gap, pad, fontSize, w, h. */
  vars?: Record<string, string>;
  radius?: number;
  /** Corners that differ, as CSS: top-left, top-right, bottom-right, bottom-left. */
  radii?: [number, number, number, number];
  opacity?: number;
  /** The old one-switch shadow; still read, new shadows are `effects`. */
  shadow?: boolean;
  effects?: Effect[];
  rotation?: number;
  hidden?: boolean;
  /** Which value of the colour tokens applies from here down; none: as above. */
  mode?: ColorMode;
  /** Text nodes. */
  text?: string;
  fontSize?: number;
  fontWeight?: number;
  color?: string;
  textAlign?: "left" | "center" | "right";
  lineHeight?: number;
  letterSpacing?: number;
  fontFamily?: string;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  textCase?: "upper" | "lower" | "title";
  /** A named text style: it decides what it sets. */
  textStyle?: string;
  /** Parts of the text that look different; `text` stays the whole text. */
  runs?: TextRun[];
  /** Frames: auto layout, when set. */
  layout?: Layout;
  clip?: boolean;
  children?: DrawNode[];
  /** In an auto layout: out of the flow, placed by x and y. */
  absolute?: boolean;
  /** Fills over the base fill, top first (domains/design/render/paint.ts). */
  fills?: Paint[];
  /** Strokes after the first. */
  strokes?: StrokeLayer[];
  /** How the layer mixes with what is under it (CSS mix-blend-mode). */
  blend?: string;
  /** Corner smoothing, 0..1 (a squircle at 1). */
  smooth?: number;
  /** "grain 12%", "dots 10 #fff 20%", "lines 120 #fff 15%", "mesh #a #b #c". */
  texture?: string;
  /** Stand-in art where a photo will go. */
  art?: Art;
  /** Where the picture came from: a path in the project, or "picked/…". */
  src?: string;
  /** The point of the picture kept in view, in %. */
  focus?: [number, number];
  /** Crops the layers after it in the same parent; not drawn itself. */
  mask?: boolean;
  /** Frames: column, row or square grids shown on the canvas, to line up with. */
  grids?: LayoutGrid[];
  /** Lines and vectors: thin at the start, the end or both (Stroke settings → Width profile). */
  strokeProfile?: "taper" | "start" | "end";
  /** The profile and brush run the other way. */
  strokeReverse?: boolean;
  /** Vectors: how corners of the stroke meet. */
  strokeJoin?: "miter" | "round" | "bevel";
  /** Stroke settings → Dynamic: the outline wobbles (frequency, wiggle %, smoothen %). */
  strokeDynamic?: { freq: number; wiggle: number; smooth: number; seed?: number };
  /** Lines and vectors: a textured stroke (domains/design/render/effects.ts). */
  brush?: { kind: string; seed?: number };
  /** A reference the owner marked for the agent (domains/design/references/refs.ts). */
  ref?: boolean;
  /** What the agent should take from it. */
  refNote?: string;
  /** Its id in the reference library, once saved there. */
  lib?: string;
  /** A screen: the page it is on; none: the first. */
  page?: string;
  /** Instances: which component, its properties' values, and what differs by layer name. */
  component?: string;
  props?: Record<string, string | boolean>;
  over?: Record<string, Partial<DrawNode>>;
}

/** A layout grid on a frame: the canvas draws it and moving snaps to it; never exported. */
export interface LayoutGrid {
  kind: "columns" | "rows" | "square";
  count: number;
  gutter: number;
  margin: number;
  /** Square: the cell size. */
  size?: number;
  hidden?: boolean;
}

/** A guide line dragged out of a ruler. */
export interface Guide {
  axis: "x" | "y";
  at: number;
  page?: string;
}

/** "light", "dark", or a mode added in the document. */
type ColorMode = string;

/** An anchor of a pen path and its curve handle, relative to it. */
export interface PenPoint {
  x: number;
  y: number;
  hx?: number;
  hy?: number;
}

/** A note pinned on a screen. */
export interface DrawComment {
  id: string;
  /** The screen, and where on it. */
  screen: string;
  x: number;
  y: number;
  text: string;
  author: string;
  at: number;
  done?: boolean;
}

/** A named area behind screens, grouping a flow. */
export interface Section {
  id: string;
  name: string;
  page?: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Gradient {
  kind: "linear" | "radial" | "angular";
  /** Linear: its direction; angular: where it starts. */
  angle: number;
  /** Radial and angular: the centre, in % of the layer; none: the middle. */
  at?: [number, number];
  stops: { at: number; color: string }[];
}

export interface TextRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  color?: string;
  size?: number;
  family?: string;
}

export interface TextStyle {
  fontSize?: number;
  fontWeight?: number;
  lineHeight?: number;
  letterSpacing?: number;
  fontFamily?: string;
}

export interface Effect {
  type: "shadow" | "inner" | "blur" | "bgblur" | "glass" | "texture" | "noise" | "shader";
  /** shader: its colours (halftone: the background). */
  colors?: string[];
  /** shader halftone: dot shape, contrast %, gap px, swap light and dark. */
  dotShape?: string;
  contrast?: number;
  spacing?: number;
  invert?: boolean;
  x: number;
  y: number;
  blur: number;
  spread: number;
  color: string;
  /** texture: torn, wrinkled, rough. */
  kind?: string;
  /** texture: bite size (x, and y when it differs); noise: grain size. */
  size?: number;
  size2?: number;
  /** texture: how deep the edge is displaced. */
  radius?: number;
  seed?: number;
  /** texture: the edge stays inside the shape. */
  clip?: boolean;
  /** noise: mono, duo, multi; density 0..100; blendMode how it mixes. */
  mode?: string;
  density?: number;
  blendMode?: string;
  /** blur: sharp → soft, from `from`% along `angle`, `start` to `end` px. */
  progressive?: boolean;
  start?: number;
  end?: number;
  from?: number;
  angle?: number;
  /** glass: bend of what is behind, frost blur, colour split at the rim, light angle and strength. */
  refract?: number;
  frost?: number;
  disperse?: number;
  light?: number;
  intensity?: number;
}

/** A component's property: shown on its instances. */
export interface CompProp {
  name: string;
  type: "text" | "bool" | "variant";
  /** text: the layer whose text it is; bool: the layer it shows or hides. */
  layer?: string;
  default: string | boolean;
  /** variant: what each value changes, by layer name. */
  variants?: Record<string, Record<string, Partial<DrawNode>>>;
}

export interface Component {
  id: string;
  name: string;
  root: DrawNode;
  props?: CompProp[];
}

export const ROLES = ["primary", "secondary", "tertiary", "destructive", "nav", "title", "key", "meta", "status", "input", "media"] as const;
export type Role = (typeof ROLES)[number];

/** A screen's purpose (op intent). `guessed`: filled in by Jarwo from the screen's name, to correct. */
export interface ScreenIntent {
  type: string;
  user?: string;
  goal?: string;
  primary?: string;
  priority?: string[];
  /** A state of another screen: "empty", "error", "loading", "success"… */
  state?: string;
  guessed?: boolean;
}

export interface DrawDoc {
  version: 1 | 2;
  screens: DrawNode[];
  components?: Component[];
  /** Named keyframe animations layers use by name (domains/design/model/motion/motion.ts). */
  motions?: Motion[];
  /** The product kind given to kanvas_referensi (food, finance…): which features suit it. */
  product?: string;
  /** "$name" in a colour: the token's value in the current mode. */
  tokens?: Record<string, Record<string, string>>;
  /** "$name" in a number: by mode. */
  numbers?: Record<string, Record<string, number>>;
  styles?: Record<string, TextStyle>;
  /** Modes besides light and dark. */
  modes?: string[];
  comments?: DrawComment[];
  /** Page names, in order; there is always at least one. */
  pages?: string[];
  sections?: Section[];
  /** The colour mode the canvas shows screens in, where they set none. */
  /** Ruler guides, by page. */
  guides?: Guide[];
  preview?: string;
  /** The agent's brief, written before the first screen when there are references. */
  brief?: Brief;
  /** kanvas_referensi gave pictures from outside the design: a brief is needed. */
  needsBrief?: boolean;
  /** Small pictures of the references kanvas_referensi gave last, for the brief's A, B, C. */
  refThumbs?: RefThumb[];
  /** A golden scale: type steps of φ, spacing on Fibonacci (domains/design/model/scale.ts). */
  scale?: Scale;
  /** kanvas_referensi was asked for this design: its first screen may be made. */
  refsChecked?: boolean;
  /** The visual concept picked with op concept (domains/design/agent/concepts.ts): kanvas_nilai holds screens to it. */
  concept?: Concept;
  /** The concept cards dealt last, and the seed the next deal goes on from. */
  conceptOffer?: ConceptOffer;
}

/** The page a screen is on. */
export const pageOf = (doc: DrawDoc, s: DrawNode): string => s.page ?? doc.pages?.[0] ?? "Page 1";

export const PRESETS: { name: string; w: number; h: number }[] = [
  { name: "Phone", w: 390, h: 844 },
  { name: "Tablet", w: 820, h: 1180 },
  { name: "Desktop", w: 1280, h: 800 },
];

export const emptyDoc = (): DrawDoc => ({ version: 2, screens: [], components: [], tokens: {}, numbers: {}, styles: {}, modes: [], comments: [], pages: ["Page 1"], sections: [] });

/** As saved, older ones included. */
export function normalize(doc: Partial<DrawDoc>): DrawDoc {
  return { version: 2, screens: doc.screens ?? [], components: doc.components ?? [], tokens: doc.tokens ?? {}, numbers: doc.numbers ?? {}, styles: doc.styles ?? {}, modes: doc.modes ?? [], comments: doc.comments ?? [], pages: doc.pages?.length ? doc.pages : ["Page 1"], sections: doc.sections ?? [], ...(doc.preview ? { preview: doc.preview } : {}), ...(doc.guides?.length ? { guides: doc.guides } : {}), ...(doc.brief ? { brief: doc.brief } : {}), ...(doc.needsBrief ? { needsBrief: true } : {}), ...(doc.refThumbs?.length ? { refThumbs: doc.refThumbs } : {}), ...(doc.refsChecked ? { refsChecked: true } : {}), ...(doc.scale ? { scale: doc.scale } : {}), ...(doc.concept ? { concept: doc.concept } : {}), ...(doc.conceptOffer ? { conceptOffer: doc.conceptOffer } : {}) };
}

export function newId(): string {
  return uniqueId("d");
}

export function screen(name: string, w: number, h: number, x: number, y: number): DrawNode {
  return { id: newId(), type: "frame", name, x, y, w, h, fill: "#ffffff", clip: true, children: [] };
}

export function shape(type: DrawType, x: number, y: number, w: number, h: number): DrawNode {
  const n: DrawNode = { id: newId(), type, name: NAMES[type], x, y, w, h };
  if (type === "rect") Object.assign(n, { fill: "#d9dcea", radius: 0 });
  if (type === "ellipse") Object.assign(n, { fill: "#d9dcea" });
  if (type === "star") Object.assign(n, { fill: "#d9dcea", sides: 5 });
  if (type === "polygon") Object.assign(n, { fill: "#d9dcea", sides: 6 });
  if (type === "arrow") Object.assign(n, { fill: "#1d1f27", h: Math.max(h, 16) });
  if (type === "frame") Object.assign(n, { fill: "#ffffff", children: [] });
  if (type === "line") Object.assign(n, { stroke: "#1d1f27", strokeW: 2, h: 0 });
  if (type === "text") Object.assign(n, { text: "Text", fontSize: 16, fontWeight: 400, color: "#1d1f27", sizeW: "hug", sizeH: "hug" });
  return n;
}

const NAMES: Record<DrawType, string> = { frame: "Frame", rect: "Rectangle", ellipse: "Ellipse", text: "Text", line: "Line", instance: "Component", star: "Star", polygon: "Polygon", arrow: "Arrow", vector: "Vector" };

/** Safe as a file and component name: "Kartu pesanan" → "KartuPesanan". */
export function pascal(name: string, fallback = "Part"): string {
  const words = name.normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(/\s+/).filter(Boolean);
  const out = words.map((w) => w[0].toUpperCase() + w.slice(1)).join("");
  return !out ? fallback : /^\p{L}/u.test(out) ? out : `${fallback}${out}`;
}
// ---- the tree ----

export function walk(nodes: DrawNode[], visit: (n: DrawNode, parent: DrawNode | null, depth: number) => void, parent: DrawNode | null = null, depth = 0): void {
  for (const n of nodes) {
    visit(n, parent, depth);
    if (n.children) walk(n.children, visit, n, depth + 1);
  }
}

export function find(doc: DrawDoc, id: string): { node: DrawNode; parent: DrawNode | null; list: DrawNode[] } | null {
  let found: { node: DrawNode; parent: DrawNode | null; list: DrawNode[] } | null = null;
  const look = (list: DrawNode[], parent: DrawNode | null) => {
    for (const n of list) {
      if (found) return;
      if (n.id === id) found = { node: n, parent, list };
      else if (n.children) look(n.children, n);
    }
  };
  look(doc.screens, null);
  for (const c of doc.components ?? []) if (!found) look([c.root], null);
  return found;
}

/** The screen a node is on. */
export function screenOf(doc: DrawDoc, id: string): DrawNode | null {
  for (const s of doc.screens) {
    let hit = s.id === id;
    walk(s.children ?? [], (n) => (hit ||= n.id === id));
    if (hit) return s;
  }
  return null;
}

export function clone(n: DrawNode): DrawNode {
  const copy: DrawNode = { ...JSON.parse(JSON.stringify(n)), id: newId() };
  copy.children = copy.children?.map(clone);
  return copy;
}

// ---- CSS: the canvas and the exported HTML use the same ----

const px = (v: number) => `${Math.round(v * 100) / 100}px`;
const tokenName = (name: string) => name.replace(/[^\p{L}\p{N}_-]/gu, "-");
/** A colour as CSS: "$name" is its token. */
export const paint = (c: string) => (c.startsWith("$") ? `var(--t-${tokenName(c.slice(1))})` : c);

const varName = (name: string) => `--n-${tokenName(name)}`;

/** All variables for one mode (a value missing there: its light one), as CSS variables. */
export function tokenVars(doc: DrawDoc, mode: ColorMode): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, t] of Object.entries(doc.tokens ?? {})) out[`--t-${tokenName(name)}`] = t[mode] ?? t.light ?? "";
  for (const [name, t] of Object.entries(doc.numbers ?? {})) out[varName(name)] = px(t[mode] ?? t.light ?? 0);
  return out;
}

/** Every mode of the document. */
export const modesOf = (doc: DrawDoc): string[] => ["light", "dark", ...(doc.modes ?? [])];

/** A dark mode is made only when asked (the owner, 2026-11-10): a design has one when a
 *  colour token's dark value differs from its light one. */
export const hasDark = (doc: DrawDoc): boolean => Object.values(doc.tokens ?? {}).some((t) => !!t.dark && t.dark !== t.light);

/** The modes worth switching between: light, dark only when it differs, and the design's own. */
export const shownModes = (doc: DrawDoc): string[] => ["light", ...(hasDark(doc) ? ["dark"] : []), ...(doc.modes ?? [])];

/** What a whole-design switch (canvas toolbar, exported page) offers: never dark. A dark
 *  version is its own screen beside the light one, a copy with mode="dark" (the owner,
 *  2026-11-10: "darkmode buat screen baru, bukan pake toggle"). */
export const switchModes = (doc: DrawDoc): string[] => ["light", ...(doc.modes ?? [])];

/** Points of a star or polygon, as a CSS clip. */
function shapeClip(n: DrawNode): string {
  const star = n.type === "star";
  const sides = Math.max(3, Math.round(n.sides ?? (star ? 5 : 6)));
  const count = star ? sides * 2 : sides;
  const points = Array.from({ length: count }, (_, i) => {
    const r = star && i % 2 ? 0.46 : 1;
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / count;
    return `${(50 + 50 * r * Math.cos(a)).toFixed(2)}% ${(50 + 50 * r * Math.sin(a)).toFixed(2)}%`;
  });
  return `polygon(${points.join(",")})`;
}

const ARROW_CLIP = "polygon(0 42%,calc(100% - 14px) 42%,calc(100% - 14px) 0,100% 50%,calc(100% - 14px) 100%,calc(100% - 14px) 58%,0 58%)";

/** A node with its named text style applied. */
export function styled(doc: DrawDoc | undefined, n: DrawNode): DrawNode {
  const st = n.textStyle ? doc?.styles?.[n.textStyle] : undefined;
  return st ? { ...n, ...st } : n;
}

/** The CSS of a node inside its parent (null: a screen on the canvas). */
export function css(source: DrawNode, parent: DrawNode | null, doc?: DrawDoc): Record<string, string> {
  const n = styled(doc, source);
  const s: Record<string, string> = { "box-sizing": "border-box" };
  const flow = !!parent?.layout && !n.absolute;
  /** A number, or the variable it is bound to. */
  const v = (key: string, value: number) => (n.vars?.[key] ? `var(${varName(n.vars[key])},${px(value)})` : px(value));
  const c = !flow && parent ? n.constraints : undefined;
  if (!flow) {
    s.position = "absolute";
    if (c?.h === "right" && parent) s.right = px(parent.w - n.x - n.w);
    else if (c?.h === "center" && parent) Object.assign(s, { left: "50%", "margin-left": px(n.x + n.w / 2 - parent.w / 2 - n.w / 2) });
    else s.left = px(n.x);
    if (c?.v === "bottom" && parent) s.bottom = px(parent.h - n.y - n.h);
    else if (c?.v === "center" && parent) Object.assign(s, { top: "50%", "margin-top": px(n.y + n.h / 2 - parent.h / 2 - n.h / 2) });
    else s.top = px(n.y);
    if (c?.h === "both" && parent) s.right = px(parent.w - n.x - n.w);
    if (c?.v === "both" && parent) s.bottom = px(parent.h - n.y - n.h);
  } else {
    s.position = "relative";
    s["flex-shrink"] = "0";
    // A negative gap overlaps (avatars in a stack): CSS gap cannot, a margin can.
    const lg = parent!.layout!;
    if (lg.gap < 0 && lg.dir !== "grid") s[lg.dir === "row" ? "margin-left" : "margin-top"] = px(lg.gap);
  }
  const grid = parent?.layout?.dir === "grid";
  const main = parent?.layout?.dir === "row" ? "w" : "h";
  for (const axis of ["w", "h"] as const) {
    const sizing = (axis === "w" ? n.sizeW : n.sizeH) ?? "fixed";
    const prop = axis === "w" ? "width" : "height";
    if ((axis === "w" && c?.h === "both") || (axis === "h" && c?.v === "both")) continue;
    if (sizing === "fill" && flow) {
      if (grid) s["min-width"] = "0";
      // Filling the main axis may shrink below its content (flex's min-width: auto would push the rest out).
      else if (axis === main) Object.assign(s, { flex: "1 1 0", [axis === "w" ? "min-width" : "min-height"]: "0" });
      else s["align-self"] = "stretch";
    } else if (sizing === "hug") {
      s[prop] = "max-content";
      // Hugging inside a layout: at most its parent's width, so text in it wraps there.
      if (flow && axis === "w" && n.type !== "text" && n.maxW === undefined) s["max-width"] = "100%";
    }
    else if (sizing === "fill" && !flow) s[prop] = "100%";
    else s[prop] = v(axis, axis === "w" ? n.w : n.h);
  }
  if (n.minW !== undefined) s["min-width"] = px(n.minW);
  if (n.maxW !== undefined) s["max-width"] = px(n.maxW);
  if (n.minH !== undefined) s["min-height"] = px(n.minH);
  if (n.maxH !== undefined) s["max-height"] = px(n.maxH);
  if (n.type === "line" && n.brush) {
    // A brushed line is a bar the filter can roughen (a border has no height to work in).
    Object.assign(s, { height: px(n.strokeW ?? 2), background: paint(n.stroke ?? "#1d1f27"), "border-radius": px((n.strokeW ?? 2) / 2) });
  } else if (n.type === "line") {
    s.height = "0";
    // Custom dashes: a border has only its own, so they are painted.
    if (n.strokeDash) Object.assign(s, { height: px(n.strokeW ?? 1), background: `repeating-linear-gradient(90deg,${paint(n.stroke ?? "#1d1f27")} 0 ${px(Math.max(n.strokeDash.dash, n.strokeW ?? 1))},transparent 0 ${px(Math.max(n.strokeDash.dash, n.strokeW ?? 1) + n.strokeDash.gap)})` });
    else s["border-top"] = `${n.strokeW ?? 1}px ${n.strokeStyle ?? "solid"} ${paint(n.stroke ?? "#1d1f27")}`;
  } else {
    if (n.type === "star" || n.type === "polygon") s["clip-path"] = shapeClip(n);
    if (n.type === "arrow") s["clip-path"] = ARROW_CLIP;
    if (n.ends && (n.type === "rect" || n.type === "frame")) s["clip-path"] = endsClip(n.ends);
    if (n.type !== "text" && n.type !== "vector") Object.assign(s, backgroundCss(n, paint));
    if (n.stroke && n.type !== "vector" && !dashOverlay(n) && !n.ends) {
      const line = `${n.strokeStyle ?? "solid"} ${paint(n.stroke)}`;
      if (n.strokeAlign === "outside") s.outline = `${n.strokeW ?? 1}px ${line}`;
      else if (n.strokeSides) Object.assign(s, { "border-style": n.strokeStyle ?? "solid", "border-color": paint(n.stroke), "border-width": n.strokeSides.map(px).join(" ") });
      else s.border = `${n.strokeW ?? 1}px ${line}`;
    }
  }
  if (n.type === "ellipse") s["border-radius"] = "50%";
  else if (n.radii) s["border-radius"] = n.radii.map(px).join(" ");
  else if (n.radius || n.vars?.radius) s["border-radius"] = v("radius", n.radius ?? 0);
  if (n.opacity !== undefined && n.opacity < 1) s.opacity = String(n.opacity);
  if (n.hidden) s.display = "none";
  if (n.rotation) s.transform = `rotate(${n.rotation}deg)`;
  // Text glows along its letters, not its box: drop-shadow follows what is drawn, also letters
  // painted with a gradient or pattern (a text-shadow would cover those). So does a frame with
  // nothing painted of its own (a group): its shadow takes the shape of what is in it, a ribbon's
  // notches or a stamp's bites, as Figma's group shadows do. Spread and inset do not apply there.
  const bare = n.type === "frame" && !n.fill && !n.gradient && !n.image && !n.art && !n.fills?.length && !n.stroke && !n.texture;
  const follows = n.type === "text" || bare;
  const shadows: string[] = [];
  const drops: string[] = [];
  for (const e of n.effects ?? []) {
    if (e.type !== "shadow" && e.type !== "inner") continue;
    if (follows && e.type === "shadow") drops.push(`drop-shadow(${px(e.x)} ${px(e.y)} ${px(e.blur / 2)} ${paint(e.color)})`);
    else if (n.type !== "text") shadows.push(`${e.type === "inner" ? "inset " : ""}${px(e.x)} ${px(e.y)} ${px(e.blur)} ${px(e.spread)} ${paint(e.color)}`);
  }
  if (n.shadow && !n.effects?.length) (follows ? drops : shadows).push(follows ? "drop-shadow(0 4px 7px rgba(0,0,0,0.14))" : "0 4px 14px rgba(0,0,0,0.14)");
  if (n.type !== "line" && n.type !== "vector" && n.type !== "text") shadows.push(...ringShadows(n, paint));
  const fx = effectCss(n, px);
  fx.filter.push(...drops);
  const profile = (n.type === "line" || n.type === "vector") ? profileMask(n.strokeProfile, n.strokeReverse) : null;
  if (profile) Object.assign(s, { "mask-image": profile, "-webkit-mask-image": profile });
  else if (fx.mask) Object.assign(s, fx.mask);
  if (fx.light) shadows.push(fx.light);
  if (shadows.length) s["box-shadow"] = shadows.join(", ");
  const tone = n.image || n.fills?.some((f) => f.kind === "image") ? adjustFilter(n.adjust) : null;
  if (tone) fx.filter.unshift(tone);
  if (fx.filter.length) s.filter = fx.filter.join(" ");
  if (fx.backdrop) s["backdrop-filter"] = fx.backdrop;
  if (n.animate || n.sprite) Object.assign(s, animCss(n.animate, n.sprite));
  const moved = doc && (n.motion || parent?.motion) ? motionCss(doc, n, parent) : null;
  if (moved) Object.assign(s, moved, { animation: [s.animation, moved.animation].filter(Boolean).join(", ") });
  if (n.blend && n.blend !== "normal") s["mix-blend-mode"] = n.blend;
  Object.assign(s, smoothCss(n));
  const masked = maskCss(n, parent);
  if (masked["clip-path"] && s["clip-path"]) delete masked["clip-path"];
  Object.assign(s, masked);
  if (n.type === "text") {
    Object.assign(s, {
      color: paint(n.color ?? "#1d1f27"),
      "font-size": v("fontSize", n.fontSize ?? 16),
      "font-weight": String(n.fontWeight ?? 400),
      // A multiplier, or px: nobody means 28 times the type size.
      "line-height": (n.lineHeight ?? 1.35) >= 4 ? px(n.lineHeight!) : String(n.lineHeight ?? 1.35),
      ...(n.letterSpacing ? { "letter-spacing": px(n.letterSpacing) } : {}),
      ...(n.fontFamily ? { "font-family": fontStack(n.fontFamily) } : {}),
      ...(n.italic ? { "font-style": "italic" } : {}),
      ...(n.underline || n.strike ? { "text-decoration": [n.underline && "underline", n.strike && "line-through"].filter(Boolean).join(" ") } : {}),
      ...(n.textCase ? { "text-transform": n.textCase === "upper" ? "uppercase" : n.textCase === "lower" ? "lowercase" : "capitalize" } : {}),
      "text-align": n.textAlign ?? "left",
      // Hugging text in a layout wraps at its parent's width instead of running out.
      "white-space": n.sizeW === "hug" && !flow ? "pre" : "pre-wrap",
      ...(n.sizeW === "hug" && flow && n.maxW === undefined ? { "max-width": "100%" } : {}),
      "overflow-wrap": "anywhere",
    });
    // A gradient, a pattern or a picture painted into the letters (crystal scratches over a title).
    if (n.gradient || n.fills?.length || n.image) {
      // The short form first: the clip and colour written after it are not reset by it.
      Object.assign(s, backgroundCss({ ...n, fill: undefined }, paint), {
        ...(n.gradient || n.image ? {} : { "background-color": paint(n.color ?? "#1d1f27") }),
        "-webkit-background-clip": "text",
        "background-clip": "text",
        color: "transparent",
        // Descenders fall below the line box, where nothing is painted: room to paint them,
        // given back by the margin so the layout does not move (only vertical: a side margin
        // would narrow a hugging line and wrap it).
        padding: "0.2em 0",
        margin: "-0.2em 0",
      });
    }
  }
  if (n.type === "frame") {
    if (n.clip) s.overflow = "hidden";
    const l = n.layout;
    if (l) {
      const flex = (x: string) => (x === "start" ? "flex-start" : x === "end" ? "flex-end" : x);
      // A negative gap: its children overlap by margins; the first one's is given back here.
      const pad = l.gap < 0 && l.dir !== "grid" ? l.pad.map((p, i) => (i === (l.dir === "row" ? 3 : 0) ? p - l.gap : p)) : l.pad;
      Object.assign(s, {
        gap: l.gap < 0 ? "0px" : v("gap", l.gap),
        padding: n.vars?.pad ? `var(${varName(n.vars.pad)})` : pad.map(px).join(" "),
        "align-items": flex(l.align),
        "justify-content": flex(l.justify),
      });
      if (l.dir === "grid") Object.assign(s, { display: "grid", "grid-template-columns": `repeat(${Math.max(1, l.cols ?? 2)},minmax(0,1fr))` });
      else Object.assign(s, { display: "flex", "flex-direction": l.dir, "flex-wrap": l.wrap ? "wrap" : "nowrap" });
    }
  }
  return s;
}

const SAFE_PATH = /^[MmLlHhVvCcSsQqTtAaZz0-9eE,.\s-]*$/;
/** A path may come from an agent: only drawing commands. */
export const safePath = (d: string | undefined) => (d && SAFE_PATH.test(d) ? d : "");

const SHAPES: DrawType[] = ["rect", "ellipse", "star", "polygon", "vector", "line", "arrow"];

/** A frame that is a drawing (an icon): no auto layout, only shapes. Its contents scale with it. */
export function isDrawing(n: DrawNode): boolean {
  if (n.type !== "frame" || n.layout || !n.children?.length) return false;
  return n.children.every((c) => SHAPES.includes(c.type) || isDrawing(c));
}

const scaled = (v: number, k: number) => Math.round(v * k * 100) / 100;

/** What is inside a drawing, stretched by these factors. */
export function scaleChildren(n: DrawNode, kx: number, ky: number): void {
  for (const c of n.children ?? []) {
    Object.assign(c, { x: scaled(c.x, kx), y: scaled(c.y, ky), w: scaled(c.w, kx), h: scaled(c.h, ky) });
    if (c.children) scaleChildren(c, kx, ky);
  }
}

/** A new size for a layer: a drawing brings its contents along, a vector stretches by its viewBox. */
export function resizeLayer(n: DrawNode, w: number, h: number): void {
  if (isDrawing(n) && n.w && n.h) scaleChildren(n, w / n.w, h / n.h);
  n.w = w;
  n.h = h;
}

/** What a shape draws inside its box: a vector's path, a custom dashed outline. */
export const shapeHtml = (n: DrawNode) => (n.type === "vector" ? vectorHtml(n) : n.ends && n.stroke ? endsOutline(n, paint) : dashHtml(n, paint));
/** What a frame draws over its children: ambient light. */
export const overHtml = (n: DrawNode) => (n.type === "frame" && n.light ? lightHtml(n.light, paint) : "");
/** Rects and frames that draw their outline as SVG (dashes, cut ends). */
export const outlineOverlay = (n: DrawNode) => dashOverlay(n) || (!!n.ends && !!n.stroke && (n.type === "rect" || n.type === "frame"));

/** A vector's drawing, as SVG in its box. */
export function vectorHtml(n: DrawNode): string {
  const [w, h] = n.vb ?? [n.w, n.h];
  const stroke = n.stroke ? ` stroke="${paint(n.stroke)}" stroke-width="${n.strokeW ?? 1}" stroke-linecap="${n.strokeDash?.cap ?? (n.strokeDash ? "butt" : "round")}" stroke-linejoin="${n.strokeJoin ?? "round"}" vector-effect="non-scaling-stroke"${n.strokeDash ? ` stroke-dasharray="${dashArray(n.strokeDash)}"` : n.strokeStyle === "dashed" ? ' stroke-dasharray="6 4"' : n.strokeStyle === "dotted" ? ' stroke-dasharray="1 3"' : ""}` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" style="display:block;width:100%;height:100%;overflow:visible">${n.gradient ? svgGradient(`g-${n.id.replace(/[^\w-]/g, "_")}`, n.gradient, paint) : ""}<path d="${safePath(n.path)}" fill="${n.gradient ? `url(#g-${n.id.replace(/[^\w-]/g, "_")})` : n.fill ? paint(n.fill) : "none"}" fill-rule="evenodd"${stroke}/></svg>`;
}

const escapeText = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** How a run looks, as CSS. */
export function runStyle(r: TextRun): Record<string, string> {
  return {
    ...(r.bold ? { "font-weight": "700" } : {}),
    ...(r.italic ? { "font-style": "italic" } : {}),
    ...(r.color ? { color: paint(r.color) } : {}),
    ...(r.size ? { "font-size": px(r.size) } : {}),
    ...(r.family ? { "font-family": fontStack(r.family) } : {}),
  };
}

/** A text node's content as HTML: its runs, or its text. */
export function textHtml(n: DrawNode, attr: (t: string) => string = escapeText): string {
  if (n.onPath) return textPathHtml(n);
  if (!n.runs?.length) return escapeText(n.text ?? "");
  return n.runs.map((r) => {
    const style = styleText(runStyle(r));
    return style ? `<span style="${attr(style)}">${escapeText(r.text)}</span>` : escapeText(r.text);
  }).join("");
}

export function styleText(s: Record<string, string>): string {
  return Object.entries(s).map(([k, v]) => `${k}:${v}`).join(";");
}
