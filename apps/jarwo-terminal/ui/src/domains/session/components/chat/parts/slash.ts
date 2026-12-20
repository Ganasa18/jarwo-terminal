// "/" at the start of the chat box: the session's agent's commands, then
// Jarwo's, above the box (domains/session/model/slash-commands.ts). ↑↓ move,
// Enter or Tab puts "/name " in, Esc closes. Shares the "@" list's look.
import { el } from "@shared/helpers/dom";
import { t } from "@shared/i18n";
import { matchSlash, slashCommands, type SlashCommand } from "../../../model/slash-commands";

/** Rows shown at most (the list scrolls). */
const SHOWN = 60;

export function slashPicker(input: HTMLTextAreaElement, compose: HTMLElement, agent: () => { id: string; name: string } | undefined): void {
  const list = el("div", "mention-list slash-list");
  list.setAttribute("role", "listbox");
  list.hidden = true;
  compose.append(list);
  let shown: SlashCommand[] = [];
  let active = 0;

  const close = () => {
    list.hidden = true;
    shown = [];
  };

  /** What is typed after "/", while the caret is still in the first word. */
  const query = (): string | null => {
    const caret = input.selectionStart ?? 0;
    const head = input.value.slice(0, caret);
    return /^\/[\w-]*$/.test(head) ? head.slice(1) : null;
  };

  function draw(): void {
    const who = agent();
    list.replaceChildren(el("div", "mention-h", shown.length
      ? `${t(`Perintah ${who?.name ?? ""}`)} · ${t("Enter pilih · Esc tutup")}`
      : t("Tidak ada perintah yang cocok")));
    let jarwo = false;
    shown.forEach((c, i) => {
      if (c.app && !jarwo) {
        jarwo = true;
        list.append(el("div", "mention-h", "Jarwo"));
      }
      const row = el("button", `mention-row${i === active ? " on" : ""}`);
      row.type = "button";
      row.setAttribute("role", "option");
      row.setAttribute("aria-selected", String(i === active));
      // The CLI's own words stay as it wrote them; Jarwo's are translated.
      row.append(el("b", "no-i18n", "/" + c.name), el("small", c.app ? "" : "no-i18n", c.description));
      row.addEventListener("mousedown", (e) => {
        e.preventDefault();
        choose(c);
      });
      list.append(row);
    });
    list.hidden = false;
    list.querySelector(".on")?.scrollIntoView({ block: "nearest" });
  }

  function update(): void {
    const q = query();
    const who = agent();
    if (q === null || !who) return close();
    shown = matchSlash(slashCommands(who.id), q).slice(0, SHOWN);
    active = 0;
    draw();
  }

  function choose(c: SlashCommand): void {
    const caret = input.selectionStart ?? input.value.length;
    const rest = input.value.slice(caret).replace(/^\S*/, "").trimStart();
    input.value = `/${c.name} ${rest}`;
    const at = c.name.length + 2;
    input.setSelectionRange(at, at);
    input.dispatchEvent(new Event("input"));
    close();
    input.focus();
  }

  input.addEventListener("input", update);
  input.addEventListener("click", update);
  input.addEventListener("blur", () => setTimeout(close, 120));
  // Capture, on the box's parent: before the box's own Enter (send).
  compose.addEventListener("keydown", (e) => {
    if (list.hidden || e.target !== input || e.isComposing) return;
    const keys: Record<string, () => void> = {
      ArrowDown: () => (active = (active + 1) % Math.max(1, shown.length)),
      ArrowUp: () => (active = (active - 1 + shown.length) % Math.max(1, shown.length)),
      Enter: () => shown[active] && choose(shown[active]),
      Tab: () => shown[active] && choose(shown[active]),
      Escape: close,
    };
    const run = keys[e.key];
    if (!run || (e.key === "Enter" && (e.shiftKey || !shown.length))) return;
    // A whole name typed and Enter: send it as it is, not pick the first match.
    if (e.key === "Enter" && shown.some((c) => "/" + c.name === input.value.trim())) return close();
    e.preventDefault();
    e.stopPropagation();
    run();
    if (!list.hidden && e.key.startsWith("Arrow")) draw();
  }, true);
}
