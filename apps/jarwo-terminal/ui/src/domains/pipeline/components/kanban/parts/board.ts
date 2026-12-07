// The board: a lane per status, cards dragged between them (a locked card
// does not move), the agent question in Dikerjakan when it is open.
import { el } from "@shared/helpers/dom";
import { pill } from "@shared/ui/atoms/pill/pill";
import type { CardStatus } from "@shared/api/types";
import { locked, type KanbanCtx } from "../context";
import { agentAsk } from "./agent-ask";
import { cardRow, moveCard } from "./card";

export const LANES: [CardStatus, string][] = [["backlog", "Backlog"], ["dikerjakan", "Dikerjakan"], ["review", "Review"], ["selesai", "Selesai"], ["terblokir", "Terblokir"]];
const CARD = "application/x-jarwo-card";

export function board(ctx: KanbanCtx, busy: () => boolean): { root: HTMLElement; draw(): void } {
  const { ui, flow } = ctx;
  const cards = flow.pipeline.cards;
  const root = el("div", "flow-board");
  const draw = () => {
    const needle = ui.query.trim().toLowerCase();
    const visible = cards.filter((card) => `${card.id} ${card.title}`.toLowerCase().includes(needle) && (!ui.priority || card.priority === ui.priority) && (!ui.assignee || (ui.assignee === "unassigned" ? !card.session : ui.assignee === card.session)));
    root.replaceChildren(...LANES.map(([status, title]) => {
      const column = el("section", "flow-lane");
      column.dataset.status = status;
      column.addEventListener("dragover", (event) => {
        if (busy() || !event.dataTransfer?.types.includes(CARD)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        column.classList.add("flow-drop-target");
      });
      column.addEventListener("dragleave", (event) => {
        if (!(event.relatedTarget instanceof Node) || !column.contains(event.relatedTarget)) column.classList.remove("flow-drop-target");
      });
      column.addEventListener("drop", (event) => {
        event.preventDefault();
        column.classList.remove("flow-drop-target");
        const card = cards.find((entry) => entry.id === event.dataTransfer?.getData(CARD));
        if (card && !locked(card) && !busy() && card.status !== status) moveCard(ctx, card, status);
      });
      const items = visible.filter((card) => card.status === status);
      const heading = el("div", "flow-line flow-lane-head");
      heading.append(el("span", "flow-status-dot"), el("b", "", title), el("span", "sp-dim", String(items.length)));
      const ready = items.filter((card) => flow.ready.includes(card.id)).length;
      if (ready) heading.append(pill(`${ready} siap`, "ok"));
      column.append(heading);
      for (const card of items) {
        const row = cardRow(ctx, card, () => { ui.selected = card.id; ui.revising = false; ctx.redraw(); });
        row.draggable = !busy() && !locked(card);
        row.title = locked(card) ? "Terkunci selama agen mengerjakan tugas" : "Seret ke kolom lain atau klik untuk membuka detail";
        row.addEventListener("dragstart", (event) => {
          if (!event.dataTransfer || busy() || locked(card)) return event.preventDefault();
          event.dataTransfer.setData(CARD, card.id);
          event.dataTransfer.effectAllowed = "move";
          row.classList.add("flow-dragging");
        });
        row.addEventListener("dragend", () => {
          row.classList.remove("flow-dragging");
          root.querySelectorAll(".flow-drop-target").forEach((lane) => lane.classList.remove("flow-drop-target"));
        });
        column.append(row);
      }
      const asked = status === "dikerjakan" && ui.asking ? cards.find((c) => c.id === ui.asking) : undefined;
      if (asked) {
        column.classList.add("flow-drop-target");
        column.append(agentAsk(ctx, asked));
      }
      if (!items.length && !asked) column.append(el("span", "flow-lane-empty", "Belum ada tugas"));
      return column;
    }));
  };
  return { root, draw };
}
