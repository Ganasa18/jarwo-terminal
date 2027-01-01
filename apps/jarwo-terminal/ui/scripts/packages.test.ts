import assert from "node:assert/strict";
import { test } from "node:test";
import { goesWith, mergeable, moved, note, people, sharedFiles, units, type Unit } from "../src/domains/pipeline/model/packages";
import { workflowActivity } from "../src/domains/pipeline/model/activity";
import { spoken } from "../src/domains/pipeline/model/metrics";
import { modelName } from "../src/domains/pipeline/model/model-name";
import { asLines, didText, eventText } from "../src/domains/pipeline/model/stuck";
import type { CardVersion, CastEntry, StuckEvent } from "../src/shared/api/package-types";
import { atTheEnd, bestVersion, metText, openOf, revising } from "../src/domains/pipeline/model/versions";
import type { FlowCard, Session } from "../src/shared/api/types";
import { setLang, t, tIn } from "../src/shared/i18n/index.ts";

Object.assign(globalThis, {
  Node: { TEXT_NODE: 3, ELEMENT_NODE: 1, DOCUMENT_FRAGMENT_NODE: 11 },
  document: { documentElement: { lang: "id" }, body: { nodeType: 9 } },
});

const card = (id: string, status: FlowCard["status"], more: Partial<FlowCard> = {}) =>
  ({ id, status, title: `Judul ${id}`, body: "", criteria: [], priority: "P1", deps: [], labels: [], estimate: "", session: "", notes: [], ...more }) as FlowCard;
const board = (cards: FlowCard[], more: Partial<Parameters<typeof units>[0]> = {}) =>
  ({ pipeline: { cards }, packages: [{ name: "Pay", cards: ["A1", "A2", "A3"] }, { name: "Promo", cards: ["B1"] }], ...more });
const version = (met: number | null, more: Partial<CardVersion> = {}): CardVersion => ({ commit: "c", at: 1, text: "", met, of: 6, tests: "passed", open: [], ...more });
const none = () => undefined;
const said = (u: Unit) => `${u.name}: ${u.cards.map((c) => c.id).join(" ")} ${u.status} ${u.lead.id}`;

test("a package is one card in one lane, and an issue alone keeps its title", () => {
  const at = (...status: FlowCard["status"][]) => units(board(status.map((s, i) => card(`A${i + 1}`, s, s === "dikerjakan" ? { session: "w" } : {}))))[0];
  assert.deepEqual(units(board([card("A1", "backlog"), card("X", "backlog"), card("A2", "backlog"), card("B1", "selesai")])).map(said),
    ["Pay: A1 A2 backlog A1", "Judul X: X backlog X", "Judul B1: B1 selesai B1"]);
  assert.equal(said(at("review", "dikerjakan", "backlog")), "Pay: A1 A2 A3 dikerjakan A2");
  assert.equal(said(at("selesai", "backlog", "backlog")), "Pay: A1 A2 A3 backlog A2");
  assert.equal(said(at("dikerjakan", "terblokir", "backlog")), "Pay: A1 A2 A3 terblokir A2");
  assert.equal(said(at("qa", "qa", "qa")), "Pay: A1 A2 A3 qa A3");
});

test("an earlier card of a package goes with its last one", () => {
  const cards = [card("A1", "review"), card("A2", "dikerjakan", { chain: ["A1"] }), card("B1", "qa"), card("B2", "qa", { qa_with: ["B1"] })];
  assert.deepEqual(cards.map((c) => goesWith(c, cards)?.id ?? ""), ["A2", "", "B2", ""]);
  cards[1].status = "selesai";
  assert.equal(goesWith(cards[0], cards), undefined);
});

test("a card says what it waits for only when it does not go on by itself", () => {
  const say = (cards: FlowCard[], more = {}) => { const b = board(cards, more); return note(b, units(b)[0])?.text ?? ""; };
  assert.equal(say([card("A1", "backlog"), card("A2", "backlog", { deps: ["A1"] })]), "");
  assert.equal(say([card("B1", "backlog", { deps: ["A2", "A1"] }), card("A1", "backlog"), card("A2", "review")]), "Menunggu Pay");
  assert.equal(say([card("B1", "backlog"), card("A1", "backlog"), card("A2", "review")], { holds: { B1: { package: "Pay", file: "src/checkout.ts" } } }), "Menunggu Pay");
  assert.equal(say([card("B1", "backlog", { decision: true })]), "Butuh keputusanmu");
  assert.equal(say([card("B1", "dikerjakan")]), "Menunggu sesi kosong");
  assert.equal(say([card("B1", "dikerjakan", { session: "w", revisions: 1 })]), "Revisi 1 dari 3");
  assert.equal(say([card("B1", "backlog", { decision: true })], { alone: true }), "Agen memilih dulu, bisa kamu ganti");
  assert.equal(say([card("B1", "dikerjakan", { session: "w", revisions: 2, base: 1, versions: [version(4), version(6)] })]), "Revisi 2 dari 3, lanjut dari revisi 1");
  assert.equal(say([card("B1", "dikerjakan", { session: "w", revisions: 1, base: 0, versions: [version(4)] })]), "Revisi 1 dari 3, lanjut dari hasil awal");
  assert.equal(say([card("B1", "dikerjakan", { session: "w", revisions: 2, settled: true })]), "Versi terpilih sedang digabung");
  assert.equal(say([card("B1", "review", { reviewer: "r", versions: [version(4), version(6)] })]), "Membandingkan 2 versi");
  assert.equal(say([card("B1", "review", { versions: [version(4), version(6)] })]), "Pilih versi yang dipakai");
  assert.equal(say([card("B1", "dikerjakan", { session: "w", revisions: 1, approved: true })]), "Sudah kamu setujui, bentroknya sedang digabung");
  assert.equal(say([card("B1", "review", { reviewer: "r" })]), "");
  assert.equal(say([card("B1", "review")]), "Menunggu persetujuanmu");
});

test("the version to use: the reviewer's, else the most complete one that passes", () => {
  const best = (versions: CardVersion[], more: Partial<FlowCard> = {}) => bestVersion(card("A", "review", { versions, ...more }));
  assert.equal(best([version(4), version(6), version(5)]), 1);
  assert.equal(best([version(4), version(6, { tests: "failed" }), version(5)]), 2);
  assert.equal(best([version(6), version(6)]), 1, "the latest of equals");
  assert.equal(best([version(null), version(null)]), 1);
  assert.equal(best([version(6), version(2)], { pick: 1 }), 1);
  assert.equal(best([version(6), version(2)], { pick: 1, used: 0 }), 0);
  assert.equal(best([version(6, { tests: "failed" })]), -1);
  assert.equal(metText(version(6)), "6 dari 6 kriteria");
  assert.equal(metText(version(null)), "");
  assert.equal(revising(card("A", "dikerjakan", { versions: [1, 2, 3, 4].map(version), base: 2 })), "Revisi 4, lanjut dari revisi 2");
});

test("what is open is asked about only when every card is done", () => {
  const left = [{ text: "slow", state: "" as const }, { text: "seen", state: "ok" as const }, { text: "made", state: "task" as const }];
  const end = (status: FlowCard["status"]) => units(board([card("A1", "selesai", { left }), card("B1", status)]));
  assert.deepEqual(atTheEnd(end("qa")), []);
  assert.deepEqual(atTheEnd(end("selesai")).map((x) => [x.id, x.at, x.text]), [["A1", 0, "slow"]]);
  assert.deepEqual(openOf(end("qa")[0]).map((x) => [x.text, x.task]), [["slow", false], ["made", true]]);
  assert.deepEqual(atTheEnd([]), []);
});

test("who worked on a card is remembered, and who would is planned", () => {
  const cast = (role: CastEntry["role"], session: string, model: string): CastEntry => ({ role, session, agent: "claude", model, effort: "high", at: 1 });
  const plan = { worker: { agent: "codex", model: "gpt-6.2-sol", effort: "" }, review: { agent: "claude", model: "sonnet", effort: "medium" }, qa: null };
  const run = (c: FlowCard, session: (id: string) => Session | undefined = none) => { const b = board([c], { cast: { B1: plan } }); return people(b, units(b)[0], session).map((r) => `${r.role} ${r.model}${r.live ? " live" : ""}${r.planned ? " planned" : ""}`); };
  assert.deepEqual(run(card("B1", "backlog")), ["worker gpt-6.2-sol planned", "review sonnet planned"]);
  assert.deepEqual(run(card("B1", "dikerjakan", { session: "two", cast: [cast("worker", "one", "sonnet"), cast("worker", "two", "opus")] })), ["worker opus live", "review sonnet planned"]);
  // Back in the queue: who takes it next, not who had it.
  assert.deepEqual(run(card("B1", "backlog", { cast: [cast("worker", "one", "opus")] }))[0], "worker gpt-6.2-sol planned");
  // A card from before its sessions were written down.
  assert.deepEqual(run(card("B1", "selesai", { session: "old" }), (id) => ({ id, agent: "claude", model: "haiku", started_ms: 5 }) as Session)[0], "worker haiku");
});

test("a card is moved, merged and explained as a whole", () => {
  const queue = board([card("A1", "backlog"), card("A2", "backlog"), card("B1", "backlog"), card("C", "backlog", { decision: true }), card("D", "review")]);
  const [pay, promo] = units(queue);
  assert.deepEqual(moved(pay, "dikerjakan").map((c) => c.id), ["A1"]);
  assert.deepEqual(moved(pay, "selesai").map((c) => c.id), ["A1", "A2"]);
  assert.deepEqual(moved(units(board([card("A1", "review"), card("A2", "review", { chain: ["A1"] })]))[0], "backlog").map((c) => c.id), ["A2", "A1"]);
  assert.deepEqual(mergeable(queue, promo).map((u) => u.name), ["Pay"]);
  assert.deepEqual(mergeable(queue, units(queue)[2]), []);
  assert.deepEqual(sharedFiles([card("A1", "backlog", { files: ["src/pay/", "a.ts"] }), card("A2", "backlog", { files: ["src\\pay\\qris.ts", "b.ts"] })]), ["src/pay/"]);
});

test("a model is named as people say it", () => {
  assert.deepEqual(["claude-opus-5-6", "sonnet", "gpt-6.2-sol", "deepseek/deepseek-v4-flash", "claude-haiku-5-5-20261001", "opus[1m]", ""].map(modelName),
    ["Opus 5.6", "Sonnet", "GPT-6.2 Sol", "Deepseek V4 Flash", "Haiku 5.5", "Opus", ""]);
});

test("what got stuck is told in words, and copied as it is in the file", () => {
  const e = (cause: string, rule: string, did: string, until = 9) => ({ at: 1, until, cause, rule, did }) as StuckEvent;
  assert.equal(eventText(e("file_conflict", "src/checkout.ts", "merged"), ""), "Bentrok di checkout.ts");
  assert.equal(eventText(e("file_conflict", "a.ts, b.ts, c.ts", "merged"), ""), "Bentrok di 3 file");
  assert.equal(eventText(e("usage_limit", "", "moved"), "Codex"), "Batas pemakaian Codex");
  assert.equal(didText(e("usage_limit", "", "moved"), "Claude Code"), "Pindah ke Claude Code");
  assert.equal(didText(e("needs_owner", "", "", 0), ""), "Masih berlangsung");
  assert.equal(eventText(e("something_new", "", ""), ""), "something_new");
  assert.equal(asLines([e("silent", "x", "again"), e("silent", "y", "again")]).split("\n").length, 2);
});

test("merged cards and the stuck log have English", () => {
  setLang("en");
  assert.deepEqual([
    "Gabungan 4 issue", "1 issue lagi", "2 issue lagi", "Menunggu Pembayaran", spoken(18 * 60_000), spoken(310 * 60_000), spoken(120 * 60_000), "Bentrok di 3 file",
    "Dihentikan pemilik; pekerjaannya tetap di foldernya → kembali ke Backlog.", "Lulus QA bersama ISS-003.", "14 issue kecil menjadi 5 kartu", "Satu kartu paling banyak 6 issue.",
  ].map(t), [
    "4 issues merged", "1 more issue", "2 more issues", "Waiting for Pembayaran", "18 min", "5 h 10 min", "2 h", "Conflict in 3 files",
    "Stopped by the owner; its work stays in its folder → back to the backlog.", "Passed QA together with ISS-003.", "14 small issues become 5 cards", "A card holds at most 6 issues.",
  ]);
  assert.deepEqual([tIn("papan", "Antre"), tIn("model", "Dikerjakan"), tIn("macet", "Agen bekerja")], ["Queue", "Worked by", "Agents worked"]);
  setLang("id");
  assert.deepEqual(workflowActivity(["10:00:00 Semua proses dihentikan pemilik (3 sesi)", "10:01:00 ISS-004: pemeriksaan akhir untuk gabungan semua issue di dev/toko", "10:02:00 ISS-001, ISS-002 digabung menjadi satu kartu oleh pemilik"], ["ISS-004"]).map((l) => l.event).sort(),
    ["Issue digabung menjadi satu kartu", "Pemeriksaan akhir ditambahkan", "Semua proses dihentikan"]);
});
