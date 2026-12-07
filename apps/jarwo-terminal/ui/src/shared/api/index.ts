// The request client: calls run through a middleware chain, then a
// transport (docs/ARCHITECTURE.md, "Requests and middleware").
export { ApiError } from "./client/api-error";
export { createClient, TERMINAL_CALL } from "./client/create-client";
export type { ApiClient, ApiRequest, CallOptions, Middleware, Next, Transport } from "./client/types";
export { on } from "./events";
export { defaultMiddleware } from "./middleware";
export { tauriTransport } from "./transports/tauri";
