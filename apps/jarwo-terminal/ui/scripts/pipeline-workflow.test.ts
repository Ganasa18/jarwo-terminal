import assert from "node:assert/strict";
import { test } from "node:test";
import type { FlowCard, FlowOpened } from "../src/shared/api/types";
import { pipelineProgress, workflowLog } from "../src/domains/pipeline/model/progress";
import { issueSchedule } from "../src/domains/pipeline/model/timeline";
import { workflowActivity } from "../src/domains/pipeline/model/activity";
import { hubOf, localTime, logTone, queueOrder, slot } from "../src/domains/pipeline/model/diagram";

const issue = (id: string, estimate: string, deps: string[] = []) => ({ id, estimate, deps });

test("timeline follows dependencies even when cards are out of order", () => {
  const schedule = issueSchedule([issue("form", "30 menit", ["api", "design"]), issue("design", "2.5 hours"), issue("api", "1,5 jam")]);
  assert.deepEqual(schedule.get("form"), { start: 2.5, end: 3 });
  assert.deepEqual(schedule.get("api"), { start: 0, end: 1.5 });
});

test("missing estimates, unknown dependencies and cycles have no invented time slot", () => {
  const schedule = issueSchedule([
    issue("missing", "sekitar 2 jam"), issue("dependent", "1 jam", ["missing"]),
    issue("unknown", "1 jam", ["deleted"]), issue("first", "1 jam", ["second"]), issue("second", "1 jam", ["first"]),
  ]);
  assert.equal(schedule.get("missing"), "estimate");
  for (const id of ["dependent", "unknown", "first", "second"]) assert.equal(schedule.get(id), "dependency");
});

test("progress rolls from the first outstanding review to issue generation and execution", () => {
  const flow = (ui: string, cards: Pick<FlowCard, "status">[] = []) => ({ pipeline: {
    prd: { status: "disetujui" }, alur: { status: "disetujui" }, ui: { status: ui }, cards,
  } }) as FlowOpened;
  assert.deepEqual(pipelineProgress(flow("revisi")), { phase: "review", done: 2, total: 3, next: "ui" });
  assert.deepEqual(pipelineProgress(flow("dilewati")), { phase: "issues" });
  assert.deepEqual(pipelineProgress(flow("disetujui", [{ status: "selesai" }, { status: "review" }])), { phase: "execution", done: 1, total: 2 });
});

test("workflow history retains existing untimed logs and shows newest first", () => {
  const raw = ["Orchestrator mulai", "13:02:05 ISS-001 selesai"];
  assert.deepEqual(workflowLog(raw), [{ time: "13:02:05", text: "ISS-001 selesai" }, { time: "", text: "Orchestrator mulai" }]);
  assert.equal(raw[0], "Orchestrator mulai");
});

test("workflow history filters by the complete issue id including underscores", () => {
  assert.deepEqual(workflowLog(["API_SETUP_NEW selesai", "13:02:05 API_SETUP dijalankan"], "API_SETUP"), [
    { time: "13:02:05", text: "API_SETUP dijalankan" },
  ]);
});

test("activity displays the issue, event and only an evidenced source", () => {
  const raw = [
    "14:00:00 6 issue ditulis oleh sesi gen-01",
    "14:16:05 ISS-012 dijalankan (P1, codex)",
    "14:36:18 ISS-012 dikembalikan reviewer (revisi 1/2)",
    "14:41:02 ISS-012 → dikerjakan",
  ];
  assert.deepEqual(workflowActivity(raw, ["ISS-012"]), [
    { time: "14:41:02", issues: ["ISS-012"], event: "Mulai dikerjakan", source: "" },
    { time: "14:36:18", issues: ["ISS-012"], event: "Reviewer meminta revisi", source: "AI reviewer" },
    { time: "14:16:05", issues: ["ISS-012"], event: "Pengerjaan dimulai", source: "codex" },
    { time: "14:00:00", issues: [], event: "6 issue dibuat", source: "Issue Generator" },
  ]);
});

test("activity retains unknown messages and associates each full issue id on a shared event", () => {
  const text = "Berhenti: tidak ada issue yang bisa dijalankan (terblokir: API, API_NEW). Pindahkan ke backlog untuk mencoba lagi.";
  assert.deepEqual(workflowActivity(["legacy", text], ["API", "API_NEW"], "API"), [
    { time: "", issues: ["API", "API_NEW"], event: text, source: "Orchestrator" },
  ]);
  assert.equal(workflowActivity(["legacy"], [])[0].event, "legacy");
});

test("priority and agent tokens are not issue ids in the activity filter or raw log", () => {
  const lines = ["ISS-012 dijalankan (P1, codex)", "P1 → dikerjakan"];
  assert.deepEqual(workflowActivity(lines, ["ISS-012", "P1", "codex"]).map(({ issues }) => issues), [["P1"], ["ISS-012"]]);
  assert.deepEqual(workflowLog(lines, "P1").map(({ text }) => text), ["P1 → dikerjakan"]);
  assert.equal(workflowActivity(lines, ["ISS-012", "P1", "codex"], "codex").length, 0);
});

test("activity distinguishes a completed issue from the end of the workflow", () => {
  assert.deepEqual(workflowActivity(["ISS-012 → selesai", "Semua issue selesai. Orchestrator berhenti."], ["ISS-012"]).map(({ event }) => event), [
    "Semua issue selesai", "Issue ditandai selesai",
  ]);
});

const card = (id: string, status: FlowCard["status"], deps: string[] = []) => ({ id, status, deps }) as FlowCard;

test("diagram hangs each card off its stage; blocked cards stay at Dikerjakan", () => {
  assert.deepEqual((["backlog", "dikerjakan", "terblokir", "review", "qa", "selesai"] as const).map(hubOf), ["q", "run", "run", "rev", "qa", "done"]);
});

test("the queue lists ready cards first and names the unfinished card a waiting one needs", () => {
  const cards = [card("A", "dikerjakan"), card("B", "backlog", ["A"]), card("C", "backlog"), card("D", "backlog", ["Z", "E"]), card("E", "selesai")];
  assert.deepEqual(queueOrder(cards, ["C", "D"]).map(({ card: c, waits }) => [c.id, waits]), [["C", ""], ["D", ""], ["B", "A"]]);
});

test("nodes alternate above and below their hub and never overlap it", () => {
  const hub = { x: 400, y: 300, w: 180, h: 60 }, node = { w: 236, h: 76 };
  const [first, second, third] = [0, 1, 2].map((i) => slot(hub, i, node));
  assert.ok(first.y + node.h < hub.y && second.y > hub.y + hub.h);
  assert.ok(third.y + node.h < first.y, "the next ring sits further out");
});

test("log lines are coloured by what happened", () => {
  assert.equal(logTone("Issue terblokir", ""), "err");
  assert.equal(logTone("Reviewer meminta revisi", "AI reviewer"), "wait");
  assert.equal(logTone("Eksekusi dijeda karena kuota agen", "Orchestrator"), "wait");
  assert.equal(logTone("Issue ditandai selesai", ""), "ok");
  assert.equal(logTone("Masuk review AI", "Orchestrator"), "orc");
  assert.equal(logTone("Pengerjaan dimulai", "codex"), "");
});

test("log times are shown in local time and wrap around midnight", () => {
  assert.equal(localTime("21:30:05", 420), "04:30:05");
  assert.equal(localTime("01:15:00", -120), "23:15:00");
  assert.equal(localTime("", 420), "");
});
