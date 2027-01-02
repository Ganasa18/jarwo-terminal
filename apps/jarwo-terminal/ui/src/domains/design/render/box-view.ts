// A screen's layout as it is shown to the owner before colour and content: a plain light
// screen, tidy boxes with a solid line, boxes that may leave the grid dashed in orange, each
// with its name. Made of ordinary layers, so the canvas, a picture (kanvas_lihat) and the
// phone all show the same. Pure: no DOM.
import { boxesOf, isBare, isFree, isRound, type Free } from "../model/boxes";
import type { DrawNode } from "../model/document";

/** The step the canvas shows: boxes, then colour, then content, then the result with no lines. */
export const BOX_STEPS = ["boxes", "colour", "content", "result"] as const;
export type BoxStep = (typeof BOX_STEPS)[number];

const GROUND = "#f2f3f5";
const LINE = "#3b4250";
const LOOSE = "#d9480f";
const LOOSE_TINT = "#fff1e8cc";
const FREE_WORD: Record<"id" | "en", Record<Free, string>> = {
  id: { tilt: "Miring", overlap: "Menumpuk", edge: "Keluar tepi" },
  en: { tilt: "Tilted", overlap: "Overlapping", edge: "Off the edge" },
};

/** The part of a box that is on the screen, in the box's own place: where its name goes. */
function seen(b: DrawNode, s: DrawNode): { x: number; y: number; w: number; h: number } {
  const y = Math.max(0, -b.y);
  // A tilted box leans over the screen's edge: its name starts where its first lines are inside.
  const turn = ((b.rotation ?? 0) * Math.PI) / 180;
  const inside = (ly: number) => b.w / 2 + ((ly - b.h / 2) * Math.sin(turn) - b.x - b.w / 2) / Math.cos(turn);
  const x = b.rotation ? Math.max(0, inside(y), inside(y + Math.min(60, b.h))) : Math.max(0, -b.x);
  return { x, y, w: Math.min(b.w, s.w - b.x) - x, h: Math.min(b.h, s.h - b.y) - y };
}

/** Its layers carry the box's own id: a click on the name takes the box. */
function label(b: DrawNode, s: DrawNode, lang: "id" | "en"): DrawNode[] {
  const at = seen(b, s);
  if (at.w < 24 || at.h < 12) return [];
  const colour = isFree(b) ? LOOSE : LINE;
  const size = at.h < 30 || at.w < 70 ? 12 : 15;
  const pad = at.h < 30 ? 6 : 10;
  const free = (b.box?.free ?? []).map((f) => FREE_WORD[lang][f]).join(", ");
  // In a circle the corner is outside the line, and a button's name stands in its middle.
  const middle = isRound(b) || (at.h < 70 && at.h >= 30);
  const text = (value: string, y: number, fontSize: number, fontWeight: number): DrawNode => ({
    id: b.id, type: "text", name: value, text: value, x: at.x + pad, y: at.y + y, w: Math.max(12, at.w - pad * 2), h: 0, sizeH: "hug",
    fontSize, fontWeight, lineHeight: 1.25, color: colour, fontFamily: "Inter", textAlign: middle ? "center" : "left",
  });
  // Lines as the letters fall, near enough: the name may take two in a narrow box, and what it
  // may do goes under it where there is room.
  const width = Math.max(12, at.w - pad * 2);
  const tall = (value: string, fontSize: number) => Math.ceil((value.length * fontSize * 0.56) / width) * fontSize * 1.25;
  const high = tall(b.name, size), more = free ? tall(free, 13) + 2 : 0;
  const both = !!free && high + more + 8 <= at.h && width >= 70;
  const top = middle || at.h < 30 ? Math.max(0, (at.h - high - (both ? more : 0)) / 2) : pad - 2;
  return [text(b.name, top, size, 600), ...(both ? [text(free, top + high + 2, 13, 400)] : [])];
}

/** The screen as boxes only; a screen without boxes stays as it is. */
export function boxScreen(s: DrawNode, lang: "id" | "en" = "id"): DrawNode {
  const list = boxesOf(s);
  if (!list.length) return s;
  const children = list.map((b): DrawNode => ({
    id: b.id, type: "frame", name: b.name, x: b.x, y: b.y, w: b.w, h: b.h, rotation: b.rotation, radius: b.radius, radii: b.radii,
    fill: isFree(b) ? LOOSE_TINT : "#ffffff", stroke: isFree(b) ? LOOSE : LINE, strokeW: 2, strokeStyle: isFree(b) ? "dashed" : "solid",
    // A border takes room inside: the name is placed from the box's own corner.
    children: label(b, s, lang),
  }));
  return { ...s, fill: GROUND, gradient: undefined, image: undefined, art: undefined, fills: undefined, texture: undefined, effects: undefined, light: undefined, layout: undefined, children };
}

/** What the canvas shows of a screen at a step; boxes that wait or are still empty are all there is to see. */
export const shownAt = (s: DrawNode, step: BoxStep, lang: "id" | "en" = "id"): DrawNode => (s.waiting || step === "boxes" || isBare(s) ? boxScreen(s, lang) : s);
