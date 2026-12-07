// Sections: named areas behind the screens that hold a flow together. Drawn with
// the section tool or by an agent; dragging one by its name moves the screens in
// it too. They sit in their own layer, and exports ignore them.
import { el } from "@shared/helpers/dom";
import { newId, pageOf, type DrawDoc, type DrawNode, type Section } from "../../model/document";

interface SectionsHost {
  doc(): DrawDoc;
  page(): string;
  view(): { x: number; y: number; s: number };
  toWorld(cx: number, cy: number): { x: number; y: number };
  screens(): DrawNode[];
  remember(): void;
  commit(): void;
  drawn(): void;
  toolDone(): void;
}

type Drag =
  | { kind: "draw"; x: number; y: number; made: Section | null }
  | { kind: "move"; s: Section; x: number; y: number; from: { x: number; y: number }; inside: { n: DrawNode; x: number; y: number }[]; moved: boolean }
  | { kind: "size"; s: Section; x: number; y: number; w: number; h: number };

export class SectionLayer {
  readonly root = el("div", "dw-sections");
  selected = "";
  private drag: Drag | null = null;

  constructor(private readonly host: SectionsHost) {
    window.addEventListener("pointermove", (e) => this.move(e));
    window.addEventListener("pointerup", () => this.up());
  }

  private list(): Section[] {
    const doc = this.host.doc();
    const page = this.host.page();
    return (doc.sections ?? []).filter((s) => (s.page ?? doc.pages?.[0]) === page);
  }

  paint(): void {
    const { x, y, s } = this.host.view();
    this.root.style.transform = `translate(${x}px, ${y}px) scale(${s})`;
    this.root.style.setProperty("--s", String(s));
    this.root.replaceChildren(...this.list().map((sec) => {
      const box = el("div", `dw-section${sec.id === this.selected ? " on" : ""}`);
      Object.assign(box.style, { left: `${sec.x}px`, top: `${sec.y}px`, width: `${sec.w}px`, height: `${sec.h}px` });
      const name = el("span", "dw-section-name", sec.name);
      name.dataset.section = sec.id;
      box.append(name);
      if (sec.id === this.selected) {
        const size = el("i", "dw-section-size");
        size.dataset.sectionSize = sec.id;
        box.append(size);
      }
      return box;
    }));
  }

  /** A press on a section's name or corner. True: it is ours. */
  down(e: PointerEvent): boolean {
    const t = e.target as HTMLElement;
    const doc = this.host.doc();
    const at = this.host.toWorld(e.clientX, e.clientY);
    const size = t.dataset.sectionSize;
    if (size) {
      const s = doc.sections?.find((x) => x.id === size);
      if (!s) return false;
      this.host.remember();
      this.drag = { kind: "size", s, x: at.x, y: at.y, w: s.w, h: s.h };
      return true;
    }
    const id = t.dataset.section;
    if (!id) {
      if (this.selected) {
        this.selected = "";
        this.paint();
      }
      return false;
    }
    const s = doc.sections?.find((x) => x.id === id);
    if (!s) return false;
    this.selected = id;
    this.paint();
    const inside = this.host.screens().filter((n) => n.x >= s.x && n.y >= s.y && n.x + n.w <= s.x + s.w && n.y + n.h <= s.y + s.h).map((n) => ({ n, x: n.x, y: n.y }));
    this.drag = { kind: "move", s, x: at.x, y: at.y, from: { x: s.x, y: s.y }, inside, moved: false };
    return true;
  }

  /** The section tool: a box drawn on the canvas. */
  startDrawing(e: PointerEvent): void {
    const at = this.host.toWorld(e.clientX, e.clientY);
    this.drag = { kind: "draw", x: at.x, y: at.y, made: null };
  }

  private move(e: PointerEvent): void {
    const d = this.drag;
    if (!d) return;
    const at = this.host.toWorld(e.clientX, e.clientY);
    if (d.kind === "draw") {
      if (!d.made) {
        if (Math.hypot(at.x - d.x, at.y - d.y) * this.host.view().s < 6) return;
        this.host.remember();
        const doc = this.host.doc();
        d.made = { id: newId(), name: `Section ${(doc.sections?.length ?? 0) + 1}`, page: this.host.page(), x: 0, y: 0, w: 0, h: 0 };
        (doc.sections ??= []).push(d.made);
        this.selected = d.made.id;
      }
      Object.assign(d.made, { x: Math.round(Math.min(d.x, at.x)), y: Math.round(Math.min(d.y, at.y)), w: Math.round(Math.abs(at.x - d.x)), h: Math.round(Math.abs(at.y - d.y)) });
      return this.paint();
    }
    if (d.kind === "size") {
      d.s.w = Math.max(80, Math.round(d.w + at.x - d.x));
      d.s.h = Math.max(60, Math.round(d.h + at.y - d.y));
      return this.paint();
    }
    const dx = Math.round(at.x - d.x);
    const dy = Math.round(at.y - d.y);
    if (!d.moved && Math.hypot(dx, dy) * this.host.view().s < 3) return;
    if (!d.moved) this.host.remember();
    d.moved = true;
    d.s.x = d.from.x + dx;
    d.s.y = d.from.y + dy;
    for (const m of d.inside) {
      m.n.x = m.x + dx;
      m.n.y = m.y + dy;
    }
    this.paint();
    this.host.drawn();
  }

  private up(): void {
    const d = this.drag;
    this.drag = null;
    if (!d) return;
    if (d.kind === "draw") {
      this.host.toolDone();
      if (d.made) this.host.commit();
    } else if (d.kind === "size" || d.moved) this.host.commit();
  }

  /** Delete: the selected section, not what is in it. True: there was one. */
  removeSelected(): boolean {
    const doc = this.host.doc();
    if (!this.selected) return false;
    this.host.remember();
    doc.sections = doc.sections?.filter((s) => s.id !== this.selected);
    this.selected = "";
    this.host.commit();
    return true;
  }

  rename(name: string): void {
    const s = this.host.doc().sections?.find((x) => x.id === this.selected);
    if (!s || !name.trim()) return;
    this.host.remember();
    s.name = name.trim();
    this.host.commit();
  }
}

/** A section around these screens, for an agent. */
export function sectionAround(doc: DrawDoc, name: string, screens: DrawNode[]): Section {
  const PAD = 48;
  const x = Math.min(...screens.map((s) => s.x)) - PAD;
  const y = Math.min(...screens.map((s) => s.y)) - PAD - 30;
  const w = Math.max(...screens.map((s) => s.x + s.w)) + PAD - x;
  const h = Math.max(...screens.map((s) => s.y + s.h)) + PAD - y;
  return { id: newId(), name, page: pageOf(doc, screens[0]), x, y, w, h };
}
