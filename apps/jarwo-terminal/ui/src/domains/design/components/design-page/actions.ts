// What is done to the Kanvas selection from the inspector, the panels and the
// keyboard: line up, group, combine, make a component, place one, a picture, a
// comment, tidy. Each one undo step.
import { alignBoxes, distributeBoxes, group, ungroup, type Align } from "../../model/arrange";
import type { DrawCanvas } from "../canvas/canvas";
import { detach, makeComponent, newInstance } from "../../model/components";
import { find, newId, shape, type DrawComment, type DrawNode } from "../../model/document";
import { booleanOf, type BooleanOp } from "../../model/path";

const TIDY_GAP = 80;

export const canArrange = (c: DrawCanvas) => c.free().length > 1;

function moveTo(c: DrawCanvas, places: Map<string, { x: number; y: number }>): void {
  const boxes = new Map(c.free().map((b) => [b.id, b]));
  c.remember();
  for (const [id, at] of places) {
    const n = c.node(id);
    const b = boxes.get(id);
    if (!n || !b) continue;
    n.x = Math.round(n.x + at.x - b.x);
    n.y = Math.round(n.y + at.y - b.y);
  }
  c.commit();
}

/** Several line up with each other; one lines up inside its parent, as in Figma. */
export function alignSelected(c: DrawCanvas, how: Align): void {
  const free = c.free();
  const parent = c.parentOf();
  const inside = free.length === 1 && parent ? c.box(parent.id) : null;
  if (!inside) return moveTo(c, alignBoxes(free, how));
  const placed = alignBoxes([{ ...inside, id: "" }, free[0]], how);
  placed.delete("");
  moveTo(c, placed);
}
export const distributeSelected = (c: DrawCanvas, axis: "h" | "v") => moveTo(c, distributeBoxes(c.free(), axis));

export function groupSelected(c: DrawCanvas): void {
  const ids = c.all().filter((id) => !id.includes("/"));
  if (ids.length < 2) return;
  const boxes = c.boxes(ids);
  c.remember();
  const g = group(c.doc, ids, boxes);
  if (g) c.selectOnly([g.id]);
  c.commit();
}

export function ungroupSelected(c: DrawCanvas): void {
  if (c.selected.includes("/")) return;
  c.remember();
  const kids = ungroup(c.doc, c.selected);
  if (kids?.length) c.selectOnly(kids.map((k) => k.id));
  c.commit();
}

/** The picked shapes as one vector. False: they cannot be combined. */
export function combineSelected(c: DrawCanvas, op: BooleanOp): boolean {
  const found = c.all().map((id) => (id.includes("/") ? null : find(c.doc, id)));
  const first = found[0];
  if (found.length < 2 || found.some((f) => !f || f.list !== first?.list) || first?.parent?.layout) return false;
  // In drawing order: "subtract" cuts from the one furthest back.
  const nodes = first!.list.filter((n) => found.some((f) => f!.node === n));
  const made = booleanOf(nodes, op);
  if (!made) return false;
  c.remember();
  first!.list.splice(first!.list.indexOf(nodes[0]), 0, made);
  for (const n of nodes) first!.list.splice(first!.list.indexOf(n), 1);
  c.selectOnly([made.id]);
  c.commit();
  return true;
}

/** A component placed in the frame at this point, or the one selected. */
export function addInstance(c: DrawCanvas, componentId: string, cx?: number, cy?: number): void {
  const k = c.doc.components?.find((x) => x.id === componentId);
  if (!k || c.scope === componentId) return;
  const at = cx !== undefined && cy !== undefined ? c.under(cx, cy).frame : null;
  const sel = c.selected.includes("/") ? null : c.node();
  const parent = at ?? (sel?.type === "frame" ? sel : c.parentOf()) ?? c.currentScreen();
  if (!parent) return;
  const origin = c.box(parent.id);
  const w = cx !== undefined && cy !== undefined ? c.toWorld(cx, cy) : null;
  const n = newInstance(k, Math.round(w && origin ? w.x - origin.x : 16), Math.round(w && origin ? w.y - origin.y : 16));
  c.remember();
  c.insert(n, parent);
  c.commit();
}

/** The selected layer becomes a component. */
export function makeComponentOf(c: DrawCanvas): void {
  const n = c.node();
  if (!n || c.selected.includes("/") || n.type === "instance" || !c.parentOf()) return;
  c.remember();
  const inst = makeComponent(c.doc, n.id, n.name);
  if (inst) c.selectOnly([inst.id]);
  c.commit();
}

/** The selected instance back to plain layers. */
export function detachSelected(c: DrawCanvas): void {
  if (!c.selected || c.selected.includes("/")) return;
  c.remember();
  const plain = detach(c.doc, c.selected);
  if (plain) c.selectOnly([plain.id]);
  c.commit();
}

/** A picture chosen for the image tool. */
export function addImage(c: DrawCanvas, url: string, w: number, h: number): void {
  const parent = c.currentScreen();
  if (!parent) return;
  const k = Math.min(1, (parent.w * 0.8) / w, (parent.h * 0.8) / h);
  const n: DrawNode = { ...shape("rect", 16, 16, Math.round(w * k), Math.round(h * k)), name: "Image", fill: undefined, image: url, imageFit: "cover" };
  c.remember();
  c.insert(n, parent);
  c.setTool("select");
  c.commit();
}

export function saveComment(c: DrawCanvas, place: { screen: string; x: number; y: number }, text: string, author: string): void {
  c.remember();
  (c.doc.comments ??= []).push({ id: newId(), ...place, text, author, at: Date.now() });
  c.setTool("select");
  c.commit();
}

export function changeComment(c: DrawCanvas, id: string, run: (k: DrawComment, list: DrawComment[]) => void): void {
  const list = c.doc.comments ?? [];
  const k = list.find((x) => x.id === id);
  if (!k) return;
  c.remember();
  run(k, list);
  c.commit();
}

/** Every screen in rows, each at its own size: phones side by side, a desktop page on its own
 *  row, the gap the same everywhere (one big screen no longer spaces out all the small ones). */
export function tidy(c: DrawCanvas): void {
  const list = c.roots();
  if (!list.length || c.scope) return;
  c.remember();
  const rows = tidyRows(list.map((n) => ({ w: n.w, h: n.h })), TIDY_GAP);
  list.forEach((n, i) => {
    n.x = rows[i].x;
    n.y = rows[i].y;
  });
  c.commit();
  c.fit();
}

/** Where each box goes: kept in order, rows broken at about the width that makes the whole
 *  as wide as it is tall, a row as tall as its tallest box. */
function tidyRows(boxes: { w: number; h: number }[], gap: number): { x: number; y: number }[] {
  const area = boxes.reduce((a, b) => a + (b.w + gap) * (b.h + gap), 0);
  const widest = Math.max(...boxes.map((b) => b.w));
  const limit = Math.max(widest, Math.sqrt(area) * 1.3);
  const out: { x: number; y: number }[] = [];
  let x = 0, y = 0, rowH = 0;
  for (const b of boxes) {
    if (x > 0 && x + b.w > limit) {
      x = 0;
      y += rowH + gap;
      rowH = 0;
    }
    out.push({ x, y });
    x += b.w + gap;
    rowH = Math.max(rowH, b.h);
  }
  return out;
}
