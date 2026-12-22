// Orchestration: how agents run a workspace's issues
// (backend: routes/ipc/pipeline.rs → domains/pipeline/orchestration.rs).
import { on, type ApiClient } from "@shared/api";
import type { MemoryList, Orchestration } from "@shared/api/types";

export interface OrchestrationApi {
  orchestrationOpen(root: string): Promise<Orchestration>;
  orchestrationSave(root: string, settings: Orchestration): Promise<Orchestration>;
  /** Memori agen: finished cards agents can find, newest first or ranked by `query`. */
  memoryList(root: string, query: string): Promise<MemoryList>;
  /** Make agents forget (or bring back) a card (`note` "") or one of its notes. */
  memoryForget(root: string, name: string, id: string, note: string, forget: boolean): Promise<unknown>;
  /** The owner is needed: a card blocked or waiting in Review, the orchestrator stopped. */
  onAttention(heard: (e: { root: string; name: string; text: string }) => void): void;
}

export function createOrchestrationApi(client: ApiClient): OrchestrationApi {
  const call = client.call;
  return {
    orchestrationOpen: (root) => call("orchestration_open", { root }),
    orchestrationSave: (root, settings) => call("orchestration_save", { root, settings }),
    memoryList: (root, query) => call("memory_list", { root, query }),
    memoryForget: (root, name, id, note, forget) => call("memory_forget", { root, name, id, note, forget }),
    onAttention: (heard) => on<{ root: string; name: string; text: string }>("flow-attention", heard),
  };
}
