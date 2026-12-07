import { el } from "../../../helpers/dom";

/** A row of choices, one on (`.seg`), as a radio group named `label`. */
export function segment<T extends string | number>(options: readonly (readonly [T, string])[], on: T, label: string, change: (value: T) => void): HTMLElement {
  const row = el("div", "seg");
  row.setAttribute("role", "radiogroup");
  row.setAttribute("aria-label", label);
  for (const [value, text] of options) {
    const b = el("button", value === on ? "on" : "", text);
    b.type = "button";
    b.setAttribute("role", "radio");
    b.setAttribute("aria-checked", String(value === on));
    b.addEventListener("click", () => { if (value !== on) change(value); });
    row.append(b);
  }
  return row;
}
