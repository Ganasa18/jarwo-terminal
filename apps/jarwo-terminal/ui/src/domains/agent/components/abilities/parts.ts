// What Setelan › Skill and MCP share: a row with one switch, a group head,
// the words beside a switch in "Semua agen", and the panel that slides in
// from the right to add one.
import { el } from "@shared/helpers/dom";
import { toggle } from "@shared/ui/atoms/toggle/toggle";

/** "Semua agen", "3 dari 12 agen" or "Mati". */
export function where(on: number, of: number): string {
  if (on === 0) return "Mati";
  return on >= of ? "Semua agen" : `${on} dari ${of} agen`;
}

export interface RowOptions {
  name: string;
  what: string;
  on: boolean;
  /** Beside the switch: where it is on, in "Semua agen". */
  side?: string;
  /** After the name, e.g. a "bawaan" pill. */
  tag?: HTMLElement;
  /** `what` is the interface's own words (translated), not a name or an address. */
  whatIsUi?: boolean;
  /** After `what`, in the interface's words, e.g. "2 skill". */
  count?: string;
  /** Before the switch, e.g. a remove button. */
  extra?: HTMLElement;
  disabled?: boolean;
  change(on: boolean): void;
}

export function abilityRow(o: RowOptions): HTMLElement {
  const row = el("div", "ab-row");
  const words = el("div", "ab-words");
  const head = el("span", "");
  head.append(el("b", "no-i18n", o.name));
  if (o.tag) head.append(o.tag);
  const what = el("small", "");
  what.append(el("span", o.whatIsUi ? "" : "no-i18n", o.what));
  if (o.count) what.append(el("span", "", o.what ? ` · ${o.count}` : o.count));
  what.title = o.what;
  words.append(head, what);
  const side = el("span", "ab-side");
  if (o.extra) side.append(o.extra);
  if (o.side) side.append(el("span", "", o.side));
  row.append(words, side, toggle(o.on, o.name, o.change, o.disabled));
  return row;
}

export function groupHead(name: string, sub = "", action?: HTMLElement): HTMLElement {
  const g = el("div", "ab-group");
  g.append(el("b", sub ? "no-i18n" : "", name));
  if (sub) g.append(el("small", "no-i18n", sub));
  g.append(el("span", "ab-fill"));
  if (action) g.append(action);
  return g;
}

export function linkButton(text: string, click: () => void): HTMLButtonElement {
  const b = el("button", "ab-link", text);
  b.type = "button";
  b.addEventListener("click", click);
  return b;
}

/** The panel at the right; `close` takes it away. */
export interface Drawer {
  root: HTMLElement;
  body: HTMLElement;
  foot: HTMLElement;
  close(): void;
}

export function drawer(title: string, closed: () => void): Drawer {
  const root = el("div", "ab-dr-wrap");
  const scrim = el("div", "ab-dr-scrim");
  const panel = el("div", "ab-dr");
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", title);
  const head = el("div", "ab-dr-h");
  const x = el("button", "btn ghost", "✕");
  x.type = "button";
  x.setAttribute("aria-label", "Tutup");
  head.append(el("b", "", title), x);
  const body = el("div", "ab-dr-b");
  const foot = el("div", "ab-dr-f");
  panel.append(head, body, foot);
  root.append(scrim, panel);
  const esc = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      close();
    }
  };
  const close = () => {
    root.remove();
    document.removeEventListener("keydown", esc, true);
    closed();
  };
  x.addEventListener("click", close);
  scrim.addEventListener("mousedown", close);
  document.addEventListener("keydown", esc, true);
  document.body.append(root);
  return { root, body, foot, close };
}

/** A labelled field: label above, hint below. */
export function field(label: string, control: HTMLElement, hint = ""): HTMLElement {
  const f = el("label", "ab-fld");
  f.append(el("span", "ab-lbl", label), control);
  if (hint) f.append(el("small", "", hint));
  return f;
}
