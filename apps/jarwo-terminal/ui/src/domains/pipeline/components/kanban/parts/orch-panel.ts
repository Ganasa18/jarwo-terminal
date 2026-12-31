import { el } from "@shared/helpers/dom";
import { t } from "@shared/i18n";
import type { KanbanCtx } from "../context";

export function executionActions(ctx: KanbanCtx): HTMLElement {
  const { cards, orch } = ctx.flow.pipeline;
  const actions = el("div", "flow-actions flow-workflow-controls");
  const settings = ctx.button("Pengaturan", ctx.openOrchestration);
  settings.dataset.flowFocus = "workflow-settings";
  const control = ctx.button(orch.running ? "Jeda eksekusi" : "Mulai eksekusi",
    () => void ctx.run(() => ctx.store.backend.flowOrchestrate(ctx.root, ctx.name, !orch.running, "", 0)), true);
  control.dataset.orch = orch.running ? "pause" : "start";
  control.dataset.flowFocus = "workflow-execution";
  const assigned = cards.some((card) => card.status === "dikerjakan" && card.session);
  // After "Hentikan semua" a review or QA run may be all there is to go on with.
  const waiting = Boolean(orch.halted) && cards.some((card) => card.status === "review" || card.status === "qa");
  control.disabled ||= !orch.running && ((!ctx.flow.ready.length && !assigned && !waiting) || Boolean(ctx.flow.gates.issues));
  actions.append(settings);
  const agents = cards.filter((card) => (card.status === "dikerjakan" && card.session) || (card.status === "review" && card.reviewer) || (card.status === "qa" && card.tester)).length;
  if (agents) {
    const stop = ctx.button("Hentikan semua", () => {
      if (window.confirm(t(`Hentikan semua agen yang sedang jalan (${agents})? Pekerjaannya tetap di foldernya dan dilanjutkan saat eksekusi dimulai lagi.`))) void ctx.run(() => ctx.store.backend.flowStopAll(ctx.root, ctx.name));
    });
    stop.dataset.flowFocus = "workflow-stop-all";
    actions.append(stop);
  }
  actions.append(control);
  return actions;
}
