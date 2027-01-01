// The board: a lane per status and the cards on it, with no frame around a
// lane. A card is dragged between them (a locked one does not move); the agent
// question is in Dikerjakan when it is open.
import { el } from "@shared/helpers/dom";
import { units, type Unit } from "../../../model/packages";
import { LANES, locked, matchingUnits, selectCard, type KanbanCtx } from "../context";
import { agentAsk } from "./agent-ask";
import { moveUnit, unitCard } from "./card";

const CARD = "application/x-jarwo-card";

export function board(ctx: KanbanCtx, busy: () => boolean): { root: HTMLElement; draw(): void } {
  const { ui, flow } = ctx;
  const root = el("div", "flow-board");

  function draggable(u: Unit): HTMLElement {
    const box = unitCard(ctx, u, () => selectCard(ctx, u.lead));
    const free = !locked(u.lead);
    box.draggable = !busy() && free;
    box.title = free ? "Seret ke kolom lain atau klik untuk membuka detail" : "Terkunci selama agen mengerjakan tugas";
    box.addEventListener("dragstart", (event) => {
      if (!event.dataTransfer || busy() || !free) return event.preventDefault();
      event.dataTransfer.setData(CARD, u.lead.id);
      event.dataTransfer.effectAllowed = "move";
      box.classList.add("flow-dragging");
    });
    box.addEventListener("dragend", () => {
      box.classList.remove("flow-dragging");
      root.querySelectorAll(".flow-drop-target").forEach((lane) => lane.classList.remove("flow-drop-target"));
    });
    return box;
  }

  function draw(): void {
    const all = units(flow);
    const visible = matchingUnits(ctx, all);
    const widths: string[] = [];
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
        const u = all.find((x) => x.lead.id === event.dataTransfer?.getData(CARD));
        if (u && !locked(u.lead) && !busy() && u.status !== status) moveUnit(ctx, u, status);
      });
      const items = visible.filter((u) => u.status === status);
      const heading = el("div", "flow-lane-head");
      heading.dataset.i18nCtx = "papan";
      heading.append(el("span", "flow-status-dot"), el("b", "", title));
      if (items.length) heading.append(el("span", "sp-dim", String(items.length)));
      column.append(heading, ...items.map(draggable));
      const asked = status === "dikerjakan" && ui.asking ? flow.pipeline.cards.find((c) => c.id === ui.asking) : undefined;
      if (asked) {
        column.classList.add("flow-drop-target");
        column.append(agentAsk(ctx, asked));
      }
      // An empty lane is as wide as its name.
      widths.push(items.length || asked ? "minmax(200px, 1fr)" : "minmax(76px, max-content)");
      return column;
    }));
    root.style.gridTemplateColumns = widths.join(" ");
  }
  return { root, draw };
}
