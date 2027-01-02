// The concept step (docs/buddy/ANALISA-VARIASI-DESAIN.md §5B): before tokens and screens a
// design picks a visual concept from three cards the tool deals. A card is a point on four
// axes (colour strategy, type character, density, one signature element) plus a layout
// archetype. The three differ from each other and from the workspace's last designs, and a
// seed kept in the design makes the same request draw different cards each time, so designs
// stop converging on "light, warm neutral, one accent, cards".
// Pure: no DOM and no backend, so it runs in node tests. domains/design/agent/agent-concept.ts deals and saves.
import { ARCHETYPES, archetype, type Archetype } from "./archetypes";
import { hasDark, type DrawDoc } from "../model/document";
import { strategyOf, tokensFromPalette, type Palette } from "../references/ref-palette";
import { DIRECTIONS, direction, type Direction } from "./styles";
import { HAND_FONTS, POSTER_FONTS } from "../render/fonts";
import { exampleHint } from "./examples";

export const COLOUR = {
  "neutral-accent": "a neutral ground with one accent",
  "dark-vivid": "a deep dark ground with one vivid accent",
  "full-colour": "a full colour ground, no white page",
  duo: "two contrasting colours, both present",
  "mono-block": "black and white with one block of colour",
} as const;
export type ColourKey = keyof typeof COLOUR;

export const TYPE = {
  serif: "serif display",
  grotesk: "tight grotesk",
  condensed: "condensed capitals",
  mono: "technical mono",
  rounded: "friendly rounded",
} as const;
export type TypeKey = keyof typeof TYPE;

export const SIGNATURE = {
  "giant-number": "one number or headline set very large",
  "full-photo": "a photograph filling the first viewport",
  "product-centre": "the product in the centre, other pieces round it",
  "colour-block": "one large block of colour",
  "type-as-image": "type so large it is the picture",
} as const;
type SignatureKey = keyof typeof SIGNATURE;

export type Density = "airy" | "dense";

export interface Concept {
  /** "A", "B" or "C" as dealt. */
  card: string;
  /** "<direction> · <archetype>". */
  name: string;
  direction: string;
  colour: ColourKey;
  type: TypeKey;
  density: Density;
  signature: SignatureKey;
  /** The kind of screen it was dealt for (a pattern name) and the layout picked for it. */
  kind: string;
  archetype: string;
  /** 1 calm … 5 loud: from 3 up kanvas_nilai holds the screens to it. */
  bold: number;
  /** A reference whose measured palette gives the colours (its name as kanvas_referensi listed it). */
  ref?: string;
  why?: string;
}

export interface ConceptOffer {
  cards: Concept[];
  /** Kept for the design: the next deal goes on from it. */
  seed: number;
  round: number;
  /** The card to start from unless the owner's words point elsewhere. */
  suggested: string;
  /** The owner asked for a dark design: dark grounds may be dealt (kept for the next deal). */
  dark?: boolean;
}

/** What a later design is kept apart from. */
export const fingerprint = (c: Pick<Concept, "colour" | "type" | "archetype">) => `${c.colour}|${c.type}|${c.archetype}`;

/** Two of the three parts shared: too close to offer again. */
export function alike(a: string, b: string): boolean {
  const x = a.split("|"), y = b.split("|");
  return x.filter((v, i) => v && v === y[i]).length >= 2;
}

/** Of three cards, how many are bold (boldness 4 or 5). The owner asked why results were timid
 *  (2026-11-10), so two of three; 1 gives the balanced deal. */
const BOLD_CARDS = 2;
const RECENT = 3;

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(list: T[], next: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** The first of `list` that passes the most of `wishes`, dropping wishes from the end until one does. */
function prefer<T>(list: T[], wishes: ((x: T) => boolean)[]): T | undefined {
  for (let keep = wishes.length; keep >= 0; keep--) {
    const hit = list.find((x) => wishes.slice(0, keep).every((w) => w(x)));
    if (hit) return hit;
  }
  return undefined;
}

/** The kind of screen a design starts with, when the agent does not say. */
export function kindFor(product: string | undefined, platform: string | undefined, pola?: string): string {
  const p = String(pola ?? "").trim().toLowerCase();
  if (p) return p;
  if (product === "dashboard") return "dashboard";
  return platform === "web" || platform === "desktop" ? "landing" : "home";
}

const SIGNATURES_FOR: Record<string, SignatureKey[]> = {
  dashboard: ["giant-number", "colour-block", "type-as-image"],
  landing: ["giant-number", "full-photo", "product-centre", "colour-block", "type-as-image"],
  home: ["giant-number", "full-photo", "colour-block", "product-centre"],
};

interface DealInput {
  kind: string;
  product?: string;
  seed: number;
  round?: number;
  /** Fingerprints of the workspace's last designs, newest first. */
  recent?: string[];
  /** References with a measured palette, best first; `owner` when the owner marked them for this design. */
  refs?: { name: string; palette: Palette }[];
  owner?: boolean;
  /** The owner asked for a dark look. Without it no card has a dark ground: designs came out
   *  black when nobody asked (the owner, 2026-11-10). */
  dark?: boolean;
}

export function dealConcepts(input: DealInput): ConceptOffer {
  const round = input.round ?? 0;
  const next = rng(input.seed + round * 7919);
  const recent = (input.recent ?? []).slice(0, RECENT);
  const layouts = shuffled(ARCHETYPES[input.kind] ?? [], next);
  const styles = shuffled(DIRECTIONS, next);
  const signatures = shuffled(SIGNATURES_FOR[input.kind] ?? (Object.keys(SIGNATURE) as SignatureKey[]), next);
  // A dark reference from the library does not make the design dark; the owner's own does.
  const refs = (input.refs ?? []).filter((r) => input.dark || input.owner || strategyOf(r.palette) !== "dark-vivid");
  const cards: Concept[] = [];
  const habit = (d: Direction) => !!input.product && d.products.includes(input.product);
  // Card A is the calm one in a balanced deal; in a bold deal only the first card may be calm.
  const wants: { bold: boolean; wild: boolean }[] = [{ bold: BOLD_CARDS >= 3, wild: false }, { bold: BOLD_CARDS >= 2, wild: false }, { bold: true, wild: true }];

  wants.forEach((want, i) => {
    const ref = input.owner ? refs[0] : i < 2 ? refs[i] : undefined;
    const taken = (key: "colour" | "type" | "archetype" | "direction") => cards.map((c) => c[key]);
    const fresh = (colour: string, type: string, layout: string) => !recent.some((r) => alike(r, `${colour}|${type}|${layout}`));
    const refColour = ref ? strategyOf(ref.palette) : undefined;
    // Wishes in order of weight: the last ones are given up first when nothing passes them all.
    const layout = prefer<Archetype>(layouts, [
      (a) => !taken("archetype").includes(a.name),
      (a) => !recent.some((r) => r.split("|")[2] === a.name),
      (a) => (want.bold ? a.bold >= 3 : a.bold <= 2),
    ]);
    const style = prefer<Direction>(styles, [
      (d) => !!input.dark || d.colour !== "dark-vivid",
      (d) => !taken("direction").includes(d.name),
      (d) => fresh(refColour ?? d.colour, d.type, layout?.name ?? ""),
      // A reference gives the colours: the direction then only brings type, shape and detail.
      (d) => (refColour ? true : want.bold ? d.bold >= 4 : d.bold <= 2),
      (d) => (refColour ? true : !taken("colour").includes(d.colour)),
      (d) => !taken("type").includes(d.type),
      (d) => (want.wild ? !habit(d) : habit(d) || !input.product),
    ])!;
    const colour = refColour ?? style.colour;
    const signature = (layout?.signature as SignatureKey | undefined) ?? prefer<SignatureKey>(signatures, [(s) => !cards.some((c) => c.signature === s), (s) => (colour === "mono-block" ? s === "colour-block" || s === "type-as-image" : true)])!;
    const bold = Math.max(1, Math.min(5, Math.round(((refColour ? (refColour === "neutral-accent" ? 2 : 4) : style.bold) + (layout?.bold ?? style.bold)) / 2 + (want.bold ? 0.5 : 0))));
    cards.push({
      card: "ABC"[i], name: `${ref ? `after ${ref.name}` : style.name}${layout ? ` · ${layout.name}` : ""}`, direction: style.name, colour, type: style.type,
      density: layout?.name === "status-wall" || style.name === "ops-mono" ? "dense" : next() < 0.35 ? "dense" : "airy",
      signature, kind: input.kind, archetype: layout?.name ?? "", bold, ...(ref ? { ref: ref.name } : {}),
    });
  });
  // Where to start: a bold card more often than the calm one, by the seed.
  const weights = cards.map((c) => (c.bold >= 4 ? 2 : 1));
  let at = next() * weights.reduce((a, b) => a + b, 0);
  const suggested = cards.find((_, i) => (at -= weights[i]) < 0)?.card ?? "B";
  return { cards, seed: input.seed, round, suggested, ...(input.dark ? { dark: true } : {}) };
}

function cardLine(c: Concept): string {
  const d = direction(c.direction);
  const colours = c.ref ? `colours measured from "${c.ref}"` : d ? `${d.tokens.bg[0]} ground, ${d.tokens.accent[0]} accent` : "";
  const layout = archetype(c.kind, c.archetype);
  return `${c.card}. ${c.name} (boldness ${c.bold}/5)\n   colour: ${COLOUR[c.colour]} (${colours}); type: ${TYPE[c.type]}${d ? ` (${d.fonts.display} + ${d.fonts.body})` : ""}; density: ${c.density}; signature: ${SIGNATURE[c.signature]}${layout ? `\n   layout: ${layout.label}` : ""}`;
}

/** The cards as the agent reads them. */
export function offerText(o: ConceptOffer, kind: string, skipped: number): string {
  return [
    `Concept cards for this design (${kind}). Pick ONE before tokens and screens with {"op":"concept","pick":"${o.suggested}","why":"…"}: it applies its tokens and gives its layout. Start from ${o.suggested} unless the owner's words point to another card; do not fall back on the calmest out of habit.`,
    ...o.cards.map(cardLine),
    skipped ? `Kept apart from the last ${skipped} design${skipped > 1 ? "s" : ""} in this workspace, so this one does not repeat them.` : "",
    `Other cards: kanvas_gaya with desain and konsep="${kind}" deals three new ones.`,
  ].filter(Boolean).join("\n");
}

/** What kanvas_nilai will hold the screens to, in words (domains/design/review/bold.ts measures them). */
function demandsText(c: Concept): string {
  if (c.bold < 3) return "A calm concept: kanvas_nilai asks nothing extra of it.";
  const ground = { "neutral-accent": "", "dark-vivid": "the first viewport mostly dark ($bg on the screen itself)", "full-colour": "the first viewport mostly the ground colour ($bg on the screen itself, not white)", duo: "both colours as large shapes in the first viewport", "mono-block": "one large block of $accent in the first viewport" }[c.colour];
  return `kanvas_nilai holds every screen to this concept: ${[ground, SIGNATURE[c.signature], c.bold >= 4 ? "something that overlaps or leaves its box, or a layout that leans to one side" : ""].filter(Boolean).join("; ")}.`;
}

/** op concept: the card the agent names (its letter, its name or its direction) becomes the
 *  design's concept, and its tokens are applied. Returns notes for the agent. */
export function applyConcept(doc: DrawDoc, o: { pick?: unknown; card?: unknown; name?: unknown; why?: unknown }): string[] {
  const offer = doc.conceptOffer;
  if (!offer?.cards.length) throw new Error('no concept cards yet: call kanvas_referensi for this design (or kanvas_gaya with desain and konsep), then {"op":"concept","pick":"A|B|C"}');
  const wanted = String(o.pick ?? o.card ?? o.name ?? "").trim().toLowerCase();
  const c = offer.cards.find((x) => x.card.toLowerCase() === wanted) ?? offer.cards.find((x) => x.name.toLowerCase() === wanted || x.direction === wanted) ?? offer.cards.find((x) => wanted && x.name.toLowerCase().includes(wanted));
  if (!c) throw new Error(`concept needs pick: one of ${offer.cards.map((x) => `${x.card} (${x.name})`).join(", ")}`);
  const d = direction(c.direction)!;
  doc.concept = { ...c, ...(String(o.why ?? "").trim() ? { why: String(o.why).trim().slice(0, 300) } : {}) };
  doc.tokens ??= {};
  // One mode unless the design already has a dark one: dark mode is made only when the owner asks.
  const keepDark = hasDark(doc);
  const put = (name: string, [light, dark]: [string, string]) => (doc.tokens![name] = keepDark ? { light, dark } : { light });
  for (const [name, pair] of Object.entries(d.tokens)) put(name, pair);
  for (const [name, v] of Object.entries(d.numbers)) (doc.numbers ??= {})[name] = { light: v };
  Object.assign((doc.styles ??= {}), d.styles);
  const palette = c.ref ? doc.refThumbs?.find((t) => t.name === c.ref)?.palette : undefined;
  if (palette) for (const [name, pair] of Object.entries(tokensFromPalette(palette))) put(name, pair);
  const layout = archetype(c.kind, c.archetype);
  return [
    `Concept ${c.card}: ${c.name}. Tokens applied (${Object.keys(d.tokens).map((k) => `$${k}`).join(", ")}${palette ? `, colours from "${c.ref}"` : ""}), text styles ${Object.keys(d.styles).join(", ")}, fonts ${d.fonts.display} + ${d.fonts.body}. One value per colour (no dark mode unless the owner asks for one): fill each screen with $bg.`,
    `Detail: ${d.notes}`,
    layout ? `Layout for the ${c.kind}: ${layout.label}. ${layout.notes.join(" ")} Its parts: ${layout.skeleton}` : "",
    `Next: op layout for the first screen. Turn these parts into named boxes placed by hand (not one column of cards), and take one idea from the product's own subject as the main object or scene: that box may leave the grid (free: tilt, overlap, edge), the others stay tidy.`,
    `The one big word, price or number may have a poster face of its own (${POSTER_FONTS.slice(0, 8).join(", ")}…), a short note a hand (${HAND_FONTS.slice(0, 3).join(", ")}…); small text stays in ${d.fonts.body}.`,
    exampleHint(doc.product),
    demandsText(c),
  ].filter(Boolean);
}

/** One line for kanvas_baca. */
export const conceptLine = (c: Concept) => `Concept: ${c.name} (${COLOUR[c.colour]}; ${TYPE[c.type]}; ${c.density}; ${SIGNATURE[c.signature]}; boldness ${c.bold}/5)${c.why ? `: ${c.why}` : ""}`;
