// Spec: blueprints in docs/spec and the writer agent's questions
// (backend: routes/ipc/domains/spec).
import { on, type ApiClient } from "@shared/api";
import type { SpecOpened, SpecQuestion } from "@shared/api/types";

export interface SpecApi {
  specList(root: string): Promise<{ name: string; stage: string; docs: number }[]>;
  specOpen(root: string, name: string): Promise<SpecOpened>;
  specCreate(root: string, name: string, description: string, session: string, platform?: string): Promise<SpecOpened>;
  /** A project that already exists: no interview; `flows`/`design`: the stages before the issues. */
  specCreateExisting(root: string, name: string, session: string, flows: boolean, design: boolean): Promise<SpecOpened>;
  specDelete(root: string, name: string): Promise<{ archive: string }>;
  specDoc(root: string, name: string, file: string): Promise<string>;
  specAnswer(id: number, answer: string): Promise<void>;
  onSpec(changed: (e: { root: string; name: string }) => void, asked: (q: SpecQuestion) => void, done: (id: number) => void): void;
  /** A spec document the Chat card shows: draw its first page (saved with previewSave as `stem`). */
  onSpecPreview(f: (r: SpecPreviewRequest) => void): void;
}

/** backend: domains/spec/preview.rs */
export interface SpecPreviewRequest {
  root: string;
  stem: string;
  file: string;
  title: string;
  markdown: string;
}

export function createSpecApi(client: ApiClient): SpecApi {
  const call = client.call;
  return {
    specList: (root) => call("spec_list", { root }),
    specOpen: (root, name) => call("spec_open", { root, name }),
    specCreate: (root, name, description, session, platform = "") => call("spec_create", { root, name, description, session, platform }),
    specCreateExisting: (root, name, session, flows, design) => call("spec_create", { root, name, description: "", session, existing: true, flows, design }),
    specDelete: (root, name) => call("spec_delete", { root, name }),
    specDoc: (root, name, file) => call("spec_doc", { root, name, file }),
    specAnswer: (id, answer) => call("spec_answer", { id, answer }),
    onSpec(changed, asked, done) {
      on<{ root: string; name: string }>("spec-changed", changed);
      on<SpecQuestion>("spec-question", asked);
      on<{ id: number }>("spec-question-done", (e) => done(e.id));
    },
    onSpecPreview: (f) => on<SpecPreviewRequest>("spec-preview-request", f),
  };
}
