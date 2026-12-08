// A VM's screen: its live view (noVNC on this PC), or where it will be.
import { el } from "@shared/helpers/dom";

function frame(url: string, title: string): HTMLIFrameElement {
  const f = el("iframe");
  f.src = url;
  f.title = title;
  // The live view runs scripts of its own; nothing of this window is shared with it.
  f.setAttribute("sandbox", "allow-scripts allow-same-origin");
  f.setAttribute("referrerpolicy", "no-referrer");
  return f;
}

export function screen(url: string | null, title: string, empty: string): HTMLElement {
  const box = el("div", "qa-screen");
  setScreen(box, url, title, empty);
  return box;
}

/** The same box shown again: its live view is kept (an iframe put back would reload). */
export function setScreen(box: HTMLElement, url: string | null, title: string, empty: string): void {
  if (url) {
    if (box.dataset.url === url) return;
    box.dataset.url = url;
    box.classList.remove("empty");
    box.replaceChildren(frame(url, title));
    return;
  }
  delete box.dataset.url;
  box.classList.add("empty");
  const p = box.querySelector(":scope > p");
  if (p?.textContent === empty && box.childElementCount === 1) return;
  box.replaceChildren(el("p", "", empty));
}
