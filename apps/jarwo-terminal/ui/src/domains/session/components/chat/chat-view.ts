// A session as a conversation instead of a TUI (Koma's Chat mode): the
// CLI's own transcript read back as messages and tool steps, its plan,
// changed files, shell commands and sub-agents beside it, and a box that
// types into the same CLI. The terminal keeps running underneath; this is
// only another way to look at it. Answers a permission request the notch
// is holding; otherwise the terminal is where the CLI asks. A picture pasted
// into the box goes to the CLI as its paste-image key (model/image-paste.ts):
// it waits in the CLI's input and is sent with the next message. Files go
// with a message as their local paths: "Lampirkan" (the file dialog), files
// dropped from Explorer, Kode's file tree dragged in ("@path"), or "@" typed
// in the box (parts/mention.ts).
//
// Polling: hooks/use-transcript.ts. Rows, pictures, the aside, the header
// and the ask card: parts/.
import type { Store } from "@app/state/store";
import type { Session } from "@shared/api/types";
import { el } from "@shared/helpers/dom";
import { badge } from "@shared/ui/atoms/badge/badge";
import { icon } from "@shared/ui/atoms/icon/icon";
import { dragsFiles, fileDragOf } from "@shared/helpers/file-drag";
import { toast } from "@shared/ui/organisms/toast/toast";
import { useAttach } from "../../hooks/use-attach";
import { useTranscript, type Transcript } from "../../hooks/use-transcript";
import { withAttachments } from "../../model/attach";
import { imagePasteKey, onlyPicture } from "../../model/image-paste";
import type { Requests } from "../../model/requests";
import { drawAside } from "./parts/activity-aside";
import { drawAsk } from "./parts/ask-bar";
import { BRANCH_ICON, drawHead, SIDE_ICON, whereText } from "./parts/chat-head";
import { mentionPicker } from "./parts/mention";
import { drawWorking, threadRows } from "./parts/messages";
import { ShotLoader } from "./parts/shots";

/** Beside the canvas: what a message is about (the picked screen or element), shown as a chip and sent with it. */
export interface ChatContext {
  /** "Home › Tombol bayar", or "" when nothing is picked. */
  label(): string;
  /** The message as the agent gets it: where, the text, how far to look. */
  wrap(text: string): string;
  sent?(): void;
}

export interface ChatOptions {
  /** A header with the session, its state and the Aktivitas toggle (a session pane; not beside the canvas or the code). */
  header?: boolean;
}

export class ChatView {
  readonly host = el("div", "chatv");
  private head = el("div", "chat-head");
  private conversation = el("button", "", "Chat");
  private thread = el("div", "thread");
  /** "Sedang bekerja", after the rows; redrawn on status changes without redrawing the rows. */
  private working = el("div", "working");
  private ask = el("div", "chat-ask");
  private aside = el("aside", "chat-aside");
  private activity = el("button", "chat-activity");
  private input = el("textarea", "chat-in");
  private latest = el("button", "chat-latest", "↓ Terbaru");
  private draftKey = "";
  private send = el("button", "chat-send");
  private chips = el("div", "chat-chips");
  /** What goes with the next message: attached files and pasted pictures, over the box. */
  private extras = el("div", "chat-chips chat-extras");
  private count = 0;
  /** Pictures pasted into the CLI's input since the last message (shown as a chip). */
  private pasted: string[] = [];
  /** Local files going with the next message (their paths). */
  private files: string[] = [];
  private attach;
  private clip = el("button", "chat-clip");
  /** The workspace's files for "@", read once a minute at most. */
  private fileCache: { root: string; at: number; list: Promise<string[]> } | null = null;
  private open = new Set<number>();
  private openGroups = new Set<number>();
  private showActivity = false;
  private transcript: Transcript;
  private pictures: ShotLoader;
  private unsubscribe: (() => void) | null = null;

  constructor(private id: string, private store: Store, private requests: Requests, private toTerminal: () => void, private context?: ChatContext, private options: ChatOptions = {}) {
    this.attach = useAttach(store.backend, toast);
    this.transcript = useTranscript(store, id, { isConnected: () => this.host.isConnected, changed: () => this.draw(), gone: () => this.dispose() });
    this.pictures = new ShotLoader(this.host, store, id, () => this.transcript);
    const main = el("div", "chat-main");
    const compose = el("div", "compose");
    const bar = el("div", "bar");
    this.input.rows = 1;
    this.send.type = "button";
    this.send.title = "Kirim (Enter) — Shift+Enter untuk baris baru";
    this.send.append(icon("M12 19V5|M6 11l6-6 6 6"));
    this.activity.type = "button";
    this.activity.hidden = true;
    this.activity.setAttribute("aria-expanded", "false");
    this.activity.addEventListener("click", () => {
      this.showActivity = !this.showActivity;
      this.updateActivity();
    });
    this.conversation.onclick = () => {
      this.showActivity = false;
      this.updateActivity();
      this.focus();
    };
    this.clip.type = "button";
    this.clip.title = "Lampirkan file dari PC (path lokal, tidak diunggah) — atau seret file ke sini, ketik @ untuk file workspace";
    this.clip.append(icon("M21 11l-9 9a5 5 0 0 1-7-7l9-9a3.5 3.5 0 0 1 5 5l-9 9a2 2 0 0 1-3-3l8-8"));
    this.clip.addEventListener("click", () => void this.pickFiles());
    if (options.header) {
      const more = el("button", "chat-clip");
      more.title = "Perintah dan alat (Ctrl+K)";
      more.setAttribute("aria-label", more.title);
      more.append(icon("M5 12h14|M12 5v14"));
      more.onclick = () => document.dispatchEvent(new Event("jarwo-menu"));
      bar.append(more, this.clip, el("span", "fill"), this.chips);
    } else bar.append(this.clip, this.chips, el("span", "fill"), el("span", "chat-hint", "Enter kirim · @ file · Shift+Enter baris baru"));
    if (!options.header) bar.append(this.activity);
    bar.append(this.send);
    // Only while the agent asks: a card on top of the box.
    this.ask.hidden = true;
    this.working.hidden = true;
    this.latest.hidden = true;
    this.latest.type = "button";
    this.latest.onclick = () => { this.thread.scrollTop = this.thread.scrollHeight; };
    this.thread.addEventListener("scroll", () => { this.latest.hidden = this.atBottom(); }, { passive: true });
    compose.append(this.latest, this.ask, this.extras, this.input, bar);
    if (options.header && !context) {
      this.draftKey = "jarwo.chat.draft." + id;
      try {
        const draft = JSON.parse(sessionStorage.getItem(this.draftKey) ?? "null");
        if (typeof draft?.text === "string") this.input.value = draft.text;
        if (Array.isArray(draft?.files)) this.files = draft.files.filter((p: unknown) => typeof p === "string");
      } catch { /* optional window-local draft */ }
    }
    if (options.header) {
      const nav = el("nav", "chat-nav");
      nav.setAttribute("aria-label", "Tampilan sesi");
      const terminal = el("button", "", "Terminal");
      terminal.onclick = this.toTerminal;
      this.conversation.setAttribute("aria-pressed", "true");
      nav.append(this.conversation, this.activity, terminal);
      main.append(this.head, nav, this.aside);
    }
    main.append(this.thread, compose);
    this.host.classList.toggle("with-head", !!options.header);
    this.host.append(main);
    if (!options.header) this.host.append(this.aside);
    this.aside.hidden = true;
    this.input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        this.submit();
      }
    });
    this.input.addEventListener("input", () => this.grow());
    this.input.addEventListener("paste", (e) => this.pastePicture(e));
    mentionPicker(this.input, compose, () => this.workspaceFiles());
    this.acceptDrops(compose);
    this.send.addEventListener("click", () => this.submit());
    // The picked element may have changed since: the chip says what goes with the message.
    this.input.addEventListener("focus", () => this.drawChrome());
  }

  /** In the document: read the conversation and keep it current. */
  start(): void {
    if (!this.transcript.running) {
      if (this.input.value) this.grow();
      this.unsubscribe = this.requests.subscribe(() => this.drawAsk());
      this.transcript.start();
      this.pictures.watch();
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
    const stick = this.atBottom();
    drawWorking(this.working, this.store, this.session());
    if (stick) this.thread.scrollTop = this.thread.scrollHeight;
  }

  dispose(): void {
    if (!this.transcript.running && !this.unsubscribe && !this.transcript.scheduled) return;
    this.transcript.stop();
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.pictures.release();
  }

  /** A renderer evicted from the cache: release its transcript and DOM too. */
  destroy(): void {
    this.dispose();
    this.pictures.drop();
    this.transcript.forget();
    this.open.clear();
    this.openGroups.clear();
    this.thread.replaceChildren();
    this.aside.replaceChildren();
    this.ask.replaceChildren();
    this.working.replaceChildren();
  }

  private session(): Session | undefined {
    return this.store.session(this.id);
  }

  private atBottom(): boolean {
    return this.thread.scrollHeight - this.thread.scrollTop - this.thread.clientHeight < 40;
  }

  private draw(): void {
    const stick = this.atBottom();
    const t = this.transcript;
    this.thread.replaceChildren(...threadRows({
      store: this.store,
      session: () => this.session(),
      items: t.items,
      source: t.source,
      version: t.version,
      open: this.open,
      openGroups: this.openGroups,
      openFile: this.options.header ? path => {
        if (this.store.focused()?.id !== this.id) this.store.focus(this.id);
        document.dispatchEvent(new CustomEvent("jarwo-file", { detail: { id: this.id, path } }));
      } : undefined,
      toTerminal: this.toTerminal,
    }), this.working);
    drawWorking(this.working, this.store, this.session());
    if (stick) this.thread.scrollTop = this.thread.scrollHeight;
    if (!this.options.header || this.showActivity) this.count = drawAside(this.aside, t.items);
    else this.count = t.items.filter(i => i.k === "tool").length;
    this.updateActivity();
    this.pictures.watch();
  }

  private updateActivity(): void {
    if (this.options.header) {
      if (this.showActivity && this.aside.hidden) this.count = drawAside(this.aside, this.transcript.items);
      this.activity.textContent = "Aktivitas";
      this.activity.hidden = !this.count && !this.showActivity;
      this.activity.setAttribute("aria-pressed", String(this.showActivity));
      this.activity.setAttribute("aria-expanded", String(this.showActivity));
      this.conversation.setAttribute("aria-pressed", String(!this.showActivity));
      this.aside.hidden = !this.showActivity;
      this.host.classList.toggle("show-log", this.showActivity);
      return;
    }
    this.activity.replaceChildren(icon(SIDE_ICON), el("span", "", "Aktivitas"), ...(this.count ? [el("b", "no-i18n", String(this.count))] : []));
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
    this.input.placeholder = alive ? `Pesan untuk ${agent?.name ?? "agen"}…` : "Sesi ini sudah berakhir — lanjutkan dari Terminal";
    this.input.disabled = !alive;
    this.send.disabled = !alive;
    if (this.options.header) {
      drawHead(this.head, this.store, session);
      if (alive) this.input.placeholder = "Tulis pesan, / perintah, atau @ file";
    }
    const who = el("span", "chip");
    who.append(badge(agent, true), el("span", "no-i18n", agent?.name ?? "agen"));
    // The owner could not tell whether the picked element went with the message (2026-11-11).
    const on = this.context?.label() ?? "";
    let second: HTMLElement;
    if (on) {
      second = el("span", "chip on no-i18n", on);
      second.title = "Dikirim bersama pesanmu: agen mengubah ini";
    } else {
      second = el("span", "chip no-i18n");
      second.append(icon(BRANCH_ICON), el("span", "", whereText(session, this.store.state.workspaces)));
    }
    if (this.options.header && !on) {
      who.replaceChildren(el("span", "no-i18n", session?.model || agent?.name || "Agen"));
      who.title = agent?.name || "";
      this.chips.replaceChildren(who);
    } else this.chips.replaceChildren(who, second);
    this.extras.replaceChildren();
    for (const path of this.files) {
      const chip = el("span", "chip on file");
      chip.title = path;
      const x = el("button", "x", "✕");
      x.type = "button";
      x.title = "Lepas";
      x.addEventListener("click", () => {
        this.files = this.files.filter((p) => p !== path);
        this.remember();
        this.drawChrome();
      });
      // A dropped file is kept as "<time>-<name>": the name is what the owner knows.
      chip.append(icon("M6 3h9l4 4v14H6z|M14 3v5h5"), el("span", "no-i18n", (path.split(/[\\/]/).pop() ?? path).replace(/^\d{13}-/, "")), x);
      this.extras.append(chip);
    }
    if (this.pasted.length) {
      const pics = el("span", "chip on pics");
      pics.title = "Sudah ada di kotak input CLI — terkirim bersama pesanmu berikutnya";
      for (const url of this.pasted.slice(-3)) pics.append(Object.assign(el("img", "thumb"), { src: url, alt: "" }));
      pics.append(el("span", "", `${this.pasted.length} gambar`));
      this.extras.append(pics);
    }
    this.extras.hidden = !this.extras.childElementCount;
  }

  /** Local files to go with the next message (the pane's "⋯" uses it too). */
  addFiles(paths: string[]): void {
    if (!paths.length) return;
    this.files = [...new Set([...this.files, ...paths])];
    this.remember();
    this.drawChrome();
    this.input.focus();
  }

  private async pickFiles(): Promise<void> {
    this.addFiles(await this.attach.pick(this.session()?.cwd ?? ""));
  }

  private workspaceFiles(): Promise<string[]> {
    const norm = (p: string) => p.replace(/\\/g, "/").toLowerCase();
    const cwd = norm(this.session()?.cwd ?? "");
    const ws = this.store.state.workspaces.find((w) => cwd.startsWith(norm(w.path))) ?? this.store.state.workspaces.find((w) => w.name === this.session()?.workspace);
    if (!ws) return Promise.resolve([]);
    if (!this.fileCache || this.fileCache.root !== ws.path || Date.now() - this.fileCache.at > 60_000) {
      this.fileCache = { root: ws.path, at: Date.now(), list: this.store.backend.fileList(ws.path).catch(() => []) };
    }
    return this.fileCache.list;
  }

  /** Files dropped from Explorer, or dragged from Kode's tree ("@path" at the caret). */
  private acceptDrops(zone: HTMLElement): void {
    zone.addEventListener("dragover", (e) => {
      if (!dragsFiles(e.dataTransfer)) return;
      e.preventDefault();
      e.dataTransfer!.dropEffect = "copy";
      zone.classList.add("drop-on");
    });
    zone.addEventListener("dragleave", (e) => {
      if (!zone.contains(e.relatedTarget as Node)) zone.classList.remove("drop-on");
    });
    zone.addEventListener("drop", (e) => {
      zone.classList.remove("drop-on");
      if (!dragsFiles(e.dataTransfer)) return;
      e.preventDefault();
      const inside = !!fileDragOf(e.dataTransfer);
      void this.attach.fromDrop(e.dataTransfer).then((got) => {
        if (!inside) return this.addFiles(got.paths);
        const at = this.input.selectionStart ?? this.input.value.length;
        const lead = at && !/\s$/.test(this.input.value.slice(0, at)) ? " " : "";
        this.input.value = this.input.value.slice(0, at) + lead + this.attach.asText(got) + this.input.value.slice(at);
        this.grow();
        this.input.focus();
      });
    });
  }

  /** A screenshot pasted: the CLI takes it from the clipboard on its own key. */
  private pastePicture(e: ClipboardEvent): void {
    if (!onlyPicture(e.clipboardData)) return;
    e.preventDefault();
    const key = imagePasteKey(this.store.agent(this.session()?.agent ?? ""));
    if (!key || !this.session()?.alive) {
      const notice = el("p", "chat-send-error", "Tempel gambar tidak tersedia untuk sesi ini. Lampirkan file lokal atau jelaskan isi gambar.");
      notice.role = "alert";
      this.thread.append(notice);
      notice.scrollIntoView({ block: "nearest" });
      return;
    }
    const file = [...(e.clipboardData?.items ?? [])].find((i) => i.kind === "file" && i.type.startsWith("image/"))?.getAsFile();
    void this.store.backend.write(this.id, key).then(async () => {
      // A data: URL (the window's CSP allows no blob: pictures).
      this.pasted.push(file ? await new Promise<string>((ok) => {
        const r = new FileReader();
        r.onload = () => ok(String(r.result));
        r.onerror = () => ok("");
        r.readAsDataURL(file);
      }) : "");
      this.drawChrome();
    }, (error) => this.thread.append(el("p", "chat-send-error", `Gambar belum terkirim ke CLI: ${String(error)}`)));
  }

  private drawAsk(): void {
    drawAsk(this.ask, this.store, this.requests, this.id, this.toTerminal);
  }

  private submit(): void {
    const original = this.input.value;
    const text = original.replace(/\s*\n\s*/g, " ").trim();
    const pics = this.pasted.length;
    const files = this.files;
    if ((!text && !pics && !files.length) || !this.session()?.alive) return;
    if (!pics && !files.length && this.draftKey && text.startsWith("/")) {
      const command = new CustomEvent("jarwo-command", { cancelable: true, detail: text });
      if (!document.dispatchEvent(command)) {
        this.input.value = "";
        this.grow();
        return;
      }
    }
    this.input.value = "";
    this.pasted = [];
    this.files = [];
    this.grow();
    this.drawChrome();
    const said = withAttachments(text, files);
    const sent = this.context ? this.context.wrap(said).replace(/\s*\n\s*/g, " ") : said;
    this.context?.sent?.();
    // The backend owns paste + Enter as one serialized delivery.
    void this.store.backend.submit(this.id, sent).catch((error) => {
      const notice = el("p", "chat-send-error", `Pesan belum terkonfirmasi terkirim: ${String(error)}`);
      notice.setAttribute("role", "alert");
      this.thread.append(notice);
      if (!this.input.value) {
        this.input.value = original;
        this.files = [...new Set([...files, ...this.files])];
        this.grow();
        this.drawChrome();
      }
    });
    this.transcript.addOwn(pics ? `${said}${said ? " " : ""}[${pics} gambar]` : said);
    this.draw();
    this.thread.scrollTop = this.thread.scrollHeight;
  }

  private remember(): void {
    if (!this.draftKey) return;
    try {
      if (!this.input.value && !this.files.length) sessionStorage.removeItem(this.draftKey);
      else sessionStorage.setItem(this.draftKey, JSON.stringify({ text: this.input.value, files: this.files }));
    } catch { /* retain the in-memory draft */ }
  }

  private grow(): void {
    this.remember();
    this.input.style.height = "auto";
    this.input.style.height = `${Math.min(160, this.input.scrollHeight)}px`;
  }
}
