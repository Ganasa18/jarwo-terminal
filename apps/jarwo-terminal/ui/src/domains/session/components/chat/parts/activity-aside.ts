// "Aktivitas" beside the thread: the plan, changed files, shell commands,
// sub-agents, and what the agent looked at.
import type { ChatItem } from "@shared/api/types";
import { el } from "@shared/helpers/dom";
import { baseName, changedFiles, shotOf, todos, tools } from "../../../model/chat-model";

/** Fills `aside` with the sections that have something in them. */
export function drawAside(aside: HTMLElement, items: ChatItem[]): void {
  const sec = (title: string, count: number | string, rows: HTMLElement[]) => {
    const box = el("section", "cs");
    box.append(el("h4", "", `${title} · ${count}`));
    box.append(...(rows.length ? rows : [el("p", "none", "None")]));
    return box;
  };
  const plan = todos(items);
  const done = plan.filter((t) => t.state === "done").length;
  const files = changedFiles(items);
  const shells = tools(items, "shell").slice(-6);
  const agents = tools(items, "agent");
  const looks = tools(items, "look").map(({ item }) => shotOf(item.result)).filter(Boolean);
  const sections = [
    sec("Todo", plan.length ? `${done}/${plan.length}` : 0, plan.map((t) => el("div", `ci todo ${t.state}`, `${t.state === "doing" ? "◌ " : ""}${t.text}`))),
    sec("Changed files", files.length, files.map((f) => {
      const r = el("div", "ci", baseName(f));
      r.title = f;
      return r;
    })),
    sec("Terminal", shells.length, shells.map(({ item, step }) => {
      const r = el("div", "ci mono", `›_ ${step.target}`);
      r.title = step.target;
      if (item.result) r.append(el("span", "ok", "✓"));
      return r;
    })),
    sec("Sub-agen", agents.length, agents.map(({ item, step }) => el("div", "ci", `${item.result ? "✓" : "◌"} ${step.target}`))),
  ].filter((box) => !box.querySelector(".none"));
  aside.replaceChildren(...sections);
  if (looks.length) {
    const thumbs = el("div", "cthumbs");
    for (const path of looks.slice(-6)) {
      const img = el("img");
      img.dataset.shot = path;
      thumbs.append(img);
    }
    aside.prepend(sec("Seen by the agent", looks.length, [thumbs]));
  }
}
