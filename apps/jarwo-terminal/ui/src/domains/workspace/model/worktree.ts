// Worktrees as plain data: whether a folder is one Jarwo made, a branch name
// for a new one, the setup in words, and which session works in which.
import type { Session, WorktreeSetup } from "@shared/api/types";

/** Windows' verbatim form (\\?\D:\x, \\?\UNC\host\share) as the plain path it names. */
const plain = (path: string): string => (/^\\\\\?\\UNC\\/i.test(path) ? `\\\\${path.slice(8)}` : path.replace(/^\\\\\?\\/, ""));
const norm = (path: string): string => plain(path).replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();

/** A folder in `~/.jarwo/worktrees/<repo>/<branch>` (domains/workspace/worktrees.rs). */
export function isWorktree(cwd: string): boolean {
  return /\/\.jarwo\/worktrees\/[^/]+\/[^/]+/.test(norm(cwd));
}

export function samePath(a: string, b: string): boolean {
  return norm(a) === norm(b);
}

/** "jarwo/codex-1207-1442": the agent and when, unique enough for one owner. */
export function defaultBranch(agent: string, now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const who = agent.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "sesi";
  return `jarwo/${who}-${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
}

/** "salin .env, .env.local · jalankan pnpm install", or "" when nothing runs. */
export function setupText(setup: WorktreeSetup): string {
  const parts: string[] = [];
  if (setup.copy.length) parts.push(`salin ${setup.copy.join(", ")}`);
  if (setup.command.trim()) parts.push(`jalankan ${setup.command.trim()}`);
  return parts.join(" · ");
}

/** "a, b , c" → ["a", "b", "c"]. */
export function fileList(text: string): string[] {
  return text.split(",").map((s) => s.trim()).filter(Boolean);
}

/** Another agent working right now in that folder: then a worktree is the safer place. */
export function busyIn(sessions: Session[], cwd: string, shell: (agent: string) => boolean): Session | undefined {
  return sessions.find((s) => s.alive && (s.state === "busy" || s.state === "ask") && !shell(s.agent) && samePath(s.cwd, cwd));
}

/** The session working in a worktree, if one is open there. */
export function sessionIn(sessions: Session[], path: string): Session | undefined {
  return sessions.find((s) => samePath(s.cwd, path));
}
