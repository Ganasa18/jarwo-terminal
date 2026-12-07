// Who works: the executor (and what stands in when it is empty), the AI
// reviewer when cards get an AI review, how many at once, an agent per label.
import { el } from "@shared/helpers/dom";
import { segment } from "@shared/ui/atoms/segment/segment";
import { field } from "@shared/ui/molecules/field/field";
import { tile } from "@shared/ui/molecules/tile/tile";
import { agentPicker, type OrchCtx } from "../context";

export function agentsPanel(ctx: OrchCtx): HTMLElement {
  const { hook } = ctx;
  const s = ctx.s.settings!;
  const rows: HTMLElement[] = [
    field("Agen eksekutor utama", agentPicker(ctx, s.executor, "Agen eksekutor utama", (agent) => hook.change({ executor: agent }), "Belum dipilih")),
    el("p", "orch-note", "Kalau kosong: agen generator issue, lalu satu-satunya agen yang terpasang."),
  ];
  if (s.after_done === "ai") rows.push(field("AI reviewer kartu", agentPicker(ctx, s.reviewer, "AI reviewer kartu", (agent) => hook.change({ reviewer: agent }))));
  const parallel = el("div", "orch-inline");
  parallel.append(segment([1, 2, 3, 4].map((n) => [n, String(n)] as const), s.parallel, "Jalan bersamaan", (n) => hook.change({ parallel: n })), el("small", "", "sesi per blueprint"));
  rows.push(field("Jalan bersamaan", parallel));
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
    row.append(name, el("span", "orch-arrow", "→"), agentPicker(ctx, rule.agent, "Agen untuk label ini", (agent) => hook.setLabel(i, { agent })), remove);
    labels.append(row);
  });
  const add = el("button", "btn ghost orch-add", "+ Tambah aturan");
  add.type = "button";
  add.addEventListener("click", () => hook.addLabel());
  labels.append(add);
  rows.push(field("Agen per label", labels));
  return tile("Agen", rows);
}
