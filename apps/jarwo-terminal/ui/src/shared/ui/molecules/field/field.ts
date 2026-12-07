import { el } from "../../../helpers/dom";

/** A control with its label above it (`.sp-field`). */
export function field(label: string, control: HTMLElement): HTMLElement {
  const wrapper = el("label", "sp-field", label);
  wrapper.append(control);
  return wrapper;
}
