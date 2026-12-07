// The borders between panes: the one right of a column and the one above a
// lower pane can be dragged; the shares show while dragging; a double-click
// makes them even. The size is saved on release (app/state/layout.ts).
import { el } from "@shared/helpers/dom";
import { clamp } from "../../../state/layout";
import type { Store } from "../../../state/store";

/** Reserve room for a tab and pane action even next to the window buttons. */
export function setColumnWidths(root: HTMLElement, sizes: number[]): void {
  const weights = sizes.map((size) => Number.isFinite(size) && size > 0 ? size : 1);
  // Keep each track at least 1fr so unconstrained tracks fill the remaining width.
  const unit = Math.min(...weights);
  root.style.gridTemplateColumns = weights.map((weight, i) => {
    const minimum = i === weights.length - 1
      ? "min(44%, calc(3 * var(--pane-cap-width, 36px) + 100px))"
      : "min(24%, 94px)";
    return `minmax(${minimum}, ${weight / unit}fr)`;
  }).join(" ");
}

function tip(): HTMLElement {
  const box = el("div", "size-tip");
  document.body.append(box);
  return box;
}

function showTip(box: HTMLElement, a: number, b: number, x: number, y: number): void {
  box.replaceChildren(el("b", "no-i18n", `${Math.round(a * 100)}%`), el("span", "bar", "│"), el("b", "no-i18n", `${Math.round(b * 100)}%`), el("small", "", "klik dua kali = sama rata"));
  box.style.left = `${x + 14}px`;
  box.style.top = `${y - 34}px`;
}

/** Drag with the pointer captured; `at` gets the share for each move, `done` the last one. */
function track(handle: HTMLElement, e: PointerEvent, at: (x: number, y: number) => void, done: () => void): void {
  e.preventDefault();
  handle.setPointerCapture(e.pointerId);
  handle.classList.add("on");
  document.body.classList.add("pane-resizing");
  const move = (m: PointerEvent) => at(m.clientX, m.clientY);
  const up = () => {
    handle.releasePointerCapture(e.pointerId);
    handle.classList.remove("on");
    document.body.classList.remove("pane-resizing");
    handle.removeEventListener("pointermove", move);
    handle.removeEventListener("pointerup", up);
    handle.removeEventListener("pointercancel", up);
    done();
  };
  handle.addEventListener("pointermove", move);
  handle.addEventListener("pointerup", up);
  handle.addEventListener("pointercancel", up);
}

/** The grip on a column's right border (not the last column's). */
export function columnGrip(store: Store, root: HTMLElement, left: number): HTMLElement {
  const grip = el("div", "vgrip");
  grip.title = "Seret untuk ubah lebar · klik dua kali = sama rata";
  grip.addEventListener("dblclick", () => store.resize(null));
  grip.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    const cols = [...root.children] as HTMLElement[];
    const a = cols[left].getBoundingClientRect();
    const b = cols[left + 1]?.getBoundingClientRect();
    if (!b) return;
    const sizes = store.state.groups.map((g) => g.size ?? 1);
    const pair = sizes[left] + sizes[left + 1];
    const box = tip();
    let share = sizes[left] / pair;
    track(grip, e, (x, y) => {
      share = clamp((x - a.left) / (a.width + b.width));
      const live = [...sizes];
      live[left] = pair * share;
      live[left + 1] = pair * (1 - share);
      setColumnWidths(root, live);
      showTip(box, share, 1 - share, x, y);
    }, () => {
      box.remove();
      store.resize(left, share);
    });
  });
  return grip;
}

/** The border above a lower pane: the upper pane's share of the column. */
export function rowGrip(store: Store, divider: HTMLElement, group: number): void {
  divider.title = "Seret untuk ubah tinggi · klik dua kali = sama rata";
  divider.ondblclick = () => store.setSplit(group, 0.5);
  divider.onpointerdown = (e) => {
    if (e.button !== 0) return;
    const stack = divider.parentElement!;
    const r = stack.getBoundingClientRect();
    const [upper, lower] = [divider.previousElementSibling as HTMLElement, divider.nextElementSibling as HTMLElement];
    const box = tip();
    let share = store.state.groups[group]?.split ?? 0.5;
    track(divider, e, (x, y) => {
      share = clamp((y - r.top) / r.height);
      upper.style.flex = `${share} 1 0`;
      lower.style.flex = `${1 - share} 1 0`;
      showTip(box, share, 1 - share, x, y);
    }, () => {
      box.remove();
      store.setSplit(group, share);
    });
  };
}
