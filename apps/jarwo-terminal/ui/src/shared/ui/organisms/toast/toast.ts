import { el } from "../../../helpers/dom";

/** A short note at the bottom of the window for 4 s; a newer one replaces it. */
export function toast(text: string): void {
  document.querySelector(".toast")?.remove();
  const t = el("div", "toast", text);
  document.querySelector(".win")?.append(t);
  window.setTimeout(() => t.remove(), 4000);
}
