import assert from "node:assert/strict";
import { test } from "node:test";
import { cliBlocks } from "../src/domains/session/model/cli-blocks.ts";

const read = (...lines: string[]) => cliBlocks(lines.join("\n"));

test("Claude's /usage: limits first, its tabs left out", () => {
  const { blocks, more } = read(
    "Settings  Status   Config   Usage   Stats", "",
    "Current session", "██████                          12% used", "Resets 11:30am (Asia/Jakarta)", "",
    "Current week (all models)", "███████████▌                    23% used", "Resets Dec 28, 3am (Asia/Jakarta)", "",
    "Last 24h · shares overlap", "82%  Start fresh when you switch tasks", "18%  Check which models your subagents use · not", "     only subagents", "",
    "Skills                  % of usage", "/dataviz                        2%", "",
    "                                                  ↓",
  );
  assert.deepEqual(blocks, [
    { kind: "meter", label: "Current session", percent: 12, left: false, note: "11:30am" },
    { kind: "meter", label: "Current week (all models)", percent: 23, left: false, note: "Dec 28, 3am" },
    { kind: "head", text: "Last 24h · shares overlap" },
    { kind: "rows", rows: [["82%", "Start fresh when you switch tasks"], ["18%", "Check which models your subagents use · not only subagents"]] },
    { kind: "rows", rows: [["Skills", "% of usage"], ["/dataviz", "2%"]] },
  ]);
  assert.equal(more, true);
});

test("a limit nothing was used of has an empty bar", () => {
  assert.deepEqual(read("Current session", "                                 0% used").blocks, [
    { kind: "meter", label: "Current session", percent: 0, left: false, note: "" },
  ]);
});

test("Codex's /status: rows, then limits with what is left", () => {
  assert.deepEqual(read(
    ">_ Session status                       v0.179.0", "", " Overview   Configuration   Session", "",
    "Model:               GPT-6.3-Astra (reasoning medium)", "",
    "5h limit:            [███████████████████░] 96% left (resets 12:12)", "",
    "←/→ tabs · ↑/↓/j/k select · c copy all · u usage settings · esc close",
  ).blocks, [
    { kind: "rows", rows: [["Model", "GPT-6.3-Astra (reasoning medium)"]] },
    { kind: "meter", label: "5h limit", percent: 96, left: true, note: "12:12" },
  ]);
});

test("Codex's /usage is a list to choose from", () => {
  assert.deepEqual(read("  Usage", "  Account usage and resets.", "", "› 1. View analytics    Usage history", "  2. Redeem reset      Check availability", "", "  enter open · esc back").blocks.at(-1), {
    kind: "choices",
    choices: [{ name: "View analytics", about: "Usage history", on: true }, { name: "Redeem reset", about: "Check availability", on: false }],
  });
});

test("Claude's /context loses its drawing, not its numbers", () => {
  assert.deepEqual(read(
    "❯ /context", "  ⎿  Context usage",
    "     ⛁ ⛁ ⛁ ⛁ ⛁ ⛁ ⛁ ⛁ ⛀ ⛀   claude-opus-5-6",
    "     ⛁ ⛁ ⛁ ⛁ ⛶ ⛶ ⛶ ⛶ ⛶ ⛶   50.2k/400k tokens (13%)",
    "     ⛶ ⛶ ⛶ ⛶ ⛶ ⛶ ⛶ ⛶ ⛶ ⛶",
    "     ⛶ ⛶ ⛶ ⛶ ⛶ ⛶ ⛶ ⛶ ⛶ ⛶   ⛁ System prompt: 3.2k (0.8%)",
    "                           ⛶ Free space: 316.8k (79%)",
  ).blocks.slice(-2), [
    { kind: "meter", label: "50.2k/400k", percent: 13, left: false, note: "" },
    { kind: "rows", rows: [["System prompt", "3.2k (0.8%)"], ["Free space", "316.8k (79%)"]] },
  ]);
});

test("columns of keys keep the CLI's spacing", () => {
  assert.deepEqual(read("Shortcuts", "", "  ! for shell mode        esc esc to clear input", "  / for commands          shift+tab to cycle modes").blocks.at(-1), {
    kind: "pre", text: "! for shell mode        esc esc to clear input\n/ for commands          shift+tab to cycle modes",
  });
});
