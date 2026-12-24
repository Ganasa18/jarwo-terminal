// QA with computer use: Docker's state, the VMs that run, the playground (its
// size, the element picked, the steps recorded, the examples, an agent
// exploring from them) and the recordings (backend: routes/ipc/qa.rs →
// domains/qa). When a card is tested is the pipeline's; its settings are the
// Orkestrasi page's.
import type { ApiClient } from "@shared/api";
import type { FeatureTest, FeatureTestFile } from "@shared/api/feature-test-types";
import type { OrchestrationQa, QaElement, QaExample, QaMark, QaPlayground, QaStatus, QaStep } from "@shared/api/types";

/** The VM's size and the app it opens: what the playground's card changes. */
export type QaSize = Partial<Pick<OrchestrationQa, "ram_gb" | "cpus" | "disk_gb" | "screen" | "app_url">>;

/** "" is the folder itself. */
export type FeatureTestFileKind = "" | "log" | "laporan";

export interface QaApi {
  qaStatus(root: string): Promise<QaStatus>;
  qaPlaygroundStart(root: string): Promise<QaPlayground>;
  qaPlaygroundStop(root: string): Promise<QaPlayground>;
  /** An agent tries one thing on the playground; its session id. */
  qaPlaygroundAsk(root: string, text: string, agent?: string): Promise<{ session: string }>;
  /** An agent explores from the chosen examples; its session id. */
  qaPlaygroundExplore(root: string, ids: string[], tries: number, agent?: string): Promise<{ session: string }>;
  qaSizeSave(root: string, size: QaSize): Promise<OrchestrationQa>;
  /** The element at screen pixel x, y of the playground's browser (null: nothing there). */
  qaPlaygroundPick(root: string, x: number, y: number): Promise<QaElement | null>;
  qaRecordStart(root: string): Promise<{ steps: QaStep[] }>;
  qaRecordSteps(root: string): Promise<{ steps: QaStep[] }>;
  qaRecordStop(root: string): Promise<{ steps: QaStep[] }>;
  qaExampleSave(root: string, name: string, steps: QaStep[], marks: QaMark[]): Promise<QaExample>;
  qaExampleDelete(root: string, id: string): Promise<void>;
  qaVmStop(name: string): Promise<{ stopped: boolean }>;
  qaRecordingOpen(root: string, file: string): Promise<void>;
  /** One recording, or every one with file "": how many were deleted. */
  qaRecordingDelete(root: string, file: string): Promise<number>;
  /** Uji fitur: the tests agents ran on this PC, newest first. */
  featureTests(root: string): Promise<FeatureTest[]>;
  featureTestFile(root: string, id: string, file: string, offset: number): Promise<FeatureTestFile>;
  featureTestStop(root: string, id: string): Promise<void>;
  /** The command as shown, run again; the new run's id. */
  featureTestAgain(root: string, id: string, command: string): Promise<{ id: string }>;
  /** An automatic test held between two steps, or let go on. */
  featureTestPause(root: string, id: string, held: boolean): Promise<void>;
  /** The proof's folder, its whole output or its report, in the PC's own program. */
  featureTestOpen(root: string, id: string, what: FeatureTestFileKind): Promise<void>;
}

export function createQaApi(client: ApiClient): QaApi {
  const call = client.call;
  return {
    qaStatus: (root) => call("qa_status", { root }),
    qaPlaygroundStart: (root) => call("qa_playground_start", { root }),
    qaPlaygroundStop: (root) => call("qa_playground_stop", { root }),
    qaPlaygroundAsk: (root, text, agent = "") => call("qa_playground_ask", { root, text, agent }),
    qaPlaygroundExplore: (root, ids, tries, agent = "") => call("qa_playground_explore", { root, ids, tries, agent }),
    qaSizeSave: (root, size) => call("qa_size_save", { root, ...size }),
    qaPlaygroundPick: (root, x, y) => call("qa_playground_pick", { root, x: Math.max(0, Math.round(x)), y: Math.max(0, Math.round(y)) }),
    qaRecordStart: (root) => call("qa_record_start", { root }),
    qaRecordSteps: (root) => call("qa_record_steps", { root }),
    qaRecordStop: (root) => call("qa_record_stop", { root }),
    qaExampleSave: (root, name, steps, marks) => call("qa_example_save", { root, name, steps, marks }),
    qaExampleDelete: async (root, id) => { await call("qa_example_delete", { root, id }); },
    qaVmStop: (name) => call("qa_vm_stop", { name }),
    qaRecordingOpen: async (root, file) => { await call("qa_recording_open", { root, file }); },
    qaRecordingDelete: async (root, file) => (await call<{ deleted: number }>("qa_recording_delete", { root, file })).deleted,
    featureTests: (root) => call("uji_list", { root }),
    featureTestFile: (root, id, file, offset) => call("uji_file", { root, id, file, offset }),
    featureTestStop: async (root, id) => { await call("uji_stop", { root, id }); },
    featureTestAgain: (root, id, command) => call("uji_again", { root, id, command }),
    featureTestPause: async (root, id, held) => { await call("uji_pause", { root, id, on: held }); },
    featureTestOpen: async (root, id, what) => { await call("uji_open", { root, id, what }); },
  };
}
