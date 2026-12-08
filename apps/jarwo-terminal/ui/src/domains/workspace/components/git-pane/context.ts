// What the Git pane's parts share: the hook (state and actions), the store
// (agents for the badges), the folder shown, and how the diff viewer shows a
// file in Perubahan (view) and in a commit picked in Riwayat (detailView).
import type { Store } from "@app/state/store";
import type { DiffViewHook } from "../../hooks/use-diff-view";
import type { GitHook } from "../../hooks/use-git";

export interface GitCtx {
  store: Store;
  hook: GitHook;
  folder: string;
  view: DiffViewHook;
  detailView: DiffViewHook;
}
