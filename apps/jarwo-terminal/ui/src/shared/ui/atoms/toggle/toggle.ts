import { el } from "../../../helpers/dom";

/** An on/off switch (`role="switch"`), named by `label` for screen readers. */
export function toggle(on: boolean, label: string, change: (on: boolean) => void, disabled = false): HTMLButtonElement {
  const b = el("button", `tgl${on ? " on" : ""}`);
  b.type = "button";
  b.setAttribute("role", "switch");
  b.setAttribute("aria-checked", String(on));
  b.setAttribute("aria-label", label);
  b.disabled = disabled;
  b.addEventListener("click", () => change(!on));
  return b;
}
