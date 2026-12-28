// The conversation as rows: the owner's messages as bubbles, the agent's
// turns (its name, the steps it took folded into one line of counts, its
// answers with the pictures they name, design cards, diagram and spec
// picture cards (routes/ws/cards.rs), the video it makes, what it looked at),
// and while it works a line that says so, with Esc to stop it.
import type { Store } from "@app/state/store";
import type { ChatCard, ChatItem, Session } from "@shared/api/types";
import { el, reconcile } from "@shared/helpers/dom";
import { getLang, t } from "@shared/i18n";
import { badge } from "@shared/ui/atoms/badge/badge";
import { icon } from "@shared/ui/atoms/icon/icon";
import { copyButton, markdown } from "@shared/ui/organisms/markdown/markdown";
import { baseName, delta, fileDeltas, isPlan, ownerMessage, sentName, shotOf, step, summarize, type Step, type ToolItem } from "../../../model/chat-model";
import { videoOf } from "@domains/production";
import { editCounts } from "./edits-review";
import { shotView } from "./shots";
import { outputControls } from "./output";

/** Changed files listed under an answer; the others behind a button. */
const FEW_FILES = 3;

export interface ThreadCtx {
  store: Store;
  session(): Session | undefined;
  items: ChatItem[];
  /** "screen" when the CLI keeps nothing readable. */
  source: string;
  version: string;
  /** Steps and step groups the owner opened, kept across redraws. */
  open: Set<number>;
  openGroups: Map<number, boolean>;
  /** Answers whose files are all listed. */
  openFiles: Set<number>;
  busy: boolean;
  toTerminal(): void;
  openFile(path: string, changes?: boolean): void;
  fileCards: boolean;
  /** The card of a video, the same one each time. */
  videoCard(id: string): HTMLElement;
  watchPictures(): void;
}

export const CHAT_ICONS = {
  read: "M6 3h9l4 4v14H6z|M14 3v5h5",
  edit: "M4 20h4L19 9l-4-4L4 16z",
  shell: "M4 5h16v14H4z|M7 9l3 3-3 3|M12 15h5",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z|M20 20l-3.5-3.5",
  agent: "M12 8V4H8|M4 8h16v12H4z|M9 13h.01|M15 13h.01",
  look: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z|M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  other: "M12 3v18|M3 12h18",
  diagram: "M3 4h6v5H3z|M15 15h6v5h-6z|M6 9v6h9",
  doc: "M6 3h9l4 4v14H6z|M14 3v5h5|M9 12h7|M9 16h7",
  open: "M14 4h6v6|M20 4l-9 9|M18 14v6H4V6h6",
  save: "M12 4v11|M7 10l5 5 5-5|M5 20h14",
};

type KeepRow = (key: string, content: unknown, render: () => HTMLElement) => HTMLElement;

/** Keep earlier answers, pictures and controls mounted when new steps arrive. */
export class ChatRows {
  private rows = new Map<string, { signature: string; node: HTMLElement }>();

  render(ctx: ThreadCtx): HTMLElement[] {
    const next = new Map<string, { signature: string; node: HTMLElement }>();
    const rows = threadRows(ctx, (key, content, render) => {
      const signature = JSON.stringify(content);
      const old = this.rows.get(key);
      const entry = old?.signature === signature ? old : { signature, node: render() };
      next.set(key, entry);
      return entry.node;
    });
    this.rows = next;
    return rows;
  }

  clear(): void { this.rows.clear(); }
}

function threadRows(ctx: ThreadCtx, keep: KeepRow): HTMLElement[] {
  const rows: HTMLElement[] = [];
  let body: HTMLElement | null = null;
  let bodyRows: HTMLElement[] = [];
  let turnIndex = 0;
  let pending: { item: ToolItem; index: number }[] = [];
  let edits: ToolItem[] = [];
  let said: string[] = [];
  // The turn's cost: from the owner's message (asked) to its last step, and the tokens in between.
  let asked = 0, last = 0, tok = 0;
  const finish = (active = false) => {
    const files = fileDeltas(edits), turn = turnIndex;
    if (body && ctx.fileCards && files.length) {
      bodyRows.push(keep(`files:${turnIndex}`, files, () => {
        const section = el("div", "turn-changes");
        const grid = el("div", "turn-files");
        const rows = files.map(({ path, add, del }) => {
          const b = el("button", "turn-file");
          b.type = "button";
          b.title = path;
          b.append(icon(CHAT_ICONS.read), el("span", "name no-i18n", baseName(path)), editCounts(add, del));
          b.onclick = () => ctx.openFile(path, true);
          return b;
        });
        const rest = rows.length - FEW_FILES;
        if (rest <= 1 || ctx.openFiles.has(turn)) grid.append(...rows);
        else {
          const more = el("button", "turn-file more");
          more.type = "button";
          more.append(el("span", "", `${rest} file lainnya`), icon("M6 9l6 6 6-6"));
          more.onclick = () => { ctx.openFiles.add(turn); more.replaceWith(...rows.slice(FEW_FILES)); };
          grid.append(...rows.slice(0, FEW_FILES), more);
        }
        section.append(el("small", "turn-caption", "File diubah"), grid);
        return section;
      }));
    }
    if (body && ctx.fileCards && !active && (said.length || asked)) {
      const text = said.join("\n\n");
      const cost = asked ? turnCost(tok, last - asked, last) : [];
      bodyRows.push(keep(`cost:${turnIndex}`, [text, cost], () => turnActions(text, cost)));
    }
    if (body) reconcile(body, bodyRows);
    bodyRows = [];
    edits = [];
    said = [];
    asked = last = tok = 0;
  };
  const flush = (active = false) => {
    const group = pending;
    if (group.length) {
      const steps = group.map(({ item }) => [item.name, item.text, item.result, item.design, item.artifact]);
      bodyRows.push(keep(`tools:${group[0].index}`, [steps, active], () => toolGroup(ctx, group, active)));
    }
    pending = [];
  };
  // One card per video, where the conversation last spoke of it.
  const videos = new Map<string, number>();
  ctx.items.forEach((item, index) => {
    const video = item.k === "tool" && videoOf(item.name, item.result);
    if (video) videos.set(video, index);
  });
  ctx.items.forEach((item, index) => {
    if (item.k === "user") {
      flush();
      finish();
      asked = item.at ?? 0;
      tok = item.tok ?? 0;
      body = null;
      rows.push(keep(`user:${index}`, [item.text, item.pics], () => own(item.text, item.pics)));
      return;
    }
    tok += item.tok ?? 0;
    last = Math.max(last, item.at ?? 0);
    if (!body) {
      turnIndex = index;
      const row = keep(`agent:${index}`, ctx.session()?.agent, () => agentTurn(ctx));
      rows.push(row);
      body = row.lastElementChild as HTMLElement;
    }
    if (item.k !== "tool") {
      flush();
      said.push(item.text);
      bodyRows.push(keep(`answer:${index}`, item.text, () => answer(item.text)));
    } else if (!isPlan(item)) {
      if (ctx.fileCards) edits.push(item);
      if (item.name === "tampilkan_desain" || item.design) {
        flush();
        bodyRows.push(keep(`design:${index}`, item, () => item.design ? designCard(item.design) : stepRow(ctx, item, index)));
      } else if (!ctx.fileCards && shotOf(item.result)) {
        flush();
        bodyRows.push(keep(`shot:${index}`, item, () => lookCard(item)));
      } else pending.push({ item, index });
      const video = videoOf(item.name, item.result);
      if (video && videos.get(video) === index) {
        flush();
        bodyRows.push(ctx.videoCard(video));
      }
      if (item.card) {
        flush();
        const card = item.card;
        bodyRows.push(keep(`card:${index}`, card, () => artCard(card)));
      }
    }
  });
  flush(ctx.busy);
  finish(ctx.busy);
  if (!rows.length) rows.push(keep("empty", [ctx.source, !!ctx.version, ctx.session()?.agent], () => empty(ctx)));
  return rows;
}

function own(raw: string, saved: string[] = []): HTMLElement {
  const { words: text, pictures: pics, files } = ownerMessage(raw, saved);
  const box = el("div", "msg-you");
  if (pics.length) {
    const grid = el("div", "chat-design-grid you-pics");
    for (const path of pics) grid.append(shotView(path, "Gambar yang ditempel", true));
    box.append(grid);
  }
  if (files.length) {
    const row = el("div", "chat-chips you-files");
    for (const path of files) {
      const chip = el("span", "chip file");
      chip.title = path;
      chip.append(icon(CHAT_ICONS.doc), el("span", "no-i18n", sentName(path)));
      row.append(chip);
    }
    box.append(row);
  }
  if (text) box.append(el("div", "bub", text));
  return box;
}

/** "2.8M tokens · 5 min 22 s · 15:48" (Indonesian: "2,8 jt token · 5 mnt 22 dtk · 15.48"), with the date when not today; what is unknown is left out. */
export function turnCost(tok: number, ms: number, at: number): string[] {
  const en = getLang() === "en";
  const [sec, min, hr] = en ? ["s", "min", "h"] : ["dtk", "mnt", "j"];
  const out: string[] = [];
  if (tok) out.push(new Intl.NumberFormat(getLang(), { notation: "compact", maximumFractionDigits: 1 }).format(tok) + (en ? " tokens" : " token"));
  if (at && ms >= 0) {
    const s = Math.round(ms / 1000);
    out.push(s < 60 ? `${s} ${sec}` : s < 3600 ? `${Math.floor(s / 60)} ${min} ${s % 60} ${sec}` : `${Math.floor(s / 3600)} ${hr} ${Math.floor((s % 3600) / 60)} ${min}`);
  }
  if (at) {
    const when = new Date(at);
    const time = when.toLocaleTimeString(getLang(), { hour: "2-digit", minute: "2-digit" });
    out.push(when.toDateString() === new Date().toDateString() ? time : when.toLocaleDateString(getLang(), { day: "numeric", month: "short" }) + " " + time);
  }
  return out;
}

/** Under a finished turn: copy its answers, then what it cost. */
function turnActions(text: string, cost: string[]): HTMLElement {
  const row = el("div", "turn-actions");
  if (text) row.append(copyButton(text, "Salin jawaban"));
  if (cost.length) row.append(el("small", "turn-cost no-i18n", cost.join(" · ")));
  return row;
}

/** The agent's name over its turn (the session's agent: a handoff starts a new session). */
function agentTurn(ctx: ThreadCtx): HTMLElement {
  const row = el("div", "turn");
  const agent = ctx.store.agent(ctx.session()?.agent ?? "");
  const who = el("div", "who");
  who.append(badge(agent, true), el("b", "no-i18n", agent?.name ?? "Agen"));
  const body = el("div", "tb");
  row.append(who, body);
  return row;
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

/** A diagram or the spec documents an agent wrote, as pictures, with a way to
 *  its page and to Downloads (chat-view.ts handles `data-card-act`). */
export function artCard(card: ChatCard): HTMLElement {
  const box = el("section", "chat-art");
  box.dataset.card = JSON.stringify({ kind: card.kind, name: card.name, root: card.root, title: card.title, images: card.images, docs: card.docs });
  const head = el("div", "art-h");
  const meta = card.kind === "diagram"
    ? card.sequence ? "Diagram urutan" : `Diagram · ${card.shapes ?? 0} bentuk · ${card.lines ?? 0} garis`
    : `Spec · ${card.docs?.length ?? card.images.length} dokumen${card.stage ? ` · tahap ${card.stage}` : ""}`;
  head.append(icon(card.kind === "diagram" ? CHAT_ICONS.diagram : CHAT_ICONS.doc), el("b", "no-i18n", card.title), el("small", "", meta));
  const pics = el("div", "art-pics");
  for (const image of card.images) pics.append(shotView(image.path, image.name, true));
  for (let n = 0; n < card.pending; n++) pics.append(el("div", "art-wait", "Menyiapkan gambar…"));
  const foot = el("div", "art-f");
  const button = (act: string, path: string, text: string, primary = false) => {
    const b = el("button", primary ? "art-b pri" : "art-b");
    b.type = "button";
    b.dataset.cardAct = act;
    b.append(icon(path), el("span", "", text));
    return b;
  };
  const save = button("save", CHAT_ICONS.save, "Simpan PNG");
  save.disabled = !card.images.length;
  foot.append(button("open", CHAT_ICONS.open, card.kind === "diagram" ? "Buka di Diagram" : "Buka di Spec", true), save, el("small", "art-src", "Jarwo Terminal · MCP"));
  box.append(head, pics, foot);
  return box;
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
function toolGroup(ctx: ThreadCtx, items: { item: ToolItem; index: number }[], active: boolean): HTMLElement {
  const group = el("details", "chat-tools");
  const key = items[0].index;
  group.open = ctx.openGroups.get(key) ?? active;
  const summary = el("summary");
  summary.append(el("span", `cnt${active ? " run" : ""}`, items.length === 1 ? "1 langkah" : `${items.length} langkah`), chipRow(items.map((i) => i.item)), chevron());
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
  summary.addEventListener("click", (event) => {
    event.preventDefault();
    group.open = !group.open;
    ctx.openGroups.set(key, group.open);
    if (group.open) {
      fill();
      ctx.watchPictures();
    }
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

/** While the agent works: what it is on. Empty otherwise. */
export function drawWorking(box: HTMLElement, store: Store, session: Session | undefined, busy: boolean): void {
  box.hidden = !busy;
  if (box.hidden || !session) return void box.replaceChildren();
  const dots = el("span", "dots");
  dots.append(el("i"), el("i"), el("i"));
  const what = el("span", "what");
  what.append(el("b", "", "Sedang bekerja"));
  // Between two bursts of output the session says "menunggu input": not so in the middle of a turn.
  if (session.detail && session.state === "busy") what.append(el("span", "no-i18n", ` · ${t(session.detail)}`));
  // Stopping is the send button's job while the agent works (chat-view.ts).
  box.replaceChildren(badge(store.agent(session.agent), true), dots, what);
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
  const done = item.name === "file_change" || item.result !== "" || index < ctx.items.length - 1;
  head.append(done ? icon(kindIcon(s)) : el("span", "spin"), el("b", "", t(VERB[s.verb] ?? s.verb)), el("span", "p no-i18n", s.target));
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
      ctx.openFile(s.target, s.verb !== "read");
    });
  }
  head.addEventListener("click", () => {
    if (ctx.open.has(index)) ctx.open.delete(index);
    else ctx.open.add(index);
    row.classList.toggle("open", ctx.open.has(index));
    head.setAttribute("aria-expanded", String(ctx.open.has(index)));
  });
  row.append(head);
  const detail = el("pre", "out no-i18n", item.name === "file_change" ? s.target : item.result || "(belum ada hasil)");
  if (item.name !== "file_change" && s.kind !== "shell" && s.kind !== "agent" && item.text.length < 600) detail.prepend(el("span", "in", `${item.text}\n\n`));
  if (item.artifact) row.append(outputControls(ctx, item.artifact, detail));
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
