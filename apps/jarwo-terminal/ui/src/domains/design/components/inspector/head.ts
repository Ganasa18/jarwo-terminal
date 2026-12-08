// The Inspector's first row, as in Figma: the layer's name and kind, then
// Create component, then ⋯ holding the rest (group, duplicate, hide, mark as
// reference, delete), so the panel itself stays short.
import { el } from "@shared/helpers/dom";
import type { DrawNode } from "../../model/document";
import { groupSelected, makeComponentOf, ungroupSelected } from "../design-page/actions";
import { actionMenu, iconButton, ICONS } from "../menus/menus";
import { setReference } from "../references/refs-panel";
import type { InspectorCtx } from "./context";

const COMPONENT = "M12 3l4 4-4 4-4-4zM5 10l4 4-4 4-4-4zM19 10l4 4-4 4-4-4zM12 17l3 3-3 3-3-3z";

/** `kind`: what the layer is ("Text", "Screen", "Card · instance"); `comp`: shown in the component colour. */
export function headRow(ctx: InspectorCtx, n: DrawNode, kind: string, comp: boolean): HTMLElement {
  const c = ctx.canvas;
  const inner = c.selected.includes("/");
  const parent = c.parentOf();
  const row = el("div", "dwp-head");
  const name = el("input", "vin dwp-name");
  name.value = n.name;
  name.dataset.k = "name";
  name.setAttribute("aria-label", "Layer name");
  name.addEventListener("change", () => ctx.change(() => (n.name = name.value.trim() || n.name)));
  row.append(name, el("span", `dwp-kind${comp ? " comp" : ""}`, kind));
  if (!inner && n.type !== "instance" && parent) row.append(iconButton(COMPONENT, "Create component (Ctrl+Alt+K)", () => makeComponentOf(c)));
  const more = el("span", "dwp-more");
  more.append(iconButton(ICONS.more, "More actions", () => actionMenu(more, () => [
    { label: "Group selection", hint: "Ctrl G", run: () => groupSelected(c), off: !parent || inner },
    { label: "Ungroup", hint: "Ctrl Shift G", run: () => ungroupSelected(c), off: n.type !== "frame" || !parent || inner },
    { label: "Duplicate", hint: "Ctrl D", run: () => {
      c.copy();
      c.paste();
    }, off: inner },
    "-",
    { label: n.hidden ? "Show" : "Hide", run: () => ctx.change(() => (n.hidden = n.hidden ? undefined : true)) },
    { label: n.ref ? "Unmark as reference" : "Mark as reference", run: () => ctx.change(() => setReference(n, !n.ref)), off: inner || !!c.scope },
    "-",
    { label: "Delete", hint: "Del", run: () => c.remove(), danger: true },
  ])));
  row.append(more);
  return row;
}
