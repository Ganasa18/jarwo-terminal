// What the diff viewer's parts share: the store (agents for the badges), the
// viewer's state (hooks/use-diff-view.ts) and the file being shown.
import type { Store } from "@app/state/store";
import type { DiffLine } from "../../model/diff-rows";
import type { DiffViewHook } from "../../hooks/use-diff-view";

export interface ViewerInput {
  /** The repo root and the repo-relative path. */
  root: string;
  path: string;
  /** The diff with the whole file as context; "! …" is an error. */
  diff: string;
  loading: boolean;
  /** "Belum di-commit", or the short hash of the commit shown. */
  badge: string;
  commit: boolean;
  /** Who changed it: an agent's badge or an initial. */
  who: HTMLElement | null;
  /** The ✓ on the right: the file goes in the next commit (none for a commit's file). */
  include?: { on: boolean; toggle(): void };
  /** Blame and History offered (a working copy's file). */
  tools: boolean;
}

export interface ViewerCtx {
  store: Store;
  view: DiffViewHook;
}

/** What the views draw from: the lines, and where each change starts. */
export interface Drawn {
  lines: DiffLine[];
  /** The line that starts a change → its number (for ↑ ↓ and the marks). */
  starts: Map<DiffLine, number>;
}
