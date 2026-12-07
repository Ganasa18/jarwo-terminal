// A card dropped on Dikerjakan with more than one agent and none chosen: which
// one works on it, and whether it becomes the workspace's executor.
import { el } from "@shared/helpers/dom";
import { badge } from "@shared/ui/atoms/badge/badge";
import { DEFAULT_ORCHESTRATION } from "@domains/orchestration";
import type { FlowCard } from "@shared/api/types";
import type { KanbanCtx } from "../context";

export function agentAsk(ctx: KanbanCtx, card: FlowCard): HTMLElement {
  const { ui, store } = ctx;
  const box = el("div", "flow-ask");
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-label", `Siapa yang mengerjakan ${card.id}?`);
  box.append(el("b", "flow-ask-h", `Siapa yang mengerjakan ${card.id}?`), el("p", "", `Ada ${ctx.eligible.length} agen terpasang dan belum ada agen utama. Kartu jalan begitu kamu memilih.`));
  const list = el("div", "flow-ask-list");
  list.setAttribute("role", "radiogroup");
  for (const [id, name] of ctx.eligible) {
    const option = el("button", `flow-ask-agent${ui.askAgent === id ? " on" : ""}`);
    option.type = "button";
    option.setAttribute("role", "radio");
    option.setAttribute("aria-checked", String(ui.askAgent === id));
    const label = el("b", "", name);
    label.dataset.noI18n = "";
    option.append(badge(store.agent(id), true), label);
    option.addEventListener("click", () => { ui.askAgent = id; ctx.redraw(); });
    list.append(option);
  }
  const save = el("label", "flow-ask-save");
  const check = el("input");
  check.type = "checkbox";
  check.checked = ui.askSave;
  check.addEventListener("change", () => { ui.askSave = check.checked; });
  save.append(check, el("span", "", "Simpan sebagai agen utama"));
  const cancel = ctx.button("Batal", () => { ui.asking = ""; ctx.redraw(); });
  cancel.classList.add("ghost");
  const go = ctx.button(`Jalankan ${card.id}`, () => {
    const agent = ui.askAgent;
    ui.asking = "";
    const saving = ui.askSave
      ? store.backend.orchestrationSave(ctx.root, { ...DEFAULT_ORCHESTRATION, ...ctx.orchestration, executor: agent }).then((o) => ctx.setOrchestration(o), () => undefined)
      : Promise.resolve();
    void saving.then(() => ctx.run(() => store.backend.flowCardMove(ctx.root, ctx.name, card.id, "dikerjakan", agent)));
  }, true);
  go.disabled = !ui.askAgent;
  const actions = el("div", "flow-ask-acts");
  actions.append(cancel, go);
  box.append(list, save, actions);
  return box;
}
