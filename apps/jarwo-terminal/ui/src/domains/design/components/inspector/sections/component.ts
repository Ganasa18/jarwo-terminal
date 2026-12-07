// Components in the Inspector: an instance's properties and its way back to
// the component, the component being edited (which layers are its properties,
// its variants), and a frame made into a component.
import { el } from "@shared/helpers/dom";
import { componentOf, OWN, propValues } from "../../../model/components";
import type { CompProp, DrawNode } from "../../../model/document";
import { detachSelected, makeComponentOf, ungroupSelected } from "../../design-page/actions";
import type { InspectorCtx } from "../context";
import { button, field, section, select } from "../fields/fields";

/** A frame on a screen: made into a component, or its group undone. */
export function makeComponentSection(ctx: InspectorCtx, n: DrawNode): HTMLElement {
  const make = button("Create component", () => makeComponentOf(ctx.canvas));
  make.title = "Ctrl+Alt+K. Reuse it on other screens; change it once, all follow.";
  const off = button("Ungroup", () => ungroupSelected(ctx.canvas));
  off.title = "Ctrl+Shift+G";
  const acts = el("div", "dwp-two");
  acts.append(make, ...(n.layout ? [] : [off]));
  return section("Component", [acts]);
}

export function instanceSection(ctx: InspectorCtx, n: DrawNode): HTMLElement {
  const doc = ctx.canvas.doc;
  const c = componentOf(doc, n);
  const rows: HTMLElement[] = [];
  if (c) {
    const values = propValues(c, n);
    for (const p of c.props ?? []) rows.push(propRow(ctx, n, p, values[p.name]));
  }
  const changed = Object.values(n.over ?? {}).filter((q) => Object.keys(q).length).length;
  const reset = () => ctx.change(() => {
    n.props = undefined;
    n.over = undefined;
    for (const k of OWN) delete n[k];
  });
  const acts = el("div", "dwp-two");
  acts.append(button("Go to component", () => c && ctx.canvas.openComponent(c.id)), button("Detach", () => detachSelected(ctx.canvas)));
  if (acts.lastElementChild instanceof HTMLElement) acts.lastElementChild.title = "Make plain layers that no longer follow the component";
  return section("Component", [...rows, ...(changed ? [el("span", "dwp-note", `${changed} layers differ from the component`)] : []), acts], { label: "Reset", run: reset });
}

function propRow(ctx: InspectorCtx, n: DrawNode, p: CompProp, value: string | boolean): HTMLElement {
  const set = (v: string | boolean) => ctx.change(() => (n.props = { ...n.props, [p.name]: v }));
  if (p.type === "bool") {
    const b = el("button", `dwp-sw${value ? " on" : ""}`);
    b.type = "button";
    b.setAttribute("aria-label", p.name);
    b.addEventListener("click", () => set(!value));
    return field(p.name, b);
  }
  if (p.type === "variant") return field(p.name, select(Object.keys(p.variants ?? {}).map((v) => [v, v]), String(value), set));
  const input = el("input", "vin");
  input.value = String(value);
  input.dataset.k = `prop:${p.name}`;
  input.addEventListener("change", () => set(input.value));
  return field(p.name, input);
}

/** Editing the component itself: which layers are its properties. */
export function mainComponentSection(ctx: InspectorCtx, n: DrawNode, inner: boolean): HTMLElement {
  const c = ctx.canvas.doc.components?.find((x) => x.id === ctx.canvas.scope);
  const rows: HTMLElement[] = [];
  if (!c) return section("Properties", rows);
  for (const p of c.props ?? []) {
    const row = el("div", "dwp-prop");
    row.title = p.type === "variant" ? Object.keys(p.variants ?? {}).join(", ") : p.layer ?? "";
    row.append(el("span", "no-i18n", p.name), el("em", "", p.type === "variant" ? `${Object.keys(p.variants ?? {}).length} values` : p.type === "text" ? "text" : "visible"));
    const x = el("button", "dwp-x", "−");
    x.type = "button";
    x.title = "Delete property";
    x.addEventListener("click", () => ctx.change(() => (c.props = c.props?.filter((q) => q !== p))));
    row.append(x);
    rows.push(row);
  }
  if (!inner && n.id !== c.root.id && !c.props?.some((p) => p.layer === n.name)) {
    const add = (type: "text" | "bool", value: string | boolean) => ctx.change(() => {
      c.props = [...(c.props ?? []), { name: n.name, type, layer: n.name, default: value }];
    });
    rows.push(n.type === "text" ? button("Make text property", () => add("text", n.text ?? "")) : button("Make visibility property", () => add("bool", true)));
  }
  // Varian: a property with values; each value's board is on the canvas.
  const addVariant = el("input", "vin");
  addVariant.placeholder = "New variant: State = Default, Hover";
  addVariant.dataset.k = "addVariant";
  addVariant.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    const [name, list] = addVariant.value.split("=").map((x) => x.trim());
    const values = (list ?? "").split(",").map((x) => x.trim()).filter(Boolean);
    if (!name) return;
    const existing = c.props?.find((p) => p.name === name && p.type === "variant");
    ctx.ui.addingVariant = false;
    ctx.change(() => {
      if (existing) {
        for (const v of values) (existing.variants ??= {})[v] ??= {};
      } else {
        const all = values.length ? values : ["New"];
        c.props = [...(c.props ?? []), { name, type: "variant", default: all[0], variants: Object.fromEntries(all.map((v) => [v, {}])) }];
      }
    });
    ctx.canvas.fit();
  });
  addVariant.hidden = !ctx.ui.addingVariant;
  const open = button("Add variant", () => {
    ctx.ui.addingVariant = true;
    ctx.draw();
    ctx.root.querySelector<HTMLInputElement>('input[data-k="addVariant"]')?.focus();
  });
  open.hidden = ctx.ui.addingVariant;
  rows.push(addVariant, open);
  return section("Properties", rows);
}
