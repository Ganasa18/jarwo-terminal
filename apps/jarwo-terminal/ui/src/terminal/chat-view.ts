// A session as a conversation instead of a TUI (Koma's Chat mode): the
// CLI's own transcript read back as messages and tool steps, its plan,
// changed files, shell commands and sub-agents beside it, and a box that
// types into the same CLI. The terminal keeps running underneath; this is
// only another way to look at it. Answers a permission request the notch
// is holding; otherwise the terminal is where the CLI asks.
import { baseName, changedFiles, isPlan, shotOf, step, todos, tools, type ToolItem } from "./chat-model";
import { el } from "./dom";
import { CaptureCache } from "./capture-cache";
import { markdown } from "./md-view";
import type { ChatItem, Session } from "./model";
import type { Requests } from "./requests";
import type { Store } from "./store";

const POLL_BUSY = 1500;
const POLL_IDLE = 5000;

/** Beside the canvas: what a message is about (the picked screen or element), shown as a chip and sent with it. */
export interface ChatContext {
  /** "Home › Tombol bayar", or "" when nothing is picked. */
  label(): string;
  /** The message as the agent gets it: where, the text, how far to look. */
  wrap(text: string): string;
  sent?(): void;
}

export class ChatView {
  readonly host = el("div", "chatv");
  private thread = el("div", "thread");
  private ask = el("div", "chat-ask");
  private aside = el("aside", "chat-aside");
  private activity = el("button", "chat-activity", "Aktivitas");
  private input = el("textarea", "chat-in");
  private send = el("button", "chat-send", "↑");
  private chips = el("div", "chat-chips");
  private items: ChatItem[] = [];
  private version = "";
  private source = "";
  private open = new Set<number>();
  private openGroups = new Set<number>();
  private showActivity = false;
  /** Captures already fetched, by path (base64 PNG as a data URL). */
  private shots = new CaptureCache((path) => this.store.backend.shot(path).then((b64) => `data:image/png;base64,${b64}`));
  private shared = new CaptureCache((path) => this.store.backend.chatImage(this.id, path));
  private images: IntersectionObserver | null = null;
  private visibleImages = new Set<HTMLImageElement>();
  private timer = 0;
  private running = false;
  private generation = 0;
  private unsubscribe: (() => void) | null = null;

  constructor(private id: string, private store: Store, private requests: Requests, private toTerminal: () => void, private context?: ChatContext) {
    const main = el("div", "chat-main");
    const compose = el("div", "compose");
    const bar = el("div", "bar");
    this.input.rows = 1;
    this.send.type = "button";
    this.send.title = "Send (Enter) — Shift+Enter for a new line";
    this.activity.type = "button";
    this.activity.hidden = true;
    this.activity.setAttribute("aria-expanded", "false");
    this.activity.addEventListener("click", () => {
      this.showActivity = !this.showActivity;
      this.updateActivity();
    });
    bar.append(this.chips, this.activity, this.send);
    compose.append(this.input, bar);
    // Only while the agent asks (drawAsk); an empty bar otherwise.
    this.ask.hidden = true;
    main.append(this.thread, this.ask, compose);
    this.host.append(main, this.aside);
    this.input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        this.submit();
      }
    });
    this.input.addEventListener("input", () => this.grow());
    this.send.addEventListener("click", () => this.submit());
    // The picked element may have changed since: the chip says what goes with the message.
    this.input.addEventListener("focus", () => this.drawChrome());
  }

  /** In the document: read the conversation and keep it current. */
  start(): void {
    if (!this.running) {
      this.running = true;
      this.unsubscribe = this.requests.subscribe(() => this.drawAsk());
      this.watchShots();
      this.poll(++this.generation);
    }
    this.drawChrome();
    this.drawAsk();
  }

  focus(): void {
    this.input.focus();
  }

  /** Text put in the box (the Kode view's "Tanya agen"), cursor at its end. */
  prefill(text: string): void {
    this.input.value = text;
    this.grow();
    this.input.focus();
    this.input.setSelectionRange(text.length, text.length);
  }

  /** The session changed (state, title, alive). */
  refresh(): void {
    this.drawChrome();
    this.drawAsk();
  }

  dispose(): void {
    if (!this.running && !this.unsubscribe && !this.timer) return;
    this.running = false;
    this.generation++;
    window.clearTimeout(this.timer);
    this.timer = 0;
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.images?.disconnect();
    this.visibleImages.clear();
    this.shots.clear();
    this.shared.clear();
    for (const img of this.host.querySelectorAll("img[data-shot]")) img.removeAttribute("src");
  }

  /** A renderer evicted from the cache: release its transcript and DOM too. */
  destroy(): void {
    this.dispose();
    this.images = null;
    this.items = [];
    this.version = "";
    this.source = "";
    this.open.clear();
    this.openGroups.clear();
    this.thread.replaceChildren();
    this.aside.replaceChildren();
    this.ask.replaceChildren();
  }

  private session(): Session | undefined {
    return this.store.session(this.id);
  }

  private poll(generation: number): void {
    const session = this.session();
    if (!this.running || generation !== this.generation) return;
    if (!this.host.isConnected || !session) {
      this.dispose();
      return;
    }
    void this.store.backend.transcript(this.id, this.version).then(
      (t) => {
        if (!this.running || generation !== this.generation) return;
        this.source = t.source;
        if (!t.unchanged) {
          this.version = t.version;
          this.items = t.items ?? [];
          this.draw();
        }
      },
      () => undefined,
    ).finally(() => {
      if (!this.running || generation !== this.generation) return;
      if (!this.host.isConnected) return this.dispose();
      const s = this.session();
      this.timer = window.setTimeout(() => this.poll(generation), s?.alive && s.state !== "idle" ? POLL_BUSY : POLL_IDLE);
    });
  }

  private draw(): void {
    const stick = this.thread.scrollHeight - this.thread.scrollTop - this.thread.clientHeight < 40;
    const rows: HTMLElement[] = [];
    let run: HTMLElement | null = null;
    let pending: { item: ToolItem; index: number }[] = [];
    const flush = () => {
      if (pending.length) run?.append(this.toolGroup(pending));
      pending = [];
    };
    this.items.forEach((item, index) => {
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
        run.append(this.answer(item.text));
      } else if (!isPlan(item)) {
        if (item.name === "tampilkan_desain" || shotOf(item.result)) {
          flush();
          run.append(item.design ? this.designCard(item.design) : this.stepRow(item, index));
        } else pending.push({ item, index });
      }
    });
    flush();
    if (!rows.length) rows.push(this.empty());
    this.thread.replaceChildren(...rows);
    if (stick) this.thread.scrollTop = this.thread.scrollHeight;
    this.drawAside();
    this.watchShots();
  }

  private answer(text: string): HTMLElement {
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
      for (const [path, caption] of images) grid.append(this.shotView(path, caption || baseName(path), true));
      box.append(grid);
    }
    return box;
  }

  private designCard(design: NonNullable<ToolItem["design"]>): HTMLElement {
    const card = el("section", "chat-design");
    card.append(el("h3", "", design.title));
    if (design.note) card.append(el("p", "", design.note));
    const grid = el("div", "chat-design-grid");
    for (const screen of design.screens ?? []) {
      const path = screen.images?.[0]?.path;
      if (path) grid.append(this.shotView(path, screen.name, true));
    }
    card.append(grid);
    return card;
  }

  private toolGroup(items: { item: ToolItem; index: number }[]): HTMLElement {
    const group = el("details", "chat-tools");
    const key = items[0].index;
    group.open = this.openGroups.has(key);
    const last = items.at(-1)!;
    const label = last.index === this.items.length - 1 && !last.item.result ? "Sedang bekerja" : `${items.length} langkah alat`;
    group.append(el("summary", "", label));
    const body = el("div", "chat-tool-items");
    const fill = () => { if (!body.hasChildNodes()) body.append(...items.map(({ item, index }) => this.stepRow(item, index))); };
    if (group.open) fill();
    group.addEventListener("toggle", () => {
      if (!group.isConnected) return;
      if (group.open) { this.openGroups.add(key); fill(); }
      else this.openGroups.delete(key);
    });
    group.append(body);
    return group;
  }

  private empty(): HTMLElement {
    const box = el("div", "chat-empty");
    const agent = this.store.agent(this.session()?.agent ?? "");
    // Asked first: OpenCode has no JSONL but its conversation can still be read.
    if (this.source === "screen" && agent?.id === "opencode") {
      box.append(el("p", "", "Waiting for the OpenCode conversation…"));
      const b = el("button", "btn", "View in Terminal");
      b.type = "button";
      b.addEventListener("click", this.toTerminal);
      box.append(b);
    } else if (this.source === "screen") {
      box.append(el("p", "", `${agent?.name ?? "This session"} keeps no conversation that can be read.`));
      const b = el("button", "btn", "View in Terminal");
      b.type = "button";
      b.addEventListener("click", this.toTerminal);
      box.append(b);
    } else {
      box.append(el("p", "", this.version ? "No conversation yet." : "Reading the conversation…"));
    }
    return box;
  }

  private stepRow(item: ToolItem, index: number): HTMLElement {
    const s = step(item);
    const row = el("div", `step${s.kind === "look" ? " look" : ""}${this.open.has(index) ? " open" : ""}`);
    const head = el("button", "sh-row");
    head.type = "button";
    head.setAttribute("aria-expanded", String(this.open.has(index)));
    const done = item.result !== "" || index < this.items.length - 1;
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
      if (this.open.has(index)) this.open.delete(index);
      else this.open.add(index);
      row.classList.toggle("open", this.open.has(index));
      head.setAttribute("aria-expanded", String(this.open.has(index)));
    });
    row.append(head);
    const detail = el("pre", "out", item.result || "(no result yet)");
    if (s.kind !== "shell" && s.kind !== "agent" && item.text.length < 600) detail.prepend(el("span", "in", `${item.text}\n\n`));
    row.append(detail);
    // What the agent looked at, always shown: that is the point of the step.
    const shot = s.kind === "look" ? shotOf(item.result) : "";
    if (shot) row.append(this.shotView(shot, item.result.split("\n")[0]));
    return row;
  }

  private watchShots(): void {
    this.images?.disconnect();
    this.visibleImages.clear();
    if (!this.running) return;
    this.images ??= new IntersectionObserver((entries) => {
      if (!this.running) return;
      for (const entry of entries) {
        const img = entry.target as HTMLImageElement;
        if (!img.isConnected) continue;
        if (!entry.isIntersecting) {
          this.visibleImages.delete(img);
          img.removeAttribute("src");
          continue;
        }
        this.visibleImages.add(img);
        const generation = this.generation;
        const cache = img.dataset.shared === "true" ? this.shared : this.shots;
        void cache.get(img.dataset.shot!).then((src) => {
          if (this.running && generation === this.generation && img.isConnected && this.visibleImages.has(img)) img.src = src;
        }, () => { if (this.running && generation === this.generation && img.isConnected) img.alt = "This capture was deleted"; });
      }
    }, { root: this.host, rootMargin: "150px" });
    for (const img of this.host.querySelectorAll<HTMLImageElement>("img[data-shot]")) this.images.observe(img);
  }

  private shotView(path: string, caption: string, shared = false): HTMLElement {
    const box = el("div", "shotv");
    const img = el("img");
    img.dataset.shot = path;
    if (shared) img.dataset.shared = "true";
    img.style.aspectRatio = "150 / 96";
    img.onload = () => { if (img.naturalWidth && img.naturalHeight) img.style.aspectRatio = `${img.naturalWidth} / ${img.naturalHeight}`; };
    img.alt = caption;
    img.title = "Perbesar gambar";
    img.tabIndex = 0;
    const text = el("small", "", caption);
    box.append(img, text);
    img.addEventListener("click", () => box.classList.toggle("big"));
    img.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        box.classList.toggle("big");
      }
    });
    return box;
  }

  private drawAside(): void {
    const sec = (title: string, count: number | string, rows: HTMLElement[]) => {
      const box = el("section", "cs");
      box.append(el("h4", "", `${title} · ${count}`));
      box.append(...(rows.length ? rows : [el("p", "none", "None")]));
      return box;
    };
    const plan = todos(this.items);
    const done = plan.filter((t) => t.state === "done").length;
    const files = changedFiles(this.items);
    const shells = tools(this.items, "shell").slice(-6);
    const agents = tools(this.items, "agent");
    const looks = tools(this.items, "look").map(({ item }) => shotOf(item.result)).filter(Boolean);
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
    this.aside.replaceChildren(...sections);
    if (looks.length) {
      const thumbs = el("div", "cthumbs");
      for (const path of looks.slice(-6)) {
        const img = el("img");
        img.dataset.shot = path;
        thumbs.append(img);
      }
      const box = sec("Seen by the agent", looks.length, [thumbs]);
      this.aside.prepend(box);
    }
    this.updateActivity();
  }

  private updateActivity(): void {
    this.activity.hidden = !this.aside.childElementCount;
    const shown = this.showActivity && !this.activity.hidden;
    this.aside.hidden = !shown;
    this.host.classList.toggle("with-activity", shown);
    this.activity.setAttribute("aria-expanded", String(shown));
  }

  private drawChrome(): void {
    const session = this.session();
    const agent = this.store.agent(session?.agent ?? "");
    const alive = !!session?.alive;
    this.input.placeholder = alive ? `Message ${agent?.name ?? "the agent"}…` : "This session has ended — continue from the Terminal";
    this.input.disabled = !alive;
    this.send.disabled = !alive;
    // The owner could not tell whether the picked element went with the message (2026-11-11).
    const on = this.context?.label() ?? "";
    const target = on ? el("span", "chip on", on) : null;
    if (target) target.title = "Sent with your message: the agent changes this";
    this.chips.replaceChildren(el("span", "chip", agent?.name ?? "agent"), ...(target ? [target] : [el("span", "chip", session?.workspace ?? "")]));
  }

  private drawAsk(): void {
    const session = this.session();
    const request = this.requests.of(this.id);
    this.ask.replaceChildren();
    this.ask.hidden = !request && session?.state !== "ask";
    if (this.ask.hidden) return;
    const agent = this.store.agent(session?.agent ?? "")?.name ?? "Agent";
    this.ask.append(el("span", "mark", "!"));
    if (request) {
      const what = request.tool_name ? step({ k: "tool", name: request.tool_name, text: JSON.stringify(request.tool_input ?? {}), result: "" }) : null;
      const line = el("span", "what", `${agent} asks permission ${what ? `to ${what.verb} ` : ""}`);
      if (what) line.append(el("code", "", what.target));
      const allow = el("button", "btn pri", "Allow");
      const deny = el("button", "btn", "Deny");
      for (const [b, d] of [[allow, "allow"], [deny, "deny"]] as const) {
        b.type = "button";
        b.addEventListener("click", () => {
          allow.disabled = deny.disabled = true;
          void this.requests.answer(this.id, d);
        });
      }
      this.ask.append(line, allow, deny);
    } else {
      const b = el("button", "btn", "Answer in Terminal");
      b.type = "button";
      b.addEventListener("click", this.toTerminal);
      this.ask.append(el("span", "what", `${agent} is waiting for your answer in the terminal · ${session?.detail ?? ""}`), b);
    }
  }

  private submit(): void {
    const text = this.input.value.replace(/\s*\n\s*/g, " ").trim();
    if (!text || !this.session()?.alive) return;
    this.input.value = "";
    this.grow();
    const sent = this.context ? this.context.wrap(text).replace(/\s*\n\s*/g, " ") : text;
    this.context?.sent?.();
    // The backend owns paste + Enter as one serialized delivery.
    void this.store.backend.submit(this.id, sent).catch((error) => {
      const notice = el("p", "chat-send-error", `Pesan belum terkonfirmasi terkirim: ${String(error)}`);
      notice.setAttribute("role", "alert");
      this.thread.append(notice);
      if (!this.input.value) { this.input.value = text; this.grow(); }
    });
    this.items = [...this.items, { k: "user", text }];
    this.draw();
    this.thread.scrollTop = this.thread.scrollHeight;
  }

  private grow(): void {
    this.input.style.height = "auto";
    this.input.style.height = `${Math.min(160, this.input.scrollHeight)}px`;
  }
}
