import { el } from "../../../helpers/dom";

export interface ButtonOptions {
  /** The main action of its area (`btn pri`). */
  primary?: boolean;
  disabled?: boolean;
}

/** A text button: `type="button"`, so it never submits a form. */
export function button(text: string, run: () => void, options: ButtonOptions = {}): HTMLButtonElement {
  const b = el("button", options.primary ? "btn pri" : "btn", text);
  b.type = "button";
  b.disabled = options.disabled ?? false;
  b.addEventListener("click", run);
  return b;
}
