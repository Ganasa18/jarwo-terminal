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

/** Words side by side, the one shown underlined. */
export function tabs<T extends string>(ctx: KanbanCtx, label: string, options: readonly (readonly [T, string])[], on: T, change: (value: T) => void): HTMLElement {
  const box = el("div", "flow-tabs");
  box.setAttribute("role", "group");
  box.setAttribute("aria-label", label);
  for (const [value, text] of options) {
    const button = ctx.button(text, () => { if (value !== on) change(value); });
    button.dataset.flowFocus = value;
    button.setAttribute("aria-pressed", String(value === on));
    box.append(button);
  }
  return box;
}

/** Text that does something: no box around it. */
export function link(ctx: KanbanCtx, text: string, run: () => void): HTMLButtonElement {
  const button = ctx.button(text, run);
  button.classList.add("flow-link");
  return button;
}

/** Who, how urgent and where: on the page only when the owner wants them. */
function filters(ctx: KanbanCtx, changed: () => void): HTMLElement {
  const { ui, store, flow } = ctx;
  const row = el("div", "flow-filters");
  const pick = (label: string, options: [string, string][], value: string, set: (value: string) => void) => {
    const select = dropdown(options, value);
    select.setAttribute("aria-label", label);
    select.addEventListener("change", () => { set(select.value); changed(); });
    row.append(select);
  };
  const sessions = [...new Set(flow.pipeline.cards.map((c) => c.session).filter(Boolean))].map((id): [string, string] => {
    const s = store.session(id);
    return [id, s ? sessionText(store, s) : id];
  });
  pick("Penanggung jawab", [["", "Semua penanggung jawab"], ["unassigned", "Belum ditugaskan"], ...sessions], ui.assignee, (v) => { ui.assignee = v; });
  pick("Prioritas", [["", "Semua prioritas"], ...PRIORITIES.map((p): [string, string] => [p, p])], ui.priority, (v) => { ui.priority = v; });
  pick("Status tugas", [["", "Semua status"], ...LANES], ui.status, (v) => { ui.status = v as BoardUi["status"]; });
  row.append(link(ctx, "Hapus filter", () => { Object.assign(ui, { assignee: "", priority: "", status: "", filtering: false }); ctx.redraw(); }));
  return row;
}

export function toolbar(ctx: KanbanCtx, redrawWork: () => void): { root: HTMLElement; add: HTMLButtonElement } {
  const { ui, flow } = ctx;
  const root = el("div", "flow-toolbar");
  const bar = el("div", "board-toolbar");
  const search = el("input", "vin");
  search.type = "search";
  search.placeholder = "Cari kartu atau issue";
  search.setAttribute("aria-label", search.placeholder);
  search.value = ui.query;
  search.addEventListener("input", () => { ui.query = search.value; redrawWork(); });
  const filter = link(ctx, "Filter", () => { ui.filtering = !ui.filtering; ctx.redraw(); });
  filter.dataset.flowFocus = "filter";
  filter.setAttribute("aria-expanded", String(ui.filtering));
  const count = () => {
    const on = [ui.assignee, ui.priority, ui.status].filter(Boolean).length;
    filter.textContent = on ? `Filter (${on})` : "Filter";
    filter.classList.toggle("on", on > 0 || ui.filtering);
  };
  count();
  const add = ctx.button("Tugas baru", () => { ui.adding = !ui.adding; ctx.redraw(); }, true);
  add.disabled ||= Boolean(flow.gates.issues) || flow.issue_running;
  bar.append(tabs(ctx, "Tampilan pekerjaan", VIEWS, ui.view, (view) => { ui.view = view; ctx.redraw(); }), search, filter, add);
  root.append(bar);
  if (ui.filtering) root.append(filters(ctx, () => { count(); redrawWork(); }));
  return { root, add };
}
