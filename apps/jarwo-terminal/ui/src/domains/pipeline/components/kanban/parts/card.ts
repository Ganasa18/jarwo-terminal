// One card on the board, and moving it: into Dikerjakan an agent starts at
// once; with no agent known the owner is asked which (parts/agent-ask.ts).
import { el } from "@shared/helpers/dom";
import { pill } from "@shared/ui/atoms/pill/pill";
import { sessionText } from "@domains/session/components/session-picker";
import type { CardStatus, FlowCard } from "@shared/api/types";
import { agentFor, locked, type KanbanCtx } from "../context";

/** What the card waits for, in a word: its dependencies, an AI review, QA, a revision, the owner. */
function marker(card: FlowCard, cards: FlowCard[]): HTMLElement | null {
  if (card.status === "dikerjakan" && !card.session) {
    // Put in progress before it could start: it starts by itself once these are done (or a session is free).
    const open = card.deps.filter((d) => !cards.some((c) => c.id === d && c.status === "selesai"));
    return el("span", "flow-ai", open.length ? `menunggu ${open.join(", ")}` : "menunggu sesi kosong");
  }
  if (card.status === "review" && card.ai_waiting) return el("span", "flow-ai", "antre AI review");
  if (card.status === "review") return card.reviewer ? el("span", "flow-ai busy", "AI review berjalan") : el("span", "flow-ai owner", "menunggu kamu");
  if (card.status === "qa") return card.tester ? el("span", "flow-ai busy", "dites di VM") : el("span", "flow-ai", "antre QA");
  if (card.status === "dikerjakan" && card.qa_fails) return el("span", "flow-ai warn", `gagal QA ${card.qa_fails}×`);
  if (card.status === "terblokir") return el("span", "flow-ai err", "butuh kamu");
  if (card.status === "dikerjakan" && card.revisions) return el("span", "flow-ai warn", `revisi ${card.revisions}/2`);
  if (card.status === "dikerjakan" && card.retries) return el("span", "flow-ai warn", "dicoba lagi");
  return null;
}

export function cardRow(ctx: KanbanCtx, card: FlowCard, open: () => void): HTMLElement {
  const { store } = ctx;
  const row = ctx.button("", open);
  row.classList.add("flow-card");
  row.dataset.cardId = card.id;
  row.dataset.status = card.status;
  row.classList.toggle("chosen", card.id === ctx.ui.selected);
  const heading = el("div", "flow-line");
  heading.append(pill(card.priority, card.priority === "P0" || card.priority === "P1" ? "warn" : "off"), el("span", "flow-code", card.id));
  row.append(heading, el("b", "", card.title));
  const owner = card.session ? store.session(card.session) : undefined;
  if (card.session) row.append(el("span", "flow-card-session", `${locked(card) ? "Terkunci · " : ""}${owner ? sessionText(store, owner) : "Sesi agen"}`));
  const mark = marker(card, ctx.flow.pipeline.cards);
  if (mark) row.append(mark);
  const meta = el("div", "flow-card-meta");
  for (const label of card.labels) meta.append(el("span", "flow-label", label));
  if (card.deps.length) meta.append(el("span", "flow-code", `↳ ${card.deps.join(" · ")}`));
  if (meta.childElementCount) row.append(meta);
  if (card.estimate) row.append(el("span", "sp-dim", card.estimate));
  return row;
}

/** A card to another lane. Into Dikerjakan with no agent known: one installed agent runs it, more than one are offered. */
export function moveCard(ctx: KanbanCtx, card: FlowCard, status: CardStatus): void {
  const { ui } = ctx;
  if (status === "dikerjakan" && !agentFor(ctx, card)) {
    if (ctx.eligible.length === 1) return void ctx.run(() => ctx.store.backend.flowCardMove(ctx.root, ctx.name, card.id, status, ctx.eligible[0][0]));
    Object.assign(ui, { asking: card.id, askAgent: ctx.eligible[0]?.[0] ?? "", askSave: true });
    return ctx.redraw();
  }
  void ctx.run(() => ctx.store.backend.flowCardMove(ctx.root, ctx.name, card.id, status));
}
