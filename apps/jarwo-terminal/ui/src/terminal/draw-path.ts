// Pen paths and boolean operations. A path is anchors with one symmetric curve
// handle each, written as SVG. A boolean flattens its shapes to polygons and
// gives one new vector: what went in is gone (undo brings it back).
import polygonClipping, { type MultiPolygon, type Polygon, type Ring } from "polygon-clipping";
import { newId, type DrawNode, type PenPoint } from "./draw-model";

const round = (v: number) => Math.round(v * 100) / 100;

export function pathOf(points: PenPoint[], closed: boolean): string {
  if (!points.length) return "";
  const parts = [`M${round(points[0].x)} ${round(points[0].y)}`];
  const seg = (a: PenPoint, b: PenPoint) => {
    if (!a.hx && !a.hy && !b.hx && !b.hy) return `L${round(b.x)} ${round(b.y)}`;
    return `C${round(a.x + (a.hx ?? 0))} ${round(a.y + (a.hy ?? 0))} ${round(b.x - (b.hx ?? 0))} ${round(b.y - (b.hy ?? 0))} ${round(b.x)} ${round(b.y)}`;
  };
  for (let i = 1; i < points.length; i++) parts.push(seg(points[i - 1], points[i]));
  if (closed) parts.push(seg(points[points.length - 1], points[0]), "Z");
  return parts.join(" ");
}

function bounds(points: { x: number; y: number }[]) {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

/** Points drawn on the canvas (`origin`: its parent) as a vector whose box fits them. */
export function vectorFrom(points: PenPoint[], closed: boolean, origin: { x: number; y: number }, stroke: string, fill?: string): DrawNode {
  const b = bounds(points);
  const w = Math.max(1, round(b.x1 - b.x0));
  const h = Math.max(1, round(b.y1 - b.y0));
  const local = points.map((p) => ({ ...p, x: round(p.x - b.x0), y: round(p.y - b.y0) }));
  return { id: newId(), type: "vector", name: "Vector", x: round(b.x0 - origin.x), y: round(b.y0 - origin.y), w, h, vb: [w, h], points: local, closed, path: pathOf(local, closed), stroke, strokeW: 2, fill };
}

/** After an anchor moved: the box fits the points again, the vector stays put on the canvas. */
export function refit(n: DrawNode): void {
  const points = n.points;
  if (!points?.length) return;
  const [vw, vh] = n.vb ?? [n.w, n.h];
  const sx = n.w / (vw || 1);
  const sy = n.h / (vh || 1);
  const b = bounds(points);
  n.x = round(n.x + b.x0 * sx);
  n.y = round(n.y + b.y0 * sy);
  n.points = points.map((p) => ({ ...p, x: round(p.x - b.x0), y: round(p.y - b.y0) }));
  const w = Math.max(1, round(b.x1 - b.x0));
  const h = Math.max(1, round(b.y1 - b.y0));
  n.vb = [w, h];
  n.w = round(w * sx);
  n.h = round(h * sy);
  n.path = pathOf(n.points, !!n.closed);
}

const CURVE = 14;

/** A pen path as a ring. */
function flatten(points: PenPoint[]): Ring {
  const out: [number, number][] = [];
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    if (!a.hx && !a.hy && !b.hx && !b.hy) {
      out.push([a.x, a.y]);
      continue;
    }
    const c1 = [a.x + (a.hx ?? 0), a.y + (a.hy ?? 0)];
    const c2 = [b.x - (b.hx ?? 0), b.y - (b.hy ?? 0)];
    for (let k = 0; k < CURVE; k++) {
      const t = k / CURVE;
      const u = 1 - t;
      out.push([u ** 3 * a.x + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t ** 3 * b.x, u ** 3 * a.y + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t ** 3 * b.y]);
    }
  }
  return closeRing(out);
}

const closeRing = (r: [number, number][]): Ring => (r.length ? [...r, [r[0][0], r[0][1]]] : r);

function radial(n: DrawNode, count: number, inner: number): Ring {
  const out: [number, number][] = [];
  for (let i = 0; i < count; i++) {
    const r = inner < 1 && i % 2 ? inner : 1;
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / count;
    out.push([n.w / 2 + (n.w / 2) * r * Math.cos(a), n.h / 2 + (n.h / 2) * r * Math.sin(a)]);
  }
  return closeRing(out);
}

/** A shape as polygons in its parent's coordinates; null when it has no outline to cut. */
export function polygonsOf(n: DrawNode): MultiPolygon | null {
  const place = (poly: Polygon): Polygon => poly.map((ring) => ring.map(([x, y]) => [x + n.x, y + n.y] as [number, number]));
  switch (n.type) {
    case "rect":
    case "frame":
      return [place([[[0, 0], [n.w, 0], [n.w, n.h], [0, n.h], [0, 0]]])];
    case "ellipse":
      return [place([radial(n, 64, 1)])];
    case "star":
      return [place([radial(n, Math.max(3, n.sides ?? 5) * 2, 0.46)])];
    case "polygon":
      return [place([radial(n, Math.max(3, n.sides ?? 6), 1)])];
    case "vector": {
      const [vw, vh] = n.vb ?? [n.w, n.h];
      const sx = n.w / (vw || 1);
      const sy = n.h / (vh || 1);
      if (n.polys) return n.polys.map((poly) => place(poly.map((ring) => ring.map(([x, y]) => [x * sx, y * sy] as [number, number]))));
      if (n.points && n.points.length > 2) return [place([flatten(n.points).map(([x, y]) => [x * sx, y * sy] as [number, number])])];
      return null;
    }
    default:
      return null;
  }
}

export type BooleanOp = "union" | "subtract" | "intersect" | "exclude";

/** The shapes combined into one vector, looking like the first. Null: nothing left, or a layer that cannot. */
export function booleanOf(nodes: DrawNode[], op: BooleanOp): DrawNode | null {
  const shapes = nodes.map(polygonsOf);
  if (shapes.length < 2 || shapes.some((s) => !s)) return null;
  const [first, ...rest] = shapes as MultiPolygon[];
  const run = { union: polygonClipping.union, subtract: polygonClipping.difference, intersect: polygonClipping.intersection, exclude: polygonClipping.xor }[op];
  const result = run(first, ...rest);
  const all = result.flat(2);
  if (!all.length) return null;
  const x0 = Math.min(...all.map((p) => p[0]));
  const y0 = Math.min(...all.map((p) => p[1]));
  const w = Math.max(1, round(Math.max(...all.map((p) => p[0])) - x0));
  const h = Math.max(1, round(Math.max(...all.map((p) => p[1])) - y0));
  const polys = result.map((poly) => poly.map((ring) => ring.map(([x, y]) => [round(x - x0), round(y - y0)])));
  const path = polys.map((poly) => poly.map((ring) => `M${ring.map(([x, y]) => `${x} ${y}`).join("L")}Z`).join("")).join("");
  const top = nodes[0];
  return { id: newId(), type: "vector", name: { union: "Union", subtract: "Subtract", intersect: "Intersect", exclude: "Exclude" }[op], x: round(x0), y: round(y0), w, h, vb: [w, h], path, polys, fill: top.fill ?? "#d9dcea", stroke: top.stroke, strokeW: top.strokeW, opacity: top.opacity, effects: top.effects };
}
