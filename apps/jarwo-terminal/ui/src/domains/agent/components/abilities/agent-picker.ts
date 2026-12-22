// The agent a list is set for (Setelan › Skill and MCP): "Semua agen" or one
// CLI. A dropdown with a search box, so it stays one button however many
// CLIs there are; the list scrolls.
import type { Store } from "@app/state/store";
import { el } from "@shared/helpers/dom";
import { badge } from "@shared/ui/atoms/badge/badge";

export interface PickerAgent {
  id: string;
  name: string;
  /** Shown at the right of its row, e.g. "3 nyala". */
  note: string;
}

/** `value` "" = every agent. */
export function agentPicker(store: Store, agents: PickerAgent[], value: string, allNote: string, change: (id: string) => void): HTMLElement {
  const wrap = el("div", "ab-pick");
  const button = el("button", "ab-pick-btn");
  button.type = "button";
  button.setAttribute("aria-haspopup", "listbox");
  button.setAttribute("aria-expanded", "false");
  button.setAttribute("aria-label", "Pilih agen");
  const chosen = agents.find((a) => a.id === value);
  if (chosen) button.append(badge(store.agent(chosen.id), true), el("span", "no-i18n", chosen.name));
  else button.append(el("span", "", "Semua agen"));
  button.append(el("i", "ab-chev"));
  wrap.append(button);

  let pop: HTMLElement | null = null;
  const close = () => {
    pop?.remove();
    pop = null;
    button.setAttribute("aria-expanded", "false");
    document.removeEventListener("mousedown", outside, true);
    document.removeEventListener("keydown", esc, true);
  };
  const outside = (e: MouseEvent) => {
    if (!wrap.contains(e.target as Node)) close();
  };
  const esc = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return;
    e.stopPropagation();
    close();
    button.focus();
  };
  const pick = (id: string) => {
    close();
    if (id !== value) change(id);
  };

  const open = () => {
    pop = el("div", "ab-pick-pop");
    const search = el("input", "vin");
    search.placeholder = "Cari agen";
    search.setAttribute("aria-label", "Cari agen");
    const list = el("div", "ab-pick-list");
    list.setAttribute("role", "listbox");
    const row = (id: string, name: string, note: string, logo: HTMLElement) => {
      const r = el("button", `ab-pick-row${id === value ? " on" : ""}`);
      r.type = "button";
      r.setAttribute("role", "option");
      r.setAttribute("aria-selected", String(id === value));
      r.append(logo, el("span", id ? "no-i18n" : "", name), el("small", "", note));
      r.addEventListener("click", () => pick(id));
      return r;
    };
    const draw = () => {
      const q = search.value.trim().toLowerCase();
      const all = el("span", "ag sm ab-all", "∗");
      const rows = [
        ...(q ? [] : [row("", "Semua agen", allNote, all)]),
        ...agents.filter((a) => !q || a.name.toLowerCase().includes(q)).map((a) => row(a.id, a.name, a.note, badge(store.agent(a.id), true))),
      ];
      list.replaceChildren(...(rows.length ? rows : [el("p", "ab-none", "Tidak ada agen yang cocok.")]));
    };
    search.addEventListener("input", draw);
    search.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      list.querySelector<HTMLButtonElement>(".ab-pick-row")?.click();
    });
    draw();
    pop.append(search, list);
    wrap.append(pop);
    button.setAttribute("aria-expanded", "true");
    document.addEventListener("mousedown", outside, true);
    document.addEventListener("keydown", esc, true);
    search.focus();
  };

  button.addEventListener("click", () => (pop ? close() : open()));
  return wrap;
}
