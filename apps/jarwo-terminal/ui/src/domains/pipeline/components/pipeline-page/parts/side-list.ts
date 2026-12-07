// The side column: the workspace, its blueprints, and who is reviewing now.
import { badge } from "@shared/ui/atoms/badge/badge";
import { sideHead, sideRow, sideSection } from "@shared/ui/molecules/side-list/side-list";
import { workspacePicker } from "@domains/workspace/components/workspace-picker";
import { stages } from "../../../model/stages";
import type { PageCtx } from "../context";

export function drawSide(ctx: PageCtx, side: HTMLElement): void {
  const { store, s, hook } = ctx;
  const picker = workspacePicker(store, (path) => void hook.list(path));
  picker.disabled = s.busy;
  side.replaceChildren(sideHead("Pipeline"), picker, sideSection("Blueprint"));
  for (const blueprint of s.blueprints) {
    const row = sideRow(blueprint.name, "", blueprint.name === s.name, s.busy ? undefined : () => void hook.select(blueprint.name, true));
    row.querySelector(".l")?.setAttribute("data-no-i18n", "");
    side.append(row);
  }
  const review = s.flow?.pipeline[s.stage];
  const reviewers = review?.reviewers ?? [];
  if (!reviewers.length) return;
  side.append(sideSection("Reviewer aktif"));
  for (const [index, id] of reviewers.entries()) {
    const vote = review?.votes.find((vote) => vote.reviewer === id);
    const session = store.session(id);
    const row = sideRow(`${stages[s.stage].label} #${index + 1}`, vote ? "✓" : "baca", false, session ? () => ctx.open.session(id) : undefined);
    row.prepend(badge(store.agent(vote?.agent || session?.agent || ""), true));
    side.append(row);
  }
}
