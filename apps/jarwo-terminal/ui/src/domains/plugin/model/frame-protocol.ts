// What a plugin's page and the window say to each other. The window puts
// FrameInit in the page's address; the rest is posted messages.

/** A document as a custom editor gets it. */
export type DocContent = { kind: "text"; text: string } | { kind: "bytes"; bytes: ArrayBuffer };
export interface FrameDoc {
  version: number;
  readOnly: boolean;
  content: DocContent;
  fileType?: string;
}

export interface FrameInit {
  locale: string;
  scheme: "light" | "dark";
  /** "--orca-…" → its value. */
  tokens: Record<string, string>;
  editor: boolean;
  panel: { id: string; surface: "panel" | "editor"; contributionId: string };
  /** The calls Jarwo answers. */
  methods: string[];
  /** The workspace on screen: where `persist: 'workspace'` atoms are kept. */
  workspace: string | null;
}

export interface FrameError {
  code: string;
  message: string;
}

/** The name of the address' part that holds FrameInit. */
export const INIT = "__orca";

/** From the page. */
export type FromFrame =
  | { orca: 1; t: "ready" }
  | { orca: 1; t: "call"; id: number; method: string; params: unknown }
  | { orca: 1; t: "key"; key: string; code: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }
  | { orca: 1; t: "press" }
  | { orca: 1; t: "error"; message: string }
  | { orca: 1; t: "flushed"; id: number; error: string };

/** To the page. */
export type ToFrame =
  | { orca: 1; t: "res"; id: number; ok: true; value: unknown }
  | { orca: 1; t: "res"; id: number; ok: false; error: FrameError }
  | { orca: 1; t: "event"; name: string; payload: unknown }
  | { orca: 1; t: "theme"; scheme: "light" | "dark"; tokens: Record<string, string> }
  | { orca: 1; t: "post"; event: string; payload: unknown }
  | { orca: 1; t: "change"; what: string; key: string }
  | { orca: 1; t: "doc"; doc: FrameDoc }
  | { orca: 1; t: "flush"; id: number }
  | { orca: 1; t: "visible"; on: boolean }
  | { orca: 1; t: "workspace"; id: string | null };
