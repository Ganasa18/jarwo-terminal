import assert from "node:assert/strict";
import { test } from "node:test";
import { insertMention, mentionOf, mentionQuery, pathForAgent, toBase64, withAttachments } from "../src/domains/session/model/attach.ts";

test("paths and mentions are quoted only when they have spaces", () => {
  assert.equal(pathForAgent("C:/a/shot.png"), "C:/a/shot.png");
  assert.equal(pathForAgent("C:/my docs/shot.png"), '"C:/my docs/shot.png"');
  assert.equal(mentionOf("src/a.rs"), "@src/a.rs");
  assert.equal(mentionOf("my docs/a.md"), '@"my docs/a.md"');
  assert.equal(withAttachments(" lihat ini ", ["C:/a.png", "C:/b c.txt"]), 'lihat ini C:/a.png "C:/b c.txt"');
  assert.equal(withAttachments("", ["C:/a.png"]), "C:/a.png");
});

test("an @query is found before the caret, not inside a word or an email", () => {
  assert.deepEqual(mentionQuery("cek @src/ba", 11), { start: 4, query: "src/ba" });
  assert.deepEqual(mentionQuery("@", 1), { start: 0, query: "" });
  assert.equal(mentionQuery("mail a@b.com", 12), null);
  assert.equal(mentionQuery("cek @src done", 13), null);
  const r = insertMention("cek @ba lalu", 4, 7, "src/backup.rs");
  assert.deepEqual(r, { text: "cek @src/backup.rs  lalu", caret: 19 });
});

test("bytes become base64 in chunks", () => {
  assert.equal(toBase64(new TextEncoder().encode("png")), "cG5n");
  const big = new Uint8Array(100_000).fill(65);
  assert.equal(atob(toBase64(big)).length, 100_000);
});
