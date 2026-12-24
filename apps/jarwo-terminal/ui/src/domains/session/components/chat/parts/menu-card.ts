// The choice the CLI waits for, over the chat's box and in the same style as
// its command panel: click an option, use the arrow keys and Enter in the empty
// box, or write an answer in it.
import { el } from "@shared/helpers/dom";
import type { useCliMenu } from "../../../hooks/use-cli-menu";
import type { CliMenu } from "../../../model/cli-menu";

type Menu = ReturnType<typeof useCliMenu>;

const TITLES: Record<string, string> = { "Select model": "Pilih model", "Review your answers": "Periksa jawabanmu", "Do you want to proceed?": "Izinkan ini?", "Permission required": "Izinkan ini?", "Always allow": "Selalu izinkan?" };
const NAMES: Record<string, string> = { "Submit answers": "Kirim jawaban", Cancel: "Batal", Yes: "Ya", No: "Tidak", "Allow once": "Izinkan sekali", "Allow always": "Selalu izinkan", Reject: "Tolak", Confirm: "Ya, izinkan" };

const said = (tag: "b" | "span" | "p", text: string) => el(tag, "no-i18n", text);
const picks = (menu: CliMenu) => menu.options.flatMap((o, i) => (o.role ? [] : [i]));

/** What the box invites to while the menu is open. */
export const menuHint = (menu: CliMenu) =>
  menu.options.some((o) => o.role === "typed") ? "Atau tulis jawabanmu…" : "Pilih dulu di atas";

export function menuCard(menu: Menu, input: HTMLTextAreaElement, about: () => { agent: string; cwd: string }) {
  const box = el("div", "chat-cmd chat-menu");
  box.hidden = true;

  const button = (label: string, cls: string, act: () => unknown) => {
    const b = el("button", cls, label);
    b.type = "button";
    b.onclick = () => {
      act();
      input.focus();
    };
    return b;
  };

  input.addEventListener("keydown", (event) => {
    const now = menu.shown;
    if (!now || box.hidden || input.value || event.isComposing || event.ctrlKey || event.altKey || event.metaKey) return;
    const all = picks(now);
    const at = all.indexOf(now.selected);
    const digit = now.kind === "confirm" || now.options.some((o) => o.role === "typed") ? 0 : Number(event.key);
    if (event.key === "Escape") void menu.cancel();
    else if (event.key === "ArrowDown") void menu.move(all[Math.min(all.length - 1, at + 1)]);
    else if (event.key === "ArrowUp") void menu.move(all[Math.max(0, at < 0 ? all.length - 1 : at - 1)]);
    else if (event.key === "Enter" && !event.shiftKey) {
      if (at >= 0) void menu.choose(now.selected);
    } else if (digit && digit <= all.length) void menu.choose(all[digit - 1]);
    else return;
    event.preventDefault();
    event.stopImmediatePropagation();
  });

  const head = (title: HTMLElement, close: boolean) => {
    const row = el("div", "hd");
    row.append(title);
    if (close) {
      const x = button("×", "cmd-x", () => void menu.cancel());
      x.title = "Batal (Esc)";
      x.setAttribute("aria-label", "Batal");
      row.append(x);
    }
    return row;
  };

  const confirm = (now: CliMenu) => {
    const { agent, cwd } = about();
    const body = el("div", "cmd-body");
    const foot = el("div", "cmd-foot");
    const folder = /[a-z]:\\\S.*|(?:^|\s)[~/]\S*/i.exec(now.title)?.[0].trim() ?? cwd;
    body.append(said("span", folder), el("p", "", `${agent} akan bisa membaca, mengubah, dan menjalankan file di dalamnya.`));
    body.firstElementChild!.classList.add("path");
    foot.append(
      button("Tidak, keluar", "btn ghost", () => void menu.choose(1 - now.yes)),
      button("Percayai", "btn main", () => void menu.choose(now.yes)),
    );
    box.replaceChildren(head(el("b", "", "Percayai folder ini?"), false), body, foot);
  };

  const list = (now: CliMenu) => {
    const body = el("div", "cmd-body");
    const rows = el("div", "cmd-choices");
    if (now.about) body.append(said("p", now.about));
    let active: HTMLElement | null = null;
    picks(now).forEach((index, n) => {
      const o = now.options[index];
      const row = button("", index === now.selected ? "on" : "", () => void menu.choose(index));
      const name = NAMES[o.name] ? el("b", "", NAMES[o.name]) : said("b", o.name);
      if (o.tag) row.dataset.tag = o.tag;
      const mark = el("i", now.kind === "multiple" ? `tick${o.ticked ? " yes" : ""}` : "no-i18n", now.kind === "multiple" ? "" : String(n + 1));
      if (now.kind === "multiple") {
        row.setAttribute("role", "checkbox");
        row.setAttribute("aria-checked", String(o.ticked));
      }
      const words = el("div");
      const line = el("div", "name");
      line.append(name);
      if (o.tag) line.append(el("small", "", o.tag === "current" ? "dipakai" : "disarankan"));
      words.append(line);
      if (o.about) words.append(said("span", o.about));
      row.append(mark, words);
      rows.append(row);
      if (index === now.selected) active = row;
    });
    body.append(rows);
    const title = TITLES[now.title] ?? "";
    const parts: HTMLElement[] = [head(title ? el("b", "", title) : now.title ? said("b", now.title) : el("b", "", "Pilih salah satu"), true), body];
    if (now.kind === "multiple") {
      const ticked = now.options.filter((o) => o.ticked).length;
      const send = button(ticked ? `Kirim ${ticked} pilihan` : "Kirim", "btn main", () => void menu.choose(now.options.findIndex((o) => o.role === "submit")));
      send.disabled = !ticked;
      const foot = el("div", "cmd-foot");
      foot.append(send);
      parts.push(foot);
    }
    const scroll = box.querySelector(".cmd-body")?.scrollTop ?? 0;
    box.replaceChildren(...parts);
    body.scrollTop = scroll;
    (active as HTMLElement | null)?.scrollIntoView({ block: "nearest" });
  };

  /** [hidden]: something else has the place over the box. */
  const draw = (hidden: boolean) => {
    const now = menu.shown;
    box.hidden = !now || hidden;
    if (!now || hidden) return;
    if (now.kind === "confirm") confirm(now);
    else list(now);
  };
  return { box, draw };
}
