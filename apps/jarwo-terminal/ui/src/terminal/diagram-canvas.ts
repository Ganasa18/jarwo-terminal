// The diagram's canvas: draws the document as SVG and does what a pointer
// and the keyboard do to it — select (click, shift-click, a marquee), move
// (with what sits inside a group), resize, connect by dragging from a
// shape's side dot (or a table row's), write on a shape, zoom, pan, undo,
// copy and paste. Colours are written onto the SVG itself, so the same
// drawing becomes the PNG an agent gets.
import { edgePath, empty, GROUP_HEAD, GRID, height, inside, newId, shapePath, SHAPES, snap, TABLE_HEAD, TABLE_ROW, type Arrow, type Kind, type Route } from "./diagram-model";
import { el } from "./dom";
import type { DiagEdge, DiagNode, Diagram } from "./model";

const SVG = "http://www.w3.org/2000/svg";
const HISTORY = 100;
const MIME = "application/x-jarwo-shape";

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

export interface CanvasHooks {
  /** The document changed; `commit` = worth saving. */
  changed(commit: boolean): void;
  /** What is selected changed (the properties panel follows). */
  selection(): void;
  /** A line was double-clicked: its label is written in the panel. */
  editEdge(index: number): void;
}

type Drag =
  | { kind: "move"; start: { x: number; y: number }; from: Map<string, { x: number; y: number }>; moved: boolean }
  | { kind: "resize"; id: string; corner: string; start: { x: number; y: number }; box: { x: number; y: number; w: number; h: number } }
  | { kind: "link"; from: string; row?: string; at: { x: number; y: number } }
  | { kind: "marquee"; start: { x: number; y: number }; at: { x: number; y: number }; add: boolean }
  | { kind: "pan"; start: { x: number; y: number }; view: { x: number; y: number } };

export class DiagramCanvas {
  readonly root = el("div", "gcanvas dg");
  private board = svg("svg", { class: "gboard" });
  private world = svg("g");
  private editor = el("textarea", "gedit");
  doc: Diagram = empty();
  selected = new Set<string>();
  selectedEdge: number | null = null;
  tool: "select" | "hand" = "select";
  snapOn = true;
  route: Route = "orthogonal";
  view = { x: 40, y: 30, s: 1 };
  private drag: Drag | null = null;
  private past: string[] = [];
  private future: string[] = [];
  private clip: Diagram | null = null;
  private space = false;
  active = false;

  constructor(private hooks: CanvasHooks) {
    const defs = svg("defs");
    for (const [id, d, filled] of [
      ["arrow", "M0 0L10 5L0 10z", true],
      ["open", "M0 0L10 5L0 10", false],
      ["diamond", "M0 5L5 0L10 5L5 10z", true],
      ["dot", "M5 1.5a3.5 3.5 0 1 0 .01 0z", true],
      ["one", "M6 0V10M9 0V10", false],
      ["many", "M10 5L0 0M10 5L0 10M10 5H0M3 0V10", false],
    ] as const) {
      const m = svg("marker", { id: `dg-${id}`, viewBox: "-1 -1 12 12", refX: id === "one" || id === "many" ? 10 : 9, refY: 5, markerWidth: id === "one" || id === "many" ? 14 : 9, markerHeight: id === "one" || id === "many" ? 14 : 9, orient: "auto-start-reverse", markerUnits: "userSpaceOnUse" });
      m.append(svg("path", { d, fill: filled ? "context-stroke" : "none", stroke: "context-stroke", "stroke-width": 1.4 }));
      defs.append(m);
    }
    this.board.append(defs, this.world);
    this.editor.hidden = true;
    this.root.append(this.board, this.editor);
    this.root.tabIndex = 0;
    this.board.addEventListener("pointerdown", (e) => this.down(e));
    this.board.addEventListener("dblclick", (e) => {
      const edge = this.dblclick(e);
      if (edge !== null) this.hooks.editEdge(Number(edge));
    });
    window.addEventListener("pointermove", (e) => this.move(e));
    window.addEventListener("pointerup", (e) => this.up(e));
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
    document.addEventListener("keydown", (e) => this.key(e));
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

  // ---- adding ----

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

  private copy(): void {
    const nodes = this.selectedNodes();
    if (!nodes.length) return;
    const ids = new Set(nodes.map((n) => n.id));
    this.clip = JSON.parse(JSON.stringify({ nodes, edges: this.doc.edges.filter((e) => ids.has(e.from) && ids.has(e.to)) }));
  }

  private paste(): void {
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

  private placeWorld(): void {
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
    const ink = css.getPropertyValue("--text").trim() || "#d6d6de";
    const dim = css.getPropertyValue("--text-muted").trim() || "#7c7c88";
    const accent = "#3d8bfd";
    const layer = svg("g");
    const byId = new Map(this.doc.nodes.map((n) => [n.id, n]));
    // Groups first (under), then lines, then shapes on top.
    for (const n of this.doc.nodes.filter((x) => x.shape === "group")) layer.append(this.group(n, accent));
    this.doc.edges.forEach((e, i) => {
      const a = byId.get(e.from);
      const b = byId.get(e.to);
      if (a && b) layer.append(this.edge(e, i, a, b, dim));
    });
    for (const n of this.doc.nodes.filter((x) => x.shape !== "group")) layer.append(n.shape === "table" ? this.table(n, ink, dim, accent) : this.shape(n, ink, accent));
    const one = this.selected.size === 1 ? byId.get([...this.selected][0]) : undefined;
    if (one) layer.append(this.handles(one, accent));
    if (this.drag?.kind === "link") {
      const from = byId.get(this.drag.from)!;
      const f = { x: from.x + from.w / 2, y: from.y + height(from) / 2 };
      layer.append(svg("line", { x1: f.x, y1: f.y, x2: this.drag.at.x, y2: this.drag.at.y, stroke: accent, "stroke-width": 1.6, "stroke-dasharray": "5 4" }));
    }
    if (this.drag?.kind === "marquee") {
      const m = this.drag;
      layer.append(svg("rect", { x: Math.min(m.start.x, m.at.x), y: Math.min(m.start.y, m.at.y), width: Math.abs(m.at.x - m.start.x), height: Math.abs(m.at.y - m.start.y), fill: "rgb(61 139 253 / 0.08)", stroke: accent, "stroke-dasharray": "4 3" }));
    }
    this.world.replaceChildren(layer);
    this.placeWorld();
  }

  private label(text: string, x: number, y: number, ink: string, size = 12.5, weight = 400, anchor = "middle"): SVGTextElement {
    const t = svg("text", { x, y, fill: ink, "font-size": size, "font-weight": weight, "text-anchor": anchor, "dominant-baseline": "middle", "font-family": "Segoe UI, system-ui, sans-serif" });
    const lines = text.split("\n");
    if (lines.length === 1) t.textContent = text;
    else lines.forEach((line, i) => {
      const span = svg("tspan", { x, dy: i === 0 ? `${-(lines.length - 1) * 0.6}em` : "1.2em" });
      span.textContent = line;
      t.append(span);
    });
    return t;
  }

  private shape(n: DiagNode, ink: string, accent: string): SVGGElement {
    const g = svg("g", { transform: `translate(${n.x} ${n.y})`, "data-id": n.id, class: "dg-node" });
    const on = this.selected.has(n.id);
    if (n.shape !== "text") g.append(svg("path", { d: shapePath(n.shape, n.w, n.h), fill: n.fill ?? "#1c1c22", stroke: on ? accent : n.stroke ?? "#8a8c96", "stroke-width": on ? 2 : 1.3 }));
    else g.append(svg("rect", { width: n.w, height: n.h, fill: "transparent", stroke: on ? accent : "none", "stroke-dasharray": "3 3" }));
    g.append(this.label(n.text, n.w / 2, n.h / 2, ink));
    if (n.note) g.append(svg("circle", { cx: n.w - 6, cy: 6, r: 3.5, fill: "#d9a54a" }));
    return g;
  }

  private group(n: DiagNode, accent: string): SVGGElement {
    const g = svg("g", { transform: `translate(${n.x} ${n.y})`, "data-id": n.id, class: "dg-node dg-group" });
    const on = this.selected.has(n.id);
    g.append(svg("rect", { width: n.w, height: n.h, rx: 8, fill: n.fill ?? "rgb(127 183 224 / 0.04)", stroke: on ? accent : n.stroke ?? "rgb(127 183 224 / 0.45)", "stroke-dasharray": "5 4", "stroke-width": on ? 2 : 1.2 }));
    g.append(svg("rect", { width: n.w, height: GROUP_HEAD, fill: "transparent", class: "dg-grip" }));
    g.append(this.label(n.text, 12, GROUP_HEAD / 2 + 1, n.stroke ?? "#7fb7e0", 12, 600, "start"));
    return g;
  }

  private table(n: DiagNode, ink: string, dim: string, accent: string): SVGGElement {
    const g = svg("g", { transform: `translate(${n.x} ${n.y})`, "data-id": n.id, class: "dg-node dg-table" });
    const on = this.selected.has(n.id);
    const h = height(n);
    g.append(svg("rect", { width: n.w, height: h, rx: 6, fill: n.fill ?? "#16181d", stroke: on ? accent : n.stroke ?? "#6e8aa8", "stroke-width": on ? 2 : 1.2 }));
    g.append(svg("path", { d: `M6 0H${n.w - 6}A6 6 0 0 1 ${n.w} 6V${TABLE_HEAD}H0V6A6 6 0 0 1 6 0Z`, fill: "#20303a" }));
    g.append(this.label(n.text, 12, TABLE_HEAD / 2, ink, 12, 700, "start"));
    (n.rows ?? []).forEach((r, i) => {
      const y = TABLE_HEAD + i * TABLE_ROW;
      if (i) g.append(svg("line", { x1: 0, x2: n.w, y1: y, y2: y, stroke: "rgb(255 255 255 / 0.05)" }));
      const key = r.key?.includes("pk") ? "PK" : r.key === "fk" ? "FK" : "";
      if (key) g.append(this.label(key, 12, y + TABLE_ROW / 2, key === "PK" ? "#d9a54a" : "#7fb7e0", 9.5, 700, "start"));
      g.append(this.label(r.name, 36, y + TABLE_ROW / 2, ink, 12, 400, "start"));
      g.append(this.label(r.type ?? "", n.w - 10, y + TABLE_ROW / 2, dim, 11, 400, "end"));
      g.append(svg("rect", { x: 0, y, width: n.w, height: TABLE_ROW, fill: "transparent", "data-row": r.id, class: "dg-row" }));
    });
    return g;
  }

  private edge(e: DiagEdge, i: number, a: DiagNode, b: DiagNode, dim: string): SVGGElement {
    const { d, mid } = edgePath(e, a, b);
    const on = this.selectedEdge === i;
    const colour = on ? "#3d8bfd" : e.color ?? "#8a8c96";
    const g = svg("g", { "data-edge": i, class: "dg-edge" });
    g.append(svg("path", { d, fill: "none", stroke: "transparent", "stroke-width": 12 }));
    const line = svg("path", { d, fill: "none", stroke: colour, "stroke-width": on ? 2 : 1.4 });
    if (e.dashed) line.setAttribute("stroke-dasharray", "6 4");
    const marker = (m?: Arrow) => (m && m !== "none" ? `url(#dg-${m})` : "");
    if (marker(e.start ?? "none")) line.setAttribute("marker-start", marker(e.start));
    if (marker(e.end ?? "arrow")) line.setAttribute("marker-end", marker(e.end ?? "arrow"));
    g.append(line);
    if (e.label) {
      const w = e.label.length * 6.4 + 10;
      g.append(svg("rect", { x: mid.x - w / 2, y: mid.y - 9, width: w, height: 18, rx: 4, fill: "#0b0b0e" }));
      g.append(this.label(e.label, mid.x, mid.y, dim));
    }
    return g;
  }

  private handles(n: DiagNode, accent: string): SVGGElement {
    const g = svg("g");
    const h = height(n);
    const corners: [string, number, number][] = [["nw", n.x, n.y], ["ne", n.x + n.w, n.y], ["sw", n.x, n.y + h], ["se", n.x + n.w, n.y + h]];
    for (const [c, x, y] of corners) g.append(svg("rect", { x: x - 4, y: y - 4, width: 8, height: 8, fill: "#fff", stroke: accent, "stroke-width": 1.5, "data-resize": c, class: `dg-h dg-${c}` }));
    if (n.shape === "group") return g;
    // Where a line starts: the four sides, or each column of a table.
    const ports: [number, number, string?][] = n.shape === "table"
      ? (n.rows ?? []).flatMap((r, i) => [[n.x + n.w, n.y + TABLE_HEAD + i * TABLE_ROW + TABLE_ROW / 2, r.id], [n.x, n.y + TABLE_HEAD + i * TABLE_ROW + TABLE_ROW / 2, r.id]] as [number, number, string][])
      : [[n.x + n.w / 2, n.y - 12], [n.x + n.w + 12, n.y + h / 2], [n.x + n.w / 2, n.y + h + 12], [n.x - 12, n.y + h / 2]];
    for (const [x, y, row] of ports) {
      const dot = svg("circle", { cx: x, cy: y, r: n.shape === "table" ? 4 : 5, fill: "#0b0b0e", stroke: accent, "stroke-width": 1.5, "data-port": n.id, class: "dg-port" });
      if (row) dot.setAttribute("data-row", row);
      g.append(dot);
    }
    return g;
  }

  // ---- pointer ----

  private hit(target: EventTarget | null): { node?: DiagNode; edge?: number; row?: string; port?: string; resize?: string } {
    const t = target as Element;
    const port = t.closest?.("[data-port]");
    if (port) return { port: port.getAttribute("data-port")!, row: port.getAttribute("data-row") ?? undefined };
    const resize = t.closest?.("[data-resize]")?.getAttribute("data-resize");
    if (resize) return { resize };
    const edge = t.closest?.("[data-edge]")?.getAttribute("data-edge");
    if (edge != null) return { edge: Number(edge) };
    const g = t.closest?.("[data-id]");
    if (!g) return {};
    const node = this.node(g.getAttribute("data-id")!);
    // A group is grabbed by its title or border, so shapes inside stay clickable.
    if (node?.shape === "group" && !t.closest(".dg-grip")) return {};
    return { node, row: t.closest("[data-row]")?.getAttribute("data-row") ?? undefined };
  }

  private down(e: PointerEvent): void {
    if (e.button === 1 || this.tool === "hand" || this.space) {
      this.drag = { kind: "pan", start: { x: e.clientX, y: e.clientY }, view: { ...this.view } };
      return;
    }
    if (e.button !== 0) return;
    this.root.focus();
    const at = this.toWorld(e.clientX, e.clientY);
    const h = this.hit(e.target);
    if (h.port) {
      this.drag = { kind: "link", from: h.port, row: h.row, at };
      return;
    }
    if (h.resize) {
      const n = this.selectedNodes()[0];
      if (!n) return;
      this.remember();
      this.drag = { kind: "resize", id: n.id, corner: h.resize, start: at, box: { x: n.x, y: n.y, w: n.w, h: n.h } };
      return;
    }
    if (h.edge !== undefined) {
      this.selected.clear();
      this.selectedEdge = h.edge;
      this.render();
      this.hooks.selection();
      return;
    }
    if (h.node) {
      if (e.shiftKey) {
        if (this.selected.has(h.node.id)) this.selected.delete(h.node.id);
        else this.selected.add(h.node.id);
      } else if (!this.selected.has(h.node.id)) this.selected = new Set([h.node.id]);
      this.selectedEdge = null;
      // What moves: the selection, and whatever sits inside a selected group.
      const moving = new Map<string, { x: number; y: number }>();
      for (const n of this.selectedNodes()) {
        moving.set(n.id, { x: n.x, y: n.y });
        if (n.shape === "group") for (const c of this.doc.nodes.filter((c) => inside(n, c))) moving.set(c.id, { x: c.x, y: c.y });
      }
      this.drag = { kind: "move", start: at, from: moving, moved: false };
      this.render();
      this.hooks.selection();
      return;
    }
    this.drag = { kind: "marquee", start: at, at, add: e.shiftKey };
    if (!e.shiftKey) {
      this.selected.clear();
      this.selectedEdge = null;
      this.hooks.selection();
    }
  }

  private move(e: PointerEvent): void {
    const d = this.drag;
    if (!d) return;
    if (d.kind === "pan") {
      this.view.x = d.view.x + e.clientX - d.start.x;
      this.view.y = d.view.y + e.clientY - d.start.y;
      return this.placeWorld();
    }
    const at = this.toWorld(e.clientX, e.clientY);
    if (d.kind === "move") {
      const dx = at.x - d.start.x;
      const dy = at.y - d.start.y;
      if (!d.moved && Math.hypot(dx, dy) < 3) return;
      if (!d.moved) this.remember();
      d.moved = true;
      for (const [id, p] of d.from) {
        const n = this.node(id)!;
        n.x = snap(p.x + dx, this.snapOn);
        n.y = snap(p.y + dy, this.snapOn);
      }
    } else if (d.kind === "resize") {
      const n = this.node(d.id)!;
      const dx = at.x - d.start.x;
      const dy = at.y - d.start.y;
      const b = d.box;
      const west = d.corner.includes("w");
      const north = d.corner.includes("n");
      const w = Math.max(40, snap(b.w + (west ? -dx : dx), this.snapOn));
      const h = Math.max(24, snap(b.h + (north ? -dy : dy), this.snapOn));
      n.w = w;
      if (n.shape !== "table") n.h = h;
      n.x = west ? b.x + b.w - w : b.x;
      if (n.shape !== "table") n.y = north ? b.y + b.h - h : b.y;
    } else {
      d.at = at;
    }
    this.render();
  }

  private up(e: PointerEvent): void {
    const d = this.drag;
    this.drag = null;
    if (!d) return;
    if (d.kind === "pan") return this.hooks.changed(false);
    if (d.kind === "move") {
      if (d.moved) this.commit();
      return;
    }
    if (d.kind === "resize") return this.commit();
    if (d.kind === "link") {
      const h = this.hit(document.elementFromPoint(e.clientX, e.clientY));
      const to = h.node ?? (h.port ? this.node(h.port) : undefined);
      if (to && to.id !== d.from && to.shape !== "group") {
        this.remember();
        const fromTable = this.node(d.from)?.shape === "table";
        const er = fromTable && to.shape === "table";
        this.doc.edges.push({ from: d.from, to: to.id, fromRow: d.row, toRow: er ? h.row : undefined, route: this.route, ...(er ? { start: "many", end: "one" } : {}) });
        this.selectedEdge = this.doc.edges.length - 1;
        this.selected.clear();
        return this.commit();
      }
      return this.render();
    }
    if (d.kind === "marquee") {
      const x0 = Math.min(d.start.x, d.at.x);
      const y0 = Math.min(d.start.y, d.at.y);
      const x1 = Math.max(d.start.x, d.at.x);
      const y1 = Math.max(d.start.y, d.at.y);
      if (x1 - x0 > 4 || y1 - y0 > 4) {
        for (const n of this.doc.nodes) if (n.x >= x0 && n.y >= y0 && n.x + n.w <= x1 && n.y + height(n) <= y1) this.selected.add(n.id);
      }
      this.render();
      this.hooks.selection();
    }
  }

  // ---- keyboard ----

  private key(e: KeyboardEvent): void {
    if (!this.active || !this.editor.hidden) return;
    const target = e.target as HTMLElement;
    if (target.closest("input, textarea, select, [contenteditable]")) return;
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (e.code === "Space") {
      this.space = true;
      e.preventDefault();
      return;
    }
    let done = true;
    if (mod && k === "z" && !e.shiftKey) this.undo();
    else if (mod && (k === "y" || (k === "z" && e.shiftKey))) this.redo();
    else if (mod && k === "c") this.copy();
    else if (mod && k === "v") this.paste();
    else if (mod && k === "d") {
      this.copy();
      this.paste();
    } else if (mod && k === "a") {
      this.selected = new Set(this.doc.nodes.map((n) => n.id));
      this.render();
      this.hooks.selection();
    } else if (k === "delete" || k === "backspace") this.remove();
    else if (k === "escape") {
      this.selected.clear();
      this.selectedEdge = null;
      this.render();
      this.hooks.selection();
    } else if ((k === "enter" || k === "f2") && this.selected.size === 1) this.editText(this.selectedNodes()[0]);
    else if (k.startsWith("arrow") && this.selected.size) {
      this.remember();
      const step = e.shiftKey ? GRID : 1;
      for (const n of this.selectedNodes()) {
        n.x += k === "arrowleft" ? -step : k === "arrowright" ? step : 0;
        n.y += k === "arrowup" ? -step : k === "arrowdown" ? step : 0;
      }
      this.commit();
    } else if (mod && (k === "=" || k === "+")) this.zoomBy(1.2);
    else if (mod && k === "-") this.zoomBy(1 / 1.2);
    else if (mod && k === "0") this.fit();
    else done = false;
    if (done) e.preventDefault();
  }

  /** Writing on a shape (a group's title, a table's name). */
  editText(n: DiagNode): void {
    const r = this.board.getBoundingClientRect();
    const box = this.root.getBoundingClientRect();
    const head = n.shape === "table" ? TABLE_HEAD : n.shape === "group" ? GROUP_HEAD : height(n);
    const s = this.view.s;
    Object.assign(this.editor.style, {
      left: `${r.left - box.left + this.view.x + n.x * s}px`,
      top: `${r.top - box.top + this.view.y + n.y * s + Math.max(0, (head * s - 34) / 2)}px`,
      width: `${Math.max(120, n.w * s)}px`,
    });
    this.editor.hidden = false;
    this.editor.value = n.text;
    this.editor.focus();
    this.editor.select();
    const finish = (keep: boolean) => {
      this.editor.onblur = null;
      this.editor.onkeydown = null;
      this.editor.hidden = true;
      if (keep && this.editor.value !== n.text) {
        this.remember();
        n.text = this.editor.value;
        this.commit();
      }
      this.root.focus();
    };
    this.editor.onblur = () => finish(true);
    this.editor.onkeydown = (ev) => {
      if (ev.key === "Enter" && !ev.shiftKey) {
        ev.preventDefault();
        finish(true);
      } else if (ev.key === "Escape") finish(false);
    };
  }

  /** Double-click: write on the shape or the line under the pointer. */
  dblclick(e: MouseEvent): string | null {
    const h = this.hit(e.target);
    if (h.node) {
      this.editText(h.node);
      return null;
    }
    if (h.edge !== undefined) return String(h.edge);
    return null;
  }

  /** The drawing as a PNG (base64), white-free: what is on screen. */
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
    {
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
}
