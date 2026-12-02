// Middle: pane groups side by side. Each has its own tab strip and can show
// a second session below its tabs. Visible terminals and two recent hidden
// tabs keep their renderer; evicted tabs reattach from the backend snapshot.
// Closing a tab only hides it: the session keeps running (sidebar). A
// session that ended shows its last screen with "Lanjutkan". A session can
// be shown as a conversation instead (Chat, chat-view.ts); the CLI is the
// same, and the choice is remembered per session.
import type { ViewTabs } from "./view-tabs";
import type { Output } from "./api";
import { ChatView } from "./chat-view";
import { badge, el, icon, ICONS } from "./dom";
import type { PaneGroup, Session, TerminalState } from "./model";
import type { Requests } from "./requests";
import type { Split, Store } from "./store";
import { themeFromCss, TermView } from "./term-view";

interface GroupView { root: HTMLElement; tabs: HTMLElement; stack: HTMLElement; divider: HTMLElement }
interface PaneView { root: HTMLElement; extras: string }
const HIDDEN_VIEWS = 2;
/** How often the "File N" count asks git again. */
const CHANGES_EVERY = 15_000;

export interface PaneActions {
  /** "File N": the session's changed files in the Kode view. */
  files(session: Session): void;
  /** "Pindah agen": hand the session's work to another CLI. */
  handoff(session: Session): void;
}
const CHAT_KEY = "jarwo.terminal.chat";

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
  private chatIds = new Set<string>();
  private shown = true;
  /** Files git sees changed, per session folder. */
  private changes = new Map<string, number>();
  private asking = new Set<string>();
  /** The views' tabs, after the first group's session tabs (view-tabs.ts). */
  viewTabs: ViewTabs | null = null;

  constructor(private root: HTMLElement, private store: Store, private newSession: (split?: Split) => void, private requests: Requests, private actions: PaneActions) {
    window.setInterval(() => {
      this.changes.clear();
      this.render(this.store.state);
    }, CHANGES_EVERY);
    try {
      this.chatIds = new Set(JSON.parse(localStorage.getItem(CHAT_KEY) ?? "[]"));
    } catch {
      // All sessions in Terminal.
    }
    store.subscribe((state) => this.render(state));
  }

  /** Shown as a conversation: chosen, and the CLI keeps a transcript. */
  private isChat(id: string): boolean {
    const session = this.store.session(id);
    return this.chatIds.has(id) && this.store.agent(session?.agent ?? "")?.transcript === true;
  }

  /** The rail hides Sesi with CSS: connected chat DOM must still stop polling. */
  setVisible(on: boolean): void {
    if (this.shown === on) return;
    this.shown = on;
    if (on) this.render(this.store.state);
    else for (const chat of this.chats.values()) chat.dispose();
  }

  setMode(id: string, chat: boolean): void {
    if (chat) this.chatIds.add(id);
    else this.chatIds.delete(id);
    try {
      localStorage.setItem(CHAT_KEY, JSON.stringify([...this.chatIds]));
    } catch {
      // Only the choice is lost.
    }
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

  /** Live output from Buddy, for the session's terminal if it is open. */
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
    const visible = new Set([...shown].filter((id) => !this.isChat(id)));
    const open = new Set(state.groups.flatMap((g) => [...g.tabs, ...(g.below ? [g.below] : [])]));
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
    const keepChats = new Set(hiddenChats.slice(-HIDDEN_VIEWS));
    for (const [id, chat] of this.chats) {
      if (!open.has(id) || !state.sessions.some((s) => s.id === id) || (hiddenChats.includes(id) && !keepChats.has(id))) {
        chat.destroy();
        this.chats.delete(id);
      }
    }
    // Mounted after they are in the document: xterm measures its box.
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
    // Hidden renderers have bounded retention; the CLI stays owned by Buddy.
    const hidden = [...this.views.keys()].filter((id) => open.has(id) && !visible.has(id));
    const keepHidden = new Set(hidden.slice(-HIDDEN_VIEWS));
    for (const [id, view] of this.views) {
      const session = this.store.session(id);
      if (!open.has(id) || !session || (!visible.has(id) && !keepHidden.has(id))) {
        view.dispose();
        this.views.delete(id);
        if (!shown.has(id)) this.panes.delete(id);
      } else if (session) {
        view.setAlive(session.alive);
      }
    }
    for (const id of this.panes.keys()) {
      if (!shown.has(id) && !this.views.has(id) && !this.chats.has(id)) this.panes.delete(id);
    }
    if (this.shown && (state.focused !== this.focused || (hadFocus && !this.root.contains(document.activeElement)))) {
      this.focused = state.focused;
      this.focusTerminal();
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
      if (session) tabs.append(this.tab(session, id === group.active));
    }
    if (index === 0 && this.viewTabs) tabs.append(...this.viewTabs.tabs(""));
    const plus = el("button", "tab plus", "+");
    plus.type = "button";
    plus.title = "Sesi baru (Ctrl T)";
    plus.addEventListener("click", () => this.newSession());
    tabs.append(plus, this.splitButtons(group));
    const active = this.store.session(group.active);
    if (active && this.store.agent(active.agent)?.transcript) tabs.lastElementChild!.prepend(this.modeSwitch(active.id));
    if (active) tabs.lastElementChild!.before(this.sessionActions(active));

    const children: HTMLElement[] = [];
    if (active) children.push(this.pane(active, state));
    else children.push(this.empty());
    const below = group.below ? this.store.session(group.below) : undefined;
    if (below) children.push(view.divider, this.pane(below, state, true));
    reconcile(stack, children);
    return root;
  }

  /** "File N" (opens Kode) and "Pindah agen", for the session on top. */
  private sessionActions(session: Session): HTMLElement {
    const box = el("span", "pane-acts");
    const count = this.changedCount(session.cwd);
    if (count) {
      const files = el("button", "pane-chip");
      files.type = "button";
      files.title = "File yang berubah — buka di Kode";
      files.append(el("span", "", "‹› File"), el("b", "", String(count)));
      files.addEventListener("click", () => this.actions.files(session));
      box.append(files);
    }
    if (session.alive && this.store.agent(session.agent)?.transcript) {
      const ho = el("button", "pane-chip ghost", "⇄ Pindah agen");
      ho.type = "button";
      ho.title = "Lanjutkan di agen lain (Ctrl+Shift+H)";
      ho.addEventListener("click", () => this.actions.handoff(session));
      box.append(ho);
    }
    return box;
  }

  private changedCount(cwd: string): number {
    const known = this.changes.get(cwd);
    if (known !== undefined || this.asking.has(cwd)) return known ?? 0;
    this.asking.add(cwd);
    void this.store.backend.git(cwd).then(
      (g) => g.changes.length,
      () => 0,
    ).then((n) => {
      this.asking.delete(cwd);
      this.changes.set(cwd, n);
      if (n) this.render(this.store.state);
    });
    return 0;
  }

  /** Terminal | Chat for the session on top of this pane (Koma). */
  private modeSwitch(id: string): HTMLElement {
    const seg = el("span", "seg");
    const chat = this.isChat(id);
    for (const [label, on, value] of [["Terminal", !chat, false], ["Chat", chat, true]] as const) {
      const b = el("button", on ? "on" : "", label);
      b.type = "button";
      b.setAttribute("aria-pressed", String(on));
      b.title = value ? "Percakapan dari transkrip CLI — CLI yang sama tetap jalan" : "Layar CLI apa adanya";
      if (!on) b.addEventListener("click", () => this.setMode(id, value));
      seg.append(b);
    }
    return seg;
  }

  /** Split this pane: the new session goes beside it or under it. */
  private splitButtons(group: PaneGroup): HTMLElement {
    const box = el("span", "splits");
    const button = (split: Split, d: string, title: string) => {
      const b = el("button", "sp-btn");
      b.type = "button";
      b.disabled = !this.store.canSplit(split, group);
      b.title = b.disabled ? (split === "right" ? "Paling banyak 3 pane berdampingan" : "Pane ini sudah dibagi ke bawah") : title;
      b.append(icon(d));
      b.addEventListener("click", () => {
        if (group.active) this.store.focus(group.active);
        this.newSession(split);
      });
      box.append(b);
    };
    button("right", ICONS.splitRight, "Bagi ke kanan (Alt+Shift+=)");
    button("down", ICONS.splitDown, "Bagi ke bawah (Alt+Shift+-)");
    return box;
  }

  private tab(session: Session, on: boolean): HTMLElement {
    const t = el("div", `tab${on ? " on" : ""}`);
    t.title = `${session.title} · ${session.workspace}`;
    const close = el("button", "x", "✕");
    close.type = "button";
    close.title = session.alive ? "Tutup tab — sesi tetap jalan (lihat sidebar)" : "Tutup tab";
    close.addEventListener("click", (e) => {
      e.stopPropagation();
      this.store.closeTab(session.id);
    });
    t.append(badge(this.store.agent(session.agent), true), el("span", "l", session.title), close);
    t.addEventListener("click", () => {
      this.store.focus(session.id);
      this.focusTerminal();
    });
    return t;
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
    if (!session.alive && !chat) pane.append(this.ended(session));
    if (below) {
      // The lower pane has no tab strip: its name and ✕ sit underneath.
      const agent = this.store.agent(session.agent);
      const foot = el("div", "termfoot");
      const close = el("button", "x", "✕");
      close.type = "button";
      close.title = "Tutup pane bawah";
      close.addEventListener("click", () => this.store.closeTab(session.id));
      foot.append(badge(agent, true), el("span", "", session.title), el("span", "hl", session.detail), close);
      pane.append(foot);
    }
    return pane;
  }

  /** Over a session that has ended: resume it in the same CLI, or remove it. */
  private ended(session: Session): HTMLElement {
    const bar = el("div", "ended-bar");
    const resume = el("button", "btn pri", "Lanjutkan");
    resume.type = "button";
    resume.title = "Buka lagi di CLI yang sama, dengan percakapan sebelumnya (resume)";
    resume.addEventListener("click", () => {
      const { cols, rows } = this.size();
      resume.disabled = true;
      void this.store.backend.resume(session.id, cols, rows).then(
        (s) => this.store.upsert(s),
        (e) => {
          resume.disabled = false;
          bar.querySelector(".err")?.remove();
          bar.append(el("span", "err", String(e)));
        },
      );
    });
    const forget = el("button", "btn ghost", "Hapus");
    forget.type = "button";
    forget.addEventListener("click", () => void this.store.backend.forget(session.id).then(() => this.store.removed(session.id)));
    bar.append(el("span", "", `${session.detail} · ${session.title}`), resume, forget);
    return bar;
  }

  private empty(): HTMLElement {
    const box = el("div", "pane empty");
    const b = el("button", "btn");
    b.type = "button";
    b.append(icon(ICONS.plus), el("span", "", "Sesi baru"));
    b.addEventListener("click", () => this.newSession());
    box.append(el("p", "", "Tidak ada tab di sini."), b);
    return box;
  }
}
