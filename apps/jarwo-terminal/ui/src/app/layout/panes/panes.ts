// Middle: pane groups side by side. Each has its own tab strip and can show
// a second session below its tabs. Visible terminals and two recent hidden
// tabs keep their renderer; evicted tabs reattach from the backend snapshot.
// Closing a tab only hides it: the session keeps running (sidebar). A
// session that ended shows its last screen with "Lanjutkan". A session can
// be shown as a conversation instead (Chat); the CLI is the same, and the
// choice is remembered per session (app/hooks/use-chat-modes.ts).
//
// Sessions are dragged to split (parts/drag.ts, like Windows Snap), borders
// resize (parts/resize.ts), and Snap Layouts leave sides waiting for a
// session (parts/snap-layouts.ts).
//
// Files dropped on a terminal (from Explorer, or Kode's tree as "@path") are
// pasted into its CLI's input as their paths (domains/session/hooks/use-attach.ts).
//
// A folder's Git pane is a tab too ("git:<folder>"): it splits and drags the
// same way, and reads git only while it is on screen.
//
// This class keeps the renderers; the tab strip and the pane decorations are parts/.
import { imagePasteKey, useAttach, type Output, type Requests } from "@domains/session";
import { ChatView } from "@domains/session/components/chat";
import { themeFromCss, TermView } from "@domains/session/components/terminal";
import { gitTabFolder, isGitTab, samePath } from "@domains/workspace";
import { GitPane, ParentGitPane } from "@domains/workspace/components/git-pane";
import type { PaneGroup, Session, TerminalState } from "@shared/api/types";
import { el, reconcile } from "@shared/helpers/dom";
import { dragsFiles } from "@shared/helpers/file-drag";
import { toast } from "@shared/ui/organisms/toast/toast";
import { useChangedFiles } from "../../hooks/use-changed-files";
import { useChatModes } from "../../hooks/use-chat-modes";
import type { Split, Store } from "../../state/store";
import { isViewTab } from "../../state/view-id";
import type { ViewTabs } from "../view-tabs/view-tabs";
import type { PaneActions, PanesCtx } from "./parts/context";
import { sessionDrag } from "./parts/drag";
import { belowFoot, emptyPane, endedBar, gitFoot } from "./parts/pane-overlays";
import { columnGrip, rowGrip, setColumnWidths } from "./parts/resize";
import { assistPane, layoutHover } from "./parts/snap-layouts";
import { PaneTabStrip, type TabItem } from "./parts/tab-motion";
import { gitTab, moreButton, plusTab, sessionTab } from "./parts/tab-strip";

export type { PaneActions } from "./parts/context";

interface GroupView { root: HTMLElement; tabs: PaneTabStrip; stack: HTMLElement; divider: HTMLElement; active: string }
interface PaneView { root: HTMLElement; extras: string }
const HIDDEN_VIEWS = 2;

export class Panes {
  private views = new Map<string, TermView>();
  private panes = new Map<string, PaneView>();
  private groups: GroupView[] = [];
  private focused = "";
  private chats = new Map<string, ChatView>();
  private gits = new Map<string, { pane: GitPane | ParentGitPane; root: HTMLElement }>();
  private attach;
  private shown = true;
  private changed;
  private modes;
  private ctx: PanesCtx;
  /** The views' tabs, after the first group's session tabs (app/layout/view-tabs/view-tabs.ts). */
  viewTabs: ViewTabs | null = null;

  constructor(private root: HTMLElement, private store: Store, newSession: (split?: Split) => void, private requests: Requests, actions: PaneActions) {
    this.changed = useChangedFiles(store.backend, { known: () => this.render(this.store.state), expired: () => this.render(this.store.state) });
    this.modes = useChatModes();
    this.attach = useAttach(store.backend, toast);
    this.ctx = {
      store, actions, newSession,
      focusTerminal: () => this.focusTerminal(),
      isChat: (id) => this.isChat(id),
      setMode: (id, chat) => this.setMode(id, chat),
      changedCount: (cwd) => this.changed.count(cwd),
      size: () => this.size(),
      attachFiles: (session) => void this.attach.pick(session.cwd).then((paths) => this.give(session.id, { paths, mentions: [] })),
    };
    store.subscribe((state) => this.render(state));
    sessionDrag(store, root, () => this.focusTerminal());
    layoutHover((id, name, zone) => {
      store.applyLayout(name, zone, id);
      this.focusTerminal();
    }, (id) => store.session(id)?.title ?? this.viewTabs?.title(id) ?? "");
    // Esc with sides waiting (not typed into a terminal): they fold away.
    window.addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || !this.shown || !store.hasSlots() || document.querySelector(".modal")) return;
      const at = document.activeElement;
      if (at && at !== document.body && !at.closest(".assist")) return;
      store.leaveSlot();
    });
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
    else {
      for (const chat of this.chats.values()) chat.dispose();
      for (const git of this.gits.values()) git.pane.stop();
      this.viewTabs?.sync(new Set(), []);
    }
  }

  setMode(id: string, chat: boolean): void {
    this.modes.set(id, chat);
    const pane = this.panes.get(id);
    if (pane) pane.extras = "";
    this.store.focus(id);
    this.focusTerminal();
  }

  /** Files for a session: to its chat box when it shows as chat, else into its CLI's input. */
  private give(id: string, got: { paths: string[]; mentions: string[] }): void {
    if (!got.paths.length && !got.mentions.length) return;
    if (this.isChat(id) && !got.mentions.length) return this.chats.get(id)?.addFiles(got.paths);
    this.views.get(id)?.paste(this.attach.asText(got));
  }

  /** A terminal pane takes files dropped on it. */
  private acceptDrops(pane: HTMLElement, id: string): void {
    pane.addEventListener("dragover", (e) => {
      if (this.isChat(id) || !dragsFiles(e.dataTransfer)) return;
      e.preventDefault();
      e.dataTransfer!.dropEffect = "copy";
      pane.classList.add("drop-on");
    });
    pane.addEventListener("dragleave", (e) => {
      if (!pane.contains(e.relatedTarget as Node)) pane.classList.remove("drop-on");
    });
    pane.addEventListener("drop", (e) => {
      pane.classList.remove("drop-on");
      if (this.isChat(id) || !dragsFiles(e.dataTransfer)) return;
      e.preventDefault();
      void this.attach.fromDrop(e.dataTransfer).then((got) => this.give(id, got));
    });
  }

  private chat(id: string): ChatView {
    let chat = this.chats.get(id);
    if (!chat) {
      chat = new ChatView(id, this.store, this.requests, () => this.setMode(id, false), undefined, {
        header: true,
        edits: (paths) => this.ctx.actions.edits?.(id, paths),
        openCard: (card) => this.ctx.actions.openCard?.(card),
      });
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
    if (isGitTab(id) || isViewTab(id)) return;
    if (this.isChat(id)) this.chats.get(id)?.focus();
    else this.views.get(id)?.focus();
  }

  /** Live output from the backend, for the session's terminal if it is open. */
  output(o: Output): void {
    this.views.get(o.id)?.feed(o);
  }

  /** The focused terminal's size, for a session started from here. */
  size(): { cols: number; rows: number } {
    return this.views.get(this.store.focused()?.id ?? "")?.size() ?? { cols: 120, rows: 30 };
  }

  private view(id: string, className = ""): TermView {
    let view = this.views.get(id);
    if (!view) {
      view = new TermView(id, this.store.backend, className, () => imagePasteKey(this.store.agent(this.store.session(id)?.agent ?? "")));
      view.host.addEventListener("mousedown", () => this.store.state.focused !== id && this.store.focus(id));
      this.views.set(id, view);
    }
    return view;
  }

  private render(state: TerminalState): void {
    const hadFocus = this.root.contains(document.activeElement);
    const groups = state.groups.map((g, i) => this.group(g, state, i));
    reconcile(this.root, groups);
    setColumnWidths(this.root, state.groups.map((g) => g.size ?? 1));
    for (const { tabs } of this.groups.splice(groups.length)) tabs.dispose();
    this.groups.forEach(({ tabs }) => tabs.layout());
    const shown = new Set(state.groups.flatMap((g) => [g.active, ...(g.below ? [g.below] : [])]));
    const open = new Set(state.groups.flatMap((g) => [...g.tabs, ...(g.below ? [g.below] : [])]));
    this.keepChats(state, shown, open);
    this.keepTerminals(state, shown, open);
    this.keepGits(shown, open);
    if (this.shown) this.viewTabs?.sync(shown, [...shown].filter((id) => this.isChat(id)));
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

  /** Git panes on screen read git; hidden ones wait; closed ones go. */
  private keepGits(shown: Set<string>, open: Set<string>): void {
    for (const [id, git] of [...this.gits]) {
      if (!open.has(id)) {
        git.pane.destroy();
        this.gits.delete(id);
      } else if (this.shown && shown.has(id)) git.pane.start();
      else git.pane.stop();
    }
  }

  private git(id: string, state: TerminalState, below: boolean): HTMLElement {
    let git = this.gits.get(id);
    if (!git) {
      const folder = gitTabFolder(id);
      // A parent folder of repos: "Semua" and each repo's own pane.
      const parent = this.store.state.workspaces.find((w) => w.repos?.length && samePath(w.path, folder));
      const pane = parent ? new ParentGitPane(this.store, folder, parent.name, parent.repos!, toast) : new GitPane(this.store, folder, toast);
      const root = el("div");
      root.append(pane.host);
      root.addEventListener("mousedown", () => this.store.state.focused !== id && this.store.focus(id));
      git = { pane, root };
      this.gits.set(id, git);
    }
    git.root.className = `pane git${below ? " below" : ""}${id === state.focused ? " focus" : ""}`;
    // Below another pane it has no tab strip: its name line sits underneath (drag, ✕).
    const foot = git.root.querySelector(":scope > .termfoot");
    if (below && !foot) git.root.append(gitFoot(this.ctx, id));
    else if (!below) foot?.remove();
    return git.root;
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
      const tabs = new PaneTabStrip(plusTab(this.ctx), moreButton(this.ctx, index));
      const stack = el("div", "stack");
      root.append(tabs.root, stack);
      view = { root, tabs, stack, divider: el("div", "hsplit"), active: group.active };
      this.groups[index] = view;
    }
    const { root, tabs, stack } = view;
    const items: TabItem[] = [];
    for (const id of group.tabs) {
      const session = this.store.session(id);
      if (session) items.push(sessionTab(this.ctx, session));
      else if (isGitTab(id)) items.push(gitTab(this.ctx, id));
      else {
        const page = this.viewTabs?.tab(id);
        if (page) items.push(page);
      }
    }
    tabs.update(items, group.active);
    const active = this.store.session(group.active);
    root.querySelector(":scope > .vgrip")?.remove();
    if (index < state.groups.length - 1) root.append(columnGrip(this.store, this.root, index));

    const children: HTMLElement[] = [];
    if (group.slot) children.push(assistPane(this.ctx, index, false));
    else if (active) children.push(this.pane(active, state));
    else if (isGitTab(group.active)) children.push(this.git(group.active, state, false));
    else children.push(this.viewTabs?.pane(group.active, false, state.focused === group.active) ?? emptyPane(this.ctx));
    const below = group.below ? this.store.session(group.below) : undefined;
    const gitBelow = group.below && isGitTab(group.below) ? group.below : "";
    const pageBelow = group.below && this.viewTabs?.pane(group.below, true, state.focused === group.below);
    if (below || gitBelow || pageBelow || group.belowSlot) {
      const share = group.split ?? 0.5;
      children[0].style.flex = `${share} 1 0`;
      const lower = below ? this.pane(below, state, true) : gitBelow ? this.git(gitBelow, state, true) : pageBelow || assistPane(this.ctx, index, true);
      lower.style.flex = `${1 - share} 1 0`;
      rowGrip(this.store, view.divider, index);
      children.push(view.divider, lower);
    } else {
      children[0].style.flex = "";
    }
    reconcile(stack, children);
    if (view.active !== group.active) tabs.fade(children[0]);
    view.active = group.active;
    return root;
  }

  private pane(session: Session, state: TerminalState, below = false): HTMLElement {
    let view = this.panes.get(session.id);
    if (!view) {
      view = { root: el("div"), extras: "" };
      view.root.addEventListener("mousedown", () => {
        if (this.store.state.focused !== session.id) this.store.focus(session.id);
      });
      this.panes.set(session.id, view);
      this.acceptDrops(view.root, session.id);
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
    if (!session.alive) pane.append(endedBar(this.ctx, session));
    if (below) pane.append(belowFoot(this.ctx, session));
    return pane;
  }
}
