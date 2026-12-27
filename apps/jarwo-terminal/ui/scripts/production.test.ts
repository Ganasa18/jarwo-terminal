import assert from "node:assert/strict";
import { test } from "node:test";
import { clock, sceneAt, sceneRequest, scenesOf, startOf, videoOf } from "../src/domains/production/model/video.ts";

const scenes = [{ name: "A", about: "", from: 0, frames: 45 }, { name: "B", about: "", from: 45, frames: 60 }];

test("a step names its video only when the tool itself said so", () => {
  assert.equal(videoOf("mcp__jarwo-terminal__produksi_video", "[video:t1a2]\nid: t1a2"), "t1a2");
  assert.equal(videoOf("produksi_video", "[video:t1a2]\nRendering"), "t1a2");
  assert.equal(videoOf("jarwo-terminal.produksi_video", "[video:t1a2]"), "t1a2");
  assert.equal(videoOf("Read", "[video:t1a2]"), null);
  assert.equal(videoOf("produksi_video", "see [video:t1a2]"), null);
  assert.equal(videoOf("produksi_video", "[video:../x]"), null);
  assert.equal(videoOf("not_produksi_videos", "[video:t1a2]"), null);
});

test("jumping to a scene lands in it, and its last frame is still its own", () => {
  const p = { scenes, fps: 30 };
  scenes.forEach((s, i) => {
    assert.equal(sceneAt(p, startOf(s, 30)), i);
    assert.equal(sceneAt(p, (s.from + s.frames - 1) / 30), i);
  });
  assert.equal(sceneAt(p, 99), 1);
});

test("a version from an older plan gets no scene bars", () => {
  const v = { n: 1, draft: false, width: 1, height: 1, frames: 105, sound: false, bytes: 1, at: 1 };
  assert.equal(scenesOf({ scenes, versions: [v] }, v).length, 2);
  assert.equal(scenesOf({ scenes, versions: [v] }, { ...v, frames: 90 }).length, 0);
});

test("times and the message about a scene", () => {
  assert.deepEqual([0, 9.9999999, 71.2, 600].map(clock), ["0:00", "0:10", "1:11", "10:00"]);
  const ref = { title: "Iklan", number: 3, name: "Panas", from: "0:10", to: "0:15", thumb: "" };
  assert.equal(sceneRequest(ref, "terangkan", "id"), '[Video "Iklan", adegan 3 "Panas", 0:10 sampai 0:15] terangkan');
  assert.equal(sceneRequest(ref, "brighter", "en"), '[Video "Iklan", scene 3 "Panas", 0:10 to 0:15] brighter');
});
