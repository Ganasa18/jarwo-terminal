// Drag to reorder, for the levels of a model config and the agents of a level:
// a row is dragged by its ⋮⋮ handle and dropped above or below another row of
// the same group. The handle also moves its row with the arrow keys.
import { el } from "@shared/helpers/dom";

let dragging: { group: string; index: number } | null = null;
/** The handle to focus again after the page is drawn anew. */
let refocus: { group: string; index: number } | null = null;

/** The ⋮⋮ handle of `row`, which is item `index` of `count` in `group`. */
export function sortable(row: HTMLElement, group: string, index: number, count: number, label: string, move: (from: number, to: number) => void): HTMLElement {
  const handle = el("button", "orch-grip", "⋮⋮");
  handle.type = "button";
  handle.draggable = true;
  handle.setAttribute("aria-label", label);
  handle.dataset.tip = "Seret untuk mengubah urutan (atau panah atas/bawah)";
  const clear = () => row.classList.remove("drop-before", "drop-after");

  handle.addEventListener("dragstart", (e) => {
    dragging = { group, index };
    e.dataTransfer?.setData("text/plain", group);
    if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
    e.dataTransfer?.setDragImage(row, 16, 16);
    row.classList.add("dragging");
  });
  handle.addEventListener("dragend", () => {
    dragging = null;
    row.classList.remove("dragging");
  });
  row.addEventListener("dragover", (e) => {
    if (dragging?.group !== group) return;
    e.preventDefault();
    const box = row.getBoundingClientRect();
    const after = e.clientY > box.top + box.height / 2;
    row.classList.toggle("drop-after", after);
    row.classList.toggle("drop-before", !after);
  });
  row.addEventListener("dragleave", (e) => {
    if (!row.contains(e.relatedTarget as Node | null)) clear();
  });
  row.addEventListener("drop", (e) => {
    if (dragging?.group !== group) return;
    e.preventDefault();
    e.stopPropagation();
    const after = row.classList.contains("drop-after");
    clear();
    const from = dragging.index;
    dragging = null;
    let to = after ? index + 1 : index;
    if (from < to) to--;
    if (from !== to) move(from, to);
  });
  handle.addEventListener("keydown", (e) => {
    const to = e.key === "ArrowUp" ? index - 1 : e.key === "ArrowDown" ? index + 1 : -1;
    if (to < 0 || to >= count) return;
    e.preventDefault();
    refocus = { group, index: to };
    move(index, to);
  });
  if (refocus?.group === group && refocus.index === index) {
    refocus = null;
    queueMicrotask(() => handle.focus());
  }
  return handle;
}
