// A session as a conversation instead of a TUI (Koma's Chat mode): the
// CLI's own transcript read back as messages and tool steps, its plan,
// changed files, shell commands and sub-agents beside it, and a box that
// types into the same CLI. The terminal keeps running underneath; this is
// only another way to look at it. Answers a permission request the notch
// is holding; otherwise the terminal is where the CLI asks.
//
// Polling: hooks/use-transcript.ts. Rows, pictures, the aside and the ask
// bar: parts/.
import type { Store } from "@app/state/store";
import type { Session } from "@shared/api/types";
import { el } from "@shared/helpers/dom";
import { useTranscript, type Transcript } from "../../hooks/use-transcript";
import type { Requests } from "../../model/requests";
import { drawAside } from "./parts/activity-aside";
import { drawAsk } from "./parts/ask-bar";
import { threadRows } from "./parts/messages";
import { ShotLoader } from "./parts/shots";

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
  private open = new Set<number>();
  private openGroups = new Set<number>();
  private showActivity = false;
  private transcript: Transcript;
  private pictures: ShotLoader;
  private unsubscribe: (() => void) | null = null;

  constructor(private id: string, private store: Store, private requests: Requests, private toTerminal: () => void, private context?: ChatContext) {
    this.transcript = useTranscript(store, id, { isConnected: () => this.host.isConnected, changed: () => this.draw(), gone: () => this.dispose() });
    this.pictures = new ShotLoader(this.host, store, id, () => this.transcript);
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
    // Only while the agent asks; an empty bar otherwise.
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
    if (!this.transcript.running) {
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
  }

  private session(): Session | undefined {
    return this.store.session(this.id);
  }

  private draw(): void {
    const stick = this.thread.scrollHeight - this.thread.scrollTop - this.thread.clientHeight < 40;
    const t = this.transcript;
    this.thread.replaceChildren(...threadRows({
      store: this.store,
      session: () => this.session(),
      items: t.items,
      source: t.source,
      version: t.version,
      open: this.open,
      openGroups: this.openGroups,
      toTerminal: this.toTerminal,
    }));
    if (stick) this.thread.scrollTop = this.thread.scrollHeight;
    drawAside(this.aside, t.items);
    this.updateActivity();
    this.pictures.watch();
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
    drawAsk(this.ask, this.store, this.requests, this.id, this.toTerminal);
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
    this.transcript.addOwn(text);
    this.draw();
    this.thread.scrollTop = this.thread.scrollHeight;
  }

  private grow(): void {
    this.input.style.height = "auto";
    this.input.style.height = `${Math.min(160, this.input.scrollHeight)}px`;
  }
}
