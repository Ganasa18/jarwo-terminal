import assert from "node:assert/strict";
import { test } from "node:test";
import { busyIn, defaultBranch, fileList, isWorktree, samePath, setupText } from "../src/domains/workspace/model/worktree.ts";
import type { Session } from "../src/shared/api/types.ts";

test("a folder Jarwo made for a worktree, whatever the slashes", () => {
  assert.ok(isWorktree("C:\\Users\\a\\.jarwo\\worktrees\\my-app\\jarwo-x"));
  assert.ok(isWorktree("/home/a/.jarwo/worktrees/my-app/jarwo-x/"));
  assert.ok(!isWorktree("D:\\Dev\\my-app"));
  assert.ok(!isWorktree("C:\\Users\\a\\.jarwo\\worktrees\\my-app"));
});

test("a branch name from the agent and the time", () => {
  assert.equal(defaultBranch("Claude Code", new Date(2026, 11, 7, 9, 5)), "jarwo/claude-code-1207-0905");
  assert.equal(defaultBranch("", new Date(2026, 0, 1, 0, 0)), "jarwo/sesi-0101-0000");
});

test("the setup in words, and the files typed as a list", () => {
  assert.equal(setupText({ copy: [".env", ".env.local"], command: "pnpm install" }), "salin .env, .env.local · jalankan pnpm install");
  assert.equal(setupText({ copy: [], command: " " }), "");
  assert.deepEqual(fileList(" .env, ,.env.local "), [".env", ".env.local"]);
});

test("another agent busy in the same folder", () => {
  const s = (id: string, agent: string, cwd: string, state: Session["state"], alive = true) => ({ id, agent, cwd, state, alive }) as Session;
  const list = [s("a", "pwsh", "D:\\Dev\\app", "busy"), s("b", "codex", "D:/Dev/app/", "idle"), s("c", "claude", "d:\\dev\\APP", "ask")];
  assert.equal(busyIn(list, "D:\\Dev\\app", (a) => a === "pwsh")?.id, "c");
  assert.equal(busyIn(list, "D:\\Dev\\other", () => false), undefined);
});

test("the same folder in Windows' verbatim form, any slashes or case", () => {
  assert.ok(samePath("\\\\?\\D:\\Dev\\Rust\\ros-learning", "D:\\Dev\\Rust\\ros-learning"));
  assert.ok(samePath("\\\\?\\d:\\dev\\app\\", "D:/Dev/app"));
  assert.ok(samePath("\\\\?\\UNC\\host\\share\\x", "\\\\host\\share\\x"));
  assert.ok(!samePath("\\\\?\\D:\\Dev\\app", "D:\\Dev\\app2"));
});
