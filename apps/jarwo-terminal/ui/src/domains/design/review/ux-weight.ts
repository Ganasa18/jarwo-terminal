// How strongly each part of a screen pulls the eye (docs/buddy/PERANCANGAN-UX.md §4.1): size,
// contrast with what is behind it, colourfulness, type size and weight, and where it sits (the
// first viewport, top left first). Measured on the laid-out screen; the usability checks
// (domains/design/review/ux.ts) compare the order this gives with what the screen is for.
import { backdropOf, colourOf, contrastOf, type Rgb } from "./lint";
import type { DrawNode } from "../model/document";

/** action: can be pressed; text; media: picture; block: a painted card or banner. */
type UnitKind = "action" | "text" | "media" | "block";
export interface Unit {
  n: DrawNode;
  e: HTMLElement;
  /** Box relative to the screen's top left. */
  x: number;
  y: number;
  w: number;
  h: number;
  kind: UnitKind;
  weight: number;
  /** Its words (an action: its label). */
  text: string;
  /** The colour it is painted with, when one solid colour. */
  fill: Rgb | null;
}

const ACTION_ROLES = new Set(["primary", "secondary", "tertiary", "destructive"]);
export const isAction = (n: DrawNode) => !!n.link || (!!n.role && ACTION_ROLES.has(n.role)) || !!n.hover || !!n.press;

/** How colourful: 0 grey … 1 pure colour. */
function saturation([r, g, b]: Rgb): number {
  const mx = Math.max(r, g, b) / 255, mn = Math.min(r, g, b) / 255;
  const l = (mx + mn) / 2;
  return mx === mn ? 0 : (mx - mn) / (1 - Math.abs(2 * l - 1));
}

const solid = (c: Rgb | null) => (c && c[3] >= 0.6 ? c : null);

/** The device's first view: a phone shows 844 of a long screen, a desktop about 900. */
export const viewportOf = (s: DrawNode) => Math.min(s.h, s.w < 600 ? 844 : s.w < 1100 ? 1180 : 900);

/** The parts of a laid-out screen with their pull, strongest first. */
export function unitsOf(s: DrawNode, page: HTMLElement, pairs: { n: DrawNode; e: HTMLElement }[]): Unit[] {
  const root = page.getBoundingClientRect();
  const vp = viewportOf(s);
  const vpArea = s.w * vp;
  const covered = new Set<HTMLElement>();
  const out: Unit[] = [];
  const box = (e: HTMLElement) => {
    const r = e.getBoundingClientRect();
    return { x: r.left - root.left, y: r.top - root.top, w: r.width, h: r.height };
  };
  const textOf = (e: HTMLElement) => (e.innerText || e.textContent || "").replace(/\s+/g, " ").trim();
  // Where it sits: the first viewport counts fully, further down less; a little extra top left.
  const place = (b: { x: number; y: number }) => (b.y >= vp ? 0.8 : 1) * (1 + 0.06 * (1 - Math.min(1, b.y / vp)) + 0.03 * (1 - Math.min(1, b.x / s.w)));
  const areaScore = (b: { w: number; h: number }) => Math.sqrt(Math.min(b.w * b.h, vpArea * 0.5) / (vpArea * 0.5));
  for (const { n, e } of pairs) {
    if (n.hidden || (n.opacity ?? 1) < 0.3 || covered.has(e)) continue;
    let up = e.parentElement;
    let inside = false;
    while (up && up !== page) {
      if (covered.has(up)) inside = true;
      up = up.parentElement;
    }
    if (inside) continue;
    const b = box(e);
    if (b.w < 2 || b.h < 2 || b.y > s.h) continue;
    const st = getComputedStyle(e);
    const fill = solid(colourOf(st.backgroundColor));
    const back = backdropOf(e, page, pairs);
    const contrast = fill && back ? contrastOf(fill, back) : 1;
    const cS = Math.min(1, (contrast - 1) / 6);
    const sat = fill ? saturation(fill) : 0;
    if (isAction(n)) {
      covered.add(e);
      const label = textOf(e);
      let weight = 0.4 * areaScore(b) + 0.35 * cS + 0.25 * sat;
      // A text link or a button with no paint: its words carry it.
      if (!fill) weight = Math.max(weight, textWeight(e, page, pairs, b) * 0.9);
      out.push({ n, e, ...b, kind: "action", weight: weight * place(b), text: label, fill });
      continue;
    }
    if (n.type === "text") {
      out.push({ n, e, ...b, kind: "text", weight: textWeight(e, page, pairs, b) * place(b), text: textOf(e), fill: null });
      continue;
    }
    const picture = !!n.image || !!n.src || !!n.art || st.backgroundImage.includes("url(");
    const share = (b.w * b.h) / vpArea;
    if (picture && share >= 0.02) {
      out.push({ n, e, ...b, kind: "media", weight: (0.55 * areaScore(b) + 0.25) * place(b), text: "", fill: null });
      continue;
    }
    // A painted card or banner with words in it competes for the eye; the page's background does not.
    if (fill && share >= 0.02 && share <= 0.6 && contrast >= 1.15 && textOf(e)) out.push({ n, e, ...b, kind: "block", weight: (0.4 * areaScore(b) + 0.35 * cS + 0.25 * sat) * place(b), text: textOf(e).slice(0, 40), fill });
  }
  return out.sort((a, b) => b.weight - a.weight);
}

function textWeight(e: HTMLElement, page: HTMLElement, pairs: { n: DrawNode; e: HTMLElement }[], b: { w: number; h: number }): number {
  // A button's label: the innermost element with words in it.
  const inner = [...e.querySelectorAll<HTMLElement>("*")].find((x) => x.childElementCount === 0 && x.textContent?.trim()) ?? e;
  const st = getComputedStyle(inner);
  const size = parseFloat(st.fontSize) || 16;
  const fg = colourOf(st.color);
  const back = backdropOf(inner, page, pairs);
  const cS = fg && back ? Math.min(1, (contrastOf(fg, back) - 1) / 10) : 0.5;
  const sat = fg ? saturation(fg) : 0;
  const sizeS = Math.min(1, size / 40);
  const boldS = Math.min(1, (Number(st.fontWeight) || 400) / 800);
  const len = Math.min(1, Math.sqrt(b.w * b.h) / 400);
  return 0.45 * sizeS + 0.15 * boldS + 0.2 * cS + 0.1 * sat + 0.1 * len;
}
