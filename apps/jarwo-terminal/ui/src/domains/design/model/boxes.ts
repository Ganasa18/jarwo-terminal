// The layout of a screen as named boxes, decided before its colours and content. A box is a
// frame placed by hand on the screen with a mark: what goes in it, when it is seen, and how it
// may leave the grid (tilted, over its neighbours, off the edge). What a box may do is not a
// fault to the checks (domains/design/review/lint.ts, review.ts); every other box stays tidy.
// `waiting` on a screen: its boxes are shown to the owner and wait for approval.
// Pure: no DOM. The operations that write boxes are in layout-ops.ts.
import type { DrawDoc, DrawNode } from "./document";

/** How a box may leave the grid. */
export const FREE = ["tilt", "overlap", "edge"] as const;
export type Free = (typeof FREE)[number];
/** What a box holds. */
export const BOX_KINDS = ["text", "number", "picture", "scene", "chart", "list", "choice", "input", "action", "nav"] as const;
export type BoxKind = (typeof BOX_KINDS)[number];

export interface BoxMark {
  kind?: BoxKind;
  /** Seen first (1), second… */
  rank?: number;
  free?: Free[];
}

/** Kinds of screen people come to quickly and often: tidy is right there. */
const CALM = ["settings", "form", "checkout", "list"];
/** A box leaving the screen by less than this was meant to fit. */
const SLACK = 1;

export const boxesOf = (s: DrawNode): DrawNode[] => (s.children ?? []).filter((c) => !!c.box && !c.hidden);
export const hasBoxes = (s: DrawNode): boolean => boxesOf(s).length > 0;
export const isFree = (n: DrawNode, how?: Free): boolean => (how ? !!n.box?.free?.includes(how) : !!n.box?.free?.length);
/** As round as its size allows: a circle or a pill. */
export const isRound = (n: DrawNode): boolean => Math.min(n.w, n.h) > 0 && (n.radius ?? 0) >= Math.min(n.w, n.h) / 2 - 1;

/** "tilt overlap", "tilt, edge" or a list; "none" or empty: a tidy box. */
export function parseFree(v: unknown): Free[] | undefined {
  const words = (Array.isArray(v) ? v.map(String) : String(v ?? "").split(/[\s,]+/)).map((x) => x.trim().toLowerCase()).filter((x) => x && x !== "none" && x !== "false");
  const wrong = words.find((w) => !(FREE as readonly string[]).includes(w));
  if (wrong) throw new Error(`free="${wrong}": one or more of ${FREE.join(", ")}`);
  return words.length ? FREE.filter((f) => words.includes(f)) : undefined;
}

export function parseKind(v: unknown): BoxKind | undefined {
  const k = String(v ?? "").trim().toLowerCase();
  if (!k || k === "none") return undefined;
  if (!(BOX_KINDS as readonly string[]).includes(k)) throw new Error(`box kind "${k}": one of ${BOX_KINDS.join(", ")}`);
  return k as BoxKind;
}

/** Laid out, and nothing in any box yet. */
export const isBare = (s: DrawNode): boolean => {
  const list = boxesOf(s);
  return list.length > 0 && !list.some((b) => b.children?.length || b.fill || b.gradient || b.fills || b.image || b.art || b.stroke);
};

/** Screens whose boxes wait for the owner. */
export const waitingScreens = (screens: DrawNode[]): DrawNode[] => screens.filter((s) => s.waiting);

const holds = (a: DrawNode, b: DrawNode) => a.x <= b.x + SLACK && a.y <= b.y + SLACK && a.x + a.w >= b.x + b.w - SLACK && a.y + a.h >= b.y + b.h - SLACK;
const meets = (a: DrawNode, b: DrawNode) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > SLACK && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > SLACK;

/** What a tidy box does that only a free one may: out of the screen, over a part of another. */
export function layoutFaults(s: DrawNode): string[] {
  const list = boxesOf(s);
  const out: string[] = [];
  for (const b of list) {
    if (!isFree(b, "edge") && (b.x < -SLACK || b.y < -SLACK || b.x + b.w > s.w + SLACK || b.y + b.h > s.h + SLACK)) out.push(`box "${b.name}" runs off the screen: bring it inside, or free it with "edge" when that is meant`);
    if (!isFree(b, "tilt") && b.rotation) out.push(`box "${b.name}" is tilted ${b.rotation}°: free it with "tilt" when that is meant, or set it straight`);
  }
  list.forEach((a, i) => {
    for (const b of list.slice(i + 1)) {
      // A box whole inside another sits on it (a label on a scene): not a collision.
      if (isFree(a, "overlap") || isFree(b, "overlap") || !meets(a, b) || holds(a, b) || holds(b, a)) continue;
      out.push(`boxes "${a.name}" and "${b.name}" run into each other: move them apart, or free the one on top with "overlap"`);
    }
  });
  return out;
}

/** Every box keeps to the grid on a screen where that reads as stiff. */
export const isStiff = (s: DrawNode): boolean => {
  const list = boxesOf(s);
  return list.length > 2 && !list.some((b) => isFree(b)) && !CALM.includes(s.intent?.type ?? "");
};

export const STIFF = "every box sits square in the grid, so the screen feels stiff. Give it ONE main object or scene from its own subject (the cup, the train, the ticket; not decoration) and let its box leave the grid: free with tilt, overlap or edge. One or two boxes at most; the others stay tidy";

/** A screen's boxes in the order they are seen, for an agent reading the design. */
export function boxLine(s: DrawNode): string {
  const list = boxesOf(s);
  if (!list.length) return "";
  const one = (b: DrawNode) => `${b.name} [${[b.box?.kind, b.box?.rank ? `seen ${b.box.rank}` : "", isFree(b) ? `may ${b.box!.free!.join(", ")}` : ""].filter(Boolean).join("; ")}] ${Math.round(b.x)},${Math.round(b.y)} ${Math.round(b.w)}×${Math.round(b.h)}`;
  const order = [...list].sort((a, b) => (a.box?.rank ?? 99) - (b.box?.rank ?? 99));
  return `  boxes${s.waiting ? " (WAITING for the owner's approval)" : ""}: ${order.map(one).join("; ")}`;
}

/** What is refused on a screen whose boxes wait, and what to do instead. */
export const waitText = (s: DrawNode): string => `the owner has not approved the layout of "${s.name}" yet: show its boxes (kanvas_lihat, then tampilkan_desain with jenis rancangan) and stop until they answer. When they approve in chat: {"op":"approve","screen":"${s.name}","said":"<their words>"}`;

/** The screen that holds a layer. */
export const screenHolding = (doc: DrawDoc, id: string): DrawNode | undefined => {
  const inside = (n: DrawNode): boolean => n.id === id || (n.children ?? []).some(inside);
  return doc.screens.find(inside);
};
