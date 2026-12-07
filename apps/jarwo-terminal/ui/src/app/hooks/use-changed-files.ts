// How many files git sees changed in a session's folder ("File N" on its
// tab strip): asked once per folder, forgotten every 15 s so it is asked again.
import type { Backend } from "@app/backend";

/** How often the count asks git again. */
const EVERY = 15_000;

export function useChangedFiles(backend: Backend, events: { known(): void; expired(): void }) {
  const counts = new Map<string, number>();
  const asking = new Set<string>();
  window.setInterval(() => {
    counts.clear();
    events.expired();
  }, EVERY);
  return {
    /** The count if known (0 until git answers; `known` fires when a folder has changes). */
    count(cwd: string): number {
      const known = counts.get(cwd);
      if (known !== undefined || asking.has(cwd)) return known ?? 0;
      asking.add(cwd);
      void backend.git(cwd).then((g) => g.changes.length, () => 0).then((n) => {
        asking.delete(cwd);
        counts.set(cwd, n);
        if (n) events.known();
      });
      return 0;
    },
  };
}
