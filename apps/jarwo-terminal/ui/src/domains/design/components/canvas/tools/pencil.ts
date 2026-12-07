// The pencil (mockup kanvas-toolbar-grup.png, B): a line drawn by hand, kept as a smooth
// vector. The pointer's samples are thinned (Ramer–Douglas–Peucker, more with more
// smoothing) and the points left get Catmull-Rom handles, so a wobbly stroke becomes a few
// curve points that the pen, brushes and stroke settings can work on. op pencil gives the
// agent the same from a list of points.
import type { DrawNode, PenPoint } from "../../../model/document";
import { pathOf } from "../../../model/path";

type P = { x: number; y: number };

/** Smoothing when nothing says otherwise: 0 keeps every wobble, 100 the fewest points. */
export const PENCIL_SMOOTHING = 60;

function distToSegment(p: P, a: P, b: P): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** The samples that keep the shape within `eps` px (Ramer–Douglas–Peucker). */
function simplify(points: P[], eps: number): P[] {
  if (points.length < 3) return points.slice();
  let worst = 0, at = 0;
  const a = points[0], b = points[points.length - 1];
  for (let i = 1; i < points.length - 1; i++) {
    const d = distToSegment(points[i], a, b);
    if (d > worst) [worst, at] = [d, i];
  }
  if (worst <= eps) return [a, b];
  return [...simplify(points.slice(0, at + 1), eps).slice(0, -1), ...simplify(points.slice(at), eps)];
}

const r2 = (v: number) => Math.round(v * 100) / 100;

/** A hand-drawn stroke as curve points: thinned by `smoothing` (0..100), then smoothed. */
export function smoothStroke(samples: P[], smoothing = PENCIL_SMOOTHING): PenPoint[] {
  const k = Math.max(0, Math.min(100, smoothing)) / 100;
  const pts = simplify(samples, 0.5 + k * 6);
  if (k === 0) return pts.map((p) => ({ x: r2(p.x), y: r2(p.y) }));
  return pts.map((p, i) => {
    const prev = pts[i - 1] ?? p, next = pts[i + 1] ?? p;
    // Catmull-Rom: the handle along the line between the neighbours, a sixth of it.
    return { x: r2(p.x), y: r2(p.y), hx: r2((next.x - prev.x) / 6), hy: r2((next.y - prev.y) / 6) };
  });
}

/** The samples kept on a pencil vector, in its own box. */
export function keepSamples(samples: P[], at: P): [number, number][] {
  return samples.map((p) => [r2(p.x - at.x), r2(p.y - at.y)]);
}

/** A pencil vector smoothed again from its samples (Inspector: Smoothing %); stays where it is. */
export function resmooth(n: DrawNode, smooth: number): void {
  if (!n.pencil) return;
  const [vw, vh] = n.vb ?? [n.w, n.h];
  // Drawn bigger or smaller since: the samples follow.
  const kx = n.w / (vw || 1), ky = n.h / (vh || 1);
  const pts = smoothStroke(n.pencil.samples.map(([x, y]) => ({ x: x * kx, y: y * ky })), smooth);
  const x0 = Math.min(...pts.map((p) => p.x)), y0 = Math.min(...pts.map((p) => p.y));
  const local = pts.map((p) => ({ ...p, x: r2(p.x - x0), y: r2(p.y - y0) }));
  const w = Math.max(1, r2(Math.max(...local.map((p) => p.x)))), h = Math.max(1, r2(Math.max(...local.map((p) => p.y))));
  n.pencil = { samples: n.pencil.samples.map(([x, y]) => [r2(x * kx - x0), r2(y * ky - y0)]), smooth };
  Object.assign(n, { x: r2(n.x + x0), y: r2(n.y + y0), w, h, vb: [w, h] as [number, number], points: local, path: pathOf(local, false) });
}
