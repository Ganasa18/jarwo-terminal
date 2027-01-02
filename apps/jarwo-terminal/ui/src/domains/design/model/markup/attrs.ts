// One tag attribute onto a layer: sizes, layout, paint, effects, motion …
// An attribute it does not know is an error naming the ones it does.
import { parseAdjust } from "../adjust";
import { parseDash } from "../../render/dash";
import { parseEnds } from "../../render/ends";
import { parseLight } from "../../render/light";
import { parseAnim, parseHover, parsePress, parseSprite } from "../motion/anim";
import { parseTextPath } from "../../render/textpath";
import { settleMotion, type MotionStart } from "../motion/motion";
import { BRUSHES, parseBrush, parseDynamic, parseGlass, parseShader, parseNoise, parseProgressive, parseTexture } from "../../render/effects";
import { FONTS } from "../../render/fonts";
import { ART_KINDS, BLENDS, parsePaints, parseStrokes } from "../../render/paint";
import { ROLES, safePath, type DrawNode, type Effect, type Gradient, type Layout, type Sizing } from "../document";
import { parseFree, parseKind } from "../boxes";
import { number, oneOf } from "./tags";

export function padding(v: string): [number, number, number, number] {
  const p = v.trim().split(/\s+/).map((x) => number("pad", x));
  if (p.length === 1) return [p[0], p[0], p[0], p[0]];
  if (p.length === 2) return [p[0], p[1], p[0], p[1]];
  // Three, as CSS: top, the sides, bottom.
  if (p.length === 3) return [p[0], p[1], p[2], p[1]];
  if (p.length === 4) return [p[0], p[1], p[2], p[3]];
  throw new Error(`pad="${v}": 1 to 4 numbers`);
}
export const SIZES: readonly string[] = ["fill", "hug", "fixed"];

/** A number or "$variable": the variable is remembered, the number kept as its fallback. */
export function bound(n: DrawNode, key: string, v: string): number | null {
  if (!v.startsWith("$")) return number(key, v);
  n.vars = { ...n.vars, [key]: v.slice(1) };
  return null;
}

/** "linear 135 $brand #f06595", stops evenly, or "radial #fff #000". */
/** "linear 135 #a #b", "radial at 30 20 #fff #fff0", "angular 0 #a@0 #a@38 #b@38 #b@100":
 *  kind, an angle, a centre (radial, angular), colours with an optional @position. */
export function gradientOf(v: string): Gradient {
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
  // CSS habit: "#a 40%" is "#a@40". Anything else that is no colour painted nothing, without a word.
  const joined = parts.reduce<string[]>((all, p) => {
    if (/^[\d.]+%$/.test(p) && all.length) all[all.length - 1] += `@${p.slice(0, -1)}`;
    else all.push(p);
    return all;
  }, []);
  const stops = joined.map((p, i) => {
    const [color, pos] = p.split("@");
    if (!/^(#[0-9a-f]{3,8}|\$[\w-]+|[a-z]+|rgba?\(.+\)|hsla?\(.+\))$/i.test(color)) throw new Error(`gradient="${v}": "${color}" is no colour; a place goes after its colour: "linear 180 #0f56b8 #5d9be2@62"`);
    return { color, at: pos !== undefined ? number("gradient", pos) : Math.round((i * 100) / (joined.length - 1)) };
  });
  return { kind, angle, ...(at ? { at } : {}), stops };
}

export const TEXTURES = ["grain", "dots", "lines", "mesh"];
export function oneOfTexture(v: string): string {
  const kind = v.trim().split(/\s+/)[0];
  if (!TEXTURES.includes(kind)) throw new Error(`texture="${v}": start with ${TEXTURES.join(" / ")} ("grain 12%", "dots 10 #ffffff 20%", "lines 120 #ffffff 15%", "mesh #a #b #c")`);
  return v.trim();
}

export function layoutOf(n: DrawNode): Layout {
  return (n.layout ??= { dir: "column", gap: 0, pad: [0, 0, 0, 0], align: "start", justify: "start" });
}

/** One attribute onto a node: for markup, and for "set" (domains/design/model/ops.ts). False: not a known one. */
/** CSS-style names small models write for the markup's own (fontFamily for family …). */
export const ALIASES: Record<string, string> = { fontFamily: "family", fontSize: "size", fontWeight: "weight", textColor: "color", borderRadius: "radius", background: "fill", backgroundColor: "fill", width: "w", height: "h", padding: "pad", letterspacing: "letterSpacing", lineheight: "lineHeight" };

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
    case "box": n.box = v === "none" ? undefined : { ...n.box, kind: parseKind(v) }; break;
    case "rank": n.box = { ...n.box, rank: Math.max(1, Math.round(number(key, v))) }; break;
    case "free": n.box = { ...n.box, free: parseFree(v) }; break;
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
    case "strike": n.strike = v !== "false"; break;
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
export function shadowOf(v: string): Effect {
  const parts = v.trim().split(/\s+/);
  const color = parts.length && !/^-?[\d.]+$/.test(parts[parts.length - 1]) ? parts.pop()! : "#00000024";
  const [x = 0, y = 4, blur = 14, spread = 0] = parts.map((p) => number("shadow", p));
  return { type: "shadow", x, y, blur, spread, color };
}

export const ATTRS = "name x y w h absolute path viewBox fill fills gradient image src art focus fit texture noise shader adjust brush dynamic profile join reverse blend smooth mask glass layoutGrid strokes stroke strokeW strokeSides strokeStyle dash ends light animate motion delay plays start role box rank free sprite onPath link transition stagger hover press export strokeAlign radius opacity rotation hidden clip mode shadow blur bgblur sides minW maxW minH maxH constraints dir cols gap pad align justify wrap size weight color textAlign lineHeight letterSpacing family italic underline strike case textStyle";
