// The owner's workspaces and their files (backend: routes/ipc/workspace.rs,
// files.rs, window.rs for the folder dialog).
import type { ApiClient } from "@shared/api";
import type { GitState, ImportGraph, TreeNode, Workspace } from "@shared/api/types";

export interface OpenedFile {
  text: string;
  fingerprint: string;
  eol: "crlf" | "lf";
  bom: boolean;
  readonly: boolean;
}

export interface WorkspaceApi {
  pickFolder(): Promise<Workspace[] | null>;
  removeWorkspace(path: string): Promise<Workspace[]>;
  tree(path: string): Promise<TreeNode[]>;
  git(path: string): Promise<GitState>;
  importGraph(root: string, folder: string): Promise<ImportGraph>;
  /** Kode (IDE): a workspace file as text, guarded saves, the committed version. */
  fileRead(root: string, path: string): Promise<OpenedFile>;
  fileStat(root: string, path: string): Promise<string>;
  /** Fails with "konflik" when the file changed since `base`, unless `force`. */
  fileWrite(root: string, path: string, text: string, base: string, eol: string, bom: boolean, force?: boolean): Promise<string>;
  /** Kode → Folder baru (one level, inside an existing folder). */
  dirCreate(root: string, path: string): Promise<void>;
  fileHead(root: string, path: string): Promise<string>;
  fileList(root: string): Promise<string[]>;
  fileSearch(root: string, query: string): Promise<{ path: string; line: number; text: string }[]>;
}

export function createWorkspaceApi(client: ApiClient): WorkspaceApi {
  const call = client.call;
  return {
    pickFolder: () => call("pick_folder"),
    removeWorkspace: (path) => call("workspace_remove", { path }),
    tree: (path) => call("tree", { path }),
    git: (path) => call("git", { path }),
    importGraph: (root, folder) => call("import_graph", { root, folder }),
    fileRead: (root, path) => call("file_read", { root, path }),
    fileStat: (root, path) => call("file_stat", { root, path }),
    fileWrite: (root, path, text, base, eol, bom, force = false) => call("file_write", { root, path, text, base, eol, bom, force }),
    dirCreate: (root, path) => call("dir_create", { root, path }),
    fileHead: (root, path) => call("file_head", { root, path }),
    fileList: (root) => call("file_list", { root }),
    fileSearch: (root, query) => call("file_search", { root, query }),
  };
}
