// Beside the Workflow diagram: the card picked in it, live (its agent's current
// line), with the way to its session, its QA run and its details on the board.
import type { FlowCard } from "@shared/api/types";
import { el } from "@shared/helpers/dom";
import type { KanbanCtx } from "../context";
import { liveText } from "./workflow-live";

const STATES: Record<string, string> = { dikerjakan: "Dikerjakan", review: "Review", qa: "QA di VM", terblokir: "Terblokir" };
const STEP: Record<string, number> = { dikerjakan: 0, terblokir: 0, review: 1, qa: 2 };

export function workflowInspector(ctx: KanbanCtx, card: FlowCard | undefined, openIssue: (card: FlowCard) => void): HTMLElement {
  const out = el("aside", "wf-inspector");
  out.setAttribute("aria-label", "Detail issue");
  if (!card) {
    out.append(el("span", "sp-dim", "Detail"), el("h3", "", "Pilih issue di diagram"), el("p", "sp-dim", "Klik node issue untuk melihat apa yang sedang dikerjakan agennya, langsung."));
    return out;
  }
  const sessionId = card.status === "qa" && card.tester ? card.tester : card.status === "review" && card.reviewer ? card.reviewer : card.session;
  const session = ctx.store.session(sessionId);
  out.dataset.node = card.id;
  out.append(el("span", "sp-dim", session?.alive ? "Issue · live" : "Issue"), el("code", "wf-inspector-id no-i18n", card.id), el("h3", "no-i18n", card.title));
  const state = el("p", `wf-inspector-state ${card.status}`);
  state.append(el("span", "", STATES[card.status] ?? card.status), document.createTextNode(" · "), liveText(ctx.store, sessionId, "since", el("span", "no-i18n")));
  out.append(state);
  const steps = el("div", "wf-steps");
  for (let i = 0; i < 3; i++) steps.append(el("span", i < STEP[card.status] ? "done" : i === STEP[card.status] && card.status !== "terblokir" ? "now" : ""));
  out.append(steps);
  const facts = el("dl");
  const fact = (label: string, value: string, literal = true) => facts.append(el("dt", "", label), el("dd", literal ? "no-i18n" : "", value));
  if (session) fact("Agen", [ctx.store.agent(session.agent)?.name || session.agent, session.model].filter(Boolean).join(" · "));
  if (session?.branch) fact("Branch", session.branch);
  fact("Dependensi", card.deps.join(", ") || "Tidak ada", card.deps.length > 0);
  if (card.revisions) fact("Revisi", `${card.revisions}×`);
  if (card.retries) fact("Dicoba ulang", `${card.retries}×`);
  if (card.qa_fails) fact("Gagal QA", `${card.qa_fails}×`);
  out.append(facts);
  const line = liveText(ctx.store, sessionId, "detail", el("pre", "wf-inspector-live no-i18n", card.notes.at(-1) ?? ""));
  if (line.textContent) out.append(line);
  const actions = el("div", "flow-actions");
  if (session) actions.append(ctx.button("Buka sesi", () => ctx.openSession(session.id), true));
  if (card.status === "qa" && card.tester) actions.append(ctx.button("Buka di QA", () => ctx.openQa(card.tester ?? "", card.vm ?? "")));
  actions.append(ctx.button("Detail issue", () => openIssue(card)));
  out.append(actions);
  return out;
}
