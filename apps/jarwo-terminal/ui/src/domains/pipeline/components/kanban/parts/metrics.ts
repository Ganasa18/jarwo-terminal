// The Metrik view: a summary of the issues the filters leave, and per issue the
// time in each stage, the attempts and how it ended. The card drawer shows the
// same for one issue (metricBox).
import { el } from "@shared/helpers/dom";
import { t } from "@shared/i18n";
import { pill, type Tone } from "@shared/ui/atoms/pill/pill";
import type { FlowCard } from "@shared/api/types";
import { amount, cardMetric, duration, money, STAGES, summarize, tokens, type CardMetric, type Outcome, type Stage } from "../../../model/metrics";
import { matchingCards, selectCard, type KanbanCtx } from "../context";

const OUTCOMES: Record<Outcome, [string, Tone] | null> = {
  first: ["sekali jadi", "ok"],
  again: ["diulang", "warn"],
  running: ["berjalan", "info"],
  waiting: ["belum mulai", "off"],
  unknown: null,
};

const HEADS: [string, string][] = [["Issue", "26%"], ["Waktu per tahap", "26%"], ["Percobaan", "14%"], ["Dikembalikan", "11%"], ["Token", "13%"], ["Hasil", "10%"]];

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

/** Tokens over calls, and the cost where a CLI logged one. */
function used(m: CardMetric): HTMLElement {
  if (!m.usage) return el("span", "fm-n", "—");
  const { calls, cost } = m.usage;
  const box = el("div", "fm-tok");
  box.append(el("b", "no-i18n", amount(tokens(m.usage))), cost === null ? el("small", "", `${calls} panggilan`) : el("small", "no-i18n", `${calls} · ${money(cost)}`));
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
  const spent = el("td");
  spent.append(used(m));
  line.append(issue, time, attempts, el("td", "fm-n", m.returned ? `${m.returned}×` : "—"), spent, result);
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
      tile("Token dipakai", s.tokens ? amount(s.tokens) : "—", s.cost === null ? "" : `${money(s.cost)} tercatat`),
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
    root.replaceChildren(tiles, list, el("p", "fm-note", "Waktu di Backlog tidak dihitung. Token dibaca dari catatan tiap CLI, termasuk yang dibaca dari cache. Biaya hanya ada bila CLI mencatatnya (Pi, OpenCode)."));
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

const ROLES = [["worker", "work", "Agen bekerja"], ["review", "review", "Review AI"], ["qa", "qa", "QA"]] as const;

/** The drawer's "Token": per role, and what a CLI logged of the cost. */
export function tokenBox(ctx: KanbanCtx, card: FlowCard): HTMLElement[] {
  const { usage } = cardMetric(card, ctx.flow.issue_metrics);
  if (!usage) return [];
  const box = el("div", "fm-box");
  const head = el("div", "fm-h");
  head.append(el("b", "", "Token"), el("b", "no-i18n", amount(tokens(usage))));
  box.append(head);
  for (const [role, stage, name] of ROLES) {
    const part = usage.roles[role];
    if (!part) continue;
    const line = el("div", "fm-row");
    line.append(swatch(stage), el("span", "", name), el("b", "no-i18n", amount(part)));
    box.append(line);
  }
  const note = el("p", "fm-note");
  note.append(...joined([
    `${usage.calls} panggilan model`,
    usage.cache_read ? `${amount(usage.cache_read)} dari cache` : "",
    usage.cost === null ? "biaya tidak dicatat CLI" : `${money(usage.cost)} tercatat`,
    usage.unread ? `${usage.unread} sesi belum terbaca` : "",
  ].filter(Boolean)));
  box.append(note);
  return [box];
}
