// The owner's workspaces and their files (backend: routes/ipc/workspace.rs,
// files.rs, window.rs for the folder dialog).
import type { ApiClient } from "@shared/api";
import type { FolderScan, GitBlame, GitCommit, GitCommitDetail, GitPr, GitPrInfo, GitState, GitStatus, ImportGraph, TreeNode, Workspace, Worktree, WorktreeChanges, WorktreePlan, WorktreeSetup } from "@shared/api/types";

export interface OpenedFile {
  text: string;
  fingerprint: string;
  eol: "crlf" | "lf";
  bom: boolean;
  readonly: boolean;
}

/** The folder dialog's answer: added at once, or a folder of several repos to choose how (null: cancelled). */
export interface PickedFolder {
  workspaces?: Workspace[];
  scan?: FolderScan;
}

export interface WorkspaceApi {
  pickFolder(): Promise<PickedFolder | null>;
  /** A Chat card's picture the window drew (base64 PNG), as `.jarwo/previews/<stem>.png`: its absolute path. */
  previewSave(root: string, stem: string, png: string): Promise<string>;
  /** After a scan: "parent" (one parent folder with `repos`), "each" (every repo alone) or "single". */
  workspaceAdd(path: string, mode: "parent" | "each" | "single", repos: string[]): Promise<Workspace[]>;
  removeWorkspace(path: string): Promise<Workspace[]>;
  tree(path: string): Promise<TreeNode[]>;
  git(path: string): Promise<GitState>;
  importGraph(root: string, folder: string): Promise<ImportGraph>;
  /** Kode (IDE): a workspace file as text, guarded saves, the committed version. */
  fileRead(root: string, path: string): Promise<OpenedFile>;
  fileStat(root: string, path: string): Promise<string>;
  /** A file's bytes as base64 (an editor of a plugin). */
  fileBytes(root: string, path: string): Promise<{ data: string; fingerprint: string }>;
  fileBytesWrite(root: string, path: string, data: string, base: string, force?: boolean): Promise<string>;
  /** Fails with "konflik" when the file changed since `base`, unless `force`. */
  fileWrite(root: string, path: string, text: string, base: string, eol: string, bom: boolean, force?: boolean): Promise<string>;
  /** Kode → Folder baru (one level, inside an existing folder). */
  dirCreate(root: string, path: string): Promise<void>;
  fileHead(root: string, path: string): Promise<string>;
  fileList(root: string): Promise<string[]>;
  fileSearch(root: string, query: string): Promise<{ path: string; line: number; text: string }[]>;
  /** Isolated worktrees (routes/ipc/workspace.rs → domains/workspace/worktrees.rs). `root` is a listed workspace. */
  worktreePlan(root: string): Promise<WorktreePlan>;
  worktreeList(root: string): Promise<Worktree[]>;
  worktreeCreate(root: string, branch: string, base: string): Promise<Worktree>;
  worktreeSetupSave(root: string, setup: WorktreeSetup): Promise<WorktreeSetup>;
  worktreeChanges(path: string): Promise<WorktreeChanges>;
  worktreeDiff(path: string, file: string): Promise<string>;
  /** Into its base, then the worktree and its branch are removed; what happened. */
  worktreeMerge(path: string, message: string): Promise<string>;
  /** Pushed and opened as a pull request with gh; its link. */
  worktreePr(path: string, title: string): Promise<string>;
  worktreeRemove(path: string): Promise<void>;
  /** The Git pane (routes/ipc/git.rs → domains/workspace/git). `path` is a session's folder. */
  gitStatus(path: string): Promise<GitStatus>;
  /** `full`: the whole file as context (the pane's viewer folds it itself). */
  gitDiff(path: string, file: string, full?: boolean): Promise<string>;
  /** Only the chosen files; on a new branch first when `branch` is given. "hash subject". */
  gitCommit(path: string, files: string[], message: string, branch?: string): Promise<string>;
  /** The branch pushed. */
  gitPush(path: string): Promise<string>;
  /** Fast-forward only; the new HEAD. */
  gitPull(path: string): Promise<string>;
  gitBranches(path: string): Promise<string[]>;
  gitSwitch(path: string, branch: string): Promise<void>;
  gitLog(path: string, all: boolean, skip: number, limit: number): Promise<GitCommit[]>;
  gitShow(path: string, hash: string): Promise<GitCommitDetail>;
  gitCommitDiff(path: string, hash: string, file: string, full?: boolean): Promise<string>;
  gitCherryPick(path: string, hash: string): Promise<string>;
  gitRevert(path: string, hash: string): Promise<string>;
  gitBranchFrom(path: string, hash: string, name: string): Promise<void>;
  gitPrInfo(path: string, base: string): Promise<GitPrInfo>;
  gitPrCreate(path: string, base: string, title: string, body: string, draft: boolean): Promise<GitPr>;
  /** The branch's pull request in the browser (gh pr view --web). */
  gitPrOpen(path: string): Promise<void>;
  /** Kode: who last changed each line; `file` is relative to `path`. */
  gitBlame(path: string, file: string): Promise<GitBlame>;
  gitFileLog(path: string, file: string): Promise<GitCommit[]>;
}

export function createWorkspaceApi(client: ApiClient): WorkspaceApi {
  const call = client.call;
  return {
    previewSave: (root, stem, png) => call("preview_save", { root, stem, png }),
    pickFolder: () => call("pick_folder"),
    workspaceAdd: (path, mode, repos) => call("workspace_add", { path, mode, repos }),
    removeWorkspace: (path) => call("workspace_remove", { path }),
    tree: (path) => call("tree", { path }),
    git: (path) => call("git", { path }),
    importGraph: (root, folder) => call("import_graph", { root, folder }),
    worktreePlan: (root) => call("worktree_plan", { root }),
    worktreeList: (root) => call("worktree_list", { root }),
    worktreeCreate: (root, branch, base) => call("worktree_create", { root, branch, base }),
    worktreeSetupSave: (root, setup) => call("worktree_setup_save", { root, setup }),
    worktreeChanges: (path) => call("worktree_changes", { path }),
    worktreeDiff: (path, file) => call("worktree_diff", { path, file }),
    worktreeMerge: (path, message) => call("worktree_merge", { path, message }),
    worktreePr: (path, title) => call("worktree_pr", { path, title }),
    worktreeRemove: (path) => call("worktree_remove", { path }),
    gitStatus: (path) => call("git_status", { path }),
    gitDiff: (path, file, full = false) => call("git_diff", { path, file, full }),
    gitCommit: (path, files, message, branch = "") => call("git_commit", { path, files, message, branch }),
    gitPush: (path) => call("git_push", { path }),
    gitPull: (path) => call("git_pull", { path }),
    gitBranches: (path) => call("git_branches", { path }),
    gitSwitch: (path, branch) => call("git_switch", { path, branch }),
    gitLog: (path, all, skip, limit) => call("git_log", { path, all, skip, limit }),
    gitShow: (path, hash) => call("git_show", { path, hash }),
    gitCommitDiff: (path, hash, file, full = false) => call("git_commit_diff", { path, hash, file, full }),
    gitCherryPick: (path, hash) => call("git_cherry_pick", { path, hash }),
    gitRevert: (path, hash) => call("git_revert", { path, hash }),
    gitBranchFrom: (path, hash, name) => call("git_branch_from", { path, hash, name }),
    gitPrInfo: (path, base) => call("git_pr_info", { path, base }),
    gitPrCreate: (path, base, title, body, draft) => call("git_pr_create", { path, base, title, body, draft }),
    gitPrOpen: (path) => call("git_pr_open", { path }),
    gitBlame: (path, file) => call("git_blame", { path, file }),
    gitFileLog: (path, file) => call("git_file_log", { path, file }),
    fileRead: (root, path) => call("file_read", { root, path }),
    fileStat: (root, path) => call("file_stat", { root, path }),
    fileBytes: (root, path) => call("file_bytes_read", { root, path }),
    fileBytesWrite: (root, path, data, base, force = false) => call("file_bytes_write", { root, path, data, base, force }),
    fileWrite: (root, path, text, base, eol, bom, force = false) => call("file_write", { root, path, text, base, eol, bom, force }),
    dirCreate: (root, path) => call("dir_create", { root, path }),
    fileHead: (root, path) => call("file_head", { root, path }),
    fileList: (root) => call("file_list", { root }),
    fileSearch: (root, query) => call("file_search", { root, query }),
  };
}
