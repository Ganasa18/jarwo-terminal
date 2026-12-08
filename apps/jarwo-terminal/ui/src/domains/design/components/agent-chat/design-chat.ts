// The agent's chat beside the canvas, so an edit is watched as it happens. It
// takes the inspector's place in the right column (DesignPanel), switched by
// the column's Design | Agent tabs, never over a screen.
import { ChatView, type ChatContext } from "@domains/session/components/chat";
import { el } from "@shared/helpers/dom";
import type { Requests } from "@domains/session";
import type { Store } from "@app/state/store";
import { scrollFade } from "../../helpers/scroll-fade";

export class DesignChat {
  readonly root = el("div", "ide-chat dchat");
  private chat: ChatView | null = null;
  private pick: HTMLSelectElement | null = null;

  constructor(private readonly store: Store, private readonly requests: Requests, private readonly picker: () => HTMLSelectElement, private readonly context: ChatContext, private readonly head?: (pick: HTMLSelectElement) => HTMLElement[]) {}

  /** Busy with its picker: not redrawn under the owner's hand. */
  get busy(): boolean {
    return (!!this.pick && document.activeElement === this.pick) || !!this.root.querySelector(".dchat-head .dw-pop");
  }

  paint(id: string): void {
    if (!this.chat || this.chat.host.dataset.id !== id) {
      this.chat?.destroy();
      this.chat = id ? new ChatView(id, this.store, this.requests, () => undefined, this.context) : null;
      if (this.chat) this.chat.host.dataset.id = id;
    } else this.chat.refresh();
    // The session messages go to: one choice for the chat and the panel's head.
    const pick = this.picker();
    this.pick = pick;
    // Through the same wrapping as the first time: never the bare <select>.
    const shownHead = this.root.querySelector(".dchat-head");
    shownHead?.replaceChildren(...(this.head?.(pick) ?? [pick]));
    // The thread stays where it is: taken out and put back, it would lose its scroll.
    const body = this.chat ? this.chat.host : el("p", "none", "No agent session is running.");
    if (this.root.lastElementChild !== body || !shownHead) {
      const head = el("div", "dchat-head");
      head.append(...(this.head?.(pick) ?? [pick]));
      this.root.replaceChildren(head, body);
    }
    this.chat?.start();
  }

  dispose(): void {
    this.chat?.destroy();
    this.chat = null;
    this.pick = null;
    this.root.replaceChildren();
  }
}

const CHAT_KEY = "jarwo.terminal.design-chat";
/** The one column on the right, docked as in Figma: the session, Preview and
 * Export on top, then the Design | Agent tabs, then the inspector or the chat
 * (remembered). */
export class DesignPanel {
  readonly root = el("div", "dpanel");
  private readonly head = el("div", "dpanel-head");
  private readonly body = el("div", "dpanel-body");
  /** The head's rows, drawn by the page (it knows the session, zoom and export). */
  header: () => HTMLElement[] = () => [];
  private chatting = false;
  private shown = false;

  /** `layout` widens for the chat; `target`: the session messages go to. */
  constructor(private readonly props: HTMLElement, private readonly chat: DesignChat, private readonly layout: HTMLElement, private readonly target: () => string) {
    this.root.append(this.head, this.body);
    scrollFade(this.props);
    try {
      this.chatting = localStorage.getItem(CHAT_KEY) === "1";
    } catch {
      // The inspector by default.
    }
  }

  show(on: boolean): void {
    this.shown = on;
    this.paint();
  }

  /** Sessions changed: the chat follows (unless its picker is in use). */
  refresh(): void {
    if (this.shown && this.chatting && !this.chat.busy) this.chat.paint(this.target());
  }

  /** The head again (zoom, session); not while one of its lists is open. */
  paintHead(): void {
    if (this.head.querySelector(".dw-pop")) return;
    this.head.replaceChildren(...this.header());
  }

  /** The tabs: Design (the inspector) and Agent (the chat). */
  tabs(): HTMLElement {
    const row = el("div", "dpanel-tabs");
    row.setAttribute("role", "tablist");
    for (const [chat, label] of [[false, "Design"], [true, "Agent"]] as const) {
      const b = el("button", this.chatting === chat ? "on" : "", label);
      b.type = "button";
      b.setAttribute("role", "tab");
      b.setAttribute("aria-selected", String(this.chatting === chat));
      b.addEventListener("click", () => this.setChat(chat));
      row.append(b);
    }
    return row;
  }

  paint(): void {
    this.paintHead();
    this.layout.classList.toggle("chat-on", this.chatting);
    if (!this.shown || !this.chatting) {
      this.chat.dispose();
      this.body.replaceChildren(this.props);
      return;
    }
    // In the document first: the chat stops reading when it is not.
    this.body.replaceChildren(this.chat.root);
    this.chat.paint(this.target());
  }

  get chatOn(): boolean {
    return this.chatting;
  }

  /** From a toolbar elsewhere. */
  choose(chat: boolean): void {
    this.setChat(chat);
  }

  private setChat(on: boolean): void {
    this.chatting = on;
    try {
      localStorage.setItem(CHAT_KEY, on ? "1" : "0");
    } catch {
      // Only the choice is lost.
    }
    this.paint();
  }
}
