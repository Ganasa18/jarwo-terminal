// What the Orkestrasi agen page's parts share: the hook, its state, an agent
// picker that shows the agent's badge beside it, and two row shapes.
import type { Store } from "@app/state/store";
import { el } from "@shared/helpers/dom";
import { badge } from "@shared/ui/atoms/badge/badge";
import type { OrchestrationHook, OrchestrationState } from "../../hooks/use-orchestration";
import { CONFIG, configName, isConfig, levelNames } from "../../model/levels";

export interface OrchCtx {
  store: Store;
  hook: OrchestrationHook;
  s: OrchestrationState;
}

/** The badge of a config choice: its levels stand in for an agent. */
function configBadge(): HTMLElement {
  const b = el("span", "ag sm orch-cfg-ag", "≡");
  b.setAttribute("aria-hidden", "true");
  return b;
}

/**
 * A select of the agents with the MCP; `value` stays listed even when it is
 * not one of them. With `configs`, the model configs (Model per tugas) are
 * offered too, as config:<name>.
 */
export function agentPicker(ctx: OrchCtx, value: string, label: string, change: (agent: string) => void, empty = "", configs = false): HTMLElement {
  const wrap = el("div", "orch-agent");
  const select = el("select", "vsel");
  select.setAttribute("aria-label", label);
  const saved = ctx.s.settings?.models.configs ?? [];
  const options: [string, string][] = [...ctx.s.agents];
  const known = options.some(([id]) => id === value) || (configs && saved.some((c) => CONFIG + c.name === value));
  if (value && !known) options.unshift([value, isConfig(value) ? `${configName(value)} (config tidak ada)` : ctx.store.agent(value)?.name ?? value]);
  if (empty) options.unshift(["", empty]);
  const option = (id: string, name: string) => {
    const o = el("option", "", name);
    o.value = id;
    if (id) o.dataset.noI18n = "";
    return o;
  };
  for (const [id, name] of options) select.append(option(id, name));
  if (configs && saved.length) {
    const group = el("optgroup");
    group.label = "Config model";
    for (const c of saved) group.append(option(CONFIG + c.name, `${c.name} · ${levelNames(c)}`));
    select.append(group);
  }
  select.value = value;
  select.addEventListener("change", () => change(select.value));
  wrap.append(isConfig(value) ? configBadge() : badge(ctx.store.agent(value), true), select);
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
