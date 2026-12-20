// "Aktivitas" beside the thread, as cards: the plan with its progress, the
// changed files with their lines, shell commands, sub-agents, and what the
// agent looked at.
import type { ChatItem } from "@shared/api/types";
import { el } from "@shared/helpers/dom";
import { icon } from "@shared/ui/atoms/icon/icon";
import { baseName, fileDeltas, isPlan, shotOf, step, todos, tools } from "../../../model/chat-model";
import { CHAT_ICONS } from "./messages";

const CHECK = "M5 12l5 5 9-10";

function card(title: string, count: string | number, rows: HTMLElement[]): HTMLElement {
  const box = el("section", "ac");
  const head = el("div", "ah");
  head.append(el("b", "", title), el("small", "no-i18n", String(count)));
  box.append(head, ...rows);
  return box;
}

/** Fills `aside` with the cards that have something in them; returns how many items in all. */
export function drawAside(aside: HTMLElement, items: ChatItem[], openFile: (path: string, changes?: boolean) => void): number {
  const cards: HTMLElement[] = [];
  let total = 0;
  const plan = todos(items);
  if (plan.length) {
    const done = plan.filter((t) => t.state === "done").length;
    const bar = el("div", "bar");
    const fill = el("i");
    fill.style.width = `${Math.round((done / plan.length) * 100)}%`;
    bar.append(fill);
    cards.push(card("Tugas", `${done}/${plan.length}`, [bar, ...plan.map((t) => {
      const row = el("div", `td ${t.state}`);
      row.append(t.state === "doing" ? el("span", "spin") : t.state === "done" ? icon(CHECK) : el("span", "dot"), el("span", "no-i18n", t.text));
      return row;
    })]));
    total += plan.length;
  }
  const files = fileDeltas(items);
  if (files.length) {
    cards.push(card("File berubah", files.length, files.slice(-8).map((f) => {
      const row = el("button", "fr");
      row.type = "button";
      row.title = f.path;
      row.onclick = () => openFile(f.path, true);
      row.append(el("span", "fp no-i18n", baseName(f.path)));
      if (f.add || f.del) row.append(el("span", "add no-i18n", `+${f.add}`), el("span", "del no-i18n", `−${f.del}`));
      return row;
    })));
    total += files.length;
  }
  const shells = tools(items, "shell").slice(-6);
  if (shells.length) {
    cards.push(card("Perintah", shells.length, shells.map(({ item, step }) => {
      const row = el("div", "cmd");
      row.title = step.target;
      row.append(icon(CHAT_ICONS.shell), el("code", "no-i18n", step.target), item.result ? el("span", "ok", "✓") : el("span", "spin"));
      return row;
    })));
    total += shells.length;
  }
  const recent = items.flatMap((item) => {
    if (item.k !== "tool" || isPlan(item)) return [];
    const action = step(item);
    return action.kind === "other" || action.kind === "search" || action.verb === "read" ? [action] : [];
  }).slice(-8);
  if (recent.length) {
    cards.push(card("Alat", recent.length, recent.map((action) => {
      const row = el("div", "cmd");
      row.title = action.target || action.verb;
      row.append(icon(CHAT_ICONS.other), el("code", "no-i18n", action.target || action.verb));
      return row;
    })));
    total += recent.length;
  }
  const agents = tools(items, "agent");
  if (agents.length) {
    cards.push(card("Sub-agen", agents.length, agents.map(({ item, step }) => {
      const row = el("div", "td");
      row.append(item.result ? icon(CHECK) : el("span", "spin"), el("span", "no-i18n", step.target));
      return row;
    })));
    total += agents.length;
  }
  const looks = tools(items, "look").map(({ item }) => shotOf(item.result)).filter(Boolean);
  if (looks.length) {
    const thumbs = el("div", "cthumbs");
    for (const path of looks.slice(-6)) {
      const img = el("img");
      img.dataset.shot = path;
      thumbs.append(img);
    }
    cards.push(card("Dilihat agen", looks.length, [thumbs]));
    total += looks.length;
  }
  aside.replaceChildren(...cards);
  return total;
}
