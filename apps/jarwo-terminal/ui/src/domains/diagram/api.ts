// The diagrams of a workspace (backend: routes/ipc/diagram.rs), and an
// agent's diagram tools answered in the window (domains/diagram/mod.rs asks).
import { on, type ApiClient } from "@shared/api";
import type { Diagram } from "@shared/api/types";

/** diagram_baca / diagram_tulis from an agent's session. */
export interface DiagramRequest {
  id: number;
  root: string;
  session: string;
  tool: string;
  args: Record<string, unknown>;
}

export interface DiagramAnswer {
  text?: string;
  error?: string;
}

export interface DiagramApi {
  diagrams(root: string): Promise<{ name: string; modified_ms: number }[]>;
  diagramLoad(root: string, name: string): Promise<Diagram>;
  diagramSave(root: string, name: string, diagram: Diagram): Promise<void>;
  diagramRemove(root: string, name: string): Promise<void>;
  /** Mermaid text and a PNG beside the diagram, for an agent to read. */
  diagramExport(root: string, name: string, mermaid: string, png: string): Promise<{ mermaid: string; png: string }>;
  /** An agent's diagram tool; the answer goes back with diagramReply. */
  onDiagramRequest(f: (r: DiagramRequest) => void): void;
  diagramReply(id: number, answer: DiagramAnswer): Promise<void>;
}

export function createDiagramApi(client: ApiClient): DiagramApi {
  const call = client.call;
  return {
    diagrams: (root) => call("diagrams", { root }),
    diagramLoad: (root, name) => call("diagram_load", { root, name }),
    diagramSave: (root, name, diagram) => call("diagram_save", { root, name, diagram }),
    diagramRemove: (root, name) => call("diagram_remove", { root, name }),
    diagramExport: (root, name, mermaid, png) => call("diagram_export", { root, name, mermaid, png }),
    onDiagramRequest: (f) => on<DiagramRequest>("diagram-request", f),
    diagramReply: (id, answer) => call("diagram_reply", { id, answer }),
  };
}
