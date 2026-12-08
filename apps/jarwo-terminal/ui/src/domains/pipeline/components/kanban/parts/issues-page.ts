// The Issue Generator step: an agent breaks the approved blueprint into
// cards; once they exist, a summary and the way to the Kanban.
import { el } from "@shared/helpers/dom";
import { tile } from "@shared/ui/molecules/tile/tile";
import type { WorkPage } from "../../../model/stages";
import type { KanbanCtx } from "../context";
import { cardRow } from "./card";
import { dropdown } from "./toolbar";

export function missingMcp(ctx: KanbanCtx): HTMLElement {
  return tile("Agen MCP belum tersedia", [el("p", "sp-dim", "Pasang MCP jarwo-terminal pada CLI yang akan dipakai."), ctx.button("Buka MCP", ctx.openMcp)]);
}

export function issuesPage(ctx: KanbanCtx, openPage: (page: WorkPage) => void): HTMLElement {
  const { flow, ui, store } = ctx;
  const { cards, issue_session: issueSession, settings } = flow.pipeline;
  const main = el("div", "flow-stack flow-work flow-work-issues");
  if (flow.gates.issues) return tile("Issue Generator menunggu review", flow.gates.issues);
  if (cards.length) {
    main.append(tile(`${cards.length} tugas tercatat di Kanban`, [el("p", "sp-dim", `${flow.ready.length} tugas siap dijalankan.`), ctx.button("Buka Kanban", () => openPage("tasks"), true)]));
    const summary = el("div", "flow-stack");
    for (const card of cards) summary.append(cardRow(ctx, card, () => { ui.selected = card.id; openPage("tasks"); }));
    main.append(tile("Tugas yang dihasilkan", [summary]));
  } else if (flow.issue_running) {
    const actions = issueSession && store.session(issueSession) ? [ctx.button("Buka sesi generator", () => ctx.openSession(issueSession))] : [];
    main.append(tile("Issue Generator berjalan", [el("p", "sp-dim", "Issue masuk ke Backlog setelah agen mengirim daftar tugas."), ...actions]));
  } else if (ctx.eligible.length) {
    const agent = dropdown(ctx.eligible, ui.generator || ctx.orchestration?.generator || settings.generator);
    agent.addEventListener("change", () => { ui.generator = agent.value; });
    const auto = ctx.orchestration?.auto_start && ctx.orchestration.mode !== "manual";
    main.append(tile("Buat technical issues", [
      ctx.field("Agen generator", agent),
      el("p", "sp-dim", auto ? "Setelah issue dibuat, orkestrator mulai sendiri (Orkestrasi agen)." : "Setelah issue dibuat, mulai orkestrator dari Workflow."),
      ctx.button("Buat issue", () => void ctx.run(() => store.backend.flowIssuesStart(ctx.root, ctx.name, agent.value)), true),
    ]));
    if (issueSession) main.append(el("p", "sp-dim", "Sesi generator sebelumnya berakhir tanpa membuat issue."));
  } else main.append(missingMcp(ctx));
  return main;
}
