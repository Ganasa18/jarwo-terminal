// The design list's dialogs: one modal over the window, and the archive note.
import { el } from "@shared/helpers/dom";
import { icon } from "../../menus/menus";

export const GLYPH = {
  open: "M4 4h16v16H4zM4 9h16",
  rename: "M4 20h4L19 9l-4-4L4 16z",
  copy: "M8 8h12v12H8zM4 16V4h12",
  use: "M4 6h16M4 12h10M4 18h6",
  trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4",
  info: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8v5M12 16h.01",
};

/** A button with its own classes (the list's buttons are not all `.btn`). */
export function btn(text: string, cls: string, run: () => void): HTMLButtonElement {
  const b = el("button", cls, text);
  b.type = "button";
  b.addEventListener("click", run);
  return b;
}

/** A modal over the whole window; Escape or Batal closes it. Returns close. */
export function modal(title: string, lead: string, body: HTMLElement[], foot: (close: () => void) => HTMLElement[]): () => void {
  const scrim = el("div", "dmg-scrim");
  const box = el("div", "dmg-dialog");
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-modal", "true");
  box.setAttribute("aria-label", title);
  const head = el("div", "dmg-dialog-hd");
  head.append(el("h3", "", title), el("p", "", lead));
  const close = () => {
    scrim.remove();
    document.removeEventListener("keydown", esc, true);
  };
  const esc = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return;
    e.stopPropagation();
    close();
  };
  const ft = el("div", "dmg-dialog-ft");
  ft.append(...foot(close));
  box.append(head, ...body, ft);
  scrim.append(box);
  scrim.addEventListener("pointerdown", (e) => { e.stopPropagation(); if (e.target === scrim) close(); });
  scrim.addEventListener("keydown", (e) => e.stopPropagation());
  document.addEventListener("keydown", esc, true);
  document.body.append(scrim);
  (ft.querySelector<HTMLButtonElement>("button:last-child") ?? ft.querySelector("button"))?.focus();
  return close;
}

export function archiveNote(): HTMLElement {
  const info = el("div", "dmg-info");
  info.append(icon(GLYPH.info), el("span", "", "Desain dipindah ke arsip .jarwo/arsip/designs, tidak langsung hilang. Kamu bisa memulihkannya dari tab Arsip di daftar desain."));
  return info;
}
