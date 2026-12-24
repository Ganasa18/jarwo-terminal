// Orchestration: how agents run a workspace's issues
// (backend: routes/ipc/pipeline.rs → domains/pipeline/orchestration.rs).
import { on, type ApiClient } from "@shared/api";
import type { TestGate } from "@shared/api/metric-types";
import type { MemoryList, Orchestration } from "@shared/api/types";
import type { KnowledgeSearch, KnowledgeView, LinkedRepo, NoteAction, NoteDraft, UnlinkNotes } from "@shared/api/knowledge-types";

export interface OrchestrationApi {
  orchestrationOpen(root: string): Promise<Orchestration>;
  orchestrationSave(root: string, settings: Orchestration): Promise<Orchestration>;
  /** The command Jarwo runs before a card goes on, and its last try. */
  testGateOpen(root: string): Promise<TestGate>;
  testGateSave(root: string, on: boolean, command: string): Promise<TestGate>;
  /** Runs the saved command once in the workspace; ask testGateOpen how it went. */
  testGateTry(root: string): Promise<TestGate>;
  /** Memori agen: finished cards agents can find, newest first or ranked by `query`. */
  memoryList(root: string, query: string): Promise<MemoryList>;
  /** Make agents forget (or bring back) a card (`note` "") or one of its notes. */
  memoryForget(root: string, name: string, id: string, note: string, forget: boolean): Promise<unknown>;
  /** Pengetahuan produk: the product `root` is in, and the folders that could be linked. */
  knowledgeOpen(root: string): Promise<KnowledgeView>;
  /** Link repos (path, role) to the product of `root`, making one if needed. */
  knowledgeLink(root: string, repos: { path: string; role: string }[]): Promise<KnowledgeView>;
  knowledgeRepoSave(root: string, repo: LinkedRepo): Promise<KnowledgeView>;
  knowledgeUnlink(root: string, path: string, notes: UnlinkNotes): Promise<KnowledgeView>;
  knowledgeEnabled(root: string, on: boolean): Promise<KnowledgeView>;
  knowledgeNote(root: string, id: string, action: NoteAction): Promise<KnowledgeView>;
  knowledgeWrite(root: string, id: string, note: NoteDraft): Promise<KnowledgeView>;
  knowledgeReindex(root: string, path: string): Promise<KnowledgeView>;
  knowledgeSearch(root: string, query: string, kind: string): Promise<KnowledgeSearch>;
  /** The owner is needed: a card blocked or waiting in Review, the orchestrator stopped. */
  onAttention(heard: (e: { root: string; name: string; text: string }) => void): void;
}

export function createOrchestrationApi(client: ApiClient): OrchestrationApi {
  const call = client.call;
  return {
    orchestrationOpen: (root) => call("orchestration_open", { root }),
    orchestrationSave: (root, settings) => call("orchestration_save", { root, settings }),
    testGateOpen: (root) => call("test_gate_open", { root }),
    testGateSave: (root, on, command) => call("test_gate_save", { root, on, command }),
    testGateTry: (root) => call("test_gate_try", { root }),
    memoryList: (root, query) => call("memory_list", { root, query }),
    memoryForget: (root, name, id, note, forget) => call("memory_forget", { root, name, id, note, forget }),
    knowledgeOpen: (root) => call("knowledge_open", { root }),
    knowledgeLink: (root, repos) => call("knowledge_link", { root, repos }),
    knowledgeRepoSave: (root, repo) => call("knowledge_repo_save", { root, repo }),
    knowledgeUnlink: (root, path, notes) => call("knowledge_unlink", { root, path, notes }),
    knowledgeEnabled: (root, on) => call("knowledge_enabled", { root, on }),
    knowledgeNote: (root, id, action) => call("knowledge_note", { root, id, action }),
    knowledgeWrite: (root, id, note) => call("knowledge_write", { root, id, note }),
    knowledgeReindex: (root, path) => call("knowledge_reindex", { root, path }),
    knowledgeSearch: (root, query, kind) => call("knowledge_search", { root, query, kind }),
    onAttention: (heard) => on<{ root: string; name: string; text: string }>("flow-attention", heard),
  };
}
