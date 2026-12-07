// Orchestration: how agents run a workspace's issues
// (backend: routes/ipc/pipeline.rs → domains/pipeline/orchestration.rs).
import { on, type ApiClient } from "@shared/api";
import type { Orchestration } from "@shared/api/types";

export interface OrchestrationApi {
  orchestrationOpen(root: string): Promise<Orchestration>;
  orchestrationSave(root: string, settings: Orchestration): Promise<Orchestration>;
  /** The owner is needed: a card blocked or waiting in Review, the orchestrator stopped. */
  onAttention(heard: (e: { root: string; name: string; text: string }) => void): void;
}

export function createOrchestrationApi(client: ApiClient): OrchestrationApi {
  const call = client.call;
  return {
    orchestrationOpen: (root) => call("orchestration_open", { root }),
    orchestrationSave: (root, settings) => call("orchestration_save", { root, settings }),
    onAttention: (heard) => on<{ root: string; name: string; text: string }>("flow-attention", heard),
  };
}
