// A finished blueprint: its documents and decisions, and its flows to Diagram.
import { el } from "@shared/helpers/dom";
import type { SpecOpened } from "@shared/api/types";
import { button } from "@shared/ui/atoms/button/button";
import { isUserFlow } from "../../../model/steps";
import type { SpecCtx } from "../context";

export function doneCard(ctx: SpecCtx, spec: SpecOpened): HTMLElement {
  const s = spec.state;
  const card = el("div", "sp-block sp-done");
  card.append(el("div", "sp-dt", `Blueprint ${s.name} selesai`), el("p", "sp-dim", `${spec.files.length} dokumen dan ${s.answers.length} keputusan di ${spec.dir}/`));
  const flowsBox = el("div", "sp-flows");
  const hasFlow = spec.files.some((f) => isUserFlow(f.file));
  flowsBox.append(el("b", "", hasFlow ? "Alur dari USER_FLOW.md" : "Belum ada USER_FLOW.md"), el("p", "sp-dim", hasFlow ? "Tiap blok flowchart dibuka sebagai diagram biasa di menu Diagram." : "Minta agen menulis alurnya dengan blok mermaid flowchart."));
  card.append(flowsBox);
  const acts = el("div", "sp-acts wide");
  const go = button("Buka alur di Diagram", () => void ctx.hook.toDiagram(ctx.openDiagram), { primary: true });
  go.disabled = !hasFlow;
  acts.append(go, button("Buka dokumen", () => spec.files[0] && void ctx.hook.showDoc(spec.files[0].file)));
  card.append(acts);
  return card;
}
