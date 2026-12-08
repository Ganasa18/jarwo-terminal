import { el } from "@shared/helpers/dom";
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
  control.disabled ||= !orch.running && ((!ctx.flow.ready.length && !assigned) || Boolean(ctx.flow.gates.issues));
  actions.append(settings, control);
  return actions;
}
