// The Inspector's small parts: folding sections, number and select fields,
// pairs, buttons. Shared by domains/design/components/inspector/inspector.ts and the sections in domains/design/components/inspector/sections/paint.ts.
import { el } from "@shared/helpers/dom";
import { icon } from "../../menus/menus";

/** Sections open at first; the rest show one line until opened. Remembered. */
const OPEN_FIRST = ["Box", "May leave the grid", "Size and place", "Component", "Properties", "Position", "Layout", "Typography", "Appearance", "Align", "Page", "Variables", "Frame", "Reference", "Design", "Keyframe", "Carousel helper"];
const FOLD_KEY = "jarwo.terminal.draw-folds";
let redraw = () => {};
/** The Inspector draws itself again: set by DrawProps. */
export function onRedraw(run: () => void): void {
  redraw = run;
}
/** Something the Inspector shows arrived later (the library, Jev's status). */
export function redrawInspector(): void {
  redraw();
}
const folds: Record<string, boolean> = (() => {
  try {
    return JSON.parse(localStorage.getItem(FOLD_KEY) ?? "{}");
  } catch {
    return {};
  }
})();
const isOpen = (title: string) => folds[title] ?? OPEN_FIRST.some((t) => title.startsWith(t));

function setOpen(title: string, on: boolean): void {
  folds[title] = on;
  try {
    localStorage.setItem(FOLD_KEY, JSON.stringify(folds));
  } catch {
    // Only the choice is lost.
  }
}

/** `summary`: what shows while it is folded. */
export function section(title: string, rows: HTMLElement[], action?: { label: string; run: () => void }, summary = ""): HTMLElement {
  const box = el("section", "dwp-sec");
  const head = el("div", "dwp-h");
  const open = isOpen(title) && rows.length > 0;
  head.append(el("b", "", title));
  if (!open && summary) head.append(el("span", "dwp-sum", summary));
  if (action) {
    const a = el("button", "dwp-a", action.label);
    a.type = "button";
    if (action.label === "+") a.setAttribute("aria-label", `Add ${title}`);
    a.addEventListener("click", (e) => {
      e.stopPropagation();
      setOpen(title, true);
      action.run();
    });
    head.append(a);
  }
  if (rows.length) {
    const fold = el("button", `dwp-fold${open ? " open" : ""}`);
    fold.type = "button";
    fold.setAttribute("aria-label", open ? `Collapse ${title}` : `Expand ${title}`);
    fold.append(icon("M9 6l6 6-6 6"));
    head.append(fold);
    head.classList.add("foldable");
    head.addEventListener("click", () => {
      setOpen(title, !open);
      redraw();
    });
  }
  box.classList.toggle("off", !open);
  box.append(head, ...(open ? rows : []));
  return box;
}

/** A small grey label over a row of fields (Figma's "Alignment", "Dimensions"). */
export function caption(text: string): HTMLElement {
  return el("span", "dwp-cap", text);
}

/** A row of icon buttons; `on` marks the ones pressed. */
export function iconRow(items: { label: string; d?: string; text?: string; cls?: string; on?: boolean; off?: boolean; run(): void }[]): HTMLElement {
  const row = el("div", "dwp-icons");
  for (const it of items) {
    const b = el("button", it.on ? "on" : "");
    b.type = "button";
    b.title = it.label;
    b.setAttribute("aria-label", it.label);
    b.setAttribute("aria-pressed", String(!!it.on));
    b.disabled = !!it.off;
    if (it.d) b.append(icon(it.d));
    else b.append(el("span", it.cls ?? "", it.text ?? ""));
    b.addEventListener("click", it.run);
    row.append(b);
  }
  return row;
}

export function pair(a: HTMLElement, b: HTMLElement): HTMLElement {
  const r = el("div", "dwp-two");
  r.append(a, b);
  return r;
}

export function field(label: string, control: HTMLElement): HTMLElement {
  const r = el("label", "dwp-field");
  r.append(el("span", "", label), control);
  return r;
}

export function button(label: string, run: () => void): HTMLButtonElement {
  const b = el("button", "btn dwp-btn", label);
  b.type = "button";
  b.addEventListener("click", run);
  return b;
}

export interface Binding {
  name?: string;
  set(name: string): void;
}

/** A number with its label inside; ↑↓ step it, Shift by 10. "$name" binds it, when it can be. */
export function num(label: string, value: number, key: string, set: (v: number) => void, bind?: Binding): HTMLElement {
  const cell = el("label", `dwp-num${bind?.name ? " bound" : ""}`);
  const input = el("input");
  input.value = bind?.name ? `$${bind.name}` : String(Math.round(value * 100) / 100);
  input.inputMode = bind ? "text" : "decimal";
  input.dataset.k = key;
  const apply = () => {
    const text = input.value.trim();
    if (bind && text.startsWith("$")) return bind.set(text.slice(1));
    const v = Number(text);
    if (!Number.isFinite(v)) return;
    if (bind?.name) bind.set("");
    if (v !== value) set(v);
  };
  input.addEventListener("change", apply);
  input.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    const step = (e.shiftKey ? 10 : 1) * (e.key === "ArrowUp" ? 1 : -1);
    input.value = String(Math.round(((Number(input.value) || 0) + step) * 100) / 100);
    apply();
  });
  cell.append(el("span", "", label), input);
  return cell;
}

export function select<T extends string>(options: readonly (readonly [T, string])[], current: T, set: (v: T) => void): HTMLSelectElement {
  const s = el("select", "vin dwp-select");
  for (const [v, label] of options) {
    const o = el("option", "", label);
    o.value = v;
    s.append(o);
  }
  s.value = current;
  s.addEventListener("change", () => set(s.value as T));
  return s;
}

