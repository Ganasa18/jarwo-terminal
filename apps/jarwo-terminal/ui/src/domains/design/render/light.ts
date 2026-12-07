// Ambient light over a frame (the "Light Ambient" look): a soft pool of light that falls on
// everything in the frame, cards included, fading out inside it so no box edge shows, and an
// optional vignette darkening the corners. Drawn as layers over the children (pointer-events
// none), so a glow Rect with hard edges is not needed. Colours may be tokens: the layers are
// plain elements, not pictures.

export interface Light {
  color: string;
  /** 0..100: how strong the light is. */
  intensity: number;
  /** Where the light is, in % of the frame. */
  at: [number, number];
  /** Where the pool has faded out, in % of the way to the farthest corner. */
  size: number;
  /** 0..100: darkening at the corners. */
  vignette?: number;
}

/** "#ffe9c4 60% at 50 0 size 70 vignette 30" (all but the colour optional). */
export function parseLight(v: string): Light {
  const w = v.trim().split(/\s+/);
  const out: Light = { color: "#fff4dc", intensity: 50, at: [50, 0], size: 70 };
  for (let i = 0; i < w.length; i++) {
    const t = w[i];
    if (t.startsWith("#") || t.startsWith("$")) out.color = t;
    else if (/^\d+(\.\d+)?%$/.test(t)) out.intensity = Math.min(100, parseFloat(t));
    else if (t === "at") out.at = [num(w[++i]), num(w[++i])];
    else if (t === "size") out.size = Math.max(5, num(w[++i]));
    else if (t === "vignette") out.vignette = Math.min(100, Math.max(0, num(w[++i])));
    else throw new Error(`light: "#ffe9c4 60% at 50 0 size 70 vignette 30" (colour, strength %, where, size %, vignette); "${t}" is not one of them`);
  }
  return out;
}

function num(v: string | undefined): number {
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error(`light: "${v}" is not a number`);
  return n;
}

export const lightText = (l: Light) => [l.color, `${l.intensity}%`, `at ${l.at[0]} ${l.at[1]}`, `size ${l.size}`, l.vignette ? `vignette ${l.vignette}` : ""].filter(Boolean).join(" ");

/** The light's layers, over the frame's children. */
export function lightHtml(l: Light | undefined, colour: (c: string) => string): string {
  if (!l) return "";
  const k = Math.round(l.intensity) / 100;
  const c = colour(l.color);
  const base = "position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;border-radius:inherit";
  // color-mix keeps a token's colour and only sets how much of it shows.
  const pool = `radial-gradient(circle at ${l.at[0]}% ${l.at[1]}%, color-mix(in srgb, ${c} ${Math.round(k * 100)}%, transparent) 0, color-mix(in srgb, ${c} ${Math.round(k * 35)}%, transparent) ${Math.round(l.size * 0.45)}%, transparent ${l.size}%)`;
  const glow = `<div style="${base};background:${pool};mix-blend-mode:screen"></div>`;
  const vig = l.vignette ? `<div style="${base};background:radial-gradient(ellipse at 50% 45%, transparent 55%, rgb(0 0 0 / ${Math.round(l.vignette) / 100}) 100%);mix-blend-mode:multiply"></div>` : "";
  return glow + vig;
}
