// A VM's screen: its live view (noVNC on this PC), or where it will be.
import { el } from "@shared/helpers/dom";

export function screen(url: string | null, title: string, empty: string): HTMLElement {
  const box = el("div", "qa-screen");
  if (url) {
    const frame = el("iframe");
    frame.src = url;
    frame.title = title;
    // The live view runs scripts of its own; nothing of this window is shared with it.
    frame.setAttribute("sandbox", "allow-scripts allow-same-origin");
    frame.setAttribute("referrerpolicy", "no-referrer");
    box.append(frame);
  } else {
    box.classList.add("empty");
    box.append(el("p", "", empty));
  }
  return box;
}
