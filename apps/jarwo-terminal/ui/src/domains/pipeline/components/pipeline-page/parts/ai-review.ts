// Independent review: two reviewer agents (with the MCP installed) vote.
import { el } from "@shared/helpers/dom";
import { field } from "@shared/ui/molecules/field/field";
import { tile } from "@shared/ui/molecules/tile/tile";
import type { PageCtx } from "../context";

export function aiReview(ctx: PageCtx): HTMLElement {
  const { s, hook, store } = ctx;
  if (!s.showAi) {
    return tile("Review independen", [ctx.btn("Siapkan voting AI", () => {
      hook.state.set({ showAi: true });
      hook.loadMcp();
    })]);
  }
  const options = s.mcp?.relay ? s.mcp.targets.filter((agent) => agent.found && agent.installed) : [];
  if (!options.length) return tile("Voting AI", [el("p", "sp-dim", s.mcp ? "Pasang MCP jarwo-terminal pada minimal satu CLI reviewer." : "Memeriksa MCP…"), ctx.btn("Buka MCP", ctx.open.mcp)]);
  const fields = [0, 1].map((i) => {
    const select = el("select", "vsel");
    for (const agent of options) {
      const option = el("option", "", agent.name);
      option.value = agent.agent;
      select.append(option);
    }
    const preferred = s.agents[i] || s.orchestration?.reviewers[s.stage]?.[i] || s.flow?.pipeline.settings.reviewers[s.stage]?.[i];
    s.agents[i] = preferred && options.some((agent) => agent.agent === preferred) ? preferred : options[i % options.length].agent;
    select.value = s.agents[i];
    select.disabled = s.busy;
    select.addEventListener("change", () => { s.agents[i] = select.value; });
    return field(`Reviewer ${i + 1}`, select);
  });
  return tile("Voting AI", [...fields, ctx.btn("Mulai voting AI", () => void hook.run(() => store.backend.flowReviewStart(s.workspace, s.name, s.stage, [...s.agents])), true)]);
}
