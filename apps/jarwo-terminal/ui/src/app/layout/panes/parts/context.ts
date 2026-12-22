// What the panes' parts need from the pane groups.
import type { ChatCard, Session } from "@shared/api/types";
import type { Split, Store } from "../../../state/store";

export interface PaneActions {
  edits?(id: string, paths: string[]): void;
  /** A Chat picture card's "Buka di Diagram/Spec". */
  openCard?(card: Pick<ChatCard, "kind" | "name" | "root" | "docs">): void;
  /** "File N": the session's changed files in the Kode view. */
  files(session: Session): void;
  /** "Pindah agen": hand the session's work to another CLI. */
  handoff(session: Session): void;
  /** "Tinjau": a session in its own worktree — review, merge, PR. */
  review(session: Session): void;
}

export interface PanesCtx {
  store: Store;
  actions: PaneActions;
  newSession(split?: Split): void;
  focusTerminal(): void;
  /** Terminal | Chat for a session. */
  isChat(id: string): boolean;
  setMode(id: string, chat: boolean): void;
  /** Files git sees changed in a folder (0 until known). */
  changedCount(cwd: string): number;
  /** "Lampirkan file…": the file dialog, then the paths into the session (its chat box, or its CLI's input). */
  attachFiles(session: Session): void;
  /** The focused terminal's size, for a resumed session. */
  size(): { cols: number; rows: number };
}
