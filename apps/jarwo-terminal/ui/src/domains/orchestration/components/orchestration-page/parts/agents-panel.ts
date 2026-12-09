// An agent per label: a card with that label goes to that agent instead of
// its queue's (the queues and their agents: queues-panel.ts).
import { el } from "@shared/helpers/dom";
import { tile } from "@shared/ui/molecules/tile/tile";
import { agentPicker, type OrchCtx } from "../context";

export function agentsPanel(ctx: OrchCtx): HTMLElement {
  const { hook } = ctx;
  const s = ctx.s.settings!;
  const rows: HTMLElement[] = [
    el("p", "orch-note", "Eksekutor kosong: agen generator issue, lalu satu-satunya agen yang terpasang."),
  ];
  const labels = el("div", "orch-rules");
  s.labels.forEach((rule, i) => {
    const row = el("div", "orch-rule");
    const name = el("input", "vin");
    name.value = rule.label;
    name.placeholder = "label, mis. frontend";
    name.setAttribute("aria-label", "Label");
    name.addEventListener("change", () => hook.setLabel(i, { label: name.value }));
    const remove = el("button", "orch-x", "✕");
    remove.type = "button";
    remove.setAttribute("aria-label", "Hapus aturan");
    remove.addEventListener("click", () => hook.removeLabel(i));
    row.append(name, el("span", "orch-arrow", "→"), agentPicker(ctx, rule.agent, "Agen untuk label ini", (agent) => hook.setLabel(i, { agent }), "", true), remove);
    labels.append(row);
  });
  const add = el("button", "btn ghost orch-add", "+ Tambah aturan");
  add.type = "button";
  add.addEventListener("click", () => hook.addLabel());
  labels.append(add);
  rows.push(labels);
  return tile("Agen per label", rows);
}
