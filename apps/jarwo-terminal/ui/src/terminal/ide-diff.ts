// What changed in a file since its last commit, line by line (Myers' diff):
// the Kode view marks those lines in the gutter (added / changed / removed
// here) so the agent's work is visible at a glance. Big rewrites give up
// rather than freeze the window.

export interface Hunk {
  /** First line in the current text (1-based) and how many lines there. */
  start: number;
  count: number;
  /** Lines of the committed text this replaces. */
  removed: number;
  kind: "added" | "changed" | "removed";
}

const MAX_EDITS = 4000;

/** Hunks turning `before` into `after`, or null when too different to tell. */
export function lineDiff(before: string, after: string): Hunk[] | null {
  const a = before.split("\n");
  const b = after.split("\n");
  const n = a.length;
  const m = b.length;
  const max = n + m;
  const v = new Int32Array(2 * max + 2);
  const trace: Int32Array[] = [];
  let found = false;
  for (let d = 0; d <= Math.min(max, MAX_EDITS); d++) {
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[max + k - 1] < v[max + k + 1]) ? v[max + k + 1] : v[max + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      v[max + k] = x;
      if (x >= n && y >= m) {
        found = true;
        break;
      }
    }
    if (found) break;
  }
  if (!found) return null;
  // Walk back: which lines of `b` are new, which of `a` are gone.
  const added = new Set<number>();
  const gone: number[] = [];
  let x = n;
  let y = m;
  for (let d = trace.length - 1; d > 0; d--) {
    const vv = trace[d];
    const k = x - y;
    const prevK = k === -d || (k !== d && vv[max + k - 1] < vv[max + k + 1]) ? k + 1 : k - 1;
    const px = vv[max + prevK];
    const py = px - prevK;
    while (x > px && y > py) {
      x--;
      y--;
    }
    if (x === px) added.add(y - 1);
    else gone.push(y);
    x = px;
    y = py;
  }
  // Group into hunks over `b`.
  const hunks: Hunk[] = [];
  const removedAt = new Map<number, number>();
  for (const at of gone) removedAt.set(at, (removedAt.get(at) ?? 0) + 1);
  let i = 0;
  while (i < m) {
    if (!added.has(i)) {
      i++;
      continue;
    }
    const start = i;
    let removed = removedAt.get(i) ?? 0;
    removedAt.delete(i);
    while (added.has(i)) {
      i++;
      removed += removedAt.get(i) ?? 0;
      if (added.has(i)) removedAt.delete(i);
    }
    hunks.push({ start: start + 1, count: i - start, removed, kind: removed ? "changed" : "added" });
  }
  for (const [at, count] of removedAt) hunks.push({ start: Math.max(1, at), count: 0, removed: count, kind: "removed" });
  return hunks.sort((p, q) => p.start - q.start);
}
