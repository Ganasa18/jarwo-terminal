// What the CLI's own command shows ("/usage"), over the chat's box. While the
// CLI's panel is open, the arrow keys and Enter go to it.
import { el } from "@shared/helpers/dom";
import type { useCliCommand } from "../../../hooks/use-cli-command";

type Command = ReturnType<typeof useCliCommand>;

/** `toTerminal`: absent where the chat has no Terminal beside it. */
export function commandPanel(command: Command, input: HTMLTextAreaElement, toTerminal?: () => void) {
  const box = el("div", "chat-cmd");
  const name = el("code", "no-i18n");
  const screen = el("pre", "no-i18n");
  const hint = el("span");
  const close = el("button", "btn", "Tutup");
  const head = el("div", "hd");
  const foot = el("div", "ft");
  screen.tabIndex = 0;
  close.type = "button";
  close.onclick = () => void command.close();
  head.append(name, el("small", "", "Tampilan dari terminal"));
  foot.append(hint);
  if (toTerminal) {
    const open = el("button", "btn ghost", "Buka terminal");
    open.type = "button";
    open.onclick = () => {
      command.leave();
      toTerminal();
    };
    foot.append(open);
  }
  foot.append(close);
  box.append(head, screen, foot);
  box.hidden = true;

  const keys = (event: KeyboardEvent, typing: boolean) => {
    if (!command.shown || event.isComposing || (typing && input.value)) return;
    if (event.key === "Escape") void command.close();
    else if (typing || event.ctrlKey || event.altKey || event.metaKey || !command.key(event.key)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  screen.addEventListener("keydown", (event) => keys(event, false));
  input.addEventListener("keydown", (event) => keys(event, true));

  let open = false;
  const draw = () => {
    const now = command.shown;
    const had = box.contains(document.activeElement);
    box.hidden = !now;
    if (now) {
      name.textContent = now.name;
      screen.textContent = now.text;
      screen.hidden = !now.text;
      hint.textContent = now.silent
        ? "Perintah ini tidak menampilkan apa pun."
        : !now.text ? "Menunggu terminal…" : now.open ? "↑↓ ←→ dan Enter untuk memilih · Esc menutup" : "Esc menutup";
      // The CLI's panel took over: so do the keys, unless something is being typed.
      if (now.open && !open && !input.value && (had || document.activeElement === input)) screen.focus();
    } else if (had) input.focus();
    open = !!now?.open;
  };
  return { box, draw };
}
