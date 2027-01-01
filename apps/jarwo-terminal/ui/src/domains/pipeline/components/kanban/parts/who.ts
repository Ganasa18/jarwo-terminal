// Who works on a card, on one line: the agent's logo, its model and its effort.
import type { Store } from "@app/state/store";
import { el } from "@shared/helpers/dom";
import { badge } from "@shared/ui/atoms/badge/badge";
import { modelName } from "../../../model/model-name";
import { spoken } from "../../../model/metrics";
import type { Run, Unit } from "../../../model/packages";

/** The model, or the agent when its CLI picks one. */
export const runName = (store: Store, run: { agent: string; model: string }): string => modelName(run.model) || (store.agent(run.agent)?.name ?? run.agent);

export function modelLine(store: Store, run: { agent: string; model: string; effort: string }): HTMLElement {
  const box = el("span", "flow-model no-i18n");
  box.title = [store.agent(run.agent)?.name ?? run.agent, run.model, run.effort].filter(Boolean).join(" · ");
  box.append(badge(store.agent(run.agent), true), el("span", "", runName(store, run)));
  if (run.effort) box.append(el("small", "", run.effort));
  return box;
}

const clocks = new Map<HTMLElement, number>();
let ticking = 0;

/** How long since `at`, kept current while it is on the page. */
function since(at: number): HTMLElement {
  const text = (from: number) => spoken(Math.max(0, Date.now() - from));
  const node = el("small", "c-busy", text(at));
  clocks.set(node, at);
  ticking ||= window.setInterval(() => {
    for (const [clock, from] of clocks) {
      if (!clock.isConnected) clocks.delete(clock);
      else clock.textContent = text(from);
    }
  }, 30_000);
  return node;
}

/** The agents a card shows on the board: in the queue who will do it, then those who did and do. */
export function shown(u: Unit, runs: Run[]): Run[] {
  return u.status === "backlog" ? runs.filter((r) => r.role === "worker") : runs.filter((r) => !r.planned);
}

const DID = { worker: "kerja", review: "review", qa: "QA" } as const;

/** One line per agent; at the right what it did, or for how long it has been at it. */
export function agentLines(store: Store, runs: Run[]): HTMLElement {
  const box = el("div", "flow-by");
  for (const run of runs) {
    const line = el("div");
    line.append(modelLine(store, run));
    if (run.live && run.role === "worker") line.append(since(run.at));
    else if (!run.planned) line.append(el("small", run.live ? "c-rev" : "", DID[run.role]));
    box.append(line);
  }
  return box;
}
