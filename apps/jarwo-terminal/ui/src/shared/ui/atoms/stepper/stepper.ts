import { el } from "../../../helpers/dom";

/** A number with − and + around it (`.stp`), kept between `min` and `max`, named by `label`. */
export function stepper(value: number, min: number, max: number, label: string, change: (value: number) => void): HTMLElement {
  const row = el("div", "stp");
  row.setAttribute("role", "group");
  row.setAttribute("aria-label", label);
  const step = (by: number, text: string, name: string) => {
    const b = el("button", "", text);
    b.type = "button";
    b.setAttribute("aria-label", `${label}: ${name}`);
    b.disabled = by < 0 ? value <= min : value >= max;
    b.addEventListener("click", () => change(Math.min(max, Math.max(min, value + by))));
    return b;
  };
  const n = el("b", "no-i18n", String(value));
  n.setAttribute("aria-live", "polite");
  row.append(step(-1, "−", "kurangi"), n, step(1, "+", "tambah"));
  return row;
}
