// Run from apps/jarwo-terminal/ui:
// node node_modules/tsx/dist/cli.mjs ../../../scripts/verify-input-queue.ts
import assert from "node:assert/strict";
import { InputQueue } from "../apps/jarwo-terminal/ui/src/domains/session/model/input-queue.ts";

async function check() {
  const events: string[] = [];
  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  const queue = new InputQueue(async (_id, data) => { events.push(data); }, async (_id, text) => {
    events.push(`paste:${text}`);
    await held;
    events.push("enter");
  });
  const prompt = queue.submit("session", "blueprint");
  const typed = queue.write("session", "next input");
  await Promise.resolve();
  assert.deepEqual(events, ["paste:blueprint"]);
  release();
  await Promise.all([prompt, typed]);
  assert.deepEqual(events, ["paste:blueprint", "enter", "next input"]);

  const attempted: string[] = [];
  const failed = new InputQueue(async (_id, data) => { attempted.push(data); }, async () => { throw new Error("PTY closed"); });
  const failure = failed.submit("session", "message");
  const after = failed.write("session", "must not be sent");
  const result = await Promise.allSettled([failure, after]);
  assert.ok(result.every((r) => r.status === "rejected"));
  assert.deepEqual(attempted, []);
  console.log("Prompt queue OK: atomic paste/Enter ordering and cancellation after delivery failure.");
}
void check();
