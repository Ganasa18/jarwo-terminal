// Uji fitur: steps in order, and where they sit on the video.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { FeatureTest } from "@shared/api/feature-test-types";
import { dollars, hold, screens } from "@domains/qa/model/auto-test";
import { clock, onVideo, recentRuns, stepRows } from "@domains/qa/model/feature-test";

const run = (state: FeatureTest["state"]) => ({ state, steps: [{ name: "a", ok: true, at: 1000 }, { name: "b", ok: false, at: 2000 }], waiting: ["c", "d"] }) as unknown as FeatureTest;

test("the first step not reported is the one being done, only while it runs", () => {
  assert.deepEqual(stepRows(run("berjalan")).map((r) => r.kind), ["ok", "bad", "now", "wait"]);
  assert.deepEqual(stepRows(run("kurang")).map((r) => r.kind), ["ok", "bad", "wait", "wait"]);
});

test("the list keeps the newest try of the latest tests, what runs and what is looked at", () => {
  const runs = ["a", "a", "b", "c", "d", "e", "f", "g", "a"].map((title, i) => ({ id: `${title}${i}`, title, state: i === 7 ? "berjalan" : "gagal" })) as unknown as FeatureTest[];
  const ids = (chosen: string) => recentRuns(runs, chosen).map((r) => r.id);
  assert.deepEqual(ids("a0"), ["a0", "b2", "c3", "d4", "e5", "f6", "g7"]);
  assert.deepEqual(ids("a8"), ["a0", "b2", "c3", "d4", "e5", "f6", "g7", "a8"]);
});

test("a step is placed on a video that ended with its file", () => {
  assert.equal(onVideo(4000, { ended: null }, 0), 4);
  assert.equal(onVideo(4000, { ended: 10_000 }, 0), null, "length not known yet");
  assert.equal(onVideo(4000, { ended: 10_000 }, 8), 2);
  assert.equal(onVideo(1000, { ended: 10_000 }, 8), null, "before the video began");
  assert.equal(clock(72_900), "1.12");
});

test("an automatic test says what each worker does and why the rest did not run", () => {
  const auto = { workers: { c: { status: "berjalan", langkah: 3, oleh: "jev", apa: { aksi: "isi", di: { role: "input", name: "Phone number *" } } }, d: { status: "berjalan", langkah: 1, oleh: "aturan", apa: { aksi: "tunggu" } } }, needs: { e: ["d"] } };
  const live = { state: "berjalan", steps: [{ name: "a", ok: true, at: 1 }], waiting: ["c", "d", "e"], auto } as unknown as FeatureTest;
  assert.deepEqual(stepRows(live).map((r) => [r.kind, r.notes]), [["ok", undefined], ["now", ['mengisi "Phone number"', "langkah 3", "pilihan Jev"]], ["now", ["menunggu halaman", "langkah 1"]], ["wait", ["menunggu d"]]]);
  const steps = ['FAIL: Saved once: 0 data tersimpan, seharusnya 1', 'BLOCKED: butuh "A: b" lulus dulu', "TIMEOUT: waktu skenario habis", "INCONCLUSIVE: batas tercapai: jumlah langkah", "BLOCKED: /x tidak terbuka: ERR"].map((detail, i) => ({ name: `s${i}`, ok: false, at: 1, detail }));
  const done = { state: "gagal", steps, waiting: [], auto } as unknown as FeatureTest;
  assert.deepEqual(stepRows(done).map((r) => [r.kind, r.notes]), [
    ["bad", ["0 data tersimpan, seharusnya 1"]], ["wait", ["tidak dijalankan: butuh A: b lulus"]], ["bad", ["waktu habis"]],
    ["bad", ["tidak pasti", "batas tercapai: jumlah langkah"]], ["bad", ["terhalang", "/x tidak terbuka: ERR"]],
  ]);
  assert.equal(dollars(0.00023456, "id"), "$0,00023");
});

test("screens show side by side only while two or more workers have one", () => {
  const worker = (pekerja: number, gambar?: string, status = "berjalan") => ({ status, pekerja, langkah: 2, gambar });
  const of = (workers: object, state = "berjalan") => screens({ state, auto: { workers }, pictures: [{ file: "1.jpg", at: 0, stamp: 5 }, { file: "2.jpg", at: 0, stamp: 6 }] } as unknown as FeatureTest).map((s) => [s.name, s.file, s.stamp]);
  assert.deepEqual(of({ b: worker(2, "2.jpg"), a: worker(1, "1.jpg"), c: worker(3) }), [["a", "1.jpg", 5], ["b", "2.jpg", 6]]);
  assert.deepEqual(of({ a: worker(1, "1.jpg"), b: worker(2, "2.jpg", "PASS") }), []);
  assert.deepEqual(of({ a: worker(1, "1.jpg"), b: worker(2, "gone.jpg") }), []);
  assert.deepEqual(of({ a: worker(1, "1.jpg"), b: worker(2, "2.jpg") }, "gagal"), []);
});

test("a worker keeps its screen between two scenarios, and the view stays until the run ends", () => {
  const run = (workers: Record<string, number>, state = "berjalan") => ({
    state, pictures: [{ file: "1.jpg", at: 0, stamp: 5 }],
    auto: { workers: Object.fromEntries(Object.entries(workers).map(([n, pekerja]) => [n, { status: "berjalan", pekerja, langkah: 1, gambar: "1.jpg" }])) },
  }) as unknown as FeatureTest;
  const seen = (h: ReturnType<typeof hold>) => h.map((s) => `${s.worker} ${s.name}`);
  assert.deepEqual(hold([], run({ a: 1 }), 0), []);
  const two = hold([], run({ a: 1, b: 2 }), 0);
  assert.deepEqual(seen(two), ["1 a", "2 b"]);
  const gap = hold(two, run({ b: 2 }), 1000);
  assert.deepEqual(seen(gap), ["1 a", "2 b"]);
  assert.deepEqual(seen(hold(gap, run({ c: 1, b: 2 }), 2000)), ["1 c", "2 b"]);
  assert.deepEqual(seen(hold(gap, run({ b: 2 }), 5000)), ["2 b"]);
  assert.deepEqual(hold(gap, run({ b: 2 }, "lulus"), 1500), []);
});
