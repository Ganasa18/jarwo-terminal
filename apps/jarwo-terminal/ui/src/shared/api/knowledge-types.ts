// Pengetahuan produk (backend: domains/knowledge): repos linked as one
// product, their incremental index, and the notes they share.

export type KnowledgeKind = "contract" | "decision" | "rule";
export type KnowledgeStatus = "proposed" | "active" | "archived" | "forgotten";

export interface LinkedRepo {
  path: string;
  name: string;
  /** pc · mobile · backend · frontend · web · library · other, or "". */
  role: string;
  /** Agents in this repo read product knowledge. */
  read: boolean;
  /** Agents in the other repos may read this one. */
  shared: boolean;
  /** Agents here may propose notes. */
  propose: boolean;
  paused: boolean;
  /** Left out of the index: `dir/`, `*.ext`, or a path. */
  exclude: string[];
}

export interface KnowledgeRepo extends LinkedRepo {
  missing: boolean;
  files: number;
  indexed_ms: number;
  indexing: boolean;
  /** Files being reread while indexing. */
  pending: number;
  error: string;
}

export interface NoteRead {
  agent: string;
  repo: string;
  ms: number;
}

export interface KnowledgeNote {
  id: string;
  kind: KnowledgeKind;
  title: string;
  body: string;
  repo: string;
  repo_name: string;
  file: string;
  card: string;
  status: KnowledgeStatus;
  /** Its source file changed since the note was made or confirmed. */
  stale: boolean;
  /** The agent that proposed it; "" when the owner wrote it. */
  by: string;
  /** An agent's note the owner changed. */
  edited: boolean;
  created_ms: number;
  last_read: NoteRead | null;
  reads_today: number;
}

export interface KnowledgeProduct {
  id: string;
  name: string;
  enabled: boolean;
  repos: KnowledgeRepo[];
  proposals: KnowledgeNote[];
  notes: KnowledgeNote[];
}

/** A folder the owner added, and the product it is in already ("" if none). */
export interface KnowledgeCandidate {
  path: string;
  name: string;
  product: string;
}

export interface KnowledgeView {
  product: KnowledgeProduct | null;
  candidates: KnowledgeCandidate[];
}

export interface KnowledgeFileHit {
  repo: string;
  repo_name: string;
  file: string;
  /** Up to three matching lines: [line number, text]. */
  lines: [number, string][];
  count: number;
}

export interface KnowledgeSearch {
  notes: KnowledgeNote[];
  files: KnowledgeFileHit[];
}

/** What happens to a repo's notes when it is unlinked. */
/** What the owner writes: a new note, or a change to one. */
export interface NoteDraft {
  kind: KnowledgeKind;
  title: string;
  body: string;
  /** A linked repo's path, or "" for every repo. */
  repo: string;
  /** Relative to `repo`. */
  file: string;
}

export type UnlinkNotes = "archive" | "keep" | "delete";
export type NoteAction = "keep" | "reject" | "forget" | "restore" | "refresh" | "accept";
