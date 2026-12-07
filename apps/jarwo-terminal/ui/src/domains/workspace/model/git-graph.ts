// The history as a graph (the Riwayat tab, like GitLens): each commit gets a
// lane, and each row says which lanes pass by, which end in its dot (a merge
// coming in) and which start from it (a parent on another lane). Plain data;
// the part draws it (components/git-pane/parts/graph.ts).
import type { GitCommit } from "@shared/api/types";

export interface GraphRow {
  /** The commit's lane. */
  lane: number;
  /** Lanes drawn straight through the top half (the commit's own when a child is above). */
  top: number[];
  /** Lanes that bend from the top into the dot (they waited for this commit too). */
  joins: number[];
  /** Lanes drawn straight through the bottom half (the commit's own when it has a parent). */
  bottom: number[];
  /** Lanes the dot bends down into (a second parent, or a parent another lane already waits for). */
  forks: number[];
  /** Lanes in use on this row, for its width. */
  width: number;
}

/** Rows for commits newest first (as `git log --date-order` gives them). */
export function graph(commits: Pick<GitCommit, "hash" | "parents">[]): GraphRow[] {
  const lanes: (string | null)[] = [];
  const free = () => {
    const at = lanes.indexOf(null);
    return at < 0 ? lanes.length : at;
  };
  return commits.map((c) => {
    const waiting = lanes.map((h, i) => (h === c.hash ? i : -1)).filter((i) => i >= 0);
    const before = lanes.map((h, i) => (h ? i : -1)).filter((i) => i >= 0);
    const lane = waiting[0] ?? free();
    const joins = waiting.slice(1);
    for (const j of joins) lanes[j] = null;
    const top = before.filter((i) => !joins.includes(i));
    const [first, ...others] = c.parents;
    lanes[lane] = first ?? null;
    const forks: number[] = [];
    const started: number[] = [];
    for (const p of others) {
      const at = lanes.indexOf(p);
      if (at >= 0) forks.push(at);
      else {
        const slot = free();
        lanes[slot] = p;
        forks.push(slot);
        started.push(slot);
      }
    }
    // A lane that starts here is the bend itself; the others go on straight.
    const bottom = lanes.map((h, i) => (h && !started.includes(i) ? i : -1)).filter((i) => i >= 0);
    while (lanes.length && lanes[lanes.length - 1] === null) lanes.pop();
    const width = Math.max(lane, ...top, ...joins, ...bottom, ...forks, 0) + 1;
    return { lane, top, joins, bottom, forks, width };
  });
}

export type RefKind = "head" | "branch" | "remote" | "tag";

/** "HEAD -> main" → head main; "origin/x" → remote; "tag: v1" → tag. */
export function refOf(ref: string): { kind: RefKind; name: string } | null {
  if (ref === "HEAD" || ref === "origin/HEAD") return null;
  if (ref.startsWith("HEAD -> ")) return { kind: "head", name: ref.slice(8) };
  if (ref.startsWith("tag: ")) return { kind: "tag", name: ref.slice(5) };
  if (ref.includes("/") && /^(origin|upstream)\//.test(ref)) return { kind: "remote", name: ref };
  return { kind: "branch", name: ref };
}

/** Which agent wrote a commit, from its author or Co-authored-by line ("" = a person). */
export function agentOf(c: Pick<GitCommit, "author" | "email" | "coauthors">): string {
  const who = `${c.author} ${c.email} ${c.coauthors}`.toLowerCase();
  if (/claude|anthropic/.test(who)) return "claude";
  if (/codex|openai/.test(who)) return "codex";
  if (/opencode/.test(who)) return "opencode";
  if (/gemini/.test(who)) return "gemini";
  return "";
}

/** A commit message from an agent's last answer: its first sentence on top, the rest below. */
export function messageFrom(answer: string): string {
  const text = answer.replace(/[*_`#>]/g, "").replace(/\s+\n/g, "\n").trim();
  if (!text) return "";
  const firstLine = text.split("\n")[0];
  const cut = firstLine.search(/[.!?](\s|$)/);
  const subject = (cut > 0 ? firstLine.slice(0, cut) : firstLine).slice(0, 72).trim();
  const rest = text.slice(text.indexOf(subject) + subject.length).replace(/^[.!?]\s*/, "").trim();
  return rest ? `${subject}\n\n${rest.slice(0, 1200)}` : subject;
}

/** "Tambah checksum md5" → "feat/tambah-checksum-md5": a branch for work that is still on main. */
export function branchFrom(subject: string): string {
  const words = subject.toLowerCase().normalize("NFD").replace(/[^a-z0-9\s-]/g, "").split(/\s+/).filter(Boolean).slice(0, 5);
  return words.length ? `feat/${words.join("-")}` : "";
}

/** A pull request's description: the commits, then the agent's summary when there is one. */
export function prBody(commits: Pick<GitCommit, "subject">[], summary: string): string {
  const parts = [];
  if (summary.trim()) parts.push("## Ringkasan", summary.trim());
  if (commits.length) parts.push("## Commit", ...commits.map((c) => `- ${c.subject}`));
  return parts.join("\n");
}
