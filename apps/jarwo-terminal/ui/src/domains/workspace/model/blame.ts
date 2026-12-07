// Blame as the editor shows it (Kode): who last changed a line, and the file
// at a glance (how many people wrote it, who changed it last).
import type { GitBlame } from "@shared/api/types";

export interface LineBlame {
  hash: string;
  author: string;
  email: string;
  /** Unix seconds (0 when not committed). */
  time: number;
  summary: string;
  /** Changed in the working copy, not committed yet. */
  uncommitted: boolean;
}

const UNCOMMITTED = /^0+$/;

/** Line 1 first; null past the end. */
export function lineBlame(b: GitBlame, line: number): LineBlame | null {
  const hash = b.lines[line - 1];
  if (!hash) return null;
  const c = b.commits[hash];
  if (!c) return null;
  const uncommitted = UNCOMMITTED.test(hash);
  return { hash, author: c.author, email: c.email, time: uncommitted ? 0 : c.time, summary: c.summary, uncommitted };
}

/** How many authors, and the newest committed change. */
export function fileSummary(b: GitBlame): { authors: number; latest: LineBlame | null } {
  const used = new Set(b.lines);
  const committed = [...used].filter((h) => !UNCOMMITTED.test(h) && b.commits[h]);
  const authors = new Set(committed.map((h) => b.commits[h].author)).size;
  const newest = committed.sort((a, c) => b.commits[c].time - b.commits[a].time)[0];
  return { authors, latest: newest ? lineBlame(b, b.lines.indexOf(newest) + 1) : null };
}
