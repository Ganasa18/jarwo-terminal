import { invoke } from "@tauri-apps/api/core";
import { TERMINAL_CALL } from "../client/create-client";
import type { Transport } from "../client/types";

/** Inside the app: Tauri's IPC. */
export const tauriTransport: Transport = (req) =>
  req.command === TERMINAL_CALL ? invoke(TERMINAL_CALL, { method: req.method, params: req.params }) : invoke(req.command, req.params);
