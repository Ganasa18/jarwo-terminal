// The board: a lane per status, cards dragged between them (a locked card
// does not move), the agent question in Dikerjakan when it is open.
import { el } from "@shared/helpers/dom";
import { pill } from "@shared/ui/atoms/pill/pill";
import type { FlowCard } from "@shared/api/types";
import { goesWith, packed, places } from "../../../model/packages";
import { LANES, locked, matchingCards, selectCard, type KanbanCtx } from "../context";
import { agentAsk } from "./agent-ask";
import { cardRow, moveCard } from "./card";

const CARD = "application/x-jarwo-card";

export function board(ctx: KanbanCtx, busy: () => boolean): { root: HTMLElement; draw(): void } {
  const { ui, flow } = ctx;
  const cards = flow.pipeline.cards;
  const root = el("div", "flow-board");
  const draw = () => {
    const visible = matchingCards(ctx);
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
      const ready = items.filter((card) => flow.ready.includes(card.id) && !flow.holds?.[card.id]).length;
      if (ready) heading.append(pill(`${ready} siap`, "ok"));
      column.append(heading);
      const draggable = (card: FlowCard) => {
        const row = cardRow(ctx, card, () => selectCard(ctx, card));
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
        return row;
      };
      for (const { pack, cards: group } of packed(items, flow.packages ?? [])) {
        const rows = group.map(draggable);
        if (!pack) {
          column.append(...rows);
          continue;
        }
        const box = el("div", "flow-pack");
        const name = el("div", "flow-pack-h");
        name.append(el("b", "no-i18n", pack.name), el("small", "no-i18n", places(pack, group)));
        box.append(name, ...rows);
        if (status === "review" && group.every((card) => goesWith(card, cards))) box.append(el("small", "flow-pack-note", "Direview sekaligus setelah kartu terakhir"));
        column.append(box);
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
