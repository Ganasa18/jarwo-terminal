// The same CLI found in several Node versions (nvm): every copy but the
// newest is "lama", so the new-session dialog marks it and lists it last.
import type { AgentProfile } from "@shared/api/types";

/** -1, 0, 1 for "1.4.11" vs "1.19.6"; "1.9.0-beta" comes before "1.9.0". */
export function compareVersions(a: string, b: string): number {
  const parse = (v: string) => {
    const [main, pre] = v.trim().replace(/^v/, "").split("-", 2);
    return { parts: main.split(".").map((n) => parseInt(n, 10) || 0), pre: pre ?? "" };
  };
  const x = parse(a);
  const y = parse(b);
  for (let i = 0; i < Math.max(x.parts.length, y.parts.length); i++) {
    const d = (x.parts[i] ?? 0) - (y.parts[i] ?? 0);
    if (d) return Math.sign(d);
  }
  if (x.pre === y.pre) return 0;
  if (!x.pre) return 1;
  if (!y.pre) return -1;
  return x.pre < y.pre ? -1 : 1;
}

/** The ids of copies that are not the newest of their CLI (by name, among those found). */
export function olderCopies(agents: AgentProfile[]): Set<string> {
  const newest = new Map<string, AgentProfile>();
  const found = agents.filter((a) => a.found && /\d/.test(a.version));
  for (const a of found) {
    const best = newest.get(a.name);
    if (!best || compareVersions(a.version, best.version) > 0) newest.set(a.name, a);
  }
  return new Set(found.filter((a) => newest.get(a.name) !== a && compareVersions(a.version, newest.get(a.name)!.version) < 0).map((a) => a.id));
}
