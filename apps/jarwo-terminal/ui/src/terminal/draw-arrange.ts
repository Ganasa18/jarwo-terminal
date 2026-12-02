// Arranging several layers at once, as plain geometry (the canvas measures,
// this decides): line them up, share out the space between them, and the snap
// lines shown while dragging. Group and ungroup change the tree.
import { find, newId, shape, type DrawDoc, type DrawNode } from "./draw-model";

export interface Box {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export type Align = "left" | "hcenter" | "right" | "top" | "vcenter" | "bottom";

/** Where each box goes so they line up along the edge of the whole selection. */
export function alignBoxes(boxes: Box[], how: Align): Map<string, { x: number; y: number }> {
  const x0 = Math.min(...boxes.map((b) => b.x));
  const x1 = Math.max(...boxes.map((b) => b.x + b.w));
  const y0 = Math.min(...boxes.map((b) => b.y));
  const y1 = Math.max(...boxes.map((b) => b.y + b.h));
  return new Map(boxes.map((b) => {
    const x = how === "left" ? x0 : how === "right" ? x1 - b.w : how === "hcenter" ? (x0 + x1 - b.w) / 2 : b.x;
    const y = how === "top" ? y0 : how === "bottom" ? y1 - b.h : how === "vcenter" ? (y0 + y1 - b.h) / 2 : b.y;
    return [b.id, { x: Math.round(x), y: Math.round(y) }];
  }));
}

/** Equal gaps between the boxes, the outer two staying where they are. */
export function distributeBoxes(boxes: Box[], axis: "h" | "v"): Map<string, { x: number; y: number }> {
  const out = new Map(boxes.map((b) => [b.id, { x: b.x, y: b.y }]));
  if (boxes.length < 3) return out;
  const start = (b: Box) => (axis === "h" ? b.x : b.y);
  const size = (b: Box) => (axis === "h" ? b.w : b.h);
  const sorted = [...boxes].sort((a, b) => start(a) - start(b));
  const last = sorted[sorted.length - 1];
  const free = start(last) + size(last) - start(sorted[0]) - sorted.reduce((n, b) => n + size(b), 0);
  const gap = free / (sorted.length - 1);
  let at = start(sorted[0]);
  for (const b of sorted) {
    out.set(b.id, axis === "h" ? { x: Math.round(at), y: b.y } : { x: b.x, y: Math.round(at) });
    at += size(b) + gap;
  }
  return out;
}

export interface Snap {
  /** How far to move so it lines up; 0 when nothing is near. */
  dx: number;
  dy: number;
  /** The lines to draw, in the same coordinates. */
  lines: { x0: number; y0: number; x1: number; y1: number }[];
}

/** Snapping a moving box to the edges and centres of the others, within `reach`. */
export function snapBox(moving: Box, others: Box[], reach: number): Snap {
  const xs = [moving.x, moving.x + moving.w / 2, moving.x + moving.w];
  const ys = [moving.y, moving.y + moving.h / 2, moving.y + moving.h];
  let dx = 0;
  let dy = 0;
  let bestX = reach;
  let bestY = reach;
  for (const o of others) {
    for (const t of [o.x, o.x + o.w / 2, o.x + o.w]) for (const m of xs) if (Math.abs(t - m) < bestX) {
      bestX = Math.abs(t - m);
      dx = t - m;
    }
    for (const t of [o.y, o.y + o.h / 2, o.y + o.h]) for (const m of ys) if (Math.abs(t - m) < bestY) {
      bestY = Math.abs(t - m);
      dy = t - m;
    }
  }
  const lines: Snap["lines"] = [];
  const at = { ...moving, x: moving.x + dx, y: moving.y + dy };
  const near = (a: number, b: number) => Math.abs(a - b) < 0.5;
  for (const o of others) {
    for (const t of [o.x, o.x + o.w / 2, o.x + o.w]) if ([at.x, at.x + at.w / 2, at.x + at.w].some((m) => near(m, t))) lines.push({ x0: t, y0: Math.min(o.y, at.y), x1: t, y1: Math.max(o.y + o.h, at.y + at.h) });
    for (const t of [o.y, o.y + o.h / 2, o.y + o.h]) if ([at.y, at.y + at.h / 2, at.y + at.h].some((m) => near(m, t))) lines.push({ x0: Math.min(o.x, at.x), y0: t, x1: Math.max(o.x + o.w, at.x + at.w), y1: t });
  }
  return { dx, dy, lines: lines.slice(0, 12) };
}

const inside = (a: Box, b: Box) => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;

/** The gap between two boxes on each side, for Alt: what to measure and draw. */
export function distances(a: Box, b: Box): { x0: number; y0: number; x1: number; y1: number; value: number }[] {
  const out: { x0: number; y0: number; x1: number; y1: number; value: number }[] = [];
  // One inside the other (an element in its screen or card): the four gaps to the edges, as Figma shows.
  const [i, o] = inside(a, b) ? [a, b] : inside(b, a) ? [b, a] : [null, null];
  if (i && o) {
    const cy = i.y + i.h / 2;
    const cx = i.x + i.w / 2;
    for (const g of [{ x0: o.x, y0: cy, x1: i.x, y1: cy }, { x0: i.x + i.w, y0: cy, x1: o.x + o.w, y1: cy }, { x0: cx, y0: o.y, x1: cx, y1: i.y }, { x0: cx, y0: i.y + i.h, x1: cx, y1: o.y + o.h }]) {
      const value = Math.abs(g.x1 - g.x0) + Math.abs(g.y1 - g.y0);
      if (value > 0) out.push({ ...g, value });
    }
    return out;
  }
  const midY = (Math.max(a.y, b.y) + Math.min(a.y + a.h, b.y + b.h)) / 2;
  const midX = (Math.max(a.x, b.x) + Math.min(a.x + a.w, b.x + b.w)) / 2;
  const y = Number.isFinite(midY) ? midY : a.y;
  const x = Number.isFinite(midX) ? midX : a.x;
  if (a.x + a.w <= b.x) out.push({ x0: a.x + a.w, y0: y, x1: b.x, y1: y, value: b.x - a.x - a.w });
  else if (b.x + b.w <= a.x) out.push({ x0: b.x + b.w, y0: y, x1: a.x, y1: y, value: a.x - b.x - b.w });
  if (a.y + a.h <= b.y) out.push({ x0: x, y0: a.y + a.h, x1: x, y1: b.y, value: b.y - a.y - a.h });
  else if (b.y + b.h <= a.y) out.push({ x0: x, y0: b.y + b.h, x1: x, y1: a.y, value: a.y - b.y - b.h });
  return out;
}

/** Layers of one parent into a new frame, staying where they are. */
export function group(doc: DrawDoc, ids: string[], boxes: Box[]): DrawNode | null {
  const found = ids.map((id) => find(doc, id));
  const first = found[0];
  if (!first || found.some((f) => !f || f.list !== first.list) || first.parent?.layout) return null;
  const x0 = Math.min(...boxes.map((b) => b.x));
  const y0 = Math.min(...boxes.map((b) => b.y));
  const x1 = Math.max(...boxes.map((b) => b.x + b.w));
  const y1 = Math.max(...boxes.map((b) => b.y + b.h));
  const px = Math.min(...found.map((f) => f!.node.x));
  const py = Math.min(...found.map((f) => f!.node.y));
  const g: DrawNode = { ...shape("frame", px, py, Math.round(x1 - x0), Math.round(y1 - y0)), id: newId(), name: "Group", fill: undefined };
  // In document order, so what was on top stays on top.
  const kept = first.list.filter((n) => ids.includes(n.id));
  g.children = kept.map((n) => ({ ...n, x: n.x - px, y: n.y - py }));
  first.list.splice(first.list.indexOf(kept[0]), 0, g);
  for (const n of kept) first.list.splice(first.list.indexOf(n), 1);
  return g;
}

/** A frame without auto layout gives its children back to its parent. */
export function ungroup(doc: DrawDoc, id: string): DrawNode[] | null {
  const f = find(doc, id);
  if (!f || f.node.type !== "frame" || f.node.layout || !f.parent || f.parent.layout) return null;
  const kids = (f.node.children ?? []).map((c) => ({ ...c, x: c.x + f.node.x, y: c.y + f.node.y }));
  f.list.splice(f.list.indexOf(f.node), 1, ...kids);
  return kids;
}
