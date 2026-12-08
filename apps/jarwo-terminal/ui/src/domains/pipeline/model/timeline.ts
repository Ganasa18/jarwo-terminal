import type { FlowCard } from "@shared/api/types";

type Issue = Pick<FlowCard, "id" | "estimate" | "deps">;
export type IssueSlot = { start: number; end: number } | "estimate" | "dependency";

function estimateHours(value: string): number | null {
  const parts = value.trim().toLowerCase().match(/^(\d+(?:[.,]\d+)?)\s*(m|min|minutes?|menit|h|hours?|jam|d|days?|hari)$/);
  if (!parts) return null;
  const count = Number(parts[1].replace(",", "."));
  if (!Number.isFinite(count) || count <= 0) return null;
  if (/^m/.test(parts[2])) return count / 60;
  if (/^d|^hari$/.test(parts[2])) return count * 8;
  return count;
}

/** Earliest relative work slots given only the estimates and dependencies. */
export function issueSchedule(cards: Issue[]): Map<string, IssueSlot> {
  const byId = new Map(cards.map((card) => [card.id, card]));
  const slots = new Map<string, IssueSlot>();
  function slot(id: string): IssueSlot {
    const known = slots.get(id);
    if (known) return known;
    const card = byId.get(id);
    if (!card) return "dependency";
    const duration = estimateHours(card.estimate);
    if (duration === null) {
      slots.set(id, "estimate");
      return "estimate";
    }
    // A dependency that leads back here cannot give us a start time.
    slots.set(id, "dependency");
    let start = 0;
    for (const dependency of card.deps) {
      const previous = slot(dependency);
      if (typeof previous === "string") return "dependency";
      start = Math.max(start, previous.end);
    }
    const end = start + duration;
    if (!Number.isFinite(end)) return "dependency";
    const timed = { start, end };
    slots.set(id, timed);
    return timed;
  }
  for (const card of cards) slot(card.id);
  return slots;
}
