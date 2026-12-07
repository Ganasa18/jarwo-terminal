// The side column every rail view shares: a head with an action, sections,
// and rows (a label, something on the right, optionally clickable).
import { el } from "../../../helpers/dom";

export function sideHead(title: string, action?: { label: string; title: string; run: () => void }): HTMLElement {
  const head = el("div", "vh");
  head.append(el("span", "", title));
  if (action) {
    const b = el("button", "sh-btn", action.label);
    b.type = "button";
    b.title = action.title;
    b.setAttribute("aria-label", action.title);
    b.addEventListener("click", action.run);
    head.append(b);
  }
  return head;
}

export function sideSection(title: string): HTMLElement {
  return el("div", "vsec", title);
}

/** A row in the side list; `trail` sits on the right. */
export function sideRow(label: string, trail: string | HTMLElement = "", on = false, run?: () => void): HTMLElement {
  const row = el(run ? "button" : "div", `vrow${on ? " on" : ""}`);
  if (row instanceof HTMLButtonElement) {
    row.type = "button";
    row.addEventListener("click", run!);
  }
  row.append(el("span", "l", label));
  if (trail) row.append(typeof trail === "string" ? el("span", "r", trail) : trail);
  return row;
}
