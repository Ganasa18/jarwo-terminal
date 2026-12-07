// The window's state and who redraws when it changes. One store, plain
// listeners: the views are few and each redraws its own part. Sessions come
// from Buddy (backend events); the tab/split layout is the window's own and
// is remembered per PC.
import type { Backend } from "../backend";
import type { AgentProfile, PaneGroup, Session, TerminalState } from "@shared/api/types";

export type Split = "right" | "down";
/** Side-by-side panes; more gets too narrow for a terminal. */
const MAX_COLUMNS = 3;
const LAYOUT_KEY = "jarwo.terminal.layout";

type Listener = (state: TerminalState) => void;

export class Store {
  private listeners: Listener[] = [];

  constructor(public state: TerminalState, readonly backend: Backend) {}

  subscribe(listener: Listener): void {
    this.listeners.push(listener);
    listener(this.state);
  }

  update(change: (state: TerminalState) => void): void {
    change(this.state);
    this.saveLayout();
    for (const listener of this.listeners) listener(this.state);
  }

  session(id: string): Session | undefined {
    return this.state.sessions.find((s) => s.id === id);
  }

  agent(id: string): AgentProfile | undefined {
    return this.state.agents.find((a) => a.id === id) ?? sshProfile(id);
  }

  focused(): Session | undefined {
    return this.session(this.state.focused);
  }

  /** The group a session's tab lives in (or shows it below the tabs). */
  groupOf(id: string): PaneGroup | undefined {
    return this.state.groups.find((g) => g.tabs.includes(id) || g.below === id);
  }

  /** A session from Buddy, new or changed. */
  upsert(session: Session): void {
    this.update((state) => {
      const at = state.sessions.findIndex((s) => s.id === session.id);
      if (at >= 0) state.sessions[at] = { ...state.sessions[at], ...session };
      else state.sessions.unshift(session);
    });
  }

  removed(id: string): void {
    this.update((state) => {
      state.sessions = state.sessions.filter((s) => s.id !== id);
    });
    this.closeTab(id);
  }

  /** Brings a session forward: its tab active (opened as a tab in the
   *  focused pane when it is not open yet), and it gets the focus. */
  focus(id: string): void {
    this.update((state) => {
      const group = this.groupOf(id);
      if (group?.tabs.includes(id)) group.active = id;
      else if (!group) {
        const target = this.groupOf(state.focused) ?? state.groups[0];
        target.tabs.push(id);
        target.active = id;
      }
      state.focused = id;
    });
  }

  /** Whether the focused pane can still be split that way. */
  canSplit(split: Split, group = this.groupOf(this.state.focused)): boolean {
    if (!group) return false;
    return split === "right" ? this.state.groups.length < MAX_COLUMNS : !group.below;
  }

  /** A new session: a tab in the focused pane, or a new pane beside or
   *  under it when the owner split. */
  place(session: Session, split?: Split, from = this.groupOf(this.state.focused)): void {
    this.update((state) => {
      if (!state.sessions.some((s) => s.id === session.id)) state.sessions.unshift(session);
      const group = from ?? state.groups[0];
      const id = session.id;
      if (this.groupOf(id)) {
        state.focused = id;
        return;
      }
      if (split === "right" && this.canSplit("right", group)) {
        state.groups.splice(state.groups.indexOf(group) + 1, 0, { tabs: [id], active: id });
      } else if (split === "down" && this.canSplit("down", group)) {
        group.below = id;
      } else {
        group.tabs.push(id);
        group.active = id;
      }
      state.focused = id;
    });
  }

  /** Takes a tab or the pane below away; a pane left empty goes away. */
  closeTab(id: string): void {
    this.update((state) => {
      for (const group of state.groups) {
        const at = group.tabs.indexOf(id);
        if (at >= 0) {
          group.tabs.splice(at, 1);
          if (group.active === id) group.active = group.tabs[Math.max(0, at - 1)] ?? "";
        }
        if (group.below === id) group.below = undefined;
        // Only the lower pane left: it moves up into the tabs.
        if (!group.tabs.length && group.below) {
          group.tabs = [group.below];
          group.active = group.below;
          group.below = undefined;
        }
      }
      if (state.groups.length > 1) state.groups = state.groups.filter((g) => g.tabs.length);
      if (state.focused === id) state.focused = state.groups.find((g) => g.active)?.active ?? "";
    });
  }

  /** The layout saved last time, kept to the sessions that still exist. */
  restoreLayout(): void {
    let saved: { groups?: PaneGroup[]; focused?: string } = {};
    try {
      saved = JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? "{}");
    } catch {
      // A fresh layout below.
    }
    const known = new Set(this.state.sessions.map((s) => s.id));
    const groups: PaneGroup[] = (saved.groups ?? [])
      .map((g) => ({ tabs: g.tabs.filter((t) => known.has(t)), active: g.active, below: g.below && known.has(g.below) ? g.below : undefined }))
      .map((g) => ({ ...g, active: g.tabs.includes(g.active) ? g.active : g.tabs[0] ?? "" }))
      .filter((g) => g.tabs.length)
      .slice(0, MAX_COLUMNS);
    if (!groups.length) {
      // First time: the running sessions as tabs.
      const running = this.state.sessions.filter((s) => s.alive).slice(0, 6).map((s) => s.id);
      groups.push({ tabs: running, active: running[0] ?? "" });
    }
    this.state.groups = groups;
    this.state.focused = saved.focused && known.has(saved.focused) ? saved.focused : groups[0].active;
  }

  private saveLayout(): void {
    if (this.state.sample) return;
    try {
      localStorage.setItem(LAYOUT_KEY, JSON.stringify({ groups: this.state.groups, focused: this.state.focused }));
    } catch {
      // Only the layout is lost.
    }
  }
}

/** A session on a tailnet machine (domains/remote/tailnet.rs): not a CLI found here. */
function sshProfile(id: string): AgentProfile | undefined {
  if (!id.startsWith("ssh:")) return undefined;
  const target = id.slice(4);
  return { id, name: `SSH ${target}`, short: "SH", color: "#4b7bec", kind: "generic", command: `tailscale ssh ${target}`, version: "", runtime: "Tailscale SSH", nvm: false, login: { state: "ok", label: "Tailscale SSH" }, transcript: false, enabled: true, found: true, shell: true };
}
