// Uji fitur: steps in order, and where they sit on the video.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { FeatureTest } from "@shared/api/feature-test-types";
import { clock, onVideo, stepRows } from "@domains/qa/model/feature-test";

const run = (state: FeatureTest["state"]) => ({ state, steps: [{ name: "a", ok: true, at: 1000 }, { name: "b", ok: false, at: 2000 }], waiting: ["c", "d"] }) as unknown as FeatureTest;

test("the first step not reported is the one being done, only while it runs", () => {
  assert.deepEqual(stepRows(run("berjalan")).map((r) => r.kind), ["ok", "bad", "now", "wait"]);
  assert.deepEqual(stepRows(run("kurang")).map((r) => r.kind), ["ok", "bad", "wait", "wait"]);
});

test("a step is placed on a video that ended with its file", () => {
  assert.equal(onVideo(4000, { ended: null }, 0), 4);
  assert.equal(onVideo(4000, { ended: 10_000 }, 0), null, "length not known yet");
  assert.equal(onVideo(4000, { ended: 10_000 }, 8), 2);
  assert.equal(onVideo(1000, { ended: 10_000 }, 8), null, "before the video began");
  assert.equal(clock(72_900), "1.12");
});
