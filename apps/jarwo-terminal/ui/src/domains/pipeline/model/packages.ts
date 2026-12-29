// Cards of one module worked as one package by one agent, one review and one
// QA run (domains/pipeline/package.rs). No DOM.
import type { FlowCard, FlowPackage } from "@shared/api/types";

/** A lane's cards by package, at the place of the package's first one; a card of none stands alone. */
export function packed(items: FlowCard[], packages: FlowPackage[]): { pack: FlowPackage | null; cards: FlowCard[] }[] {
  const out: { pack: FlowPackage | null; cards: FlowCard[] }[] = [];
  for (const card of items) {
    const pack = packages.find((p) => p.cards.includes(card.id)) ?? null;
    const at = pack && out.find((x) => x.pack === pack);
    if (at) at.cards.push(card);
    else out.push({ pack, cards: [card] });
  }
  return out;
}

/** Which of the package's cards these are: "2 / 4", "3–4 / 4", "1, 3 / 4"; all of them: "4 / 4". */
export function places(pack: FlowPackage, cards: FlowCard[]): string {
  if (cards.length === pack.cards.length) return `${cards.length} / ${cards.length}`;
  const at = cards.map((c) => pack.cards.indexOf(c.id) + 1).sort((a, b) => a - b);
  const runs: [number, number][] = [];
  for (const n of at) {
    const last = runs.at(-1);
    if (last && last[1] === n - 1) last[1] = n;
    else runs.push([n, n]);
  }
  return `${runs.map(([a, b]) => (a === b ? `${a}` : `${a}–${b}`)).join(", ")} / ${pack.cards.length}`;
}

/** The later card this one is reviewed together with, or whose QA run tests it too. */
export function goesWith(card: FlowCard, cards: FlowCard[]): FlowCard | undefined {
  if (card.status === "review") return cards.find((c) => c.status !== "selesai" && c.chain?.includes(card.id));
  if (card.status === "qa") return cards.find((c) => c.status === "qa" && c.qa_with?.includes(card.id));
  return undefined;
}
