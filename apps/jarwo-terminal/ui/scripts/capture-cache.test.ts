import assert from "node:assert/strict";
import { test } from "node:test";
import { CaptureCache } from "../src/shared/helpers/capture-cache.ts";

test("pending and cached reads are shared; least recent captures are evicted", async () => {
  const calls: string[] = [];
  const cache = new CaptureCache(async (path) => { calls.push(path); return path; }, 2);
  const first = cache.get("a");
  assert.equal(cache.get("a"), first);
  await first;
  await cache.get("b");
  await cache.get("a");
  await cache.get("c");
  await cache.get("b");
  assert.deepEqual(calls, ["a", "b", "c", "b"]);
});

test("string byte budget evicts old entries and never retains an oversized capture", async () => {
  const calls: string[] = [];
  const cache = new CaptureCache(async (path) => { calls.push(path); return path === "large" ? "x".repeat(100) : "xxxx"; }, 8, 12);
  await cache.get("a");
  await cache.get("b");
  await cache.get("a");
  await cache.get("large");
  await cache.get("large");
  assert.deepEqual(calls, ["a", "b", "a", "large", "large"]);
});

test("a late response cannot refill a cleared cache or overwrite a newer read", async () => {
  const readers: ((value: string) => void)[] = [];
  const cache = new CaptureCache(() => new Promise((resolve) => readers.push(resolve)), 2);
  const old = cache.get("a");
  cache.clear();
  const recent = cache.get("a");
  readers[1]("recent");
  assert.equal(await recent, "recent");
  readers[0]("old");
  await old;
  assert.equal(await cache.get("a"), "recent");
  cache.clear();
  const next = cache.get("a");
  assert.equal(readers.length, 3);
  readers[2]("next");
  await next;
});

test("failed reads are released so a capture can be retried", async () => {
  let calls = 0;
  const cache = new CaptureCache(async () => { if (!calls++) throw Error("missing"); return "ok"; });
  await assert.rejects(cache.get("a"), /missing/);
  assert.equal(await cache.get("a"), "ok");
});
