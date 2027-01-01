// A card's results as versions, the one that is used, and what stayed open on
// finished cards (domains/pipeline/versions.rs). No DOM.
import type { CardVersion } from "@shared/api/package-types";
import type { FlowCard } from "@shared/api/types";
import type { Unit } from "./packages";

/** Revisions after the first result (orchestration.rs, MAX_REVISIONS). */
export const REVISIONS = 3;

export const versionName = (i: number): string => (i ? `Revisi ${i}` : "Hasil awal");
/** In the middle of a sentence. */
const inside = (i: number): string => versionName(i).toLowerCase();

export const useVersion = (i: number): string => `Pakai ${inside(i)}`;

/** "6 dari 6 kriteria"; empty when nobody counted. */
export const metText = (v: CardVersion): string => (v.met != null && v.of ? `${v.met} dari ${v.of} kriteria` : "");

/** The version to use: the reviewer's choice, else the most complete one that passes its tests, the latest of equals. */
export function bestVersion(card: FlowCard): number {
  const list = card.versions ?? [];
  if (card.used != null) return card.used;
  if (card.pick != null) return card.pick;
  let best = -1;
  for (const [i, v] of list.entries()) {
    if (v.tests === "failed") continue;
    if (best < 0 || (v.met ?? -1) >= (list[best].met ?? -1)) best = i;
  }
  return best;
}

/** What a card being revised is at: "Revisi 2 dari 3, lanjut dari revisi 1". */
export function revising(card: FlowCard): string {
  const n = card.versions?.length || card.revisions || 0;
  if (!n) return "";
  const at = n > REVISIONS ? versionName(n) : `${versionName(n)} dari ${REVISIONS}`;
  return card.base == null ? at : `${at}, lanjut dari ${inside(card.base)}`;
}

/** Something to choose from. */
export const several = (card: FlowCard): boolean => (card.versions?.length ?? 0) > 1;

/** The card of a unit that holds its versions: the last one of a package worked as one. */
export const versioned = (u: Unit): FlowCard => (u.status === "selesai" ? u.cards.filter((c) => c.used != null).at(-1) : undefined) ?? u.lead;

export interface Open {
  /** The card it is on, and its place there. */
  id: string;
  at: number;
  unit: Unit;
  text: string;
  task: boolean;
}

/** What the unit's finished cards still miss, and nobody accepted. */
export function openOf(u: Unit): Open[] {
  return u.cards.filter((c) => c.status === "selesai").flatMap((c) =>
    (c.left ?? []).flatMap((x, at) => (x.state === "ok" ? [] : [{ id: c.id, at, unit: u, text: x.text, task: x.state === "task" }])));
}

/** All cards are done: what the owner may still have done. Empty while one is not. */
export function atTheEnd(units: Unit[]): Open[] {
  if (!units.length || units.some((u) => u.status !== "selesai")) return [];
  return units.flatMap(openOf).filter((x) => !x.task);
}
