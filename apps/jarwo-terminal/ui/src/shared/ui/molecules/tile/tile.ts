import { el } from "../../../helpers/dom";

/** A card in a view's body: a title (and a status on the right), then its content. */
export function tile(title: string, body: string | HTMLElement[], status?: HTMLElement): HTMLElement {
  const t = el("div", "tile");
  const h = el("div", "h");
  h.append(el("span", "", title));
  if (status) h.append(status);
  t.append(h);
  if (typeof body === "string") t.append(el("p", "", body));
  else t.append(...body);
  return t;
}
