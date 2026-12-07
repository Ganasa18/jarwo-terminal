// The phone link and the owner's tailnet (backend: routes/ipc/infra/ws_server.rs + routes/ws).
import type { ApiClient } from "@shared/api";
import type { Session, Tailnet } from "@shared/api/types";

interface RemoteDevice { id: string; name: string; paired_ms: number; last_ms: number; login: string }

export interface RemoteStatus {
  enabled: boolean;
  running: boolean;
  port: number;
  devices: RemoteDevice[];
  pairing_until_ms: number | null;
  tailscale: { installed: boolean; https_url: string; serving: boolean; error: string };
}

export interface RemoteApi {
  remoteStatus(): Promise<RemoteStatus>;
  remoteEnable(enabled: boolean): Promise<RemoteStatus>;
  remotePair(): Promise<{ code: string; until_ms: number }>;
  remoteRemove(id: string): Promise<RemoteStatus>;
  remoteServe(on: boolean): Promise<RemoteStatus>;
  tailnet(): Promise<Tailnet>;
  /** A session on a tailnet machine: `tailscale ssh [user@]host`. */
  sshOpen(target: string, cols: number, rows: number): Promise<Session>;
}

export function createRemoteApi(client: ApiClient): RemoteApi {
  const call = client.call;
  return {
    remoteStatus: () => call("remote_status"),
    remoteEnable: (enabled) => call("remote_enable", { enabled }),
    remotePair: () => call("remote_pair"),
    remoteRemove: (id) => call("remote_device_remove", { id }),
    remoteServe: (on) => call("remote_serve", { on }),
    tailnet: () => call("tailnet"),
    sshOpen: (target, cols, rows) => call("ssh_open", { target, cols, rows }),
  };
}
