// A Git pane is a tab like a session's: its id in the pane layout is
// "git:" + the folder it shows, so it splits, drags and is remembered the
// same way (app/state/layout.ts never needs to know which is which).

const PREFIX = "git:";

export function gitTabId(folder: string): string {
  return PREFIX + folder;
}

export function isGitTab(id: string): boolean {
  return id.startsWith(PREFIX);
}

/** The folder a Git tab shows ("" for any other tab). */
export function gitTabFolder(id: string): string {
  return isGitTab(id) ? id.slice(PREFIX.length) : "";
}

/** "my-app" for a folder, by the workspace it is in (else its own name). */
export function gitTabName(folder: string, workspaces: { name: string; path: string }[]): string {
  const norm = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
  const at = norm(folder);
  const ws = workspaces.find((w) => at === norm(w.path) || at.startsWith(`${norm(w.path)}/`));
  return ws?.name ?? folder.split(/[\\/]/).filter(Boolean).pop() ?? folder;
}
