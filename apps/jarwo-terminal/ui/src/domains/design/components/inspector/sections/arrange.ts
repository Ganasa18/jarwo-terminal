// Several layers picked: line them up, spread them out, group, combine.
import { el } from "@shared/helpers/dom";
import type { Align } from "../../../model/arrange";
import type { BooleanOp } from "../../../model/path";
import { alignSelected, canArrange, combineSelected, distributeSelected, groupSelected } from "../../design-page/actions";
import { icon } from "../../menus/menus";
import type { InspectorCtx } from "../context";
import { button, section, select } from "../fields/fields";

/** Line-ups, as the bar shows them; each icon is the control. */
export const ALIGN: [Align, string, string][] = [
  ["left", "Align left", "M4 3v18M8 7h12M8 15h7"], ["hcenter", "Align horizontal centres", "M12 3v18M6 7h12M8 15h8"], ["right", "Align right", "M20 3v18M4 7h12M9 15h7"],
  ["top", "Align top", "M3 4h18M7 8v12M15 8v7"], ["vcenter", "Align vertical centres", "M3 12h18M7 6v12M15 8v8"], ["bottom", "Align bottom", "M3 20h18M7 4v12M15 9v7"],
];
const BOOLEANS: [BooleanOp, string][] = [["union", "Union"], ["subtract", "Subtract"], ["intersect", "Intersect"], ["exclude", "Exclude"]];

export function arrangeSection(ctx: InspectorCtx, many: number): HTMLElement {
  const c = ctx.canvas;
  const free = canArrange(c);
  const bar = el("div", "dwp-bar");
  for (const [how, title, d] of ALIGN) {
    const b = el("button");
    b.type = "button";
    b.title = title;
    b.setAttribute("aria-label", title);
    b.disabled = !free;
    b.append(icon(d));
    b.addEventListener("click", () => alignSelected(c, how));
    bar.append(b);
  }
  for (const [axis, title, d] of [["v", "Distribute vertically", "M3 4h18M3 20h18M8 12h8"], ["h", "Distribute horizontally", "M4 3v18M20 3v18M12 8v8"]] as const) {
    const b = el("button");
    b.type = "button";
    b.title = title;
    b.setAttribute("aria-label", title);
    b.disabled = !free || many < 3;
    b.append(icon(d));
    b.addEventListener("click", () => distributeSelected(c, axis));
    bar.append(b);
  }
  const combine = select<"" | BooleanOp>([["", "Combine shapes…"], ...BOOLEANS], "", (op) => {
    if (op && !combineSelected(c, op)) ctx.hooks.toast("Cannot combine: pick shapes in the same parent, outside auto layout, and overlapping for intersect.");
  });
  const rows: HTMLElement[] = [bar, button("Group", () => groupSelected(c)), combine];
  if (!free) rows.push(el("span", "dwp-note", "Inside auto layout, the layout places them."));
  return section(`Align · ${many} selected`, rows);
}
