// The request client: middleware order, errors, dedupe, and how calls reach the transport.
import assert from "node:assert/strict";
import test from "node:test";
import { ApiError } from "../src/shared/api/client/api-error.ts";
import { createClient, TERMINAL_CALL } from "../src/shared/api/client/create-client.ts";
import type { ApiRequest, Middleware } from "../src/shared/api/client/types.ts";
import { dedupeMiddleware } from "../src/shared/api/middleware/dedupe.ts";
import { errorMiddleware } from "../src/shared/api/middleware/error.ts";

test("middleware wrap the transport in order, outermost first", async () => {
  const seen: string[] = [];
  const mark = (name: string): Middleware => async (req, next) => {
    seen.push(`${name}>`);
    const reply = await next(req);
    seen.push(`<${name}`);
    return reply;
  };
  const client = createClient({ transport: async () => { seen.push("transport"); return 1; }, middleware: [mark("a"), mark("b")] });
  assert.equal(await client.call<number>("state"), 1);
  assert.deepEqual(seen, ["a>", "b>", "transport", "<b", "<a"]);
});

test("window methods go through terminal_call, other commands by their own name", async () => {
  const sent: ApiRequest[] = [];
  const client = createClient({ transport: async (req) => { sent.push(req); return null; } });
  await client.call("spawn", { agent: "claude" });
  await client.command("agent_hook_answer", { requestId: "1", decision: "allow" });
  assert.deepEqual(sent.map((r) => [r.command, r.method, r.params]), [
    [TERMINAL_CALL, "spawn", { agent: "claude" }],
    ["agent_hook_answer", "agent_hook_answer", { requestId: "1", decision: "allow" }],
  ]);
});

test("a backend failure becomes an ApiError that still reads as the backend's words", async () => {
  const client = createClient({ transport: async () => { throw "konflik"; }, middleware: [errorMiddleware()] });
  const error = await client.call("file_write").catch((e: unknown) => e);
  assert.ok(error instanceof ApiError);
  assert.equal(error.method, "file_write");
  // Views compare String(error) with the backend's message.
  assert.equal(String(error), "konflik");
  assert.equal(`${error}`, "konflik");
});

test("identical reads in flight share one reply; others do not", async () => {
  let calls = 0;
  const client = createClient({ transport: async () => { calls++; await new Promise((r) => setTimeout(r, 5)); return calls; }, middleware: [dedupeMiddleware()] });
  const [a, b] = await Promise.all([client.call("transcript", { id: "s1" }, { dedupe: true }), client.call("transcript", { id: "s1" }, { dedupe: true })]);
  assert.equal(a, b);
  assert.equal(calls, 1);
  await Promise.all([client.call("transcript", { id: "s1" }), client.call("transcript", { id: "s1" })]);
  assert.equal(calls, 3);
  // Once settled, the next read asks again.
  await client.call("transcript", { id: "s1" }, { dedupe: true });
  assert.equal(calls, 4);
});
