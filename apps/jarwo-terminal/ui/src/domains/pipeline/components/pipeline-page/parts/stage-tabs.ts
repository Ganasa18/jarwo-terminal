import { el } from "@shared/helpers/dom";
import type { PageCtx } from "../context";

const sections = [["spec", "Spec & Review"], ["tasks", "Pekerjaan"], ["workflow", "Workflow"]] as const;

export function pipelineTabs(ctx: PageCtx): HTMLElement {
  const tabs = el("nav", "flow-nav");
  tabs.setAttribute("aria-label", "Pipeline");
  const section = ctx.s.page === "tasks" || ctx.s.page === "workflow" ? ctx.s.page : "spec";
  for (const [key, label] of sections) {
    const tab = ctx.btn(label, () => { if (ctx.s.page !== key) ctx.hook.go(key); });
    tab.dataset.section = key;
    tab.dataset.flowFocus = key;
    if (section === key) tab.setAttribute("aria-current", "page");
    tabs.append(tab);
  }
  return tabs;
}
