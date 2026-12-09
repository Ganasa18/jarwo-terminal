import assert from "node:assert/strict";
import { test } from "node:test";
import { allLevelNames, edit, freeName, levelNames, moved, usedBy } from "../src/domains/orchestration/model/levels.ts";
import { DEFAULT_MODELS, DEFAULT_ORCHESTRATION } from "../src/domains/orchestration/model/modes.ts";

test("a new config starts with High, Medium and Low under a free name", () => {
  const [one, name] = edit.add(DEFAULT_MODELS);
  assert.equal(name, "config 1");
  assert.equal(levelNames(one.configs[0]), "High · Medium · Low");
  const [two, next] = edit.add(one);
  assert.equal(next, "config 2");
  assert.equal(two.configs.length, 2);
  assert.equal(freeName(two.configs), "config 3");
});

test("levels and agents move, and a new level gets a name not taken", () => {
  assert.deepEqual(moved(["a", "b", "c"], 0, 2), ["b", "c", "a"]);
  assert.deepEqual(moved(["a", "b", "c"], 2, 0), ["c", "a", "b"]);
  assert.deepEqual(moved(["a", "b"], 5, 0), ["a", "b"]);
  const [m] = edit.add(DEFAULT_MODELS);
  const more = edit.addLevel(edit.addLevel(m, "config 1"), "config 1");
  assert.deepEqual(more.configs[0].levels.map((l) => l.name), ["High", "Medium", "Low", "level 1", "level 2"]);
  const withAgent = edit.agents(more, "config 1", 0, (as) => [...as, { agent: "claude", model: "opus", effort: "high" }]);
  assert.equal(withAgent.configs[0].levels[0].agents[0].model, "opus");
  assert.equal(m.configs[0].levels[0].agents.length, 0, "the old settings are left as they were");
  assert.deepEqual(allLevelNames(withAgent), ["High", "Medium", "Low", "level 1", "level 2"]);
});

test("where a config is picked, in the owner's words", () => {
  const s = { ...DEFAULT_ORCHESTRATION, executor: "config:Irit", reviewer: "codex", qa: { ...DEFAULT_ORCHESTRATION.qa, agent: "config:irit" }, labels: [{ label: "frontend", agent: "config:Irit" }] };
  assert.deepEqual(usedBy(s, "Irit"), ["Eksekusi issue", "penguji QA", "label frontend"]);
  assert.deepEqual(usedBy(s, "lain"), []);
});
