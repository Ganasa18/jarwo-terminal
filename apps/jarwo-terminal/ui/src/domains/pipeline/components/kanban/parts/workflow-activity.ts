import { el } from "@shared/helpers/dom";
import { workflowActivity } from "../../../model/activity";
import { workflowLog } from "../../../model/progress";
import type { KanbanCtx } from "../context";
import { dropdown } from "./toolbar";

const sourceLabels = new Set(["AI reviewer", "Pemilik", "Issue Generator", "Orchestrator"]);

export function activitySection(ctx: KanbanCtx): HTMLElement {
  const { cards, orch } = ctx.flow.pipeline;
  const { ui } = ctx;
  const selected = cards.find((card) => card.id === ui.workflowIssue);
  const entries = workflowActivity(orch.log, cards.map((card) => card.id), selected?.id);
  const section = el("section", "flow-workflow-activity");
  const header = el("div", "flow-workflow-activity-head");
  const title = el("div");
  title.append(el("h3", "", "Aktivitas"), el("p", "sp-dim", "Perubahan terbaru dalam workflow"));
  const controls = el("div", "flow-actions");
  const filter = dropdown([["", "Semua issue"], ...cards.map((card): [string, string] => [card.id, `${card.id} · ${card.title}`])], selected?.id ?? "");
  for (const option of filter.options) if (option.value) option.classList.add("no-i18n");
  filter.setAttribute("aria-label", "Issue workflow");
  filter.dataset.flowFocus = "workflow-issue";
  filter.addEventListener("change", () => { ui.workflowIssue = filter.value; ctx.redraw(); });
  const raw = ctx.button(ui.workflowRaw ? "Sembunyikan log mentah" : "Lihat log mentah", () => {
    ui.workflowRaw = !ui.workflowRaw;
    ctx.redraw();
  });
  raw.dataset.flowFocus = "workflow-raw";
  raw.setAttribute("aria-expanded", String(ui.workflowRaw));
  raw.disabled ||= !entries.length && !ui.workflowRaw;
  controls.append(filter, raw);
  header.append(title, controls);
  section.append(header);

  if (ui.workflowRaw) {
    const lines = workflowLog(orch.log, selected?.id);
    const panel = el("section", "flow-workflow-raw");
    panel.append(el("h4", "", "Log eksekusi"));
    if (lines.length) panel.append(el("pre", "no-i18n", lines.map(({ time, text }) => time ? `${time} ${text}` : text).join("\n")));
    else panel.append(el("p", "sp-dim", "Tidak ada aktivitas untuk issue ini."));
    section.append(panel);
  }
  if (!entries.length) {
    section.append(el("p", "sp-dim flow-workflow-empty", selected ? "Tidak ada aktivitas untuk issue ini." : "Aktivitas eksekusi akan muncul di sini."));
    return section;
  }

  const wrapper = el("div", "flow-workflow-table-wrap");
  const table = el("table", "flow-workflow-log");
  table.setAttribute("aria-label", "Aktivitas");
  const headings = table.createTHead().insertRow();
  for (const label of ["Waktu (UTC)", "Issue", "Perubahan", "Sumber"]) {
    const heading = el("th", "", label);
    heading.scope = "col";
    headings.append(heading);
  }
  const body = table.createTBody();
  for (const entry of entries) {
    const row = body.insertRow();
    row.append(el("td", "flow-code", entry.time || "—"), el("td", "flow-code no-i18n", entry.issues.join(", ") || "—"), el("td", entry.verbatim ? "no-i18n" : "", entry.event));
    const agent = entry.source ? ctx.store.agent(entry.source) : undefined;
    row.append(el("td", sourceLabels.has(entry.source) ? "" : "no-i18n", agent?.name || entry.source || "—"));
  }
  wrapper.append(table);
  section.append(wrapper);
  return section;
}
