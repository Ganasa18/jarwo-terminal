// What the Kanvas draws over the screens: the selection and its handles, snap
// lines, Alt's distances, the box being drawn, the pen's path, a vector's
// anchors, the agent's outline, comment pins. In window pixels, so they keep
// their size at every zoom.
import { el } from "@shared/helpers/dom";
import type { Box } from "../../../model/arrange";
import type { DrawComment, DrawNode, PenPoint } from "../../../model/document";
import { pathOf } from "../../../model/path";

const SVG = "http://www.w3.org/2000/svg";
/** Narrower than this on screen, no name over it. */
const LABEL_MIN = 120;

type Rect = { x: number; y: number; w: number; h: number };
type P = { x: number; y: number };
type Line = { x0: number; y0: number; x1: number; y1: number };

interface OverlayState {
  view: { x: number; y: number; s: number };
  toScreen(b: Rect): Rect;
  boxes: Box[];
  /** One selected: its size shows. */
  single: DrawNode | null;
  resizable: boolean;
  /** The auto layout it is in. */
  flow: Rect | null;
  guides: Line[];
  marquee: { start: P; at: P } | null;
  ghost: { start: P; at: P } | null;
  agents: { label: string; color: string; screens: Set<string>; at: string }[];
  agentBox(id: string): Rect | null;
  alt: (Line & { value: number })[];
  pen: { points: PenPoint[]; hover: P | null } | null;
  /** A pencil stroke being drawn: its samples. */
  pencil: P[] | null;
  /** A component's variants, framed together. */
  variantFrame: Rect | null;
  anchors: { index: number; x: number; y: number }[];
  comments: { c: DrawComment; index: number; x: number; y: number }[];
}

function place(e: HTMLElement, r: Rect): void {
  Object.assign(e.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
}

/** Turned, with a size of its own (not hugging or filling). */
export const isTurned = (n: DrawNode): boolean => !!n.rotation && (n.sizeW ?? "fixed") === "fixed" && (n.sizeH ?? "fixed") === "fixed";

export class CanvasOverlay {
  paint(o: OverlayState): HTMLElement[] {
    const parts: HTMLElement[] = [];
    if (o.variantFrame) {
      const r = o.toScreen(o.variantFrame);
      const f = el("div", "dw-variants");
      place(f, { x: r.x - 18, y: r.y - 30, w: r.w + 36, h: r.h + 48 });
      parts.push(f);
    }
    const pt = (p: P) => ({ x: o.view.x + p.x * o.view.s, y: o.view.y + p.y * o.view.s });
    for (const b of o.boxes) {
      const sel = el("div", "dw-sel");
      // A turned layer is outlined as it stands, not by the bigger box around it.
      const n = o.single && o.boxes.length === 1 && isTurned(o.single) ? o.single : null;
      const size = n ? { w: n.w, h: n.h } : b;
      place(sel, o.toScreen({ x: b.x + (b.w - size.w) / 2, y: b.y + (b.h - size.h) / 2, ...size }));
      if (n) sel.style.transform = `rotate(${n.rotation}deg)`;
      if (o.single && o.boxes.length === 1) {
        if (o.resizable) for (const c of ["nw", "ne", "sw", "se"]) {
          const h = el("i", `dw-h dw-${c}`);
          h.dataset.resize = c;
          sel.append(h);
        }
        sel.append(el("span", "dw-size", `${Math.round(size.w)} × ${Math.round(size.h)}`));
      }
      parts.push(sel);
    }
    if (o.flow) {
      const f = el("div", "dw-flow");
      place(f, o.toScreen(o.flow));
      parts.push(f);
    }
    const line = (l: Line, cls: string) => {
      const a = pt({ x: l.x0, y: l.y0 });
      const b = pt({ x: l.x1, y: l.y1 });
      const d = el("div", cls);
      place(d, { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.max(1, Math.abs(b.x - a.x)), h: Math.max(1, Math.abs(b.y - a.y)) });
      return d;
    };
    for (const g of o.guides) parts.push(line(g, "dw-guide"));
    for (const m of o.alt) {
      const d = line(m, "dw-guide");
      const label = el("span", "dw-dist", String(Math.round(m.value)));
      d.append(label);
      parts.push(d);
    }
    for (const drag of [o.ghost, o.marquee]) {
      if (!drag) continue;
      const r = el("div", drag === o.ghost ? "dw-ghost" : "dw-marquee");
      place(r, o.toScreen({ x: Math.min(drag.start.x, drag.at.x), y: Math.min(drag.start.y, drag.at.y), w: Math.abs(drag.at.x - drag.start.x), h: Math.abs(drag.at.y - drag.start.y) }));
      parts.push(r);
    }
    for (const agent of o.agents) {
      for (const id of agent.screens) {
        const ab = o.agentBox(id);
        if (!ab) continue;
        const a = o.toScreen(ab);
        const d = el("div", "dw-agent");
        place(d, a);
        d.style.color = agent.color;
        if (a.w >= LABEL_MIN && id === agent.at) {
          const tag = el("span", "", agent.label);
          tag.style.maxWidth = `${Math.max(LABEL_MIN, a.w)}px`;
          d.append(tag);
        }
        parts.push(d);
      }
    }
    if (o.pen?.points.length) {
      const screen = o.pen.points.map((p) => ({ ...pt(p), hx: (p.hx ?? 0) * o.view.s, hy: (p.hy ?? 0) * o.view.s }));
      const holder = document.createElementNS(SVG, "svg");
      holder.setAttribute("class", "dw-pen");
      const path = document.createElementNS(SVG, "path");
      const hover = o.pen.hover ? pt(o.pen.hover) : null;
      path.setAttribute("d", pathOf(hover ? [...screen, hover] : screen, false));
      holder.append(path);
      parts.push(holder as unknown as HTMLElement);
      for (const p of screen) {
        const a = el("i", "dw-anchor");
        Object.assign(a.style, { left: `${p.x}px`, top: `${p.y}px` });
        parts.push(a);
      }
    }
    if (o.pencil && o.pencil.length > 1) {
      const holder = document.createElementNS(SVG, "svg");
      holder.setAttribute("class", "dw-pen");
      const path = document.createElementNS(SVG, "path");
      path.setAttribute("d", o.pencil.map((p, i) => `${i ? "L" : "M"}${pt(p).x} ${pt(p).y}`).join(" "));
      holder.append(path);
      parts.push(holder as unknown as HTMLElement);
    }
    for (const a of o.anchors) {
      const p = pt(a);
      const d = el("i", "dw-anchor live");
      d.dataset.anchor = String(a.index);
      Object.assign(d.style, { left: `${p.x}px`, top: `${p.y}px` });
      parts.push(d);
    }
    for (const c of o.comments) {
      const p = pt(c);
      const pin = el("button", "dw-pin", String(c.index));
      pin.type = "button";
      pin.dataset.comment = c.c.id;
      pin.title = `${c.c.author}: ${c.c.text}`;
      Object.assign(pin.style, { left: `${p.x}px`, top: `${p.y}px` });
      parts.push(pin);
    }
    return parts;
  }
}
