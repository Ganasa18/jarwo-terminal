import type { FlowCard } from "@shared/api/types";
import { el } from "@shared/helpers/dom";
import { issueSchedule, type IssueSlot } from "../../../model/timeline";
import { LANES, matchingCards, selectCard, type KanbanCtx } from "../context";

const statuses = new Map(LANES);

function head(label: string): HTMLTableCellElement {
  const cell = el("th", "", label);
  cell.scope = "col";
  return cell;
}

function timelineAxis(max: number): HTMLElement {
  const axis = el("div", "flow-timeline-axis");
  for (let step = 0; step <= 4; step++) axis.append(el("span", "flow-code", String(Math.round(max * step * 25) / 100)));
  return axis;
}

function timelineSlot(slot: IssueSlot | undefined, max: number, card: FlowCard): HTMLElement {
  if (!slot || typeof slot === "string") return el("span", "sp-dim", slot === "estimate" ? "Estimasi belum tersedia" : "Waktu dependensi belum ditentukan");
  const track = el("div", "flow-timeline-track");
  const bar = el("span", "flow-timeline-bar", card.estimate);
  bar.dataset.status = card.status;
  const hours = (value: number) => String(Math.round(value * 100) / 100);
  bar.title = `Jam ${hours(slot.start)}–${hours(slot.end)}`;
  bar.style.left = `${slot.start / max * 100}%`;
  bar.style.width = `${(slot.end - slot.start) / max * 100}%`;
  track.append(bar);
  return track;
}

export function workList(ctx: KanbanCtx): { root: HTMLElement; draw(): void } {
  const timeline = ctx.ui.view === "timeline";
  const root = el("section", `flow-list${timeline ? " timeline" : ""}`);
  const table = el("table", "flow-issues-table");
  const scroll = el("div", "flow-list-scroll");
  const headings = el("tr");
  const thead = el("thead");
  const body = el("tbody");
  const schedule = timeline ? issueSchedule(ctx.flow.pipeline.cards) : new Map<string, IssueSlot>();
  const ends = [...schedule.values()].flatMap((slot) => typeof slot === "string" ? [] : [slot.end]);
  const axisEnd = 4 * Math.max(1, Math.ceil(Math.max(0, ...ends) / 4));
  headings.append(head("Issue"), head("Status"));
  if (timeline) {
    const time = head("Jam kerja");
    time.append(timelineAxis(axisEnd));
    headings.append(time);
    root.append(el("p", "flow-timeline-label", "Perkiraan dari dependensi · 1 hari = 8 jam"));
  } else headings.append(head("Prioritas"), head("Dependensi"), head("Estimasi"));
  thead.append(headings);
  table.append(thead, body);
  scroll.append(table);
  root.append(scroll);

  function draw(): void {
    const rows = matchingCards(ctx).map((card) => {
      const row = el("tr");
      row.classList.toggle("chosen", card.id === ctx.ui.selected);
      const issue = el("td");
      const button = ctx.button("", () => selectCard(ctx, card));
      button.classList.add("flow-work-link", "ghost");
      button.dataset.workCard = card.id;
      button.append(el("code", "flow-code no-i18n", card.id), el("strong", "no-i18n", card.title));
      issue.append(button);
      const status = el("td");
      const label = el("span", "flow-list-status", statuses.get(card.status) ?? "—");
      label.dataset.status = card.status;
      status.append(label);
      row.append(issue, status);
      if (timeline) {
        const cell = el("td", "flow-time-cell");
        cell.append(timelineSlot(schedule.get(card.id), axisEnd, card));
        row.append(cell);
      } else row.append(el("td", "flow-code", card.priority), el("td", "flow-code", card.deps.join(" · ") || "—"), el("td", "no-i18n", card.estimate || "—"));
      return row;
    });
    if (!rows.length) {
      const empty = el("tr");
      const cell = el("td", "sp-dim", ctx.flow.pipeline.cards.length ? "Tidak ada tugas yang cocok dengan filter." : "Belum ada tugas");
      cell.colSpan = headings.children.length;
      empty.append(cell);
      rows.push(empty);
    }
    body.replaceChildren(...rows);
  }
  return { root, draw };
}
