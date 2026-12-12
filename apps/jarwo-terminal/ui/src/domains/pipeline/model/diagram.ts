// The Workflow diagram's data (components/kanban/parts/workflow-diagram.ts): which
// stage hub each card hangs off, the next cards in the queue, where a card's node
// sits around its hub, and how a log line is coloured in the terminal.
import type { CardStatus, FlowCard } from "@shared/api/types";

export type Hub = "q" | "run" | "rev" | "qa" | "done";

/** The hub a card is attached to; blocked cards stay at Dikerjakan, in red. */
export function hubOf(status: CardStatus): Hub {
  if (status === "review") return "rev";
  if (status === "qa") return "qa";
  if (status === "selesai") return "done";
  if (status === "backlog") return "q";
  return "run";
}

export interface QueueItem {
  card: FlowCard;
  /** The unfinished card it waits on, if any. */
  waits: string;
}

/** The backlog in the order it will run: ready cards first, then those still waiting. */
export function queueOrder(cards: FlowCard[], ready: string[]): QueueItem[] {
  const done = new Set(cards.filter((c) => c.status === "selesai").map((c) => c.id));
  const known = new Set(cards.map((c) => c.id));
  const items = cards.filter((c) => c.status === "backlog").map((card) => ({ card, waits: card.deps.find((d) => known.has(d) && !done.has(d)) ?? "" }));
  const rank = (i: QueueItem) => (ready.includes(i.card.id) ? 0 : i.waits ? 1 : 2);
  return items.sort((a, b) => rank(a) - rank(b));
}

export interface Box { x: number; y: number; w: number; h: number }

/** Where the i-th card of a hub sits: alternating above and below it, moving outwards. */
export function slot(hub: Box, i: number, node: { w: number; h: number }): { x: number; y: number } {
  const below = i % 2 === 1;
  const ring = i >> 1;
  const centre = hub.y + hub.h / 2;
  const x = hub.x + hub.w / 2 - node.w / 2 + (ring ? (below ? 70 : -70) + ring * 20 : 0);
  const reach = hub.h / 2 + 64 + ring * (node.h + 44);
  return { x, y: below ? centre + reach : centre - reach - node.h };
}

export type LogTone = "err" | "wait" | "ok" | "orc" | "";

/** The colour of a log line: errors red, waits and revisions yellow, passes green. */
export function logTone(event: string, source: string): LogTone {
  if (/terblokir|gagal|berhenti/i.test(event)) return "err";
  if (/revisi|limit|kuota|dijeda|tunggu/i.test(event)) return "wait";
  if (/selesai|lolos|disetujui/i.test(event)) return "ok";
  return source === "Orchestrator" ? "orc" : "";
}

/** A log time ("HH:MM:SS", UTC as the backend writes it) in local time. */
export function localTime(utc: string, offsetMinutes: number): string {
  const parts = /^(\d{2}):(\d{2}):(\d{2})$/.exec(utc);
  if (!parts) return utc;
  const day = 24 * 60;
  const minutes = (((Number(parts[1]) * 60 + Number(parts[2]) + offsetMinutes) % day) + day) % day;
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}:${parts[3]}`;
}
