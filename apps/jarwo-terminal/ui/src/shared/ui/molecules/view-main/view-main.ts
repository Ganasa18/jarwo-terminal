import { el } from "../../../helpers/dom";

/** A rail view's main area: a draggable head (title, subtitle) over its body. */
export function viewMain(title: string, sub = ""): { root: HTMLElement; body: HTMLElement } {
  const root = el("div", "vmain");
  const head = el("div", "vmh");
  head.dataset.drag = "";
  head.append(el("b", "", title));
  if (sub) head.append(el("small", "", sub));
  const body = el("div", "vbody");
  root.append(head, body);
  return { root, body };
}
