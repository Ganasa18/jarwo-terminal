// The bar over the page: the interview's steps, or the document's tabs.
import { el } from "@shared/helpers/dom";
import { button } from "@shared/ui/atoms/button/button";
import { docCount } from "../../../model/activity";
import { STEPS } from "../../../model/steps";
import type { SpecCtx } from "../context";

export function drawBar(ctx: SpecCtx, bar: HTMLElement): void {
  const { s, hook } = ctx;
  if (s.mode === "new" || !s.spec) return void bar.replaceChildren(el("b", "", "Blueprint baru"));
  if (s.mode === "docs") {
    const tabs = el("div", "sp-tabs");
    for (const [on, label] of [[false, "Pratinjau"], [true, "Markdown"]] as const) {
      const tab = el("button", on === s.raw ? "on" : "", label);
      tab.type = "button";
      tab.addEventListener("click", () => hook.setRaw(on));
      tabs.append(tab);
    }
    const back = button("Kembali ke ringkasan", () => hook.setMode("progress"));
    return void bar.replaceChildren(el("b", "", s.doc), tabs, el("span", "sp-sp"), back);
  }
  const spec = s.spec;
  const steps = el("div", "sp-steps");
  // A project that already exists has no interview and no stack to choose.
  const list = spec.state.existing ? STEPS.filter(([k]) => k !== "interview" && k !== "stack") : STEPS;
  const at = list.findIndex(([k]) => k === spec.state.stage);
  const docs = docCount(spec);
  list.forEach(([k, label], i) => {
    const q = hook.question();
    let text = label;
    if (i === at && k === "interview" && (q?.number || spec.state.answers.length)) text = `${label} ${q?.number ?? spec.state.answers.length}${q?.total ? ` / ${q.total}` : ""}`;
    if (i === at && k === "menulis" && docs.planned) text = `${label} ${docs.written} / ${docs.planned}`;
    steps.append(el("span", i < at ? "done" : i === at ? "now" : "", text));
  });
  bar.replaceChildren(steps, el("span", "sp-sp"), el("span", "sp-dim no-i18n", spec.state.name));
}
