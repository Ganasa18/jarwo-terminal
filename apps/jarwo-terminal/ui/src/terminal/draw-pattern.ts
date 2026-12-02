// Pattern fills (Figma's Fill → Pattern, owner 2026-11-07): a tile repeated
// over the layer at a scale, with spacing between tiles and an alignment,
// mixed with a blend like any fill. Tiles are drawn presets (watercolour
// blots, halftone, stipple, paper fibre, grid, waves, wood grain) as SVG data: URLs, so
// every place that draws css() draws them. Their colour is a hex value: a
// token cannot reach inside a picture.
export const PATTERNS = ["watercolor", "halftone", "stipple", "paper", "grid", "waves", "wood"] as const;
export type PatternKind = (typeof PATTERNS)[number];
export const ALIGNS = ["top-left", "top", "top-right", "left", "center", "right", "bottom-left", "bottom", "bottom-right"] as const;

/** The tile's own size at 100%, in px; wood is long, so its grain can run. */
const TILE = 120;
const WOOD: [number, number] = [480, 160];
const n3 = (v: number) => Math.round(v * 1000) / 1000;
const r2 = (v: number) => Math.round(v * 100) / 100;
const tileSize = (kind: string | undefined): [number, number] => (kind === "wood" ? WOOD : [TILE, TILE]);

const hex = (c: string | undefined) => (c && /^#[0-9a-f]{3,8}$/i.test(c) ? c.slice(0, 7) : "#1d1f27");

function tile(kind: string, color: string, seed: number): string {
  const c = hex(color);
  switch (kind) {
    case "halftone":
      return `<pattern id="p" width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(30)"><circle cx="6" cy="6" r="2.6" fill="${c}"/></pattern><rect width="${TILE}" height="${TILE}" fill="url(#p)"/>`;
    case "stipple":
      return `<filter id="f"><feTurbulence type="fractalNoise" baseFrequency="1.2" seed="${seed}" stitchTiles="stitch"/><feColorMatrix type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -9 4.6"/></filter><rect width="${TILE}" height="${TILE}" fill="${c}" filter="url(#f)"/>`;
    case "paper":
      return `<filter id="f"><feTurbulence type="fractalNoise" baseFrequency="0.04 0.6" numOctaves="3" seed="${seed}" stitchTiles="stitch"/><feColorMatrix type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -2 1.1"/></filter><rect width="${TILE}" height="${TILE}" fill="${c}" filter="url(#f)"/>`;
    case "grid":
      return `<path d="M0 .5H${TILE}M.5 0V${TILE}M0 60.5H${TILE}M60.5 0V${TILE}" stroke="${c}" stroke-width="1" fill="none"/>`;
    case "wood": {
      // Long soft streaks (a tile wide enough for them, stitched so it repeats without a seam),
      // fine fibres, and two knots: rings round a dark heart, bent by noise so they are not drawn.
      const rnd = (k: number) => ((Math.sin(seed * 97.13 + k * 31.7) + 1) / 2);
      const knots = [0, 1].map((i) => {
        const x = r2(40 + rnd(i * 3) * (WOOD[0] - 80)), y = r2(30 + rnd(i * 3 + 1) * (WOOD[1] - 60)), r = 10 + rnd(i * 3 + 2) * 10;
        const rings = [1, 1.7, 2.5, 3.4].map((k, j) => `<ellipse cx="${x}" cy="${y}" rx="${r2(r * k * 1.8)}" ry="${r2(r * k * 0.7)}" stroke-width="${1.6 - j * 0.3}" opacity="${0.55 - j * 0.1}"/>`).join("");
        return `<ellipse cx="${x}" cy="${y}" rx="${r2(r * 0.9)}" ry="${r2(r * 0.4)}" fill="${c}" opacity="0.45"/>${rings}`;
      }).join("");
      return `<filter id="f" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="${n3(2 / WOOD[0])} ${n3(14 / WOOD[1])}" numOctaves="4" seed="${seed}" stitchTiles="stitch" result="g"/><feTurbulence type="fractalNoise" baseFrequency="${n3(6 / WOOD[0])} ${n3(90 / WOOD[1])}" numOctaves="2" seed="${seed + 9}" stitchTiles="stitch" result="fib"/><feComposite in="g" in2="fib" operator="arithmetic" k2="0.8" k3="0.35" result="m"/><feColorMatrix in="m" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  2.4 0 0 0 -1.05"/></filter><filter id="k" x="-20%" y="-20%" width="140%" height="140%"><feTurbulence type="fractalNoise" baseFrequency="0.06" numOctaves="2" seed="${seed + 4}" result="t"/><feDisplacementMap in="SourceGraphic" in2="t" scale="6"/></filter><rect width="${WOOD[0]}" height="${WOOD[1]}" fill="${c}" filter="url(#f)"/><g filter="url(#k)" stroke="${c}" fill="none">${knots}</g>`;
    }
    case "waves":
      return `<path d="M0 30 Q30 10 60 30 T120 30 M0 90 Q30 70 60 90 T120 90" stroke="${c}" stroke-width="2" fill="none" stroke-linecap="round"/>`;
    default:
      // Watercolour: soft blots of uneven depth, edges that bleed.
      return `<filter id="f" x="-20%" y="-20%" width="140%" height="140%"><feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="4" seed="${seed}" stitchTiles="stitch" result="t"/><feDisplacementMap in="SourceGraphic" in2="t" scale="26" result="d"/><feGaussianBlur in="d" stdDeviation="1.2" result="b"/><feTurbulence type="fractalNoise" baseFrequency="0.9" seed="${seed + 7}" stitchTiles="stitch" result="g"/><feColorMatrix in="g" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -1.2 1.25" result="pig"/><feComposite in="b" in2="pig" operator="in"/></filter><g filter="url(#f)" fill="${c}"><circle cx="38" cy="40" r="30" opacity="0.55"/><circle cx="82" cy="58" r="34" opacity="0.4"/><circle cx="52" cy="88" r="24" opacity="0.6"/></g>`;
  }
}

export interface PatternSpec {
  pattern?: string;
  color?: string;
  /** % of the tile's size. */
  scale?: number;
  /** % of the tile added between tiles. */
  gap?: [number, number];
  align?: string;
  seed?: number;
  /** A layer or component of the design drawn as the tile (draw-pattern-source.ts). */
  source?: string;
  /** That tile, as SVG, and its size: kept so css() needs no document. */
  tile?: string;
  tileSize?: [number, number];
}

/** The background layer parts of a pattern fill. */
export function patternLayer(p: PatternSpec): { image: string; size: string; position: string } {
  const k = Math.max(5, p.scale ?? 100) / 100;
  const [gx, gy] = p.gap ?? [0, 0];
  const [tw, th] = p.tile && p.tileSize ? p.tileSize : tileSize(p.pattern);
  const w = tw * (1 + Math.max(0, gx) / 100);
  const h = th * (1 + Math.max(0, gy) / 100);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${p.source ? p.tile ?? "" : tile(p.pattern ?? "watercolor", p.color ?? "#1d1f27", Math.max(0, Math.round(p.seed ?? 1)))}</svg>`;
  const pos = (p.align ?? "top-left").replace("-", " ").replace("top", "top").replace(/^(left|right)$/, "$1 center");
  return { image: `url("data:image/svg+xml,${encodeURIComponent(svg)}")`, size: `${Math.round(w * k * 100) / 100}px ${Math.round(h * k * 100) / 100}px`, position: pos === "center" ? "center" : pos };
}

/** "pattern watercolor #f06595 scale 120 gap 10 0 align center seed 3" → the spec. */
export function parsePattern(words: string[]): PatternSpec {
  const spec: PatternSpec = {};
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if ((PATTERNS as readonly string[]).includes(w)) spec.pattern = w;
    else if (w.startsWith("#")) spec.color = w;
    else if (w === "scale") spec.scale = Number(words[++i]);
    else if (w === "gap") spec.gap = [Number(words[++i]), Number(words[i + 1]) || 0], i += 1;
    else if (w === "align") spec.align = (ALIGNS as readonly string[]).includes(words[i + 1]) ? words[++i] : (i++, undefined);
    else if (w === "seed") spec.seed = Number(words[++i]);
    else if (w === "source") {
      // The name runs to the next keyword: "source Crystal scratches scale 60".
      const name: string[] = [];
      while (i + 1 < words.length && !["scale", "gap", "align", "seed"].includes(words[i + 1]) && !words[i + 1].startsWith("#")) name.push(words[++i]);
      spec.source = name.join(" ");
    }
  }
  if (spec.source !== undefined && !spec.source) throw new Error('pattern source: name a layer or component ("pattern source Scratches scale 60")');
  if (!spec.pattern && !spec.source) throw new Error(`pattern: name one of ${PATTERNS.join(" / ")} ("pattern watercolor #f06595 scale 120"), or a group of your own: "pattern source <layer or component name> scale 60"`);
  return spec;
}

export function patternText(p: PatternSpec): string {
  return ["pattern", p.source ? `source ${p.source}` : p.pattern ?? "watercolor", p.source ? "" : p.color ?? "", p.scale !== undefined && p.scale !== 100 ? `scale ${p.scale}` : "", p.gap && (p.gap[0] || p.gap[1]) ? `gap ${p.gap[0]} ${p.gap[1]}` : "", p.align && p.align !== "top-left" ? `align ${p.align}` : "", p.seed !== undefined && p.seed !== 1 ? `seed ${p.seed}` : ""].filter(Boolean).join(" ");
}
