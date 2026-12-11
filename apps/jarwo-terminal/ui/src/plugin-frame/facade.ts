// The parts of `orca` pages and components have alike: calls, events, the
// plugin's own worker and data.
import { HostError, textOf, type Bridge, type Disposable } from "./bridge";

const HOST_EVENTS = ["workspace.created", "workspace.removed", "workspace.changed", "agent.status.changed", "editor.typography.changed"];

export function facade(bridge: Bridge) {
  const call = bridge.call;

  const on = (event: string, handler: (payload: never) => unknown): Disposable => {
    if (event === "theme") return bridge.hear("theme", handler);
    if (event === "editor.flush") {
      const run = (): unknown => handler(undefined as never);
      bridge.flushers.add(run);
      return { dispose: () => void bridge.flushers.delete(run) };
    }
    if (!HOST_EVENTS.includes(event)) throw new HostError("invalid_params", `${event}: bukan peristiwa yang bisa didengar`);
    let gone = false;
    const heard = bridge.hear(`event:${event}`, handler);
    void call("events.subscribe", { event }).then(
      (answer) => {
        const now = (answer as { now?: unknown }).now;
        if (now && !gone) handler(now as never);
      },
      (e) => {
        heard.dispose();
        bridge.fail(`${event}: ${textOf(e)}`);
      },
    );
    return {
      dispose: () => {
        gone = true;
        heard.dispose();
      },
    };
  };

  const changes = (what: string) => (handler: (change: { key: string }) => unknown): Disposable => bridge.hear(`change:${what}`, handler);
  const value = async (method: string, key: string): Promise<unknown> => ((await call(method, { key })) as { value: unknown }).value;
  const all = async (): Promise<Record<string, unknown>> => ((await call("settings.get")) as { settings: Record<string, unknown> }).settings;

  return {
    api: Object.freeze({ major: 1, minor: 10 }),
    on,
    host: Object.freeze({ call, has: (method: string) => bridge.init.methods.includes(method) }),
    shell: Object.freeze({ openExternal: (url: string) => call("shell.openExternal", { url }) }),
    files: Object.freeze({ saveAs: (file: unknown) => call("files.saveAs", file) }),
    plugin: Object.freeze({
      request: async (name: string, input?: unknown, options: { timeoutMs?: number; signal?: AbortSignal } = {}) =>
        ((await call("plugin.request", { name, input: input ?? null, timeoutMs: options.timeoutMs ?? 30_000, panel: bridge.init.panel }, options)) as { output: unknown }).output,
      on: (event: string, handler: (payload: never) => unknown) => bridge.hear(`post:${event}`, handler),
    }),
    storage: Object.freeze({
      get: (key: string) => value("storage.get", key),
      set: (key: string, v: unknown) => call("storage.set", { key, value: v }),
      delete: (key: string) => call("storage.delete", { key }),
      keys: async () => ((await call("storage.keys")) as { keys: string[] }).keys,
      onDidChange: changes("storage"),
    }),
    settings: Object.freeze({
      get: async (key?: string) => (key === undefined ? all() : ((await all())[key] ?? null)),
      set: (key: string, v: unknown) => call("settings.set", { key, value: v }),
      onDidChange: changes("settings"),
    }),
    secrets: Object.freeze({
      get: (key: string) => value("secrets.get", key),
      set: (key: string, v: string) => call("secrets.set", { key, value: v }),
      delete: (key: string) => call("secrets.delete", { key }),
      protection: () => call("secrets.protection"),
      onDidChange: changes("secrets"),
    }),
  };
}
