import assert from "node:assert/strict";
import { test } from "node:test";
import { imagePasteKey, onlyPicture } from "../src/domains/session/model/image-paste.ts";

test("each CLI gets its own paste-image key; a shell gets none", () => {
  assert.equal(imagePasteKey({ id: "claude" }), "\x1bv");
  assert.equal(imagePasteKey({ id: "codex" }), "\x16");
  assert.equal(imagePasteKey({ id: "opencode@20.18.1" }), "\x16");
  assert.equal(imagePasteKey({ id: "pwsh", shell: true }), null);
  assert.equal(imagePasteKey({ id: "ssh:box" }), null);
  assert.equal(imagePasteKey(undefined), null);
});

test("a screenshot is a picture; copied text with a picture stays text", () => {
  const png = { kind: "file", type: "image/png" };
  assert.ok(onlyPicture({ types: ["Files"], items: [png] }));
  assert.ok(onlyPicture({ types: ["text/html", "Files"], items: [{ kind: "string", type: "text/html" }, png] }));
  assert.ok(!onlyPicture({ types: ["text/plain", "Files"], items: [{ kind: "string", type: "text/plain" }, png] }));
  assert.ok(!onlyPicture({ types: ["text/plain"], items: [{ kind: "string", type: "text/plain" }] }));
  assert.ok(!onlyPicture(null));
});
