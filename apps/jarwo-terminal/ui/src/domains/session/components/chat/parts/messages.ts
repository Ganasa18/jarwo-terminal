// The conversation as rows: the owner's messages, the agent's answers (with
// the pictures they name), design cards, and tool steps grouped between them.
import type { Store } from "@app/state/store";
import type { ChatItem, Session } from "@shared/api/types";
import { el } from "@shared/helpers/dom";
import { markdown } from "@shared/ui/organisms/markdown/markdown";
import { baseName, isPlan, shotOf, step, type ToolItem } from "../../../model/chat-model";
import { shotView } from "./shots";

export interface ThreadCtx {
  store: Store;
  session(): Session | undefined;
  items: ChatItem[];
  /** "screen" when the CLI keeps nothing readable. */
  source: string;
  version: string;
  /** Steps and step groups the owner opened, kept across redraws. */
  open: Set<number>;
  openGroups: Set<number>;
  toTerminal(): void;
}

export function threadRows(ctx: ThreadCtx): HTMLElement[] {
  const rows: HTMLElement[] = [];
  let run: HTMLElement | null = null;
  let pending: { item: ToolItem; index: number }[] = [];
  const flush = () => {
    if (pending.length) run?.append(toolGroup(ctx, pending));
    pending = [];
  };
  ctx.items.forEach((item, index) => {
    if (item.k === "user") {
      flush();
      run = null;
      rows.push(el("div", "you", item.text));
      return;
    }
    if (!run) {
      run = el("div", "run");
      rows.push(run);
    }
    if (item.k !== "tool") {
      flush();
      run.append(answer(item.text));
    } else if (!isPlan(item)) {
      if (item.name === "tampilkan_desain" || shotOf(item.result)) {
        flush();
        run.append(item.design ? designCard(item.design) : stepRow(ctx, item, index));
      } else pending.push({ item, index });
    }
  });
  flush();
  if (!rows.length) rows.push(empty(ctx));
  return rows;
}

/** Markdown, with up to four pictures it names shown below it. */
function answer(text: string): HTMLElement {
  const images = new Map<string, string>();
  const content = text.replace(/!\[([^\]]*)\]\(\s*<?([^\n<>]+?\.(?:png|jpe?g|gif|webp|bmp))>?\s*\)/gi, (ref, alt: string, path: string) => {
    if (/^[a-z][a-z\d+.-]+:/i.test(path) || path.startsWith("//")) return ref;
    if (images.size < 4) images.set(path, alt);
    return "";
  });
  const box = el("div", "answer");
  if (content.trim()) box.append(markdown(content));
  if (images.size) {
    const grid = el("div", "chat-design-grid");
    for (const [path, caption] of images) grid.append(shotView(path, caption || baseName(path), true));
    box.append(grid);
  }
  return box;
}

function designCard(design: NonNullable<ToolItem["design"]>): HTMLElement {
  const card = el("section", "chat-design");
  card.append(el("h3", "", design.title));
  if (design.note) card.append(el("p", "", design.note));
  const grid = el("div", "chat-design-grid");
  for (const screen of design.screens ?? []) {
    const path = screen.images?.[0]?.path;
    if (path) grid.append(shotView(path, screen.name, true));
  }
  card.append(grid);
  return card;
}

/** Consecutive tool steps folded into one line; filled only when opened. */
function toolGroup(ctx: ThreadCtx, items: { item: ToolItem; index: number }[]): HTMLElement {
  const group = el("details", "chat-tools");
  const key = items[0].index;
  group.open = ctx.openGroups.has(key);
  const last = items.at(-1)!;
  const label = last.index === ctx.items.length - 1 && !last.item.result ? "Sedang bekerja" : `${items.length} langkah alat`;
  group.append(el("summary", "", label));
  const body = el("div", "chat-tool-items");
  const fill = () => { if (!body.hasChildNodes()) body.append(...items.map(({ item, index }) => stepRow(ctx, item, index))); };
  if (group.open) fill();
  group.addEventListener("toggle", () => {
    if (!group.isConnected) return;
    if (group.open) { ctx.openGroups.add(key); fill(); }
    else ctx.openGroups.delete(key);
  });
  group.append(body);
  return group;
}

function empty(ctx: ThreadCtx): HTMLElement {
  const box = el("div", "chat-empty");
  const agent = ctx.store.agent(ctx.session()?.agent ?? "");
  const toTerminal = () => {
    const b = el("button", "btn", "View in Terminal");
    b.type = "button";
    b.addEventListener("click", ctx.toTerminal);
    return b;
  };
  // Asked first: OpenCode has no JSONL but its conversation can still be read.
  if (ctx.source === "screen" && agent?.id === "opencode") box.append(el("p", "", "Waiting for the OpenCode conversation…"), toTerminal());
  else if (ctx.source === "screen") box.append(el("p", "", `${agent?.name ?? "This session"} keeps no conversation that can be read.`), toTerminal());
  else box.append(el("p", "", ctx.version ? "No conversation yet." : "Reading the conversation…"));
  return box;
}

/** One tool step: what it did to what, its input and result when opened. */
function stepRow(ctx: ThreadCtx, item: ToolItem, index: number): HTMLElement {
  const s = step(item);
  const row = el("div", `step${s.kind === "look" ? " look" : ""}${ctx.open.has(index) ? " open" : ""}`);
  const head = el("button", "sh-row");
  head.type = "button";
  head.setAttribute("aria-expanded", String(ctx.open.has(index)));
  const done = item.result !== "" || index < ctx.items.length - 1;
  head.append(el("span", `v${done ? "" : " run"}`, done ? "✓" : "◌"), el("b", "", s.verb), el("span", "p", s.target));
  if (s.kind === "look") head.append(el("span", "src", "Jarwo Terminal · MCP"));
  head.append(el("span", "chev", "⌄"));
  head.title = s.target;
  if (s.kind === "file" && s.target && !s.target.includes(", ")) {
    const link = head.querySelector<HTMLElement>(".p")!;
    link.classList.add("open-file");
    link.title = "Open in Code";
    link.addEventListener("click", (e) => {
      e.stopPropagation();
      window.dispatchEvent(new CustomEvent("jarwo-open-file", { detail: { path: s.target } }));
    });
  }
  head.addEventListener("click", () => {
    if (ctx.open.has(index)) ctx.open.delete(index);
    else ctx.open.add(index);
    row.classList.toggle("open", ctx.open.has(index));
    head.setAttribute("aria-expanded", String(ctx.open.has(index)));
  });
  row.append(head);
  const detail = el("pre", "out", item.result || "(no result yet)");
  if (s.kind !== "shell" && s.kind !== "agent" && item.text.length < 600) detail.prepend(el("span", "in", `${item.text}\n\n`));
  row.append(detail);
  // What the agent looked at, always shown: that is the point of the step.
  const shot = s.kind === "look" ? shotOf(item.result) : "";
  if (shot) row.append(shotView(shot, item.result.split("\n")[0]));
  return row;
}
