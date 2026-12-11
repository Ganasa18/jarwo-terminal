// Plugins at work: what they add to the window, a file editor's document, and
// a worker in its own Node process.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { test } from "node:test";
import { transform } from "sucrase";
import { editorsFor, keyOf, readContributions, shortcut } from "../src/domains/plugin/model/contributions.ts";
import { additions, mustAsk, permissions } from "../src/domains/plugin/model/permissions.ts";
import type { FrameDoc } from "../src/domains/plugin/model/frame-protocol.ts";
import { HostError, type Bridge } from "../src/plugin-frame/bridge.ts";
import { documentApi } from "../src/plugin-frame/document.ts";

// The frame code runs in a page.
Object.assign(globalThis, { window: globalThis });

const read = (contributes: Record<string, Record<string, unknown>[]>, worker = true, status = {}) =>
  readContributions({ plugins: [{ id: "a.b", name: "B", version: "1", origin: "http://p.localhost:1", worker, savesHook: false, contributes }], status });

test("only what a plugin wrote properly is taken", () => {
  const c = read({
    panels: [{ id: "main", title: "Board", entry: "./panel/index.html", icon: "rocket" }, { id: "out", entry: "../x.html" }, { id: "abs", entry: "C:/x.html" }, { entry: "x.html" }],
    commands: [{ id: "go", title: "Go" }, { id: "menu", title: "Menu", action: "view.tasks" }],
    keybindings: [{ command: "go", key: "Mod+Shift+K" }],
    statusBarItems: [{ id: "s", text: "Hi", command: "go" }, { id: "gone", text: "x" }],
    newFiles: [{ id: "n", title: "N", extension: ".draw", template: "t.draw" }, { id: "m", extension: "/../x" }],
  }, true, { "a.b/s": { text: "Now", tone: "success" }, "a.b/gone": { visible: false } });
  assert.deepEqual(c.panels.map((p) => [p.key, p.entry, p.icon]), [["a.b/main", "panel/index.html", "rocket"]]);
  assert.deepEqual(c.commands.map((x) => [x.id, x.shortcut]), [["go", "ctrl+shift+k"], ["menu", ""]]);
  assert.deepEqual(c.status.map((x) => [x.text, x.tone, x.left]), [["Now", "success", false]]);
  assert.deepEqual(c.newFiles.map((x) => x.id), ["n"]);
  // Without a worker only built-in actions can run.
  assert.deepEqual(read({ commands: [{ id: "go" }, { id: "menu", action: "view.tasks" }] }, false).commands.map((x) => x.id), ["menu"]);
});

test("shortcuts are read and pressed alike", () => {
  const press = (key: string, code: string, o: Partial<KeyboardEvent> = {}) => keyOf({ key, code, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...o });
  assert.equal(press("K", "KeyK", { ctrlKey: true, shiftKey: true }), shortcut("Mod+Shift+K"));
  assert.equal(press("!", "Digit1", { altKey: true, shiftKey: true }), shortcut("Alt+Shift+1"));
  assert.equal(shortcut("K"), "");
  assert.equal(shortcut("Shift+K"), "");
  assert.equal(shortcut("F9"), "f9");
});

test("a file opens in the editor that fits it best", () => {
  const { editors } = read({
    customEditors: [
      { id: "draw", entry: "e.html", extensions: [".excalidraw"] },
      { id: "long", entry: "e.html", extensions: [".flow.json"] },
      { id: "json", entry: "e.html", extensions: [".json"] },
      { id: "offer", entry: "e.html", extensions: [".zip"], priority: "option", contentKind: "bytes" },
    ],
  });
  const at = (p: string) => {
    const { list, first } = editorsFor(editors, p);
    return [list[0]?.id, first];
  };
  assert.deepEqual(at("a/b.excalidraw"), ["draw", true]);
  assert.deepEqual(at("x.flow.json"), ["long", true]);
  // Jarwo opens JSON itself.
  assert.deepEqual(at("x.json"), ["json", false]);
  assert.deepEqual(at("x.zip"), ["offer", false]);
  assert.deepEqual(at("x.txt"), [undefined, false]);
});

test("the owner is asked whenever there is something to allow", () => {
  const p = { kinds: ["themes"], capabilities: [] as string[], runs_code: false };
  assert.equal(mustAsk(p), false);
  assert.equal(mustAsk({ ...p, kinds: ["themes", "mcpServers"] }), true);
  assert.equal(mustAsk({ ...p, capabilities: ["agent:read"] }), true);
  assert.deepEqual(permissions(["agent:read", "agent:read", "constructor"]).map((x) => x.known), [true, false]);
  assert.equal(additions(["themes", "terminalThemes", "panels"]).length, 2);
});

/** A bridge over a document that lives here, as the window keeps it. */
function desk(text: string) {
  let doc: FrameDoc = { version: 1, readOnly: false, content: { kind: "text", text } };
  let hear: (d: FrameDoc) => void = () => {};
  const bridge = {
    flushers: new Set<() => unknown>(),
    doc: null,
    hear: (_: string, handler: (d: FrameDoc) => void) => ((hear = handler), { dispose() {} }),
    fail(message: string) {
      throw new Error(message);
    },
    async call(method: string, params: { baseVersion: number; content: FrameDoc["content"] }) {
      if (method === "document.get") return doc;
      if (params.baseVersion !== doc.version) throw new HostError("conflict", "x");
      doc = { ...doc, version: doc.version + 1, content: params.content };
      return { version: doc.version };
    },
  };
  return {
    bridge: bridge as unknown as Bridge,
    text: () => (doc.content.kind === "text" ? doc.content.text : ""),
    /** Written by another; told at once, or only found out on the next edit. */
    outside(next: string, tell = true) {
      doc = { ...doc, version: doc.version + 1, content: { kind: "text", text: next } };
      if (tell) hear(doc);
    },
  };
}

test("an editor's session sends, merges and gives way", async () => {
  const a = desk("one");
  const s = await documentApi(a.bridge).session<string>({ merge: (_base, outside, mine) => `${outside}+${mine}` });
  const seen: string[] = [];
  s.onReplace((v) => seen.push(v));
  s.change("two");
  s.change("three");
  await s.flush();
  assert.equal(a.text(), "three");
  a.outside("four", false);
  s.change("five");
  await s.flush();
  assert.equal(a.text(), "four+five");
  a.outside("six");
  assert.equal(s.value, "six");
  assert.deepEqual(seen, ["four+five", "six"]);

  const b = desk("one");
  const plain = await documentApi(b.bridge).session<string>();
  b.outside("theirs", false);
  plain.change("mine");
  await assert.rejects(plain.flush(), (e: HostError) => e.code === "conflict");
  assert.equal(plain.value, "theirs");
  assert.equal(b.text(), "theirs");
  // The window asks for what is left before it saves.
  assert.equal(b.bridge.flushers.size, 1);
});

test("a panel's TSX becomes JavaScript that imports from orca", () => {
  const { code } = transform("import { Text, type X } from 'orca'\nexport default function P(): unknown { return <><Text key=\"a\">hi</Text></> }", {
    transforms: ["typescript", "jsx"], jsxRuntime: "automatic", jsxImportSource: "orca", production: true, disableESTransforms: true, filePath: "p.tsx",
  });
  assert.match(code, /from "orca\/jsx-runtime"/);
  assert.doesNotMatch(code, /unknown|type X/);
});

test("a worker starts, answers, hears, calls Jarwo, and stops", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "jarwo-plugin-"));
  const main = path.join(dir, "main.mjs");
  writeFileSync(main, `
export default async function activate(orca) {
  console.log('hello from the plugin')
  orca.commands.register('go', async () => (await orca.storage.get('n')) + 1)
  orca.commands.register('bad', () => { throw Object.assign(new Error('no'), { code: 'conflict' }) })
  orca.panels.handle('echo', (input, { panel }) => ({ input, panel: panel.id }))
  orca.events.on('agent.status.changed', (e) => orca.panels.post('changed', e))
  orca.hooks.on('editor.save.before', (e, next) => next({ ...e, text: e.text + '!' }))
}`);
  const child = spawn(process.execPath, [path.resolve(import.meta.dirname, "../../src/domains/plugin/runtime.mjs")], { stdio: ["pipe", "pipe", "inherit"] });
  const got: Record<string, unknown>[] = [];
  let wake: () => void = () => {};
  const say = (message: object) => child.stdin.write(`${JSON.stringify(message)}\n`);
  createInterface({ input: child.stdout }).on("line", (line) => {
    const m = JSON.parse(line) as Record<string, unknown>;
    if (m.t === "call") say({ t: "res", id: m.id, ok: true, value: { value: 41 } });
    got.push(m);
    wake();
  });
  const until = async (fits: (m: Record<string, unknown>) => boolean) => {
    for (let found; ; await new Promise<void>((done) => (wake = done))) if ((found = got.find(fits))) return found;
  };
  try {
    say({ t: "start", main, api: { major: 1, minor: 10 }, methods: ["storage.get"], capabilities: ["storage:own"] });
    await until((m) => m.t === "ready");
    assert.ok(got.some((m) => m.t === "log" && m.text === "hello from the plugin"));
    say({ t: "req", id: 1, kind: "command", name: "go", input: null });
    assert.equal((await until((m) => m.t === "res" && m.id === 1)).value, 42);
    say({ t: "req", id: 2, kind: "command", name: "bad", input: null });
    assert.deepEqual((await until((m) => m.id === 2 && m.t === "res")).error, { code: "conflict", message: "no" });
    say({ t: "req", id: 3, kind: "panel", name: "echo", input: { a: 1 }, panel: { id: "f1" } });
    assert.deepEqual((await until((m) => m.id === 3 && m.t === "res")).value, { input: { a: 1 }, panel: "f1" });
    say({ t: "req", id: 4, kind: "hook", name: "editor.save.before", input: { text: "x" } });
    assert.deepEqual((await until((m) => m.id === 4 && m.t === "res")).value, { event: { text: "x!" } });
    say({ t: "event", name: "agent.status.changed", payload: { state: "done" } });
    assert.deepEqual((await until((m) => m.t === "post")).payload, { state: "done" });
    const ended = new Promise((done) => child.on("exit", done));
    child.stdin.end();
    assert.equal(await ended, 0);
  } finally {
    child.kill();
    rmSync(dir, { recursive: true, force: true });
  }
});
