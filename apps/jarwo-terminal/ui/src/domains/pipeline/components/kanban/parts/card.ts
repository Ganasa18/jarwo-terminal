// One card on the board, and moving it: into Dikerjakan an agent starts at
// once; with no agent known the owner is asked which (parts/agent-ask.ts).
import { el } from "@shared/helpers/dom";
import { pill } from "@shared/ui/atoms/pill/pill";
import { sessionText } from "@domains/session/components/session-picker";
import type { CardStatus, FlowCard, Session } from "@shared/api/types";
import type { Store } from "@app/state/store";
import { reviewRetry, waitReason } from "../../../model/wait-reason";
import { goesWith } from "../../../model/packages";
import { agentFor, locked, type KanbanCtx } from "../context";

/** Who works in a session: the model first (what the owner looks for), then the agent and the level. */
function who(store: Store, s: Session | undefined): HTMLElement | null {
  if (!s) return null;
  const agent = store.agent(s.agent)?.name ?? s.agent;
  // "deepseek/deepseek-v4-flash" reads as its last part; the whole id is in the title.
  const model = (s.model ?? "").split("/").pop() ?? "";
  const box = el("span", "flow-who no-i18n");
  if (model) box.append(el("b", "", model));
  box.append(el("span", "", [model ? "" : agent, model ? agent : "", s.level ?? ""].filter(Boolean).join(" · ")));
  box.title = [s.model, agent, s.level].filter(Boolean).join(" · ");
  return box;
}

/** Who the card waits for, and under it why, when that is known. */
function waits(tone: string, head: string, why: string): HTMLElement {
  if (!why) return el("span", `flow-ai ${tone}`, head);
  const box = el("div", `flow-ai ${tone} flow-ai-col`);
  box.append(el("span", "", head), el("span", "flow-ai-why", why));
  return box;
}

/** Send-backs before the owner decides (orchestration.rs, revisions_allowed). */
const sendBacks = (card: FlowCard): number => 2 + (card.chain?.length ?? 0);

/** What the card waits for, in a word: its dependencies, an AI review, QA, a revision, the owner. */
function marker(ctx: KanbanCtx, card: FlowCard): HTMLElement | null {
  const { store, flow } = ctx;
  const { cards } = flow.pipeline;
  if (card.status === "backlog") {
    if (card.decision) return el("span", "flow-ai owner", "Butuh keputusanmu");
    const hold = flow.holds?.[card.id];
    return hold?.file ? waits("busy", `menunggu paket ${hold.package}`, `mengubah file yang sama: ${hold.file.split(/[\\/]/).filter(Boolean).pop() ?? hold.file}`) : null;
  }
  const last = goesWith(card, cards);
  if (last && card.status === "qa") return el("span", "flow-ai", `dites bersama ${last.id}`);
  // Inside a package's box a line under it says so (parts/board.ts).
  if (last) return flow.packages?.some((p) => p.cards.includes(card.id)) ? null : el("span", "flow-ai", `direview bersama ${last.id}`);
  if (card.status === "dikerjakan" && !card.session) {
    // Put in progress before it could start: it starts by itself once these are done (or a session is free).
    const open = card.deps.filter((d) => !cards.some((c) => c.id === d && c.status === "selesai"));
    return el("span", "flow-ai", open.length ? `menunggu ${open.join(", ")}` : "menunggu sesi kosong");
  }
  if (card.status === "review" && card.ai_waiting) return waits("busy", "antre AI review", reviewRetry(card));
  if (card.status === "review" && card.reviewer) {
    const box = el("div", "flow-ai busy flow-ai-col");
    box.append(el("span", "", "AI review berjalan"));
    const by = who(store, store.session(card.reviewer));
    if (by) box.append(by);
    return box;
  }
  if (card.status === "review") return waits("owner", "menunggu kamu", waitReason(card)?.short ?? "");
  if (card.status === "qa") return card.tester ? el("span", "flow-ai busy", "dites di VM") : el("span", "flow-ai", "antre QA");
  if (card.status === "dikerjakan" && card.qa_fails && card.revisions) return el("span", "flow-ai warn", `revisi ${card.revisions}/${sendBacks(card)} · gagal QA ${card.qa_fails}×`);
  if (card.status === "dikerjakan" && card.qa_fails) return el("span", "flow-ai warn", `gagal QA ${card.qa_fails}×`);
  if (card.status === "terblokir") return waits("err", "butuh kamu", waitReason(card)?.short ?? "");
  if (card.status === "dikerjakan" && card.revisions) return el("span", "flow-ai warn", `revisi ${card.revisions}/${sendBacks(card)}`);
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
  // The worker on it now: its model, agent and level.
  const worker = card.status === "dikerjakan" ? who(store, owner) : null;
  if (worker) row.append(worker);
  const mark = marker(ctx, card);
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
