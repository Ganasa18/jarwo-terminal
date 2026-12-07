// The pane layout as data, no DOM: where a dragged session lands (an edge of
// a pane splits it, the middle or a tab strip joins its tabs), the sizes of
// the columns and of the lower panes, and the Snap Layouts presets whose
// empty sides wait for a session (Snap Assist). The store applies these to
// its state (app/state/store.ts); the panes draw them (app/layout/panes).
import type { PaneGroup } from "@shared/api/types";

/** Side-by-side columns; more gets too narrow for a terminal. */
export const MAX_COLUMNS = 3;
/** The upper pane's share when a column is split from its buttons. */
export const DEFAULT_SPLIT = 0.55;
/** Narrowest share a column or a pane can be dragged to. */
const MIN_SHARE = 0.15;

export type Edge = "left" | "right" | "bottom" | "center";

/** Where a drop goes: a group's upper pane or its lower one, an edge, and for a tab strip the place among the tabs. */
export interface DropTarget {
  group: number;
  below: boolean;
  edge: Edge;
  /** Into the tab strip at this place (edge "center"). */
  index?: number;
}

const clone = (groups: PaneGroup[]): PaneGroup[] => groups.map((g) => ({ ...g, tabs: [...g.tabs] }));

/** Every session the layout shows or keeps as a tab. */
export function openIds(groups: PaneGroup[]): string[] {
  return groups.flatMap((g) => [...g.tabs, ...(g.below ? [g.below] : [])]);
}

/** Takes a session out of its place. A group left without tabs gets its lower
 *  pane moved up; one left with nothing goes, unless it is the only one. */
export function detach(groups: PaneGroup[], id: string): PaneGroup[] {
  for (const g of groups) {
    const at = g.tabs.indexOf(id);
    if (at >= 0) {
      g.tabs.splice(at, 1);
      if (g.active === id) g.active = g.tabs[Math.min(at, g.tabs.length - 1)] ?? "";
    }
    if (g.below === id) {
      g.below = undefined;
      g.split = undefined;
    }
    if (!g.tabs.length && g.below && !g.slot) {
      g.tabs = [g.below];
      g.active = g.below;
      g.below = undefined;
      g.split = undefined;
    }
  }
  const kept = groups.filter((g) => g.tabs.length || g.slot || g.below);
  return kept.length ? kept : [{ tabs: [], active: "" }];
}

/** The layout after dropping a session there, or null when that drop does nothing or is not possible. */
export function dropSession(groups: PaneGroup[], id: string, to: DropTarget): PaneGroup[] | null {
  const before = groups[to.group];
  if (!before) return null;
  // Its own single pane onto itself: nothing to split.
  const alone = before.tabs.length === 1 && before.tabs[0] === id && !before.below;
  if (alone && to.edge !== "center") return null;
  if (to.below && before.below === id && to.edge === "center") return null;
  const next = clone(groups);
  const target = next[to.group];
  const after = detach(next, id);
  if (!after.includes(target)) return null;
  switch (to.edge) {
    case "center": {
      if (to.below && !target.belowSlot && target.below) {
        // The middle of a lower pane: it joins the tabs above.
        target.tabs.push(id);
      } else if (to.below) {
        target.below = id;
        target.belowSlot = false;
        target.split ??= 0.5;
        return after;
      } else {
        const index = Math.max(0, Math.min(to.index ?? target.tabs.length, target.tabs.length));
        // Dropped after its old place in the same strip: that place is gone now.
        const shift = to.index !== undefined && groups[to.group].tabs.indexOf(id) >= 0 && groups[to.group].tabs.indexOf(id) < to.index ? 1 : 0;
        target.tabs.splice(Math.max(0, index - shift), 0, id);
        target.slot = false;
      }
      target.active = id;
      return after;
    }
    case "bottom": {
      if (to.below || (target.below && !target.belowSlot) || target.slot) return null;
      target.below = id;
      delete target.belowSlot;
      target.split = 0.5;
      return after;
    }
    default: {
      if (after.length >= MAX_COLUMNS) return null;
      const size = target.size ?? 1;
      target.size = size / 2;
      const at = after.indexOf(target) + (to.edge === "right" ? 1 : 0);
      after.splice(at, 0, { tabs: [id], active: id, size: size / 2 });
      return after;
    }
  }
}

/** Split at all: more than one column, or a lower side (a session or one waiting). */
export function isSplit(groups: PaneGroup[]): boolean {
  return groups.length > 1 || groups.some((g) => g.below || g.belowSlot);
}

/** Back to one full pane: every session a tab of it, in reading order; the focused one in front. */
export function mergeAll(groups: PaneGroup[], focused: string): PaneGroup[] {
  const tabs = [...new Set(groups.flatMap((g) => [...g.tabs, ...(g.below ? [g.below] : [])]))];
  return [{ tabs, active: tabs.includes(focused) ? focused : tabs[0] ?? "" }];
}

/** Columns' widths after dragging the border right of column `left` to `share` of the pair's width. */
export function resizeColumns(groups: PaneGroup[], left: number, share: number): PaneGroup[] {
  const a = groups[left];
  const b = groups[left + 1];
  if (!a || !b) return groups;
  const pair = (a.size ?? 1) + (b.size ?? 1);
  const s = clamp(share);
  return groups.map((g, i) => (i === left ? { ...g, size: pair * s } : i === left + 1 ? { ...g, size: pair * (1 - s) } : g));
}

/** Every column the same width (double-click on a border). */
export function evenColumns(groups: PaneGroup[]): PaneGroup[] {
  return groups.map((g) => ({ ...g, size: 1 }));
}

export function clamp(share: number): number {
  return Math.min(1 - MIN_SHARE, Math.max(MIN_SHARE, share));
}

/** Each column's share of the width, in percent (shown while dragging). */
export function percents(groups: PaneGroup[]): number[] {
  const total = groups.reduce((sum, g) => sum + (g.size ?? 1), 0);
  return groups.map((g) => Math.round(((g.size ?? 1) / total) * 100));
}

// ── Snap Layouts ───────────────────────────────────────────────────────────

export type LayoutName = "c2" | "c64" | "c3" | "r2" | "l12" | "g4";
/** A preset: its columns (width, whether split) and its sides in reading order (column, lower). */
export interface Preset {
  cols: { size: number; below: boolean }[];
  zones: [number, boolean][];
}

export const PRESETS: Record<LayoutName, Preset> = {
  c2: { cols: [{ size: 1, below: false }, { size: 1, below: false }], zones: [[0, false], [1, false]] },
  c64: { cols: [{ size: 1.6, below: false }, { size: 1, below: false }], zones: [[0, false], [1, false]] },
  c3: { cols: [{ size: 1, below: false }, { size: 1, below: false }, { size: 1, below: false }], zones: [[0, false], [1, false], [2, false]] },
  r2: { cols: [{ size: 1, below: true }], zones: [[0, false], [0, true]] },
  l12: { cols: [{ size: 1, below: false }, { size: 1, below: true }], zones: [[0, false], [1, false], [1, true]] },
  g4: { cols: [{ size: 1, below: true }, { size: 1, below: true }], zones: [[0, false], [1, false], [0, true], [1, true]] },
};

/** The layout of a preset with the session in the picked side; the other sides wait for a session. */
export function applyPreset(name: LayoutName, zone: number, id: string): PaneGroup[] {
  const preset = PRESETS[name];
  const groups: PaneGroup[] = preset.cols.map((c) => ({ tabs: [], active: "", size: c.size, slot: true, ...(c.below ? { belowSlot: true, split: 0.5 } : {}) }));
  const [col, below] = preset.zones[zone] ?? preset.zones[0];
  const g = groups[col];
  if (below) {
    g.below = id;
    g.belowSlot = false;
  } else {
    g.tabs = [id];
    g.active = id;
    g.slot = false;
  }
  return groups;
}

/** A side waiting for a session gets one. Taken from another side of the
 *  layout, that side waits now (as on Windows, the layout keeps its shape). */
export function fillSlot(groups: PaneGroup[], group: number, below: boolean, id: string): PaneGroup[] {
  const next = clone(groups);
  const target = next[group];
  if (!target || (below ? !target.belowSlot : !target.slot)) return groups;
  for (const g of next) {
    if (g.below === id) g.belowSlot = true;
    else if (g.tabs.length === 1 && g.tabs[0] === id) g.slot = true;
  }
  const after = detach(next, id);
  if (!after.includes(target)) return groups;
  if (below) {
    target.below = id;
    target.belowSlot = false;
  } else {
    target.tabs = [id];
    target.active = id;
    target.slot = false;
  }
  return after;
}

/** A side left empty: a waiting column goes, a waiting lower side folds away.
 *  An empty upper side with a session below: that session moves up. */
export function dropSlot(groups: PaneGroup[], group: number, below: boolean): PaneGroup[] {
  const next = clone(groups);
  const target = next[group];
  if (!target) return groups;
  if (below) {
    target.belowSlot = false;
    target.split = undefined;
  } else {
    target.slot = false;
  }
  if (!target.tabs.length && target.below && !target.belowSlot) {
    target.tabs = [target.below];
    target.active = target.below;
    target.below = undefined;
    target.split = undefined;
  }
  const kept = next.filter((g) => g.tabs.length || g.slot || g.belowSlot || g.below);
  return kept.length ? kept : [{ tabs: [], active: "" }];
}

/** Every waiting side left empty (Esc). */
export function dropSlots(groups: PaneGroup[]): PaneGroup[] {
  let next = groups;
  for (let i = next.length - 1; i >= 0; i--) {
    if (next[i]?.belowSlot) next = dropSlot(next, i, true);
    if (next[i]?.slot) next = dropSlot(next, i, false);
  }
  return next;
}

/** A waiting side's name, for its heading: "kanan atas", "kiri", "bawah"… */
export function sideName(groups: PaneGroup[], group: number, below: boolean): string {
  const cols = groups.length;
  const across = cols === 1 ? "" : cols === 2 ? (group === 0 ? "kiri" : "kanan") : ["kiri", "tengah", "kanan"][group] ?? "";
  const g = groups[group];
  const split = g && (g.below || g.belowSlot);
  const down = split ? (below ? "bawah" : "atas") : "";
  return [across, down].filter(Boolean).join(" ") || "ini";
}
