// Dealing concept cards for a design (domains/design/agent/concepts.ts has the rules): after kanvas_referensi
// on a design with no screens yet, and whenever kanvas_gaya is asked with konsep. The
// workspace's memory is the designs themselves: each keeps the concept it picked, and the
// newest three are what a new deal stays apart from, so nothing extra is stored.
import type { Backend } from "@app/backend";
import { dealConcepts, fingerprint, kindFor, offerText } from "./concepts";
import { normalize, type DrawDoc } from "../model/document";
import { strategyOf, type Palette } from "../references/ref-palette";
import { designScreens } from "../references/refs";

/** Designs looked at for their concept, newest first. */
const LOOK_BACK = 8;
const REMEMBERED = 3;

/** Fingerprints of the concepts of the workspace's last designs, newest first. */
async function recentConcepts(backend: Backend, root: string, except: string): Promise<string[]> {
  const list = (await backend.designs(root).catch(() => [])).filter((d) => d.name !== except).sort((a, b) => b.modified_ms - a.modified_ms).slice(0, LOOK_BACK);
  const out: string[] = [];
  for (const d of list) {
    if (out.length >= REMEMBERED) break;
    const concept = await backend.designDocLoad(root, d.name).then((doc) => normalize(doc).concept).catch(() => undefined);
    if (concept) out.push(fingerprint(concept));
  }
  return out;
}

interface DealArgs {
  pola?: unknown;
  platform?: unknown;
  /** The references are the owner's own for this design: every card keeps their colours. */
  owner?: boolean;
  /** Asked for by name (kanvas_gaya konsep): deal even when the design already has screens. */
  force?: boolean;
  /** gelap: the owner asked for a dark look; otherwise no card has a dark ground. */
  dark?: unknown;
}

/** Deals three cards into `doc.conceptOffer` and returns them as text; "" when the design is past that step. */
export async function dealInto(backend: Backend, root: string, name: string, doc: DrawDoc, a: DealArgs): Promise<string> {
  if (!a.force && (designScreens(doc).length || doc.concept)) return "";
  const platform = typeof a.platform === "string" ? a.platform.trim().toLowerCase() : undefined;
  const kind = kindFor(doc.product, platform, typeof a.pola === "string" ? a.pola : doc.conceptOffer?.cards[0]?.kind);
  const recent = await recentConcepts(backend, root, name);
  const withPalette = (doc.refThumbs ?? []).filter((t): t is { name: string; thumb: string; palette: Palette } => !!t.palette);
  // The best match leads; the second card takes the loudest of the others, when one is.
  const loud = withPalette.slice(1).find((t) => strategyOf(t.palette) !== "neutral-accent");
  const refs = withPalette.length ? [withPalette[0], ...(loud ? [loud] : withPalette.slice(1, 2))] : [];
  const seed = doc.conceptOffer?.seed ?? Math.floor(Math.random() * 0xffffffff);
  const dark = a.dark === undefined ? !!doc.conceptOffer?.dark : a.dark === true || a.dark === "true";
  doc.conceptOffer = dealConcepts({ kind, product: doc.product, seed, round: doc.conceptOffer ? doc.conceptOffer.round + 1 : 0, recent, refs, owner: a.owner, dark });
  return offerText(doc.conceptOffer, kind, recent.length);
}
