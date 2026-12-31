// One card on the board: an issue, or the issues worked as one. Flat: a title,
// what is in it, what it waits for, and who works on it. Into Dikerjakan an
// agent starts at once; with no agent known the owner is asked which
// (parts/agent-ask.ts).
import { el } from "@shared/helpers/dom";
import type { CardStatus, FlowCard, FlowOpened } from "@shared/api/types";
import { moved, note, people, worked, type Note, type Unit } from "../../../model/packages";
import { agentFor, type KanbanCtx } from "../context";
import { agentLines, shown } from "./who";

/** Issues a card lists before "n issue lagi". */
const ROWS = 4;

/** "ISS-013" in a list of its own card: the number is enough. */
const short = (id: string) => /(\d+)$/.exec(id)?.[1] ?? id;

/** The rows a card shows: around the one at work when there are more than fit. */
function listed(u: Unit): FlowCard[] {
  const at = u.status === "selesai" ? 0 : Math.max(0, Math.min(u.cards.indexOf(u.lead) - 1, u.cards.length - ROWS));
  return u.cards.slice(at, at + ROWS);
}

/** ✓ its own work is done, ● at work now, ! it needs the owner. */
export function mark(card: FlowCard): HTMLElement {
  const [sign, tone] = worked(card) ? ["✓", "ok"] : card.status === "terblokir" ? ["!", "ask"] : card.status === "dikerjakan" && card.session ? ["●", "on"] : ["", ""];
  return el("i", `flow-mark no-i18n ${tone}`, sign);
}

export function noteLine(n: Note): HTMLElement {
  const box = el("div", `flow-note${n.tone ? ` c-${n.tone}` : ""}`);
  box.append(el("span", "", n.text));
  if (n.why) box.append(el("small", "", n.why));
  return box;
}

export function unitCard(ctx: KanbanCtx, u: Unit, open: () => void): HTMLElement {
  const { store, flow } = ctx;
  const box = ctx.button("", open);
  box.classList.add("flow-card");
  box.dataset.cardId = u.lead.id;
  box.dataset.status = u.status;
  box.classList.toggle("chosen", u.cards.some((c) => c.id === ctx.ui.selected));
  const head = el("div", "flow-card-h");
  head.append(el("b", "no-i18n", u.name), u.cards.length > 1 ? el("small", "", `Gabungan ${u.cards.length} issue`) : el("small", "no-i18n", u.lead.id));
  box.append(head);
  if (u.cards.length > 1) {
    const list = el("div", "flow-card-list");
    const rows = listed(u);
    for (const card of rows) {
      const row = el("div", worked(card) ? "ok" : card === u.lead && card.session ? "on" : "");
      row.append(el("code", "no-i18n", short(card.id)), el("span", "no-i18n", card.title), mark(card));
      list.append(row);
    }
    if (u.cards.length > rows.length) list.append(el("small", "", `${u.cards.length - rows.length} issue lagi`));
    box.append(list);
  }
  const waits = note(flow, u);
  if (waits) box.append(noteLine(waits));
  const runs = shown(u, people(flow, u, (id) => store.session(id)));
  if (runs.length) box.append(agentLines(store, runs));
  return box;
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

/** The same for a card that may hold several issues. */
export function moveUnit(ctx: KanbanCtx, u: Unit, status: CardStatus): void {
  const cards = moved(u, status);
  if (cards.length === 1) return moveCard(ctx, cards[0], status);
  void ctx.run(async () => {
    let out: FlowOpened = ctx.flow;
    for (const card of cards) out = await ctx.store.backend.flowCardMove(ctx.root, ctx.name, card.id, status);
    return out;
  });
}
