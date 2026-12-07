// What the panes' parts need from the pane groups.
import type { Session } from "@shared/api/types";
import type { Split, Store } from "../../../state/store";

export interface PaneActions {
  /** "File N": the session's changed files in the Kode view. */
  files(session: Session): void;
  /** "Pindah agen": hand the session's work to another CLI. */
  handoff(session: Session): void;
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
  /** The focused terminal's size, for a resumed session. */
  size(): { cols: number; rows: number };
}
