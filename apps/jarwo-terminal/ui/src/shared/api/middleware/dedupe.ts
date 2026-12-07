import type { Middleware } from "../client/types";

/** Identical reads still in flight share one reply (opt-in: `{ dedupe: true }`). */
export const dedupeMiddleware = (): Middleware => {
  const pending = new Map<string, Promise<unknown>>();
  return (req, next) => {
    if (!req.opts.dedupe) return next(req);
    const key = `${req.command}:${req.method}:${JSON.stringify(req.params)}`;
    const running = pending.get(key);
    if (running) return running;
    const reply = next(req).finally(() => pending.delete(key));
    pending.set(key, reply);
    return reply;
  };
};
