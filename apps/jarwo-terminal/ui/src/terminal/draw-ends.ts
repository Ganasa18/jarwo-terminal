// The ends of a bar cut into a shape: a ribbon's notched tails, a pointed game button
// ("Pro" in a hexagon pill), a flag with one notch. A clip-path in px from the ends, so
// a frame with text in it keeps its shape at any width. A clip also cuts the layer's own
// shadow: put the shadow on a parent.

export const END_KINDS = ["notch", "point", "flag"] as const;
export type EndKind = (typeof END_KINDS)[number];
export interface Ends { kind: EndKind; size: number }

/** "notch 18", "point 14", "flag 20". */
export function parseEnds(v: string): Ends {
  const [kind, n] = v.trim().split(/\s+/);
  if (!(END_KINDS as readonly string[]).includes(kind)) throw new Error(`ends: ${END_KINDS.join(" | ")} with a size in px ("notch 18"), got "${v}"`);
  const size = n === undefined ? 16 : Number(n);
  if (!Number.isFinite(size) || size < 0) throw new Error(`ends: size must be a number, got "${n}"`);
  return { kind: kind as EndKind, size };
}

export const endsText = (e: Ends) => `${e.kind} ${e.size}`;

/** The clip-path for a box with these ends. */
export function endsClip(e: Ends): string {
  const k = `${e.size}px`;
  const r = `calc(100% - ${k})`;
  switch (e.kind) {
    case "point":
      return `polygon(${k} 0, ${r} 0, 100% 50%, ${r} 100%, ${k} 100%, 0 50%)`;
    case "flag":
      return `polygon(0 0, 100% 0, ${r} 50%, 100% 100%, 0 100%)`;
    default:
      return `polygon(0 0, 100% 0, ${r} 50%, 100% 100%, 0 100%, ${k} 50%)`;
  }
}

/** The outline of a cut bar, as SVG over its box (a border is cut away on the slanted edges).
 *  Drawn in the box's own size; non-scaling, so the line keeps its width if the box grows. */
export function endsOutline(n: { w: number; h: number; ends?: Ends; stroke?: string; strokeW?: number }, colour: (c: string) => string): string {
  if (!n.ends || !n.stroke) return "";
  const { w, h } = n;
  const k = Math.min(n.ends.size, w / 2);
  const sw = n.strokeW ?? 1;
  const i = sw / 2;
  const pts = n.ends.kind === "point"
    ? [[k, i], [w - k, i], [w - i, h / 2], [w - k, h - i], [k, h - i], [i, h / 2]]
    : n.ends.kind === "flag"
      ? [[i, i], [w - i, i], [w - k, h / 2], [w - i, h - i], [i, h - i]]
      : [[i, i], [w - i, i], [w - k, h / 2], [w - i, h - i], [i, h - i], [k, h / 2]];
  const points = pts.map(([x, y]) => `${Math.round(x * 100) / 100},${Math.round(y * 100) / 100}`).join(" ");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" style="position:absolute;left:0;top:0;width:100%;height:100%;overflow:visible;pointer-events:none"><polygon points="${points}" fill="none" stroke-width="${sw}" stroke-linejoin="round" vector-effect="non-scaling-stroke" style="stroke:${colour(n.stroke)}"/></svg>`;
}
