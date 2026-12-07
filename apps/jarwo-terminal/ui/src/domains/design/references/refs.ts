// References: what the owner marked for the agent to learn from (mockups
// kanvas-referensi.png, kanvas-referensi-library.png). A layer or screen with
// `ref`, or anything on a page named References, counts. References stay out of
// exports, presentations and reviews, and the agent cannot change them.
// The library (on this PC, domains/design/refs.rs) is matched by tags from fixed lists,
// so a pick's score explains itself: product 0.5 + platform 0.3 + mood 0.2.
// Equal scores are picked in a seeded order with a bold picture among them (varied).
import { ARCHETYPE_NAMES } from "../agent/archetypes";
import { pageOf, walk, type DrawDoc, type DrawNode } from "../model/document";
import type { Palette } from "./ref-palette";
import { DIRECTIONS } from "../agent/styles";

/** The pages that count as marked, as they did before flags. */
const REFERENCE_PAGES = ["referensi", "References"];
export const MAX_REFERENCES = 8;
export const THRESHOLD = 0.6;

export const isReferencePage = (page: string) => REFERENCE_PAGES.some((p) => p.toLowerCase() === page.trim().toLowerCase());

export const TAGS = {
  product: ["finance", "health", "shopping", "services", "food", "travel", "media", "social", "education", "productivity", "dashboard", "other"],
  platform: ["phone", "tablet", "web", "desktop"],
  mood: ["calm", "warm", "playful", "premium", "bold", "friendly", "serious", "minimal"],
  style: DIRECTIONS.map((d) => d.name),
  density: ["airy", "balanced", "dense"],
  /** How loud the picture is, 1 calm … 5: picks are balanced between safe and bold by it. */
  boldness: ["1", "2", "3", "4", "5"],
  /** The layout it shows (domains/design/agent/archetypes.ts). */
  archetype: ARCHETYPE_NAMES,
} as const satisfies Record<string, readonly string[]>;
export type TagGroup = keyof typeof TAGS;
export type Tags = Partial<Record<TagGroup, string[]>>;
export const TAG_GROUPS = Object.keys(TAGS) as TagGroup[];
const WEIGHTS: Partial<Record<TagGroup, number>> = { product: 0.5, platform: 0.3, mood: 0.2 };

/** The agent's brief: what it takes from each reference, what it leaves, and its own idea. */
export interface Brief {
  /** The one reference followed strongly: palette, type and hero composition (never its whole layout). */
  main?: string;
  from: { ref: string; take: string }[];
  skip: string;
  own: string;
}

/** A reference as the brief shows it: its name and a small picture. */
export interface RefThumb {
  name: string;
  thumb: string;
  /** Its colours as measured, for {op:"tokens", from} and concept cards. */
  palette?: Palette;
}

/** The picture for a reference the brief names: by name, either way round. */
export function thumbFor(list: RefThumb[] | undefined, ref: string): RefThumb | undefined {
  const r = ref.trim().toLowerCase();
  return list?.find((t) => t.name.toLowerCase() === r) ?? list?.find((t) => t.name.toLowerCase().includes(r) || r.includes(t.name.toLowerCase()));
}

export interface LibraryItem {
  id: string;
  name: string;
  tags: Tags;
  /** Tags the agent proposed, not yet confirmed by the owner. */
  suggested?: Tags;
  note?: string;
  source: "owner" | "jarwo";
}

/** Only known tags, lower case, each once. */
export function cleanTags(raw: unknown): Tags {
  const out: Tags = {};
  if (!raw || typeof raw !== "object") return out;
  for (const g of TAG_GROUPS) {
    const v = (raw as Record<string, unknown>)[g];
    // A number is a tag too (boldness: 4).
    const list = (Array.isArray(v) ? v : typeof v === "string" ? v.split(/[,\s]+/) : typeof v === "number" ? [v] : []).map((x) => String(x).trim().toLowerCase());
    const known = [...new Set(list.filter((x) => (TAGS[g] as readonly string[]).includes(x)))];
    if (known.length) out[g] = known;
  }
  return out;
}

/** Tags an argument names that are not on the lists: told back to the agent. */
export function unknownTags(raw: unknown): string[] {
  if (!raw || typeof raw !== "object") return [];
  const out: string[] = [];
  for (const g of TAG_GROUPS) {
    const v = (raw as Record<string, unknown>)[g];
    const list = Array.isArray(v) ? v : typeof v === "string" ? v.split(/[,\s]+/) : [];
    for (const x of list.map((y) => String(y).trim().toLowerCase()).filter(Boolean)) if (!(TAGS[g] as readonly string[]).includes(x)) out.push(`${g} "${x}"`);
  }
  return out;
}

interface Score {
  total: number;
  parts: Partial<Record<TagGroup, number>>;
}

/** How well a picture's tags fit what is wanted: the weight of each group that shares a tag. */
export function score(have: Tags, wanted: Tags): Score {
  const parts: Partial<Record<TagGroup, number>> = {};
  let total = 0;
  for (const [g, w] of Object.entries(WEIGHTS) as [TagGroup, number][]) {
    const hit = (wanted[g] ?? []).some((t) => (have[g] ?? []).includes(t));
    parts[g] = hit ? w : 0;
    total += parts[g]!;
  }
  return { total: Math.round(total * 100) / 100, parts };
}

/** Best first, those at or over the threshold. */
export function matches<T extends { tags: Tags }>(items: T[], wanted: Tags, limit = 4): (T & { score: Score })[] {
  return items
    .map((i) => ({ ...i, score: score(i.tags, wanted) }))
    .filter((i) => i.score.total >= THRESHOLD)
    .sort((a, b) => b.score.total - a.score.total)
    .slice(0, limit);
}

/** How loud a picture is, 1..5: its boldness tag, else read from its mood. */
export function boldnessOf(t: Tags): number {
  const tagged = Number(t.boldness?.[0]);
  if (tagged >= 1 && tagged <= 5) return tagged;
  const mood = t.mood ?? [];
  return mood.includes("bold") ? 4 : mood.includes("playful") || mood.includes("premium") ? 3 : 2;
}

/** Picks that are not the same every time: equal scores in the order `next` gives, and at
 *  least one bold picture (boldness 4+) among them when one passed the threshold. */
export function varied<T extends { tags: Tags; score: Score }>(passed: T[], limit: number, next: () => number): T[] {
  const order = passed.map((p) => ({ p, k: next() })).sort((a, b) => b.p.score.total - a.p.score.total || a.k - b.k).map((x) => x.p);
  const picks = order.slice(0, limit);
  const bold = order.find((p) => boldnessOf(p.tags) >= 4);
  if (bold && picks.length && !picks.some((p) => boldnessOf(p.tags) >= 4)) picks[picks.length - 1] = bold;
  return picks;
}

/** Marked layers and screens, and the screens of a References page, in order. */
export function referenceNodes(doc: DrawDoc): { node: DrawNode; screen: DrawNode }[] {
  const out: { node: DrawNode; screen: DrawNode }[] = [];
  for (const s of doc.screens) {
    if (!s.ref && isReferencePage(pageOf(doc, s)) && !pictureOnly(s)) {
      // A board on the References page: its pictures, each as it is; a board without any counts whole.
      const pictures: DrawNode[] = [];
      walk(s.children ?? [], (n) => {
        if (pictureOnly(n)) pictures.push(n);
      });
      out.push(...(pictures.length ? pictures : [s]).map((node) => ({ node, screen: s })));
      continue;
    }
    if (s.ref || isReferencePage(pageOf(doc, s))) {
      out.push({ node: s, screen: s });
      continue;
    }
    walk(s.children ?? [], (n) => {
      if (n.ref && !out.some((o) => o.node.id === n.id)) out.push({ node: n, screen: s });
    });
  }
  return out;
}

/** Every layer the agent may not change: references and what is in them. */
export function protectedIds(doc: DrawDoc): Set<string> {
  const out = new Set<string>();
  for (const { node, screen } of referenceNodes(doc)) walk([isReferencePage(pageOf(doc, screen)) ? screen : node], (n) => out.add(n.id));
  return out;
}

/** A screen that is, or is all on, a reference: left out of exports and reviews. */
export const isReferenceScreen = (doc: DrawDoc, s: DrawNode) => !!s.ref || isReferencePage(pageOf(doc, s));

/** The screens that are the design itself. */
export const designScreens = (doc: DrawDoc) => doc.screens.filter((s) => !isReferenceScreen(doc, s));

export const hasReferences = (doc: DrawDoc) => referenceNodes(doc).length > 0;

/** A layer that is only a picture: the picture is the reference as it is. */
export const pictureOnly = (n: DrawNode): string | null => (n.image && !(n.children ?? []).length ? n.image : null);

export function briefText(b: Brief): string {
  return [b.main ? `Main reference: ${b.main}` : "", ...b.from.map((f) => `From ${f.ref}: ${f.take}`), b.skip ? `Not taken: ${b.skip}` : "", `Its own: ${b.own}`].filter(Boolean).join("\n");
}

/** A brief from an op, or why it is not one. */
export function parseBrief(o: { main?: unknown; from?: unknown; skip?: unknown; own?: unknown }, refs: number): Brief {
  const from = (Array.isArray(o.from) ? o.from : []).map((f) => ({ ref: String((f as Record<string, unknown>)?.ref ?? "").trim(), take: String((f as Record<string, unknown>)?.take ?? "").trim() })).filter((f) => f.ref && f.take);
  const own = String(o.own ?? "").trim();
  if (!own) throw new Error("brief needs own: one idea of this product's own");
  const main = String(o.main ?? "").trim();
  if (refs && !from.length && !main) throw new Error('brief needs main (the one reference you follow strongly) or from: [{ref, take}] (what you take from the others: palette, density, type or ornament)');
  return { ...(main ? { main } : {}), from, skip: String(o.skip ?? "").trim(), own };
}

/** Built-in examples: Jarwo's own screens that pass kanvas_nilai, the quality bar when nothing of the owner's fits. */
export const BUILT_IN: (LibraryItem & { file: string })[] = [
  { id: "jarwo-kas-home", name: "Kas home (light)", file: "design-examples/kas-home-light.webp", source: "jarwo", tags: { product: ["finance"], platform: ["phone"], mood: ["calm", "premium"], style: ["fintech"], density: ["airy"] } },
  { id: "jarwo-kas-analytics", name: "Kas analytics (light)", file: "design-examples/kas-analytics-light.webp", source: "jarwo", tags: { product: ["finance", "dashboard"], platform: ["phone"], mood: ["calm"], style: ["fintech"], density: ["balanced"] } },
  { id: "jarwo-kas-home-dark", name: "Kas home (dark)", file: "design-examples/kas-home-dark.webp", source: "jarwo", tags: { product: ["finance"], platform: ["phone"], mood: ["premium", "bold"], style: ["fintech"], density: ["airy"] } },
  { id: "jarwo-kas-analytics-dark", name: "Kas analytics (dark)", file: "design-examples/kas-analytics-dark.webp", source: "jarwo", tags: { product: ["finance", "dashboard"], platform: ["phone"], mood: ["premium"], style: ["fintech"], density: ["balanced"] } },
];

export function tagsText(t: Tags): string {
  return TAG_GROUPS.filter((g) => t[g]?.length).map((g) => `${g}: ${t[g]!.join(", ")}`).join("; ");
}

/** The design without its references: what is exported and presented. */
export function withoutReferences(doc: DrawDoc): DrawDoc {
  const copy: DrawDoc = JSON.parse(JSON.stringify(doc));
  copy.screens = designScreens(copy);
  const prune = (list: DrawNode[] | undefined): DrawNode[] | undefined => list?.filter((n) => !n.ref).map((n) => ({ ...n, children: prune(n.children) }));
  for (const s of copy.screens) s.children = prune(s.children);
  return copy;
}
