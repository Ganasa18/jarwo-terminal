// The Workflow tab: where the run stands (title, counts, start or pause), the
// diagram of the cards at work with the picked card beside it, and the log.
import type { FlowCard } from "@shared/api/types";
import { el } from "@shared/helpers/dom";
import { pipelineProgress } from "../../../model/progress";
import type { Page } from "../../../model/stages";
import type { KanbanCtx } from "../context";
import { executionActions } from "./orch-panel";
import { activitySection } from "./workflow-activity";
import { workflowDiagram } from "./workflow-diagram";
import { workflowInspector } from "./workflow-inspector";

const atWork = (card: FlowCard) => ["dikerjakan", "review", "qa", "terblokir"].includes(card.status);

export function workflowPage(ctx: KanbanCtx, openPage: (page: Page) => void, openIssue: (card: FlowCard) => void): HTMLElement {
  const { flow } = ctx;
  const { cards, orch } = flow.pipeline;
  const progress = pipelineProgress(flow);
  const count = (status: FlowCard["status"]) => cards.filter((card) => card.status === status).length;
  const [running, review, qa, blocked, done, queued] = (["dikerjakan", "review", "qa", "terblokir", "selesai", "backlog"] as const).map(count);
  const title = progress.phase === "review" ? "Menunggu review blueprint"
    : progress.phase === "issues" ? flow.issue_running ? "Issue Generator berjalan" : "Menunggu pembuatan issue"
    : done === cards.length ? "Workflow selesai"
    : orch.running || running ? "Eksekusi berjalan"
    : orch.halted ? "Antrean dijeda"
    : review ? "Menunggu review kode"
    : blocked ? "Eksekusi terblokir"
    : "Antrean dijeda";

  const page = el("div", "flow-workflow");
  const hero = el("header", "flow-workflow-hero");
  const summary = el("div", "flow-workflow-summary");
  summary.append(el("h2", "", title));
  const counts = el("p", "flow-workflow-counts sp-dim");
  if (progress.phase === "review") counts.append(el("span", "", `${progress.done}/${progress.total} review selesai`));
  if (progress.phase === "execution") {
    counts.append(el("span", "", `${done} dari ${cards.length} selesai`));
    for (const [n, label] of [[running, "dikerjakan"], [review, "dalam review"], [qa, "di QA"], [blocked, "terblokir"], [queued, "antre"]] as const) {
      if (n) counts.append(el("span", "", `${n} ${label}`));
    }
  }
  if (counts.childElementCount) summary.append(counts);
  const actions = executionActions(ctx);
  if (progress.phase === "review") actions.prepend(ctx.button("Buka review blueprint", () => openPage("spec")));
  if (progress.phase === "issues") actions.prepend(ctx.button("Lihat generator", () => openPage("issues")));
  hero.append(summary, actions);

  const picked = cards.find((card) => card.id === ctx.ui.workflowNode && atWork(card)) ?? cards.find((card) => card.status === "dikerjakan");
  const layout = el("div", "wf-layout");
  const map = el("section", "wf-map");
  const head = el("div", "wf-map-head");
  const live = el("span", `wf-live${orch.running ? "" : " off"}`);
  live.append(el("i"), el("span", "", orch.running ? "Live" : "Dijeda"));
  head.append(el("h3", "", "Alur pengerjaan"), live);
  map.append(head, workflowDiagram(ctx, openPage, picked?.id));
  layout.append(map, workflowInspector(ctx, picked, openIssue));
  page.append(hero, layout, activitySection(ctx));
  return page;
}
