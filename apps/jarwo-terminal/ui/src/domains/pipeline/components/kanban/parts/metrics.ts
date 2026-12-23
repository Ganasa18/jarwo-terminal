// The Metrik view: a summary of the issues the filters leave, and per issue the
// time in each stage, the attempts and how it ended. The card drawer shows the
// same for one issue (metricBox).
import { el } from "@shared/helpers/dom";
import { t } from "@shared/i18n";
import { pill, type Tone } from "@shared/ui/atoms/pill/pill";
import type { FlowCard } from "@shared/api/types";
import { cardMetric, duration, STAGES, summarize, type CardMetric, type Outcome, type Stage } from "../../../model/metrics";
import { matchingCards, selectCard, type KanbanCtx } from "../context";

const OUTCOMES: Record<Outcome, [string, Tone] | null> = {
  first: ["sekali jadi", "ok"],
  again: ["diulang", "warn"],
  running: ["berjalan", "info"],
  waiting: ["belum mulai", "off"],
  unknown: null,
};

const HEADS: [string, string][] = [["Issue", "30%"], ["Waktu per tahap", "32%"], ["Percobaan", "17%"], ["Dikembalikan", "10%"], ["Hasil", "11%"]];

function swatch(stage: Stage): HTMLElement {
  const box = el("i", "fm-dot");
  box.dataset.stage = stage;
  return box;
}

/** The stages side by side, as wide as `total` is of `max`. */
function bar(ms: Record<Stage, number>, total: number, max: number): HTMLElement {
  const box = el("div", "fm-bar");
  // Written in the page's language here: a label made of several words is no dictionary key.
  box.dataset.noI18n = "";
  box.style.width = `${(total / max) * 100}%`;
  const said: string[] = [];
  for (const [stage, name] of STAGES) {
    if (!ms[stage]) continue;
    const part = el("i");
    part.dataset.stage = stage;
    part.style.flexGrow = String(ms[stage]);
    part.title = `${t(name)} · ${t(duration(ms[stage]))}`;
    said.push(part.title);
    box.append(part);
  }
  box.setAttribute("role", "img");
  box.setAttribute("aria-label", said.join(", "));
  return box;
}

/** Parts with a dot between them, each translated by itself. */
function joined(parts: string[]): HTMLElement[] {
  return parts.flatMap((part, i) => (i ? [el("span", "", " · "), el("span", "", part)] : [el("span", "", part)]));
}

function tries(m: CardMetric): HTMLElement[] {
  return joined([m.work ? `${m.work}× kerja` : "", m.reviews ? `${m.reviews}× review` : "", m.qa ? `${m.qa}× QA` : ""].filter(Boolean));
}

function tile(label: string, value: string, of = ""): HTMLElement {
  const box = el("div", "fm-tile");
  const line = el("b");
  line.append(el("span", "", value));
  if (of) line.append(el("span", "fm-of", of));
  box.append(el("small", "", label), line);
  return box;
}

function row(ctx: KanbanCtx, m: CardMetric, max: number): HTMLElement {
  const { card } = m;
  const line = el("tr");
  line.classList.toggle("chosen", card.id === ctx.ui.selected);
  const issue = el("td");
  const open = ctx.button("", () => selectCard(ctx, card));
  open.classList.add("flow-work-link", "ghost");
  open.dataset.workCard = card.id;
  open.append(el("code", "flow-code no-i18n", card.id), el("strong", "no-i18n", card.title));
  issue.append(open);
  const time = el("td");
  if (m.ms && m.total) {
    const cell = el("div", "fm-time");
    const track = el("div", "fm-track");
    track.append(bar(m.ms, m.total, max));
    cell.append(track, el("b", "", duration(m.total)));
    time.append(cell);
  } else time.append(el("span", "fm-n", "—"));
  const attempts = el("td", "fm-n");
  const parts = tries(m);
  attempts.append(...(parts.length ? parts : [el("span", "", "—")]));
  const result = el("td");
  const said = OUTCOMES[m.outcome];
  result.append(said ? pill(...said) : el("span", "fm-n", "—"));
  line.append(issue, time, attempts, el("td", "fm-n", m.returned ? `${m.returned}×` : "—"), result);
  return line;
}

export function metricsView(ctx: KanbanCtx): { root: HTMLElement; draw(): void } {
  const root = el("section", "fm");

  function draw(): void {
    const rows = matchingCards(ctx).map((card) => cardMetric(card, ctx.flow.issue_metrics));
    const s = summarize(rows);
    const tiles = el("div", "fm-tiles");
    tiles.append(
      tile("Issue selesai", String(s.done), `dari ${s.issues} issue`),
      tile("Lolos di percobaan pertama", s.judged ? String(s.first) : "—", s.judged ? `dari ${s.judged} selesai` : ""),
      tile("Waktu tengah sampai selesai", s.median === null ? "—" : duration(s.median)),
      tile("Total menunggu kamu", s.owner ? duration(s.owner) : "—"),
    );
    const legend = el("div", "fm-legend");
    for (const [stage, name] of STAGES) {
      const key = el("span");
      key.append(swatch(stage), el("span", "", name));
      legend.append(key);
    }
    const table = el("table", "flow-issues-table");
    const heads = el("tr");
    for (const [name, width] of HEADS) {
      const cell = el("th", "", name);
      cell.scope = "col";
      cell.style.width = width;
      heads.append(cell);
    }
    const thead = el("thead");
    thead.append(heads);
    const body = el("tbody");
    const max = Math.max(1, ...rows.map((m) => m.total));
    body.append(...rows.map((m) => row(ctx, m, max)));
    if (!rows.length) {
      const empty = el("tr");
      const cell = el("td", "sp-dim", ctx.flow.pipeline.cards.length ? "Tidak ada tugas yang cocok dengan filter." : "Belum ada tugas");
      cell.colSpan = HEADS.length;
      empty.append(cell);
      body.append(empty);
    }
    table.append(thead, body);
    const scroll = el("div", "flow-list-scroll");
    scroll.append(table);
    const list = el("div", "flow-list");
    list.append(legend, scroll);
    root.replaceChildren(tiles, list, el("p", "fm-note", "Waktu di Backlog tidak dihitung. Token dan biaya per issue belum tersedia."));
  }
  return { root, draw };
}

/** The drawer's "Waktu & percobaan"; nothing for a card with no time recorded. */
export function metricBox(ctx: KanbanCtx, card: FlowCard): HTMLElement[] {
  const m = cardMetric(card, ctx.flow.issue_metrics);
  if (!m.ms || !m.total) return [];
  const box = el("div", "fm-box");
  const head = el("div", "fm-h");
  head.append(el("b", "", "Waktu & percobaan"), el("b", "", duration(m.total)));
  box.append(head, bar(m.ms, m.total, m.total));
  for (const [stage, name] of STAGES) {
    if (!m.ms[stage]) continue;
    const line = el("div", "fm-row");
    line.append(swatch(stage), el("span", "", name), el("b", "", duration(m.ms[stage])));
    box.append(line);
  }
  const parts = tries(m);
  if (m.returned) parts.push(...(parts.length ? [el("span", "", " · ")] : []), el("span", "", `${m.returned}× dikembalikan`));
  if (parts.length) {
    const note = el("p", "fm-note");
    note.append(...parts);
    box.append(note);
  }
  return [box];
}
