// The orchestrator's panel, opened from the toolbar: progress, who works and
// who reviews, the safety brakes as meters, and the log.
import { el } from "@shared/helpers/dom";
import { badge } from "@shared/ui/atoms/badge/badge";
import { pill } from "@shared/ui/atoms/pill/pill";
import { tile } from "@shared/ui/molecules/tile/tile";
import { MODES } from "@domains/orchestration";
import type { KanbanCtx } from "../context";
import { toggleOrchestrator } from "./toolbar";

function meter(label: string, value: string, fraction: number, tone: "ok" | "warn"): HTMLElement {
  const row = el("div", "flow-meter");
  const bar = el("div", "flow-meter-bar");
  const fill = el("i", tone);
  fill.style.width = `${Math.round(Math.min(1, Math.max(0, fraction)) * 100)}%`;
  bar.append(fill);
  row.append(el("span", "", label), el("small", "", value), bar);
  return row;
}

function agentLine(ctx: KanbanCtx, id: string, role: string): HTMLElement {
  const row = el("div", "flow-agent-line");
  const name = el("b", "", ctx.store.agent(id)?.name ?? id);
  name.dataset.noI18n = "";
  row.append(badge(ctx.store.agent(id), true), name, el("span", "sp-dim", role));
  return row;
}

export function orchestratorPanel(ctx: KanbanCtx): HTMLElement {
  const { cards, orch } = ctx.flow.pipeline;
  const o = ctx.orchestration;
  const out = el("aside", "flow-board-aside flow-stack");
  const stats = el("div", "flow-orch-stats");
  const done = cards.filter((c) => c.status === "selesai").length;
  const waiting = cards.filter((c) => (c.status === "review" && !c.reviewer) || c.status === "terblokir").length;
  for (const [value, label] of [[done, "selesai"], [cards.filter((c) => c.status === "dikerjakan").length, "jalan"], [waiting, "menunggu kamu"]] as const) {
    const stat = el("div");
    stat.append(el("b", "", String(value)), el("span", "sp-dim", label));
    stats.append(stat);
  }
  const progress = el("progress", "flow-progress");
  progress.max = Math.max(1, cards.length);
  progress.value = done;
  progress.setAttribute("aria-label", "Tugas selesai");
  const body: HTMLElement[] = [stats, progress];
  const executor = o?.executor || orch.agent || ctx.flow.pipeline.settings.worker;
  if (executor) body.push(agentLine(ctx, executor, "eksekutor"));
  for (const rule of o?.labels ?? []) body.push(agentLine(ctx, rule.agent, `label ${rule.label}`));
  if (o?.after_done === "ai" && o.reviewer) body.push(agentLine(ctx, o.reviewer, "AI reviewer"));
  const actions = el("div", "flow-actions");
  const settings = ctx.button("Buka pengaturan", ctx.openOrchestration);
  const control = ctx.button(orch.running ? "Jeda" : "Mulai", () => toggleOrchestrator(ctx));
  control.disabled ||= !orch.running && !ctx.flow.ready.length && !cards.some((c) => c.status === "dikerjakan" && c.session);
  actions.append(settings, control);
  body.push(actions);
  const mode = o ? MODES.find((m) => m.key === o.mode)?.name ?? "" : "";
  out.append(tile("Orkestrasi", body, pill(orch.running ? mode || "berjalan" : "dijeda", orch.running ? "info" : "off")));
  if (o && (o.quota_pause || o.stop_after_blocked)) {
    const brakes: HTMLElement[] = [];
    const used = ctx.store.state.usage.find((u) => executor.startsWith(u.agent))?.fiveHour;
    if (o.quota_pause && used != null) brakes.push(meter(`Kuota ${ctx.store.agent(executor)?.name ?? executor}`, `${used}% · jeda di ${o.quota_pause}%`, used / o.quota_pause, used >= o.quota_pause * 0.9 ? "warn" : "ok"));
    if (o.stop_after_blocked) brakes.push(meter("Terblokir berturut", `${orch.blocked_run ?? 0} dari ${o.stop_after_blocked}`, (orch.blocked_run ?? 0) / o.stop_after_blocked, "warn"));
    if (brakes.length) out.append(tile("Rem pengaman", brakes));
  }
  const lines = el("ul", "flow-notes");
  lines.append(...orch.log.slice(-12).reverse().map((line) => el("li", "", line)));
  const log = tile("Log eksekusi", orch.log.length ? [lines] : [el("p", "sp-dim", "Aktivitas eksekusi akan muncul di sini.")]);
  log.classList.add("flow-execution-log");
  out.append(log);
  return out;
}
