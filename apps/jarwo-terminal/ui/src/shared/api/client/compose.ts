import type { Middleware, Next, Transport } from "./types";

/** The chain as one function: the first middleware runs first, the transport last. */
export function compose(middleware: Middleware[], transport: Transport): Next {
  return middleware.reduceRight<Next>((next, run) => (req) => run(req, next), transport);
}
