// The page's line to the window: calls and their answers, and what the window
// sends by itself. Shared by `window.orca` and the `orca` module.
import { INIT, type FrameDoc, type FrameInit, type FromFrame, type ToFrame } from "@domains/plugin/model/frame-protocol";

type Handler = (payload: never) => unknown;
export interface Disposable {
  dispose(): void;
}

export interface Bridge {
  init: FrameInit;
  scheme: "light" | "dark";
  call(method: string, params?: unknown, options?: { signal?: AbortSignal; timeoutMs?: number }): Promise<unknown>;
  /** The window's own news: "theme", "visible", "workspace", "doc", "post:<name>", "change:<what>", "event:<name>". */
  hear(channel: string, handler: (payload: never) => unknown): Disposable;
  send(message: FromFrame): void;
  fail(message: string): void;
  /** Work to finish before the document is saved. */
  flushers: Set<() => unknown>;
  doc: FrameDoc | null;
}

/** Where frame.js leaves the bridge for orca.js. */
export const BRIDGE = Symbol.for("jarwo.orca-frame");

export class HostError extends Error {
  retryable: boolean;
  constructor(public code: string, message: string) {
    super(message);
    this.name = "HostCallError";
    this.retryable = ["rate_limited", "unavailable", "timeout"].includes(code);
  }
}

export const textOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

function readInit(): FrameInit {
  try {
    return JSON.parse(new URLSearchParams(location.search).get(INIT) ?? "") as FrameInit;
  } catch {
    return { locale: "id", scheme: "light", tokens: {}, editor: false, panel: { id: "", surface: "panel", contributionId: "" }, methods: [], workspace: null };
  }
}

export function connect(): Bridge {
  const init = readInit();
  const host = window.parent;
  const post = host.postMessage.bind(host);
  const send = (message: FromFrame): void => post(message, "*");
  const waiting = new Map<number, { ok: (v: unknown) => void; no: (e: Error) => void }>();
  const listeners = new Map<string, Set<Handler>>();
  let next = 1;

  const bridge: Bridge = {
    init,
    scheme: init.scheme,
    flushers: new Set(),
    doc: null,
    send,
    fail: (message) => {
      console.error(message);
      send({ orca: 1, t: "error", message: message.slice(0, 2000) });
    },
    call(method, params, options = {}) {
      return new Promise((ok, no) => {
        const id = next++;
        const { signal, timeoutMs } = options;
        let timer = 0;
        const cancel = (): void => end(() => no(new HostError("cancelled", `${method}: dibatalkan`)));
        const end = (run: () => void): void => {
          waiting.delete(id);
          clearTimeout(timer);
          signal?.removeEventListener("abort", cancel);
          run();
        };
        if (signal?.aborted) return cancel();
        signal?.addEventListener("abort", cancel);
        if (timeoutMs) timer = window.setTimeout(() => end(() => no(new HostError("timeout", `${method}: terlalu lama`))), timeoutMs + 1000);
        waiting.set(id, { ok: (v) => end(() => ok(v)), no: (e) => end(() => no(e)) });
        try {
          send({ orca: 1, t: "call", id, method, params: params ?? {} });
        } catch (e) {
          end(() => no(new HostError("invalid_params", textOf(e))));
        }
      });
    },
    hear(channel, handler) {
      const set = listeners.get(channel) ?? new Set();
      listeners.set(channel, set.add(handler as Handler));
      return { dispose: () => void set.delete(handler as Handler) };
    },
  };

  const tell = (channel: string, payload: unknown): void => {
    for (const handler of [...(listeners.get(channel) ?? [])]) {
      try {
        const done = handler(payload as never);
        if (done instanceof Promise) done.catch((e) => bridge.fail(textOf(e)));
      } catch (e) {
        bridge.fail(textOf(e));
      }
    }
  };
  bridge.hear("local", (({ channel, payload }: { channel: string; payload: unknown }) => tell(channel, payload)) as Handler);

  window.addEventListener("message", (e) => {
    const m = e.data as ToFrame | null;
    if (e.source !== host || m?.orca !== 1) return;
    switch (m.t) {
      case "res": {
        const call = waiting.get(m.id);
        if (m.ok) call?.ok(m.value);
        else call?.no(new HostError(m.error.code, m.error.message));
        break;
      }
      case "event":
        tell(`event:${m.name}`, m.payload);
        break;
      case "theme":
        bridge.scheme = m.scheme;
        paint(m.scheme, m.tokens);
        tell("theme", { colorScheme: m.scheme });
        break;
      case "post":
        tell(`post:${m.event}`, m.payload);
        break;
      case "change":
        tell(`change:${m.what}`, { key: m.key });
        break;
      case "doc":
        bridge.doc = m.doc;
        tell("doc", m.doc);
        break;
      case "visible":
        tell("visible", m.on);
        break;
      case "workspace":
        tell("workspace", m.id);
        break;
      case "flush":
        void Promise.all([...bridge.flushers].map(async (run) => run()))
          .then(() => "", textOf)
          .then((error) => send({ orca: 1, t: "flushed", id: m.id, error }));
    }
  });
  return bridge;
}

/** The window's colours on this page. */
export function paint(scheme: "light" | "dark", tokens: Record<string, string>): void {
  const root = document.documentElement;
  root.classList.remove("light", "dark");
  root.classList.add(scheme);
  root.style.colorScheme = scheme;
  for (const [name, value] of Object.entries(tokens)) if (name.startsWith("--orca-")) root.style.setProperty(name, value);
}
