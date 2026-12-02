// What an agent writes and reads instead of JSON: short markup, so a screen
// takes few tokens and components are simply tags.
//   <Col name="Beranda" gap="12" pad="16" fill="$surface">
//     <Text size="20" weight="700">Pesanan</Text>
//     <KartuPesanan judul="Sepatu lari" status="Dikirim" Tag.fill="$warn"/>
//   </Col>
// Row / Col / Grid are frames with auto layout; w / h take a number, "fill" or "hug";
// <Span> inside <Text> styles part of it; a number may be a variable ("$jarak");
// a tag naming a component places an instance: its other attributes are the
// component's properties, "Layer.prop" changes one of its layers. Anything not
// understood is an error naming what is, so the agent can correct itself.
import { adjustText, parseAdjust } from "./draw-adjust";
import { dashText, parseDash } from "./draw-dash";
import { assetPicture, isAssetSrc } from "./draw-assets";
import { REPEAT_ATTRS, repeatCopies, repeatSpec } from "./draw-repeat";
import { RING_ATTRS, ringLayout, ringSpec } from "./draw-ring";
import { endsText, parseEnds } from "./draw-ends";
import { lightText, parseLight } from "./draw-light";
import { animText, parseAnim, parseHover, parsePress, parseSprite, spriteText } from "./draw-anim";
import { parseTextPath } from "./draw-textpath";
import { parseMotion, settleMotion, upsertMotion, useAttrs, type MotionStart } from "./draw-motion";
import { BRUSHES, effectMarkup, parseBrush, parseDynamic, parseGlass, parseShader, parseNoise, parseProgressive, parseTexture } from "./draw-effects";
import { componentOf, propValues } from "./draw-components";
import { FONTS } from "./draw-fonts";
import { KIT_TAGS, kitMarkup } from "./draw-kit";
import { ART_KINDS, BLENDS, gradientText, paintsText, parsePaints, parseStrokes, strokesText, type Paint } from "./draw-paint";
import { ROLES, newId, pascal, resizeLayer, safePath, shape, walk, type DrawDoc, type DrawNode, type Effect, type Gradient, type Layout, type Sizing, type TextRun } from "./draw-model";

interface Tag {
  name: string;
  attrs: Record<string, string>;
  kids: (Tag | string)[];
}

const BUILTIN: Record<string, DrawNode["type"]> = { frame: "frame", row: "frame", col: "frame", grid: "frame", group: "frame", rect: "rect", image: "rect", slice: "frame", ellipse: "ellipse", line: "line", text: "text", star: "star", polygon: "polygon", arrow: "arrow", vector: "vector" };
const unescape = (t: string) => t.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
const escape = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const isText = (stack: Tag[]) => /^(text|span)$/i.test(stack[stack.length - 1]?.name ?? "");

export function parseTags(src: string): Tag[] {
  const top: Tag[] = [];
  const stack: Tag[] = [];
  const add = (t: Tag | string) => (stack.length ? stack[stack.length - 1].kids.push(t) : typeof t === "string" ? undefined : top.push(t));
  const token = /<!--[\s\S]*?-->|<\/\s*([\w.-]+)\s*>|<\s*([\p{L}_][\p{L}\p{N}_.-]*)((?:\s+[^\s=<>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'))?)*)\s*(\/?)>/gu;
  let at = 0;
  for (let m = token.exec(src); ; m = token.exec(src)) {
    const text = src.slice(at, m ? m.index : src.length);
    if (text.trim()) {
      if (/[<>]/.test(text)) throw new Error(`cannot read the markup near: ${text.trim().slice(0, 60)}`);
      if (!stack.length) throw new Error(`text outside a tag: ${text.trim().slice(0, 60)}`);
      // Inside a text the spaces beside a <Span> are words apart ("seduh <Span>apa</Span> hari"):
      // kept as one; the text's own ends are trimmed when it is built.
      add(unescape(isText(stack) ? text.replace(/\s+/g, " ") : text.trim()));
    } else if (text && isText(stack) && stack[stack.length - 1].kids.length) add(" ");
    if (!m) break;
    at = token.lastIndex;
    if (m[0].startsWith("<!--")) continue;
    if (m[1]) {
      const open = stack.pop();
      if (open?.name !== m[1]) throw new Error(`</${m[1]}> has no opening tag${open ? ` (open: <${open.name}>)` : ""}`);
      continue;
    }
    const attrs: Record<string, string> = {};
    // A bare attribute (<Text underline>, as in HTML) is "true": agents write it that way.
    for (const a of m[3].matchAll(/([^\s=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g)) {
      const v = a[2] ?? a[3];
      attrs[a[1]] = v === undefined ? "true" : unescape(v);
    }
    const tag: Tag = { name: m[2], attrs, kids: [] };
    add(tag);
    if (!m[4]) stack.push(tag);
  }
  if (stack.length) throw new Error(`<${stack[stack.length - 1].name}> is not closed`);
  return top;
}

const number = (key: string, v: string) => {
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error(`${key}="${v}" is not a number`);
  return n;
};
const oneOf = <T extends string>(key: string, v: string, options: readonly T[]): T => {
  if (!options.includes(v as T)) throw new Error(`${key}="${v}": choose ${options.join(" / ")}`);
  return v as T;
};
function padding(v: string): [number, number, number, number] {
  const p = v.trim().split(/\s+/).map((x) => number("pad", x));
  if (p.length === 1) return [p[0], p[0], p[0], p[0]];
  if (p.length === 2) return [p[0], p[1], p[0], p[1]];
  // Three, as CSS: top, the sides, bottom.
  if (p.length === 3) return [p[0], p[1], p[2], p[1]];
  if (p.length === 4) return [p[0], p[1], p[2], p[3]];
  throw new Error(`pad="${v}": 1 to 4 numbers`);
}
const SIZES: readonly string[] = ["fill", "hug", "fixed"];

/** A number or "$variable": the variable is remembered, the number kept as its fallback. */
function bound(n: DrawNode, key: string, v: string): number | null {
  if (!v.startsWith("$")) return number(key, v);
  n.vars = { ...n.vars, [key]: v.slice(1) };
  return null;
}

/** "linear 135 $brand #f06595", stops evenly, or "radial #fff #000". */
/** "linear 135 #a #b", "radial at 30 20 #fff #fff0", "angular 0 #a@0 #a@38 #b@38 #b@100":
 *  kind, an angle, a centre (radial, angular), colours with an optional @position. */
function gradientOf(v: string): Gradient {
  const parts = v.trim().split(/\s+/);
  const word = (parts.shift() ?? "").toLowerCase();
  const kind = oneOf("gradient", word === "conic" ? "angular" : word, ["linear", "radial", "angular"] as const);
  const angle = kind !== "radial" && /^-?[\d.]+$/.test(parts[0] ?? "") ? Number(parts.shift()) : kind === "linear" ? 180 : 0;
  let at: [number, number] | undefined;
  if (kind !== "linear" && parts[0] === "at") {
    parts.shift();
    at = [number("gradient", parts.shift() ?? ""), number("gradient", parts.shift() ?? "")];
  }
  if (parts.length < 2) throw new Error(`gradient="${v}": needs at least 2 colours`);
  const stops = parts.map((p, i) => {
    const [color, pos] = p.split("@");
    return { color, at: pos !== undefined ? number("gradient", pos) : Math.round((i * 100) / (parts.length - 1)) };
  });
  return { kind, angle, ...(at ? { at } : {}), stops };
}

const TEXTURES = ["grain", "dots", "lines", "mesh"];
function oneOfTexture(v: string): string {
  const kind = v.trim().split(/\s+/)[0];
  if (!TEXTURES.includes(kind)) throw new Error(`texture="${v}": start with ${TEXTURES.join(" / ")} ("grain 12%", "dots 10 #ffffff 20%", "lines 120 #ffffff 15%", "mesh #a #b #c")`);
  return v.trim();
}

function layoutOf(n: DrawNode): Layout {
  return (n.layout ??= { dir: "column", gap: 0, pad: [0, 0, 0, 0], align: "start", justify: "start" });
}

/** One attribute onto a node: for markup, and for "set" (draw-ops.ts). False: not a known one. */
/** CSS-style names small models write for the markup's own (fontFamily for family …). */
const ALIASES: Record<string, string> = { fontFamily: "family", fontSize: "size", fontWeight: "weight", textColor: "color", borderRadius: "radius", background: "fill", backgroundColor: "fill", width: "w", height: "h", padding: "pad", letterspacing: "letterSpacing", lineheight: "lineHeight" };

export function setAttr(n: DrawNode, key: string, v: string): boolean {
  key = ALIASES[key] ?? key;
  switch (key) {
    case "name": n.name = v; break;
    // Markup read with kanvas_baca carries ids: written back, the layer keeps its own.
    case "id": break;
    case "x": n.x = number(key, v); break;
    case "y": n.y = number(key, v); break;
    case "w":
    case "h": {
      const size = key === "w" ? "sizeW" : "sizeH";
      if (SIZES.includes(v)) n[size] = v as Sizing;
      else {
        const value = bound(n, key, v);
        if (value !== null) n[key] = value;
        n[size] = "fixed";
      }
      break;
    }
    case "fill":
      // A gradient or a picture written as fill would be dropped without a word: say where it goes.
      // A gradient written as fill is meant as one.
      if (/^(linear|radial|angular|conic)\b/.test(v)) {
        n.gradient = gradientOf(v);
        n.fill = undefined;
        break;
      }
      if (/^(url\(|data:|pattern\b|noise\b)/.test(v)) throw new Error(`fill="${v.slice(0, 24)}…" is not a colour: use src= for a picture, fills= for a pattern or noise`);
      n.fill = v === "none" ? undefined : v; n.gradient = undefined; n.image = undefined; break;
    case "gradient": n.gradient = v === "none" ? undefined : gradientOf(v); break;
    case "image":
      if (v !== "none" && !/^data:image\//.test(v)) throw new Error("image must be data:image/…;base64");
      n.image = v === "none" ? undefined : v;
      break;
    case "fit": {
      // "cover", "contain", "crop 150" (zoom %), "tile 30" (tile size, % of the width)
      const [mode, amount] = v.trim().split(/\s+/);
      n.imageFit = oneOf(key, mode, ["cover", "contain", "crop", "tile"] as const);
      n.imageScale = amount !== undefined && Number.isFinite(Number(amount)) ? Number(amount) : undefined;
      break;
    }
    case "adjust": n.adjust = v === "none" ? undefined : parseAdjust(v); break;
    case "src": n.src = v === "none" ? undefined : v.trim(); if (v === "none") n.image = undefined; break;
    case "focus": {
      const f = v.trim().split(/\s+/).map((x) => number(key, x));
      if (f.length !== 2) throw new Error(`focus="${v}": 2 numbers in % (x y)`);
      n.focus = [f[0], f[1]];
      break;
    }
    case "fills": n.fills = parsePaints(v, gradientOf); if (!n.fills.length) n.fills = undefined; break;
    case "strokes": n.strokes = parseStrokes(v); if (!n.strokes.length) n.strokes = undefined; break;
    case "blend": n.blend = v === "normal" ? undefined : oneOf(key, v, BLENDS); break;
    case "smooth": n.smooth = Math.max(0, Math.min(1, number(key, v))) || undefined; break;
    case "texture": {
      // torn / wrinkled / rough: the edge effect; anything else: the pattern fill.
      const edge = parseTexture(v);
      n.effects = (n.effects ?? []).filter((e) => e.type !== "texture");
      if (edge) n.effects.push(edge);
      else n.texture = v === "none" ? undefined : oneOfTexture(v);
      break;
    }
    case "noise": n.effects = [...(n.effects ?? []).filter((e) => e.type !== "noise"), ...(v === "none" ? [] : [parseNoise(v)])]; break;
    case "shader": n.effects = [...(n.effects ?? []).filter((e) => e.type !== "shader"), ...(v === "none" ? [] : [parseShader(v)])]; break;
    case "profile": n.strokeProfile = v === "uniform" || v === "none" ? undefined : oneOf(key, v, ["taper", "start", "end"] as const); break;
    case "join": n.strokeJoin = v === "round" ? undefined : oneOf(key, v, ["miter", "round", "bevel"] as const); break;
    case "reverse": n.strokeReverse = v !== "false" || undefined; break;
    case "dynamic": n.strokeDynamic = v === "none" ? undefined : parseDynamic(v); break;
    case "brush": {
      const b = v === "none" ? null : parseBrush(v);
      if (v !== "none" && !b) throw new Error(`brush="${v}": one of ${BRUSHES.join(" / ")}, then a seed ("honky-tonk 3")`);
      n.brush = b ?? undefined;
      break;
    }
    case "art": {
      if (v === "none") {
        n.art = undefined;
        break;
      }
      const [kind, seed = "1"] = v.trim().split(/\s+/);
      n.art = { kind: oneOf(key, kind, ART_KINDS), seed: number(key, seed) };
      break;
    }
    case "mask": n.mask = v !== "false" || undefined; break;
    case "layoutGrid": {
      if (v === "none") {
        n.grids = undefined;
        break;
      }
      const [kind, ...rest] = v.trim().split(/\s+/);
      const k = oneOf(key, kind, ["columns", "rows", "square"] as const);
      const [count = 4, gutter = 16, margin = 16] = rest.map((x) => number(key, x));
      n.grids = [k === "square" ? { kind: k, count: 0, gutter: 0, margin: 0, size: count } : { kind: k, count, gutter, margin }];
      break;
    }
    case "strokeSides": {
      // Sides by letter ("b" a bottom rule, "tb", "x", "y") at strokeW, or 1-4 numbers as CSS.
      const t = v.trim().toLowerCase();
      if (/^[tbrlxy]+$/.test(t)) {
        const w = n.strokeW ?? 1;
        const on = (c: string) => (t.includes(c) ? w : 0);
        n.strokeSides = [on("t") || on("y"), on("r") || on("x"), on("b") || on("y"), on("l") || on("x")];
        break;
      }
      const q = padding(t.replace(/^pad=/, ""));
      n.strokeSides = q;
      break;
    }
    case "strokeStyle": n.strokeStyle = oneOf(key, v, ["solid", "dashed", "dotted"] as const); break;
    case "dash": n.strokeDash = parseDash(v); n.strokeStyle = undefined; break;
    case "ends": n.ends = v === "none" ? undefined : parseEnds(v); break;
    case "light": n.light = v === "none" ? undefined : parseLight(v); break;
    case "animate": n.animate = v === "none" ? undefined : parseAnim(v); break;
    case "sprite": n.sprite = v === "none" ? undefined : parseSprite(v); break;
    // A motion of the design's list by name (or a built-in: "Fade up"); delay, plays, start with it.
    case "motion": n.motion = v === "none" || !v.trim() ? undefined : { ...n.motion, name: v.trim() }; settleMotion(n); break;
    case "delay": {
      const ms = Math.max(0, Math.min(60000, number(key, v)));
      if (n.animate && !n.motion) n.animate = { ...n.animate, delay: ms };
      else (n.motion ??= { name: "" }).delay = ms;
      break;
    }
    case "role": n.role = v === "none" ? undefined : oneOf(key, v, ROLES); break;
    case "plays": (n.motion ??= { name: "" }).plays = oneOf(key, v, ["loop", "once"] as const); break;
    case "start": (n.motion ??= { name: "" }).start = oneOf(key, v, ["load", "view", "scroll"] as const) as MotionStart; break;
    case "export": {
      // A slice's picture: "png 2", "svg", "jpg 3".
      const [f, k] = v.trim().split(/\s+/);
      if (!n.slice) throw new Error('export="png 2" is for a <Slice>');
      n.slice = { format: oneOf(key, f, ["png", "jpg", "svg"] as const), scale: k ? Math.max(1, Math.min(4, Math.round(Number(k)) || 1)) : n.slice.scale };
      break;
    }
    case "stagger": n.stagger = Math.max(0, Math.min(1000, number(key, v))); break;
    case "link": n.link = v === "none" ? undefined : v.trim(); break;
    case "transition": n.transition = oneOf(key, v, ["slide", "fade", "none"] as const); break;
    case "hover": n.hover = v === "none" ? undefined : parseHover(v); break;
    case "press": n.press = v === "none" ? undefined : parsePress(v); break;
    case "onPath": n.onPath = v === "none" ? undefined : parseTextPath(v); break;
    case "strokeAlign": n.strokeAlign = oneOf(key, v, ["inside", "outside"] as const); break;
    case "sides": n.sides = number(key, v); break;
    case "path":
      if (!safePath(v)) throw new Error("path must be SVG commands (M L C Q A Z and numbers)");
      n.path = v;
      n.points = undefined;
      break;
    case "viewBox": {
      // "24 24" or "0 0 24 24": the box the path was drawn in.
      const p = v.trim().split(/[\s,]+/).map((x) => number(key, x));
      const [w, h] = p.slice(-2);
      if ((p.length !== 2 && p.length !== 4) || !(w > 0) || !(h > 0)) throw new Error(`viewBox="${v}": width height, or 0 0 width height`);
      n.vb = [w, h];
      break;
    }
    case "minW": n.minW = number(key, v); break;
    case "maxW": n.maxW = number(key, v); break;
    case "minH": n.minH = number(key, v); break;
    case "maxH": n.maxH = number(key, v); break;
    case "constraints": {
      const [h, c] = v.trim().split(/\s+/);
      n.constraints = { h: oneOf(key, h ?? "", ["left", "right", "both", "center"] as const), v: oneOf(key, c ?? "", ["top", "bottom", "both", "center"] as const) };
      break;
    }
    case "cols": layoutOf(n).dir = "grid"; layoutOf(n).cols = number(key, v); break;
    case "stroke": n.stroke = v === "none" ? undefined : v; break;
    case "strokeW": n.strokeW = number(key, v); break;
    case "radius": {
      // Per corner, as CSS: "26 26 0 0" (top-left, top-right, bottom-right, bottom-left).
      const parts = v.trim().split(/\s+/);
      if (parts.length > 1) {
        const r = padding(v);
        n.radii = r;
        n.radius = Math.max(...r);
        break;
      }
      n.radii = undefined;
      const value = bound(n, key, v);
      if (value !== null) n.radius = value;
      break;
    }
    case "opacity": n.opacity = number(key, v); break;
    case "rotation": n.rotation = number(key, v); break;
    case "hidden": n.hidden = v !== "false"; break;
    case "absolute": n.absolute = v !== "false" || undefined; break;
    case "clip": n.clip = v !== "false"; break;
    case "mode": n.mode = v === "auto" ? undefined : v; break;
    // Several, comma-separated, stack: a wide glow and a tight one.
    case "shadow": n.effects = v === "none" ? n.effects?.filter((e) => e.type !== "shadow") : [...(n.effects ?? []).filter((e) => e.type !== "shadow"), ...v.split(/,(?![^(]*\))/).map((x) => shadowOf(x.trim()))]; n.shadow = undefined; break;
    case "blur":
    case "glass":
    case "bgblur": {
      const type = key;
      n.effects = (n.effects ?? []).filter((e) => e.type !== type);
      if (v === "none") break;
      if (type === "glass") n.effects.push(parseGlass(v));
      else if (type === "blur" && v.trim().startsWith("progressive")) n.effects.push(parseProgressive(v)!);
      else n.effects.push({ type, x: 0, y: 0, blur: number(key, v), spread: 0, color: "#000000" });
      break;
    }
    case "dir": layoutOf(n).dir = oneOf(key, v, ["row", "column", "grid"] as const); break;
    case "gap": {
      const l = layoutOf(n);
      const value = bound(n, key, v);
      if (value !== null) l.gap = value;
      break;
    }
    case "pad": {
      const l = layoutOf(n);
      if (v.startsWith("$")) bound(n, key, v);
      else l.pad = padding(v);
      break;
    }
    case "align": layoutOf(n).align = oneOf(key, v, ["start", "center", "end", "stretch"] as const); break;
    case "justify": layoutOf(n).justify = oneOf(key, v, ["start", "center", "end", "space-between"] as const); break;
    case "wrap": layoutOf(n).wrap = v !== "false"; break;
    case "layout": if (v === "none") n.layout = undefined; else layoutOf(n); break;
    case "text": n.text = v; n.runs = undefined; break;
    case "size": {
      const value = bound(n, "fontSize", v);
      if (value !== null) n.fontSize = value;
      break;
    }
    case "family":
      n.fontFamily = oneOf(key, v, FONTS);
      break;
    case "italic": n.italic = v !== "false"; break;
    case "underline": n.underline = v !== "false"; break;
    case "case": n.textCase = v === "none" ? undefined : oneOf(key, v, ["upper", "lower", "title"] as const); break;
    case "style": // what an agent writes first
    case "textStyle": n.textStyle = v === "none" ? undefined : v; break;
    case "weight": n.fontWeight = number(key, v); break;
    case "color": n.color = v; break;
    case "textAlign": n.textAlign = oneOf(key, ({ start: "left", end: "right", justify: "left" } as Record<string, string>)[v] ?? v, ["left", "center", "right"] as const); break;
    case "lineHeight": n.lineHeight = number(key, v); break;
    case "letterSpacing": n.letterSpacing = number(key, v); break;
    default: return false;
  }
  return true;
}

/** "x y blur spread color", the short forms too. */
function shadowOf(v: string): Effect {
  const parts = v.trim().split(/\s+/);
  const color = parts.length && !/^-?[\d.]+$/.test(parts[parts.length - 1]) ? parts.pop()! : "#00000024";
  const [x = 0, y = 4, blur = 14, spread = 0] = parts.map((p) => number("shadow", p));
  return { type: "shadow", x, y, blur, spread, color };
}

const ATTRS = "name x y w h absolute path viewBox fill fills gradient image src art focus fit texture noise shader adjust brush dynamic profile join reverse blend smooth mask glass layoutGrid strokes stroke strokeW strokeSides strokeStyle dash ends light animate motion delay plays start role sprite onPath link transition stagger hover press export strokeAlign radius opacity rotation hidden clip mode shadow blur bgblur sides minW maxW minH maxH constraints dir cols gap pad align justify wrap size weight color textAlign lineHeight letterSpacing family italic underline case textStyle";

function instanceOf(doc: DrawDoc, tag: Tag): DrawNode | null {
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
function textLayers(n: DrawNode): string[] {
  return [...(n.type === "text" ? [n.name] : []), ...(n.children ?? []).flatMap(textLayers)];
}

/** Text, or a <Span> in a <Text>; spaces around a span are kept as one. */
function runOf(kid: Tag | string): TextRun {
  if (typeof kid === "string") return { text: kid };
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

/** <Repeat> → a frame of copies of its one child (draw-repeat.ts). */
function repeatOf(doc: DrawDoc, tag: Tag): DrawNode {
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

/** <Ring> → a frame with its children evenly round a circle, its ring and spokes (draw-ring.ts). */
function ringOf(doc: DrawDoc, tag: Tag): DrawNode {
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

function nodeOf(doc: DrawDoc, tag: Tag): DrawNode {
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
      if (styled) n.runs = runs.filter((r) => r.text !== "");
    } else if (tag.attrs.text === undefined) n.text = "";
    n.text ??= "";
    if (!n.text.trim() && !Object.keys(tag.attrs).some((k) => k.startsWith("$"))) throw new Error(`<${tag.name}${tag.attrs.name ? ` name="${tag.attrs.name}"` : ""}> is empty: put the words inside, <Text size="14">Kasir pagi</Text>`);
    if (tag.attrs.name === undefined) n.name = n.text.slice(0, 32) || "Text";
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
  // A 3D object or a photo by name: fetched by kanvas_tulis before this (draw-assets.ts).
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
function chipOf(t: DrawNode): DrawNode {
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
function bareTexts(n: DrawNode, dy = 0): { t: DrawNode; y: number }[] {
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
function isLightInk(c: string | undefined): boolean {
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

function pictureOf(doc: DrawDoc, src: string): string | undefined {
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

/** <Motion> anywhere in markup goes into the design's motion list, not onto the canvas. */
export function takeMotion(doc: DrawDoc, t: Tag): boolean {
  if (t.name.toLowerCase() !== "motion") return false;
  upsertMotion(doc, parseMotion(t));
  return true;
}

const size = (v: number, s?: Sizing) => (s && s !== "fixed" ? s : String(Math.round(v)));

/** A layer as markup, ids included: what the agent reads. `depth`: how far down. */
export function toMarkup(doc: DrawDoc, n: DrawNode, depth = 12, indent = ""): string {
  const attrs: [string, string | number | undefined][] = [["id", n.id]];
  const keep = (k: string, v: string | number | boolean | undefined) => {
    if (v !== undefined && v !== false && v !== "") attrs.push([k, String(v)]);
  };
  const c = n.type === "instance" ? componentOf(doc, n) : undefined;
  if (c) {
    const values = propValues(c, n);
    for (const p of c.props ?? []) if (n.props?.[p.name] !== undefined) keep(p.name, String(values[p.name]));
    for (const [layer, q] of Object.entries(n.over ?? {})) for (const [k, v] of Object.entries(q)) if (typeof v !== "object") keep(`${layer}.${k === "fontSize" ? "size" : k === "fontWeight" ? "weight" : k}`, v as string | number);
  } else if (n.type !== "text" || n.name !== (n.text ?? "").slice(0, 32)) keep("name", n.name);
  if (n.sizeW !== undefined || n.type !== "text") keep("w", size(n.w, n.sizeW));
  if (n.type !== "line" && (n.sizeH !== undefined || n.type !== "text")) keep("h", size(n.h, n.sizeH));
  keep("absolute", n.absolute);
  keep("x", n.x || undefined);
  keep("y", n.y || undefined);
  keep("fill", n.fill);
  if (n.gradient) {
    const g = n.gradient;
    keep("gradient", gradientText(g));
  }
  if (n.image) keep("src", n.src ?? pickedSrc(n.image));
  if (n.art) keep("art", `${n.art.kind} ${n.art.seed}`);
  if (n.focus) keep("focus", n.focus.join(" "));
  if (n.imageFit && n.imageFit !== "cover") keep("fit", `${n.imageFit}${n.imageScale !== undefined ? ` ${n.imageScale}` : ""}`);
  if (n.adjust && adjustText(n.adjust)) keep("adjust", adjustText(n.adjust));
  if (n.fills?.length) keep("fills", paintsText(n.fills));
  if (n.strokes?.length) keep("strokes", strokesText(n.strokes));
  keep("blend", n.blend);
  keep("smooth", n.smooth);
  keep("texture", n.texture);
  keep("mask", n.mask);
  if (n.grids?.[0]) keep("layoutGrid", n.grids[0].kind === "square" ? `square ${n.grids[0].size ?? 8}` : `${n.grids[0].kind} ${n.grids[0].count} ${n.grids[0].gutter} ${n.grids[0].margin}`);
  keep("sides", n.sides);
  if (n.type === "vector") {
    keep("path", n.path);
    if (n.vb) keep("viewBox", n.vb.join(" "));
  }
  keep("stroke", n.stroke);
  keep("strokeW", n.strokeW);
  keep("strokeSides", n.strokeSides?.join(" "));
  keep("strokeStyle", n.strokeStyle);
  if (n.strokeDash) keep("dash", dashText(n.strokeDash));
  if (n.ends) keep("ends", endsText(n.ends));
  if (n.light) keep("light", lightText(n.light));
  if (n.animate) keep("animate", animText(n.animate));
  if (n.sprite) keep("sprite", spriteText(n.sprite));
  if (n.motion) for (const [k, v] of useAttrs(n.motion)) keep(k, v);
  keep("role", n.role);
  if (n.onPath) keep("onPath", n.onPath);
  if (n.slice) keep("export", `${n.slice.format} ${n.slice.scale}`);
  keep("link", n.link);
  keep("transition", n.transition);
  keep("hover", n.hover);
  keep("press", n.press);
  keep("strokeAlign", n.strokeAlign);
  keep("radius", n.vars?.radius ? `$${n.vars.radius}` : n.radii ? n.radii.join(" ") : n.radius);
  keep("minW", n.minW);
  keep("maxW", n.maxW);
  keep("minH", n.minH);
  keep("maxH", n.maxH);
  if (n.constraints) keep("constraints", `${n.constraints.h} ${n.constraints.v}`);
  keep("opacity", n.opacity);
  keep("rotation", n.rotation);
  keep("hidden", n.hidden);
  keep("clip", n.clip);
  keep("mode", n.mode);
  const shadows = (n.effects ?? []).filter((f) => f.type === "shadow");
  if (shadows.length) keep("shadow", shadows.map((e) => `${e.x} ${e.y} ${e.blur} ${e.spread} ${e.color}`).join(", "));
  for (const f of n.effects ?? []) {
    const fancy = effectMarkup(f);
    if (fancy) keep(fancy[0], fancy[1]);
  }
  for (const t of ["blur", "bgblur", "glass"] as const) {
    const f = n.effects?.find((x) => x.type === t);
    if (f && !effectMarkup(f)) keep(t, f.blur);
  }
  keep("profile", n.strokeProfile);
  keep("join", n.strokeJoin);
  if (n.strokeReverse) keep("reverse", "true");
  if (n.strokeDynamic) keep("dynamic", [n.strokeDynamic.freq, n.strokeDynamic.wiggle, n.strokeDynamic.smooth, ...(n.strokeDynamic.seed !== undefined ? [n.strokeDynamic.seed] : [])].join(" "));
  if (n.brush) keep("brush", `${n.brush.kind}${n.brush.seed !== undefined ? ` ${n.brush.seed}` : ""}`);
  const l = n.layout;
  if (l) {
    if (l.dir === "grid") keep("cols", l.cols ?? 2);
    keep("gap", n.vars?.gap ? `$${n.vars.gap}` : l.gap || undefined);
    if (n.vars?.pad) keep("pad", `$${n.vars.pad}`);
    else if (l.pad.some(Boolean)) keep("pad", l.pad.join(" "));
    if (l.align !== "start") keep("align", l.align);
    if (l.justify !== "start") keep("justify", l.justify);
    keep("wrap", l.wrap);
  }
  if (n.type === "text") {
    keep("textStyle", n.textStyle);
    keep("family", n.fontFamily);
    keep("italic", n.italic);
    keep("underline", n.underline);
    keep("case", n.textCase);
    keep("size", n.vars?.fontSize ? `$${n.vars.fontSize}` : n.fontSize);
    keep("weight", n.fontWeight);
    keep("color", n.color);
    keep("textAlign", n.textAlign);
    keep("lineHeight", n.lineHeight);
    keep("letterSpacing", n.letterSpacing);
  }
  const name = c ? pascal(c.name) : n.slice ? "Slice" : n.type === "frame" ? (l ? (l.dir === "row" ? "Row" : l.dir === "grid" ? "Grid" : "Col") : "Frame") : n.type[0].toUpperCase() + n.type.slice(1);
  const open = `${indent}<${name} ${attrs.map(([k, v]) => `${k}="${escape(String(v))}"`).join(" ")}`;
  if (n.type === "text") {
    const body = n.runs?.length
      ? n.runs.map((r) => {
          const a = [r.bold ? ' bold="true"' : "", r.italic ? ' italic="true"' : "", r.color ? ` color="${escape(r.color)}"` : "", r.size ? ` size="${r.size}"` : "", r.family ? ` family="${escape(r.family)}"` : ""].join("");
          return a ? `<Span${a}>${escape(r.text)}</Span>` : escape(r.text);
        }).join("")
      : escape(n.text ?? "");
    return `${open}>${body}</${name}>`;
  }
  if (!n.children?.length) return `${open}/>`;
  if (depth <= 0) return `${open}><!-- ${n.children.length} children --></${name}>`;
  return `${open}>\n${n.children.map((k) => toMarkup(doc, k, depth - 1, `${indent}  `)).join("\n")}\n${indent}</${name}>`;
}
