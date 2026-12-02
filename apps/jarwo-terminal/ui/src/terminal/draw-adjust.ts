// A picture's mode and its adjustments (Figma's image fill, owner 2026-11-07):
// Fill, Fit, Crop (zoomed around the focus) and Tile (repeated at a size), and
// Exposure, Contrast, Saturation, Temperature, Tint, Highlights and Shadows
// from -100 to 100, drawn as one SVG colour filter on the layer.
export const FITS = ["cover", "contain", "crop", "tile"] as const;
export type Fit = (typeof FITS)[number];
export const ADJUSTS = ["exposure", "contrast", "saturation", "temperature", "tint", "highlights", "shadows"] as const;
export type Adjust = Partial<Record<(typeof ADJUSTS)[number], number>>;

const n2 = (v: number) => Math.round(v * 1000) / 1000;
const clamp = (v: number | undefined) => Math.max(-100, Math.min(100, v ?? 0)) / 100;

/** The background size and repeat of a picture by its mode; `scale` %: crop zoom, tile size of the layer's width. */
export function fitLayer(fit: string | undefined, scale: number | undefined): { size: string; repeat: string } {
  if (fit === "contain") return { size: "contain", repeat: "no-repeat" };
  if (fit === "crop") return { size: `${Math.max(100, scale ?? 150)}%`, repeat: "no-repeat" };
  if (fit === "tile") return { size: `${Math.max(5, scale ?? 33)}% auto`, repeat: "repeat" };
  return { size: "cover", repeat: "no-repeat" };
}

/** The adjustments as one filter, or null when they are all at zero. */
export function adjustFilter(a: Adjust | undefined): string | null {
  if (!a || ADJUSTS.every((k) => !a[k])) return null;
  const ex = Math.pow(2, clamp(a.exposure) * 1.5);
  const ct = 1 + clamp(a.contrast);
  const sat = Math.max(0, 1 + clamp(a.saturation));
  const t = clamp(a.temperature) * 0.12;
  const ti = clamp(a.tint) * 0.1;
  const hi = clamp(a.highlights);
  const sh = clamp(a.shadows);
  // A tone curve in 5 points: shadows lift or sink the low end, highlights the top.
  const curve = [0, 0.25 + sh * 0.12, 0.5, 0.75 + hi * 0.12, 1 + Math.min(0, hi) * 0.1].map((v) => n2(Math.max(0, Math.min(1, v)))).join(" ");
  const tone = (fn: string) => `<${fn} type="table" tableValues="${curve}"/>`;
  const lin = (fn: string, slope: number, inter: number) => `<${fn} type="linear" slope="${n2(slope)}" intercept="${n2(inter)}"/>`;
  const inter = n2(0.5 - 0.5 * ct);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg"><filter id="f" color-interpolation-filters="sRGB">`
    + `<feComponentTransfer>${lin("feFuncR", ex * ct, inter)}${lin("feFuncG", ex * ct, inter)}${lin("feFuncB", ex * ct, inter)}</feComponentTransfer>`
    + `<feColorMatrix type="saturate" values="${n2(sat)}"/>`
    + `<feColorMatrix type="matrix" values="1 0 0 0 ${n2(t)}  0 1 0 0 ${n2(-ti)}  0 0 1 0 ${n2(-t)}  0 0 0 1 0"/>`
    + `<feComponentTransfer>${tone("feFuncR")}${tone("feFuncG")}${tone("feFuncB")}</feComponentTransfer>`
    + `</filter></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}#f")`;
}

/** "exposure 20 contrast 10 saturation -20" → the adjustments. */
export function parseAdjust(v: string): Adjust {
  const words = v.trim().split(/\s+/);
  const out: Adjust = {};
  for (let i = 0; i < words.length - 1; i++) {
    const k = words[i] as (typeof ADJUSTS)[number];
    if ((ADJUSTS as readonly string[]).includes(k) && Number.isFinite(Number(words[i + 1]))) out[k] = Math.max(-100, Math.min(100, Number(words[++i])));
  }
  return out;
}

export const adjustText = (a: Adjust) => ADJUSTS.filter((k) => a[k]).map((k) => `${k} ${a[k]}`).join(" ");
