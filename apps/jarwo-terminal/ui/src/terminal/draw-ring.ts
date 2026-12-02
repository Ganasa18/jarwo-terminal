// <Ring>: different things evenly round a circle — seven elements, a skill wheel, the hours of a
// dial — with its circle and spokes drawn to match. Placed by hand, the items sat at uneven
// distances and the spokes (a Repeat of 8 for 7 items) pointed nowhere (2026-11-09 game bench).
// Each child keeps its own look; it is centred in a cell on the circle, so an icon with its label
// under it stays one piece.
//
//   <Ring radius="210" start="-90" ring="#e8c07a55 1" spokes="#e8c07a40 1 from 120">
//     <Col gap="8" align="center"><Ellipse w="96" h="96" …/><Text>BAYU AJI</Text></Col> …
//   </Ring>
import { shape, type DrawNode } from "./draw-model";

/** Attributes the ring reads; the rest are the frame's own (name, x, y, fill …). */
export const RING_ATTRS = ["radius", "start", "arc", "cell", "ring", "spokes"];
const MAX_ITEMS = 36;

interface Stroke { color: string; width: number; dash?: boolean }
export interface RingSpec {
  radius: number;
  start: number;
  arc: number;
  cell: [number, number];
  ring?: Stroke;
  /** Spokes from `from` px out from the centre to just short of each item. */
  spokes?: Stroke & { from: number };
}

const num = (key: string, v: string) => {
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error(`<Ring ${key}="${v}">: a number`);
  return n;
};

/** "#e8c07a55 1", "$gold 2 dashed", "$gold 1 from 120". */
function strokeOf(key: string, v: string): Stroke & { from: number } {
  const w = v.trim().split(/\s+/);
  const color = w[0];
  if (!color || !/^(#|\$|rgb|hsl)/.test(color)) throw new Error(`<Ring ${key}="${v}">: a colour first, then a width: "${key === "spokes" ? "$gold 1 from 120" : "#e8c07a55 1"}"`);
  const out: Stroke & { from: number } = { color, width: 1, from: 0 };
  for (let i = 1; i < w.length; i++) {
    if (w[i] === "dashed") out.dash = true;
    else if (w[i] === "from") out.from = Math.max(0, num(key, w[++i] ?? ""));
    else out.width = Math.max(0.5, num(key, w[i]));
  }
  return out;
}

export function ringSpec(a: Record<string, string>): RingSpec {
  const radius = a.radius === undefined ? 200 : num("radius", a.radius);
  if (radius < 20 || radius > 2000) throw new Error(`<Ring radius="${a.radius}">: 20..2000`);
  const cell = (a.cell ?? "140").trim().split(/\s+/).map((x) => num("cell", x));
  return {
    radius,
    start: a.start === undefined ? -90 : num("start", a.start),
    arc: a.arc === undefined ? 360 : Math.max(1, Math.min(360, num("arc", a.arc))),
    cell: [Math.max(8, cell[0]), Math.max(8, cell[1] ?? cell[0])],
    ...(a.ring ? { ring: strokeOf("ring", a.ring) } : {}),
    ...(a.spokes ? { spokes: strokeOf("spokes", a.spokes) } : {}),
  };
}

const r2 = (v: number) => Math.round(v * 100) / 100;

/** An item that is a column led by a sized shape (an icon disc with its label under it): that
 *  shape sits on the circle, the rest hangs below. Text heights are estimated from their size. */
function leader(item: DrawNode): { size: number; drop: number } | null {
  const kids = item.children ?? [];
  if (item.layout?.dir !== "column" || !kids.length || kids[0].sizeH === "hug" || kids[0].sizeW === "hug") return null;
  const tall = (n: DrawNode) => (n.type === "text" ? (n.fontSize ?? 16) * ((n.lineHeight ?? 1.35) >= 4 ? (n.lineHeight ?? 0) / (n.fontSize ?? 16) : n.lineHeight ?? 1.35) : n.h);
  const total = kids.reduce((a, k) => a + tall(k), 0) + item.layout.gap * (kids.length - 1) + item.layout.pad[0] + item.layout.pad[2];
  const first = kids[0];
  // The item is centred in its cell: its first shape's middle is this far above the cell's.
  return { size: Math.min(first.w, first.h), drop: total / 2 - item.layout.pad[0] - first.h / 2 };
}

/** The items placed round the circle, with its ring and spokes behind them. */
export function ringLayout(s: RingSpec, items: DrawNode[]): { children: DrawNode[]; w: number; h: number } {
  if (!items.length) throw new Error("<Ring> places its children round a circle: put them inside (an icon with its label, a card…)");
  if (items.length > MAX_ITEMS) throw new Error(`<Ring> holds up to ${MAX_ITEMS} items, got ${items.length}`);
  const size = r2(s.radius * 2 + Math.max(...s.cell));
  const c = size / 2;
  // A full circle shares it out; an arc puts the first and last item on its ends.
  const step = s.arc >= 360 ? 360 / items.length : items.length > 1 ? s.arc / (items.length - 1) : 0;
  const at = (i: number) => ((s.start + i * step) * Math.PI) / 180;
  const behind: DrawNode[] = [];
  if (s.ring) {
    const e = shape("ellipse", r2(c - s.radius), r2(c - s.radius), s.radius * 2, s.radius * 2);
    Object.assign(e, { name: "Circle", fill: undefined, stroke: s.ring.color, strokeW: s.ring.width, ...(s.ring.dash ? { strokeStyle: "dashed" as const } : {}) });
    behind.push(e);
  }
  const placed = items.map((item, i) => {
    const t = at(i);
    const lead = leader(item);
    const cx = c + s.radius * Math.cos(t), cy = c + s.radius * Math.sin(t) + (lead?.drop ?? 0);
    if (s.spokes) {
      // To the item's edge: its leading shape, its own size, else half the cell.
      const reach = (lead ? lead.size : item.sizeW === "hug" || item.sizeH === "hug" ? Math.min(...s.cell) : Math.min(item.w, item.h)) / 2 + 6;
      const len = Math.max(0, s.radius - reach - s.spokes.from);
      if (len > 0) {
        const mid = s.spokes.from + len / 2;
        const bar = shape("rect", r2(c + mid * Math.cos(t) - len / 2), r2(c + mid * Math.sin(t) - s.spokes.width / 2), r2(len), s.spokes.width);
        Object.assign(bar, { name: "Spoke", fill: s.spokes.color, rotation: r2((t * 180) / Math.PI) });
        behind.push(bar);
      }
    }
    // A cell centred on the circle holds the item in its middle.
    const cell = shape("frame", r2(cx - s.cell[0] / 2), r2(cy - s.cell[1] / 2), s.cell[0], s.cell[1]);
    Object.assign(cell, { name: item.name, fill: undefined, layout: { dir: "column" as const, gap: 0, pad: [0, 0, 0, 0] as [number, number, number, number], align: "center" as const, justify: "center" as const }, children: [item] });
    return cell;
  });
  return { children: [...behind, ...placed], w: size, h: size };
}
