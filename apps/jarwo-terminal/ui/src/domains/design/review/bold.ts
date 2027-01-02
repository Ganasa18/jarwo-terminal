// Boldness, measured (docs/buddy/ANALISA-VARIASI-DESAIN.md §5E). Every other check in
// kanvas_nilai punishes a deviation, so screens drifted to the safe middle. These measure
// what the bank's bold examples have: colour over the whole first viewport, type at an
// extreme size, things that overlap or leave their box, weight to one side, content off
// cards. They are held against the concept the design picked (domains/design/agent/concepts.ts), not one
// standard: a calm concept is asked nothing, a bold one that came out neutral gets a FIX.
import { SIGNATURE, type Concept } from "../agent/concepts";
import { colourOf, measured, type Rgb } from "./lint";
import { isFree } from "../model/boxes";
import type { DrawDoc, DrawNode } from "../model/document";

export interface Boldness {
  /** Share of the first viewport that is dark, a strong colour or a picture, 0..1. */
  ground: number;
  /** Share that is a strong colour (not dark, not a picture). */
  coloured: number;
  /** Share that is a picture. */
  picture: number;
  /** The biggest text against the screen's width. */
  type: number;
  typePx: number;
  /** Elements that overlap a sibling or leave their parent. */
  breaks: number;
  /** 0 balanced … 1 everything on one side. */
  lean: number;
  /** Share of the text that is not inside a card. */
  loose: number;
  /** A picture standing in the middle of the first viewport. */
  centred: boolean;
}

const COLS = 16, ROWS = 12;
/** The first viewport of a screen this wide. */
const foldOf = (w: number) => (w >= 900 ? 900 : 844);

type Paint = "dark" | "colour" | "picture" | "plain";

function paintOf(r: number, g: number, b: number): Paint {
  const max = Math.max(r, g, b) / 255, min = Math.min(r, g, b) / 255, l = (max + min) / 2;
  const s = max === min ? 0 : l > 0.5 ? (max - min) / (2 - max - min) : (max - min) / (max + min);
  if (l < 0.3) return "dark";
  return s > 0.3 && l < 0.85 ? "colour" : "plain";
}

/** What an element paints over its whole box, if anything. */
function painted(n: DrawNode, e: HTMLElement): Paint | null {
  if (n.type === "text") return null;
  if (n.image || n.art || n.src || n.fills?.some((f) => f.kind === "image") || e.tagName === "IMG") return "picture";
  const st = getComputedStyle(e);
  if (Number(st.opacity) < 0.5) return null;
  const image = st.backgroundImage;
  if (image && image !== "none") {
    if (image.includes("url(")) return "picture";
    const stops = [...image.matchAll(/rgba?\([^)]*\)/g)].map((m) => colourOf(m[0])).filter((c): c is Rgb => !!c && c[3] >= 0.5);
    if (stops.length) return paintOf(stops.reduce((a, c) => a + c[0], 0) / stops.length, stops.reduce((a, c) => a + c[1], 0) / stops.length, stops.reduce((a, c) => a + c[2], 0) / stops.length);
  }
  const bg = colourOf(st.backgroundColor);
  return bg && bg[3] >= 0.5 ? paintOf(bg[0], bg[1], bg[2]) : null;
}

export async function boldness(doc: DrawDoc, s: DrawNode): Promise<Boldness> {
  return measured(doc, s, (page, pairs) => {
    const root = page.getBoundingClientRect();
    const fold = Math.min(root.height, foldOf(root.width));
    const shown = pairs.filter((p) => !p.n.hidden);
    // The screen itself is the first layer; later layers are painted over earlier ones.
    const layers = [{ r: root, paint: painted(s, page) }, ...shown.map((p) => ({ r: p.e.getBoundingClientRect(), paint: painted(p.n, p.e) }))].filter((l): l is { r: DOMRect; paint: Paint } => !!l.paint);
    const count: Record<Paint, number> = { dark: 0, colour: 0, picture: 0, plain: 0 };
    for (let i = 0; i < COLS; i++) for (let j = 0; j < ROWS; j++) {
      const x = root.left + ((i + 0.5) / COLS) * root.width, y = root.top + ((j + 0.5) / ROWS) * fold;
      let top: Paint = "plain";
      for (const l of layers) if (x >= l.r.left && x <= l.r.right && y >= l.r.top && y <= l.r.bottom) top = l.paint;
      count[top]++;
    }
    const cells = COLS * ROWS;

    let typePx = 0, breaks = 0, left = 0, right = 0, chars = 0, looseChars = 0, centred = false;
    const mid = root.left + root.width / 2;
    const isCard = (p: { n: DrawNode; e: HTMLElement }) => p.n.type !== "text" && (!!p.n.fill || !!p.n.stroke || !!p.n.fills?.length) && p.e.getBoundingClientRect().width < root.width * 0.9;
    const cards = shown.filter(isCard).map((p) => p.e);
    for (const p of shown) {
      const r = p.e.getBoundingClientRect();
      const inFold = r.top < root.top + fold && r.bottom > root.top;
      if (p.n.type === "text" && p.n.text?.trim()) {
        typePx = Math.max(typePx, parseFloat(getComputedStyle(p.e).fontSize) || 0);
        const n = p.n.text.trim().length;
        chars += n;
        if (!cards.some((c) => c !== p.e && c.contains(p.e))) looseChars += n;
      }
      // Weight: what draws the eye (text, pictures, filled shapes narrower than the screen), by its area each side of the middle.
      const heavy = p.n.type === "text" || painted(p.n, p.e) === "picture" || (isCard(p) && !(p.n.children ?? []).length);
      if (inFold && heavy && r.width < root.width * 0.9) {
        left += Math.max(0, Math.min(r.right, mid) - r.left) * r.height;
        right += Math.max(0, r.right - Math.max(r.left, mid)) * r.height;
      }
      if (p.n.type === "text" || r.width < 24 || r.height < 24) continue;
      // Leaves its parent (not the screen), or runs off the screen's sides.
      const up = p.up?.getBoundingClientRect();
      const out = (b: DOMRect) => r.left < b.left - 2 || r.right > b.right + 2 || r.top < b.top - 2 || r.bottom > b.bottom + 2;
      const leaves = (up && p.up !== page && out(up)) || r.left < root.left - 2 || r.right > root.right + 2;
      // Placed by hand over a sibling that is not its backdrop: an overlap on purpose.
      const over = (!!p.n.absolute || isFree(p.n, "overlap")) && shown.some((q) => q !== p && q.up === p.up && q.n.type !== "text" && (() => {
        const o = q.e.getBoundingClientRect();
        const w = Math.min(r.right, o.right) - Math.max(r.left, o.left), h = Math.min(r.bottom, o.bottom) - Math.max(r.top, o.top);
        const shared = w > 0 && h > 0 ? w * h : 0;
        return shared > r.width * r.height * 0.15 && shared < r.width * r.height * 0.95 && shared < o.width * o.height * 0.95;
      })());
      if (inFold && (leaves || over)) breaks++;
      if (inFold && painted(p.n, p.e) === "picture" && r.width * r.height >= root.width * fold * 0.06) {
        const cx = (r.left + r.right) / 2 - root.left;
        if (cx > root.width * 0.35 && cx < root.width * 0.65) centred = true;
      }
    }
    return {
      ground: (count.dark + count.colour + count.picture) / cells, coloured: count.colour / cells, picture: count.picture / cells,
      type: root.width ? typePx / root.width : 0, typePx: Math.round(typePx), breaks, lean: left + right ? Math.abs(left - right) / (left + right) : 0,
      loose: chars ? looseChars / chars : 1, centred,
    };
  });
}

interface BoldLine { ok: boolean; text: string; idea?: boolean }

const pct = (v: number) => `${Math.round(v * 100)}%`;
/** Shares of the first viewport a colour strategy needs. */
const GROUND = 0.6, DUO = 0.3, BLOCK = 0.12;
/** The biggest text against the width: a giant number, and type as the picture (web / phone). */
const GIANT = { wide: 0.05, phone: 0.12 }, TYPE_IMAGE = { wide: 0.085, phone: 0.18 };
const PHOTO = 0.4;
const LEAN = 0.2;

/** The measures against the concept: FIX lines for a bold concept that the screen does not carry out. */
export function boldLines(c: Concept | undefined, m: Boldness, s: DrawNode): BoldLine[] {
  const facts = `first viewport ${pct(m.ground)} dark, coloured or picture; biggest type ${m.typePx}px (${pct(m.type)} of the width); ${m.breaks} overlapping or breakout element${m.breaks === 1 ? "" : "s"}; weight leans ${pct(m.lean)}; ${pct(m.loose)} of the text off cards`;
  if (!c) return [{ ok: true, idea: true, text: `Boldness: ${facts}` }];
  if (c.bold < 3) return [{ ok: true, idea: true, text: `Concept "${c.name}" is calm, nothing extra asked: ${facts}` }];
  const out: BoldLine[] = [];
  const wide = s.w >= 900;
  if (c.colour === "dark-vivid" || c.colour === "full-colour") {
    const ok = m.ground >= GROUND;
    out.push({ ok, text: ok ? `Concept colour: ${pct(m.ground)} of the first viewport carries the ground` : `Concept colour: the concept is ${c.colour === "full-colour" ? "a full colour ground" : "a deep dark ground"}, but only ${pct(m.ground)} of the first viewport is dark, coloured or picture (${pct(GROUND)} or more): fill the screen itself with $bg and keep cards on $surface; no white or pale page` });
  } else if (c.colour === "duo") {
    const ok = m.coloured + m.picture >= DUO;
    out.push({ ok, text: ok ? `Concept colour: both colours are present (${pct(m.coloured)} of the first viewport)` : `Concept colour: the concept is two contrasting colours, but only ${pct(m.coloured)} of the first viewport is coloured (${pct(DUO)} or more): make $accent and $accent2 big flat shapes behind and between things, not only buttons` });
  } else if (c.colour === "mono-block") {
    const ok = m.coloured >= BLOCK;
    out.push({ ok, text: ok ? `Concept colour: a block of colour takes ${pct(m.coloured)} of the first viewport` : `Concept colour: the concept is one block of colour on black and white, but only ${pct(m.coloured)} of the first viewport is coloured (${pct(BLOCK)} or more): one large rectangle of $accent (a column or a third of the viewport) that carries the message` });
  }
  const need = (t: { wide: number; phone: number }) => (wide ? t.wide : t.phone);
  const px = (share: number) => Math.round(share * s.w);
  const signature: Record<string, () => BoldLine> = {
    "giant-number": () => ({ ok: m.type >= need(GIANT), text: m.type >= need(GIANT) ? `Concept signature: the biggest type is ${m.typePx}px` : `Concept signature: ${SIGNATURE["giant-number"]}, but the biggest type is ${m.typePx}px: set the one number or headline at ${px(need(GIANT))}px or more, straight on the ground` }),
    "type-as-image": () => ({ ok: m.type >= need(TYPE_IMAGE), text: m.type >= need(TYPE_IMAGE) ? `Concept signature: type at ${m.typePx}px is the picture` : `Concept signature: ${SIGNATURE["type-as-image"]}, but the biggest type is ${m.typePx}px: set the headline at ${px(need(TYPE_IMAGE))}px or more with tight leading (lineHeight 0.9), running to the edges` }),
    "full-photo": () => ({ ok: m.picture >= PHOTO, text: m.picture >= PHOTO ? `Concept signature: a picture fills ${pct(m.picture)} of the first viewport` : `Concept signature: ${SIGNATURE["full-photo"]}, but pictures cover ${pct(m.picture)} of it: one Image edge to edge behind the headline (src="photo:<words>", a wash of $bg over it)` }),
    "product-centre": () => ({ ok: m.centred && m.breaks >= 1, text: m.centred && m.breaks >= 1 ? "Concept signature: the product stands in the centre with pieces over it" : `Concept signature: ${SIGNATURE["product-centre"]}, but ${m.centred ? "nothing overlaps it" : "no picture stands in the middle of the first viewport"}: a large Image or object centred (absolute), the headline behind or across it, small tiles round it at different tilts` }),
    "colour-block": () => ({ ok: m.coloured >= BLOCK, text: m.coloured >= BLOCK ? `Concept signature: a block of colour takes ${pct(m.coloured)} of the first viewport` : `Concept signature: ${SIGNATURE["colour-block"]}, but only ${pct(m.coloured)} of the first viewport is coloured: one rectangle of $accent at least ${pct(BLOCK)} of it` }),
  };
  const line = signature[c.signature]?.();
  // The colour-block signature of a mono-block concept is the line above, not a second one.
  if (line && !(c.colour === "mono-block" && c.signature === "colour-block")) out.push(line);
  if (c.bold >= 4) {
    const ok = m.breaks >= 1 || m.lean >= LEAN;
    out.push({ ok, text: ok ? `Concept composition: ${m.breaks} overlapping or breakout element${m.breaks === 1 ? "" : "s"}, weight leans ${pct(m.lean)}` : `Concept composition: everything sits inside its own box and the two halves balance (${pct(m.lean)}): let one element overlap another or leave its card (absolute, a negative gap), or put the weight on one side` });
    if (m.loose < 0.25) out.push({ ok: false, idea: true, text: `Concept composition: ${pct(1 - m.loose)} of the text is inside cards; set the headline or key number straight on the ground` });
  }
  return out;
}
