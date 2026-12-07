// The worktrees of each workspace, kept fresh: every 20 s, every 2 s while a
// setup command runs, and at once when one is made, merged or thrown away
// (the "jarwo-worktrees" window event). No DOM.
import type { Worktree } from "@shared/api/types";

export const WORKTREES_CHANGED = "jarwo-worktrees";

/** Tell every list a worktree was made, merged or removed. */
export function worktreesChanged(): void {
  window.dispatchEvent(new CustomEvent(WORKTREES_CHANGED));
}

export function useWorktrees(backend: { worktreeList(root: string): Promise<Worktree[]> }, roots: () => string[], changed: () => void) {
  const cache = new Map<string, Worktree[]>();
  let timer = 0;

  async function refresh(): Promise<void> {
    window.clearTimeout(timer);
    let moved = false;
    for (const root of roots()) {
      const list = await backend.worktreeList(root).catch(() => [] as Worktree[]);
      if (JSON.stringify(list) !== JSON.stringify(cache.get(root) ?? [])) {
        cache.set(root, list);
        moved = true;
      }
    }
    if (moved) changed();
    const setting = [...cache.values()].some((list) => list.some((w) => w.setup === "running"));
    timer = window.setTimeout(() => void refresh(), setting ? 2000 : 20_000);
  }

  window.addEventListener(WORKTREES_CHANGED, () => void refresh());
  void refresh();
  return {
    of: (root: string): Worktree[] => cache.get(root) ?? [],
    refresh,
  };
}
