// The operations of the layout step: `layout` makes or moves a screen's boxes, `fill` puts
// content in them by name, `approve` records the owner's yes. A box never moves for its
// content: text that is too long is reported (domains/design/review/lint.ts), and the agent
// shortens it or makes the box bigger.
import { parseMarkup, parseTags, setAttr } from "./markup/markup";
import { newId, resizeLayer, walk, type DrawDoc, type DrawNode } from "./document";
import { boxesOf, hasBoxes, isStiff, layoutFaults, parseFree, parseKind, STIFF, waitText } from "./boxes";

/** One box as an agent writes it. */
export interface BoxSpec {
  name?: string;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  kind?: string;
  rank?: number;
  free?: string | string[];
  /** Degrees; a tilt is free by itself. */
  rotate?: number;
  round?: boolean;
  radius?: number;
  fill?: string;
}

interface LayoutOp {
  name?: string;
  screen?: string;
  w?: number;
  h?: number;
  fill?: string;
  grid?: string;
  boxes?: BoxSpec[] | Record<string, string>;
}

const MAX_BOXES = 24;
/** Column guides of a new screen: phone, then wider. Boxes snap to them on the canvas. */
const GUIDES = { phone: "columns 4 14 24", wide: "columns 12 24 64" };
const ROUND = 999;

function place(b: BoxSpec, i: number, key: "x" | "y" | "w" | "h", had?: number): number {
  const v = b[key] ?? had;
  if (typeof v !== "number" || !Number.isFinite(v)) throw new Error(`boxes[${i}] ("${b.name}") needs ${key}: a number in px on the screen`);
  if ((key === "w" || key === "h") && v < 1) throw new Error(`boxes[${i}] ("${b.name}"): ${key} must be above 0`);
  return Math.round(v);
}

/** One box made, or changed where it has the same name. Its content stays. */
function boxOf(b: BoxSpec, i: number, had: DrawNode | undefined): DrawNode {
  const name = String(b.name ?? "").trim();
  if (!name) throw new Error(`boxes[${i}] needs name: what it is for ("Total", "Cup")`);
  const n: DrawNode = had ?? { id: newId(), type: "frame", name, x: 0, y: 0, w: 1, h: 1, children: [] };
  Object.assign(n, { x: place(b, i, "x", had?.x), y: place(b, i, "y", had?.y), sizeW: undefined, sizeH: undefined });
  resizeLayer(n, place(b, i, "w", had?.w), place(b, i, "h", had?.h));
  if (b.rotate !== undefined) n.rotation = Number(b.rotate) || undefined;
  if (b.round !== undefined) n.radius = b.round ? ROUND : undefined;
  if (b.radius !== undefined) n.radius = Number(b.radius) || undefined;
  if (b.fill !== undefined) setAttr(n, "fill", String(b.fill));
  const free = b.free !== undefined ? parseFree(b.free) : n.box?.free;
  const rank = b.rank !== undefined ? Math.max(1, Math.round(Number(b.rank) || 1)) : n.box?.rank;
  const kind = b.kind !== undefined ? parseKind(b.kind) : n.box?.kind;
  // Written with a turn: it is meant to be tilted.
  const all = b.rotate && !free?.includes("tilt") ? parseFree([...(free ?? []), "tilt"]) : free;
  n.box = { ...(kind ? { kind } : {}), ...(rank ? { rank } : {}), ...(all ? { free: all } : {}) };
  return n;
}

/** op layout: the boxes of a screen, new or changed. `alone`: nobody is there to approve, so
 *  it goes on by itself. Returns the screen, the ids made, and notes for the agent. */
export function layOut(doc: DrawDoc, o: LayoutOp, old: DrawNode | undefined, alone: boolean): { screen: DrawNode; fresh: string[]; notes: string[] } {
  if (!Array.isArray(o.boxes) || !o.boxes.length) throw new Error('layout needs boxes: [{"name":"Total","x":24,"y":104,"w":342,"h":120,"kind":"number","rank":1}, …]');
  const name = String(o.screen ?? o.name ?? "");
  if (old && !hasBoxes(old) && old.children?.length) throw new Error(`"${name}" was made without boxes: change its layers with set or replace, or lay out a new screen under another name`);
  const s: DrawNode = old ?? { id: newId(), type: "frame", name, x: 0, y: 0, w: o.w ?? 390, h: o.h ?? 844, fill: doc.tokens?.bg ? "$bg" : "#ffffff", clip: true, children: [] };
  if (o.w) s.w = o.w;
  if (o.h) s.h = o.h;
  if (o.fill) setAttr(s, "fill", o.fill);
  if (o.grid ?? !old) setAttr(s, "layoutGrid", o.grid ?? (s.w < 600 ? GUIDES.phone : GUIDES.wide));
  const fresh: string[] = [];
  const list = (s.children ??= []);
  o.boxes.forEach((b, i) => {
    const had = boxesOf(s).find((x) => x.name === String(b.name ?? "").trim());
    const n = boxOf(b, i, had);
    if (had) return;
    list.push(n);
    fresh.push(n.id);
  });
  if (boxesOf(s).length > MAX_BOXES) throw new Error(`"${name}" would have ${boxesOf(s).length} boxes: at most ${MAX_BOXES}. A box is a group people see as one thing (a list, a row of choices), not each line`);
  if (!old && !alone) s.waiting = true;
  const notes = layoutFaults(s).map((f) => `"${s.name}": ${f}.`);
  if (isStiff(s)) notes.push(`"${s.name}": ${STIFF}.`);
  notes.push(s.waiting
    ? `The boxes of "${s.name}" wait for the owner: look at them with kanvas_lihat, show the page with tampilkan_desain (jenis rancangan), say in plain words what each box is for and which one leaves the grid, then STOP. Colour and content come after the approval.`
    : `"${s.name}" is laid out: now fill every box by name with {"op":"fill","screen":"${s.name}","boxes":{"<box>":"<markup>"}}.`);
  return { screen: s, fresh, notes };
}

/** Tags that become the box itself: its layout, fill and corners. */
const SELF = ["row", "col", "grid", "frame", "button"];
/** Tags that paint the whole box. */
const PAINT = ["image", "rect"];

/** Puts markup in a box. One Row, Col, Grid, Frame, Button or Image is the box itself; anything
 *  else goes in it, by default as big as the box. Place, size, turn and mark stay as they are. */
export function fillBox(doc: DrawDoc, box: DrawNode, markup: string): string[] {
  const tags = parseTags(markup);
  if (!tags.length) throw new Error(`box "${box.name}" needs markup`);
  const nodes = parseMarkup(doc, markup);
  const tag = tags[0].name.toLowerCase();
  const only = nodes.length === 1 && nodes[0].type !== "instance" && (SELF.includes(tag) || PAINT.includes(tag)) ? nodes[0] : null;
  const { id, name, x, y, w, h, rotation, absolute, constraints, box: mark, motion } = box;
  const keep = { id, name, x, y, w, h, rotation, absolute, constraints, box: mark, sizeW: undefined, sizeH: undefined };
  let next: DrawNode;
  if (only) next = { ...only, type: "frame", children: only.children ?? [], radius: only.radius ?? box.radius, radii: only.radii ?? box.radii, fill: only.fill ?? box.fill, motion: only.motion ?? motion, ...keep };
  else {
    // Alone in the box: as wide as it (text wraps there), a drawing as big as it.
    if (nodes.length === 1) {
      const [n] = nodes, a = tags[0].attrs;
      if (n.type === "text") {
        if (a.w === undefined) Object.assign(n, { w, sizeW: undefined });
      } else if (a.w === undefined && a.h === undefined && n.type !== "instance") {
        resizeLayer(n, w, h);
        Object.assign(n, { sizeW: undefined, sizeH: undefined });
      }
    }
    next = { ...box, layout: undefined, children: nodes };
  }
  for (const k of Object.keys(box)) if (!(k in next)) delete (box as unknown as Record<string, unknown>)[k];
  Object.assign(box, next);
  const fresh: string[] = [];
  walk(box.children ?? [], (n) => fresh.push(n.id));
  return fresh;
}

/** op fill: content for boxes of one screen, by name. */
export function fillBoxes(doc: DrawDoc, s: DrawNode, o: LayoutOp & { id?: string; markup?: string }): { fresh: string[]; notes: string[] } {
  if (s.waiting) throw new Error(waitText(s));
  const list = boxesOf(s);
  const given: Record<string, string> = o.boxes && !Array.isArray(o.boxes) ? o.boxes : {};
  if (!Object.keys(given).length) throw new Error('fill needs boxes: {"<box name>": "<markup>", …}');
  const fresh: string[] = [];
  for (const [name, markup] of Object.entries(given)) {
    const box = list.find((b) => b.name === name || b.id === name);
    if (!box) throw new Error(`"${s.name}" has no box "${name}". Its boxes: ${list.map((b) => b.name).join(", ") || "none"}`);
    try {
      fresh.push(box.id, ...fillBox(doc, box, String(markup)));
    } catch (e) {
      throw new Error(`box "${name}": ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  const empty = list.filter((b) => !b.children?.length && !b.image && !b.art && !b.gradient && !b.fills?.length && !b.fill);
  return { fresh, notes: empty.length ? [`Boxes of "${s.name}" still empty: ${empty.map((b) => b.name).join(", ")}.`] : [] };
}

/** op approve: the owner said yes in chat. */
export function approveLayout(doc: DrawDoc, o: { screen?: string; name?: string; screens?: string[]; said?: string }): { ids: string[]; note: string } {
  if (!o.said?.trim()) throw new Error('approve needs said: the owner\'s own words. Only the owner approves a layout; never approve it for them');
  const names = o.screens?.length ? o.screens : [o.screen ?? o.name ?? ""];
  const list = names.map((n) => {
    const s = doc.screens.find((x) => x.name === n || x.id === n);
    if (!s) throw new Error(`screen "${n}" does not exist. There are: ${doc.screens.map((x) => x.name).join(", ") || "none yet"}`);
    return s;
  });
  for (const s of list) delete s.waiting;
  return { ids: list.map((s) => s.id), note: `Layout approved: ${list.map((s) => s.name).join(", ")}. Now colour and content: fill every box by name with op fill; the boxes do not move.` };
}
