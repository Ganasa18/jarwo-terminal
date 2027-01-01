// Workflow › "Yang macet": how long cards stood still in the last 24 hours, by
// cause and one by one, with what Jarwo went by and did. Read from the log a
// developer can copy or open (domains/pipeline/stuck.rs).
import type { StuckEvent, StuckLog } from "@shared/api/package-types";
import { el } from "@shared/helpers/dom";
import { errorMessage } from "@shared/helpers/error";
import { getLang } from "@shared/i18n";
import { duration, spoken } from "../../../model/metrics";
import { asLines, causeText, didText, eventText } from "../../../model/stuck";
import type { KanbanCtx } from "../context";
import { runName } from "./who";

const id = (e: StuckEvent) => `${e.at}-${e.card}-${e.cause}`;

function detail(ctx: KanbanCtx, e: StuckEvent): HTMLElement {
  const box = el("div", "flow-stuck-detail");
  const row = (name: string, value: string) => { if (value) box.append(el("span", "", name), el("code", "no-i18n", value)); };
  row("Kode", e.cause);
  row("Aturan", e.rule);
  row("Perintah terakhir", e.command);
  if (e.agent) {
    const agent = ctx.store.agent(e.agent)?.name ?? e.agent;
    row("Sesi", [agent, e.model ? `${runName(ctx.store, e)}${e.effort ? ` ${e.effort}` : ""}` : "", e.session].filter(Boolean).join(", "));
  }
  if (e.attempt) row("Percobaan", String(e.attempt));
  row("Issue", e.card);
  return box;
}

function event(ctx: KanbanCtx, log: StuckLog, e: StuckEvent, redraw: () => void): HTMLElement[] {
  const { ui, store } = ctx;
  const open = ui.stuckOpen === id(e);
  const row = el("button", "flow-stuck-row");
  row.type = "button";
  row.setAttribute("aria-expanded", String(open));
  row.addEventListener("click", () => { ui.stuckOpen = open ? "" : id(e); redraw(); });
  const time = new Date(e.at).toLocaleTimeString(getLang(), { hour: "2-digit", minute: "2-digit", hour12: false }).replace(".", ":");
  const agent = store.agent(e.agent)?.name ?? e.agent;
  row.append(
    el("span", "no-i18n", time), el("b", e.title ? "no-i18n" : "", e.title || "Semua kartu"), el("span", "", eventText(e, agent)),
    el("span", e.until ? "sp-dim" : "c-ask", didText(e, store.agent(e.to)?.name ?? e.to)), el("span", "", duration((e.until || log.now) - e.at)),
  );
  return open ? [row, detail(ctx, e)] : [row];
}

function body(ctx: KanbanCtx, log: StuckLog, redraw: () => void): HTMLElement[] {
  const head = el("header");
  const title = el("h2");
  if (log.events.length) title.append(el("span", "", "Macet"), " ", el("span", "", spoken(log.lost_ms)));
  else title.append(el("span", "", "Tidak ada yang macet"));
  const work = el("p", "sp-dim");
  work.append(el("span", "", "Agen bekerja"), " ", el("span", "", spoken(log.worked_ms)), " ", el("span", "", "dalam 24 jam terakhir."));
  head.append(title, work);
  if (!log.events.length) return [head];
  const causes = el("section");
  causes.append(el("h4", "", "Penyebab"));
  const max = Math.max(1, ...log.causes.map((c) => c.ms));
  for (const cause of log.causes) {
    const row = el("div", "flow-cause");
    const track = el("div");
    const bar = el("i");
    bar.style.width = `${(cause.ms / max) * 100}%`;
    track.append(bar);
    row.title = `${cause.times}×`;
    row.append(el("span", "", causeText(cause.cause)), track, el("span", "", duration(cause.ms)));
    causes.append(row);
  }
  const events = el("section");
  events.append(el("h4", "", "Kejadian"), ...log.events.flatMap((e) => event(ctx, log, e, redraw)));
  const kept = el("small", "sp-dim");
  kept.append(el("span", "", "Tersimpan di"), " ", el("span", "no-i18n", log.file));
  return [head, causes, events, kept];
}

/** `copy`: the page's "Salin log" button, which has something to copy once the log is read. */
export function stuckPage(ctx: KanbanCtx, copy: HTMLButtonElement): HTMLElement {
  const { ui, store } = ctx;
  const root = el("div", "flow-stuck");
  root.dataset.i18nCtx = "macet";
  const draw = () => {
    copy.disabled = !ui.stuck?.events.length;
    root.replaceChildren(...(ui.stuck ? body(ctx, ui.stuck, draw) : [el("p", "sp-dim", "Memuat log…")]));
  };
  draw();
  void store.backend.flowStuck(ctx.root, ctx.name).then((log) => { ui.stuck = log; draw(); }, (e) => root.replaceChildren(el("p", "flow-error", errorMessage(e))));
  return root;
}

/** The log as it is in the file, one event per line. */
export function copyLog(ctx: KanbanCtx, button: HTMLButtonElement): void {
  void navigator.clipboard?.writeText(asLines(ctx.ui.stuck?.events ?? [])).then(() => {
    button.textContent = "Tersalin";
    window.setTimeout(() => { button.textContent = "Salin log"; }, 1500);
  }, () => undefined);
}
