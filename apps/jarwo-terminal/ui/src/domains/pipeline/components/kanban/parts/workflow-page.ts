import type { FlowCard } from "@shared/api/types";
import { el } from "@shared/helpers/dom";
import { icon } from "@shared/ui/atoms/icon/icon";
import { pipelineProgress } from "../../../model/progress";
import type { Page } from "../../../model/stages";
import type { KanbanCtx } from "../context";
import { executionActions } from "./orch-panel";
import { activitySection } from "./workflow-activity";
import { workflowMap } from "./workflow-map";

export function workflowPage(ctx: KanbanCtx, openPage: (page: Page) => void, openIssue: (card: FlowCard) => void): HTMLElement {
  const { flow } = ctx;
  const { cards, orch } = flow.pipeline;
  const progress = pipelineProgress(flow);
  const count = (status: FlowCard["status"]) => cards.filter((card) => card.status === status).length;
  const blocked = cards.filter((card) => card.status === "terblokir");
  const running = count("dikerjakan");
  const review = count("review");
  const done = count("selesai");
  const title = progress.phase === "review" ? "Menunggu review blueprint"
    : progress.phase === "issues" ? flow.issue_running ? "Issue Generator berjalan" : "Menunggu pembuatan issue"
    : done === cards.length ? "Workflow selesai"
    : orch.running || running ? "Eksekusi berjalan"
    : review ? "Menunggu review kode"
    : blocked.length ? "Eksekusi terblokir"
    : "Antrean dijeda";

  const page = el("div", "flow-workflow");
  const hero = el("header", "flow-workflow-hero");
  const summary = el("div", "flow-workflow-summary");
  summary.append(el("h2", "", title));
  const counts = el("p", "flow-workflow-counts sp-dim");
  if (progress.phase === "review") counts.append(el("span", "", `${progress.done}/${progress.total} review selesai`));
  if (progress.phase === "execution") {
    counts.append(el("span", "", `${done} dari ${cards.length} selesai`));
    if (running) counts.append(el("span", "", `${running} dikerjakan`));
    if (review) counts.append(el("span", "", `${review} dalam review`));
    if (blocked.length) counts.append(el("span", "", `${blocked.length} terblokir`));
    if (flow.ready.length) counts.append(el("span", "", `${flow.ready.length} siap`));
    if (!orch.running && running) counts.append(el("span", "", "Antrean dijeda"));
  }
  if (counts.childElementCount) summary.append(counts);
  hero.append(summary, executionActions(ctx));
  page.append(hero, workflowMap(ctx, openPage, openIssue));
  if (blocked.length) {
    const alert = el("div", "flow-workflow-alert");
    const glyph = icon("M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z|M12 7v6m0 3h.01");
    glyph.setAttribute("aria-hidden", "true");
    alert.append(glyph, el("strong", "", `${blocked.length} terblokir · perlu ditinjau`));
    for (const card of blocked) {
      const inspect = ctx.button(card.id, () => { ctx.ui.workflowNode = `issue:${card.id}`; ctx.redraw(); });
      inspect.classList.add("no-i18n");
      inspect.dataset.flowFocus = `workflow-blocked-${card.id}`;
      alert.append(inspect);
    }
    page.append(alert);
  }
  page.append(activitySection(ctx));
  return page;
}
