// The Workflow log as a terminal: oldest first, newest at the bottom, coloured by
// what happened (errors, waits and revisions, passes). It follows new lines until
// the owner scrolls up; a click on an issue id shows that issue alone.
import { el } from "@shared/helpers/dom";
import { workflowActivity } from "../../../model/activity";
import { localTime, logTone } from "../../../model/diagram";
import type { KanbanCtx } from "../context";
import { dropdown } from "./toolbar";

const sourceLabels = new Set(["AI reviewer", "Pemilik", "Issue Generator", "Orchestrator"]);
const tones: [string, string][] = [["", "Semua"], ["err", "Error"], ["wait", "Limit & revisi"]];

export function activitySection(ctx: KanbanCtx): HTMLElement {
  const { cards, orch } = ctx.flow.pipeline;
  const { ui } = ctx;
  const selected = cards.find((card) => card.id === ui.workflowIssue);
  const offset = -new Date().getTimezoneOffset();
  const rows = workflowActivity(orch.log, cards.map((card) => card.id), selected?.id).reverse()
    .map((entry) => ({ ...entry, tone: logTone(entry.event, entry.source) }))
    .filter((entry) => !ui.workflowTone || entry.tone === ui.workflowTone);

  const term = el("section", "wf-term");
  term.setAttribute("aria-label", "Log workflow");
  const bar = el("div", "wf-term-bar");
  const dots = el("span", "wf-term-dots");
  dots.append(el("i"), el("i"), el("i"));
  bar.append(dots, el("b", "", "log workflow"));
  for (const [tone, label] of tones) {
    const chip = ctx.button(label, () => { ui.workflowTone = tone as typeof ui.workflowTone; ctx.redraw(); });
    chip.className = "wf-term-chip";
    chip.setAttribute("aria-pressed", String(ui.workflowTone === tone));
    chip.dataset.flowFocus = `workflow-tone-${tone || "all"}`;
    bar.append(chip);
  }
  const filter = dropdown([["", "Semua issue"], ...cards.map((card): [string, string] => [card.id, `${card.id} · ${card.title}`])], selected?.id ?? "");
  for (const option of filter.options) if (option.value) option.classList.add("no-i18n");
  filter.classList.add("wf-term-select");
  filter.setAttribute("aria-label", "Issue workflow");
  filter.dataset.flowFocus = "workflow-issue";
  filter.addEventListener("change", () => { ui.workflowIssue = filter.value; ctx.redraw(); });
  const follow = ctx.button("● Ikuti", () => { ui.workflowFollow = !ui.workflowFollow; ctx.redraw(); });
  follow.className = "wf-term-chip";
  follow.setAttribute("aria-pressed", String(ui.workflowFollow));
  follow.dataset.flowFocus = "workflow-follow";
  const copy = ctx.button("Salin", () => void navigator.clipboard?.writeText(rows.map((r) => [r.time && localTime(r.time, offset), r.issues.join(","), r.source, r.event].filter(Boolean).join("  ")).join("\n")));
  copy.classList.add("wf-term-copy");
  bar.append(filter, follow, copy);

  const body = el("div", "wf-term-body");
  body.setAttribute("role", "log");
  for (const row of rows) {
    const line = el("div", "wf-term-line");
    line.append(el("span", "wf-t-time no-i18n", row.time ? localTime(row.time, offset) : "--:--:--"));
    const ids = el("span", "wf-t-id no-i18n");
    if (!row.issues.length) ids.textContent = "—";
    for (const id of row.issues) {
      const link = el("button", "wf-t-link", id);
      link.type = "button";
      link.addEventListener("click", () => { ui.workflowIssue = id; ctx.redraw(); });
      ids.append(link);
    }
    const agent = row.source ? ctx.store.agent(row.source) : undefined;
    line.append(ids, el("span", `wf-t-src${sourceLabels.has(row.source) ? "" : " no-i18n"}`, agent?.name || row.source || ""), el("span", `wf-t-msg ${row.tone}${row.verbatim ? " no-i18n" : ""}`, row.event));
    body.append(line);
  }
  if (!rows.length) body.append(el("p", "wf-t-empty", selected ? "Tidak ada aktivitas untuk issue ini." : "Aktivitas eksekusi akan muncul di sini."));
  const cursor = el("div", "wf-term-line");
  cursor.append(el("span", "wf-t-cursor"));
  body.append(cursor);
  // Scrolling up stops following; the chip shows it without a redraw.
  body.addEventListener("wheel", (e) => {
    if (e.deltaY < 0 && ui.workflowFollow) { ui.workflowFollow = false; follow.setAttribute("aria-pressed", "false"); }
  }, { passive: true });
  if (ui.workflowFollow) requestAnimationFrame(() => { body.scrollTop = body.scrollHeight; });

  const foot = el("div", "wf-term-foot");
  const zone = el("span");
  zone.append(el("span", "", "waktu lokal"), el("span", "no-i18n", ` · UTC${offset >= 0 ? "+" : "−"}${Math.abs(offset / 60)}`));
  foot.append(el("span", "", `${rows.length} baris`), zone);
  term.append(bar, body, foot);
  return term;
}
