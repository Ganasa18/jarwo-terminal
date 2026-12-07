// Above the board: search and filters, a new card, and on the right the
// orchestrator in one line (mode, what runs, what waits, start or pause) with
// the toggle of its panel, which stays hidden until the owner opens it.
import { el } from "@shared/helpers/dom";
import { icon } from "@shared/ui/atoms/icon/icon";
import { sessionText } from "@domains/session/components/session-picker";
import { MODES } from "@domains/orchestration";
import type { CardPriority } from "@shared/api/types";
import type { KanbanCtx } from "../context";

const PRIORITIES: CardPriority[] = ["P0", "P1", "P2", "P3"];
const PANEL = "M3 4h18v16H3z|M15 4v16";
export const PANEL_KEY = "jarwo.terminal.kanban-panel";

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

/** Start or pause the queue: the backend takes the agents from the workspace's orchestration. */
export function toggleOrchestrator(ctx: KanbanCtx): void {
  const { orch } = ctx.flow.pipeline;
  void ctx.run(() => ctx.store.backend.flowOrchestrate(ctx.root, ctx.name, !orch.running, "", 0));
}

export function orchestratorChip(ctx: KanbanCtx): HTMLElement {
  const { cards, orch } = ctx.flow.pipeline;
  const chip = el("div", "flow-chip");
  const mode = ctx.orchestration ? MODES.find((m) => m.key === ctx.orchestration!.mode)?.name ?? "" : "";
  const running = cards.filter((c) => c.status === "dikerjakan").length;
  const waiting = cards.filter((c) => (c.status === "review" && !c.reviewer) || c.status === "terblokir").length;
  chip.append(el("span", `vdot ${orch.running ? "info" : "off"}`), el("b", "", orch.running ? mode || "Orchestrator" : "Orchestrator dijeda"));
  const parts = [running ? `${running} jalan` : "", waiting ? `${waiting} menunggu kamu` : "", !running && ctx.flow.ready.length ? `${ctx.flow.ready.length} siap` : ""].filter(Boolean);
  if (parts.length) chip.append(el("span", "flow-chip-n", parts.join(" · ")));
  const control = ctx.button(orch.running ? "Jeda" : "Mulai", () => toggleOrchestrator(ctx));
  control.classList.add("sm");
  control.dataset.orch = orch.running ? "pause" : "start";
  const assigned = cards.some((c) => c.status === "dikerjakan" && c.session);
  control.disabled ||= !orch.running && ((!ctx.flow.ready.length && !assigned) || Boolean(ctx.flow.gates.issues));
  chip.append(control);
  return chip;
}

export function toolbar(ctx: KanbanCtx, redrawBoard: () => void): { root: HTMLElement; add: HTMLButtonElement } {
  const { ui, store, flow } = ctx;
  const cards = flow.pipeline.cards;
  const bar = el("div", "flow-actions board-toolbar");
  const search = el("input", "vin");
  search.type = "search";
  search.placeholder = "Cari judul atau kode";
  search.setAttribute("aria-label", search.placeholder);
  search.value = ui.query;
  search.addEventListener("input", () => { ui.query = search.value; redrawBoard(); });
  const sessions = [...new Set(cards.map((c) => c.session).filter(Boolean))];
  const assigned = dropdown([["", "Semua penanggung jawab"], ["unassigned", "Belum ditugaskan"], ...sessions.map((id): [string, string] => { const s = store.session(id); return [id, s ? sessionText(store, s) : id]; })], ui.assignee);
  assigned.setAttribute("aria-label", "Penanggung jawab");
  assigned.addEventListener("change", () => { ui.assignee = assigned.value; redrawBoard(); });
  const priorities = dropdown([["", "Semua prioritas"], ...PRIORITIES.map((p): [string, string] => [p, p])], ui.priority);
  priorities.setAttribute("aria-label", "Prioritas");
  priorities.addEventListener("change", () => { ui.priority = priorities.value; redrawBoard(); });
  const add = ctx.button("Tugas baru", () => { ui.adding = !ui.adding; ctx.redraw(); }, true);
  add.disabled ||= Boolean(flow.gates.issues) || flow.issue_running;
  const panel = el("button", `flow-panel-btn${ui.panel ? " on" : ""}`);
  panel.type = "button";
  panel.title = ui.panel ? "Sembunyikan panel orkestrasi" : "Tampilkan panel orkestrasi";
  panel.setAttribute("aria-label", panel.title);
  panel.setAttribute("aria-pressed", String(ui.panel));
  panel.append(icon(PANEL));
  panel.addEventListener("click", () => {
    ui.panel = !ui.panel;
    try {
      localStorage.setItem(PANEL_KEY, ui.panel ? "1" : "0");
    } catch {
      // Only the choice is lost.
    }
    ctx.redraw();
  });
  bar.append(search, assigned, priorities, add, el("span", "flow-gap"), orchestratorChip(ctx), panel);
  return { root: bar, add };
}
