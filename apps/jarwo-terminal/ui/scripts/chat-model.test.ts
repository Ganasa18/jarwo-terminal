import assert from "node:assert/strict";
import { test } from "node:test";
import { delta, editDiff, fileDeltas, ownerMessage, sentName, summarize, type ToolItem } from "../src/domains/session/model/chat-model.ts";
import { unseen, useTranscript } from "../src/domains/session/hooks/use-transcript.ts";
import { relativePreviewPath } from "../src/app/layout/file-preview.ts";

test("pending screenshot messages show pictures immediately and can roll back", () => {
  const transcript = useTranscript({} as never, "chat", {} as never);
  const pics = ["data:image/png;base64,AAAA"];
  const discard = transcript.addOwn("cek", pics);
  assert.deepEqual(transcript.items, [{ k: "user", text: "cek", pics }]);
  discard();
  assert.deepEqual(transcript.items, []);
  transcript.addOwn("", pics);
  assert.deepEqual(transcript.items, [{ k: "user", text: "", pics }]);
});

test("a message sent while the agent works stays until the conversation holds it", () => {
  const own = (text: string, at: number) => ({ item: { k: "user" as const, text }, at });
  const sent = [own("cek ini\nlagi", 100_000), own("cek ini\nlagi", 101_000)];
  assert.equal(unseen(sent, [{ k: "user", text: "cek ini lagi", at: 20_000 }]).length, 2, "an older twin does not count");
  assert.deepEqual(unseen(sent, [{ k: "user", text: "cek ini lagi", at: 100_200 }]), [sent[1]]);
  const transcript = useTranscript({ session: () => ({ state: "busy", alive: true }) } as never, "chat", {} as never);
  transcript.addOwn("antre");
  transcript.addOwn("/usage", [], true);
  assert.deepEqual(transcript.queued, [{ k: "user", text: "antre" }]);
  assert.deepEqual(transcript.items, [{ k: "user", text: "/usage" }], "a CLI command does not wait");
});

test("a pause in the terminal does not end a turn the conversation says is open", async () => {
  const session = { state: "idle", alive: true };
  let frame: object = { source: "jsonl", version: "1", items: [], working: true, stalled: false };
  const store = { session: () => session, backend: { transcript: async () => frame } };
  let polled = () => {};
  const events = { isConnected: () => true, changed: () => polled(), gone: () => {} };
  Object.assign(globalThis, { window: { setTimeout: () => 1, clearTimeout: () => {} } });
  const transcript = useTranscript(store as never, "chat", events);
  const poll = async (next: object) => { frame = next; await new Promise((r) => setImmediate(r)); transcript.refresh(); await new Promise((r) => setImmediate(r)); };
  transcript.start();
  await new Promise((r) => setImmediate(r));
  assert.equal(transcript.working, true);
  let changes = 0;
  polled = () => { changes++; };
  await poll({ source: "jsonl", version: "1", unchanged: true, stalled: true });
  assert.deepEqual([transcript.working, changes], [false, 1], "a silent terminal ends it, and the chat redraws");
  await poll({ source: "jsonl", version: "2", items: [], working: false, stalled: false });
  assert.equal(transcript.working, false);
  transcript.stop();
});

test("file previews resolve the exact path inside the session or its git root", () => {
  assert.equal(relativePreviewPath("D:/Repo", "d:\\Repo\\src\\A.rs"), "src/A.rs");
  assert.equal(relativePreviewPath("/repo", "/repo/sub/file.ts"), "sub/file.ts");
  assert.equal(relativePreviewPath("/repo", "/repo2/file.ts"), null);
  assert.equal(relativePreviewPath("/repo", "/repo/../private"), null);
});

test("phone uploads and desktop pastes share one gallery without duplicate paths", () => {
  const a = "D:\\Orange Pi\\.jarwo\\attachments\\1-phone.jpg";
  const b = "/tmp/my project/.jarwo/attachments/2-phone.PNG";
  const line = (path: string) => 'Gambar terlampir dari HP: "' + path + '"';
  assert.deepEqual(ownerMessage("cek\r\n\r\n" + line(a) + "\r\n" + line(b), ["pc.png", a]),
    { words: "cek", pictures: ["pc.png", a, b], files: [] });
  assert.deepEqual(ownerMessage(line(a)), { words: "", pictures: [a], files: [] });
  assert.deepEqual(ownerMessage("", [a]), { words: "", pictures: [a], files: [] });
  for (const text of ["contoh " + line(a), line("/tmp/private.png"), line(a + ".txt")]) {
    assert.deepEqual(ownerMessage(text), { words: text, pictures: [], files: [] });
  }
});

test("documents sent from the phone show by name, not as a path in the message", () => {
  const doc = "D:\\Toko Baru\\.jarwo\\attachments\\1798122885495-Syarat - baru.docx";
  const line = `File terlampir dari HP: "${doc}"`;
  assert.deepEqual(ownerMessage(`cek ini\n\n${line}`), { words: "cek ini", pictures: [], files: [doc] });
  assert.equal(sentName(doc), "Syarat - baru.docx");
  assert.equal(ownerMessage(`contoh ${line}`).files.length, 0);
});

const tool = (name: string, input: unknown, result = "ok"): ToolItem => ({ k: "tool", name, text: typeof input === "string" ? input : JSON.stringify(input), result });

test("a changed file shows the agent's own edits, unless one was cut off", () => {
  const write = tool("Write", { file_path: "C:/m/a.md", content: "one\ntwo\n" });
  const edit = tool("Edit", { file_path: "C:/m/a.md", old_string: "two", new_string: "three" });
  const other = tool("Edit", { file_path: "C:/m/b.md", old_string: "x", new_string: "y" });
  assert.equal(editDiff([write, other, edit], "C:/m/a.md"), "+one\n+two\n\n-two\n+three");
  const cut = tool("Write", '{"file_path":"C:/m/a.md","content":"one\\ntw\n…');
  assert.equal(editDiff([edit, cut], "C:/m/a.md"), "");
});

test("an edit counts the lines it put in and took out", () => {
  assert.deepEqual(delta(tool("Edit", { file_path: "a.rs", old_string: "x\ny", new_string: "x\ny\nz" })), { add: 3, del: 2 });
  assert.deepEqual(delta(tool("Write", { file_path: "b.rs", content: "1\n2\n3\n" })), { add: 3, del: 0 });
  assert.deepEqual(delta(tool("MultiEdit", { file_path: "c.rs", edits: [{ old_string: "a", new_string: "b" }, { old_string: "c", new_string: "d\ne" }] })), { add: 3, del: 2 });
  assert.deepEqual(delta(tool("apply_patch", { input: "*** Update File: d.rs\n@@\n-old\n+new\n+more" })), { add: 2, del: 1 });
  // A cut-off input and a read tell nothing.
  assert.equal(delta(tool("Edit", '{"file_path":"a.rs","old_str')), null);
  assert.equal(delta(tool("Read", { file_path: "a.rs" })), null);
});

test("a run of steps in one line", () => {
  const s = summarize([
    tool("Read", { file_path: "a.rs" }),
    tool("Read", { file_path: "a.rs" }),
    tool("Edit", { file_path: "a.rs", old_string: "x", new_string: "y" }),
    tool("Bash", { command: "cargo test" }),
    tool("Grep", { pattern: "card-gap" }),
  ]);
  assert.deepEqual(s, { steps: 5, read: 1, edited: 1, shell: 1, search: 1, agents: 0, looks: 0, add: 1, del: 1 });
});

test("changed files add up per file, newest last", () => {
  const rows = fileDeltas([
    tool("Edit", { file_path: "a.rs", old_string: "x", new_string: "y\nz" }),
    tool("Write", { file_path: "b.rs", content: "1" }),
    tool("Edit", { file_path: "a.rs", old_string: "q", new_string: "r" }),
  ]);
  assert.deepEqual(rows, [{ path: "b.rs", add: 1, del: 0 }, { path: "a.rs", add: 3, del: 2 }]);
});

test("a write cut off before its path names no file", () => {
  const cut = (text: string): ToolItem => ({ k: "tool", name: "Write", text, result: "" });
  assert.deepEqual(fileDeltas([cut('{"content":"for (const p of [\\"a\\", permiss…')]), []);
  assert.deepEqual(fileDeltas([cut('{"file_path":"D:/p/uji.mjs","content":"for (const…')]).map((f) => f.path), ["D:/p/uji.mjs"]);
});
