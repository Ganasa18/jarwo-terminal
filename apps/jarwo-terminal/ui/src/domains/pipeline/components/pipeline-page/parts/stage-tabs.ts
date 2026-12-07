// The pipeline's steps as tabs, numbered, a tick on an approved gate.
import { el } from "@shared/helpers/dom";
import type { FlowOpened } from "@shared/api/types";
import { isStage, pageLabels, type Page } from "../../../model/stages";
import type { PageCtx } from "../context";

export function stageTabs(ctx: PageCtx, flow: FlowOpened): HTMLElement {
  const tabs = el("nav", "flow-actions flow-stages");
  tabs.setAttribute("aria-label", "Tahapan pipeline");
  for (const [index, key] of (Object.keys(pageLabels) as Page[]).entries()) {
    const tab = ctx.btn(pageLabels[key], () => ctx.hook.go(key));
    const approved = isStage(key) && ["disetujui", "dilewati"].includes(flow.pipeline[key].status);
    tab.prepend(el("span", `flow-step-number${approved ? " complete" : ""}`, approved ? "✓" : String(index + 1)));
    tab.setAttribute("aria-current", ctx.s.page === key ? "step" : "false");
    tabs.append(tab);
  }
  return tabs;
}
