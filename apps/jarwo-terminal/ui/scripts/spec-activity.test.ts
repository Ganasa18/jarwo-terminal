import assert from "node:assert/strict";
import { test } from "node:test";
import { activity, continueText, nowStatus, STALL_MS } from "../src/domains/spec/model/activity.ts";
import type { SpecOpened } from "../src/shared/api/types.ts";

const T = 1_800_000_000_000;

function spec(over: Partial<SpecOpened["state"]> = {}, files: SpecOpened["files"] = []): SpecOpened {
  return {
    dir: "docs/spec/robotstudio",
    question: null,
    files,
    state: {
      name: "RobotStudio", description: "", stage: "interview", roles: [], features: [], complexity: "", stack: [], session: "t1",
      docs: [{ file: "PRD.md", note: "" }, { file: "DECISIONS.md", note: "" }],
      answers: [{ question: "Sumber?", answer: "Ya", at: T + 60_000 }],
      events: [
        { kind: "start", at: T, data: null },
        { kind: "plan", at: T + 10_000, data: { stage: "analisis", docs: 2, roles: 2, features: 7 } },
        { kind: "ask", at: T + 20_000, data: { question: "Sumber?", number: 1, total: 8 } },
        { kind: "answer", at: T + 60_000, data: { answer: "Ya", number: 1 } },
      ],
      ...over,
    },
  };
}

test("an agent at work says which question comes next and how far the interview is", () => {
  const now = nowStatus(spec(), { alive: true, last_ms: T + 70_000, detail: "Read ROBOT_STUDIO_ARCHITECTURE.md" }, T + 90_000);
  assert.equal(now.tone, "busy");
  assert.equal(now.title, "Menyiapkan pertanyaan 2 dari sekitar 8");
  assert.equal(now.detail, "Read ROBOT_STUDIO_ARCHITECTURE.md");
  assert.equal(now.progress, 1 / 8);
  assert.equal(now.lastStep, T + 60_000);
});

test("a generic terminal state is not shown as the agent's step", () => {
  const now = nowStatus(spec(), { alive: true, last_ms: T + 70_000, detail: "ada output" }, T + 90_000);
  assert.equal(now.detail, "Bekerja di terminalnya. Langkah berikutnya muncul di sini.");
});

test("writing counts the planned documents that exist", () => {
  const s = spec({ stage: "menulis" }, [{ file: "DECISIONS.md", bytes: 1281, modified_ms: T + 80_000 }, { file: "NOTES.md", bytes: 10, modified_ms: T }]);
  const now = nowStatus(s, { alive: true, last_ms: T + 80_000 }, T + 90_000);
  assert.equal(now.title, "Menulis dokumen 1 dari 2");
  assert.equal(now.progress, 0.5);
});

test("no step and no output for a while: the agent seems stopped, and a lost question is named", () => {
  const s = spec({ events: [...spec().state.events!, { kind: "ask", at: T + 100_000, data: { number: 2, total: 8 } }] });
  const quiet = nowStatus(s, { alive: true, last_ms: T + 100_000 }, T + 100_000 + STALL_MS + 1);
  assert.equal(quiet.tone, "stalled");
  assert.match(quiet.detail, /mengirim pertanyaan/);
  const busy = nowStatus(s, { alive: true, last_ms: T + 100_000 + STALL_MS }, T + 100_000 + STALL_MS + 1);
  assert.equal(busy.tone, "busy", "terminal output keeps it alive");
});

test("a stopped session and a permission prompt are told apart", () => {
  assert.equal(nowStatus(spec(), undefined, T).tone, "off");
  assert.equal(nowStatus(spec(), { alive: false, last_ms: T }, T).tone, "off");
  const ask = nowStatus(spec(), { alive: true, last_ms: T, state: "ask", detail: "Bash rm -rf build" }, T);
  assert.equal(ask.tone, "ask");
  assert.equal(ask.detail, "Bash rm -rf build");
});

test("the activity list is newest first, with documents and the agent's words kept raw", () => {
  const steps = activity(spec({}, [{ file: "DECISIONS.md", bytes: 1281, modified_ms: T + 65_000 }]));
  assert.deepEqual(steps.map((s) => s.title), ["DECISIONS.md ditulis", "Kamu menjawab pertanyaan 1", "Pertanyaan 1 dikirim", "Tahap baru", "Blueprint dimulai"]);
  assert.deepEqual(steps[0].detail, [{ text: "1.3 KB" }]);
  assert.deepEqual(steps[1].detail, [{ text: "Ya", raw: true }]);
  assert.deepEqual(steps[3].detail.map((p) => p.text), ["Analisis", "2 dokumen", "2 peran", "7 fitur"]);
});

test("a blueprint from before events still lists its answers", () => {
  const steps = activity(spec({ events: undefined }));
  assert.deepEqual(steps.map((s) => s.title), ["Kamu menjawab pertanyaan 1"]);
});

test("the nudge for a stalled agent is one line naming the blueprint and its stage", () => {
  const text = continueText(spec());
  assert.ok(!text.includes("\n"));
  assert.match(text, /"RobotStudio" \(tahap interview\)/);
});
