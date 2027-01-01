// The board: a column per status, all as wide and as tall, each scrolling its
// own cards. A card is dragged between them (a locked one does not move); the
// agent question is in Dikerjakan when it is open. Terblokir is there only
// while it holds a card.
import { el } from "@shared/helpers/dom";
import { units, type Unit } from "../../../model/packages";
import { LANES, locked, matchingUnits, selectCard, type KanbanCtx } from "../context";
import { agentAsk } from "./agent-ask";
import { moveUnit, unitCard } from "./card";

const CARD = "application/x-jarwo-card";

export function board(ctx: KanbanCtx, busy: () => boolean): { root: HTMLElement; draw(): void } {
  const { ui, flow } = ctx;
  const root = el("div", "flow-board");
  /** Where a dragged card will land, in the column it is over. */
  const slot = el("div", "flow-drop-slot");
  let dragged: Unit | null = null;

  function leave(): void {
    slot.remove();
    root.querySelectorAll(".flow-drop-target").forEach((lane) => lane.classList.remove("flow-drop-target"));
  }

  /** Every save draws the page anew: a column stays where it was scrolled to. */
  function keepScroll(box: HTMLElement, key: string, side: "scrollTop" | "scrollLeft"): void {
    box.addEventListener("scroll", () => { if (box.isConnected) ui.scrolled[key] = box[side]; });
    if (ui.scrolled[key]) requestAnimationFrame(() => { box[side] = ui.scrolled[key]; });
  }
  keepScroll(root, "board", "scrollLeft");

  function draggable(u: Unit): HTMLElement {
    const box = unitCard(ctx, u, () => selectCard(ctx, u.lead));
    const free = !locked(u.lead);
    box.draggable = !busy() && free;
    box.title = free ? "Seret ke kolom lain atau klik untuk membuka detail" : "Terkunci selama agen mengerjakan tugas";
    box.addEventListener("dragstart", (event) => {
      if (!event.dataTransfer || busy() || !free) return event.preventDefault();
      event.dataTransfer.setData(CARD, u.lead.id);
      event.dataTransfer.effectAllowed = "move";
      dragged = u;
      slot.style.height = `${box.offsetHeight}px`;
      box.classList.add("flow-dragging");
    });
    box.addEventListener("dragend", () => {
      dragged = null;
      box.classList.remove("flow-dragging");
      leave();
    });
    return box;
  }

  function draw(): void {
    const all = units(flow);
    const visible = matchingUnits(ctx, all);
    const lanes = LANES.filter(([status]) => status !== "terblokir" || all.some((u) => u.status === status));
    root.style.setProperty("--lanes", String(lanes.length));
    root.replaceChildren(...lanes.map(([status, title]) => {
      const column = el("section", "flow-lane");
      column.dataset.status = status;
      const list = el("div", "flow-lane-cards");
      keepScroll(list, status, "scrollTop");
      column.addEventListener("dragover", (event) => {
        if (busy() || !event.dataTransfer?.types.includes(CARD)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        if (column.classList.contains("flow-drop-target") || dragged?.status === status) return;
        leave();
        column.classList.add("flow-drop-target");
        list.append(slot);
        slot.scrollIntoView({ block: "nearest" });
      });
      column.addEventListener("dragleave", (event) => {
        if (!(event.relatedTarget instanceof Node) || !column.contains(event.relatedTarget)) leave();
      });
      column.addEventListener("drop", (event) => {
        event.preventDefault();
        leave();
        const u = all.find((x) => x.lead.id === event.dataTransfer?.getData(CARD));
        if (u && !locked(u.lead) && !busy() && u.status !== status) moveUnit(ctx, u, status);
      });
      const items = visible.filter((u) => u.status === status);
      const heading = el("div", "flow-lane-head");
      heading.dataset.i18nCtx = "papan";
      heading.append(el("span", "flow-status-dot"), el("b", "", title), el("span", "sp-dim", String(items.length)));
      list.append(...items.map(draggable));
      column.append(heading, list);
      const asked = status === "dikerjakan" && ui.asking ? flow.pipeline.cards.find((c) => c.id === ui.asking) : undefined;
      if (asked) {
        column.classList.add("flow-drop-target");
        list.prepend(agentAsk(ctx, asked));
      }
      return column;
    }));
  }
  return { root, draw };
}
