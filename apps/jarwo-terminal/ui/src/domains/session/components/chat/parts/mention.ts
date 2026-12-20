// "@" in the chat box: the workspace's files, best match first, above the
// box. ↑↓ move, Enter or Tab puts "@path " in, Esc closes. The agent reads
// the file it points at (Claude Code, Codex and the others take "@path").
import { bestFiles } from "@domains/workspace";
import { el } from "@shared/helpers/dom";
import { insertMention, mentionQuery } from "../../../model/attach";

/** Matches shown at most. */
const SHOWN = 8;

export function mentionPicker(input: HTMLTextAreaElement, compose: HTMLElement, files: () => Promise<string[]>): void {
  const list = el("div", "mention-list");
  list.setAttribute("role", "listbox");
  list.hidden = true;
  compose.append(list);
  let shown: string[] = [];
  let active = 0;
  let ticket = 0;

  const close = () => {
    list.hidden = true;
    shown = [];
  };

  function draw(): void {
    list.replaceChildren(el("div", "mention-h", shown.length ? "File di workspace · Enter pilih · Esc tutup" : "Tidak ada file yang cocok"));
    shown.forEach((path, i) => {
      const row = el("button", `mention-row${i === active ? " on" : ""}`);
      row.type = "button";
      row.setAttribute("role", "option");
      const cut = path.lastIndexOf("/");
      row.append(el("b", "no-i18n", path.slice(cut + 1)), el("small", "no-i18n", cut > 0 ? path.slice(0, cut) : ""));
      // mousedown: before the box loses the focus (and the caret).
      row.addEventListener("mousedown", (e) => {
        e.preventDefault();
        choose(path);
      });
      list.append(row);
    });
    list.hidden = false;
    list.querySelector(".on")?.scrollIntoView({ block: "nearest" });
  }

  async function update(): Promise<void> {
    const q = mentionQuery(input.value, input.selectionStart ?? 0);
    if (!q) return close();
    const mine = ++ticket;
    const all = await files().catch(() => [] as string[]);
    if (mine !== ticket) return;
    shown = bestFiles(all, q.query, SHOWN);
    active = 0;
    if (!all.length) return close();
    draw();
  }

  function choose(path: string): void {
    const caret = input.selectionStart ?? input.value.length;
    const q = mentionQuery(input.value, caret);
    if (!q) return close();
    const next = insertMention(input.value, q.start, caret, path);
    input.value = next.text;
    input.setSelectionRange(next.caret, next.caret);
    input.dispatchEvent(new Event("input"));
    close();
    input.focus();
  }

  input.addEventListener("input", () => void update());
  input.addEventListener("click", () => void update());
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
    e.preventDefault();
    e.stopPropagation();
    run();
    if (!list.hidden && e.key.startsWith("Arrow")) draw();
  }, true);
}
