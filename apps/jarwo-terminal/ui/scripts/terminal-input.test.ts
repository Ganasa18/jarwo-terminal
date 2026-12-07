import assert from "node:assert/strict";
import { test } from "node:test";
import { InputQueue } from "../src/domains/session/model/input-queue.ts";

function gate() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => { resolve = r; });
  return { promise, resolve };
}

test("one session preserves input order while another can still type", async () => {
  const blocked = gate();
  const sent: string[] = [];
  const queue = new InputQueue(async (id, data) => {
    sent.push(`${id}:${data}`);
    if (data === "a") await blocked.promise;
  });
  const a = queue.write("one", "a");
  const b = queue.write("one", "b");
  await queue.write("two", "x");
  assert.deepEqual(sent, ["one:a", "two:x"]);
  blocked.resolve();
  await Promise.all([a, b]);
  assert.deepEqual(sent, ["one:a", "two:x", "one:b"]);
});

test("large pasted text is chunked without corrupting surrogate pairs", async () => {
  const parts: string[] = [];
  const queue = new InputQueue(async (_id, data) => { parts.push(data); });
  const paste = "a".repeat(16_384 - 1) + "😀" + "b".repeat(40_000);
  await queue.write("one", paste);
  assert.equal(parts.join(""), paste);
  assert.ok(parts.every((p) => p.length <= 16_384 && !/[\uD800-\uDBFF]$/.test(p)));
});

test("pending input is bounded and capacity returns after delivery", async () => {
  const blocked = gate();
  const queue = new InputQueue(async () => blocked.promise);
  const large = queue.write("one", "a".repeat(1024 * 1024));
  await assert.rejects(queue.write("one", "b"), /penuh/);
  blocked.resolve();
  await large;
  await queue.write("one", "b");
});

test("write failure rejects queued input without replaying; later input can retry", async () => {
  const blocked = gate();
  const sent: string[] = [];
  const queue = new InputQueue(async (_id, data) => {
    sent.push(data);
    if (data === "bad") { await blocked.promise; throw new Error("pipe closed"); }
  });
  const first = assert.rejects(queue.write("one", "bad"), /pipe closed/);
  const second = assert.rejects(queue.write("one", "must not run"), /dibatalkan/);
  blocked.resolve();
  await Promise.all([first, second]);
  await queue.write("one", "retry");
  assert.deepEqual(sent, ["bad", "retry"]);
});

test("stop cancels queued input and the remaining chunks of a paste", async () => {
  const blocked = gate();
  const parts: string[] = [];
  const queue = new InputQueue(async (_id, data) => { parts.push(data); await blocked.promise; });
  const paste = assert.rejects(queue.write("one", "a".repeat(32_768)), /dibatalkan/);
  const tail = assert.rejects(queue.write("one", "tail"), /dibatalkan/);
  await Promise.resolve();
  queue.cancel("one");
  blocked.resolve();
  await Promise.all([paste, tail]);
  assert.deepEqual(parts, ["a".repeat(16_384)]);
  await queue.write("one", "new process");
  assert.equal(parts.at(-1), "new process");
});

test("tiny input events also have a bounded queue", async () => {
  const blocked = gate();
  const queue = new InputQueue(async () => blocked.promise);
  const pending = Array.from({ length: 2048 }, () => queue.write("one", "x"));
  await assert.rejects(queue.write("one", "x"), /penuh/);
  blocked.resolve();
  await Promise.all(pending);
  await queue.write("one", "capacity returned");
});
