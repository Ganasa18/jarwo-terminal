// The Issue Generator step: an agent breaks the approved blueprint into
// cards; once they exist, a summary and the way to the Kanban. After that (or
// at once, for a project that already exists) the owner writes a bug or a
// feature in plain words and the agent adds issues for it.
import { el } from "@shared/helpers/dom";
import { tile } from "@shared/ui/molecules/tile/tile";
import type { WorkPage } from "../../../model/stages";
import type { KanbanCtx } from "../context";
import { units } from "../../../model/packages";
import { unitCard } from "./card";
import { dropdown } from "./toolbar";

export function missingMcp(ctx: KanbanCtx): HTMLElement {
  return tile("Agen MCP belum tersedia", [el("p", "sp-dim", "Pasang MCP jarwo-terminal pada CLI yang akan dipakai."), ctx.button("Buka MCP", ctx.openMcp)]);
}

/** "Ada bug atau mau fitur?": the owner's words, an agent, and the way to add a card by hand. */
function request(ctx: KanbanCtx, openPage: (page: WorkPage) => void): HTMLElement {
  const { ui, store, flow } = ctx;
  const text = el("textarea", "vin sp-desc");
  text.rows = 3;
  text.value = ui.request;
  text.placeholder = "Mis. Tombol Stop di Simulator tidak menghentikan rekaman. Tambah juga ekspor CSV di halaman Telemetry.";
  const agent = dropdown(ctx.eligible, ui.generator || ctx.orchestration?.generator || flow.pipeline.settings.generator);
  agent.addEventListener("change", () => { ui.generator = agent.value; });
  const send = ctx.button("Jadikan issue", () => void ctx.run(() => store.backend.flowIssuesRequest(ctx.root, ctx.name, agent.value, text.value)).then((ok) => { if (ok) ui.request = ""; }), true);
  send.disabled = text.value.trim().length < 8;
  text.addEventListener("input", () => { ui.request = text.value; send.disabled = text.value.trim().length < 8; });
  const add = ctx.button("Tugas baru", () => { ui.adding = true; openPage("tasks"); });
  const actions = el("div", "flow-actions");
  actions.append(el("span", "sp-dim", "Atau isi sendiri lewat Tugas baru."), add, send);
  return tile("Ada bug atau mau fitur?", [
    el("p", "sp-dim", "Ceritakan biasa saja. Agen memecahnya jadi issue dengan kriteria dan dependensi, lalu masuk Kanban dan dikerjakan seperti biasa."),
    text, ctx.field("Agen generator", agent), actions,
  ]);
}

export function issuesPage(ctx: KanbanCtx, openPage: (page: WorkPage) => void): HTMLElement {
  const { flow, ui, store } = ctx;
  const { cards, issue_session: issueSession, settings } = flow.pipeline;
  const main = el("div", "flow-stack flow-work flow-work-issues");
  if (flow.gates.issues) return tile("Issue Generator menunggu review", flow.gates.issues);
  // More work in plain words: once there are cards, or at once for a project that already exists.
  if (cards.length || flow.pipeline.existing) {
    if (flow.issue_running) {
      const actions = issueSession && store.session(issueSession) ? [ctx.button("Buka sesi generator", () => ctx.openSession(issueSession))] : [];
      main.append(tile("Issue Generator berjalan", [el("p", "sp-dim", "Issue baru masuk ke Antre setelah agen mengirimnya."), ...actions]));
    } else if (ctx.eligible.length) main.append(request(ctx, openPage));
    else main.append(missingMcp(ctx));
    if (!cards.length) return main;
  }
  if (cards.length) {
    main.append(tile(`${cards.length} tugas tercatat di Kanban`, [el("p", "sp-dim", `${flow.ready.length} tugas siap dijalankan.`), ctx.button("Buka Kanban", () => openPage("tasks"), true)]));
    const summary = el("div", "flow-cards");
    for (const u of units(flow)) summary.append(unitCard(ctx, u, () => { ui.selected = u.lead.id; openPage("tasks"); }));
    main.append(tile("Tugas yang dihasilkan", [summary]));
  } else if (flow.issue_running) {
    const actions = issueSession && store.session(issueSession) ? [ctx.button("Buka sesi generator", () => ctx.openSession(issueSession))] : [];
    main.append(tile("Issue Generator berjalan", [el("p", "sp-dim", "Issue masuk ke Antre setelah agen mengirim daftar tugas."), ...actions]));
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
