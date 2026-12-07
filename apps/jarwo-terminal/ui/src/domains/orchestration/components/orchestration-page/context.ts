// What the Orkestrasi agen page's parts share: the hook, its state, an agent
// picker that shows the agent's badge beside it, and two row shapes.
import type { Store } from "@app/state/store";
import { el } from "@shared/helpers/dom";
import { badge } from "@shared/ui/atoms/badge/badge";
import type { OrchestrationHook, OrchestrationState } from "../../hooks/use-orchestration";

export interface OrchCtx {
  store: Store;
  hook: OrchestrationHook;
  s: OrchestrationState;
}

/** A select of the agents with the MCP; `value` stays listed even when it is not one of them. */
export function agentPicker(ctx: OrchCtx, value: string, label: string, change: (agent: string) => void, empty = ""): HTMLElement {
  const wrap = el("div", "orch-agent");
  const select = el("select", "vsel");
  select.setAttribute("aria-label", label);
  const options: [string, string][] = [...ctx.s.agents];
  if (value && !options.some(([id]) => id === value)) options.unshift([value, ctx.store.agent(value)?.name ?? value]);
  if (empty) options.unshift(["", empty]);
  for (const [id, name] of options) {
    const o = el("option", "", name);
    o.value = id;
    if (id) o.dataset.noI18n = "";
    select.append(o);
  }
  select.value = value;
  select.addEventListener("change", () => change(select.value));
  wrap.append(badge(ctx.store.agent(value), true), select);
  return wrap;
}

/** A setting on one row: its name, what it does, and its control on the right. */
export function optionRow(title: string, note: string, control: HTMLElement): HTMLElement {
  const row = el("div", "orch-opt");
  const text = el("div");
  text.append(el("b", "", title), el("small", "", note));
  row.append(text, control);
  return row;
}

/** One choice of a few, as a card with a radio. */
export function choice(title: string, note: string, on: boolean, pick: () => void): HTMLElement {
  const b = el("button", `orch-choice${on ? " on" : ""}`);
  b.type = "button";
  b.setAttribute("role", "radio");
  b.setAttribute("aria-checked", String(on));
  b.append(el("span", "orch-radio"), el("b", "", title), el("small", "", note));
  b.addEventListener("click", pick);
  return b;
}
