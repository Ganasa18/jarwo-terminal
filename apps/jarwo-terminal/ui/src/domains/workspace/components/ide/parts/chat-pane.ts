// The agent's chat beside the code: a running session to talk to (those in
// this workspace first), and its Chat view.
import type { Store } from "@app/state/store";
import { ChatView } from "@domains/session/components/chat";
import { sessionText } from "@domains/session/components/session-picker";
import type { Requests } from "@domains/session";
import { el } from "@shared/helpers/dom";

export class ChatPane {
  private chat: ChatView | null = null;
  private chatId = "";

  constructor(
    private readonly host: HTMLElement,
    private readonly store: Store,
    private readonly requests: Requests,
    private readonly workspace: () => string,
  ) {}

  /** The open chat, if a session is picked. */
  get current(): ChatView | null {
    return this.chat;
  }

  paint(): void {
    const { store, host } = this;
    const workspace = this.workspace().toLowerCase();
    const inRoot = (cwd: string) => cwd.toLowerCase().startsWith(workspace);
    // OpenCode too: its chat is read from its database, not a transcript file.
    const live = store.state.sessions.filter((s) => s.alive && !!store.agent(s.agent) && !store.agent(s.agent)!.shell).sort((a, b) => Number(inRoot(b.cwd)) - Number(inRoot(a.cwd)) || b.last_ms - a.last_ms);
    if (!live.some((s) => s.id === this.chatId)) this.chatId = live[0]?.id ?? "";
    const pick = el("select", "vsel ide-chat-pick");
    for (const s of live) {
      const o = el("option", "", `${store.agent(s.agent)?.short ?? "?"} · ${sessionText(store, s)}`);
      o.value = s.id;
      o.selected = s.id === this.chatId;
      pick.append(o);
    }
    pick.addEventListener("change", () => {
      this.chatId = pick.value;
      this.paint();
    });
    if (!this.chat || this.chat.host.dataset.id !== this.chatId) {
      this.chat?.destroy();
      this.chat = this.chatId ? new ChatView(this.chatId, store, this.requests, () => undefined) : null;
      if (this.chat) this.chat.host.dataset.id = this.chatId;
    }
    // Only the picker is new: the thread taken out and put back would lose its scroll.
    const first = live.length ? pick : el("p", "none", "Tidak ada sesi agen yang jalan.");
    if (this.chat && host.lastElementChild === this.chat.host && host.childElementCount === 2) host.firstElementChild!.replaceWith(first);
    else host.replaceChildren(first, ...(this.chat ? [this.chat.host] : []));
    this.chat?.start();
  }

  dispose(): void {
    this.chat?.dispose();
  }
}
