// TEMPLATE — copy this file to write a middleware: rename it, fill in the
// BEFORE / AFTER / ON ERROR parts, then add it to the chain in
// app/backend.ts (createClient({ middleware: [...] })). Not wired itself.
//
// A middleware wraps every call: it sees the request before the backend
// does, and the reply (or the error) after. Order matters: the first in the
// list is the outermost. See error.ts, logger.ts and dedupe.ts for real ones.
import type { Middleware } from "../client/types";

export interface ExampleOptions {
  /** Only these methods (empty: every call). */
  methods?: string[];
}

export const exampleMiddleware =
  (options: ExampleOptions = {}): Middleware =>
  async (req, next) => {
    if (options.methods?.length && !options.methods.includes(req.method)) return next(req);

    // BEFORE: read or change req.params / req.opts; leave data in req.meta.
    try {
      const reply = await next(req);
      // AFTER: read or reshape the reply before the caller gets it.
      return reply;
    } catch (error) {
      // ON ERROR: handle, translate, or throw it on.
      throw error;
    }
  };
