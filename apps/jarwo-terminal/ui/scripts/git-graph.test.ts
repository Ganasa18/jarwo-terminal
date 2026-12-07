import assert from "node:assert/strict";
import { test } from "node:test";
import { agentOf, branchFrom, graph, messageFrom, prBody, refOf } from "../src/domains/workspace/model/git-graph.ts";

const c = (hash: string, ...parents: string[]) => ({ hash, parents });

test("a branch, a merge into main and the commit they share get their lanes", () => {
  // Uncommitted work on feat (W), three feat commits, main merging a side branch, the shared start.
  const rows = graph([c("W", "A"), c("A", "B"), c("B", "C"), c("C", "F"), c("M", "F", "R"), c("R", "F"), c("F", "G"), c("G")]);
  assert.deepEqual(rows.map((r) => r.lane), [0, 0, 0, 0, 1, 2, 0, 0]);
  assert.deepEqual(rows[0], { lane: 0, top: [], joins: [], bottom: [0], forks: [], width: 1 }, "the newest: nothing above");
  assert.deepEqual(rows[4], { lane: 1, top: [0], joins: [], bottom: [0, 1], forks: [2], width: 3 }, "the merge starts the side lane");
  assert.deepEqual(rows[5], { lane: 2, top: [0, 1, 2], joins: [], bottom: [0, 1, 2], forks: [], width: 3 });
  assert.deepEqual(rows[6], { lane: 0, top: [0], joins: [1, 2], bottom: [0], forks: [], width: 3 }, "three lanes meet");
  assert.deepEqual(rows[7].bottom, [], "the first commit: nothing below");
});

test("a new tip takes a free lane, and every lane waiting for a commit ends in it", () => {
  const rows = graph([c("M", "A", "B"), c("X", "B"), c("A", "B"), c("B")]);
  assert.deepEqual(rows[0].forks, [1]);
  assert.deepEqual(rows[1], { lane: 2, top: [0, 1], joins: [], bottom: [0, 1, 2], forks: [], width: 3 });
  assert.deepEqual(rows[2].bottom, [0, 1, 2]);
  assert.deepEqual(rows[3].joins, [1, 2]);
});

test("refs, agents, messages and branch names", () => {
  assert.deepEqual(refOf("HEAD -> feat/x"), { kind: "head", name: "feat/x" });
  assert.deepEqual(refOf("origin/main"), { kind: "remote", name: "origin/main" });
  assert.deepEqual(refOf("tag: v1.0"), { kind: "tag", name: "v1.0" });
  assert.deepEqual(refOf("feat/dua"), { kind: "branch", name: "feat/dua" });
  assert.equal(refOf("origin/HEAD"), null);
  assert.equal(agentOf({ author: "Yosua", email: "y@x", coauthors: "Claude Opus <noreply@anthropic.com>" }), "claude");
  assert.equal(agentOf({ author: "Codex", email: "codex@openai.com", coauthors: "" }), "codex");
  assert.equal(agentOf({ author: "Yosua", email: "y@x", coauthors: "" }), "");
  assert.equal(messageFrom("**Selesai.** Backup kini disimpan di `backup/`.\nChecksum dicatat."), "Selesai\n\nBackup kini disimpan di backup/.\nChecksum dicatat.");
  assert.equal(messageFrom("Tambah checksum md5"), "Tambah checksum md5");
  assert.equal(branchFrom("Simpan backup dlmodule dengan checksum md5!"), "feat/simpan-backup-dlmodule-dengan-checksum");
  assert.equal(prBody([{ subject: "a" }, { subject: "b" }], ""), "## Commit\n- a\n- b");
});

test("blame: a line's commit, uncommitted lines, the file at a glance", async () => {
  const { fileSummary, lineBlame } = await import("../src/domains/workspace/model/blame.ts");
  const a = "a".repeat(40);
  const b = "b".repeat(40);
  const zero = "0".repeat(40);
  const blame = {
    commits: { [a]: { author: "Ana", email: "a@x", time: 100, summary: "Awal" }, [b]: { author: "Claude", email: "noreply@anthropic.com", time: 200, summary: "Checksum" }, [zero]: { author: "Not Committed Yet", email: "", time: 300, summary: "" } },
    lines: [a, b, zero, a],
  };
  assert.equal(lineBlame(blame, 2)?.summary, "Checksum");
  assert.equal(lineBlame(blame, 3)?.uncommitted, true);
  assert.equal(lineBlame(blame, 9), null);
  const s = fileSummary(blame);
  assert.equal(s.authors, 2);
  assert.equal(s.latest?.author, "Claude");
});
