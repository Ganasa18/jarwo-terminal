// A note on a screen: written, read, resolved or deleted, in a small card
// beside where it was clicked.
import { el } from "@shared/helpers/dom";
import type { DrawComment } from "../../../model/document";
import type { DrawCanvas } from "../../canvas/canvas";
import { changeComment, saveComment } from "../actions";

export function commentCard(canvas: DrawCanvas, host: HTMLElement, at: { x: number; y: number }, existing: DrawComment | null, place: { screen: string; x: number; y: number } | null): void {
  host.querySelector(".dw-note")?.remove();
  const card = el("div", "dw-note");
  const r = host.getBoundingClientRect();
  Object.assign(card.style, { left: `${Math.min(r.width - 280, Math.max(8, at.x - r.left + 12))}px`, top: `${Math.min(r.height - 180, Math.max(8, at.y - r.top))}px` });
  card.addEventListener("pointerdown", (e) => e.stopPropagation());
  const close = () => card.remove();
  const btn = (label: string, primary: boolean, run: () => void) => {
    const x = el("button", primary ? "btn pri" : "btn", label);
    x.type = "button";
    x.addEventListener("click", run);
    return x;
  };
  const row = el("div", "dw-note-acts");
  if (existing) {
    card.append(el("b", "", existing.author), el("p", "", existing.text));
    row.append(
      btn("Delete", false, () => {
        changeComment(canvas, existing.id, (c, list) => list.splice(list.indexOf(c), 1));
        close();
      }),
      btn("Resolve", true, () => {
        changeComment(canvas, existing.id, (c) => (c.done = true));
        close();
      }),
      btn("Close", false, close),
    );
  } else if (place) {
    const input = el("textarea", "vin");
    input.rows = 3;
    input.placeholder = "Write a comment. Agents can read it with kanvas_baca.";
    card.append(input);
    row.append(btn("Cancel", false, close), btn("Save", true, () => {
      const text = input.value.trim();
      if (!text) return input.focus();
      saveComment(canvas, place, text, "You");
      close();
    }));
    window.setTimeout(() => input.focus());
  }
  card.append(row);
  host.append(card);
}
