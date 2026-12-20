// The window's state and who redraws when it changes. One store, plain
// listeners: the views are few and each redraws its own part. Sessions come
// from Buddy (backend events); the tab/split layout is the window's own and
// is remembered per PC.
import { gitTabId, isGitTab } from "@domains/workspace";
import type { Backend } from "../backend";
import type { AgentProfile, PaneGroup, Session, TerminalState } from "@shared/api/types";
import { applyPreset, DEFAULT_SPLIT, detach, dropSession, dropSlot, dropSlots, evenColumns, fillSlot, isSplit, MAX_COLUMNS, mergeAll, resizeColumns, type DropTarget, type LayoutName } from "./layout";
import { isViewTab } from "./view-id";

export type Split = "right" | "down";
const LAYOUT_KEY = "jarwo.terminal.layout";

type Listener = (state: TerminalState) => void;

export class Store {
  private listeners: Listener[] = [];
  private lastSession = "";
  /** A waiting side's "Sesi baru di sini": the next new session fills it. */
  private slotTarget: { group: PaneGroup; below: boolean } | null = null;

  constructor(public state: TerminalState, readonly backend: Backend) {}

  subscribe(listener: Listener): void {
    this.listeners.push(listener);
    listener(this.state);
  }

  update(change: (state: TerminalState) => void): void {
    if (this.session(this.state.focused)) this.lastSession = this.state.focused;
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
    const id = this.state.focused;
    if (!isViewTab(id)) return this.session(id);
    const nearby = this.state.groups.flatMap((g) => [g.active, g.below ?? "", ...g.tabs]);
    return this.session(this.lastSession) ?? nearby.map((tab) => this.session(tab)).find((session) => !!session);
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
        const target = this.groupOf(state.focused) ?? state.groups.find((g) => !g.slot) ?? state.groups[0] ?? { tabs: [], active: "" };
        if (!state.groups.includes(target)) state.groups.push(target);
        target.tabs.push(id);
        target.active = id;
        target.slot = false;
      }
      state.focused = id;
    });
  }

  /** Whether the focused pane can still be split that way. */
  canSplit(split: Split, group = this.groupOf(this.state.focused)): boolean {
    if (!group) return false;
    return split === "right" ? this.state.groups.length < MAX_COLUMNS : !group.below && !group.belowSlot;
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
      const slot = this.slotTarget;
      this.slotTarget = null;
      const at = slot ? state.groups.indexOf(slot.group) : -1;
      if (slot && at >= 0 && (slot.below ? slot.group.belowSlot : slot.group.slot)) {
        state.groups = fillSlot(state.groups, at, slot.below, id);
      } else if (split === "right" && this.canSplit("right", group)) {
        state.groups.splice(state.groups.indexOf(group) + 1, 0, { tabs: [id], active: id });
      } else if (split === "down" && this.canSplit("down", group)) {
        group.below = id;
        group.split = DEFAULT_SPLIT;
      } else {
        group.tabs.push(id);
        group.active = id;
      }
      state.focused = id;
    });
  }

  /** A folder's Git pane: beside the focused pane when there is room, else a tab
   *  in it; brought forward when it is open already. */
  openGit(folder: string): void {
    const id = gitTabId(folder);
    if (this.groupOf(id)) return this.focus(id);
    this.update((state) => {
      const group = this.groupOf(state.focused) ?? state.groups[0];
      if (!group) state.groups = [{ tabs: [id], active: id }];
      else if (this.canSplit("right", group)) state.groups.splice(state.groups.indexOf(group) + 1, 0, { tabs: [id], active: id });
      else {
        group.tabs.push(id);
        group.active = id;
      }
      state.focused = id;
    });
  }

  /** Takes a tab or the pane below away; a pane left empty goes away. */
  closeTab(id: string): void {
    this.update((state) => {
      state.groups = detach(state.groups, id);
      if (state.focused === id) state.focused = state.groups.find((g) => g.active)?.active ?? "";
    });
  }

  /** A session dragged onto a pane's edge, its middle or a tab strip (app/state/layout.ts). */
  canDrop(id: string, to: DropTarget): boolean {
    return dropSession(this.state.groups, id, to) !== null;
  }

  drop(id: string, to: DropTarget): void {
    const next = dropSession(this.state.groups, id, to);
    if (!next) return;
    this.update((state) => {
      state.groups = next;
      if (!state.sessions.some((s) => s.id === id) && !isGitTab(id) && !isViewTab(id)) return;
      state.focused = id;
    });
  }

  /** The border right of column `left` dragged to `share` of the pair's width; null = all even. */
  resize(left: number | null, share = 0.5): void {
    this.update((state) => {
      state.groups = left === null ? evenColumns(state.groups) : resizeColumns(state.groups, left, share);
    });
  }

  /** The upper pane's share of a split column. */
  setSplit(group: number, share: number): void {
    this.update((state) => {
      const g = state.groups[group];
      if (g) g.split = share;
    });
  }

  /** Snap Layouts: the session goes to the picked side, the others wait (Snap Assist). */
  applyLayout(name: LayoutName, zone: number, id: string): void {
    this.slotTarget = null;
    this.update((state) => {
      state.groups = applyPreset(name, zone, id);
      state.focused = id;
    });
  }

  /** Snap Assist: a session picked for a waiting side. */
  fillSlot(group: number, below: boolean, id: string): void {
    this.update((state) => {
      state.groups = fillSlot(state.groups, group, below, id);
      state.focused = id;
    });
  }

  /** "Sesi baru di sini": the next new session goes to that side. */
  targetSlot(group: number, below: boolean): void {
    const g = this.state.groups[group];
    this.slotTarget = g ? { group: g, below } : null;
  }

  /** "Biarkan kosong", or every waiting side (no group given: Esc). */
  leaveSlot(group?: number, below = false): void {
    this.slotTarget = null;
    this.update((state) => {
      state.groups = group === undefined ? dropSlots(state.groups) : dropSlot(state.groups, group, below);
      if (!this.groupOf(state.focused)) state.focused = state.groups.find((g) => g.active)?.active ?? "";
    });
  }

  /** "Satukan": one full pane again, every session a tab of it. */
  unsplit(): void {
    if (!isSplit(this.state.groups)) return;
    this.slotTarget = null;
    this.update((state) => {
      state.groups = mergeAll(state.groups, state.focused);
      state.focused = state.groups[0].active;
    });
  }

  isSplit(): boolean {
    return isSplit(this.state.groups);
  }

  hasSlots(): boolean {
    return this.state.groups.some((g) => g.slot || g.belowSlot);
  }

  /** The layout saved last time, kept to the sessions that still exist. */
  restoreLayout(): void {
    let saved: { groups?: PaneGroup[]; focused?: string } = {};
    try {
      saved = JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? "{}");
    } catch {
      // A fresh layout below.
    }
    const ids = new Set(this.state.sessions.map((s) => s.id));
    const known = { has: (id: string) => ids.has(id) || isGitTab(id) || isViewTab(id) };
    const groups: PaneGroup[] = (saved.groups ?? [])
      .map((g) => ({ tabs: g.tabs.filter((t) => known.has(t)), active: g.active, below: g.below && known.has(g.below) ? g.below : undefined, size: g.size, split: g.split }))
      .map((g) => ({ ...g, active: g.tabs.includes(g.active) ? g.active : g.tabs[0] ?? "" }))
      .map((g) => (g.tabs.length ? g : g.below ? { ...g, tabs: [g.below], active: g.below, below: undefined, split: undefined } : g))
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
