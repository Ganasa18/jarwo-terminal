// Precision on the Kanvas (mockup kanvas-alat-lanjut.png, C): rulers along the top
// and the left (Shift+R), guides dragged out of them (back onto a ruler removes
// one), layout grids drawn on frames (Shift+G) that moving snaps to, and padding
// handles on a selected auto layout frame: drag a side, Shift for steps of 8.
import { el } from "@shared/helpers/dom";
import type { Box } from "../../../model/arrange";
import type { DrawDoc, DrawNode, Guide, LayoutGrid } from "../../../model/document";

const RULER = 20;
const RULERS_KEY = "jarwo.terminal.draw-rulers";
const GRIDS_KEY = "jarwo.terminal.draw-grids";
const STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000];
/** Ticks at least this far apart on screen. */
const TICK_PX = 56;
/** A padding handle at least this thick on screen, to grab. */
const HANDLE_PX = 8;
const CORNER_PX = 12;

type Rect = { x: number; y: number; w: number; h: number };

interface PrecisionHost {
  root: HTMLElement;
  view(): { x: number; y: number; s: number };
  doc(): DrawDoc;
  page(): string;
  firstPage(): string;
  /** The single selected frame with auto layout, and its box on the canvas. */
  layoutFrame(): { n: DrawNode; box: Rect } | null;
  /** The selection's box, marked on the rulers. */
  selection(): Rect | null;
  remember(): void;
  render(): void;
  /** Every screen built again (what is drawn changed, not the document). */
  rebuild(): void;
  commit(): void;
}

const remembered = (key: string, fallback: boolean) => {
  try {
    const v = localStorage.getItem(key);
    return v === null ? fallback : v === "1";
  } catch {
    return fallback;
  }
};
const keep = (key: string, on: boolean) => {
  try {
    localStorage.setItem(key, on ? "1" : "0");
  } catch {
    /* only a convenience */
  }
};

/** Column (or row) boxes of a grid inside a frame `w` × `h`, in the frame's units. */
function gridCells(g: LayoutGrid, w: number, h: number): Rect[] {
  if (g.kind === "square") return [];
  const span = g.kind === "columns" ? w : h;
  const count = Math.max(1, Math.round(g.count));
  const size = (span - g.margin * 2 - g.gutter * (count - 1)) / count;
  if (size <= 0) return [];
  return Array.from({ length: count }, (_, i) => {
    const at = g.margin + i * (size + g.gutter);
    return g.kind === "columns" ? { x: at, y: 0, w: size, h } : { x: 0, y: at, w, h: size };
  });
}

export class Precision {
  rulers = remembered(RULERS_KEY, false);
  grids = remembered(GRIDS_KEY, true);
  private readonly top = el("canvas", "dw-ruler dw-ruler-top");
  private readonly left = el("canvas", "dw-ruler dw-ruler-left");
  private readonly corner = el("div", "dw-ruler-corner");
  private readonly layer = el("div", "dw-precision");
  private drag: { kind: "guide"; axis: "x" | "y"; index: number; at: number } | { kind: "pad"; side: number; start: number; from: number; n: DrawNode } | null = null;

  constructor(private readonly host: PrecisionHost) {
    host.root.append(this.layer, this.top, this.left, this.corner);
    this.top.addEventListener("pointerdown", (e) => this.newGuide(e, "y"));
    this.left.addEventListener("pointerdown", (e) => this.newGuide(e, "x"));
    window.addEventListener("pointermove", (e) => this.move(e));
    window.addEventListener("pointerup", (e) => this.up(e));
    this.paint();
  }

  toggleRulers(): void {
    this.rulers = !this.rulers;
    keep(RULERS_KEY, this.rulers);
    this.paint();
  }

  toggleGrids(): void {
    this.grids = !this.grids;
    keep(GRIDS_KEY, this.grids);
    this.host.rebuild();
  }

  private guides(): (Guide & { index: number })[] {
    const doc = this.host.doc();
    const page = this.host.page();
    return (doc.guides ?? []).map((g, index) => ({ ...g, index })).filter((g) => (g.page ?? this.host.firstPage()) === page);
  }

  /** What moving can snap to besides other layers: guides, and the parent's grid. */
  snapBoxes(parent: DrawNode | null, parentBox: Rect | null): Box[] {
    const out: Box[] = this.guides().map((g) => (g.axis === "x" ? { id: "", x: g.at, y: -1e5, w: 0, h: 2e5 } : { id: "", x: -1e5, y: g.at, w: 2e5, h: 0 }));
    const g = parent?.grids?.[0];
    if (this.grids && g && !g.hidden && parentBox) for (const c of gridCells(g, parentBox.w, parentBox.h)) out.push({ id: "", x: parentBox.x + c.x, y: parentBox.y + c.y, w: c.w, h: c.h });
    return out;
  }

  /** The grid drawn inside a frame on the canvas (never in an export). */
  gridOf(n: DrawNode): HTMLElement | null {
    const g = n.grids?.[0];
    if (!this.grids || !g || g.hidden || n.type !== "frame") return null;
    const box = el("div", "dw-lgrid");
    if (g.kind === "square") {
      const s = Math.max(2, g.size ?? 8);
      box.style.background = `linear-gradient(to right, rgb(240 101 149 / 0.22) 1px, transparent 1px) 0 0 / ${s}px ${s}px, linear-gradient(to bottom, rgb(240 101 149 / 0.22) 1px, transparent 1px) 0 0 / ${s}px ${s}px`;
      return box;
    }
    // In % of the frame as drawn, so a frame that fills or hugs gets its real columns.
    const count = Math.max(1, Math.round(g.count));
    const fixed = g.margin * 2 + g.gutter * (count - 1);
    for (let i = 0; i < count; i++) {
      const cell = el("i");
      const size = `calc((100% - ${fixed}px) / ${count})`;
      const at = `calc(${g.margin + i * g.gutter}px + ${i} * (100% - ${fixed}px) / ${count})`;
      Object.assign(cell.style, g.kind === "columns" ? { left: at, width: size, top: "0", bottom: "0" } : { top: at, height: size, left: "0", right: "0" });
      box.append(cell);
    }
    return box;
  }

  paint(): void {
    for (const r of [this.top, this.left, this.corner]) r.hidden = !this.rulers;
    if (this.rulers) this.paintRulers();
    const v = this.host.view();
    const parts: HTMLElement[] = [];
    for (const g of this.guides()) {
      const line = el("div", `dw-guide dw-guide-${g.axis}`);
      line.dataset.guide = String(g.index);
      if (g.axis === "x") line.style.left = `${v.x + g.at * v.s}px`;
      else line.style.top = `${v.y + g.at * v.s}px`;
      line.addEventListener("pointerdown", (e) => {
        e.stopPropagation();
        this.host.remember();
        this.drag = { kind: "guide", axis: g.axis, index: g.index, at: g.at };
      });
      if (this.drag?.kind === "guide" && this.drag.index === g.index) line.append(el("span", "", String(Math.round(g.at))));
      parts.push(line);
    }
    parts.push(...this.padHandles());
    this.layer.replaceChildren(...parts);
  }

  private paintRulers(): void {
    const r = this.host.root.getBoundingClientRect();
    const v = this.host.view();
    const theme = getComputedStyle(this.host.root);
    const bg = theme.getPropertyValue("--dw-float").trim() || "#1f1f25";
    const fg = theme.getPropertyValue("--text-muted").trim() || "#a3a3ae";
    const step = STEPS.find((s) => s * v.s >= TICK_PX) ?? STEPS[STEPS.length - 1];
    const sel = this.host.selection();
    const dpr = window.devicePixelRatio || 1;
    const draw = (cv: HTMLCanvasElement, horizontal: boolean) => {
      const len = horizontal ? r.width : r.height;
      cv.width = Math.round((horizontal ? len : RULER) * dpr);
      cv.height = Math.round((horizontal ? RULER : len) * dpr);
      cv.style.width = `${horizontal ? len : RULER}px`;
      cv.style.height = `${horizontal ? RULER : len}px`;
      const g = cv.getContext("2d");
      if (!g) return;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.fillStyle = bg;
      g.fillRect(0, 0, horizontal ? len : RULER, horizontal ? RULER : len);
      const origin = horizontal ? v.x : v.y;
      if (sel) {
        g.fillStyle = "rgb(61 139 253 / 0.28)";
        const a = origin + (horizontal ? sel.x : sel.y) * v.s;
        const b = (horizontal ? sel.w : sel.h) * v.s;
        if (horizontal) g.fillRect(a, 0, b, RULER);
        else g.fillRect(0, a, RULER, b);
      }
      g.fillStyle = fg;
      g.strokeStyle = fg;
      g.font = "12px 'DM Sans', system-ui, sans-serif";
      g.lineWidth = 1;
      const first = Math.floor(-origin / v.s / step) * step;
      for (let at = first; origin + at * v.s < len; at += step) {
        const p = Math.round(origin + at * v.s) + 0.5;
        g.beginPath();
        if (horizontal) {
          g.moveTo(p, RULER - 6);
          g.lineTo(p, RULER);
        } else {
          g.moveTo(RULER - 6, p);
          g.lineTo(RULER, p);
        }
        g.stroke();
        if (horizontal) g.fillText(String(at), p + 3, 13);
        else {
          g.save();
          g.translate(13, p - 3);
          g.rotate(-Math.PI / 2);
          g.fillText(String(at), 0, 0);
          g.restore();
        }
      }
    };
    draw(this.top, true);
    draw(this.left, false);
  }

  private newGuide(e: PointerEvent, axis: "x" | "y"): void {
    e.stopPropagation();
    e.preventDefault();
    const doc = this.host.doc();
    this.host.remember();
    (doc.guides ??= []).push({ axis, at: 0, page: this.host.page() });
    this.drag = { kind: "guide", axis, index: doc.guides.length - 1, at: 0 };
    this.move(e);
  }

  private padHandles(): HTMLElement[] {
    const f = this.host.layoutFrame();
    if (!f?.n.layout) return [];
    const v = this.host.view();
    const s = v.s;
    const b = { x: v.x + f.box.x * s, y: v.y + f.box.y * s, w: f.box.w * s, h: f.box.h * s };
    const [t, rt, bt, lt] = f.n.layout.pad;
    // Short of the corners, where the resize handles are.
    const C = CORNER_PX;
    const zones: [number, Rect][] = [
      [0, { x: b.x + C, y: b.y, w: b.w - C * 2, h: Math.max(HANDLE_PX, t * s) }],
      [1, { x: b.x + b.w - Math.max(HANDLE_PX, rt * s), y: b.y + C, w: Math.max(HANDLE_PX, rt * s), h: b.h - C * 2 }],
      [2, { x: b.x + C, y: b.y + b.h - Math.max(HANDLE_PX, bt * s), w: b.w - C * 2, h: Math.max(HANDLE_PX, bt * s) }],
      [3, { x: b.x, y: b.y + C, w: Math.max(HANDLE_PX, lt * s), h: b.h - C * 2 }],
    ];
    // Too small on screen to tell the sides apart: no handles.
    if (b.w < 60 || b.h < 40) return [];
    return zones.map(([side, r]) => {
      const z = el("div", `dw-pad dw-pad-${side % 2 ? "x" : "y"}`);
      Object.assign(z.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
      z.dataset.pad = String(side);
      z.title = "Drag to change the padding; Shift for steps of 8";
      z.append(el("span", "", String(f.n.layout!.pad[side])));
      z.addEventListener("pointerdown", (e) => {
        e.stopPropagation();
        e.preventDefault();
        this.host.remember();
        this.drag = { kind: "pad", side, start: side % 2 ? e.clientX : e.clientY, from: f.n.layout!.pad[side], n: f.n };
      });
      return z;
    });
  }

  private move(e: PointerEvent): void {
    const d = this.drag;
    if (!d) return;
    const v = this.host.view();
    if (d.kind === "guide") {
      const r = this.host.root.getBoundingClientRect();
      const at = Math.round(d.axis === "x" ? (e.clientX - r.left - v.x) / v.s : (e.clientY - r.top - v.y) / v.s);
      const g = this.host.doc().guides?.[d.index];
      if (g) g.at = at;
      d.at = at;
      this.paint();
      return;
    }
    const sign = d.side === 0 || d.side === 3 ? 1 : -1;
    const delta = (((d.side % 2 ? e.clientX : e.clientY) - d.start) / v.s) * sign;
    let next = Math.max(0, d.from + delta);
    next = e.shiftKey ? Math.round(next / 8) * 8 : Math.round(next);
    if (d.n.layout && d.n.layout.pad[d.side] !== next) {
      d.n.layout.pad[d.side] = next;
      this.host.render();
    }
  }

  private up(e: PointerEvent): void {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    if (d.kind === "guide") {
      // Back onto its ruler: gone.
      const r = this.host.root.getBoundingClientRect();
      const onRuler = d.axis === "y" ? e.clientY - r.top < RULER : e.clientX - r.left < RULER;
      const doc = this.host.doc();
      if (onRuler) doc.guides?.splice(d.index, 1);
      if (!doc.guides?.length) doc.guides = undefined;
    }
    this.host.commit();
    this.paint();
  }
}

