// Cloner & Repeater: one shape repeated round a circle, along a line or in a grid, each copy
// a step further in size, opacity or turn — teeth of a dial, a ring of dots, sun rays, a
// row of fading bars. <Repeat> in markup expands into a frame of copies (as Figma's cloner
// plugins leave them), so every place that draws a frame draws it and each copy can still
// be changed by hand.
//
//   <Repeat name="Ticks" mode="radial" count="24" radius="110" scale="1 0.5" opacity="1 0.3">
//     <Rect w="6" h="18" radius="3" fill="$gold"/>
//   </Repeat>
import type { DrawNode } from "./draw-model";

export const REPEAT_MODES = ["radial", "linear", "grid"] as const;
/** Attributes the repeater reads; the rest are the frame's own (name, x, y, fill …). */
export const REPEAT_ATTRS = ["mode", "count", "radius", "start", "arc", "rotate", "dx", "dy", "cols", "gap", "scale", "opacity", "spin"];
const MAX_COPIES = 360;

export interface RepeatSpec {
  mode: (typeof REPEAT_MODES)[number];
  count: number;
  radius: number;
  start: number;
  arc: number;
  rotate: boolean;
  dx: number;
  dy: number;
  cols: number;
  gap: [number, number];
  scale: [number, number];
  opacity: [number, number];
  spin: number;
}

function nums(key: string, v: string | undefined, n: number, fallback: number[]): number[] {
  if (v === undefined) return fallback;
  const out = v.trim().split(/\s+/).map(Number);
  if (out.some((x) => !Number.isFinite(x)) || out.length > n) throw new Error(`Repeat ${key}="${v}": ${n === 1 ? "a number" : `up to ${n} numbers`}`);
  return out.length === 1 && n === 2 ? [out[0], out[0]] : out;
}

export function repeatSpec(attrs: Record<string, string>): RepeatSpec {
  const mode = (attrs.mode ?? (attrs.radius !== undefined ? "radial" : attrs.cols !== undefined ? "grid" : "linear")) as RepeatSpec["mode"];
  if (!REPEAT_MODES.includes(mode)) throw new Error(`Repeat mode="${attrs.mode}": ${REPEAT_MODES.join(" | ")}`);
  const [count] = nums("count", attrs.count, 1, [8]);
  if (count < 1 || count > MAX_COPIES || !Number.isInteger(count)) throw new Error(`Repeat count="${attrs.count}": a whole number 1..${MAX_COPIES}`);
  return {
    mode,
    count,
    radius: nums("radius", attrs.radius, 1, [80])[0],
    start: nums("start", attrs.start, 1, [-90])[0],
    arc: nums("arc", attrs.arc, 1, [360])[0],
    rotate: attrs.rotate === undefined ? mode === "radial" : attrs.rotate !== "false",
    dx: nums("dx", attrs.dx, 1, [24])[0],
    dy: nums("dy", attrs.dy, 1, [0])[0],
    cols: Math.max(1, Math.round(nums("cols", attrs.cols, 1, [4])[0])),
    gap: nums("gap", attrs.gap, 2, [8, 8]) as [number, number],
    scale: nums("scale", attrs.scale, 2, [1, 1]) as [number, number],
    opacity: nums("opacity", attrs.opacity, 2, [1, 1]) as [number, number],
    spin: nums("spin", attrs.spin, 1, [0])[0],
  };
}

const r2 = (v: number) => Math.round(v * 100) / 100;

/** The copies placed in a box of their own; `make` gives a fresh copy of the template each time.
 *  `resize` scales a copy (a drawing brings its contents along). */
export function repeatCopies(spec: RepeatSpec, make: () => DrawNode, resize: (n: DrawNode, w: number, h: number) => void): { children: DrawNode[]; w: number; h: number } {
  const copies: DrawNode[] = [];
  const { count } = spec;
  const lerp = (p: [number, number], t: number) => p[0] + (p[1] - p[0]) * t;
  const sample = make();
  const big = Math.max(sample.w, sample.h) * Math.max(spec.scale[0], spec.scale[1]);
  // Radial: a full circle spaces count copies evenly; an arc puts the last one at its end.
  const full = Math.abs(spec.arc) >= 360;
  const box = spec.mode === "radial" ? 2 * (spec.radius + big / 2) : 0;
  for (let i = 0; i < count; i++) {
    const t = count > 1 ? i / (count - 1) : 0;
    const c = i === 0 ? sample : make();
    const k = lerp(spec.scale, t);
    if (k !== 1) resize(c, r2(c.w * k), r2(c.h * k));
    const o = lerp(spec.opacity, t) * (c.opacity ?? 1);
    if (o < 1) c.opacity = r2(Math.max(0, o));
    let cx: number, cy: number, turn = (c.rotation ?? 0) + spec.spin * i;
    if (spec.mode === "radial") {
      const a = ((spec.start + (full ? (spec.arc * i) / count : spec.arc * t)) * Math.PI) / 180;
      cx = box / 2 + spec.radius * Math.cos(a);
      cy = box / 2 + spec.radius * Math.sin(a);
      // Facing out from the centre: the copy's top points away from it.
      if (spec.rotate) turn += (a * 180) / Math.PI + 90;
    } else if (spec.mode === "grid") {
      cx = (i % spec.cols) * (sample.w + spec.gap[0]) + sample.w / 2;
      cy = Math.floor(i / spec.cols) * (sample.h + spec.gap[1]) + sample.h / 2;
    } else {
      cx = i * spec.dx + sample.w / 2;
      cy = i * spec.dy + sample.h / 2;
    }
    c.x = r2(cx - c.w / 2);
    c.y = r2(cy - c.h / 2);
    const norm = ((turn % 360) + 360) % 360;
    if (norm) c.rotation = r2(norm);
    else delete c.rotation;
    c.name = `${c.name} ${i + 1}`;
    copies.push(c);
  }
  if (spec.mode === "radial") return { children: copies, w: r2(box), h: r2(box) };
  // Linear and grid: the box around the copies, moved so none is at a negative place.
  const minX = Math.min(...copies.map((c) => c.x)), minY = Math.min(...copies.map((c) => c.y));
  for (const c of copies) {
    c.x = r2(c.x - minX);
    c.y = r2(c.y - minY);
  }
  return { children: copies, w: r2(Math.max(...copies.map((c) => c.x + c.w))), h: r2(Math.max(...copies.map((c) => c.y + c.h))) };
}
