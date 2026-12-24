import { el } from "@shared/helpers/dom";
import { sessionText } from "@domains/session/components/session-picker";
import type { CardPriority } from "@shared/api/types";
import { LANES, type BoardUi, type KanbanCtx, type WorkView } from "../context";

const PRIORITIES: CardPriority[] = ["P0", "P1", "P2", "P3"];
const VIEWS: [WorkView, string][] = [["kanban", "Kanban"], ["table", "Tabel"], ["timeline", "Timeline"], ["metrics", "Metrik"]];

export function dropdown(options: [string, string][], value: string): HTMLSelectElement {
  const select = el("select", "vsel");
  for (const [key, text] of options) {
    const entry = el("option", "", text);
    entry.value = key;
    select.append(entry);
  }
  if (options.some(([key]) => key === value)) select.value = value;
  return select;
}

export function toolbar(ctx: KanbanCtx, redrawWork: () => void): { root: HTMLElement; add: HTMLButtonElement } {
  const { ui, store, flow } = ctx;
  const cards = flow.pipeline.cards;
  const bar = el("div", "flow-actions board-toolbar");
  const views = el("div", "flow-view-switch");
  views.setAttribute("role", "group");
  views.setAttribute("aria-label", "Tampilan pekerjaan");
  for (const [view, name] of VIEWS) {
    const button = ctx.button(name, () => { if (ui.view !== view) { ui.view = view; ctx.redraw(); } });
    button.dataset.workView = view;
    button.dataset.flowFocus = view;
    button.setAttribute("aria-pressed", String(ui.view === view));
    views.append(button);
  }
  const search = el("input", "vin");
  search.type = "search";
  search.placeholder = "Cari judul atau kode";
  search.setAttribute("aria-label", search.placeholder);
  search.value = ui.query;
  search.addEventListener("input", () => { ui.query = search.value; redrawWork(); });
  const sessions = [...new Set(cards.map((c) => c.session).filter(Boolean))];
  const assigned = dropdown([["", "Semua penanggung jawab"], ["unassigned", "Belum ditugaskan"], ...sessions.map((id): [string, string] => { const s = store.session(id); return [id, s ? sessionText(store, s) : id]; })], ui.assignee);
  assigned.setAttribute("aria-label", "Penanggung jawab");
  assigned.addEventListener("change", () => { ui.assignee = assigned.value; redrawWork(); });
  const priorities = dropdown([["", "Semua prioritas"], ...PRIORITIES.map((p): [string, string] => [p, p])], ui.priority);
  priorities.setAttribute("aria-label", "Prioritas");
  priorities.addEventListener("change", () => { ui.priority = priorities.value; redrawWork(); });
  const statuses = dropdown([["", "Semua status"], ...LANES], ui.status);
  statuses.setAttribute("aria-label", "Status tugas");
  statuses.addEventListener("change", () => { ui.status = statuses.value as BoardUi["status"]; redrawWork(); });
  const add = ctx.button("Tugas baru", () => { ui.adding = !ui.adding; ctx.redraw(); }, true);
  add.disabled ||= Boolean(flow.gates.issues) || flow.issue_running;
  bar.append(views, search, assigned, priorities, statuses, add);
  return { root: bar, add };
}
