/** Fuzzy match for Ctrl+P: letters in order, the file name counting most (0: no match). */
export function fileScore(path: string, query: string): number {
  if (!query) return 1;
  const name = path.split("/").pop()!;
  if (name.startsWith(query)) return 100 - name.length / 100;
  if (name.includes(query)) return 80 - name.length / 100;
  let i = 0;
  for (const ch of path) if (ch === query[i]) i++;
  return i === query.length ? 40 - path.length / 100 : 0;
}

/** The best `max` paths for a query, best first. */
export function bestFiles(paths: string[], query: string, max = 12): string[] {
  const q = query.toLowerCase();
  return paths.map((p) => ({ p, s: fileScore(p.toLowerCase(), q) })).filter((x) => x.s > 0 || !q).sort((a, b) => b.s - a.s).slice(0, max).map((x) => x.p);
}
