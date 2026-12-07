// QA with computer use: Docker's state, the VMs that run, the playground and
// the recordings (backend: routes/ipc/qa.rs → domains/qa). When a card is
// tested is the pipeline's; its settings are the Orkestrasi page's.
import type { ApiClient } from "@shared/api";
import type { QaPlayground, QaStatus } from "@shared/api/types";

export interface QaApi {
  qaStatus(root: string): Promise<QaStatus>;
  qaPlaygroundStart(root: string): Promise<QaPlayground>;
  qaPlaygroundStop(root: string): Promise<QaPlayground>;
  /** An agent tries one thing on the playground; its session id. */
  qaPlaygroundAsk(root: string, text: string, agent?: string): Promise<{ session: string }>;
  qaVmStop(name: string): Promise<{ stopped: boolean }>;
  qaRecordingOpen(root: string, file: string): Promise<void>;
}

export function createQaApi(client: ApiClient): QaApi {
  const call = client.call;
  return {
    qaStatus: (root) => call("qa_status", { root }),
    qaPlaygroundStart: (root) => call("qa_playground_start", { root }),
    qaPlaygroundStop: (root) => call("qa_playground_stop", { root }),
    qaPlaygroundAsk: (root, text, agent = "") => call("qa_playground_ask", { root, text, agent }),
    qaVmStop: (name) => call("qa_vm_stop", { name }),
    qaRecordingOpen: async (root, file) => { await call("qa_recording_open", { root, file }); },
  };
}
