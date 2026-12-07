// The request client's shapes: a request runs through the middleware chain
// (onion: each one may act before and after `next`), then the transport.

/** Options for one call, read by the middleware. */
export interface CallOptions {
  /** Share the reply with an identical call still in flight (reads only). */
  dedupe?: boolean;
}

export interface ApiRequest {
  /** The Tauri command: `terminal_call` for the window's methods, or another command. */
  command: string;
  /** The method name for `terminal_call` (the command's name otherwise). */
  method: string;
  params: Record<string, unknown>;
  opts: CallOptions;
  /** Where middleware leave data for each other (e.g. a start time). */
  meta: Record<string, unknown>;
}

export type Next = (req: ApiRequest) => Promise<unknown>;
export type Middleware = (req: ApiRequest, next: Next) => Promise<unknown>;
/** What finally carries a request to the backend. */
export type Transport = (req: ApiRequest) => Promise<unknown>;

export interface ApiClient {
  /** One of the window's methods (`terminal_call`, routes/ipc in the backend). */
  call<T>(method: string, params?: Record<string, unknown>, opts?: CallOptions): Promise<T>;
  /** Another Tauri command (e.g. `agent_hook_answer`). */
  command<T>(command: string, args?: Record<string, unknown>, opts?: CallOptions): Promise<T>;
}
