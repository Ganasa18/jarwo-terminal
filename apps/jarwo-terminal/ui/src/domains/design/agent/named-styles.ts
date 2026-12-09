// The looks an owner names in plain words ("bikin yang swiss", "neo brutalism", "wabi sabi"):
// each one starts from a style direction (./styles.ts) and says in words what makes it that look,
// so the agent carries it out instead of falling back to the generic card (kanvas_gaya with gaya).
import { direction } from "./styles";
import BUILTIN from "./named-styles.json";

export interface NamedStyle {
  name: string;
  /** Other words people use for it. */
  also?: string[];
  /** The direction whose tokens and fonts it starts from. */
  base: string;
  /** What makes it this look, built with canvas features. */
  look: string;
  /** Products it suits (the owner can change it in Setelan › Gaya desain). */
  fits?: string[];
  /** Kept from agents' suggestions (still found when the owner names it). */
  hidden?: boolean;
}

/** The built-in looks: one list for the canvas and the backend (domains/settings/design_styles.rs). */
export const NAMED_STYLES: NamedStyle[] = BUILTIN;

/** The looks in use: the built-in ones until Setelan › Gaya desain is read, then the owner's. */
let current: NamedStyle[] = NAMED_STYLES;

/** How many looks may be mixed (Setelan › Gaya desain); the first is the main one. */
let mix = 3;

/** The owner's list (changed, hidden and their own looks), from Setelan › Gaya desain. */
export function useNamedStyles(list: NamedStyle[], mixed = mix): void {
  current = list.length ? list : NAMED_STYLES;
  mix = Math.min(3, Math.max(1, mixed));
}

export const namedStyles = (): NamedStyle[] => current;
export const mixMax = (): number => mix;

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const bare = (s: string) => key(s).replace(/(design|aesthetic|ui|style)$/, "");

/** The named look the owner's word means, if any ("swiss", "Neo brutalism", "y2k"). */
export function namedStyle(word: string): NamedStyle | undefined {
  const w = key(word);
  if (!w) return undefined;
  return current.find((s) => [s.name, ...(s.also ?? [])].some((n) => key(n) === w || bare(n) === w || bare(n) === bare(word)));
}

/** Looks to suggest for a product (a tag from references/refs.ts): those whose direction is a habit for
 *  it, one per direction so they differ, then one from outside as the wild card. The first is the advice. */
export function suggestLooks(product: string, n = 4): NamedStyle[] {
  const p = product.trim().toLowerCase();
  const out: NamedStyle[] = [];
  const bases = new Set<string>();
  const offered = current.filter((s) => !s.hidden);
  for (const s of offered) {
    if (out.length >= n - 1) break;
    if (!(s.fits?.length ? s.fits : direction(s.base)?.products ?? []).includes(p) || bases.has(s.base)) continue;
    out.push(s);
    bases.add(s.base);
  }
  for (const s of offered) {
    if (out.length >= n) break;
    if (bases.has(s.base)) continue;
    out.push(s);
    bases.add(s.base);
  }
  return out;
}

/** For the agent: the list, the looks to suggest for a product, or one look in full with the direction it starts from. */
export function namedStylesText(word?: string, product?: string): string {
  if (!word?.trim() && product?.trim()) {
    const looks = suggestLooks(product);
    const list = looks.map((s, i) => `- ${s.name}${i === 0 ? " (advice)" : ""}: ${s.look}`).join("\n");
    return `Looks to offer the owner for ${product.trim()} (ask once, in their language and plain words: what each looks and feels like, not only its name; the first is your advice; add "up to you"):\n${list}\nThen kanvas_gaya with gaya for the one they pick.`;
  }
  if (!word?.trim()) return `Looks the owner may name (kanvas_gaya with gaya for one in full):\n${current.filter((s) => !s.hidden).map((s) => `- ${s.name}: ${s.look.split(",")[0]}`).join("\n")}`;
  const s = namedStyle(word);
  if (!s) throw new Error(`no look "${word}": ${current.map((x) => x.name).join(", ")}`);
  const d = direction(s.base) ?? direction("editorial")!;
  return `# ${s.name}\nLook: ${s.look}.\nStart: {"op":"tokens","direction":"${s.base}"} (${d.fonts.display} + ${d.fonts.body}), then change tokens and fonts until it has this look; the owner's word wins over the concept card. Hold it to the 12 principles like any design.`;
}
