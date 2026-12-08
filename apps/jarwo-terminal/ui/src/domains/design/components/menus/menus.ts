// The small controls of the Kanvas (mockup kanvas-rapi.png): the session as one
// chip whose list opens on click, the design and workspace as one dropdown.
import { el } from "@shared/helpers/dom";
import { sessionLabel } from "@domains/session/components/session-picker";
import type { Store } from "@app/state/store";

const SVG = "http://www.w3.org/2000/svg";
export const ICONS = {
  undo: "M9 7L4 12l5 5M4 12h11a5 5 0 0 1 0 10h-2",
  redo: "M15 7l5 5-5 5M20 12H9a5 5 0 0 0 0 10h2",
  tidy: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  variables: "M12 3a9 9 0 1 0 0 18c1.500 0 2-1 2-2s-1-2 0-3 2-.5 4-.5 3-1.500 3-3.500A9 9 0 0 0 12 3zM7.500 11h.01M11 7.500h.01M15.500 8.500h.01",
  export: "M12 15V4M8 8l4-4 4 4M5 14v6h14v-6",
  play: "M8 5.5v13l10.5-6.5z",
  mode: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 3v18",
  inspector: "M4 7h10M18 7h2M4 17h2M10 17h10M14 5v4M6 15v4",
  chat: "M5 5h14v11H9l-4 4z",
  send: "M12 19V5M6 11l6-6 6 6",
  image: "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4",
  agent: "M12 3l2 5 5 2-5 2-2 5-2-5-5-2 5-2z",
  caret: "M6 9l6 6 6-6",
  collapse: "M9 6l6 6-6 6",
  back: "M15 6l-6 6 6 6",
  map: "M9 4L3 6v14l6-2 6 2 6-2V4l-6 2zM9 4v14M15 6v14",
  menu: "M4 7h16M4 12h16M4 17h16",
  more: "M5 12h1M11.5 12h1M18 12h1",
  plus: "M12 5v14M5 12h14",
} as const;

export function icon(d: string): SVGSVGElement {
  const s = document.createElementNS(SVG, "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  const p = document.createElementNS(SVG, "path");
  p.setAttribute("d", d);
  s.append(p);
  return s;
}

/** A small icon button; its name is the tooltip. */
export function iconButton(d: string, label: string, run: () => void, on = false): HTMLButtonElement {
  const b = el("button", `dw-ic${on ? " on" : ""}`);
  b.type = "button";
  b.title = label;
  b.setAttribute("aria-label", label);
  b.append(icon(d));
  b.addEventListener("click", run);
  return b;
}

/** A popup under `host` that closes on a click elsewhere. */
export function popup(host: HTMLElement, build: (close: () => void) => HTMLElement): void {
  const was = host.querySelector(":scope > .dw-pop");
  document.querySelectorAll(".dw-pop").forEach((p) => p.remove());
  if (was) return;
  const close = () => {
    pop.remove();
    document.removeEventListener("pointerdown", away, true);
  };
  const away = (e: Event) => {
    if (!pop.contains(e.target as Node) && !host.contains(e.target as Node)) close();
  };
  const pop = build(close);
  pop.classList.add("dw-pop");
  pop.addEventListener("click", (e) => e.stopPropagation());
  host.append(pop);
  document.addEventListener("pointerdown", away, true);
}

export type MenuItem = { label: string; hint?: string; run: () => void; off?: boolean; danger?: boolean } | "-";

/** A list of actions under `host` (the main menu, the zoom, a layer's ⋯), closed once one runs. */
export function actionMenu(host: HTMLElement, items: () => MenuItem[]): void {
  popup(host, (close) => {
    const list = el("div", "dw-menu-list dw-acts");
    for (const it of items()) {
      if (it === "-") {
        list.append(el("hr"));
        continue;
      }
      const b = el("button", it.danger ? "danger" : "");
      b.type = "button";
      b.disabled = !!it.off;
      b.append(el("span", "l", it.label), el("em", "", it.hint ?? ""));
      b.addEventListener("click", () => {
        close();
        it.run();
      });
      list.append(b);
    }
    return list;
  });
}

/** The session picker as a chip: the <select> stays the state (hidden), the list is ours. */
export function sessionChip(store: Store, select: HTMLSelectElement): HTMLElement {
  const chip = el("div", "dw-chip");
  select.hidden = true;
  const shown = store.session(select.value);
  const face = el("button", "dw-chip-face");
  face.type = "button";
  face.title = "Session";
  face.append(shown ? sessionLabel(store, shown) : el("span", "l", "No session"), icon(ICONS.caret));
  face.addEventListener("click", () => popup(chip, (close) => {
    const list = el("div", "dw-menu-list dw-up");
    list.append(el("div", "dw-menu-h", "Sessions in this workspace"));
    for (const o of select.options) {
      const s = store.session(o.value);
      if (!s) continue;
      const row = el("button", o.value === select.value ? "on" : "");
      row.type = "button";
      row.append(sessionLabel(store, s), el("em", "", s.state === "busy" ? "busy" : "idle"));
      row.addEventListener("click", () => {
        select.value = o.value;
        select.dispatchEvent(new Event("change"));
        close();
      });
      list.append(row);
    }
    const fresh = el("button", "dw-menu-go");
    fresh.type = "button";
    fresh.append(el("span", "l", "New session… (Ctrl+T)"));
    fresh.addEventListener("click", () => {
      close();
      // The window's own shortcut opens the dialog.
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "t", ctrlKey: true }));
    });
    list.append(fresh);
    return list;
  }));
  chip.append(face, select);
  return chip;
}
