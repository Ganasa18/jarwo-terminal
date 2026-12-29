import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { reviewRetry, waitReason } from "../src/domains/pipeline/model/wait-reason";
import { setLang, t } from "../src/shared/i18n/index.ts";

Object.assign(globalThis, {
  Node: { TEXT_NODE: 3, ELEMENT_NODE: 1, DOCUMENT_FRAGMENT_NODE: 11 },
  document: { documentElement: { lang: "id" }, body: { nodeType: 9 } },
});

const review = (...notes: string[]) => ({ status: "review" as const, notes });
const blocked = (...notes: string[]) => ({ status: "terblokir" as const, notes });
const START = "Dijalankan orchestrator di sesi t1.";

test("a card in Review says why it waits for the owner", () => {
  // The three cards of Produksi Video that stood still (2026-12-27).
  const changed = waitReason(review(START, "Done.", "PASS | cargo test | ok\nPeriksa alasan perubahan validasi di apps/jarwo-terminal/src/domains/production/plan/tests.rs sebelum menyetujui."));
  assert.deepEqual([changed?.short, changed?.file], ["Agen mengubah tes lama", "apps/jarwo-terminal/src/domains/production/plan/tests.rs"]);
  assert.equal(waitReason(review(START, "Hasil tes wajib belum dilaporkan. Periksa sebelum menyetujui.\nMerged."))?.short, "Hasil tes belum dilaporkan");
  assert.equal(waitReason(review(START, "Done.", "AI reviewer tidak merespons.", "Pemilik memindahkan ke review."))?.short, "Kamu memindahkannya ke Review");
  assert.equal(waitReason(review("PASS | a | b\nPeriksa alasan perubahan validasi di docs/spec/x/work_breakdown.md sebelum menyetujui."))?.short, "Agen mengubah aturan proyek");
});

test("an ordinary report, an earlier round and a running AI review give no reason", () => {
  assert.equal(waitReason(review(START, "PASS | npm test | ok")), null);
  assert.equal(waitReason(review("Hasil tes wajib belum dilaporkan. Periksa sebelum menyetujui.", "Pemilik meminta revisi: jalankan tes", "PASS | npm test | ok")), null);
  assert.equal(waitReason({ ...review("Pemilik memindahkan ke review."), ai_waiting: true }), null);
  assert.equal(waitReason({ ...review("Pemilik memindahkan ke review."), reviewer: "r1" }), null);
});

test("a blocked card says what stopped it", () => {
  assert.equal(waitReason(blocked(START, "AI reviewer tidak merespons; AI review sudah diulang 2 kali."))?.short, "AI reviewer 3× berhenti tanpa hasil");
  assert.equal(waitReason(blocked(START, "Perlu keputusan atau perbaikan lingkungan dari pemilik.\nREQUIREMENT | Which tax region applies?"))?.short, "Agen butuh keputusanmu");
  assert.equal(waitReason(blocked(START, "Tes Jarwo gagal (kode 1): npm test"))?.short, "Tes Jarwo gagal");
  assert.equal(waitReason(blocked(START, "something new")), null);
});

test("a repeated AI review says which try it is", () => {
  const card = (note: string) => ({ ai_waiting: true, notes: [note] });
  assert.equal(reviewRetry(card("AI reviewer tidak merespons → AI review diulang di sesi baru (1/2).")), "Diulang 1 dari 2, reviewer sebelumnya berhenti");
  assert.equal(reviewRetry(card("batas pemakaian agen tercapai → AI review diulang di sesi baru (3/12).")), "Diulang 3 dari 12, menunggu batas pemakaian pulih");
  assert.equal(reviewRetry(card("batas pemakaian agen tercapai → AI review diulang di sesi baru setelah 40 menit (3/12).")), "Diulang 3 dari 12, menunggu batas pemakaian pulih");
  assert.equal(reviewRetry(card("PASS | a | b")), "");
});

test("every reason has English", () => {
  setLang("en");
  const source = readFileSync(new URL("../src/domains/pipeline/model/wait-reason.ts", import.meta.url), "utf8");
  const words = [...source.matchAll(/say\(([^\n]+)\)\]?,?$/gm)].flatMap(([, args]) => [...args.matchAll(/"([^"]+)"/g)].map((m) => m[1]));
  assert.ok(words.length > 50, String(words.length));
  for (const word of [...words, "AI reviewer 3× berhenti tanpa hasil", "Diulang 1 dari 2, reviewer sebelumnya berhenti", "Kenapa butuh kamu"]) assert.notEqual(t(word), word, word);
  setLang("id");
});
