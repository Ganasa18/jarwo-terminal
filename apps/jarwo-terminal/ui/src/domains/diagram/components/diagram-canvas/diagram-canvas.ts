// The diagram's canvas: the document, its selection and history, the view
// (zoom, pan, fit), adding and removing, and the PNG an agent gets.
// Drawing: parts/render.ts; pointer and keyboard: parts/input.ts.
import type { DiagEdge, DiagNode, Diagram } from "@shared/api/types";
import { el } from "@shared/helpers/dom";
import { empty, GRID, height, newId, SHAPES, snap, type Kind, type Route } from "../../model/diagram";
import { doubleClick, editText, keyDown, pointerDown, pointerMove, pointerUp, type Drag } from "./parts/input";
import { drawLayer } from "./parts/render";
import { markerDefs, SVG, svg } from "./parts/svg";

const HISTORY = 100;
const MIME = "application/x-jarwo-shape";

interface CanvasHooks {
  /** The document changed; `commit` = worth saving. */
  changed(commit: boolean): void;
  /** What is selected changed (the properties panel follows). */
  selection(): void;
  /** A line was double-clicked: its label is written in the panel. */
  editEdge(index: number): void;
}

export class DiagramCanvas {
  readonly root = el("div", "gcanvas dg");
  doc: Diagram = empty();
  selected = new Set<string>();
  selectedEdge: number | null = null;
  tool: "select" | "hand" = "select";
  snapOn = true;
  route: Route = "orthogonal";
  view = { x: 40, y: 30, s: 1 };
  active = false;
  // Internal to the canvas component (parts/input.ts works on them).
  readonly board = svg("svg", { class: "gboard" });
  readonly editor = el("textarea", "gedit");
  drag: Drag | null = null;
  /** Space held: dragging pans. */
  space = false;
  private world = svg("g");
  private past: string[] = [];
  private future: string[] = [];
  private clip: Diagram | null = null;

  constructor(readonly hooks: CanvasHooks) {
    this.board.append(markerDefs(), this.world);
    this.editor.hidden = true;
    this.root.append(this.board, this.editor);
    this.root.tabIndex = 0;
    this.board.addEventListener("pointerdown", (e) => pointerDown(this, e));
    this.board.addEventListener("dblclick", (e) => {
      const edge = doubleClick(this, e);
      if (edge !== null) this.hooks.editEdge(edge);
    });
    window.addEventListener("pointermove", (e) => pointerMove(this, e));
    window.addEventListener("pointerup", (e) => pointerUp(this, e));
    this.root.addEventListener("wheel", (e) => this.wheel(e), { passive: false });
    this.root.addEventListener("dragover", (e) => {
      if (e.dataTransfer?.types.includes(MIME)) e.preventDefault();
    });
    this.root.addEventListener("drop", (e) => {
      const kind = e.dataTransfer?.getData(MIME) as Kind;
      if (!kind) return;
      e.preventDefault();
      this.add(kind, this.toWorld(e.clientX, e.clientY));
    });
    document.addEventListener("keydown", (e) => keyDown(this, e));
    document.addEventListener("keyup", (e) => {
      if (e.code === "Space") this.space = false;
    });
  }

  static dragShape(event: DragEvent, kind: Kind): void {
    event.dataTransfer?.setData(MIME, kind);
  }

  set(doc: Diagram): void {
    this.doc = doc;
    this.selected.clear();
    this.selectedEdge = null;
    this.past = [];
    this.future = [];
    this.render();
    this.hooks.selection();
  }

  // ---- history ----

  /** Before a change: what undo goes back to. */
  remember(): void {
    this.past.push(JSON.stringify(this.doc));
    if (this.past.length > HISTORY) this.past.shift();
    this.future = [];
  }

  undo(): void {
    const prev = this.past.pop();
    if (!prev) return;
    this.future.push(JSON.stringify(this.doc));
    this.doc = JSON.parse(prev);
    this.afterHistory();
  }

  redo(): void {
    const next = this.future.pop();
    if (!next) return;
    this.past.push(JSON.stringify(this.doc));
    this.doc = JSON.parse(next);
    this.afterHistory();
  }

  private afterHistory(): void {
    for (const id of [...this.selected]) if (!this.node(id)) this.selected.delete(id);
    this.selectedEdge = null;
    this.commit();
  }

  /** Redrawn and saved. */
  commit(): void {
    this.render();
    this.hooks.changed(true);
    this.hooks.selection();
  }

  node(id: string): DiagNode | undefined {
    return this.doc.nodes.find((n) => n.id === id);
  }

  selectedNodes(): DiagNode[] {
    return this.doc.nodes.filter((n) => this.selected.has(n.id));
  }

  // ---- adding and removing ----

  add(kind: Kind, at?: { x: number; y: number }): DiagNode {
    const spec = SHAPES.find((s) => s.kind === kind) ?? { w: 140, h: 56, label: "Grup" };
    const size = kind === "group" ? { w: 320, h: 220 } : { w: spec.w, h: spec.h };
    const centre = at ?? this.toWorld(this.root.getBoundingClientRect().left + this.root.clientWidth / 2, this.root.getBoundingClientRect().top + this.root.clientHeight / 2);
    this.remember();
    const n: DiagNode = { id: newId(), shape: kind, x: snap(centre.x - size.w / 2, this.snapOn), y: snap(centre.y - size.h / 2, this.snapOn), ...size, text: kind === "table" ? "tabel" : kind === "group" ? "Grup" : kind === "text" ? "Teks" : "" };
    if (kind === "table") n.rows = [{ id: newId("r"), name: "id", type: "integer", key: "pk" }, { id: newId("r"), name: "nama", type: "text" }];
    // Groups go under what they hold.
    if (kind === "group") this.doc.nodes.unshift(n);
    else this.doc.nodes.push(n);
    this.selected = new Set([n.id]);
    this.selectedEdge = null;
    this.commit();
    if (kind !== "table" && kind !== "group") window.setTimeout(() => this.editText(n), 0);
    return n;
  }

  addMany(nodes: DiagNode[], edges: DiagEdge[]): void {
    this.remember();
    this.doc.nodes.push(...nodes);
    this.doc.edges.push(...edges);
    this.selected = new Set(nodes.map((n) => n.id));
    this.commit();
    this.fit();
  }

  remove(): void {
    if (!this.selected.size && this.selectedEdge === null) return;
    this.remember();
    if (this.selected.size) {
      this.doc.nodes = this.doc.nodes.filter((n) => !this.selected.has(n.id));
      this.doc.edges = this.doc.edges.filter((e) => !this.selected.has(e.from) && !this.selected.has(e.to));
    } else if (this.selectedEdge !== null) this.doc.edges.splice(this.selectedEdge, 1);
    this.selected.clear();
    this.selectedEdge = null;
    this.commit();
  }

  copy(): void {
    const nodes = this.selectedNodes();
    if (!nodes.length) return;
    const ids = new Set(nodes.map((n) => n.id));
    this.clip = JSON.parse(JSON.stringify({ nodes, edges: this.doc.edges.filter((e) => ids.has(e.from) && ids.has(e.to)) }));
  }

  paste(): void {
    if (!this.clip) return;
    const map = new Map<string, string>();
    const nodes = this.clip.nodes.map((n) => {
      const id = newId();
      map.set(n.id, id);
      return { ...JSON.parse(JSON.stringify(n)), id, x: n.x + GRID * 2, y: n.y + GRID * 2 } as DiagNode;
    });
    const edges = this.clip.edges.map((e) => ({ ...e, from: map.get(e.from)!, to: map.get(e.to)! }));
    this.clip = { nodes, edges };
    this.addMany(JSON.parse(JSON.stringify(nodes)), JSON.parse(JSON.stringify(edges)));
  }

  /** Writing on a shape (a group's title, a table's name). */
  editText(n: DiagNode): void {
    editText(this, n);
  }

  // ---- view ----

  toWorld(cx: number, cy: number): { x: number; y: number } {
    const r = this.board.getBoundingClientRect();
    return { x: (cx - r.left - this.view.x) / this.view.s, y: (cy - r.top - this.view.y) / this.view.s };
  }

  zoomBy(f: number, cx?: number, cy?: number): void {
    const r = this.board.getBoundingClientRect();
    const px = cx ?? r.left + r.width / 2;
    const py = cy ?? r.top + r.height / 2;
    const w = this.toWorld(px, py);
    this.view.s = Math.min(4, Math.max(0.2, this.view.s * f));
    this.view.x = px - r.left - w.x * this.view.s;
    this.view.y = py - r.top - w.y * this.view.s;
    this.placeWorld();
    this.hooks.changed(false);
  }

  /** Everything in view. */
  fit(): void {
    const nodes = this.doc.nodes;
    const r = this.board.getBoundingClientRect();
    if (!nodes.length || !r.width) {
      this.view = { x: 40, y: 30, s: 1 };
      return this.placeWorld();
    }
    const x0 = Math.min(...nodes.map((n) => n.x));
    const y0 = Math.min(...nodes.map((n) => n.y));
    const x1 = Math.max(...nodes.map((n) => n.x + n.w));
    const y1 = Math.max(...nodes.map((n) => n.y + height(n)));
    const s = Math.min(1.5, Math.max(0.2, Math.min((r.width - 80) / (x1 - x0 || 1), (r.height - 80) / (y1 - y0 || 1))));
    this.view = { s, x: (r.width - (x1 - x0) * s) / 2 - x0 * s, y: (r.height - (y1 - y0) * s) / 2 - y0 * s };
    this.placeWorld();
    this.hooks.changed(false);
  }

  placeWorld(): void {
    this.world.setAttribute("transform", `translate(${this.view.x} ${this.view.y}) scale(${this.view.s})`);
    this.root.style.backgroundSize = `${GRID * this.view.s}px ${GRID * this.view.s}px`;
    this.root.style.backgroundPosition = `${this.view.x}px ${this.view.y}px`;
  }

  private wheel(e: WheelEvent): void {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) this.zoomBy(Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY);
    else {
      this.view.x -= e.shiftKey ? e.deltaY : e.deltaX;
      this.view.y -= e.shiftKey ? 0 : e.deltaY;
      this.placeWorld();
    }
  }

  // ---- drawing ----

  render(): void {
    const css = getComputedStyle(this.root);
    const d = this.drag;
    this.world.replaceChildren(drawLayer({
      doc: this.doc,
      selected: this.selected,
      selectedEdge: this.selectedEdge,
      link: d?.kind === "link" ? d : undefined,
      marquee: d?.kind === "marquee" ? d : undefined,
      ink: css.getPropertyValue("--text").trim() || "#d6d6de",
      dim: css.getPropertyValue("--text-muted").trim() || "#7c7c88",
    }));
    this.placeWorld();
  }

  /** The drawing as a PNG (base64), without the selection: what is on screen. */
  async png(): Promise<string> {
    const nodes = this.doc.nodes;
    if (!nodes.length) return "";
    const pad = 24;
    const x0 = Math.min(...nodes.map((n) => n.x)) - pad;
    const y0 = Math.min(...nodes.map((n) => n.y)) - pad;
    const x1 = Math.max(...nodes.map((n) => n.x + n.w)) + pad;
    const y1 = Math.max(...nodes.map((n) => n.y + height(n))) + pad;
    const keepSel = new Set(this.selected);
    const keepEdge = this.selectedEdge;
    this.selected.clear();
    this.selectedEdge = null;
    this.render();
    const copy = this.board.cloneNode(true) as SVGSVGElement;
    this.selected = keepSel;
    this.selectedEdge = keepEdge;
    this.render();
    copy.setAttribute("xmlns", SVG);
    copy.setAttribute("width", String(x1 - x0));
    copy.setAttribute("height", String(y1 - y0));
    copy.setAttribute("viewBox", `${x0} ${y0} ${x1 - x0} ${y1 - y0}`);
    copy.querySelector("g")?.removeAttribute("transform");
    const back = svg("rect", { x: x0, y: y0, width: x1 - x0, height: y1 - y0, fill: "#0b0b0e" });
    copy.insertBefore(back, copy.firstChild!.nextSibling);
    // A data: URL: the window's CSP allows images from 'self' and data: only.
    const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`;
    const img = new Image();
    await new Promise((ok, fail) => {
      img.onload = ok;
      img.onerror = fail;
      img.src = url;
    });
    const scale = Math.min(2, 2400 / Math.max(x1 - x0, y1 - y0));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round((x1 - x0) * scale);
    canvas.height = Math.round((y1 - y0) * scale);
    const ctx = canvas.getContext("2d")!;
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0);
    return canvas.toDataURL("image/png").split(",")[1];
  }
}
