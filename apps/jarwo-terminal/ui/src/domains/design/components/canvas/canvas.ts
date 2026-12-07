// The Kanvas: screens drawn as real DOM with the CSS domains/design/model/document.ts gives them
// (auto layout is the browser's own flexbox), a selection layer on top, and what
// the pointer and keyboard do (domains/design/components/canvas/interaction/pointer.ts, domains/design/components/canvas/interaction/keys.ts; select picks the
// deepest under the pointer, Esc its parent, Shift adds), write text in place,
// zoom, pan, undo, copy. Instances are
// drawn expanded; a click takes the instance, a double click the layer in it.
// A component being edited shows all its variants (domains/design/model/variants.ts). Which
// screens are built: domains/design/components/canvas/screens.ts. An agent's work shown: domains/design/components/canvas/turns.ts.
import { PENCIL_SMOOTHING } from "./tools/pencil";
import { ANIM_CSS } from "../../model/motion/anim";
import { motionSheet } from "../../model/motion/motion";
import { distances, type Box } from "../../model/arrange";
import { expand, innerNode } from "../../model/components";
import { CanvasOverlay } from "./interaction/overlay";
import { el } from "@shared/helpers/dom";
import { clone, css, emptyDoc, find, pageOf, runStyle, screen, screenOf, shape, styleText, tokenVars, shapeHtml, outlineOverlay, overHtml, textHtml, type DrawComment, type DrawDoc, type DrawNode, type DrawType, type PenPoint } from "../../model/document";
import type { Applied } from "../../model/ops";
import { doubleClick, pointerDown, pointerMove, pointerUp } from "./interaction/pointer";
import { keyDown } from "./interaction/keys";
import { BRIEF_ROOM, briefShown, contextMenu, referenceMarks } from "../references/refs-panel";
import { elsewhereHint, prepSkeleton } from "../agent-chat/notice";
import { type PenState } from "./tools/pen";
import { ScreenLayer } from "./screens";
import { Minimap } from "./minimap/minimap";
import { Precision } from "./precision/precision";
import { SectionLayer } from "./sections";
import { richRuns } from "./tools/text-edit";
import { AgentTurns } from "./turns";
import { combinations, isCell, variantBoards, variantNode, variantProps } from "../../model/variants";

export type Tool = "select" | "hand" | "pen" | "pencil" | "slice" | "textpath" | "comment" | "section" | DrawType;
const HISTORY = 100;
/** Undo keeps whole documents: fewer of them when they are big. */
const HISTORY_BYTES = 48 * 1024 * 1024;
const CAMERA_FREE_MS = 8000;

interface DrawHooks {
  changed(commit: boolean): void;
  selection(): void;
  tool(): void;
  /** Agents started or stopped, or moved on. */
  agents(): void;
  /** The open design's name (the brief's title). */
  title?(): string;
  /** A comment pin was clicked, or the comment tool clicked on a screen. */
  comment(at: { x: number; y: number }, existing: DrawComment | null, place: { screen: string; x: number; y: number } | null): void;
}

export type Drag =
  | { kind: "draw"; tool: DrawType; start: P; at: P; parent: DrawNode | null; as?: "slice" | "textpath" }
  | { kind: "pencil"; samples: P[]; parent: DrawNode | null }
  | { kind: "move"; id: string; start: P; moved: boolean; flow: boolean; from: { id: string; x: number; y: number }[]; others: Box[]; box: Box | null }
  | { kind: "box"; start: P; at: P; within: DrawNode | null; add: boolean; before: string[]; moved: boolean }
  | { kind: "anchor"; id: string; index: number; start: P; from: PenPoint }
  | { kind: "resize"; id: string; corner: string; start: P; box: { x: number; y: number; w: number; h: number } }
  | { kind: "pan"; start: P; view: P };
export interface P { x: number; y: number }

/** The animation keyframes, once per window: layers on the canvas move as they will in the product. */
function animSheet(): void {
  if (document.getElementById("dw-anim")) return;
  const st = document.createElement("style");
  st.id = "dw-anim";
  // Motions (domains/design/model/motion/motion.ts) stand still on the canvas until the timeline plays or scrubs them,
  // and play by time there even when the product plays them on scroll.
  st.textContent = `${ANIM_CSS}
.dw-canvas [data-dwm]{animation-timeline:auto!important}
.dw-canvas:not(.dw-playing):not(.dw-scrub) [data-dwm]{animation:none!important}
.dw-canvas.dw-scrub [data-dwm]{animation-play-state:paused!important;animation-delay:var(--dwm-t,0ms)!important}`;
  document.head.append(st);
}

/** The keyframes of the open design's motions; written again when they change. */
function motionKeyframes(doc: DrawDoc): void {
  let st = document.getElementById("dw-motions");
  if (!st) {
    st = document.createElement("style");
    st.id = "dw-motions";
    document.head.append(st);
  }
  const text = motionSheet(doc);
  if (st.textContent !== text) st.textContent = text;
}
animSheet();

export class DrawCanvas {
  readonly root = el("div", "dw-canvas");
  world = el("div", "dw-world");
  private overlay = el("div", "dw-overlay");
  doc: DrawDoc = emptyDoc();
  selected = "";
  tool: Tool = "select";
  view = { x: 60, y: 60, s: 0.6 };
  active = false;
  drag: Drag | null = null;
  past: string[] = [];
  private future: string[] = [];
  clip: DrawNode[] = [];
  space = false;
  editing = "";
  /** A component being edited: only it and its variants are on the canvas. */
  scope = "";
  /** Picked besides `selected`. */
  readonly extra = new Set<string>();
  touched = 0;
  private cullFrame = 0;
  private settleTimer = 0;
  /** The pen's path while it is drawn, and the frame it goes in. */
  pen: PenState | null = null;
  /** How much a pencil stroke is smoothed, 0..100 (domains/design/components/canvas/tools/pencil.ts). */
  pencilSmoothing = PENCIL_SMOOTHING;
  /** A vector whose anchors are being moved. */
  anchors = "";
  alt = false;
  /** An agent preparing the next screen: a skeleton where it will appear (domains/design/components/agent-chat/notice.ts prepSkeleton). */
  private prep: { text: string; color: string } | null = null;
  private prepTimer = 0;
  hoverId = "";
  guides: { x0: number; y0: number; x1: number; y1: number }[] = [];
  private readonly screens: ScreenLayer;
  private readonly turns: AgentTurns;
  private readonly marks: CanvasOverlay;
  /** The page on the canvas. */
  page = "Page 1";
  readonly sections: SectionLayer;
  private readonly mini: Minimap;
  readonly precision: Precision;

  constructor(readonly hooks: DrawHooks) {
    this.root.tabIndex = 0;
    this.sections = new SectionLayer({
      doc: () => this.doc,
      page: () => this.page,
      view: () => this.view,
      toWorld: (x, y) => this.toWorld(x, y),
      screens: () => this.doc.screens.filter((n) => pageOf(this.doc, n) === this.page),
      remember: () => this.remember(),
      commit: () => this.commit(),
      drawn: () => this.render(),
      toolDone: () => this.setTool("select"),
    });
    this.mini = new Minimap({
      screens: () => this.roots(),
      sections: () => (this.scope ? [] : (this.doc.sections ?? []).filter((x) => (x.page ?? this.doc.pages?.[0]) === this.page)),
      busy: () => this.turns.playing(),
      seen: () => {
        const r = this.root.getBoundingClientRect();
        return { x: -this.view.x / this.view.s, y: -this.view.y / this.view.s, w: r.width / this.view.s, h: r.height / this.view.s };
      },
      centerOn: (x, y) => {
        const r = this.root.getBoundingClientRect();
        this.view.x = r.width / 2 - x * this.view.s;
        this.view.y = r.height / 2 - y * this.view.s;
        this.touched = Date.now();
        this.place();
      },
    });
    this.root.append(this.sections.root, this.world, this.overlay, this.mini.root);
    this.screens = new ScreenLayer(this.world, {
      doc: () => this.doc,
      active: () => this.active,
      view: () => this.view,
      rect: () => this.root.getBoundingClientRect(),
      roots: () => this.roots(),
      keep: () => [...(this.selected ? [this.selected.split("/")[0]] : []), ...this.extra].map((id) => screenOf(this.doc, id)?.id ?? id),
      playing: () => this.turns.playing(),
      waiting: (id) => this.turns.isWaiting(id),
      build: (n, parent) => this.build(n, parent),
      drawn: () => this.paintOverlay(),
    });
    this.turns = new AgentTurns({
      draw: () => this.render(),
      glide: (id) => this.glideTo(id),
      element: (id) => this.world.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`),
      layer: this.root,
      overlay: () => {
        this.paintOverlay();
        this.hooks.agents();
      },
    });
    this.marks = new CanvasOverlay();
    this.precision = new Precision({
      root: this.root,
      view: () => this.view,
      doc: () => this.doc,
      page: () => this.page,
      firstPage: () => this.doc.pages?.[0] ?? "Page 1",
      layoutFrame: () => {
        const n = this.extra.size ? null : this.node();
        const box = n?.layout && n.type === "frame" ? this.box(n.id) : null;
        return n && box ? { n, box } : null;
      },
      selection: () => this.unionBox(this.all()),
      remember: () => this.remember(),
      render: () => this.render(),
      rebuild: () => {
        this.screens.reset();
        this.render();
      },
      commit: () => this.commit(),
    });
    this.root.addEventListener("pointerdown", (e) => pointerDown(this, e));
    window.addEventListener("pointermove", (e) => pointerMove(this, e));
    window.addEventListener("pointerup", () => pointerUp(this));
    this.root.addEventListener("dblclick", (e) => doubleClick(this, e));
    this.root.addEventListener("contextmenu", (e) => contextMenu(this, e));
    this.root.addEventListener("wheel", (e) => this.wheel(e), { passive: false });
    document.addEventListener("keydown", (e) => keyDown(this, e));
    document.addEventListener("keyup", (e) => {
      if (e.code === "Space") this.space = false;
      if (e.key === "Alt") {
        this.alt = false;
        this.paintOverlay();
      }
    });
    window.addEventListener("blur", () => (this.alt = false));
    this.root.addEventListener("pointermove", (e) => {
      if (this.drag) return;
      if (this.pen) {
        this.pen.hover = this.toWorld(e.clientX, e.clientY);
        return this.paintOverlay();
      }
      if (!this.alt) return;
      this.hoverId = this.under(e.clientX, e.clientY).node?.id ?? "";
      this.paintOverlay();
    });
  }

  set(doc: DrawDoc): void {
    this.doc = doc;
    this.selected = "";
    this.extra.clear();
    this.scope = "";
    this.page = doc.pages?.[0] ?? "Page 1";
    this.past = [];
    this.future = [];
    this.pen = null;
    this.anchors = "";
    this.screens.reset();
    this.turns.end();
    this.render();
    this.hooks.selection();
  }

  node(id = this.selected): DrawNode | null {
    if (!id) return null;
    if (isCell(id)) return variantNode(this.doc, id);
    return id.includes("/") ? innerNode(this.doc, id) : find(this.doc, id)?.node ?? null;
  }

  parentOf(id = this.selected): DrawNode | null {
    return id && !id.includes("/") ? find(this.doc, id)?.parent ?? null : null;
  }

  /** Show (or with null, take away) the skeleton of a screen being prepared; it also goes after `stay` ms. */
  preparing(p: { text: string; color: string } | null, stay = 0): void {
    this.prep = p;
    window.clearTimeout(this.prepTimer);
    if (p && stay) this.prepTimer = window.setTimeout(() => this.preparing(null), stay);
    this.paintOverlay();
  }

  /** The skeleton beside the last screen on this page, sized like it; centred on an empty page. */
  private prepMark(): HTMLElement | null {
    if (!this.prep || this.scope) return null;
    const box = prepSkeleton(this.prep.text, this.prep.color);
    const shown = this.roots();
    if (!shown.length) return box;
    const last = shown.reduce((a, b) => (b.x + b.w > a.x + a.w ? b : a));
    const s = this.view.s;
    Object.assign(box.style, { left: `${this.view.x + (last.x + last.w + 80) * s}px`, top: `${this.view.y + last.y * s}px`, transform: "none", alignItems: "flex-start" });
    const screen = box.firstElementChild as HTMLElement;
    Object.assign(screen.style, { width: `${last.w * s}px`, height: `${Math.min(last.h, 900) * s}px`, borderRadius: `${Math.max(6, 40 * s)}px` });
    return box;
  }

  /** What is on the canvas: the screens, or the component being edited with its variants. */
  roots(): DrawNode[] {
    const c = this.scope ? this.doc.components?.find((x) => x.id === this.scope) : undefined;
    if (!c) return this.doc.screens.filter((n) => pageOf(this.doc, n) === this.page);
    const boards = variantBoards(c);
    // With variants the first board is named after its values too.
    const first = boards.length ? combinations(c)[0] : null;
    return [first ? { ...c.root, name: variantProps(c).map((p) => first[p.name]).join(" · ") } : c.root, ...boards];
  }

  /** Agents at work, for the list. */
  working(): { name: string; color: string; screen: string; left: number }[] {
    return this.turns.working();
  }

  /** Another page on the canvas. */
  setPage(name: string): void {
    if (name === this.page) return;
    this.page = name;
    this.selected = "";
    this.extra.clear();
    this.sections.selected = "";
    this.screens.reset();
    this.render();
    this.fit();
    this.hooks.selection();
  }

  /** All that is selected. */
  all(): string[] {
    return this.selected ? [this.selected, ...this.extra] : [];
  }

  /** Written to every selected layer at once, read from the first: the inspector with several picked. */
  fan(): DrawNode | null {
    const first = this.node();
    if (!first) return null;
    const others = [...this.extra].map((id) => this.node(id)).filter((n): n is DrawNode => !!n);
    return new Proxy(first, {
      set(n, key, value) {
        Object.assign(n, { [key]: value });
        for (const o of others) Object.assign(o, { [key]: value });
        return true;
      },
      deleteProperty(n, key) {
        delete (n as unknown as Record<string, unknown>)[String(key)];
        for (const o of others) delete (o as unknown as Record<string, unknown>)[String(key)];
        return true;
      },
    });
  }

  /** Edit a component by itself; every screen using it follows. "" : back. */
  openComponent(id: string): void {
    this.scope = id;
    this.extra.clear();
    this.selected = this.roots()[0]?.id ?? "";
    this.world.classList.toggle("dw-scoped", !!id);
    this.screens.reset();
    this.render();
    this.fit();
    this.hooks.selection();
  }

  /** What an agent wrote: one undo step, shown being built. */
  applyAgent(a: Applied, label: string, color: string): void {
    this.remember();
    this.doc = a.doc;
    if (this.selected && !this.node()) {
      this.selected = "";
      this.extra.clear();
      this.hooks.selection();
    }
    this.turns.add(this.doc, a, label, color);
    this.render();
    this.hooks.changed(true);
    // What it shows may have changed under it (a field being typed in keeps its text).
    if (!this.selected) this.hooks.selection();
    this.turns.next();
  }

  /** The camera to one screen, unless the owner is using the canvas. */
  glideTo(id: string): void {
    const s = this.doc.screens.find((x) => x.id === id);
    if (!s || Date.now() - this.touched < CAMERA_FREE_MS) return;
    if (pageOf(this.doc, s) !== this.page) {
      this.page = pageOf(this.doc, s);
      this.screens.reset();
      this.hooks.selection();
    }
    this.world.classList.add("dw-glide");
    this.fitBox(s.x, s.y - 30, s.x + s.w, s.y + s.h);
    window.setTimeout(() => this.world.classList.remove("dw-glide"), 520);
  }

  setTool(t: Tool): void {
    this.tool = t;
    this.root.dataset.tool = t;
    this.hooks.tool();
  }

  // ---- history ----

  remember(): void {
    this.past.push(JSON.stringify(this.doc));
    let bytes = this.past.reduce((n, p) => n + p.length, 0);
    while (this.past.length > 1 && (this.past.length > HISTORY || bytes > HISTORY_BYTES)) bytes -= this.past.shift()!.length;
    this.future = [];
  }

  /** Play every animation on the canvas once, from the start, for `ms` (the Inspector's Preview). */
  previewMotion(ms: number): void {
    const root = this.root;
    if (root.classList.contains("dw-scrub")) return;
    window.clearTimeout(this.previewing);
    root.classList.remove("dw-playing");
    void root.offsetWidth;
    root.classList.add("dw-playing");
    this.previewing = window.setTimeout(() => root.classList.remove("dw-playing"), Math.min(15000, ms + 200));
  }
  private previewing = 0;

  /** Forget the last remember() when nothing changed after all (a click that did not drag). */
  dropRemembered(): void {
    this.past.pop();
  }

  undo(): void {
    const prev = this.past.pop();
    if (!prev) return;
    this.future.push(JSON.stringify(this.doc));
    this.doc = JSON.parse(prev);
    this.dropGone();
    this.commit();
  }

  redo(): void {
    const next = this.future.pop();
    if (!next) return;
    this.past.push(JSON.stringify(this.doc));
    this.doc = JSON.parse(next);
    this.dropGone();
    this.commit();
  }

  dropGone(): void {
    for (const id of [...this.extra]) if (!this.node(id)) this.extra.delete(id);
    if (!this.node()) this.selected = "";
  }

  commit(): void {
    this.render();
    this.hooks.changed(true);
    this.hooks.selection();
  }

  select(id: string, add = false): void {
    if (add && this.selected && id) {
      if (id === this.selected) {
        const [next] = this.extra;
        this.selected = next ?? "";
        if (next) this.extra.delete(next);
      } else if (this.extra.has(id)) this.extra.delete(id);
      else this.extra.add(id);
    } else {
      this.selected = id;
      this.extra.clear();
    }
    this.anchors = "";
    this.paintOverlay();
    this.hooks.selection();
    this.render();
  }

  // ---- several at once ----

  /** Exactly these selected, the first as the main one. */
  selectOnly(ids: string[]): void {
    this.selected = ids[0] ?? "";
    this.extra.clear();
    for (const id of ids.slice(1)) this.extra.add(id);
  }

  boxes(ids = this.all()): Box[] {
    return ids.flatMap((id) => {
      const b = this.box(id);
      return b ? [{ id, ...b }] : [];
    });
  }

  /** Those of the selection that can be placed by hand (not inside an auto layout). */
  free(): Box[] {
    return this.boxes().filter((b) => !b.id.includes("/") && (!this.parentOf(b.id)?.layout || !!this.node(b.id)?.absolute));
  }

  // ---- adding ----

  addScreen(name: string, w: number, h: number): void {
    this.remember();
    const right = this.roots().reduce((m, s) => Math.max(m, s.x + s.w), -80);
    const s = { ...screen(name, w, h, right + 80, 0), page: this.page };
    this.doc.screens.push(s);
    this.selected = s.id;
    this.commit();
    this.fit();
  }

  /** Puts `n` in `parent` (null: a new screen). */
  insert(n: DrawNode, parent: DrawNode | null): void {
    if (!parent) this.doc.screens.push(n);
    else (parent.children ??= []).push(n);
    this.selected = n.id;
    this.extra.clear();
  }

  remove(): void {
    const ids = this.all();
    if (!ids.length) return;
    this.remember();
    let parent = "";
    for (const id of ids) {
      if (id.includes("/")) {
        // A layer of a component cannot go from one instance: it is hidden there.
        const inner = this.node(id);
        if (inner) inner.hidden = true;
        continue;
      }
      const f = find(this.doc, id);
      if (!f || (this.scope && !f.parent)) continue;
      f.list.splice(f.list.indexOf(f.node), 1);
      parent = f.parent?.id ?? "";
    }
    if (ids.some((id) => !id.includes("/"))) {
      this.selected = parent;
      this.extra.clear();
    }
    this.commit();
  }

  paste(): void {
    if (!this.clip.length) return;
    const target = this.selected.includes("/") ? null : this.node();
    const parent = target?.type === "frame" ? target : this.parentOf();
    this.remember();
    const copies = this.clip.map((n) => ({ ...clone(n), x: n.x + 16, y: n.y + 16 }));
    for (const c of copies) this.insert(c, parent);
    for (const c of copies.slice(0, -1)) this.extra.add(c.id);
    this.commit();
  }

  copy(): void {
    this.clip = this.all().filter((id) => !id.includes("/")).map((id) => this.node(id)).filter((n): n is DrawNode => !!n).map(clone);
  }

  /** Shift+A: the selection into an auto-layout frame (a frame: turns on). */
  autoLayout(): void {
    const f = this.selected && !this.selected.includes("/") ? find(this.doc, this.selected) : null;
    if (!f) return;
    this.remember();
    if (f.node.type === "frame" && !f.node.layout) {
      f.node.layout = { dir: "column", gap: 12, pad: [16, 16, 16, 16], align: "start", justify: "start" };
    } else if (f.parent || f.node.type !== "frame") {
      const box = this.box(f.node.id);
      const wrap = shape("frame", f.node.x, f.node.y, (box?.w ?? f.node.w) + 32, (box?.h ?? f.node.h) + 32);
      Object.assign(wrap, { name: "Auto layout", fill: "transparent", sizeW: "hug", sizeH: "hug", layout: { dir: "row", gap: 12, pad: [16, 16, 16, 16], align: "center", justify: "start" } });
      f.list.splice(f.list.indexOf(f.node), 1, wrap);
      wrap.children = [f.node];
      this.selected = wrap.id;
    }
    this.commit();
  }

  // ---- view ----

  toWorld(cx: number, cy: number): P {
    const r = this.root.getBoundingClientRect();
    return { x: (cx - r.left - this.view.x) / this.view.s, y: (cy - r.top - this.view.y) / this.view.s };
  }

  zoomBy(f: number, cx?: number, cy?: number): void {
    this.touched = Date.now();
    const r = this.root.getBoundingClientRect();
    const px = cx ?? r.left + r.width / 2;
    const py = cy ?? r.top + r.height / 2;
    const w = this.toWorld(px, py);
    this.view.s = Math.min(4, Math.max(0.02, this.view.s * f));
    this.view.x = px - r.left - w.x * this.view.s;
    this.view.y = py - r.top - w.y * this.view.s;
    this.place();
    this.hooks.changed(false);
  }

  fit(): void {
    const s = this.roots();
    if (!s.length) return;
    // The brief sits left of the screens: in view too.
    const left = Math.min(...s.map((n) => n.x)) - (briefShown(this.doc) && !this.scope ? BRIEF_ROOM : 0);
    this.fitBox(left, Math.min(...s.map((n) => n.y)) - 30, Math.max(...s.map((n) => n.x + n.w)), Math.max(...s.map((n) => n.y + n.h)));
  }

  fitBox(x0: number, y0: number, x1: number, y1: number): void {
    const r = this.root.getBoundingClientRect();
    if (!r.width || !r.height) return;
    // Around the floating panels: the column on the right, the top row.
    const free = r.width - this.insetRight();
    const k = Math.min(2, Math.max(0.02, Math.min((free - 100) / (x1 - x0), (r.height - 150) / (y1 - y0))));
    this.view = { s: k, x: (free - (x1 - x0) * k) / 2 - x0 * k, y: (r.height + 30 - (y1 - y0) * k) / 2 - y0 * k };
    this.place();
    this.hooks.changed(false);
  }

  private insetRight(): number {
    const panel = this.root.closest(".dw-design")?.querySelector<HTMLElement>(":scope > .dpanel");
    return panel?.offsetWidth ? panel.offsetWidth + 20 : 0;
  }

  place(): void {
    this.sections.paint();
    this.world.style.transform = `translate(${this.view.x}px, ${this.view.y}px) scale(${this.view.s})`;
    this.world.style.setProperty("--s", String(this.view.s));
    this.paintOverlay();
    if (!this.cullFrame) this.cullFrame = window.requestAnimationFrame(() => {
      this.cullFrame = 0;
      this.screens.moved();
    });
    // Pictures wait until the canvas stops moving.
    window.clearTimeout(this.settleTimer);
    this.settleTimer = window.setTimeout(() => this.render(), 160);
  }

  private wheel(e: WheelEvent): void {
    e.preventDefault();
    this.touched = Date.now();
    if (e.ctrlKey || e.metaKey) return this.zoomBy(Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY);
    this.view.x -= e.shiftKey ? e.deltaY : e.deltaX;
    this.view.y -= e.shiftKey ? 0 : e.deltaY;
    this.place();
  }

  // ---- drawing ----

  render(): void {
    motionKeyframes(this.doc);
    this.sections.paint();
    this.screens.render();
  }

  /** One layer as DOM, instances expanded. */
  private build(n: DrawNode, parent: DrawNode | null): HTMLElement {
    const shown = n.type === "instance" ? expand(this.doc, n) : n;
    const d = el("div", `dw-n dw-${shown.type}${shown.slice ? " dw-slice" : ""}`);
    if (shown.slice) d.dataset.label = `${shown.name} · ${shown.slice.scale}x · ${shown.slice.format.toUpperCase()}`;
    d.dataset.id = shown.id;
    // Moving layers stand still on the canvas (a redraw after each edit restarted them) until the
    // timeline or a preview plays them.
    if (shown.motion || parent?.motion || shown.animate) d.dataset.dwm = "";
    const vars = !parent || shown.mode ? tokenVars(this.doc, shown.mode ?? this.doc.preview ?? "light") : {};
    d.setAttribute("style", styleText({ ...vars, ...css(shown, parent, this.doc) }));
    if (shown.type === "vector") d.innerHTML = shapeHtml(shown);
    else if (shown.type === "text" && shown.onPath) d.innerHTML = textHtml(shown);
    else if (shown.type === "text") {
      if (shown.runs?.length) {
        for (const r of shown.runs) {
          const part = el("span", "", r.text);
          part.setAttribute("style", styleText(runStyle(r)));
          d.append(part);
        }
      } else d.textContent = shown.text ?? "";
    } else {
      if (outlineOverlay(shown)) d.innerHTML = shapeHtml(shown);
      for (const c of shown.children ?? []) d.append(this.build(c, shown));
      if (shown.light) d.insertAdjacentHTML("beforeend", overHtml(shown));
    }
    const grid = this.precision.gridOf(shown);
    if (grid) d.append(grid);
    return d;
  }

  /** A node's box in canvas units (and relative to its screen). */
  box(id: string): { x: number; y: number; w: number; h: number } | null {
    const elm = this.world.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`);
    if (!elm) return null;
    const r = elm.getBoundingClientRect();
    const w = this.world.getBoundingClientRect();
    return { x: (r.left - w.left) / this.view.s, y: (r.top - w.top) / this.view.s, w: r.width / this.view.s, h: r.height / this.view.s };
  }

  paintOverlay(): void {
    const toScreen = (b: { x: number; y: number; w: number; h: number }) => ({ x: this.view.x + b.x * this.view.s, y: this.view.y + b.y * this.view.s, w: b.w * this.view.s, h: b.h * this.view.s });
    const n = this.node();
    const parts = this.marks.paint({
      view: this.view,
      toScreen,
      boxes: this.boxes(),
      single: this.extra.size ? null : n,
      resizable: !!n && !this.extra.size && !isCell(this.selected) && !(n.type === "text" && n.sizeW === "hug"),
      flow: this.extra.size ? null : (this.parentOf()?.layout ? this.box(this.parentOf()!.id) : null),
      guides: this.guides,
      marquee: this.drag?.kind === "box" && this.drag.moved ? this.drag : null,
      ghost: this.drag?.kind === "draw" ? this.drag : null,
      agents: this.turns.labels(),
      agentBox: (id) => this.box(id),
      alt: this.alt && this.selected ? this.measure() : [],
      pen: this.pen,
      pencil: this.drag?.kind === "pencil" ? this.drag.samples : null,
      variantFrame: this.scope && this.roots().length > 1 ? this.unionBox(this.roots().map((r) => r.id)) : null,
      anchors: this.anchors ? this.anchorMarks() : [],
      comments: this.scope ? [] : (this.doc.comments ?? []).flatMap((c, i) => {
        if (c.done) return [];
        const s = this.roots().find((x) => x.id === c.screen);
        return s ? [{ c, index: i + 1, x: s.x + c.x, y: s.y + c.y }] : [];
      }),
    });
    const empty = !this.scope && !this.roots().length && this.doc.screens.length
      ? elsewhereHint((this.doc.pages ?? []).filter((p) => p !== this.page).map((page) => ({ page, count: this.doc.screens.filter((x) => pageOf(this.doc, x) === page).length })), (page) => {
        this.setPage(page);
        requestAnimationFrame(() => this.fit());
      })
      : null;
    const prep = this.prepMark();
    this.overlay.replaceChildren(...referenceMarks(this), ...parts, ...(prep ? [prep] : empty ? [empty] : []));
    this.mini.paint();
    this.precision.paint();
  }

  private measure(): { x0: number; y0: number; x1: number; y1: number; value: number }[] {
    const a = this.box(this.selected);
    // Hovering nothing (or while dragging): the gaps to the edges of the screen it is on.
    const other = this.hoverId && this.hoverId !== this.selected ? this.hoverId : screenOf(this.doc, this.selected.split("/")[0])?.id ?? "";
    const b = other && other !== this.selected ? this.box(other) : null;
    return a && b ? distances({ id: "", ...a }, { id: "", ...b }) : [];
  }

  /** The anchors of the vector being edited, on the canvas. */
  private anchorMarks(): { index: number; x: number; y: number }[] {
    const n = this.node(this.anchors);
    const b = this.box(this.anchors);
    if (!n?.points || !b) return [];
    const [vw, vh] = n.vb ?? [n.w, n.h];
    return n.points.map((p, index) => ({ index, x: b.x + p.x * (b.w / (vw || 1)), y: b.y + p.y * (b.h / (vh || 1)) }));
  }

  // ---- pointer ----

  /** The deepest node under the point, and the frame a new shape goes in. */
  under(cx: number, cy: number): { node: DrawNode | null; frame: DrawNode | null } {
    const hits = document.elementsFromPoint(cx, cy).filter((e) => this.world.contains(e)) as HTMLElement[];
    // Inside an instance: the instance, unless one of its layers is selected already.
    const take = (id: string) => {
      if (!id.includes("/") || isCell(id)) return id;
      const top = id.split("/")[0];
      return this.selected.startsWith(`${top}/`) ? id : top;
    };
    const nodeEl = hits.find((e) => e.dataset.id);
    const node = nodeEl ? this.node(take(nodeEl.dataset.id!)) : null;
    const frameEl = hits.find((e) => e.dataset.id && !e.dataset.id.includes("/") && this.node(e.dataset.id)?.type === "frame");
    return { node, frame: frameEl ? this.node(frameEl.dataset.id!) : null };
  }


  /** Writing in place: the text node itself becomes editable. */
  editText(id: string): void {
    const elm = this.world.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`);
    const n = this.node(id);
    if (!elm || !n) return;
    this.editing = id;
    this.select(id);
    elm.contentEditable = "true";
    elm.classList.add("dw-editing");
    elm.focus();
    document.getSelection()?.selectAllChildren(elm);
    const done = (keep: boolean) => {
      elm.removeEventListener("blur", onBlur);
      elm.removeEventListener("keydown", onKey);
      this.editing = "";
      const text = elm.innerText.replace(/\n$/, "");
      const runs = richRuns(elm);
      const rich = runs.some((r) => r.bold || r.italic);
      if (keep && (text !== n.text || rich || n.runs)) {
        this.remember();
        n.text = text;
        n.runs = rich ? runs : undefined;
      }
      this.commit();
      this.root.focus();
    };
    const onBlur = () => done(true);
    const onKey = (ev: KeyboardEvent) => {
      ev.stopPropagation();
      if (ev.key === "Escape") done(false);
      else if (ev.key === "Enter" && (ev.ctrlKey || ev.metaKey)) elm.blur();
      // Part of the text: Ctrl+B / Ctrl+I.
      else if ((ev.ctrlKey || ev.metaKey) && (ev.key.toLowerCase() === "b" || ev.key.toLowerCase() === "i")) {
        ev.preventDefault();
        document.execCommand(ev.key.toLowerCase() === "b" ? "bold" : "italic");
      }
    };
    elm.addEventListener("blur", onBlur);
    elm.addEventListener("keydown", onKey);
  }


  unionBox(ids: string[]): Box | null {
    const list = this.boxes(ids);
    if (!list.length) return null;
    const x = Math.min(...list.map((b) => b.x));
    const y = Math.min(...list.map((b) => b.y));
    return { id: "", x, y, w: Math.max(...list.map((b) => b.x + b.w)) - x, h: Math.max(...list.map((b) => b.y + b.h)) - y };
  }

  /** The camera on one screen. */
  focus(id: string): void {
    const s = this.doc.screens.find((x) => x.id === id);
    if (!s) return;
    this.setPage(pageOf(this.doc, s));
    this.touched = Date.now();
    this.fitBox(s.x, s.y - 30, s.x + s.w, s.y + s.h);
  }

  /** The screen the selection is on (else the first). */
  currentScreen(): DrawNode | null {
    return (this.selected && screenOf(this.doc, this.selected.split("/")[0])) || this.roots()[0] || null;
  }
}
