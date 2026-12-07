import assert from "node:assert/strict";
import { test } from "node:test";
import { compareVersions, olderCopies } from "../src/domains/session/model/agent-copies.ts";
import type { AgentProfile } from "../src/shared/api/types.ts";

test("versions compare by number, a pre-release before its release", () => {
  assert.equal(compareVersions("1.4.11", "1.19.6"), -1);
  assert.equal(compareVersions("0.85.1", "0.74.2"), 1);
  assert.equal(compareVersions("1.9.0-beta", "1.9.0"), -1);
  assert.equal(compareVersions("v2.4.12", "2.4.12"), 0);
});

test("every copy of a CLI but the newest is older", () => {
  const a = (id: string, name: string, version: string, found = true) => ({ id, name, version, found }) as AgentProfile;
  const list = [a("pi", "Pi", "0.74.2"), a("pi-22", "Pi", "0.85.1"), a("oc", "OpenCode", "1.8.4"), a("oc-b", "OpenCode", "1.9.0-beta"), a("cc", "Claude Code", "2.4.12"), a("old", "Pi", "0.10.0", false), a("ps", "PowerShell", "—")];
  assert.deepEqual([...olderCopies(list)].sort(), ["oc", "pi"]);
});
