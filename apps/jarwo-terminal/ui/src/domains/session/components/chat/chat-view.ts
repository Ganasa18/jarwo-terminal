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
import { Terminal } from "@xterm/xterm";
import type { Store } from "@app/state/store";
import type { ChatCard, Session } from "@shared/api/types";
import { el, reconcile } from "@shared/helpers/dom";
import { getLang, t } from "@shared/i18n";
import { badge } from "@shared/ui/atoms/badge/badge";
import { icon } from "@shared/ui/atoms/icon/icon";
import { dragsFiles, fileDragOf } from "@shared/helpers/file-drag";
import { toast } from "@shared/ui/organisms/toast/toast";
import { errorMessage } from "@shared/helpers/error";
import { sceneRequest, sceneTime, type SceneRef } from "@domains/production";
import { VideoCard } from "@domains/production/components/video-card";
import { useAttach } from "../../hooks/use-attach";
import { useTranscript, type Transcript } from "../../hooks/use-transcript";
import { withAttachments } from "../../model/attach";
import { imagePasteKey, onlyPicture } from "../../model/image-paste";
import type { Requests } from "../../model/requests";
import { drawAside } from "./parts/activity-aside";
import { drawAsk } from "./parts/ask-bar";
import { BRANCH_ICON, drawHead, SIDE_ICON, whereText } from "./parts/chat-head";
import { mentionPicker } from "./parts/mention";
import { slashPicker } from "./parts/slash";
import { PICKERS, slashCommands, slashOf } from "../../model/slash-commands";
import { editDiff, fileDeltas, sentName } from "../../model/chat-model";
import { ChatRows, drawWorking } from "./parts/messages";
import { drawQueue } from "./parts/queue";
import { commandPanel } from "./parts/command-panel";
import { useCliCommand } from "../../hooks/use-cli-command";
import { menuCard, menuHint } from "./parts/menu-card";
import { useCliMenu } from "../../hooks/use-cli-menu";
import { ShotLoader } from "./parts/shots";
import { EditsReview } from "./parts/edits-review";
import { useAgentEdits, type AgentEdits } from "../../hooks/use-agent-edits";
import { editOf } from "../../model/edits";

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
  edits?(paths: string[]): void;
  /** "Buka di Diagram/Spec" on a picture card: its page, on that diagram or blueprint. */
  openCard?(card: Pick<ChatCard, "kind" | "name" | "root" | "docs">): void;
}

export class ChatView {
  readonly host = el("div", "chatv");
  private head = el("div", "chat-head");
  private conversation = el("button", "", "Chat");
  private thread = el("div", "thread");
  private readonly rows = new ChatRows();
  private seenEdits: Set<string> | null = null;
  /** "Sedang bekerja", after the rows; redrawn on status changes without redrawing the rows. */
  private working = el("div", "working");
  private workingKey = "";
  private busy = false;
  private sendError = el("p", "chat-send-error");
  private ask = el("div", "chat-ask");
  private queue = el("div", "chat-queue");
  /** What the CLI's own command shows, over the box. */
  private command;
  /** The choice the CLI waits for, over the box. */
  private menu;
  private menuCard;
  /** The error shown is that the menu wants its answer first. */
  private refused = false;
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
  /** The scene of a video the next message is about. */
  private scene: SceneRef | null = null;
  private readonly videos = new Map<string, VideoCard>();
  private attach;
  private clip = el("button", "chat-clip");
  /** The workspace's files for "@", read once a minute at most. */
  private fileCache: { root: string; at: number; list: Promise<string[]> } | null = null;
  private open = new Set<number>();
  private openGroups = new Map<number, boolean>();
  private openFiles = new Set<number>();
  /** The agent's edits to accept or put back (a session pane only). */
  private edits?: AgentEdits;
  private review?: EditsReview;
  private showActivity = false;
  /** Following the newest message: true until the owner scrolls up. */
  private stuck = true;
  /** Where the thread stood at its last scroll. */
  private scrolled = 0;
  private transcript: Transcript;
  private pictures: ShotLoader;
  private readonly threadSize: ResizeObserver;
  private unsubscribe: (() => void) | null = null;

  constructor(private id: string, private store: Store, private requests: Requests, private toTerminal: () => void, private context?: ChatContext, private options: ChatOptions = {}) {
    this.attach = useAttach(store.backend, toast);
    this.transcript = useTranscript(store, id, {
      isConnected: () => this.host.isConnected,
      changed: () => {
        this.draw();
        this.reportEdits();
        this.edits?.refresh();
      },
      gone: () => this.dispose(),
    });
    const panel = commandPanel(this.command = useCliCommand(store.backend, id, () => { panel.draw(); this.drawAsk(); }), this.input, options.header ? this.toTerminal : undefined);
    this.menu = useCliMenu(store.backend, id, () => {
      if (this.refused) this.sendError.hidden = !(this.refused = false);
      this.refreshWorking();
      this.drawChrome();
      this.drawAsk();
    }, (cols, rows) => new Terminal({ cols, rows, scrollback: 200 }));
    this.menuCard = menuCard(this.menu, this.input, () => ({ agent: store.agent(this.session()?.agent ?? "")?.name ?? "Agen", cwd: this.session()?.cwd ?? "" }));
    this.pictures = new ShotLoader(this.host, store, id, () => this.transcript);
    this.thread.addEventListener("click", (event) => {
      const button = (event.target as Element).closest<HTMLButtonElement>("button[data-card-act]");
      const box = button?.closest<HTMLElement>(".chat-art");
      if (button && box?.dataset.card) void this.cardAction(button.dataset.cardAct ?? "", JSON.parse(box.dataset.card) as ChatCard);
    });
    const main = el("div", "chat-main");
    const compose = el("div", "compose");
    const bar = el("div", "bar");
    this.input.rows = 1;
    this.send.type = "button";
    this.sendLook();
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
    this.queue.hidden = true;
    this.working.hidden = true;
    this.sendError.hidden = true;
    this.sendError.role = "alert";
    this.latest.hidden = true;
    this.latest.type = "button";
    this.latest.onclick = () => { this.stuck = true; this.thread.scrollTop = this.thread.scrollHeight; };
    this.thread.addEventListener("scroll", () => {
      // A hidden thread (another tab) has no size: that is not the owner scrolling up.
      if (!this.thread.clientHeight) return;
      const { scrollTop } = this.thread;
      const bottom = this.atBottom();
      // Any step up lets go, however small: a wheel starts with a few pixels, and an agent
      // at work redraws many times a second. Only coming down to the end follows again.
      if (scrollTop < this.scrolled && this.gap() > 1) this.stuck = false;
      else if (scrollTop > this.scrolled && bottom) this.stuck = true;
      this.scrolled = scrollTop;
      this.latest.hidden = bottom;
    }, { passive: true });
    // Before the first pixel has moved, so a redraw in between cannot pull it back.
    this.thread.addEventListener("wheel", (event) => {
      if (event.deltaY < 0 && this.thread.scrollTop > 0 && !this.insideScroll(event.target as Element)) this.stuck = false;
    }, { passive: true });
    // Shown again, resized, or a picture loaded: stay at the newest message.
    const follow = () => { if (this.stuck) this.thread.scrollTop = this.thread.scrollHeight; };
    this.threadSize = new ResizeObserver(follow);
    this.threadSize.observe(this.thread);
    this.thread.addEventListener("load", follow, true);
    compose.append(this.latest, ...this.reviewBar(), panel.box, this.queue, this.ask, this.menuCard.box, this.extras, this.input, bar);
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
    slashPicker(this.input, compose, () => {
      const s = this.session();
      return s ? { id: s.agent, name: this.store.agent(s.agent)?.name ?? s.agent } : undefined;
    });
    this.acceptDrops(compose);
    this.send.addEventListener("click", () => {
      // While the agent works and nothing is typed, the button stops it (Esc, as in the CLI).
      if (this.stopping()) void this.store.backend.write(this.id, "");
      else this.submit();
    });
    this.input.addEventListener("input", () => this.sendLook());
    // The picked element may have changed since: the chip says what goes with the message.
    this.input.addEventListener("focus", () => this.drawChrome());
  }

  /** In the document: read the conversation and keep it current. */
  start(): void {
    if (!this.transcript.running) {
      if (this.input.value) this.grow();
      this.unsubscribe = this.requests.subscribe(() => this.drawAsk());
      this.transcript.start();
      void this.menu.start();
      this.edits?.start();
      window.addEventListener("resize", this.resized);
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
    this.review?.draw();
    this.drawAsk();
    if (this.busy !== this.transcript.working) {
      this.transcript.refresh();
      this.draw();
      return;
    }
    this.refreshWorking();
    if (this.stuck) this.thread.scrollTop = this.thread.scrollHeight;
  }

  dispose(): void {
    if (!this.transcript.running && !this.unsubscribe && !this.transcript.scheduled) return;
    this.transcript.stop();
    this.command.leave();
    this.edits?.stop();
    this.menu.stop();
    window.removeEventListener("resize", this.resized);
    clearTimeout(this.resizeTimer);
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.pictures.release();
  }

  /** A renderer evicted from the cache: release its transcript and DOM too. */
  destroy(): void {
    this.dispose();
    this.threadSize.disconnect();
    this.pictures.drop();
    for (const card of this.videos.values()) card.dispose();
    this.videos.clear();
    this.transcript.forget();
    this.rows.clear();
    this.open.clear();
    this.openGroups.clear();
    this.openFiles.clear();
    this.thread.replaceChildren();
    this.aside.replaceChildren();
    this.ask.replaceChildren();
    this.working.replaceChildren();
  }

  private resizeTimer = 0;
  /** The CLI's screen may have another size now: read it anew. */
  private readonly resized = (): void => {
    clearTimeout(this.resizeTimer);
    this.resizeTimer = setTimeout(() => void this.menu.start(), 800) as unknown as number;
  };

  private session(): Session | undefined {
    return this.store.session(this.id);
  }

  private gap(): number {
    return this.thread.scrollHeight - this.thread.scrollTop - this.thread.clientHeight;
  }

  private atBottom(): boolean {
    return this.gap() < 40;
  }

  /** A box in the thread (a step's output) takes the wheel until it is at its top. */
  private insideScroll(from: Element): boolean {
    for (let at: Element | null = from; at && at !== this.thread; at = at.parentElement) if (at.scrollTop > 0) return true;
    return false;
  }

  private reviewBar(): HTMLElement[] {
    if (!this.options.header) return [];
    const edits = this.edits = useAgentEdits(this.store, this.id, {
      isConnected: () => this.host.isConnected,
      reading: () => !!this.review?.shown,
      changed: () => this.review?.draw(),
      say: toast,
    });
    const review = this.review = new EditsReview({
      edits,
      busy: () => !!this.session()?.alive && ["busy", "ask"].includes(this.session()!.state),
      openFile: (path) => this.openPath(path),
      openGit: () => this.store.openGit(this.session()?.cwd ?? ""),
      toggled: (open) => {
        this.host.classList.toggle("with-review", open);
        if (open) this.host.append(review.panel);
        else review.panel.remove();
      },
    });
    return [review.bar];
  }

  private readonly openFile = (path: string, changes = false): void => {
    // Still in the list of the agent's edits: there it can be accepted or put back too.
    const edit = changes && this.edits ? editOf(this.edits.list, path, this.session()?.cwd ?? "") : undefined;
    if (edit) this.review?.open(edit);
    else this.openPath(path, changes);
  };

  private openPath(path: string, changes = false): void {
    const cwd = this.session()?.cwd;
    const full = cwd && !/^(?:[a-z]:[\\/]|[\\/])/i.test(path) ? `${cwd}/${path}` : path;
    window.dispatchEvent(new CustomEvent("jarwo-open-file", { detail: { path: full, changes, beside: this.options.header && changes ? this.id : undefined, diff: changes ? editDiff(this.transcript.items, path) : "" } }));
  }

  private refreshWorking(): void {
    const session = this.session();
    const busy = this.busy && !this.menu.shown;
    const key = busy ? `${session?.agent}:${session?.state}:${session?.detail}` : "";
    if (key === this.workingKey) return;
    this.workingKey = key;
    drawWorking(this.working, this.store, session, busy);
  }

  private reportEdits(): void {
    if (!this.options.edits) return;
    const seen = new Set<string>();
    const fresh = new Set<string>();
    for (const item of this.transcript.items) {
      if (item.k !== "tool" || (!item.result && item.name !== "file_change")) continue;
      const changes = fileDeltas([item]);
      if (!changes.length) continue;
      const key = JSON.stringify([item.at, item.name, item.text, item.result]);
      seen.add(key);
      if (this.seenEdits && !this.seenEdits.has(key)) {
        for (const change of changes) fresh.add(change.path);
      }
    }
    this.seenEdits = seen;
    if (fresh.size) this.options.edits([...fresh]);
  }

  private draw(): void {
    const stick = this.stuck;
    const t = this.transcript;
    drawQueue(this.queue, t.queued);
    this.busy = this.transcript.working;
    const rows = this.rows.render({
      store: this.store,
      session: () => this.session(),
      items: t.items,
      source: t.source,
      version: t.version,
      open: this.open,
      openGroups: this.openGroups,
      openFiles: this.openFiles,
      fileCards: !!this.options.header,
      openFile: this.openFile,
      busy: this.busy,
      watchPictures: () => this.pictures.watch(),
      videoCard: (id) => this.videoCard(id),
      toTerminal: this.toTerminal,
    });
    reconcile(this.thread, [...rows, this.working, this.sendError]);
    this.refreshWorking();
    if (stick) this.thread.scrollTop = this.thread.scrollHeight;
    if (!this.options.header || this.showActivity) this.count = drawAside(this.aside, t.items, this.openFile);
    else this.count = t.items.filter(i => i.k === "tool").length;
    this.updateActivity();
    this.pictures.watch();
  }

  private videoCard(id: string): HTMLElement {
    let card = this.videos.get(id);
    if (!card) {
      card = new VideoCard(this.store.backend, this.id, id, {
        say: (text) => this.say(text),
        pick: (scene) => {
          this.scene = scene;
          this.drawChrome();
          this.sendLook();
          this.input.focus();
        },
      });
      card.start();
      this.threadSize.observe(card.root);
      this.videos.set(id, card);
    }
    return card.root;
  }

  /** A message a card sends for the owner; what is typed in the box stays. */
  private async say(text: string): Promise<void> {
    if (!this.session()?.alive) throw new Error("Sesi ini sudah berakhir. Klik Lanjutkan dulu.");
    if (this.menu.shown || this.requests.of(this.id)) throw new Error("Jawab dulu pertanyaan agen di bawah.");
    const discard = this.transcript.addOwn(text);
    this.stuck = true;
    this.draw();
    try {
      await this.store.backend.submit(this.id, text);
    } catch (e) {
      discard();
      throw e;
    }
  }

  private updateActivity(): void {
    if (this.options.header) {
      if (this.showActivity && this.aside.hidden) this.count = drawAside(this.aside, this.transcript.items, this.openFile);
      this.activity.textContent = "Aktivitas";
      this.activity.hidden = !this.count && !this.showActivity;
      this.activity.setAttribute("aria-pressed", String(this.showActivity));
      this.activity.setAttribute("aria-expanded", String(this.showActivity));
      this.conversation.setAttribute("aria-pressed", String(!this.showActivity));
      this.aside.hidden = !this.showActivity;
      this.host.classList.toggle("show-log", this.showActivity);
      if (this.showActivity) this.pictures.watch();
      return;
    }
    this.activity.replaceChildren(icon(SIDE_ICON), el("span", "", "Aktivitas"), ...(this.count ? [el("b", "no-i18n", String(this.count))] : []));
    this.activity.hidden = !this.aside.childElementCount;
    const shown = this.showActivity && !this.activity.hidden;
    this.aside.hidden = !shown;
    this.host.classList.toggle("with-activity", shown);
    this.activity.setAttribute("aria-expanded", String(shown));
    if (shown) this.pictures.watch();
  }

  /** The agent works and the box is empty: send turns into stop. */

  /** A picture card's buttons: its page, or its pictures to Downloads. */
  private async cardAction(act: string, card: ChatCard): Promise<void> {
    if (act === "open") {
      this.options.openCard?.(card);
      return;
    }
    if (act !== "save" || !card.images.length) return;
    try {
      let last = "";
      for (const image of card.images) {
        const name = card.kind === "diagram" ? card.title : `${card.title} ${image.name.replace(/\.md$/i, "")}`;
        last = await this.store.backend.chatImageSave(this.id, image.path, name);
      }
      toast(card.images.length > 1 ? `${card.images.length} gambar disimpan di Downloads` : `Disimpan: ${last}`);
    } catch (e) {
      toast(errorMessage(e));
    }
  }
  private stopping(): boolean {
    const s = this.session();
    return !!s?.alive && this.transcript.working && !this.menu.shown && !this.input.value.trim() && !this.pasted.length && !this.files.length;
  }

  private sendLook(): void {
    const stop = this.stopping();
    if (this.send.classList.contains("stop") === stop && this.send.firstChild) return;
    this.send.classList.toggle("stop", stop);
    this.send.title = t(stop ? "Hentikan agen (Esc)" : "Kirim (Enter) — Shift+Enter untuk baris baru");
    this.send.setAttribute("aria-label", this.send.title);
    this.send.replaceChildren(stop ? icon("M7 7h10v10H7z", "icon fill") : icon("M12 19V5|M6 11l6-6 6 6"));
  }

  private drawChrome(): void {
    const session = this.session();
    const agent = this.store.agent(session?.agent ?? "");
    const alive = !!session?.alive;
    this.input.placeholder = alive ? `Pesan untuk ${agent?.name ?? "agen"}…` : "Sesi ini sudah berakhir — klik Lanjutkan";
    this.input.disabled = !alive;
    this.send.disabled = !alive;
    this.sendLook();
    if (this.options.header) {
      drawHead(this.head, this.store, session, !!this.menu.shown);
      if (alive) this.input.placeholder = "Tulis pesan, / perintah, atau @ file";
    }
    if (alive && this.scene) this.input.placeholder = "Tulis perubahan untuk adegan ini";
    if (alive && this.menu.shown && !this.command.shown) this.input.placeholder = menuHint(this.menu.shown);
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
    if (this.scene) this.extras.append(this.sceneChip(this.scene));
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
      chip.append(icon("M6 3h9l4 4v14H6z|M14 3v5h5"), el("span", "no-i18n", sentName(path)), x);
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

  private sceneChip(scene: SceneRef): HTMLElement {
    const chip = el("span", "chip on scene");
    if (scene.thumb) chip.append(Object.assign(el("img"), { src: scene.thumb, alt: "" }));
    const x = el("button", "x", "✕");
    x.type = "button";
    x.title = "Lepas";
    x.addEventListener("click", () => {
      this.scene = null;
      this.drawChrome();
    });
    chip.append(el("b", "", `Adegan ${scene.number}`), el("span", "no-i18n", sceneTime(scene, getLang())), x);
    return chip;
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
    // A request the window holds is answered there; a panel in front shows its own choices.
    const taken = !!this.requests.of(this.id) || !!this.command.shown;
    this.menuCard.draw(taken);
    if (this.menu.shown && !this.requests.of(this.id)) this.ask.hidden = true;
  }

  private submit(): void {
    const original = this.input.value;
    const text = original.replace(/\s*\n\s*/g, " ").trim();
    const pasted = this.pasted;
    const pics = pasted.length;
    const files = this.files;
    if ((!text && !pics && !files.length) || !this.session()?.alive) return;
    if (this.menu.shown && !this.command.shown) return this.answer(text, pics + files.length > 0);
    // The agent's own command goes to its CLI as typed; Jarwo's are handled here.
    const own = slashCommands(this.session()?.agent ?? "").find((c) => !c.app && c.name === slashOf(text));
    if (!own && !pics && !files.length && this.draftKey && text.startsWith("/")) {
      const command = new CustomEvent("jarwo-command", { cancelable: true, detail: text });
      if (!document.dispatchEvent(command)) {
        this.input.value = "";
        this.grow();
        return;
      }
    }
    const scene = own ? null : this.scene;
    // The chip alone says nothing yet.
    if (scene && !text) return this.input.focus();
    this.input.value = "";
    this.pasted = [];
    this.files = [];
    if (scene) this.scene = null;
    this.grow();
    this.drawChrome();
    const said = withAttachments(scene ? sceneRequest(scene, text, getLang()) : text, files);
    const sent = this.context && !own ? this.context.wrap(said).replace(/\s*\n\s*/g, " ") : said;
    this.context?.sent?.();
    this.sendError.hidden = true;
    const previews = pasted.filter(Boolean);
    const command = own?.view && !pics && !files.length;
    // A command that only shows something is no message: its panel is the answer.
    const discard = command ? () => undefined : this.transcript.addOwn(pics && !previews.length ? `${said} [${pics} gambar]`.trim() : said, previews, !!own);
    // For an image-only message, the clipboard shortcut already put it in the CLI.
    const deliver = () => (sent ? this.store.backend.submit(this.id, sent) : this.store.backend.write(this.id, "\r"));
    // An open panel would take the message as keys.
    const delivery = command ? this.command.run(text) : this.command.shown ? this.command.close().then(deliver) : deliver();
    void delivery.catch((error) => {
      discard();
      this.pasted = [...pasted, ...this.pasted];
      this.sendError.textContent = `Pesan belum terkonfirmasi terkirim: ${String(error)}`;
      this.sendError.hidden = false;
      this.files = [...new Set([...files, ...this.files])];
      this.scene ??= scene;
      if (!this.input.value) {
        this.input.value = original;
      }
      this.grow();
      this.drawChrome();
      this.draw();
    });
    // Its picker or panel opens inside the CLI's screen, which only Terminal shows.
    if (own?.tui) {
      if (!PICKERS.has(own.name)) this.toTerminal();
      else void delivery.then(() => this.menu.opens(2500)).then((open) => { if (!open && this.host.isConnected) this.toTerminal(); }, () => undefined);
    }
    // Sent from the Activity view: show the conversation the message went into.
    this.showActivity = false;
    this.stuck = true;
    this.draw();
    this.thread.scrollTop = this.thread.scrollHeight;
  }

  /** The box while the CLI waits for a choice: an answer in the owner's words, where it takes one. */
  private answer(text: string, attached: boolean): void {
    const takes = !attached && this.menu.shown?.options.some((o) => o.role === "typed");
    const failed = (): void => {
      this.refused = true;
      this.sendError.textContent = "Jawab dulu pilihan di atas, lalu kirim lagi.";
      this.sendError.hidden = false;
      this.thread.scrollTop = this.thread.scrollHeight;
    };
    if (!takes) return failed();
    this.sendError.hidden = true;
    void this.menu.say(text).then((sent) => {
      if (!sent) return failed();
      this.input.value = "";
      this.grow();
      this.sendLook();
    }, failed);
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
