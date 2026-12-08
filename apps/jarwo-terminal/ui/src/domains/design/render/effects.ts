// Effects drawn with SVG filters (mockup kanvas-efek-lanjut.png): brushes on
// lines and vectors, a texture that tears or wrinkles a layer's edge, noise in
// one colour or many, a layer blur that grows from sharp to soft, and glass
// that bends what is behind it. Each filter is a data: URL in the CSS itself
// (Chromium and WebView2 take `filter` and `backdrop-filter: url(data:…#f)`),
// so the canvas, pictures, lint and exports draw the same thing from css().
import type { DrawNode, Effect } from "../model/document";

export const BRUSHES = ["honky-tonk", "screamo", "chalk", "spray", "dry", "double", "taper"] as const;
export const SHADERS = ["liquid", "aurora", "plasma", "waves", "halftone"] as const;
export const DOT_SHAPES = ["circle", "square", "line"] as const;
export const PROFILES = ["uniform", "taper", "start", "end"] as const;
export type Brush = (typeof BRUSHES)[number];
export const TEXTURE_KINDS = ["torn", "wrinkled", "rough", "stamp", "brush"] as const;
export const NOISE_MODES = ["mono", "duo", "multi"] as const;

const enc = (svg: string) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg">${svg}</svg>`)}#f")`;
const n2 = (v: number) => Math.round(v * 1000) / 1000;
const seedOf = (s: number | undefined) => Math.max(0, Math.round(s ?? 1));

/** #rrggbb(aa) → 0..1 channels, for a colour matrix. */
function rgb(color: string): [number, number, number] {
  const m = /^#([0-9a-f]{6})/i.exec(color.trim());
  if (!m) return [1, 1, 1];
  const v = parseInt(m[1], 16);
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255].map(n2) as [number, number, number];
}

/** Grain over a stroke, by preset; the seed changes the grain. */
export function brushFilter(kind: string, seed?: number): string {
  const s = seedOf(seed);
  const region = 'x="-10%" y="-150%" width="120%" height="400%"';
  switch (kind) {
    case "screamo":
      return enc(`<filter id="f" ${region}><feTurbulence type="turbulence" baseFrequency="0.35" numOctaves="3" seed="${s}"/><feDisplacementMap in="SourceGraphic" scale="6" xChannelSelector="R" yChannelSelector="G"/></filter>`);
    case "chalk":
      return enc(`<filter id="f" ${region}><feTurbulence type="fractalNoise" baseFrequency="1.4" seed="${s}" result="n"/><feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -2.2 1.4" result="h"/><feComposite in="SourceGraphic" in2="h" operator="in"/></filter>`);
    case "spray":
      return enc(`<filter id="f" ${region}><feGaussianBlur stdDeviation="2.5" result="b"/><feTurbulence type="fractalNoise" baseFrequency="2" seed="${s}" result="n"/><feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -3 1.6" result="d"/><feComposite in="b" in2="d" operator="in"/></filter>`);
    case "dry":
      // Dry brush: streaks along the stroke where the bristles ran out of paint.
      return enc(`<filter id="f" ${region}><feTurbulence type="fractalNoise" baseFrequency="0.015 0.9" numOctaves="2" seed="${s}" result="n"/><feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -3 1.9" result="h"/><feComposite in="SourceGraphic" in2="h" operator="in" result="c"/><feTurbulence type="fractalNoise" baseFrequency="0.8" seed="${s + 3}" result="e"/><feDisplacementMap in="c" in2="e" scale="3"/></filter>`);
    case "double":
      // Several thin passes next to each other, like a hand going over the line twice.
      return enc(`<filter id="f" ${region}><feMorphology in="SourceGraphic" operator="erode" radius="1.2" result="t"/><feOffset in="t" dy="-3" result="a"/><feOffset in="t" dy="3" result="b"/><feTurbulence type="fractalNoise" baseFrequency="0.6" seed="${s}" result="n"/><feDisplacementMap in="a" in2="n" scale="3" result="a2"/><feDisplacementMap in="b" in2="n" scale="4" result="b2"/><feMerge><feMergeNode in="a2"/><feMergeNode in="t"/><feMergeNode in="b2"/></feMerge></filter>`);
    case "taper": {
      // Fades both ends along the width: a hand-drawn stroke that lifts off.
      const ramp = encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 10" preserveAspectRatio="none"><linearGradient id="g"><stop offset="0" stop-opacity="0"/><stop offset=".25" stop-opacity="1"/><stop offset=".75" stop-opacity="1"/><stop offset="1" stop-opacity="0"/></linearGradient><rect width="100" height="10" fill="url(#g)"/></svg>`);
      return enc(`<filter id="f" x="0" y="-150%" width="100%" height="400%"><feImage href="data:image/svg+xml,${ramp}" preserveAspectRatio="none" result="r"/><feComposite in="SourceGraphic" in2="r" operator="in"/></filter>`);
    }
    default:
      return enc(`<filter id="f" ${region}><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="${s}"/><feDisplacementMap in="SourceGraphic" scale="4" xChannelSelector="R" yChannelSelector="G"/></filter>`);
  }
}

/** The layer's own edge torn, wrinkled or roughened. `size`: the bites in px; `radius`: how deep. */
function textureFilter(e: Effect): string {
  const kind = e.kind ?? "torn";
  const sx = Math.max(2, e.size ?? (kind === "wrinkled" ? 88 : kind === "rough" ? 6 : 22));
  const sy = Math.max(2, e.size2 ?? sx);
  const depth = Math.max(0, e.radius ?? (kind === "wrinkled" ? 8 : kind === "rough" ? 3 : 18));
  const octaves = kind === "wrinkled" ? 2 : kind === "rough" ? 1 : 4;
  // Only the edge moves: the alpha is displaced and cuts the layer, so text and pictures inside
  // stay sharp (displacing the whole layer made a card's title wobble, 2026-11-07).
  return enc(`<filter id="f" x="-10%" y="-10%" width="120%" height="120%"><feTurbulence type="fractalNoise" baseFrequency="${n2(1 / sx)} ${n2(1 / sy)}" numOctaves="${octaves}" seed="${seedOf(e.seed)}" result="n"/><feDisplacementMap in="SourceAlpha" in2="n" scale="${n2(depth)}" xChannelSelector="R" yChannelSelector="G" result="edge"/><feComposite in="SourceGraphic" in2="edge" operator="in"/></filter>`);
}

/** A dry-brush edge (the brush-stroke mask from Figma reels): what is inside stays as it is,
 * only the edge turns into bristles. The alpha is blurred into a ramp `size` wide, long thin
 * noise (bristles) is added and the sum cut at one half: inside always stays (ramp 1 plus the
 * least noise is over the cut), outside never shows, the edge frays. */
function brushEdgeFilter(e: Effect): string {
  const size = Math.max(4, e.size ?? 18);
  const seed = seedOf(e.seed);
  return enc(`<filter id="f" x="-5%" y="-5%" width="110%" height="110%"><feGaussianBlur in="SourceAlpha" stdDeviation="${n2(size / 2.5)}" result="soft"/><feTurbulence type="fractalNoise" baseFrequency="${n2(0.7 / size)} ${n2(9 / size)}" numOctaves="3" seed="${seed}" result="n"/><feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  1 0 0 0 0" result="na"/><feComposite in="soft" in2="na" operator="arithmetic" k2="1" k3="0.9" k4="-0.45" result="m"/><feComponentTransfer in="m" result="cut"><feFuncA type="discrete" tableValues="0 1"/></feComponentTransfer><feComposite in="SourceGraphic" in2="cut" operator="in"/></filter>`);
}

/** A postage-stamp edge: round bites spaced evenly along every side, cut with a mask
 * (holes on a tile grid offset by half a tile, the inside kept by a solid layer).
 * `size`: hole spacing, `radius`: hole radius. A mask also cuts the layer's own shadow:
 * put the shadow on a parent. */
function stampMask(e: Effect, w: number, h: number): Record<string, string> {
  const gap = Math.max(4, e.size ?? 16);
  const r = Math.min(gap / 2 - 0.5, Math.max(1, e.radius ?? 4));
  const fit = (len: number) => (len > 0 ? n2(len / Math.max(1, Math.round(len / gap))) : n2(gap));
  const sx = fit(w), sy = fit(h);
  const image = `radial-gradient(circle at center, transparent ${n2(r)}px, #000 ${n2(r + 0.5)}px), linear-gradient(#000, #000)`;
  const size = `${sx}px ${sy}px, calc(100% - ${n2(2 * r)}px) calc(100% - ${n2(2 * r)}px)`;
  const position = `${n2(-sx / 2)}px ${n2(-sy / 2)}px, center`;
  return { "mask-image": image, "mask-size": size, "mask-position": position, "mask-repeat": "repeat, no-repeat", "-webkit-mask-image": image, "-webkit-mask-size": size, "-webkit-mask-position": position, "-webkit-mask-repeat": "repeat, no-repeat" };
}

/** Grain over the layer: grey, one colour, or many. `size`: grain size; `density`: 0..100. */
function noiseFilter(e: Effect): string {
  const mode = e.mode ?? "mono";
  const freq = n2(0.9 / Math.max(0.1, e.size ?? 0.8));
  const a = n2(Math.min(1, Math.max(0, (e.density ?? 40) / 100)));
  // Specks laid over the layer as they are: overlay or soft light barely move dark or saturated colours.
  const blend = e.blendMode ?? "normal";
  const grain = `<feTurbulence type="fractalNoise" baseFrequency="${freq}" numOctaves="2" seed="${seedOf(e.seed)}"/>`;
  const alpha = `0 0 0 ${n2(-1.6 * a * 2)} ${n2(a * 1.6)}`;
  let colour: string;
  if (mode === "duo") {
    const [r, g, b] = rgb(e.color);
    colour = `<feColorMatrix type="matrix" values="0 0 0 0 ${r}  0 0 0 0 ${g}  0 0 0 0 ${b}  ${alpha}"/>`;
  } else if (mode === "multi") {
    colour = `<feColorMatrix type="saturate" values="4"/><feColorMatrix type="matrix" values="1.3 0 0 0 0  0 1.3 0 0 0  0 0 1.3 0 0  ${alpha}"/>`;
  } else {
    colour = `<feColorMatrix type="matrix" values="0 0 0 0 0.6  0 0 0 0 0.6  0 0 0 0 0.6  ${alpha}"/>`;
  }
  return enc(`<filter id="f">${grain}${colour}<feComposite in2="SourceGraphic" operator="in"/><feBlend in2="SourceGraphic" mode="${blend}"/></filter>`);
}

/** A layer blur that starts sharp and ends at `end` px, from `from`% along `angle` (180 = top to bottom). */
function progressiveFilter(e: Effect): string {
  const end = Math.max(0, e.end ?? e.blur ?? 12);
  const start = Math.max(0, e.start ?? 0);
  const from = Math.min(100, Math.max(0, e.from ?? 35));
  const angle = e.angle ?? 180;
  const ramp = encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" preserveAspectRatio="none"><linearGradient id="g" gradientTransform="rotate(${angle - 180} .5 .5)" x1="0" y1="0" x2="0" y2="1"><stop offset="${from / 100}" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#fff" stop-opacity="1"/></linearGradient><rect width="100" height="100" fill="url(#g)"/></svg>`);
  const base = start > 0 ? `<feGaussianBlur in="SourceGraphic" stdDeviation="${n2(start / 2)}" result="s"/>` : `<feOffset in="SourceGraphic" result="s"/>`;
  return enc(`<filter id="f" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB">${base}<feGaussianBlur in="SourceGraphic" stdDeviation="${n2(end / 2)}" edgeMode="duplicate" result="b"/><feImage href="data:image/svg+xml,${ramp}" preserveAspectRatio="none" result="r"/><feComposite in="b" in2="r" operator="in" result="m"/><feMerge><feMergeNode in="s"/><feMergeNode in="m"/></feMerge></filter>`);
}

/** What is behind glass, bent at the edges; `disperse` splits red and blue a little. */
function refractFilter(e: Effect): string {
  const scale = Math.max(0, e.refract ?? 30);
  const d = Math.max(0, Math.min(1, e.disperse ?? 0));
  const map = `<feTurbulence type="fractalNoise" baseFrequency="0.012" numOctaves="1" seed="${seedOf(e.seed)}" result="m"/>`;
  if (!d) return enc(`<filter id="f">${map}<feDisplacementMap in="SourceGraphic" in2="m" scale="${n2(scale)}" xChannelSelector="R" yChannelSelector="G"/></filter>`);
  const ch = (name: string, k: number, keep: string) => `<feDisplacementMap in="SourceGraphic" in2="m" scale="${n2(scale * k)}" xChannelSelector="R" yChannelSelector="G" result="${name}d"/><feColorMatrix in="${name}d" type="matrix" values="${keep}" result="${name}"/>`;
  return enc(`<filter id="f">${map}${ch("r", 1 + d, "1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0")}${ch("g", 1, "0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0")}${ch("b", 1 - d, "0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0")}<feComposite in="r" in2="g" operator="arithmetic" k2="1" k3="1" result="rg"/><feComposite in="rg" in2="b" operator="arithmetic" k2="1" k3="1"/></filter>`);
}

/** Halftone dots (Figma's shader): the layer's own light and dark become dots that grow where it is dark.
 *  The dot tile is a gradient (centre bright) laid over the layer's size; dot = where tile < darkness. */
function halftoneFilter(e: Effect, w: number, h: number): string {
  const size = Math.max(3, e.size ?? 12);
  const angle = e.angle ?? 45;
  const contrast = Math.max(0.1, (e.contrast ?? 100) / 100);
  const shape = e.dotShape ?? "circle";
  const [dr, dg, db] = rgb(e.color || "#000000");
  const bgHex = e.colors?.[0];
  const W = Math.max(1, Math.round(w));
  const H = Math.max(1, Math.round(h));
  const gap = Math.max(0, e.spacing ?? 0);
  const cell = size + gap;
  const r = size / 2;
  // The tile: brightest at the dot's centre, darkest at its edge.
  const grad = shape === "line"
    ? `<linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#181818"/><stop offset=".5" stop-color="#fff"/><stop offset="1" stop-color="#181818"/></linearGradient>`
    : `<radialGradient id="g"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#181818"/></radialGradient>`;
  const dot = shape === "square" ? `<rect x="${n2(gap / 2)}" y="${n2(gap / 2)}" width="${size}" height="${size}" fill="url(#g)"/>`
    : shape === "line" ? `<rect x="0" y="${n2(gap / 2)}" width="${cell}" height="${size}" fill="url(#g)"/>`
    : `<circle cx="${n2(cell / 2)}" cy="${n2(cell / 2)}" r="${n2(r)}" fill="url(#g)"/>`;
  const tile = encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs>${grad}<pattern id="p" width="${n2(cell)}" height="${n2(cell)}" patternUnits="userSpaceOnUse" patternTransform="rotate(${angle})"><rect width="${n2(cell)}" height="${n2(cell)}" fill="#181818"/>${dot}</pattern></defs><rect width="${W}" height="${H}" fill="url(#p)"/></svg>`);
  // Darkness 0..1 in red (the layer's luminance, inverted, times contrast).
  const inv = e.invert ? 1 : -1;
  const k = n2(contrast);
  const off = e.invert ? 0 : 1;
  const dark = `<feColorMatrix in="SourceGraphic" type="matrix" values="${n2(0.2126 * inv * k)} ${n2(0.7152 * inv * k)} ${n2(0.0722 * inv * k)} 0 ${n2(off - (1 - k) / 2 * inv)}  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="d"/>`;
  const bg = bgHex ? `<feFlood flood-color="${bgHex.slice(0, 7)}" result="bg"/><feComposite in="bg" in2="SourceAlpha" operator="in" result="bgs"/><feMerge><feMergeNode in="bgs"/><feMergeNode in="dots"/></feMerge>` : "";
  return enc(`<filter id="f" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB"><feImage href="data:image/svg+xml,${tile}" preserveAspectRatio="none" result="t"/>${dark}<feComposite in="d" in2="t" operator="arithmetic" k2="4" k3="-4" k4="1" result="diff"/><feComponentTransfer in="diff" result="m"><feFuncR type="discrete" tableValues="0 0 0 0 0 0 0 0 0 1"/></feComponentTransfer><feColorMatrix in="m" type="matrix" values="0 0 0 0 ${dr}  0 0 0 0 ${dg}  0 0 0 0 ${db}  1 0 0 0 0" result="c"/><feComposite in="c" in2="SourceAlpha" operator="in" result="dots"/>${bg}</filter>`);
}

/** The flowing colour itself: noise mapped through 2-3 colours, opaque. */
function shaderCore(e: Effect): string {
  const kind = e.kind ?? "liquid";
  const cols = (e.colors?.length ? e.colors : ["#ff6b6b", "#845ef7", "#339af0"]).map(rgb);
  const table = (ch: 0 | 1 | 2) => cols.map((c) => c[ch]).join(" ");
  const k = Math.max(0.2, e.size ?? 1);
  const noise = kind === "aurora" ? `type="fractalNoise" baseFrequency="${n2(0.0025 / k)} ${n2(0.012 / k)}" numOctaves="2"`
    : kind === "plasma" ? `type="turbulence" baseFrequency="${n2(0.008 / k)}" numOctaves="3"`
    : kind === "waves" ? `type="fractalNoise" baseFrequency="${n2(0.002 / k)} ${n2(0.03 / k)}" numOctaves="1"`
    : `type="fractalNoise" baseFrequency="${n2(0.005 / k)}" numOctaves="2"`;
  return `<feTurbulence ${noise} seed="${seedOf(e.seed)}"/><feColorMatrix type="matrix" values="0.33 0.33 0.33 0 0  0.33 0.33 0.33 0 0  0.33 0.33 0.33 0 0  0 0 0 0 1"/><feComponentTransfer><feFuncR type="linear" slope="3.2" intercept="-1.1"/><feFuncG type="linear" slope="3.2" intercept="-1.1"/><feFuncB type="linear" slope="3.2" intercept="-1.1"/></feComponentTransfer><feComponentTransfer><feFuncR type="table" tableValues="${table(0)}"/><feFuncG type="table" tableValues="${table(1)}"/><feFuncB type="table" tableValues="${table(2)}"/></feComponentTransfer>`;
}

/** A shader over the layer's shape: flowing colour from 2-3 colours, mapped through noise. */
function shaderFilter(e: Effect): string {
  return enc(`<filter id="f" color-interpolation-filters="sRGB">${shaderCore(e)}<feComposite in2="SourceAlpha" operator="in"/><feBlend in2="SourceGraphic" mode="${e.blendMode ?? "normal"}"/></filter>`);
}

/** A frame with layers in it: its shader is a background under them. A filter on the
 *  frame would paint over its children too (a liquid tab hid its own label). */
export function shaderBehind(n: DrawNode): Effect | undefined {
  if (n.type !== "frame" || !n.children?.length) return undefined;
  return n.effects?.find((e) => e.type === "shader" && e.kind !== "halftone");
}

/** The shader as a picture the size of the layer, for a background layer. */
export function shaderImage(e: Effect, w: number, h: number): string {
  const W = Math.max(1, Math.round(w));
  const H = Math.max(1, Math.round(h));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><filter id="f" filterUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}" color-interpolation-filters="sRGB">${shaderCore(e)}</filter><rect width="${W}" height="${H}" filter="url(#f)"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

/** "liquid #a #b #c scale 1 seed 2". */
export function parseShader(v: string): Effect {
  const parts = v.trim().split(/\s+/);
  const kind = (SHADERS as readonly string[]).includes(parts[0]) ? parts[0] : "liquid";
  const colors = parts.filter((p) => /^#[0-9a-f]{6}/i.test(p));
  const at = (w: string) => {
    const i = parts.indexOf(w);
    return i >= 0 ? Number(parts[i + 1]) : undefined;
  };
  if (kind === "halftone") {
    // "halftone #000000 on #ffffff dot 12 angle 45 contrast 120 circle invert gap 2"
    const on = parts.indexOf("on");
    const shape = parts.find((p) => (DOT_SHAPES as readonly string[]).includes(p));
    return { type: "shader", x: 0, y: 0, blur: 0, spread: 0, kind, color: colors[0] ?? "#000000", colors: on >= 0 && parts[on + 1]?.startsWith("#") ? [parts[on + 1]] : undefined, size: at("dot"), angle: at("angle"), contrast: at("contrast"), spacing: at("gap"), dotShape: shape, invert: parts.includes("invert") || undefined };
  }
  return { type: "shader", x: 0, y: 0, blur: 0, spread: 0, color: colors[0] ?? "#845ef7", kind, colors: colors.length ? colors : undefined, size: at("scale"), seed: at("seed") };
}

/** Width profile of a line or vector, as a mask: thin at one end or both. `reverse` flips it. */
export function profileMask(profile: string | undefined, reverse = false): string | null {
  if (!profile || profile === "uniform") return null;
  const dir = reverse ? 270 : 90;
  if (profile === "taper") return "linear-gradient(90deg, transparent, #000 22%, #000 78%, transparent)";
  return `linear-gradient(${profile === "start" ? dir : dir + 180}deg, transparent, #000 35%)`;
}

/** Dynamic stroke (Figma's Stroke settings → Dynamic): the outline wobbles. `freq` waves per 100 px,
 *  `wiggle` % of the stroke weight (and a few px), `smooth` % rounds the waves. With the stroke the
 *  colour of the fill, the whole shape turns fluffy. */
function dynamicFilter(d: { freq?: number; wiggle?: number; smooth?: number; seed?: number }, weight: number): string {
  const freq = n2(Math.max(0.5, d.freq ?? 7) / 100);
  const wiggle = Math.max(0, d.wiggle ?? 30);
  const smooth = Math.max(0, Math.min(100, d.smooth ?? 50));
  const octaves = Math.max(1, Math.round(4 - (smooth / 100) * 3));
  const scale = n2(2 + (wiggle / 100) * Math.max(4, weight * 3));
  return enc(`<filter id="f" x="-15%" y="-15%" width="130%" height="130%"><feTurbulence type="fractalNoise" baseFrequency="${freq}" numOctaves="${octaves}" seed="${seedOf(d.seed)}"/><feDisplacementMap in="SourceGraphic" scale="${scale}" xChannelSelector="R" yChannelSelector="G"/></filter>`);
}

/** "7 30 50" (frequency, wiggle %, smoothen %), then a seed. */
export function parseDynamic(v: string): { freq: number; wiggle: number; smooth: number; seed?: number } {
  const [f, w, sm, seed] = v.trim().split(/\s+/).map((x) => parseFloat(x));
  return { freq: Number.isFinite(f) ? f : 7, wiggle: Number.isFinite(w) ? w : 30, smooth: Number.isFinite(sm) ? sm : 50, ...(Number.isFinite(seed) ? { seed } : {}) };
}

/** The CSS `filter` and `backdrop-filter` parts a layer's effects and brush add. */
export function effectCss(n: DrawNode, px: (v: number) => string): { filter: string[]; backdrop: string | null; light: string | null; mask: Record<string, string> | null } {
  const filter: string[] = [];
  let mask: Record<string, string> | null = null;
  let backdrop: string | null = null;
  let light: string | null = null;
  for (const e of n.effects ?? []) {
    if (e.type === "blur" && e.progressive) filter.push(progressiveFilter(e));
    else if (e.type === "blur") filter.push(`blur(${px(e.blur)})`);
    else if (e.type === "texture" && e.kind === "stamp") mask = stampMask(e, n.w, n.h);
    else if (e.type === "texture" && e.kind === "brush") filter.push(brushEdgeFilter(e));
    else if (e.type === "texture") filter.push(textureFilter(e));
    else if (e.type === "noise") filter.push(noiseFilter(e));
    else if (e.type === "shader" && e.kind === "halftone") filter.push(halftoneFilter(e, n.w, n.h));
    else if (e.type === "shader" && !shaderBehind(n)) filter.push(shaderFilter(e));
    else if (e.type === "bgblur") backdrop = `blur(${px(e.blur)})`;
    else if (e.type === "glass") {
      const frost = e.frost ?? e.blur;
      backdrop = `${e.refract ? `${refractFilter(e)} ` : ""}blur(${px(frost)}) saturate(1.4)`;
      if (e.light !== undefined) {
        const a = ((e.light - 90) * Math.PI) / 180;
        const k = Math.min(1, Math.max(0, (e.intensity ?? 60) / 100));
        light = `inset ${n2(Math.cos(a) * 1.5)}px ${n2(Math.sin(a) * 1.5)}px 0 rgb(255 255 255 / ${n2(0.7 * k)})`;
      }
    }
  }
  if (n.brush && (n.type === "line" || n.type === "vector")) filter.push(brushFilter(n.brush.kind, n.brush.seed));
  else if (n.strokeDynamic && n.stroke) filter.push(dynamicFilter(n.strokeDynamic, n.strokeW ?? 1));
  return { filter, backdrop, light, mask };
}

/** Markup → effect, for the new forms; null when the value is not one of them. */
export function parseTexture(v: string): Effect | null {
  const [kind, ...rest] = v.trim().split(/\s+/);
  if (!(TEXTURE_KINDS as readonly string[]).includes(kind)) return null;
  // "seed 3" picks another random pattern; the other numbers are sizes.
  const si = rest.indexOf("seed");
  const seed = si >= 0 ? Number(rest[si + 1]) : undefined;
  const nums = rest.filter((x, i) => (si < 0 || i !== si + 1) && /^-?\d+(\.\d+)?$/.test(x)).map(Number);
  return { type: "texture", x: 0, y: 0, blur: 0, spread: 0, color: "#000000", kind, size: nums[0], size2: nums.length > 2 ? nums[1] : undefined, radius: nums.length > 2 ? nums[2] : nums[1], seed: Number.isFinite(seed) ? seed : undefined, clip: rest.includes("clip") || undefined };
}

export function parseNoise(v: string): Effect {
  const parts = v.trim().split(/\s+/);
  const mode = (NOISE_MODES as readonly string[]).includes(parts[0]) ? parts[0] : "mono";
  const color = parts.find((p) => p.startsWith("#") || p.startsWith("$")) ?? "#ffffff";
  const nums = parts.filter((p) => /^\d+(\.\d+)?%?$/.test(p));
  const size = nums.find((p) => !p.endsWith("%"));
  const density = nums.find((p) => p.endsWith("%"));
  return { type: "noise", x: 0, y: 0, blur: 0, spread: 0, color, mode, size: size ? Number(size) : undefined, density: density ? parseFloat(density) : undefined };
}

/** "progressive 0 14 35% 180" (start, end, from, angle). */
export function parseProgressive(v: string): Effect | null {
  const parts = v.trim().split(/\s+/);
  if (parts[0] !== "progressive") return null;
  const nums = parts.slice(1).map((p) => parseFloat(p));
  return { type: "blur", x: 0, y: 0, blur: nums[1] ?? 12, spread: 0, color: "#000000", progressive: true, start: nums[0] ?? 0, end: nums[1] ?? 12, from: nums[2] ?? 35, angle: nums[3] ?? 180 };
}

/** "refract 40 frost 6 disperse 0.3 light 45 intensity 60", or a number (frost only). */
export function parseGlass(v: string): Effect {
  const words = v.trim().split(/\s+/);
  if (words.length === 1 && /^\d+(\.\d+)?$/.test(words[0])) return { type: "glass", x: 0, y: 0, blur: Number(words[0]), spread: 0, color: "#000000" };
  const get = (k: string) => {
    const i = words.indexOf(k);
    return i >= 0 && words[i + 1] !== undefined ? Number(words[i + 1]) : undefined;
  };
  const frost = get("frost") ?? 8;
  return { type: "glass", x: 0, y: 0, blur: frost, spread: 0, color: "#000000", refract: get("refract"), frost, disperse: get("disperse"), light: get("light"), intensity: get("intensity") };
}

export function parseBrush(v: string): { kind: Brush; seed?: number } | null {
  const [kind, seed] = v.trim().split(/\s+/);
  if (!(BRUSHES as readonly string[]).includes(kind)) return null;
  return { kind: kind as Brush, ...(seed && /^\d+$/.test(seed) ? { seed: Number(seed) } : {}) };
}

/** Effect → markup, the way the parsers read it back. */
export function effectMarkup(e: Effect): [string, string] | null {
  const num = (v: number | undefined) => (v === undefined ? "" : String(n2(v)));
  if (e.type === "shader" && e.kind === "halftone") return ["shader", ["halftone", e.color, e.colors?.[0] ? `on ${e.colors[0]}` : "", e.size !== undefined ? `dot ${num(e.size)}` : "", e.angle !== undefined ? `angle ${num(e.angle)}` : "", e.contrast !== undefined ? `contrast ${num(e.contrast)}` : "", e.dotShape && e.dotShape !== "circle" ? e.dotShape : "", e.spacing ? `gap ${num(e.spacing)}` : "", e.invert ? "invert" : ""].filter(Boolean).join(" ")];
  if (e.type === "shader") return ["shader", [e.kind ?? "liquid", ...(e.colors ?? []), e.size !== undefined ? `scale ${num(e.size)}` : "", e.seed !== undefined ? `seed ${e.seed}` : ""].filter(Boolean).join(" ")];
  if (e.type === "texture") return ["texture", [e.kind ?? "torn", num(e.size), e.size2 !== undefined ? num(e.size2) : "", num(e.radius), e.seed !== undefined ? `seed ${e.seed}` : "", e.clip ? "clip" : ""].filter(Boolean).join(" ")];
  if (e.type === "noise") return ["noise", [e.mode ?? "mono", e.mode === "duo" ? e.color : "", num(e.size), e.density !== undefined ? `${n2(e.density)}%` : ""].filter(Boolean).join(" ")];
  if (e.type === "blur" && e.progressive) return ["blur", `progressive ${num(e.start ?? 0)} ${num(e.end ?? e.blur)} ${num(e.from ?? 35)}% ${num(e.angle ?? 180)}`];
  if (e.type === "glass" && (e.refract !== undefined || e.light !== undefined || e.disperse !== undefined)) {
    return ["glass", [e.refract !== undefined ? `refract ${num(e.refract)}` : "", `frost ${num(e.frost ?? e.blur)}`, e.disperse ? `disperse ${num(e.disperse)}` : "", e.light !== undefined ? `light ${num(e.light)}` : "", e.intensity !== undefined ? `intensity ${num(e.intensity)}` : ""].filter(Boolean).join(" ")];
  }
  return null;
}
