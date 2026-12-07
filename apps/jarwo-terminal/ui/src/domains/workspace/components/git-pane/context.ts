// What the Git pane's parts share: the hook (state and actions), the store
// (agents for the badges) and the folder shown.
import type { Store } from "@app/state/store";
import type { GitHook } from "../../hooks/use-git";

export interface GitCtx {
  store: Store;
  hook: GitHook;
  folder: string;
}
