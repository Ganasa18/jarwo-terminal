// The sidebar as a tree: workspace › repo (a parent folder's) or branch ›
// sessions. A session in a parent folder itself sits right under it ("all
// repos"); one in a repo, under that repo; in a plain workspace, under its
// branch (a worktree's branch is marked). Sessions in no listed folder go
// under "Lainnya". Plain data; app/layout/sidebar draws it.
import type { Session, Workspace, Worktree } from "@shared/api/types";
import { isWorktree } from "./worktree";

export interface TreeChild {
  key: string;
  kind: "repo" | "branch";
  /** A repo's folder name, or a branch name. */
  name: string;
  /** The repo's folder, or the worktree's ("" for a branch of the main folder). */
  path: string;
  /** A repo's current branch ("" for a branch row). */
  branch: string;
  /** The worktree on this branch, when there is one. */
  worktree: Worktree | null;
  sessions: Session[];
}

export interface TreeNode {
  key: string;
  /** null: sessions in no listed folder ("Lainnya"). */
  ws: Workspace | null;
  sessions: Session[];
  children: TreeChild[];
}

const norm = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
const inside = (path: string, dir: string) => norm(path) === norm(dir) || norm(path).startsWith(`${norm(dir)}/`);
const order = (list: Session[]) => list.sort((a, b) => Number(b.alive) - Number(a.alive) || b.last_ms - a.last_ms);

export function sessionTree(workspaces: Workspace[], sessions: Session[], worktreesOf: (root: string) => Worktree[]): TreeNode[] {
  const nodes: TreeNode[] = workspaces.map((ws) => ({
    key: ws.path,
    ws,
    sessions: [],
    children: ws.repos?.length
      ? ws.repos.map((r) => ({ key: `${ws.path}|${r.name}`, kind: "repo" as const, name: r.name, path: r.path, branch: r.branch, worktree: null, sessions: [] }))
      : worktreesOf(ws.path).map((wt) => ({ key: `${ws.path}|${wt.branch}`, kind: "branch" as const, name: wt.branch, path: wt.path, branch: "", worktree: wt, sessions: [] })),
  }));
  const others: TreeNode = { key: "", ws: null, sessions: [], children: [] };

  // The workspace a session belongs to: the deepest listed folder it is in; a worktree's, by its repo's name.
  const home = (s: Session): { node: TreeNode; repo?: TreeChild } | null => {
    let best: { node: TreeNode; repo?: TreeChild; depth: number } | null = null;
    for (const node of nodes) {
      const ws = node.ws!;
      for (const repo of node.children.filter((c) => c.kind === "repo")) {
        if (inside(s.cwd, repo.path) && (!best || repo.path.length > best.depth)) best = { node, repo, depth: repo.path.length };
      }
      if (inside(s.cwd, ws.path) && (!best || ws.path.length > best.depth)) best = { node, depth: ws.path.length };
    }
    if (best) return best;
    if (!isWorktree(s.cwd)) return null;
    for (const node of nodes) {
      const repo = node.children.find((c) => c.kind === "repo" && c.name === s.workspace);
      if (repo) return { node, repo };
      if (node.ws!.name === s.workspace) return { node };
    }
    return null;
  };

  for (const s of sessions) {
    const at = home(s);
    if (!at) {
      others.sessions.push(s);
      continue;
    }
    if (at.repo) {
      at.repo.sessions.push(s);
      continue;
    }
    const { node } = at;
    if (node.ws!.repos?.length || !s.branch) {
      node.sessions.push(s);
      continue;
    }
    // A plain workspace: under the session's branch (a worktree's row when it has one).
    let child = node.children.find((c) => c.kind === "branch" && c.name === s.branch);
    if (!child) {
      child = { key: `${node.key}|${s.branch}`, kind: "branch", name: s.branch, path: isWorktree(s.cwd) ? s.cwd : "", branch: "", worktree: null, sessions: [] };
      node.children.push(child);
    }
    child.sessions.push(s);
  }
  for (const node of [...nodes, others]) {
    order(node.sessions);
    for (const c of node.children) order(c.sessions);
    // Branches with work first, by their newest session; a parent keeps its repos in folder order.
    if (!node.ws?.repos?.length) node.children.sort((a, b) => (b.sessions[0]?.last_ms ?? 0) - (a.sessions[0]?.last_ms ?? 0));
  }
  return others.sessions.length ? [...nodes, others] : nodes;
}

/** A parent folder: a workspace holding several repos. */
export function isParent(ws: Pick<Workspace, "repos"> | undefined): boolean {
  return !!ws?.repos?.length;
}
