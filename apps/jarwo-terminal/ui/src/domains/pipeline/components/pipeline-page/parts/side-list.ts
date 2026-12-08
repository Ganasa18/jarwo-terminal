import { sideHead, sideRow, sideSection } from "@shared/ui/molecules/side-list/side-list";
import { workspacePicker } from "@domains/workspace/components/workspace-picker";
import type { PageCtx } from "../context";

export function drawSide(ctx: PageCtx, side: HTMLElement): void {
  const { store, s, hook } = ctx;
  const picker = workspacePicker(store, (path) => void hook.list(path));
  picker.disabled = s.busy;
  side.replaceChildren(sideHead("Workspace"), picker, sideSection("Blueprint"));
  for (const blueprint of s.blueprints) {
    const row = sideRow(blueprint.name, "", blueprint.name === s.name, s.busy ? undefined : () => void hook.select(blueprint.name, true));
    row.querySelector(".l")?.setAttribute("data-no-i18n", "");
    side.append(row);
  }
}
