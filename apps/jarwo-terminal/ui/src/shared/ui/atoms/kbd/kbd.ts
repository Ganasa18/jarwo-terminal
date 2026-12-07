import { el } from "../../../helpers/dom";

/** A key, as shown in a hint ("Ctrl", "K"). */
export function kbd(text: string): HTMLElement {
  return el("kbd", "", text);
}
