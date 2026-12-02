// A custom dashed stroke: dash length, gap and cap, as in Figma's Stroke settings → Custom.
// Rects and ellipses draw it as an inline SVG over their box (a CSS border cannot space or
// cap dashes), so token colours still resolve. On a closed shape the dashes are spread
// evenly around it (pathLength), which is what makes ornaments from a few primitives work:
// a thick short dash on a circle gives ticks, teeth or a dotted orbit; two rings give a badge.

export type DashCap = "butt" | "round" | "square";
export interface StrokeDash { dash: number; gap: number; cap?: DashCap }

const CAPS: DashCap[] = ["butt", "round", "square"];

/** "14 10", "14 10 butt", "2 8 round". */
export function parseDash(v: string): StrokeDash {
  const parts = v.trim().split(/\s+/);
  const dash = Number(parts[0]);
  const gap = Number(parts[1] ?? parts[0]);
  if (!Number.isFinite(dash) || !Number.isFinite(gap) || dash < 0 || gap < 0 || dash + gap <= 0) throw new Error(`dash: "dash gap [butt|round|square]", got "${v}"`);
  const cap = parts[2] as DashCap | undefined;
  if (cap && !CAPS.includes(cap)) throw new Error(`dash cap: ${CAPS.join(" | ")}, got "${cap}"`);
  return { dash, gap, ...(cap && cap !== "butt" ? { cap } : {}) };
}

export const dashText = (d: StrokeDash) => `${d.dash} ${d.gap}${d.cap ? ` ${d.cap}` : ""}`;

export interface DashShape {
  type: string;
  w: number;
  h: number;
  radius?: number;
  stroke?: string;
  strokeW?: number;
  strokeAlign?: "inside" | "outside";
  strokeDash?: StrokeDash;
  sizeW?: string;
  sizeH?: string;
}

/** Drawn as an SVG overlay instead of a border. */
export const dashOverlay = (n: DashShape) => !!n.strokeDash && !!n.stroke && (n.type === "rect" || n.type === "ellipse" || n.type === "frame");

/** Around an ellipse (Ramanujan) or a rounded rect, in px. */
export function perimeter(type: string, w: number, h: number, r = 0): number {
  if (type === "ellipse") {
    const a = w / 2, b = h / 2;
    return Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
  }
  const rr = Math.min(r, w / 2, h / 2);
  return 2 * (w + h) - 8 * rr + 2 * Math.PI * rr;
}

/** Dashes that close evenly: the nearest whole number of dash+gap around the shape. */
export function evenDash(length: number, d: StrokeDash): { count: number; pathLength: number } {
  const count = Math.max(1, Math.round(length / (d.dash + d.gap)));
  return { count, pathLength: count * (d.dash + d.gap) };
}

/** The stroke-dasharray for a vector (open paths keep the plain lengths). */
export const dashArray = (d: StrokeDash) => `${d.dash} ${d.gap}`;

/** The dashed outline of a rect, frame or ellipse, as SVG over its box (out of the frame's layout flow).
 * The geometry is in % of the laid-out box, so a frame that hugs or fills gets its outline where it
 * really is; only a fixed size is known here, so only then are the dashes spread exactly evenly. */
export function dashHtml(n: DashShape, colour: (c: string) => string): string {
  if (!dashOverlay(n)) return "";
  const d = n.strokeDash!;
  const sw = n.strokeW ?? 1;
  // Inside by default (as a border is), centred on the edge when outside.
  const inset = n.strokeAlign === "outside" ? -sw / 2 : sw / 2;
  const fixed = (n.sizeW ?? "fixed") === "fixed" && (n.sizeH ?? "fixed") === "fixed";
  const w = Math.max(0, n.w - 2 * inset), h = Math.max(0, n.h - 2 * inset);
  const r = Math.max(0, (n.radius ?? 0) - inset);
  const even = fixed ? ` pathLength="${evenDash(perimeter(n.type, w, h, r), d).pathLength}"` : "";
  const less = (k: number) => (k > 0 ? `calc(100% - ${2 * k}px)` : k < 0 ? `calc(100% + ${-2 * k}px)` : "100%");
  const geo = n.type === "ellipse"
    ? `cx:50%;cy:50%;rx:calc(50% - ${inset}px);ry:calc(50% - ${inset}px)`
    : `x:${inset}px;y:${inset}px;width:${less(inset)};height:${less(inset)};rx:${r}px`;
  // Centre a dash on the start point so the pattern is symmetric.
  const attrs = `${even} stroke-dasharray="${d.dash} ${d.gap}" stroke-dashoffset="${d.dash / 2}" stroke-width="${sw}" stroke-linecap="${d.cap ?? "butt"}" fill="none" style="${geo};stroke:${colour(n.stroke!)}"`;
  const shape = n.type === "ellipse" ? `<ellipse${attrs}/>` : `<rect${attrs}/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" style="position:absolute;left:0;top:0;width:100%;height:100%;overflow:visible;pointer-events:none">${shape}</svg>`;
}
