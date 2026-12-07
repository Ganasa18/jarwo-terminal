// The Ctrl T / Ctrl K popup: a filter box over a grouped list, ↑↓ to pick,
// ↵ to run, Ctrl ↵ for the alternative (new session: in the right group).
import { el } from "../../../helpers/dom";
import { icon } from "../../atoms/icon/icon";
import { kbd } from "../../atoms/kbd/kbd";
import type { Modal } from "../modal/modal";

export interface PaletteItem {
  group: string;
  /** Text the filter matches. */
  match: string;
  render(): HTMLElement[];
  run(alt: boolean): void;
  disabled?: boolean;
}

interface PaletteOptions {
  icon: string;
  placeholder: string;
  scope?: string;
  items(): PaletteItem[];
  /** Extra row above the footer (new session: folder, worktree…). */
  options?: HTMLElement;
  hints: [string, string][];
  note: string;
}

export function openPalette(modal: Modal, o: PaletteOptions): void {
  const box = el("div", "dlg np");
  const head = el("div", "pin");
  const input = el("input");
  input.placeholder = o.placeholder;
  input.spellcheck = false;
  input.setAttribute("aria-label", o.placeholder);
  head.append(icon(o.icon), input);
  if (o.scope) head.append(el("span", "scope", o.scope));
  const list = el("div", "plist");
  list.setAttribute("role", "listbox");
  const foot = el("div", "df");
  foot.append(el("span", "sp", o.note));
  for (const [key, text] of o.hints) {
    const hint = el("span", "");
    hint.append(kbd(key), ` ${text}`);
    foot.append(hint);
  }
  box.append(head, list);
  if (o.options) box.append(o.options);
  box.append(foot);

  let shown: PaletteItem[] = [];
  let at = 0;
  const draw = () => {
    const q = input.value.trim().toLowerCase();
    shown = o.items().filter((i) => !q || i.match.toLowerCase().includes(q));
    at = Math.min(at, Math.max(0, shown.length - 1));
    while (shown[at]?.disabled && at < shown.length - 1) at++;
    const rows: HTMLElement[] = [];
    let group = "";
    shown.forEach((item, i) => {
      if (item.group !== group) {
        group = item.group;
        rows.push(el("div", "pg", group));
      }
      const row = el("div", `pr${i === at ? " sel" : ""}${item.disabled ? " off" : ""}`);
      row.setAttribute("role", "option");
      row.setAttribute("aria-selected", String(i === at));
      row.append(...item.render());
      row.addEventListener("mousemove", () => {
        if (at !== i && !item.disabled) {
          at = i;
          draw();
        }
      });
      row.addEventListener("click", (e) => !item.disabled && run(item, e.ctrlKey));
      rows.push(row);
    });
    if (!shown.length) rows.push(el("div", "pempty", "Tidak ada yang cocok."));
    list.replaceChildren(...rows);
  };
  const run = (item: PaletteItem, alt: boolean) => {
    modal.close(false);
    item.run(alt);
  };
  const step = (dir: number) => {
    let next = at;
    do next += dir;
    while (shown[next]?.disabled);
    if (next >= 0 && next < shown.length) at = next;
    draw();
  };
  input.addEventListener("input", () => {
    at = 0;
    draw();
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      step(e.key === "ArrowDown" ? 1 : -1);
    } else if (e.key === "Enter" && shown[at] && !shown[at].disabled) {
      e.preventDefault();
      run(shown[at], e.ctrlKey);
    }
  });
  draw();
  modal.open(box);
  input.focus();
}
