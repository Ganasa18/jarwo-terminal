import { listen } from "@tauri-apps/api/event";

/** Calls `handler` with each payload of a backend event (`emit_to` the window). */
export function on<T>(event: string, handler: (payload: T) => void): void {
  void listen<T>(event, (e) => handler(e.payload));
}
