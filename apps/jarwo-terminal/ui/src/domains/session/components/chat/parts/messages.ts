// The conversation as rows: the owner's messages as bubbles, the agent's
// turns (its name, the steps it took folded into one line of counts, its
// answers with the pictures they name, design cards, what it looked at),
// and while it works a line that says so, with Esc to stop it.
import type { Store } from "@app/state/store";
import type { ChatItem, Session } from "@shared/api/types";
import { el } from "@shared/helpers/dom";
import { badge } from "@shared/ui/atoms/badge/badge";
import { icon } from "@shared/ui/atoms/icon/icon";
import { markdown } from "@shared/ui/organisms/markdown/markdown";
import { baseName, delta, fileDeltas, isPlan, shotOf, step, summarize, type Step, type ToolItem } from "../../../model/chat-model";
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
  openFile?(path: string): void;
}

export const CHAT_ICONS = {
  read: "M6 3h9l4 4v14H6z|M14 3v5h5",
  edit: "M4 20h4L19 9l-4-4L4 16z",
  shell: "M4 5h16v14H4z|M7 9l3 3-3 3|M12 15h5",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z|M20 20l-3.5-3.5",
  agent: "M12 8V4H8|M4 8h16v12H4z|M9 13h.01|M15 13h.01",
  look: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z|M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  other: "M12 3v18|M3 12h18",
};

export function threadRows(ctx: ThreadCtx): HTMLElement[] {
  const rows: HTMLElement[] = [];
  let body: HTMLElement | null = null;
  let pending: { item: ToolItem; index: number }[] = [];
  let edits: ToolItem[] = [];
  let said: string[] = [];
  // The turn's cost: from the owner's message (asked) to its last step, and the tokens in between.
  let asked = 0, last = 0, tok = 0;
  const finish = () => {
    const files = fileDeltas(edits);
    if (body && ctx.openFile && files.length) {
      const grid = el("div", "turn-files");
      for (const { path, add, del } of files) {
        const b = el("button", "turn-file");
        b.title = path;
        const label = el("span", "no-i18n", baseName(path));
        const delta = add || del ? " · +" + add + " −" + del : "";
        b.append(icon(CHAT_ICONS.read), label, el("small", "", delta), el("span", "open", "Buka"));
        b.onclick = () => ctx.openFile?.(path);
        grid.append(b);
      }
      body.append(el("small", "turn-caption", "File diubah"), grid);
    }
    if (body && ctx.openFile && (said.length || asked)) body.append(turnActions(said.join("\n\n"), asked ? turnCost(tok, last - asked, last) : []));
    edits = [];
    said = [];
    asked = last = tok = 0;
  };
  const flush = () => {
    if (pending.length) body?.append(toolGroup(ctx, pending));
    pending = [];
  };
  ctx.items.forEach((item, index) => {
    if (item.k === "user") {
      flush();
      finish();
      asked = item.at ?? 0;
      tok = item.tok ?? 0;
      body = null;
      rows.push(own(item.text));
      return;
    }
    tok += item.tok ?? 0;
    last = Math.max(last, item.at ?? 0);
    if (!body) {
      const turn = agentTurn(ctx);
      rows.push(turn.row);
      body = turn.body;
    }
    if (item.k !== "tool") {
      flush();
      said.push(item.text);
      body.append(answer(item.text));
    } else if (!isPlan(item)) {
      if (ctx.openFile) edits.push(item);
      if (item.name === "tampilkan_desain" || item.design) {
        flush();
        body.append(item.design ? designCard(item.design) : stepRow(ctx, item, index));
      } else if (!ctx.openFile && shotOf(item.result)) {
        flush();
        body.append(lookCard(item));
      } else pending.push({ item, index });
    }
  });
  flush();
  finish();
  if (!rows.length) rows.push(empty(ctx));
  return rows;
}

function own(text: string): HTMLElement {
  const box = el("div", "msg-you");
  box.append(el("div", "bub", text));
  return box;
}

const TOKENS = new Intl.NumberFormat("id", { notation: "compact", maximumFractionDigits: 1 });

/** "2,8 jt token", "5 mnt 22 dtk", "15.48" (with the date when not today); what is unknown is left out. */
export function turnCost(tok: number, ms: number, at: number): string[] {
  const out: string[] = [];
  if (tok) out.push(TOKENS.format(tok) + " token");
  if (at && ms >= 0) {
    const s = Math.round(ms / 1000);
    out.push(s < 60 ? s + " dtk" : s < 3600 ? Math.floor(s / 60) + " mnt " + (s % 60) + " dtk" : Math.floor(s / 3600) + " j " + Math.floor((s % 3600) / 60) + " mnt");
  }
  if (at) {
    const when = new Date(at);
    const time = when.toLocaleTimeString("id", { hour: "2-digit", minute: "2-digit" });
    out.push(when.toDateString() === new Date().toDateString() ? time : when.toLocaleDateString("id", { day: "numeric", month: "short" }) + " " + time);
  }
  return out;
}

/** Under a finished turn: copy its answers, then what it cost. */
function turnActions(text: string, cost: string[]): HTMLElement {
  const row = el("div", "turn-actions");
  const copy = el("button", "", "");
  copy.type = "button";
  copy.title = "Salin jawaban";
  copy.setAttribute("aria-label", copy.title);
  copy.append(icon("M9 9h11v11H9z|M5 15V4h11"));
  copy.onclick = () => void navigator.clipboard.writeText(text).then(() => {
    copy.classList.add("done");
    setTimeout(() => copy.classList.remove("done"), 1200);
  });
  if (text) row.append(copy);
  if (cost.length) row.append(el("small", "turn-cost", cost.join(" · ")));
  return row;
}

/** The agent's name over its turn (the session's agent: a handoff starts a new session). */
function agentTurn(ctx: ThreadCtx): { row: HTMLElement; body: HTMLElement } {
  const row = el("div", "turn");
  const agent = ctx.store.agent(ctx.session()?.agent ?? "");
  const who = el("div", "who");
  who.append(badge(agent, true), el("b", "no-i18n", agent?.name ?? "Agen"));
  const body = el("div", "tb");
  row.append(who, body);
  return { row, body };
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

/** What the agent looked at through Jarwo's design tools: a small picture (a click makes it big) and where. */
function lookCard(item: ToolItem): HTMLElement {
  const s = step(item);
  const card = el("div", "look-card");
  const info = el("div", "lk");
  const name = el("b", "no-i18n");
  name.append(icon(CHAT_ICONS.look), document.createTextNode(s.verb));
  info.append(name, el("small", "no-i18n", s.target), el("span", "src", "Jarwo Terminal · MCP"));
  card.append(shotView(shotOf(item.result), item.result.split("\n")[0]), info);
  return card;
}

/** The counts in a run of steps, as chips: "Baca 2 file", "Ubah 2 file · +24 −3", "1 perintah". */
function chips(items: ToolItem[]): HTMLElement[] {
  const s = summarize(items);
  const out: HTMLElement[] = [];
  const chip = (path: string, text: string, lines = "") => {
    const c = el("span", "sc");
    c.append(icon(path), el("span", "", text));
    if (lines) c.append(el("span", "lines no-i18n", lines));
    out.push(c);
  };
  if (s.read) chip(CHAT_ICONS.read, `Baca ${s.read} file`);
  if (s.edited) chip(CHAT_ICONS.edit, `Ubah ${s.edited} file`, s.add || s.del ? `+${s.add} −${s.del}` : "");
  if (s.shell) chip(CHAT_ICONS.shell, `${s.shell} perintah`);
  if (s.search) chip(CHAT_ICONS.search, `Cari ${s.search}`);
  if (s.agents) chip(CHAT_ICONS.agent, `${s.agents} sub-agen`);
  return out;
}

/** Consecutive tool steps folded into one line of counts; the rows are filled only when opened. */
function toolGroup(ctx: ThreadCtx, items: { item: ToolItem; index: number }[]): HTMLElement {
  const group = el("details", "chat-tools");
  const key = items[0].index;
  group.open = ctx.openGroups.has(key);
  const last = items.at(-1)!;
  const running = last.index === ctx.items.length - 1 && !last.item.result;
  const summary = el("summary");
  summary.append(el("span", `cnt${running ? " run" : ""}`, running ? "Sedang bekerja" : items.length === 1 ? "1 langkah" : `${items.length} langkah`), chipRow(items.map((i) => i.item)), chevron());
  group.append(summary);
  const body = el("div", "chat-tool-items");
  const fill = () => {
    if (body.hasChildNodes()) return;
    for (const { item, index } of items) {
      body.append(stepRow(ctx, item, index));
      if (shotOf(item.result)) body.append(lookCard(item));
    }
  };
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
    const b = el("button", "btn", "Lihat di Terminal");
    b.type = "button";
    b.addEventListener("click", ctx.toTerminal);
    return b;
  };
  // Asked first: OpenCode has no JSONL but its conversation can still be read.
  if (ctx.source === "screen" && agent?.id === "opencode") box.append(el("p", "", "Menunggu percakapan OpenCode…"), toTerminal());
  else if (ctx.source === "screen") box.append(el("p", "", `${agent?.name ?? "Sesi ini"} tidak menyimpan percakapan yang bisa dibaca.`), toTerminal());
  else box.append(el("p", "", ctx.version ? "Belum ada percakapan." : "Membaca percakapan…"));
  return box;
}

/** While the agent works: what it is on, and Esc (sent to the CLI) to stop it. Empty otherwise. */
export function drawWorking(box: HTMLElement, store: Store, session: Session | undefined): void {
  box.hidden = !session?.alive || session.state !== "busy";
  if (box.hidden || !session) return void box.replaceChildren();
  const dots = el("span", "dots");
  dots.append(el("i"), el("i"), el("i"));
  const what = el("span", "what");
  what.append(el("b", "", "Sedang bekerja"));
  if (session.detail) what.append(el("span", "no-i18n", ` · ${session.detail}`));
  const stop = el("button", "stop");
  stop.type = "button";
  stop.title = "Kirim Esc ke agen: menghentikan langkahnya sekarang";
  stop.append(el("span", "a-kbd", "Esc"), el("span", "", "hentikan"));
  stop.addEventListener("click", () => void store.backend.write(session.id, "\x1b"));
  box.replaceChildren(badge(store.agent(session.agent), true), dots, what, stop);
}

const VERB: Record<string, string> = { read: "Baca", edit: "Ubah", write: "Tulis", bash: "Jalankan", grep: "Cari", glob: "Cari", ls: "Daftar", agent: "Sub-agen", web: "Web" };
const kindIcon = (s: Step) => (s.kind === "file" ? (s.verb === "read" ? CHAT_ICONS.read : CHAT_ICONS.edit) : CHAT_ICONS[s.kind] ?? CHAT_ICONS.other);

/** One tool step: what it did to what, its lines changed; its input and result when opened. */
function stepRow(ctx: ThreadCtx, item: ToolItem, index: number): HTMLElement {
  const s = step(item);
  const row = el("div", `step${s.kind === "look" ? " look" : ""}${ctx.open.has(index) ? " open" : ""}`);
  const head = el("button", "sh-row");
  head.type = "button";
  head.setAttribute("aria-expanded", String(ctx.open.has(index)));
  const done = item.result !== "" || index < ctx.items.length - 1;
  head.append(done ? icon(kindIcon(s)) : el("span", "spin"), el("b", "", VERB[s.verb] ?? s.verb), el("span", "p no-i18n", s.target));
  const d = delta(item);
  if (d) head.append(el("span", "add no-i18n", `+${d.add}`), el("span", "del no-i18n", `−${d.del}`));
  if (s.kind === "look") head.append(el("span", "src", "MCP"));
  head.title = s.target;
  if (s.kind === "file" && s.target && !s.target.includes(", ")) {
    const link = head.querySelector<HTMLElement>(".p")!;
    link.classList.add("open-file");
    link.title = "Buka di Kode";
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
  const detail = el("pre", "out no-i18n", item.result || "(belum ada hasil)");
  if (s.kind !== "shell" && s.kind !== "agent" && item.text.length < 600) detail.prepend(el("span", "in", `${item.text}\n\n`));
  row.append(detail);
  return row;
}

function chipRow(items: ToolItem[]): HTMLElement {
  const row = el("span", "chips");
  row.append(...chips(items));
  return row;
}

/** The open/close arrow of a folded run, an icon so it sits centred on the line. */
function chevron(): HTMLElement {
  const box = el("span", "chev");
  box.append(icon("M6 9l6 6 6-6"));
  return box;
}
