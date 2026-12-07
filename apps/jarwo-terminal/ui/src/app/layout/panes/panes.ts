// Middle: pane groups side by side. Each has its own tab strip and can show
// a second session below its tabs. Visible terminals and two recent hidden
// tabs keep their renderer; evicted tabs reattach from the backend snapshot.
// Closing a tab only hides it: the session keeps running (sidebar). A
// session that ended shows its last screen with "Lanjutkan". A session can
// be shown as a conversation instead (Chat); the CLI is the same, and the
// choice is remembered per session (app/hooks/use-chat-modes.ts).
//
// This class keeps the renderers; the tab strip and the pane decorations are parts/.
import type { Output, Requests } from "@domains/session";
import { ChatView } from "@domains/session/components/chat";
import { themeFromCss, TermView } from "@domains/session/components/terminal";
import type { PaneGroup, Session, TerminalState } from "@shared/api/types";
import { el } from "@shared/helpers/dom";
import { useChangedFiles } from "../../hooks/use-changed-files";
import { useChatModes } from "../../hooks/use-chat-modes";
import type { Split, Store } from "../../state/store";
import type { ViewTabs } from "../view-tabs/view-tabs";
import type { PaneActions, PanesCtx } from "./parts/context";
import { belowFoot, emptyPane, endedBar } from "./parts/pane-overlays";
import { modeSwitch, plusTab, sessionActions, sessionTab, splitButtons } from "./parts/tab-strip";

export type { PaneActions } from "./parts/context";

interface GroupView { root: HTMLElement; tabs: HTMLElement; stack: HTMLElement; divider: HTMLElement }
interface PaneView { root: HTMLElement; extras: string }
const HIDDEN_VIEWS = 2;

/** Keep unchanged children connected: detaching xterm's textarea loses focus. */
function reconcile(parent: HTMLElement, children: HTMLElement[]): void {
  children.forEach((child, index) => {
    if (parent.children[index] !== child) parent.insertBefore(child, parent.children[index] ?? null);
  });
  while (parent.children.length > children.length) parent.lastElementChild!.remove();
}

export class Panes {
  private views = new Map<string, TermView>();
  private panes = new Map<string, PaneView>();
  private groups: GroupView[] = [];
  private focused = "";
  private chats = new Map<string, ChatView>();
  private shown = true;
  private changed;
  private modes;
  private ctx: PanesCtx;
  /** The views' tabs, after the first group's session tabs (app/layout/view-tabs/view-tabs.ts). */
  viewTabs: ViewTabs | null = null;

  constructor(private root: HTMLElement, private store: Store, newSession: (split?: Split) => void, private requests: Requests, actions: PaneActions) {
    this.changed = useChangedFiles(store.backend, { known: () => this.render(this.store.state), expired: () => this.render(this.store.state) });
    this.modes = useChatModes();
    this.ctx = {
      store, actions, newSession,
      focusTerminal: () => this.focusTerminal(),
      isChat: (id) => this.isChat(id),
      setMode: (id, chat) => this.setMode(id, chat),
      changedCount: (cwd) => this.changed.count(cwd),
      size: () => this.size(),
    };
    store.subscribe((state) => this.render(state));
  }

  /** Shown as a conversation: chosen, and the CLI keeps a transcript. */
  private isChat(id: string): boolean {
    const session = this.store.session(id);
    return this.modes.has(id) && this.store.agent(session?.agent ?? "")?.transcript === true;
  }

  /** The rail hides Sesi with CSS: connected chat DOM must still stop polling. */
  setVisible(on: boolean): void {
    if (this.shown === on) return;
    this.shown = on;
    if (on) this.render(this.store.state);
    else for (const chat of this.chats.values()) chat.dispose();
  }

  setMode(id: string, chat: boolean): void {
    this.modes.set(id, chat);
    const pane = this.panes.get(id);
    if (pane) pane.extras = "";
    this.store.focus(id);
    this.focusTerminal();
  }

  private chat(id: string): ChatView {
    let chat = this.chats.get(id);
    if (!chat) {
      chat = new ChatView(id, this.store, this.requests, () => this.setMode(id, false));
      this.chats.set(id, chat);
    }
    return chat;
  }

  /** Windows switched light/dark: xterm repaints with the new tokens. */
  retheme(): void {
    const theme = themeFromCss();
    for (const view of this.views.values()) view.setTheme(theme);
  }

  focusTerminal(): void {
    if (!this.shown) return;
    const id = this.store.state.focused;
    if (this.isChat(id)) this.chats.get(id)?.focus();
    else this.views.get(id)?.focus();
  }

  /** Live output from the backend, for the session's terminal if it is open. */
  output(o: Output): void {
    this.views.get(o.id)?.feed(o);
  }

  /** The focused terminal's size, for a session started from here. */
  size(): { cols: number; rows: number } {
    return this.views.get(this.store.state.focused)?.size() ?? { cols: 120, rows: 30 };
  }

  private view(id: string, className = ""): TermView {
    let view = this.views.get(id);
    if (!view) {
      view = new TermView(id, this.store.backend, className);
      view.host.addEventListener("mousedown", () => this.store.state.focused !== id && this.store.focus(id));
      this.views.set(id, view);
    }
    return view;
  }

  private render(state: TerminalState): void {
    const hadFocus = this.root.contains(document.activeElement);
    const groups = state.groups.map((g, i) => this.group(g, state, i));
    reconcile(this.root, groups);
    this.groups.length = groups.length;
    const shown = new Set(state.groups.flatMap((g) => [g.active, ...(g.below ? [g.below] : [])]));
    const open = new Set(state.groups.flatMap((g) => [...g.tabs, ...(g.below ? [g.below] : [])]));
    this.keepChats(state, shown, open);
    this.keepTerminals(state, shown, open);
    for (const id of this.panes.keys()) {
      if (!shown.has(id) && !this.views.has(id) && !this.chats.has(id)) this.panes.delete(id);
    }
    if (this.shown && (state.focused !== this.focused || (hadFocus && !this.root.contains(document.activeElement)))) {
      this.focused = state.focused;
      this.focusTerminal();
    }
  }

  /** Chats on screen keep polling; two recent hidden ones keep their DOM, the rest go. */
  private keepChats(state: TerminalState, shown: Set<string>, open: Set<string>): void {
    for (const [id, chat] of [...this.chats]) {
      if (this.shown && shown.has(id) && this.isChat(id)) {
        chat.start();
        chat.refresh();
        this.chats.delete(id);
        this.chats.set(id, chat);
      } else {
        chat.dispose();
      }
    }
    const hiddenChats = [...this.chats.keys()].filter((id) => !shown.has(id) || !this.isChat(id));
    const keep = new Set(hiddenChats.slice(-HIDDEN_VIEWS));
    for (const [id, chat] of this.chats) {
      if (!open.has(id) || !state.sessions.some((s) => s.id === id) || (hiddenChats.includes(id) && !keep.has(id))) {
        chat.destroy();
        this.chats.delete(id);
      }
    }
  }

  /** Terminals on screen are mounted (after they are in the document: xterm measures its box). */
  private keepTerminals(state: TerminalState, shown: Set<string>, open: Set<string>): void {
    const visible = new Set([...shown].filter((id) => !this.isChat(id)));
    for (const group of state.groups) {
      for (const id of [group.active, group.below]) {
        if (id && this.isChat(id)) continue;
        const session = id ? this.store.session(id) : undefined;
        const view = id ? this.views.get(id) : undefined;
        if (!session || !view) continue;
        view.mount();
        view.attach();
        view.setAlive(session.alive);
        // Map order is the renderer's recency order, independent of status events.
        this.views.delete(id!);
        this.views.set(id!, view);
      }
    }
    // Hidden renderers have bounded retention; the CLI stays owned by the backend.
    const hidden = [...this.views.keys()].filter((id) => open.has(id) && !visible.has(id));
    const keep = new Set(hidden.slice(-HIDDEN_VIEWS));
    for (const [id, view] of this.views) {
      const session = this.store.session(id);
      if (!open.has(id) || !session || (!visible.has(id) && !keep.has(id))) {
        view.dispose();
        this.views.delete(id);
        if (!shown.has(id)) this.panes.delete(id);
      } else if (session) {
        view.setAlive(session.alive);
      }
    }
  }

  private group(group: PaneGroup, state: TerminalState, index: number): HTMLElement {
    let view = this.groups[index];
    if (!view) {
      const root = el("section", "grp");
      const tabs = el("div", "tabs");
      tabs.dataset.drag = "";
      const stack = el("div", "stack");
      root.append(tabs, stack);
      view = { root, tabs, stack, divider: el("div", "hsplit") };
      this.groups[index] = view;
    }
    const { root, tabs, stack } = view;
    tabs.replaceChildren();
    for (const id of group.tabs) {
      const session = this.store.session(id);
      if (session) tabs.append(sessionTab(this.ctx, session, id === group.active));
    }
    if (index === 0 && this.viewTabs) tabs.append(...this.viewTabs.tabs(""));
    tabs.append(plusTab(this.ctx), splitButtons(this.ctx, group));
    const active = this.store.session(group.active);
    if (active && this.store.agent(active.agent)?.transcript) tabs.lastElementChild!.prepend(modeSwitch(this.ctx, active.id));
    if (active) tabs.lastElementChild!.before(sessionActions(this.ctx, active));

    const children: HTMLElement[] = [];
    if (active) children.push(this.pane(active, state));
    else children.push(emptyPane(this.ctx));
    const below = group.below ? this.store.session(group.below) : undefined;
    if (below) children.push(view.divider, this.pane(below, state, true));
    reconcile(stack, children);
    return root;
  }

  private pane(session: Session, state: TerminalState, below = false): HTMLElement {
    let view = this.panes.get(session.id);
    if (!view) {
      view = { root: el("div"), extras: "" };
      this.panes.set(session.id, view);
    }
    const pane = view.root;
    const chat = this.isChat(session.id);
    const body = chat ? this.chat(session.id).host : this.view(session.id).host;
    if (pane.firstElementChild !== body) {
      if (pane.firstElementChild) pane.firstElementChild.replaceWith(body);
      else pane.append(body);
    }
    pane.className = `pane${below ? " below" : ""}${chat ? " chat" : ""}${session.id === state.focused ? " focus" : ""}`;
    // Status changes update decorations without detaching the terminal host.
    const extras = JSON.stringify([below, chat, session.alive, session.title, session.detail, session.agent]);
    if (view.extras === extras) return pane;
    view.extras = extras;
    while (pane.children.length > 1) pane.lastElementChild!.remove();
    if (!session.alive && !chat) pane.append(endedBar(this.ctx, session));
    if (below) pane.append(belowFoot(this.ctx, session));
    return pane;
  }
}
