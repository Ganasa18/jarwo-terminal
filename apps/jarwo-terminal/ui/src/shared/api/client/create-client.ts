import { compose } from "./compose";
import type { ApiClient, ApiRequest, CallOptions, Middleware, Transport } from "./types";

/** The one Tauri command the window's methods go through (backend: routes/ipc). */
export const TERMINAL_CALL = "terminal_call";

export function createClient(config: { transport: Transport; middleware?: Middleware[] }): ApiClient {
  const run = compose(config.middleware ?? [], config.transport);
  const request = (command: string, method: string, params: Record<string, unknown>, opts: CallOptions): ApiRequest => ({ command, method, params, opts, meta: {} });
  return {
    call: <T>(method: string, params: Record<string, unknown> = {}, opts: CallOptions = {}) => run(request(TERMINAL_CALL, method, params, opts)) as Promise<T>,
    command: <T>(command: string, args: Record<string, unknown> = {}, opts: CallOptions = {}) => run(request(command, command, args, opts)) as Promise<T>,
  };
}
