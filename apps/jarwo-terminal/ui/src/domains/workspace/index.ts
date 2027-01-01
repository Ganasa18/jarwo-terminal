// The workspace domain's public face (no DOM): its API, models and hooks.
// Its components are reached through their own folder's index.ts.

export { createWorkspaceApi, type OpenedFile, type PickedFolder, type WorkspaceApi } from "./api";
export { isParent, sessionTree, type TreeChild, type TreeNode } from "./model/session-tree";
export { busyIn, defaultBranch, fileList, isWorktree, samePath, sessionIn, setupText } from "./model/worktree";
export { useWorktrees, worktreesChanged } from "./hooks/use-worktrees";
export { prOf, PRS_CHANGED } from "./hooks/use-pr-marks";
export { bestFiles } from "./model/file-score";
export { parseDiff } from "./model/diff-rows";
export { gitTabFolder, gitTabId, gitTabName, isGitTab } from "./model/git-tab";
