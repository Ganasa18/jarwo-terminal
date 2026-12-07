// The left panel's small controls: a heading that folds, a row of filter
// chips, the search box, and a reference's flag.
import { el } from "@shared/helpers/dom";
import type { DrawNode } from "../../../model/document";
import { icon } from "../../menus/menus";
import { setReference } from "../../references/refs-panel";
import type { SideCtx } from "../context";

const FLAG = "M5 21V3h11l-3 4 3 4H5";

/** A heading that folds: its arrow, title and count; folded it still says what is in it. */
export function foldHeading(ctx: SideCtx, key: string, title: string, note: string, folded: boolean, byDefault = false, extra?: HTMLElement): HTMLElement {
  const h = el("button", `dws-fold${folded ? " shut" : ""}`);
  h.type = "button";
  h.setAttribute("aria-expanded", String(!folded));
  h.append(el("i", "", folded ? "▸" : "▾"), el("b", "", title), el("span", "n", note));
  if (extra) h.append(extra);
  h.addEventListener("click", () => ctx.folds.toggle(key, byDefault));
  return h;
}

/** A row of small filters; the one on is dark. */
export function chips<T extends string>(items: [T, string, boolean?][], on: T, set: (v: T) => void): HTMLElement {
  const row = el("div", "dws-chips");
  for (const [v, label, warn] of items) {
    const b = el("button", `${v === on ? "on" : ""}${warn ? " am" : ""}`, label);
    b.type = "button";
    b.addEventListener("click", () => set(v));
    row.append(b);
  }
  return row;
}

export function searchBox(ctx: SideCtx, placeholder: string): HTMLInputElement {
  const box = el("input", "vin vfilter");
  box.placeholder = placeholder;
  box.value = ctx.ui.filter;
  box.addEventListener("input", () => {
    ctx.ui.filter = box.value;
    const at = box.selectionStart;
    ctx.changed();
    // The panel was drawn again.
    const again = document.querySelector<HTMLInputElement>(".dws-find");
    again?.focus();
    again?.setSelectionRange(at, at);
  });
  box.classList.add("dws-find");
  return box;
}

/** The flag of a reference is its switch: a click unmarks it. */
export function refFlag(ctx: SideCtx, n: DrawNode): HTMLElement {
  const f = el("span", "dws-flag");
  f.setAttribute("role", "button");
  f.title = "Reference: click to unmark";
  f.setAttribute("aria-label", `Unmark ${n.name} as reference`);
  f.append(icon(FLAG));
  f.addEventListener("click", (e) => {
    e.stopPropagation();
    ctx.canvas.remember();
    setReference(n, false);
    ctx.canvas.commit();
  });
  return f;
}
