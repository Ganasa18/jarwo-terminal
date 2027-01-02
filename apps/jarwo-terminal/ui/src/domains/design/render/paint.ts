// How a layer is painted beyond one fill (FigCraft/Figma ideas, our own code):
// several fills over the base one, each with its opacity and blend; strokes
// beyond the first as rings; textures (grain, dots, lines, mesh); stand-in art
// for photos that are not there yet (portrait, product, landscape, abstract);
// the glass effect; a mask that crops the layers above it. All of it is CSS, so
// the canvas, pictures, lint and exports draw the same thing.
import type { DrawNode, Gradient } from "../model/document";
import { parsePattern, patternLayer, patternText, type PatternSpec } from "./pattern/pattern";
import { fitLayer } from "../model/adjust";
import { shaderBehind, shaderImage } from "./effects";

/** One fill over the base fill. */
export interface Paint extends PatternSpec {
  kind: "solid" | "linear" | "radial" | "angular" | "noise" | "image" | "pattern";
  color?: string;
  gradient?: Gradient;
  image?: string;
  /** 0..1 */
  opacity?: number;
  blend?: string;
  hidden?: boolean;
}

/** A stroke beyond the first one, drawn as a ring. */
export interface StrokeLayer {
  color: string;
  w: number;
  align?: "inside" | "outside";
}

/** Stand-in art where a photo will go. */
export interface Art {
  kind: "portrait" | "product" | "landscape" | "abstract" | "drink" | "food";
  seed: number;
}

export const BLENDS = ["normal", "multiply", "screen", "overlay", "darken", "lighten", "color-dodge", "color-burn", "soft-light", "hard-light", "difference", "exclusion", "hue", "saturation", "color", "luminosity"] as const;
export const ART_KINDS: Art["kind"][] = ["portrait", "product", "landscape", "abstract", "drink", "food"];

type Css = Record<string, string>;
type Colour = (c: string) => string;

const px = (v: number) => `${Math.round(v * 100) / 100}px`;

/** A colour at an opacity, tokens included. */
const fade = (c: string, opacity: number | undefined, colour: Colour) => (opacity === undefined || opacity >= 1 ? colour(c) : `color-mix(in srgb, ${colour(c)} ${Math.round(opacity * 100)}%, transparent)`);

function gradientCss(g: Gradient, colour: Colour, opacity?: number): string {
  const stops = g.stops.map((x) => `${fade(x.color, opacity, colour)} ${x.at}%`).join(",");
  const centre = g.at ? ` at ${g.at[0]}% ${g.at[1]}%` : "";
  if (g.kind === "radial") return `radial-gradient(circle${centre},${stops})`;
  if (g.kind === "angular") return `conic-gradient(from ${g.angle}deg${centre},${stops})`;
  return `linear-gradient(${g.angle}deg,${stops})`;
}

/** The same gradient for a drawing (a Vector's fill), over its own box. Turning colours (angular)
 *  do not exist in SVG: those go across it. */
export function svgGradient(id: string, g: Gradient, colour: Colour): string {
  const stops = g.stops.map((x) => `<stop offset="${x.at}%" style="stop-color:${colour(x.color)}"/>`).join("");
  if (g.kind === "radial") return `<defs><radialGradient id="${id}" cx="${g.at?.[0] ?? 50}%" cy="${g.at?.[1] ?? 50}%" r="71%">${stops}</radialGradient></defs>`;
  return `<defs><linearGradient id="${id}" x1="0" y1="1" x2="0" y2="0" gradientTransform="rotate(${g.angle} .5 .5)">${stops}</linearGradient></defs>`;
}

/** Film grain as a picture: an SVG noise at this opacity. */
function noiseUrl(opacity: number): string {
  const a = Math.max(0.02, Math.min(1, opacity)).toFixed(2);
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='3' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 ${a} 0'/></filter><rect width='100%' height='100%' filter='url(#n)'/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

interface Layer { image: string; size: string; position: string; repeat: string; blend: string }

const layer = (image: string, blend = "normal", size = "100% 100%", position = "center", repeat = "no-repeat"): Layer => ({ image, size, position, repeat, blend });

/** "grain 12%", "dots 10 #ffffff 20%", "lines 120 #ffffff 15%", "mesh #a #b #c". */
function textureLayers(spec: string, colour: Colour): Layer[] {
  const parts = spec.trim().split(/\s+/);
  const kind = parts.shift();
  const pct = parts.find((p) => p.endsWith("%"));
  const amount = pct ? parseFloat(pct) / 100 : 0.12;
  const nums = parts.filter((p) => /^-?[\d.]+$/.test(p)).map(Number);
  const colours = parts.filter((p) => p.startsWith("#") || p.startsWith("$"));
  const c = fade(colours[0] ?? "#ffffff", amount, colour);
  if (kind === "grain") return [layer(noiseUrl(amount), "overlay", "160px 160px", "0 0", "repeat")];
  if (kind === "dots") {
    const gap = nums[0] ?? 10;
    return [layer(`radial-gradient(${c} 1px, transparent 1.4px)`, "normal", `${gap}px ${gap}px`, "0 0", "repeat")];
  }
  if (kind === "lines") {
    const angle = nums[0] ?? 120;
    return [layer(`repeating-linear-gradient(${angle}deg, ${c} 0 1px, transparent 1px 8px)`, "normal", "auto", "0 0", "repeat")];
  }
  if (kind === "mesh") {
    const [a = "#ff9a8b", b = "#a18cd1", d = "#fbc2eb"] = colours.map(colour);
    return [
      layer(`radial-gradient(at 18% 22%, ${a}, transparent 55%)`),
      layer(`radial-gradient(at 82% 28%, ${b}, transparent 55%)`),
      layer(`radial-gradient(at 50% 92%, ${d}, transparent 60%)`),
    ];
  }
  return [];
}

const ART_PALETTES = [
  ["#c98b5b", "#5b3a28", "#f1c9a2", "#7c4a2d"],
  ["#9cc0d6", "#3d5d73", "#e8bf9a", "#2f4a5d"],
  ["#d9c7a7", "#8a6f4d", "#f5d7b5", "#4b3a2a"],
  ["#c3b1e1", "#5e4b8b", "#f0c6a8", "#3b2f5c"],
  ["#a9bc9f", "#3f5139", "#efcfae", "#2c3a28"],
  ["#f2b38a", "#a2482a", "#f7d8c0", "#5c2414"],
];

/** Layers of stand-in art, from a seed: the same seed, the same picture. */
function artLayers(a: Art): Layer[] {
  const [bg1, bg2, skin, cloth] = ART_PALETTES[Math.abs(Math.round(a.seed)) % ART_PALETTES.length];
  const tilt = 140 + (a.seed * 37) % 60;
  if (a.kind === "portrait") {
    // A low-key studio portrait: soft edges, a lit face, rim light, vignette. Flat ovals read as a cartoon when large.
    const dark = (c: string, k: number) => `color-mix(in srgb, ${c} ${k}%, #000)`;
    const lit = (c: string, k: number) => `color-mix(in srgb, ${c} ${k}%, #fff)`;
    const side = 42 + ((a.seed * 13) % 16);
    return [
      layer(`radial-gradient(ellipse 120% 95% at 50% 38%, transparent 52%, rgb(0 0 0 / 0.5) 100%)`),
      layer(`radial-gradient(ellipse 9% 8% at ${side}% 33%, ${lit(skin, 70)} 0, transparent 100%)`),
      layer(`radial-gradient(ellipse 19% 16% at 50% 35%, ${skin} 0 45%, ${dark(skin, 72)} 82%, transparent 100%)`),
      layer(`radial-gradient(ellipse 22% 15% at 50% 26%, ${dark(cloth, 45)} 0 62%, transparent 100%)`),
      layer(`radial-gradient(ellipse 8% 11% at 50% 50%, ${dark(skin, 60)} 0 62%, transparent 100%)`),
      layer(`radial-gradient(ellipse 50% 30% at 50% 93%, ${dark(cloth, 80)} 0 70%, transparent 100%)`),
      layer(`radial-gradient(ellipse 52% 32% at 50% 92%, ${lit(bg1, 40)} 0 66%, transparent 74%)`),
      layer(`radial-gradient(circle at ${100 - side}% 22%, ${lit(bg1, 75)} 0, ${bg1} 25%, ${dark(bg2, 55)} 80%)`),
    ];
  }
  // Food and drink seen from above, as menus show them (a coffee looked like an egg as "product"),
  // on a table: warm neutrals, never the portrait palettes' violet.
  const [t1, t2] = [["#ece3d6", "#cdb79a"], ["#dfe5e8", "#aebcc6"], ["#f1ebe1", "#d9c8ac"], ["#e2e8dc", "#b9c6af"]][Math.abs(Math.round(a.seed)) % 4];
  if (a.kind === "drink") {
    const coffee = ["#6b4226", "#4a2c17", "#8a5a34", "#5c3a20"][Math.abs(Math.round(a.seed)) % 4];
    return [
      layer(`radial-gradient(ellipse 9% 5% at 50% 47%, #f2dfc4 0 60%, transparent 100%)`),
      layer(`radial-gradient(ellipse 15% 11% at 50% 50%, #e2c29b 0 55%, transparent 100%)`),
      layer(`radial-gradient(circle at 50% 50%, ${coffee} 0 21%, #3b2412 22.5%, transparent 23%)`),
      layer(`radial-gradient(circle at 50% 50%, #fbfaf7 0 27%, #e9e4dc 28.5%, transparent 29%)`),
      layer(`radial-gradient(ellipse 7% 4.5% at 79% 50%, #fbfaf7 0 80%, transparent 100%)`),
      layer(`radial-gradient(circle at 52% 54%, rgb(0 0 0 / 0.18) 0 30%, transparent 40%)`),
      layer(`radial-gradient(circle at 50% 50%, #f4f1ec 0 38%, #ddd6cb 39.5%, transparent 40%)`),
      layer(`radial-gradient(circle at 53% 56%, rgb(0 0 0 / 0.16) 0 40%, transparent 50%)`),
      layer(`linear-gradient(${tilt}deg, ${t1}, ${t2})`),
    ];
  }
  if (a.kind === "food") {
    const [m1, m2, m3] = [["#c8553d", "#7aa95c", "#f2c14e"], ["#a0522d", "#5f8f4e", "#e9d8a6"], ["#d98e48", "#3f7d4f", "#f4e3c1"], ["#8e3b2e", "#9bbf6a", "#f0b45a"]][Math.abs(Math.round(a.seed)) % 4];
    return [
      layer(`radial-gradient(circle at 44% 40%, #ffffff 0 1%, transparent 1.5%)`),
      layer(`radial-gradient(circle at 58% 62%, #ffffff 0 0.8%, transparent 1.3%)`),
      layer(`radial-gradient(ellipse 11% 9% at 58% 42%, ${m3} 0 75%, transparent 100%)`),
      layer(`radial-gradient(ellipse 14% 10% at 42% 58%, ${m2} 0 70%, transparent 100%)`),
      layer(`radial-gradient(ellipse 17% 13% at 50% 48%, ${m1} 0 72%, transparent 100%)`),
      layer(`radial-gradient(circle at 50% 50%, #fbfaf7 0 33%, #ece6dc 37%, #fbfaf7 38.5%, #dcd4c7 40%, transparent 40.5%)`),
      layer(`radial-gradient(circle at 53% 55%, rgb(0 0 0 / 0.18) 0 40%, transparent 50%)`),
      layer(`linear-gradient(${tilt}deg, ${t1}, ${t2})`),
    ];
  }
  if (a.kind === "product")
    return [
      layer(`radial-gradient(ellipse 22% 6% at 50% 80%, rgb(0 0 0 / 0.25), transparent 100%)`),
      layer(`radial-gradient(circle at 42% 38%, #ffffff66 0 8%, transparent 9%)`),
      layer(`radial-gradient(ellipse 26% 32% at 50% 50%, ${skin} 0 70%, ${cloth} 98%, transparent 100%)`),
      layer(`linear-gradient(${tilt}deg, ${bg1}, ${bg2})`),
    ];
  if (a.kind === "landscape")
    return [
      layer(`radial-gradient(ellipse 80% 30% at 30% 100%, ${cloth} 0 98%, transparent 100%)`),
      layer(`radial-gradient(ellipse 70% 38% at 85% 100%, ${bg2} 0 98%, transparent 100%)`),
      layer(`radial-gradient(circle at 72% 28%, ${skin} 0 9%, transparent 10%)`),
      layer(`linear-gradient(180deg, ${bg1}, ${skin})`),
    ];
  return [
    layer(`radial-gradient(at 20% 25%, ${skin}, transparent 55%)`),
    layer(`radial-gradient(at 80% 35%, ${bg1}, transparent 55%)`),
    layer(`radial-gradient(at 50% 90%, ${cloth}, transparent 60%)`),
    layer(`linear-gradient(${tilt}deg, ${bg2}, ${bg1})`),
  ];
}

function paintLayer(p: Paint, colour: Colour): Layer | null {
  if (p.hidden) return null;
  const blend = p.blend ?? "normal";
  if (p.kind === "noise") return layer(noiseUrl(p.opacity ?? 0.12), blend, "160px 160px", "0 0", "repeat");
  if (p.kind === "image" && p.image) return { ...layer(`url("${p.image}")`, blend, "cover"), position: "center" };
  if (p.kind === "pattern") {
    const t = patternLayer(p);
    return { image: t.image, size: t.size, position: t.position, repeat: "repeat", blend };
  }
  if (p.gradient) return layer(gradientCss(p.gradient, colour, p.opacity), blend);
  if (p.color) return layer(`linear-gradient(${fade(p.color, p.opacity, colour)}, ${fade(p.color, p.opacity, colour)})`, blend);
  return null;
}

/** The background of a layer that is not text: what is on top first, the base fill last. */
export function backgroundCss(n: DrawNode, colour: Colour): Css {
  const glass = n.effects?.find((e) => e.type === "glass");
  const shader = shaderBehind(n);
  const top: Layer[] = [
    ...(shader ? [layer(shaderImage(shader, n.w, n.h), shader.blendMode ?? "normal")] : []),
    ...(n.texture ? textureLayers(n.texture, colour) : []),
    ...((n.fills ?? []).map((p) => paintLayer(p, colour)).filter(Boolean) as Layer[]),
    ...(glass ? [layer(noiseUrl(0.06), "overlay", "160px 160px", "0 0", "repeat"), layer("linear-gradient(160deg, rgb(255 255 255 / 0.18), rgb(255 255 255 / 0.06))")] : []),
  ];
  const base: Layer[] = [];
  let color = "";
  if (n.gradient) base.push(layer(gradientCss(n.gradient, colour)));
  else if (n.image) {
    const f = fitLayer(n.imageFit, n.imageScale);
    base.push({ ...layer(`url("${n.image}")`, "normal", f.size, "center", f.repeat), position: n.focus ? `${n.focus[0]}% ${n.focus[1]}%` : n.imageFit === "tile" ? "0 0" : "center" });
  }
  // A stand-in written as text where a parsed one belongs (an old variant override) draws nothing.
  else if (n.art && typeof n.art === "object") base.push(...artLayers(n.art));
  if (n.fill && !n.gradient && !n.image) color = colour(n.fill);
  const all = [...top, ...base];
  if (!all.length) return color ? { background: color } : {};
  // One picture or gradient alone: the short form.
  if (!top.length && base.length === 1 && !color && !n.art) {
    const l = base[0];
    return { background: l.size === "100% 100%" ? l.image : `${l.image} ${l.position}/${l.size} ${l.repeat}` };
  }
  const out: Css = {
    "background-image": all.map((l) => l.image).join(", "),
    "background-size": all.map((l) => l.size).join(", "),
    "background-position": all.map((l) => l.position).join(", "),
    "background-repeat": all.map((l) => l.repeat).join(", "),
  };
  if (all.some((l) => l.blend !== "normal")) out["background-blend-mode"] = all.map((l) => l.blend).join(", ");
  if (color) out["background-color"] = color;
  return out;
}

/** Strokes beyond the first, and the glass edge: rings as shadows, inside ones inset. */
export function ringShadows(n: DrawNode, colour: Colour): string[] {
  const out: string[] = [];
  let inside = n.stroke && n.strokeAlign !== "outside" ? n.strokeW ?? 1 : 0;
  let outside = n.stroke && n.strokeAlign === "outside" ? n.strokeW ?? 1 : 0;
  for (const s of n.strokes ?? []) {
    if (s.align === "outside") {
      outside += s.w;
      out.push(`0 0 0 ${px(outside)} ${colour(s.color)}`);
    } else {
      inside += s.w;
      out.push(`inset 0 0 0 ${px(inside)} ${colour(s.color)}`);
    }
  }
  if (n.effects?.some((e) => e.type === "glass")) out.push("inset 0 0 0 1px rgb(255 255 255 / 0.28)");
  return out;
}

/** Smooth corners (squircle), where the browser can; plain round corners elsewhere. */
export function smoothCss(n: DrawNode): Css {
  if (!n.smooth || !(n.radius || n.vars?.radius)) return {};
  return { "corner-shape": `superellipse(${(1 + Math.min(1, n.smooth) * 1.2).toFixed(2)})` };
}

/** A mask crops the layers placed after it in the same parent, by hand (not in a layout). */
export function maskCss(n: DrawNode, parent: DrawNode | null): Css {
  if (!parent?.children || (parent.layout && !n.absolute)) return {};
  if (n.mask) return { visibility: "hidden" };
  const list = parent.children;
  const at = list.indexOf(n);
  let m: DrawNode | undefined;
  for (let i = at - 1; i >= 0; i--) if (list[i].mask && !list[i].hidden) {
    m = list[i];
    break;
  }
  if (!m || n.rotation) return {};
  // A drawn shape (a curved screen, a torn edge): its path as the mask, where the shape stands.
  if (m.type === "vector" && m.path && /^[\d\s,.eE+\-a-zA-Z]+$/.test(m.path)) {
    const [w, h] = m.vb ?? [m.w, m.h];
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${m.w}" height="${m.h}" preserveAspectRatio="none"><path d="${m.path}" fill-rule="evenodd"/></svg>`;
    const mask = `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${px(m.x - n.x)} ${px(m.y - n.y)} / ${px(m.w)} ${px(m.h)} no-repeat`;
    return { mask, "-webkit-mask": mask };
  }
  if (m.type === "ellipse") return { "clip-path": `ellipse(${px(m.w / 2)} ${px(m.h / 2)} at ${px(m.x - n.x + m.w / 2)} ${px(m.y - n.y + m.h / 2)})` };
  const top = m.y - n.y;
  const left = m.x - n.x;
  const right = n.x + n.w - (m.x + m.w);
  const bottom = n.y + n.h - (m.y + m.h);
  return { "clip-path": `inset(${px(top)} ${px(right)} ${px(bottom)} ${px(left)}${m.radius ? ` round ${px(m.radius)}` : ""})` };
}

/** "noise 18% overlay; radial at 80 10 #d4f36b66 #0000 screen; #ffffff 25%": top first. */
export function parsePaints(v: string, gradientOf: (s: string) => Gradient): Paint[] {
  if (v.trim() === "none" || !v.trim()) return [];
  return v.split(";").map((raw) => {
    const parts = raw.trim().split(/\s+/);
    const blend = parts.find((p) => (BLENDS as readonly string[]).includes(p));
    const pct = parts.find((p) => p.endsWith("%") && !p.includes("@"));
    const rest = parts.filter((p) => p !== blend && p !== pct);
    const opacity = pct ? Math.max(0, Math.min(1, parseFloat(pct) / 100)) : undefined;
    const base = { ...(opacity !== undefined ? { opacity } : {}), ...(blend && blend !== "normal" ? { blend } : {}) };
    const kind = rest[0]?.toLowerCase();
    if (kind === "noise") return { kind: "noise", ...base } as Paint;
    if (kind === "pattern") return { kind: "pattern", ...parsePattern(rest.slice(1)), ...base } as Paint;
    if (kind === "linear" || kind === "radial" || kind === "angular" || kind === "conic") return { kind: kind === "conic" ? "angular" : kind, gradient: gradientOf(rest.join(" ")), ...base } as Paint;
    if (!rest[0]) throw new Error(`fills: "${raw.trim()}" has no colour`);
    return { kind: "solid", color: rest[0], ...base } as Paint;
  });
}

/** "#ffffff 1 inside; $line 2 outside": the strokes after the first. */
export function parseStrokes(v: string): StrokeLayer[] {
  if (v.trim() === "none" || !v.trim()) return [];
  return v.split(";").map((raw) => {
    const parts = raw.trim().split(/\s+/);
    const color = parts.find((p) => p.startsWith("#") || p.startsWith("$") || p.startsWith("rgb"));
    if (!color) throw new Error(`strokes: "${raw.trim()}" has no colour`);
    const w = Number(parts.find((p) => /^[\d.]+$/.test(p)) ?? 1);
    return { color, w, ...(parts.includes("outside") ? { align: "outside" as const } : {}) };
  });
}

export const paintsText = (list: Paint[]) =>
  list.map((p) => [p.kind === "noise" ? "noise" : p.kind === "pattern" ? patternText(p) : p.gradient ? gradientText(p.gradient) : p.color ?? "", ...(p.opacity !== undefined ? [`${Math.round(p.opacity * 100)}%`] : []), ...(p.blend ? [p.blend] : [])].join(" ")).join("; ");

export const strokesText = (list: StrokeLayer[]) => list.map((s) => [s.color, s.w, ...(s.align === "outside" ? ["outside"] : [])].join(" ")).join("; ");

export function gradientText(g: Gradient): string {
  return [g.kind, ...(g.kind !== "radial" ? [g.angle] : []), ...(g.at ? ["at", ...g.at] : []), ...g.stops.map((x) => `${x.color}@${x.at}`)].join(" ");
}
