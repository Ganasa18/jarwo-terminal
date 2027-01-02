// What the pointer does on the Kanvas: draw with a tool, select (a box picks
// several), move with snap lines, resize, reorder inside an auto layout, move a
// vector's anchors, pan. Split from domains/design/components/canvas/canvas.ts; it works on the canvas's state.
import { snapBox } from "../../../model/arrange";
import type { DrawCanvas, Drag } from "../canvas";
import { find, resizeLayer, screen, shape, type DrawType } from "../../../model/document";
import { finishPencil, penDown } from "../tools/pen";
import { editText } from "../tools/text-edit";
import { isTurned } from "./overlay";
import { hasBoxes } from "../../../model/boxes";
import { pathOf, refit } from "../../../model/path";
import { isCell } from "../../../model/variants";

/** Snapping reach on screen, in pixels. */
const SNAP_PX = 6;

export function pointerDown(c: DrawCanvas, e: PointerEvent): void {
  if (c.editing) return;
  c.touched = Date.now();
  c.root.focus();
  const pin = (e.target as HTMLElement).closest<HTMLElement>("[data-comment]");
  if (pin) {
    const note = c.doc.comments?.find((x) => x.id === pin.dataset.comment);
    if (note) c.hooks.comment({ x: e.clientX, y: e.clientY }, note, null);
    return;
  }
  if (e.button === 1 || c.tool === "hand" || c.space) {
    c.drag = { kind: "pan", start: { x: e.clientX, y: e.clientY }, view: { x: c.view.x, y: c.view.y } };
    return;
  }
  if (e.button !== 0) return;
  const at = c.toWorld(e.clientX, e.clientY);
  const t = e.target as HTMLElement;
  if (t.dataset.anchor !== undefined) {
    const n = c.node(c.anchors);
    const from = n?.points?.[Number(t.dataset.anchor)];
    if (from) {
      c.remember();
      c.drag = { kind: "anchor", id: c.anchors, index: Number(t.dataset.anchor), start: at, from: { ...from } };
    }
    return;
  }
  if (c.sections.down(e)) return;
  if (c.tool === "section") return c.sections.startDrawing(e);
  if (c.tool === "pen") return penDown(c, e, at);
  if (c.tool === "pencil") {
    c.drag = { kind: "pencil", samples: [at], parent: c.under(e.clientX, e.clientY).frame };
    return;
  }
  if (c.tool === "comment") {
    const s = c.roots().find((x) => at.x >= x.x && at.x <= x.x + x.w && at.y >= x.y && at.y <= x.y + x.h);
    if (s) c.hooks.comment({ x: e.clientX, y: e.clientY }, null, { screen: s.id, x: Math.round(at.x - s.x), y: Math.round(at.y - s.y) });
    return;
  }
  if (t.dataset.resize && c.node()) {
    const n = c.node()!;
    const b = c.box(n.id)!;
    c.remember();
    // A turned layer's outline on screen is bigger than the layer itself.
    const turned = isTurned(n);
    c.drag = { kind: "resize", id: n.id, corner: t.dataset.resize, start: at, box: { x: n.x, y: n.y, w: turned ? n.w : b.w, h: turned ? n.h : b.h } };
    return;
  }
  // A slice is drawn like a frame, on a screen; text on a path like text, on an arc.
  if (c.tool === "slice" || c.tool === "textpath") {
    const { frame } = c.under(e.clientX, e.clientY);
    c.drag = { kind: "draw", tool: c.tool === "slice" ? "frame" : "text", start: at, at, parent: frame, as: c.tool };
    return;
  }
  if (c.tool !== "select") {
    const { frame } = c.under(e.clientX, e.clientY);
    c.drag = { kind: "draw", tool: c.tool as DrawType, start: at, at, parent: frame };
    return;
  }
  const label = t.closest<HTMLElement>("[data-screen]");
  const hit = label ? c.node(label.dataset.screen!) : c.under(e.clientX, e.clientY).node;
  // Nothing, or a screen's empty part (not its name): a box picks what it touches.
  if (!hit || (!label && !c.parentOf(hit.id) && !hit.id.includes("/") && !isCell(hit.id))) {
    if (!e.shiftKey && hit?.id !== c.selected) c.select(hit?.id ?? "");
    c.drag = { kind: "box", start: at, at, within: hit, add: e.shiftKey, before: c.all(), moved: false };
    return;
  }
  if (e.shiftKey) return c.select(hit.id, true);
  if (hit.id !== c.selected && !c.extra.has(hit.id)) c.select(hit.id);
  if (hit.id.includes("/") || isCell(hit.id)) return;
  const moving = c.all().filter((id) => !id.includes("/") && !isCell(id));
  const parent = c.parentOf(hit.id);
  const free = moving.filter((id) => !c.parentOf(id)?.layout || c.node(id)?.absolute);
  const box = c.unionBox(free);
  // What it can line up with: what is beside it.
  const list = parent ? parent.children ?? [] : c.roots();
  const others = [...c.boxes(list.filter((n) => !moving.includes(n.id)).slice(0, 60).map((n) => n.id)), ...c.precision.snapBoxes(parent, parent ? c.box(parent.id) : null)];
  c.drag = { kind: "move", id: hit.id, start: at, moved: false, flow: !!parent?.layout && !hit.absolute, from: free.map((id) => ({ id, x: c.node(id)!.x, y: c.node(id)!.y })), others, box };
}

export function pointerMove(c: DrawCanvas, e: PointerEvent): void {
  const d = c.drag;
  // Dragging while placing a pen point: its curve.
  if (!d && c.pen?.dragging) {
    const p = c.pen.points[c.pen.points.length - 1];
    const at = c.toWorld(e.clientX, e.clientY);
    p.hx = at.x - p.x;
    p.hy = at.y - p.y;
    c.pen.hover = at;
    return c.paintOverlay();
  }
  if (!d) return;
  if (d.kind === "pan") {
    c.view.x = d.view.x + e.clientX - d.start.x;
    c.view.y = d.view.y + e.clientY - d.start.y;
    return c.place();
  }
  const at = c.toWorld(e.clientX, e.clientY);
  if (d.kind === "pencil") {
    // A sample every 1.5 screen px: enough for the shape, not thousands.
    const last = d.samples[d.samples.length - 1];
    if (Math.hypot(at.x - last.x, at.y - last.y) * c.view.s >= 1.5) d.samples.push(at);
    return c.paintOverlay();
  }
  if (d.kind === "draw") {
    d.at = at;
    return c.paintOverlay();
  }
  if (d.kind === "box") {
    d.at = at;
    d.moved ||= Math.hypot(at.x - d.start.x, at.y - d.start.y) * c.view.s > 3;
    if (d.moved) boxPick(c, d);
    return c.paintOverlay();
  }
  if (d.kind === "anchor") {
    const n = c.node(d.id);
    const p = n?.points?.[d.index];
    if (!n || !p) return;
    const [vw, vh] = n.vb ?? [n.w, n.h];
    p.x = d.from.x + (at.x - d.start.x) * ((vw || 1) / (n.w || 1));
    p.y = d.from.y + (at.y - d.start.y) * ((vh || 1) / (n.h || 1));
    n.path = pathOf(n.points!, !!n.closed);
    c.render();
    return;
  }
  if (d.kind === "move") {
    let dx = at.x - d.start.x;
    let dy = at.y - d.start.y;
    if (!d.moved && Math.hypot(dx, dy) * c.view.s < 3) return;
    if (!d.moved) c.remember();
    d.moved = true;
    if (d.flow) return reorder(c, d.id, e.clientX, e.clientY);
    // Ctrl: no snapping.
    c.guides = [];
    if (d.box && !e.ctrlKey && !e.metaKey) {
      const snap = snapBox({ ...d.box, x: d.box.x + dx, y: d.box.y + dy }, d.others, SNAP_PX / c.view.s);
      dx += snap.dx;
      dy += snap.dy;
      c.guides = snap.lines;
    }
    for (const f of d.from) {
      const n = c.node(f.id);
      if (!n) continue;
      n.x = Math.round(f.x + dx);
      n.y = Math.round(f.y + dy);
    }
  } else {
    const n = c.node(d.id)!;
    // Along the layer's own sides: a turned one grows the way its handle points.
    const turn = isTurned(n) ? ((n.rotation ?? 0) * Math.PI) / 180 : 0;
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    const [mx, my] = [at.x - d.start.x, at.y - d.start.y];
    const dx = mx * cos + my * sin;
    const dy = my * cos - mx * sin;
    const west = d.corner.includes("w");
    const north = d.corner.includes("n");
    resizeLayer(n, Math.max(1, Math.round(d.box.w + (west ? -dx : dx))), n.type === "line" ? n.h : Math.max(1, Math.round(d.box.h + (north ? -dy : dy))));
    if (turn) {
      // The corner across stays where it is: the middle moves half the growth, turned.
      const gx = ((n.w - d.box.w) / 2) * (west ? -1 : 1), gy = ((n.h - d.box.h) / 2) * (north ? -1 : 1);
      n.x = Math.round(d.box.x + d.box.w / 2 + gx * cos - gy * sin - n.w / 2);
      n.y = Math.round(d.box.y + d.box.h / 2 + gx * sin + gy * cos - n.h / 2);
    } else if (west) n.x = Math.round(d.box.x + d.box.w - n.w);
    if (!turn && north && n.type !== "line") n.y = Math.round(d.box.y + d.box.h - n.h);
    n.sizeW = "fixed";
    if (n.type !== "line") n.sizeH = "fixed";
  }
  // The guides of a screen laid out in boxes show while something is dragged to them.
  c.root.classList.add("dw-dragging");
  c.render();
}

/** Inside an auto layout a drag changes the order, not the position. */
function reorder(c: DrawCanvas, id: string, cx: number, cy: number): void {
  const f = find(c.doc, id);
  if (!f?.parent?.layout) return;
  const row = f.parent.layout.dir === "row";
  const siblings = f.list.filter((n) => n.id !== id);
  let index = siblings.length;
  for (let i = 0; i < siblings.length; i++) {
    const r = c.world.querySelector(`[data-id="${CSS.escape(siblings[i].id)}"]`)?.getBoundingClientRect();
    if (r && (row ? cx < r.left + r.width / 2 : cy < r.top + r.height / 2)) {
      index = i;
      break;
    }
  }
  const next = [...siblings.slice(0, index), f.node, ...siblings.slice(index)];
  if (next.some((n, i) => n !== f.list[i])) {
    f.list.splice(0, f.list.length, ...next);
    c.render();
  }
}

/** What the box touches: the screens, or what is in the screen it began in. */
function boxPick(c: DrawCanvas, d: Extract<Drag, { kind: "box" }>): void {
  const x0 = Math.min(d.start.x, d.at.x);
  const x1 = Math.max(d.start.x, d.at.x);
  const y0 = Math.min(d.start.y, d.at.y);
  const y1 = Math.max(d.start.y, d.at.y);
  const list = d.within ? d.within.children ?? [] : c.roots();
  const hits = c.boxes(list.map((n) => n.id)).filter((b) => b.x < x1 && b.x + b.w > x0 && b.y < y1 && b.y + b.h > y0).map((b) => b.id);
  const next = d.add ? [...new Set([...d.before, ...hits])] : hits;
  c.selected = next[0] ?? (d.within?.id ?? "");
  c.extra.clear();
  for (const id of next.slice(1)) c.extra.add(id);
}

export function pointerUp(c: DrawCanvas): void {
  const d = c.drag;
  c.drag = null;
  c.root.classList.remove("dw-dragging");
  if (c.pen?.dragging) c.pen.dragging = false;
  if (!d) return;
  if (d.kind === "pan") return c.hooks.changed(false);
  if (d.kind === "box") {
    c.paintOverlay();
    if (d.moved) c.hooks.selection();
    c.render();
    return;
  }
  if (d.kind === "anchor") {
    const n = c.node(d.id);
    if (n) refit(n);
    return c.commit();
  }
  if (d.kind === "move") {
    c.guides = [];
    if (d.moved) c.commit();
    else c.paintOverlay();
    return;
  }
  if (d.kind === "resize") return c.commit();
  if (d.kind === "pencil") return finishPencil(c, d.samples, d.parent);
  // A drawn shape: in the frame it started in (relative to it), or a new screen.
  const x0 = Math.min(d.start.x, d.at.x);
  const y0 = Math.min(d.start.y, d.at.y);
  let w = Math.abs(d.at.x - d.start.x);
  let h = Math.abs(d.at.y - d.start.y);
  const clicked = w * c.view.s < 4 && h * c.view.s < 4;
  if (clicked) {
    w = d.as === "textpath" ? 260 : d.as === "slice" ? 160 : d.tool === "text" ? 120 : d.tool === "frame" ? 200 : 100;
    h = d.as === "textpath" ? 90 : d.as === "slice" ? 120 : d.tool === "text" ? 24 : d.tool === "line" ? 0 : d.tool === "arrow" ? 16 : 100;
  }
  // A slice belongs to a screen: none outside one.
  if (d.as === "slice" && !d.parent) {
    c.setTool("select");
    return c.paintOverlay();
  }
  if (d.tool === "line") h = 0;
  const origin = d.parent ? c.box(d.parent.id) : null;
  const n = shape(d.tool, Math.round(x0 - (origin?.x ?? 0)), Math.round(y0 - (origin?.y ?? 0)), Math.round(w), Math.round(h));
  if (d.as === "slice") Object.assign(n, { name: "Slice", fill: undefined, slice: { format: "png", scale: 2 }, absolute: d.parent?.layout ? true : undefined });
  if (d.as === "textpath") Object.assign(n, { name: "Text on path", text: "Text on a path", onPath: "arc 200", sizeW: "fixed", sizeH: "fixed", fontSize: 20 });
  if (!d.parent && c.scope) return;
  if (!d.parent && d.tool !== "frame") {
    // Outside every screen: a frame of its own around it.
    const holder = screen("Screen", Math.max(200, n.w + 80), Math.max(160, n.h + 80), n.x - 40, n.y - 40);
    n.x = 40;
    n.y = 40;
    holder.children = [n];
    c.remember();
    holder.page = c.page;
    c.doc.screens.push(holder);
  } else {
    c.remember();
    // Drawn while the boxes are shown: a box of that screen's layout too.
    if (d.tool === "frame" && !d.as && d.parent && !c.parentOf(d.parent.id) && hasBoxes(d.parent) && (d.parent.waiting || c.step === "boxes")) Object.assign(n, { name: "Box", fill: undefined, box: {} });
    c.insert(n, d.parent);
    if (!d.parent) n.name = "Screen";
  }
  c.selected = n.id;
  c.extra.clear();
  c.setTool("select");
  c.commit();
  if (n.type === "text" && !n.onPath) window.setTimeout(() => editText(c, n.id), 0);
}

/** A double click goes into an instance; on text, writes it. */
export function doubleClick(c: DrawCanvas, e: MouseEvent): void {
  const hits = document.elementsFromPoint(e.clientX, e.clientY).filter((x) => c.world.contains(x)) as HTMLElement[];
  const id = hits.find((x) => x.dataset.id)?.dataset.id ?? "";
  if (!id) return;
  if (id.includes("/") && id !== c.selected) c.select(id);
  const n = c.node(id);
  if (n?.type === "text") editText(c, id);
  else if (n?.type === "vector" && n.points) {
    c.select(id);
    c.anchors = id;
    c.paintOverlay();
  }
}
