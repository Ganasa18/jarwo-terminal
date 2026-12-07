// The pen: anchors placed with clicks, a drag makes a curve, a click on the first
// anchor closes the path, Enter or Esc ends it open.
import type { DrawCanvas } from "../canvas";
import { screen, type DrawNode, type PenPoint } from "../../../model/document";
import { vectorFrom } from "../../../model/path";
import { keepSamples, smoothStroke } from "./pencil";

export interface PenState {
  points: PenPoint[];
  parent: DrawNode | null;
  hover: { x: number; y: number } | null;
  dragging: boolean;
}

export function penDown(c: DrawCanvas, e: PointerEvent, at: { x: number; y: number }): void {
  c.pen ??= { points: [], parent: c.under(e.clientX, e.clientY).frame, hover: at, dragging: false };
  const first = c.pen.points[0];
  if (first && c.pen.points.length > 1 && Math.hypot(first.x - at.x, first.y - at.y) * c.view.s < 8) return finishPen(c, true);
  c.pen.points.push({ x: at.x, y: at.y });
  c.pen.dragging = true;
  c.paintOverlay();
}

/** Ends the path being drawn; closed when it came back to its start. */
export function finishPen(c: DrawCanvas, closed: boolean): void {
  const pen = c.pen;
  c.pen = null;
  if (!pen || pen.points.length < 2) return c.paintOverlay();
  const origin = pen.parent ? c.box(pen.parent.id) : null;
  placeVector(c, vectorFrom(pen.points, closed, origin ?? { x: 0, y: 0 }, "#1d1f27", closed ? "#d9dcea" : undefined), pen.parent);
}

/** A drawn vector into the frame it was drawn in, or a screen of its own around it. */
function placeVector(c: DrawCanvas, n: DrawNode, parent: DrawNode | null): void {
  c.remember();
  if (parent) c.insert(n, parent);
  else {
    const holder = { ...screen("Screen", n.w + 80, n.h + 80, n.x - 40, n.y - 40), page: c.page };
    n.x = 40;
    n.y = 40;
    holder.children = [n];
    c.doc.screens.push(holder);
    c.selectOnly([n.id]);
  }
  c.setTool("select");
  c.commit();
}

/** The pencil let go: the stroke thinned and smoothed into a vector. */
export function finishPencil(c: DrawCanvas, samples: { x: number; y: number }[], parent: DrawNode | null): void {
  if (samples.length < 2) return c.paintOverlay();
  const origin = parent ? c.box(parent.id) : null;
  const n = vectorFrom(smoothStroke(samples, c.pencilSmoothing), false, origin ?? { x: 0, y: 0 }, "#1d1f27");
  n.name = "Pencil";
  n.strokeW = 3;
  // The samples in the vector's own box: its top-left in the world.
  n.pencil = { samples: keepSamples(samples, { x: (origin?.x ?? 0) + n.x, y: (origin?.y ?? 0) + n.y }), smooth: c.pencilSmoothing };
  placeVector(c, n, parent);
}
