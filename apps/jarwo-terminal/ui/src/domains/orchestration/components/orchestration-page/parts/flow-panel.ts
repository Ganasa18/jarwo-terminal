// The way a card goes in this mode, and who acts at each step.
import { el } from "@shared/helpers/dom";
import { tile } from "@shared/ui/molecules/tile/tile";
import { flowNote, flowSteps } from "../../../model/modes";
import type { OrchCtx } from "../context";

export function flowPanel(ctx: OrchCtx): HTMLElement {
  const s = ctx.s.settings!;
  const strip = el("div", "orch-flow");
  flowSteps(s).forEach((step, i) => {
    if (i) strip.append(el("span", "orch-arrow", "→"));
    strip.append(el("span", `orch-step${step.who ? ` who-${step.who}` : ""}`, step.text));
  });
  return tile("Alur kartu", [strip, el("p", "orch-note", flowNote(s))]);
}
