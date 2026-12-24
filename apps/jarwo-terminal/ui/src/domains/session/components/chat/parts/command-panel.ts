// What the CLI's own command shows ("/usage"), over the chat's box and drawn as
// part of it. While the CLI's panel is open, the arrow keys and Enter go to it.
import { el } from "@shared/helpers/dom";
import type { useCliCommand } from "../../../hooks/use-cli-command";
import { cliBlocks, type CliBlock } from "../../../model/cli-blocks";

type Command = ReturnType<typeof useCliCommand>;

const TITLES: Record<string, string> = {
  "/usage": "Pemakaian",
  "/status": "Status sesi",
  "/context": "Isi konteks",
  "/help": "Bantuan",
  "/session": "Info sesi",
  "/hotkeys": "Pintasan keyboard",
  "/changelog": "Catatan versi",
};
/** The limits the CLIs name, in the interface's words. */
const LIMITS: Record<string, string> = {
  "Current session": "Sesi saat ini",
  "Current week (all models)": "Minggu ini, semua model",
  "5h limit": "Limit 5 jam",
  "Weekly limit": "Limit mingguan",
};
/** Keys sent in one go reach a CLI as one unknown key. */
const KEY_MS = 45;
/** Used up this far, a limit takes the warning colour. */
const NEARLY = 80;

/** What the CLI wrote is never translated. */
const said = (tag: "b" | "span" | "p" | "h4", text: string, cls = "") => el(tag, `no-i18n ${cls}`.trim(), text);

function meter(block: CliBlock & { kind: "meter" }): HTMLElement {
  const box = el("div", "cmd-meter");
  const known = LIMITS[block.label];
  const bar = el("div", "fill");
  const fill = el("i");
  fill.style.width = `${Math.min(100, block.percent)}%`;
  if ((block.left ? 100 - block.percent : block.percent) >= NEARLY) fill.className = "nearly";
  bar.append(fill);
  box.append(
    known ? el("b", "", known) : said("b", block.label),
    el("span", "pct", block.left ? `${block.percent}% tersisa` : `${block.percent}% terpakai`),
    bar,
  );
  if (block.note) box.append(el("small", "", `Direset ${block.note}`));
  return box;
}

function choices(block: CliBlock & { kind: "choices" }, command: Command): HTMLElement {
  const box = el("div", "cmd-choices");
  const at = block.choices.findIndex((c) => c.on);
  block.choices.forEach((choice, i) => {
    const row = el("button", choice.on ? "on" : "");
    row.type = "button";
    row.append(said("b", choice.name));
    if (choice.about) row.append(said("span", choice.about));
    row.onclick = async () => {
      const keys = [...Array<string>(Math.abs(i - at)).fill(i > at ? "ArrowDown" : "ArrowUp"), "Enter"];
      for (const key of keys) {
        if (!command.key(key)) return;
        await new Promise((r) => setTimeout(r, KEY_MS));
      }
    };
    box.append(row);
  });
  return box;
}

function drawn(block: CliBlock, command: Command): HTMLElement {
  if (block.kind === "meter") return meter(block);
  if (block.kind === "choices") return choices(block, command);
  if (block.kind === "head") return said("h4", block.text);
  if (block.kind === "text") return said("p", block.text);
  if (block.kind === "pre") return el("pre", "", block.text);
  const rows = el("div", "cmd-rows");
  for (const [name, value] of block.rows) rows.append(said("span", name), said("b", value));
  return rows;
}

/** `toTerminal`: absent where the chat has no Terminal beside it. */
export function commandPanel(command: Command, input: HTMLTextAreaElement, toTerminal?: () => void) {
  const box = el("div", "chat-cmd");
  const title = el("b");
  const screen = el("div", "cmd-body");
  const close = el("button", "cmd-x", "×");
  const head = el("div", "hd");
  screen.tabIndex = 0;
  close.type = "button";
  close.title = "Tutup (Esc)";
  close.setAttribute("aria-label", "Tutup");
  close.onclick = () => void command.close();
  head.append(title, close);
  box.append(head, screen);
  box.hidden = true;

  const keys = (event: KeyboardEvent, typing: boolean) => {
    if (!command.shown || event.isComposing || (typing && input.value)) return;
    // Enter and Space on a button of the panel are the button's own.
    const button = (event.target as Element).closest("button, summary");
    if (event.key === "Escape") void command.close();
    else if (button && event.key === "Enter") return;
    else if (typing || event.ctrlKey || event.altKey || event.metaKey || !command.key(event.key)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  box.addEventListener("keydown", (event) => keys(event, false));
  input.addEventListener("keydown", (event) => keys(event, true));

  let open = false;
  let name = "";
  let text: string | null = null;
  /** The owner unfolded the details: they stay so while the CLI redraws. */
  let unfolded = false;

  const more = () => {
    const link = el("button", "cmd-more", "Lihat di Terminal");
    link.type = "button";
    link.onclick = () => {
      command.leave();
      toTerminal?.();
    };
    return link;
  };

  const fill = (shown: string) => {
    const read = cliBlocks(shown);
    const parts = read.blocks.map((block) => drawn(block, command));
    if (read.more && toTerminal) parts.push(more());
    // The limits are what "/usage" is asked for; the rest is a click away.
    const limits = name === "/usage" ? read.blocks.map((b) => b.kind).lastIndexOf("meter") + 1 : 0;
    if (!limits || limits === parts.length) return screen.replaceChildren(...parts);
    const rest = el("details");
    const label = el("summary", "", "Rincian");
    rest.open = unfolded;
    rest.ontoggle = () => { unfolded = rest.open; };
    rest.append(label, ...parts.slice(limits));
    screen.replaceChildren(...parts.slice(0, limits), rest);
  };

  const draw = () => {
    const now = command.shown;
    const had = box.contains(document.activeElement);
    box.hidden = !now;
    if (now) {
      if (now.name !== name) {
        name = now.name;
        text = null;
        unfolded = false;
        title.textContent = TITLES[name] ?? name;
      }
      if (now.silent) screen.replaceChildren(el("p", "", "Perintah ini tidak menampilkan apa pun."));
      else if (!now.text) screen.replaceChildren(el("p", "", "Menunggu terminal…"));
      else if (now.text !== text) fill(now.text);
      text = now.text;
      // The CLI's panel took over: so do the keys, unless something is being typed.
      if (now.open && !open && !input.value && (had || document.activeElement === input)) screen.focus();
      else if (had && !box.contains(document.activeElement)) screen.focus();
    } else {
      name = "";
      if (had) input.focus();
    }
    open = !!now?.open;
  };
  return { box, draw };
}
