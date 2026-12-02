// A reference picture read out in words, for agents that cannot see pictures (a text-only model
// was given references it could not look at, 2026-11-08): its background, surfaces, ink and
// accents as hex, how light and how saturated it is. Measured from the pixels, no model: the
// agent takes the palette as tokens and the mood from the numbers.

type Rgb = [number, number, number];

const hex = ([r, g, b]: Rgb) => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;

function hsl([r, g, b]: Rgb): [number, number, number] {
  const [R, G, B] = [r / 255, g / 255, b / 255];
  const max = Math.max(R, G, B), min = Math.min(R, G, B), l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === R ? (G - B) / d + (G < B ? 6 : 0) : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
  return [h * 60, s, l];
}

export const rgb = (c: string): Rgb => {
  const h = c.replace("#", "");
  const full = h.length === 3 ? [...h].map((x) => x + x).join("") : h;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) || 0) as Rgb;
};
export const hueGap = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
export const hslOf = (c: string) => hsl(rgb(c));

const HUES: [number, string][] = [[15, "red"], [40, "orange"], [65, "yellow"], [160, "green"], [200, "teal"], [250, "blue"], [290, "violet"], [335, "pink"], [360, "red"]];
export const hueName = (h: number) => HUES.find(([to]) => h < to)?.[1] ?? "red";

/** The colours of a picture by share: pixels in 4-bit buckets, averaged inside each bucket. */
export function colours(px: Uint8ClampedArray): { rgb: Rgb; share: number }[] {
  const buckets = new Map<number, { sum: [number, number, number]; n: number }>();
  let total = 0;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] < 128) continue;
    const key = ((px[i] >> 4) << 8) | ((px[i + 1] >> 4) << 4) | (px[i + 2] >> 4);
    const b = buckets.get(key) ?? { sum: [0, 0, 0], n: 0 };
    b.sum[0] += px[i]; b.sum[1] += px[i + 1]; b.sum[2] += px[i + 2]; b.n++;
    buckets.set(key, b);
    total++;
  }
  return [...buckets.values()].map((b) => ({ rgb: b.sum.map((v) => v / b.n) as Rgb, share: b.n / Math.max(1, total) })).sort((a, b) => b.share - a.share);
}

/** A picture's colours as values: what tokens and a concept's colour strategy are made from. */
export interface Palette {
  bg: string;
  surface?: string;
  ink?: string;
  accents: string[];
  light: boolean;
  /** Mean saturation by share, 0..1. */
  sat: number;
  /** Share of vivid pixels, 0..1. */
  vivid: number;
}

/** The palette of a picture's pixels (RGBA, row by row); null for an empty picture. */
export function measurePalette(px: Uint8ClampedArray): Palette | null {
  const all = colours(px);
  if (!all.length) return null;
  const lum = (c: Rgb) => hsl(c)[2];
  const bg = all[0].rgb;
  const light = lum(bg) > 0.55;
  // Surfaces: big and close to the background's lightness; ink: the darkest (or lightest on dark) of some size.
  const surface = all.slice(1).find((c) => c.share > 0.04 && Math.abs(lum(c.rgb) - lum(bg)) < 0.12 && hex(c.rgb) !== hex(bg))?.rgb;
  const ink = all.filter((c) => c.share > 0.004).sort((a, b) => (light ? lum(a.rgb) - lum(b.rgb) : lum(b.rgb) - lum(a.rgb)))[0]?.rgb;
  // Accents: vivid pixels (saturated, mid-light) grouped by hue in 20° bins, the biggest bins,
  // each the average of its pixels (a bucket split the brand orange into pale pieces before).
  const bins = new Map<number, { sum: [number, number, number]; n: number }>();
  let pixels = 0;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] < 128) continue;
    pixels++;
    const c: Rgb = [px[i], px[i + 1], px[i + 2]];
    const [h, sl, l] = hsl(c);
    if (sl < 0.5 || l < 0.25 || l > 0.72) continue;
    const k = Math.floor(h / 20);
    const b = bins.get(k) ?? { sum: [0, 0, 0], n: 0 };
    b.sum[0] += c[0]; b.sum[1] += c[1]; b.sum[2] += c[2]; b.n++;
    bins.set(k, b);
  }
  const accents: Rgb[] = [];
  for (const b of [...bins.values()].filter((b) => b.n / Math.max(1, pixels) > 0.004).sort((a, b) => b.n - a.n)) {
    const c = b.sum.map((v) => v / b.n) as Rgb;
    // Neighbouring hues are one colour in two bins.
    if (accents.length < 3 && accents.every((a) => hueGap(hsl(a)[0], hsl(c)[0]) > 30)) accents.push(c);
  }
  const vivid = [...bins.values()].reduce((n, b) => n + b.n, 0) / Math.max(1, pixels);
  const sat = all.reduce((n, c) => n + c.share * hsl(c.rgb)[1], 0);
  return { bg: hex(bg), ...(surface ? { surface: hex(surface) } : {}), ...(ink ? { ink: hex(ink) } : {}), accents: accents.map(hex), light, sat, vivid };
}

/** A palette in words, for the agent. */
export function paletteText(p: Palette): string {
  const hueOf = (c: string) => hsl(rgb(c))[0];
  const warm = p.accents.length ? (hueOf(p.accents[0]) < 70 || hueOf(p.accents[0]) > 320 ? "warm" : "cool") : "neutral";
  const parts = [
    `background ${p.bg}`,
    p.surface ? `surface ${p.surface}` : "",
    p.ink ? `ink ${p.ink}` : "",
    ...p.accents.map((a, i) => `${["accent", "second accent", "third accent"][i]} ${a} (${hueName(hueOf(a))})`),
  ].filter(Boolean);
  const mood = [p.light ? "light" : "dark", warm, p.sat > 0.35 ? "saturated" : p.sat > 0.18 ? "moderately saturated" : "muted", p.vivid > 0.25 ? "lots of colour (pictures or illustrations fill much of it)" : p.vivid > 0.08 ? "colour in places" : "mostly plain"].join(", ");
  return `palette read from the picture: ${parts.join(", ")}; ${mood}`;
}

/** Words for a picture's pixels (RGBA, row by row). */
export function readPalette(px: Uint8ClampedArray): string {
  const p = measurePalette(px);
  return p ? paletteText(p) : "";
}

/** The palette of a picture given as a data URL; null when it cannot be read. */
export async function paletteOf(url: string): Promise<Palette | null> {
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, 160 / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(img.width * k));
    c.height = Math.max(1, Math.round(img.height * k));
    const g = c.getContext("2d", { willReadFrequently: true });
    if (!g) return null;
    g.drawImage(img, 0, 0, c.width, c.height);
    return measurePalette(g.getImageData(0, 0, c.width, c.height).data);
  } catch {
    return null;
  }
}

export const palettesOf = (images: string[]) => Promise.all(images.map(paletteOf));

/** Each reference line followed by its read-out. */
export function withPalettes(lines: string[], palettes: (Palette | null)[]): string[] {
  return lines.map((l, i) => (palettes[i] ? `${l}\n   ${paletteText(palettes[i]!)}` : l));
}

// ---- a palette as tokens: {op:"tokens", from:"<reference>"} and concept cards that follow a reference ----

const relLum = (c: Rgb) => {
  const f = (v: number) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
};
export function contrast(a: string, b: string): number {
  const [x, y] = [relLum(rgb(a)), relLum(rgb(b))].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
const mix = (a: string, b: string, t: number) => hex(rgb(a).map((v, i) => v + (rgb(b)[i] - v) * t) as Rgb);

function fromHsl(h: number, s: number, l: number): string {
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return hex([(r + m) * 255, (g + m) * 255, (b + m) * 255]);
}

/** Text on a colour: the darker or lighter end, tinted by it, whichever reads. */
const on = (c: string) => (contrast(c, "#111111") >= contrast(c, "#ffffff") ? mix("#111111", c, 0.1) : mix("#ffffff", c, 0.06));

/** Towards `to` until it reads on `bg` at `need`. */
function readable(c: string, bg: string, need: number): string {
  const to = on(bg);
  let out = c;
  for (let i = 0; i < 10 && contrast(out, bg) < need; i++) out = mix(out, to, 0.25);
  return out;
}

/** One look as the ten tokens: ground, surfaces, ink and two accents. */
function look(bg: string, inkWanted: string | undefined, surfaceWanted: string | undefined, accents: string[]): Record<string, string> {
  const ink = readable(inkWanted ?? on(bg), bg, 7);
  const dark = relLum(rgb(bg)) < 0.2;
  const surface = surfaceWanted && contrast(surfaceWanted, ink) >= 4.5 ? surfaceWanted : mix(bg, ink, dark ? 0.08 : 0.04);
  const accent = accents[0] ?? ink;
  const accent2 = accents[1] ?? mix(ink, bg, 0.25);
  return { bg, surface, sunk: mix(bg, dark ? "#000000" : ink, dark ? 0.3 : 0.07), ink, muted: readable(mix(ink, bg, 0.4), bg, 4.5), line: mix(bg, ink, 0.16), accent, onAccent: on(accent), accent2, onAccent2: on(accent2) };
}

/** Tokens [light, dark] from a measured palette. The first value is the reference's own look
 *  (a dark reference stays dark in the default mode); the second is a deeper version of it. */
export function tokensFromPalette(p: Palette): Record<string, [string, string]> {
  const own = look(p.bg, p.ink, p.surface, p.accents);
  const [h, s] = hslOf(p.bg);
  const deepBg = p.light ? fromHsl(h, Math.min(s, 0.3), 0.07) : mix(p.bg, "#000000", 0.35);
  const deep = look(deepBg, undefined, undefined, p.accents);
  return Object.fromEntries(Object.keys(own).map((k) => [k, [own[k], deep[k]]])) as Record<string, [string, string]>;
}

/** Which colour strategy a palette is (draw-concepts.ts COLOUR). */
export function strategyOf(p: Palette): "neutral-accent" | "dark-vivid" | "full-colour" | "duo" {
  const [, s, l] = hslOf(p.bg);
  if (!p.light && s < 0.35) return "dark-vivid";
  if (s >= 0.3 && l > 0.12 && l < 0.82) return "full-colour";
  if (!p.light) return "dark-vivid";
  if (p.accents.length >= 2 && p.vivid > 0.15 && hueGap(hslOf(p.accents[0])[0], hslOf(p.accents[1])[0]) > 90) return "duo";
  return "neutral-accent";
}
