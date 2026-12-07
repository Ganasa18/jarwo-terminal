// Ctrl+K on the canvas: every action by name, ↑↓ to pick, Enter to run.
import { el } from "@shared/helpers/dom";

export interface Command {
  label: string;
  hint?: string;
  run(): void;
}

export function openCommands(host: HTMLElement, commands: () => Command[]): void {
  host.querySelector(".dw-cmd")?.remove();
  const box = el("div", "dw-cmd");
  const input = el("input", "dw-cmd-in");
  input.placeholder = "Search actions, screens, pages…";
  input.setAttribute("aria-label", "Search actions");
  const list = el("div", "dw-cmd-list");
  box.append(input, list);
  host.append(box);
  const all = commands();
  let at = 0;
  let shown: Command[] = [];
  const close = () => {
    box.remove();
    document.removeEventListener("pointerdown", away, true);
  };
  const away = (e: Event) => {
    if (!box.contains(e.target as Node)) close();
  };
  const run = (c: Command | undefined) => {
    if (!c) return;
    close();
    c.run();
  };
  const paint = () => {
    const q = input.value.trim().toLowerCase();
    shown = all.filter((c) => c.label.toLowerCase().includes(q)).slice(0, 40);
    at = Math.min(at, Math.max(0, shown.length - 1));
    list.replaceChildren(...shown.map((c, i) => {
      const row = el("button", i === at ? "on" : "");
      row.type = "button";
      row.append(el("span", "", c.label), el("em", "", c.hint ?? ""));
      row.addEventListener("click", () => run(c));
      return row;
    }));
    if (!shown.length) list.append(el("p", "none", "Nothing found."));
    list.querySelector<HTMLElement>(".on")?.scrollIntoView({ block: "nearest" });
  };
  input.addEventListener("input", () => {
    at = 0;
    paint();
  });
  input.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "ArrowDown") at = Math.min(shown.length - 1, at + 1);
    else if (e.key === "ArrowUp") at = Math.max(0, at - 1);
    else if (e.key === "Enter") return run(shown[at]);
    else if (e.key === "Escape") return close();
    else return;
    e.preventDefault();
    paint();
  });
  document.addEventListener("pointerdown", away, true);
  paint();
  input.focus();
}
