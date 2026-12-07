// What a pointer and the keyboard do on the canvas: select (click,
// shift-click, a marquee), move (with what sits inside a group), resize,
// connect by dragging from a shape's side dot (or a table row's), pan, write
// on a shape, and the shortcuts.
import type { DiagNode } from "@shared/api/types";
import { GRID, GROUP_HEAD, height, inside, snap, TABLE_HEAD } from "../../../model/diagram";
import type { DiagramCanvas } from "../diagram-canvas";

export type Drag =
  | { kind: "move"; start: { x: number; y: number }; from: Map<string, { x: number; y: number }>; moved: boolean }
  | { kind: "resize"; id: string; corner: string; start: { x: number; y: number }; box: { x: number; y: number; w: number; h: number } }
  | { kind: "link"; from: string; row?: string; at: { x: number; y: number } }
  | { kind: "marquee"; start: { x: number; y: number }; at: { x: number; y: number }; add: boolean }
  | { kind: "pan"; start: { x: number; y: number }; view: { x: number; y: number } };

/** What is under the pointer: a line's start dot, a resize corner, a line, a shape (and a table row). */
function hit(c: DiagramCanvas, target: EventTarget | null): { node?: DiagNode; edge?: number; row?: string; port?: string; resize?: string } {
  const t = target as Element;
  const port = t.closest?.("[data-port]");
  if (port) return { port: port.getAttribute("data-port")!, row: port.getAttribute("data-row") ?? undefined };
  const resize = t.closest?.("[data-resize]")?.getAttribute("data-resize");
  if (resize) return { resize };
  const edge = t.closest?.("[data-edge]")?.getAttribute("data-edge");
  if (edge != null) return { edge: Number(edge) };
  const g = t.closest?.("[data-id]");
  if (!g) return {};
  const node = c.node(g.getAttribute("data-id")!);
  // A group is grabbed by its title or border, so shapes inside stay clickable.
  if (node?.shape === "group" && !t.closest(".dg-grip")) return {};
  return { node, row: t.closest("[data-row]")?.getAttribute("data-row") ?? undefined };
}

export function pointerDown(c: DiagramCanvas, e: PointerEvent): void {
  if (e.button === 1 || c.tool === "hand" || c.space) {
    c.drag = { kind: "pan", start: { x: e.clientX, y: e.clientY }, view: { ...c.view } };
    return;
  }
  if (e.button !== 0) return;
  c.root.focus();
  const at = c.toWorld(e.clientX, e.clientY);
  const h = hit(c, e.target);
  if (h.port) {
    c.drag = { kind: "link", from: h.port, row: h.row, at };
    return;
  }
  if (h.resize) {
    const n = c.selectedNodes()[0];
    if (!n) return;
    c.remember();
    c.drag = { kind: "resize", id: n.id, corner: h.resize, start: at, box: { x: n.x, y: n.y, w: n.w, h: n.h } };
    return;
  }
  if (h.edge !== undefined) {
    c.selected.clear();
    c.selectedEdge = h.edge;
    c.render();
    c.hooks.selection();
    return;
  }
  if (h.node) {
    if (e.shiftKey) {
      if (c.selected.has(h.node.id)) c.selected.delete(h.node.id);
      else c.selected.add(h.node.id);
    } else if (!c.selected.has(h.node.id)) c.selected = new Set([h.node.id]);
    c.selectedEdge = null;
    // What moves: the selection, and whatever sits inside a selected group.
    const moving = new Map<string, { x: number; y: number }>();
    for (const n of c.selectedNodes()) {
      moving.set(n.id, { x: n.x, y: n.y });
      if (n.shape === "group") for (const child of c.doc.nodes.filter((child) => inside(n, child))) moving.set(child.id, { x: child.x, y: child.y });
    }
    c.drag = { kind: "move", start: at, from: moving, moved: false };
    c.render();
    c.hooks.selection();
    return;
  }
  c.drag = { kind: "marquee", start: at, at, add: e.shiftKey };
  if (!e.shiftKey) {
    c.selected.clear();
    c.selectedEdge = null;
    c.hooks.selection();
  }
}

export function pointerMove(c: DiagramCanvas, e: PointerEvent): void {
  const d = c.drag;
  if (!d) return;
  if (d.kind === "pan") {
    c.view.x = d.view.x + e.clientX - d.start.x;
    c.view.y = d.view.y + e.clientY - d.start.y;
    return c.placeWorld();
  }
  const at = c.toWorld(e.clientX, e.clientY);
  if (d.kind === "move") {
    const dx = at.x - d.start.x;
    const dy = at.y - d.start.y;
    if (!d.moved && Math.hypot(dx, dy) < 3) return;
    if (!d.moved) c.remember();
    d.moved = true;
    for (const [id, p] of d.from) {
      const n = c.node(id)!;
      n.x = snap(p.x + dx, c.snapOn);
      n.y = snap(p.y + dy, c.snapOn);
    }
  } else if (d.kind === "resize") {
    const n = c.node(d.id)!;
    const dx = at.x - d.start.x;
    const dy = at.y - d.start.y;
    const b = d.box;
    const west = d.corner.includes("w");
    const north = d.corner.includes("n");
    const w = Math.max(40, snap(b.w + (west ? -dx : dx), c.snapOn));
    const h = Math.max(24, snap(b.h + (north ? -dy : dy), c.snapOn));
    n.w = w;
    if (n.shape !== "table") n.h = h;
    n.x = west ? b.x + b.w - w : b.x;
    if (n.shape !== "table") n.y = north ? b.y + b.h - h : b.y;
  } else {
    d.at = at;
  }
  c.render();
}

export function pointerUp(c: DiagramCanvas, e: PointerEvent): void {
  const d = c.drag;
  c.drag = null;
  if (!d) return;
  if (d.kind === "pan") return c.hooks.changed(false);
  if (d.kind === "move") {
    if (d.moved) c.commit();
    return;
  }
  if (d.kind === "resize") return c.commit();
  if (d.kind === "link") {
    const h = hit(c, document.elementFromPoint(e.clientX, e.clientY));
    const to = h.node ?? (h.port ? c.node(h.port) : undefined);
    if (to && to.id !== d.from && to.shape !== "group") {
      c.remember();
      const er = c.node(d.from)?.shape === "table" && to.shape === "table";
      c.doc.edges.push({ from: d.from, to: to.id, fromRow: d.row, toRow: er ? h.row : undefined, route: c.route, ...(er ? { start: "many", end: "one" } : {}) });
      c.selectedEdge = c.doc.edges.length - 1;
      c.selected.clear();
      return c.commit();
    }
    return c.render();
  }
  if (d.kind === "marquee") {
    const x0 = Math.min(d.start.x, d.at.x);
    const y0 = Math.min(d.start.y, d.at.y);
    const x1 = Math.max(d.start.x, d.at.x);
    const y1 = Math.max(d.start.y, d.at.y);
    if (x1 - x0 > 4 || y1 - y0 > 4) {
      for (const n of c.doc.nodes) if (n.x >= x0 && n.y >= y0 && n.x + n.w <= x1 && n.y + height(n) <= y1) c.selected.add(n.id);
    }
    c.render();
    c.hooks.selection();
  }
}

export function keyDown(c: DiagramCanvas, e: KeyboardEvent): void {
  if (!c.active || !c.editor.hidden) return;
  const target = e.target as HTMLElement;
  if (target.closest("input, textarea, select, [contenteditable]")) return;
  const mod = e.ctrlKey || e.metaKey;
  const k = e.key.toLowerCase();
  if (e.code === "Space") {
    c.space = true;
    e.preventDefault();
    return;
  }
  let done = true;
  if (mod && k === "z" && !e.shiftKey) c.undo();
  else if (mod && (k === "y" || (k === "z" && e.shiftKey))) c.redo();
  else if (mod && k === "c") c.copy();
  else if (mod && k === "v") c.paste();
  else if (mod && k === "d") {
    c.copy();
    c.paste();
  } else if (mod && k === "a") {
    c.selected = new Set(c.doc.nodes.map((n) => n.id));
    c.render();
    c.hooks.selection();
  } else if (k === "delete" || k === "backspace") c.remove();
  else if (k === "escape") {
    c.selected.clear();
    c.selectedEdge = null;
    c.render();
    c.hooks.selection();
  } else if ((k === "enter" || k === "f2") && c.selected.size === 1) editText(c, c.selectedNodes()[0]);
  else if (k.startsWith("arrow") && c.selected.size) {
    c.remember();
    const step = e.shiftKey ? GRID : 1;
    for (const n of c.selectedNodes()) {
      n.x += k === "arrowleft" ? -step : k === "arrowright" ? step : 0;
      n.y += k === "arrowup" ? -step : k === "arrowdown" ? step : 0;
    }
    c.commit();
  } else if (mod && (k === "=" || k === "+")) c.zoomBy(1.2);
  else if (mod && k === "-") c.zoomBy(1 / 1.2);
  else if (mod && k === "0") c.fit();
  else done = false;
  if (done) e.preventDefault();
}

/** Writing on a shape (a group's title, a table's name) in a box over it. */
export function editText(c: DiagramCanvas, n: DiagNode): void {
  const r = c.board.getBoundingClientRect();
  const box = c.root.getBoundingClientRect();
  const head = n.shape === "table" ? TABLE_HEAD : n.shape === "group" ? GROUP_HEAD : height(n);
  const s = c.view.s;
  const editor = c.editor;
  Object.assign(editor.style, {
    left: `${r.left - box.left + c.view.x + n.x * s}px`,
    top: `${r.top - box.top + c.view.y + n.y * s + Math.max(0, (head * s - 34) / 2)}px`,
    width: `${Math.max(120, n.w * s)}px`,
  });
  editor.hidden = false;
  editor.value = n.text;
  editor.focus();
  editor.select();
  const finish = (keep: boolean) => {
    editor.onblur = null;
    editor.onkeydown = null;
    editor.hidden = true;
    if (keep && editor.value !== n.text) {
      c.remember();
      n.text = editor.value;
      c.commit();
    }
    c.root.focus();
  };
  editor.onblur = () => finish(true);
  editor.onkeydown = (ev) => {
    if (ev.key === "Enter" && !ev.shiftKey) {
      ev.preventDefault();
      finish(true);
    } else if (ev.key === "Escape") finish(false);
  };
}

/** Double-click: write on the shape under the pointer, or (its index) the line. */
export function doubleClick(c: DiagramCanvas, e: MouseEvent): number | null {
  const h = hit(c, e.target);
  if (h.node) {
    editText(c, h.node);
    return null;
  }
  return h.edge ?? null;
}
