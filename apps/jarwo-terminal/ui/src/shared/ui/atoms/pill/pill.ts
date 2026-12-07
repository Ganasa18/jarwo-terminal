import { el } from "../../../helpers/dom";

export type Tone = "ok" | "warn" | "off" | "info";

/** A status in a word, coloured by its tone. */
export function pill(text: string, tone: Tone): HTMLElement {
  return el("span", `pill2 ${tone}`, text);
}

/** A status as a coloured dot. */
export function dot(tone: Tone): HTMLElement {
  return el("span", `vdot ${tone}`);
}
