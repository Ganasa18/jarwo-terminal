import assert from "node:assert/strict";
import { test } from "node:test";
import { isParent, sessionTree } from "../src/domains/workspace/model/session-tree.ts";
import type { Session, Workspace, Worktree } from "../src/shared/api/types.ts";

const s = (id: string, cwd: string, branch: string, last: number, alive = true, workspace = "") => ({ id, cwd, branch, last_ms: last, alive, workspace, title: id }) as Session;
const acme: Workspace = { name: "acme", path: "D:\\Dev\\acme", branch: "", repos: [{ name: "web", path: "D:\\Dev\\acme\\web", branch: "feat/x" }, { name: "api", path: "D:\\Dev\\acme\\api", branch: "main" }] };
const app: Workspace = { name: "my-app", path: "D:\\Dev\\my-app", branch: "main" };
const wt = { path: "C:\\Users\\o\\.jarwo\\worktrees\\my-app\\jarwo-relay", branch: "jarwo/relay" } as Worktree;

test("a parent folder: its own sessions on top, each repo with its sessions", () => {
  const tree = sessionTree([acme, app], [s("all", "D:\\Dev\\acme", "", 5), s("w1", "D:/Dev/acme/web/src", "feat/x", 3), s("w2", "D:\\Dev\\acme\\web", "feat/x", 9, false)], () => []);
  const [parent] = tree;
  assert.ok(isParent(parent.ws!) && !isParent(app));
  assert.deepEqual(parent.sessions.map((x) => x.id), ["all"]);
  assert.deepEqual(parent.children.map((c) => [c.name, c.kind, c.branch]), [["web", "repo", "feat/x"], ["api", "repo", "main"]]);
  assert.deepEqual(parent.children[0].sessions.map((x) => x.id), ["w1", "w2"], "running first");
  assert.equal(tree.length, 2, "no Lainnya when every session has a home");
});

test("a plain workspace: sessions under their branch, a worktree's row even with none", () => {
  const tree = sessionTree([app], [s("a", "D:\\Dev\\my-app", "feat/dl", 1), s("b", "D:\\Dev\\my-app", "main", 4), s("r", wt.path, "jarwo/relay", 2, true, "my-app"), s("x", "E:\\elsewhere", "main", 1)], (root) => (root === app.path ? [wt] : []));
  const [ws, others] = tree;
  assert.deepEqual(ws.children.map((c) => [c.name, c.sessions.map((x) => x.id)]), [["main", ["b"]], ["jarwo/relay", ["r"]], ["feat/dl", ["a"]]]);
  assert.equal(ws.children[1].worktree, wt);
  assert.equal(others.ws, null);
  assert.deepEqual(others.sessions.map((x) => x.id), ["x"]);
  assert.equal(sessionTree([app], [], () => [wt])[0].children[0].name, "jarwo/relay");
});
