// How the Git pane's viewer shows a file (components/diff-viewer): Diff or
// File view, Hunk / Split / Inline, Blame and History, and what those read
// from git: the file's blame, the commits that changed it, and a past
// commit's diff of it. The look and the mode are remembered. No DOM.
import type { Store } from "@app/state/store";
import type { GitBlame, GitCommit } from "@shared/api/types";
import { errorMessage } from "@shared/helpers/error";
import { createState, latest } from "@shared/state";

export type DiffLook = "diff" | "file";
export type DiffMode = "hunk" | "split" | "inline";

export interface DiffView {
  look: DiffLook;
  mode: DiffMode;
  blame: boolean;
  history: boolean;
  /** The repo and the repo-relative file shown. */
  root: string;
  file: string;
  blameOf: GitBlame | null;
  log: GitCommit[] | null;
  /** A commit picked in History ("" = the uncommitted change). */
  past: string;
  pastDiff: string;
}

const KEY = "jarwo.terminal.git-view";

function saved(): Pick<DiffView, "look" | "mode"> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<DiffView>;
    return { look: v.look === "file" ? "file" : "diff", mode: v.mode === "hunk" || v.mode === "inline" ? v.mode : "split" };
  } catch {
    return { look: "diff", mode: "split" };
  }
}

export function useDiffView(store: Store) {
  const backend = store.backend;
  const state = createState<DiffView>({ ...saved(), blame: false, history: false, root: "", file: "", blameOf: null, log: null, past: "", pastDiff: "" });
  const v = state.value;
  const blames = latest();
  const logs = latest();
  const pasts = latest();
  const remember = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify({ look: v.look, mode: v.mode }));
    } catch {
      /* private mode: not remembered */
    }
  };

  async function loadBlame(): Promise<void> {
    const ticket = blames.next();
    const blameOf = v.file ? await backend.gitBlame(v.root, v.file).catch(() => null) : null;
    if (blames.is(ticket)) state.set({ blameOf });
  }

  async function loadLog(): Promise<void> {
    const ticket = logs.next();
    const log = v.file ? await backend.gitFileLog(v.root, v.file).catch(() => [] as GitCommit[]) : [];
    if (logs.is(ticket)) state.set({ log });
  }

  const api = {
    state,
    /** The file on screen: another one starts fresh; the same one read again refreshes its blame. */
    show(root: string, file: string, changed: boolean): void {
      if (root !== v.root || file !== v.file) {
        pasts.next();
        state.set({ root, file, blameOf: null, log: null, past: "", pastDiff: "" });
        if (v.blame) void loadBlame();
        if (v.history) void loadLog();
      } else if (changed && v.blame) void loadBlame();
    },
    setLook(look: DiffLook): void {
      state.set({ look });
      remember();
    },
    setMode(mode: DiffMode): void {
      state.set({ mode, look: "diff" });
      remember();
    },
    /** Blame is shown in File view: turning it on goes there. */
    toggleBlame(): void {
      const on = !(v.blame && v.look === "file");
      state.set(on ? { blame: true, look: "file" } : { blame: false });
      if (on && !v.blameOf) void loadBlame();
    },
    toggleHistory(): void {
      state.set({ history: !v.history });
      if (v.history && !v.log) void loadLog();
      if (!v.history && v.past) void api.pick("");
    },
    /** A commit from History, or "" for the uncommitted change again. */
    async pick(hash: string): Promise<void> {
      const ticket = pasts.next();
      state.set({ past: hash, pastDiff: "" });
      if (!hash) return;
      const pastDiff = await backend.gitCommitDiff(v.root, hash, v.file, true).catch((e) => `! ${errorMessage(e)}`);
      if (pasts.is(ticket)) state.set({ pastDiff });
    },
  };
  return api;
}

export type DiffViewHook = ReturnType<typeof useDiffView>;
